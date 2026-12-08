/**
 * The behind-the-ball perspective view (specs/M2.md §3): `hole-progress` with the `hole-view` canvas and
 * its DOM overlays (`yard-sign` ×4, `ball-marker`, `ball-tag`, `yardage-counter`), plus the `minimap` strip.
 *
 * React renders the elements; `paint(now)` computes the scene (pure, view.ts), redraws the canvas only when
 * the scene changed, and moves the overlays with `transform` (no layout reads in the frame loop). A frame
 * loop runs while something moves: flights, effects, the end-of-hole shot, and motion-on idle effects at
 * ≤ 15 fps. With motion off the canvas is redrawn only on a state change.
 */
import { memo, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { AnimKind } from '../game/anim';
import { isMissKind } from '../game/anim';
import type { Weather } from '../game/weather';
import { VIEW_FLAGS } from './flags';
import { createRenderer, type CanvasLike, type Renderer } from './renderer';
import {
  END_SHOT_MS,
  HOLE_YARDS,
  SIGN_LABEL,
  SIGN_YARDS,
  minimapRect,
  minimapShapes,
  sceneAt,
  type Lie,
  type Rect,
  type Scene,
  IDLE_FRAME_MS,
  haloArtRadius,
  nextIdleChangeMs,
  type SceneFlight,
  type ViewLayout,
} from './view';

const now = () => performance.now();

interface PerfLog {
  frames: { t: number; drawMs: number }[];
  redraws: number;
}
type HookWindow = Window & {
  __longShotScene?: () => Scene | null;
  /** Tests only (with the scene hook): every colour and alpha the renderer has set (AC22, AC31). */
  __longShotColours?: () => { colours: string[]; alphas: number[] } | null;
  __longShotPerf?: PerfLog;
};


/**
 * The effect fields as the renderer draws them: the halo radius in art pixels (3 CSS px) and the effect clock only
 * while an effect runs, and the streak phase only when streaks are drawn, so an idle frame that would paint the same pixels is not redrawn (§3.8).
 */
const drawnFx = (fx: Scene['fx'], streaks: number) => ({
  ...fx,
  t: fx.kind ? fx.t : 0,
  halo: haloArtRadius(fx.halo),
  streakPhase: streaks > 0 ? fx.streakPhase : 0,
});

export interface ViewProps {
  L: ViewLayout;
  weather: Weather;
  phase: 'idle' | 'flying' | 'landed';
  animKind?: AnimKind;
  motionOn: boolean;
  remaining: number;
  lie: Lie;
  holed: boolean;
  pickedUp: boolean;
  /** The stroke in flight (remaining before/after, moved), when the phase is flying. */
  flight: { from: number; to: number; moved: number; at: number } | null;
  flightId: number;
  /** When the current state landed (performance.now), for the end-of-hole shot. */
  landedAt: number | null;
  /** Remaining yards when the last stroke started (the end-of-hole shot eases from there). */
  lastFrom: number | null;
  /** Minimap trace until the next submit. */
  trace: { from: number; to: number } | null;
  /** The reveal panel while up (measured once per reveal), and the finished sheet (measured once at hole end). */
  panelRef: RefObject<HTMLElement | null>;
  revealUp: boolean;
  sheetRef: RefObject<HTMLElement | null>;
  minimapRef: RefObject<HTMLDivElement | null>;
  valueText: string;
  progress: number;
}

const px = (v: number) => `${Math.round(v * 100) / 100}px`;

/** Is this jsdom (no canvas)? Skip creating a 2D context there. */
const NO_CANVAS = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

export function PerspectiveView(props: ViewProps) {
  const { L, phase, animKind, motionOn, holed, remaining } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const signRefs = useRef<(HTMLDivElement | null)[]>([]);
  const markerRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const counterRef = useRef<HTMLDivElement>(null);
  const lastKey = useRef('');
  const lastScene = useRef<Scene | null>(null);
  const lastIdle = useRef(-Infinity);
  const measured = useRef<{ reveal: { id: number; rect: Rect } | null; sheet: { id: number; top: number } | null }>({ reveal: null, sheet: null });
  const propsRef = useRef(props);
  const paintRef = useRef<(t: number, measure?: boolean) => void>(() => {});
  // Loop-2 critic should-fix 5: the newly mounted reveal is measured by a ResizeObserver, which the browser calls
  // after its own layout and before it paints, so the landing render forces no extra layout. Until then the canvas
  // and overlays keep the previous frame (never shown: the observer repaints in the same frame).
  const revealObs = useRef<{ id: number; ro: ResizeObserver } | null>(null);
  useEffect(
    () => () => {
      revealObs.current?.ro.disconnect();
      revealObs.current = null;
    },
    [],
  );

  // The scene hook and perf log (§3.12, §3.8).
  useEffect(() => {
    const w = window as HookWindow;
    if (VIEW_FLAGS.scene) {
      w.__longShotScene = () => {
        // A test may read between the landing render and the observer's callback: measure and paint now.
        if (revealObs.current) paintRef.current(now(), true);
        return lastScene.current;
      };
      w.__longShotColours = () => {
        const r = rendererRef.current;
        return r ? { colours: [...r.colours], alphas: [...r.alphas] } : null;
      };
    }
    if (VIEW_FLAGS.perf && !w.__longShotPerf) w.__longShotPerf = { frames: [], redraws: 0 };
    return () => {
      if (VIEW_FLAGS.scene) {
        delete w.__longShotScene;
        delete w.__longShotColours;
      }
    };
  }, []);

  // §3.8 (loop 2): warm the flight code paths once, right after the play screen's first paint (Tee off), by drawing a
  // few frames of a made-up drive into an offscreen canvas. The first real flight then runs warm (it was the cold
  // first flight that dropped frames under the ×4 throttle). Nothing visible changes and the perf log is not touched.
  useEffect(() => {
    if (NO_CANVAS) return;
    const p = propsRef.current;
    const make = (w: number, h: number) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c as unknown as CanvasLike;
    };
    const warm = createRenderer(make(p.L.storeW, p.L.storeH), make);
    if (!warm) return;
    const base = { L: p.L, weather: p.weather, motionOn: true, lie: 'fairway' as Lie, holed: false, pickedUp: false, endShot: null, reveal: null, trace: null, now: 0 };
    // Post-pass: the whole hole, not only the first drive, so a later stroke's first frames near the creek, the
    // bunkers and the green are not the first time those code paths run (stroke 2 was the slow one), and every lie.
    const legs: [number, number][] = [
      [440, 209],
      [209, 120],
      [120, 30],
    ];
    const jobs: (() => void)[] = [];
    for (const [from, to] of legs) {
      jobs.push(() => {
        for (const t of [0, 200, 600, 1100, 1400]) {
          warm.draw(sceneAt({ ...base, phase: 'flying', remaining: to, flight: { kind: 'shot', from, to, moved: from - to, t } }), p.L);
        }
      });
    }
    jobs.push(() => {
      for (const t of [0, 400, 900]) warm.draw(sceneAt({ ...base, phase: 'flying', remaining: 0, flight: { kind: 'putt', from: 12, to: 0, moved: 12, t } }), p.L);
    });
    jobs.push(() => {
      for (const [lie, remaining] of [['fairway', 209], ['rough', 300], ['bunker', 160], ['green', 12], ['tee', 440]] as [Lie, number][]) {
        warm.draw(sceneAt({ ...base, phase: 'landed', remaining, lie, flight: null }), p.L);
      }
    });
    // All at once, in this one task right after Tee off's first paint (about 20 offscreen draws). Chunking it across
    // timers was tried and dropped: a late chunk could land in a fast first flight.
    for (const job of jobs) job();
  }, []);

  /**
   * Compute the scene at `t` and paint it (canvas if changed, overlays always). `measure`: the panel may be measured
   * now (a layout read) — true from the ResizeObserver, the scene hook, and where ResizeObserver is missing.
   */
  const paint = (t: number, measure = typeof ResizeObserver === 'undefined') => {
    const p = propsRef.current;
    const m = measured.current;
    // Reveal rect: measured once per reveal (layout read outside the frame loop's steady state).
    let reveal: Rect | null = null;
    // The panel is a later sibling, so its ref may not be attached yet in this layout effect; its DOM node is.
    const panel = p.revealUp ? (p.panelRef.current ?? document.querySelector<HTMLElement>('[data-testid="reveal-card"]')) : null;
    const obs = revealObs.current;
    if (obs && (!panel || obs.id !== p.flightId || measure)) {
      obs.ro.disconnect();
      revealObs.current = null;
    }
    if (panel) {
      if (!m.reveal || m.reveal.id !== p.flightId) {
        if (!measure) {
          if (!revealObs.current) {
            const ro = new ResizeObserver(() => paintRef.current(now(), true));
            revealObs.current = { id: p.flightId, ro };
            ro.observe(panel);
          }
          return;
        }
        // Layout size, not the transformed box: the motion-on fade-in starts at scale(0.97) about the centre.
        const b = panel.getBoundingClientRect();
        const w = panel.offsetWidth;
        const h = panel.offsetHeight;
        m.reveal = { id: p.flightId, rect: { x: b.left + b.width / 2 - w / 2, y: b.top + b.height / 2 - h / 2, w, h } };
      }
      reveal = m.reveal.rect;
    }
    let endShot: { sheetTop: number; t: number; fromCamera: number } | null = null;
    if ((p.holed || p.pickedUp) && p.phase !== 'flying') {
      if (!m.sheet || m.sheet.id !== p.flightId) {
        const top = p.sheetRef.current ? p.sheetRef.current.getBoundingClientRect().top : p.L.bandBottom;
        m.sheet = { id: p.flightId, top };
      }
      const from = p.lastFrom ?? p.remaining;
      endShot = { sheetTop: m.sheet.top, t: p.landedAt === null ? END_SHOT_MS : t - p.landedAt, fromCamera: HOLE_YARDS - from };
    }
    let flight: SceneFlight | null = null;
    if (p.phase === 'flying' && p.flight && p.animKind) {
      flight = { kind: p.animKind, from: p.flight.from, to: p.flight.to, moved: p.flight.moved, t: t - p.flight.at };
    }
    const scene = sceneAt({
      L: p.L,
      weather: p.weather,
      phase: p.phase,
      motionOn: p.motionOn,
      remaining: p.remaining,
      lie: p.lie,
      holed: p.holed,
      pickedUp: p.pickedUp,
      flight,
      endShot,
      reveal,
      trace: p.trace,
      now: t,
    });
    lastScene.current = scene;

    // Canvas: only when the drawn scene changed. In flight every frame moves the ball, so the key (a string built
    // every frame, garbage for the GC) is skipped and the frame is drawn (post-pass, §3.8 budget).
    const key =
      scene.state === 'flying'
        ? ''
        : JSON.stringify([scene.cameraYds, scene.ball, scene.trail, scene.signs.map((s) => [s.a, s.postDrawn]), scene.flag, scene.liePatch, scene.wind, drawnFx(scene.fx, scene.wind.streaks), scene.state, p.L.W, p.L.H]);
    if (key === '' || key !== lastKey.current) {
      lastKey.current = key;
      const canvas = canvasRef.current;
      if (canvas && !rendererRef.current && !NO_CANVAS) {
        rendererRef.current = createRenderer(canvas as unknown as CanvasLike, (w, h) => {
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          return c as unknown as CanvasLike;
        });
      }
      const t0 = now();
      rendererRef.current?.draw(scene, p.L);
      const drawMs = now() - t0;
      const perf = (window as HookWindow).__longShotPerf;
      if (perf) {
        perf.redraws++;
        if (perf.frames.length < 20000) perf.frames.push({ t: t0, drawMs });
      }
    }

    // Overlays, by transform only.
    const x0 = p.L.x0;
    scene.signs.forEach((s, i) => {
      const el = signRefs.current[i];
      if (!el) return;
      el.style.transform = `translate(${px(s.rect.x - x0)}, ${px(s.rect.y)})`;
      el.style.width = px(s.rect.w);
      el.style.height = px(s.rect.h);
      el.style.fontSize = px(s.fontPx);
      el.style.visibility = s.visible ? 'visible' : 'hidden';
      el.dataset.visible = s.visible ? 'true' : 'false';
    });
    const marker = markerRef.current;
    if (marker) {
      marker.style.transform = `translate(${px(scene.ball.x - x0 - 5)}, ${px(scene.ball.y - 5)})`;
      marker.style.visibility = p.phase === 'flying' || p.holed ? 'hidden' : 'visible';
    }
    const tag = tagRef.current;
    if (tag && scene.tag) tag.style.transform = `translate(${px(scene.tag.x - x0)}, ${px(scene.tag.y)})`;
    const counter = counterRef.current;
    if (counter && scene.counter) {
      counter.style.transform = `translate(${px(scene.counter.rect.x - x0)}, ${px(scene.counter.rect.y)})`;
      // Never "+0 yds" (M1 rule): the counter stays empty and hidden until the ball has moved a yard.
      const text = scene.counter.value >= 1 ? `+${scene.counter.value} yds` : '';
      if (counter.textContent !== text) counter.textContent = text;
      counter.style.visibility = text ? '' : 'hidden';
    }
    // The minimap is a later sibling: on the first render its ref is not attached yet when this layout effect runs,
    // so fall back to its DOM node (loop-2 critic must-fix 6b: with motion off the dot was never placed).
    const mm = p.minimapRef.current ?? document.querySelector<HTMLDivElement>('[data-testid="minimap"]');
    if (mm) {
      const top = minimapRect(p.L).y;
      // The dot's CSS puts its centre at the strip's top edge; this moves it to the ball's minimap y exactly.
      const dot = mm.querySelector<HTMLElement>('[data-mm="dot"]');
      if (dot) dot.style.transform = `translate(0, ${px(scene.minimap.ballY - top)})`;
      // The svg's group is in column coordinates (minimapShapes), so the trace uses the scene's y directly.
      const trace = mm.querySelector<SVGLineElement>('[data-mm="trace"]');
      if (trace) {
        if (scene.minimap.trace) {
          trace.setAttribute('y1', String(scene.minimap.trace.fromY));
          trace.setAttribute('y2', String(scene.minimap.trace.toY));
          trace.style.display = '';
        } else {
          trace.style.display = 'none';
        }
      }
    }
  };

  // Paint after every render (before the browser paints), so DOM and canvas always agree.
  useLayoutEffect(() => {
    propsRef.current = props;
    paintRef.current = paint;
    paint(now());
  });

  // The frame loop: flights, effects and the end-of-hole shot every frame; idle effects at ≤ 15 fps.
  const ending = (props.holed || props.pickedUp) && phase !== 'flying' && motionOn;
  const animating = phase === 'flying' && motionOn;
  useEffect(() => {
    if (!motionOn && !animating) return;
    // Busy (flight, effect, end-of-hole shot): every animation frame. Idle effects: one frame per IDLE_FRAME_MS,
    // scheduled with a timer so an idle page does not wake every frame (≤ 15 fps, §3.8).
    let frame = 0;
    let timer = 0;
    const tick = () => {
      frame = 0;
      const t = now();
      const p = propsRef.current;
      const endT = p.landedAt === null ? Infinity : t - p.landedAt;
      const busy = (p.phase === 'flying' && p.motionOn) || ((p.holed || p.pickedUp) && p.motionOn && endT <= END_SHOT_MS + 32);
      if (busy || t - lastIdle.current >= IDLE_FRAME_MS - 1) {
        if (!busy) lastIdle.current = t;
        paint(t);
      }
      if (busy) {
        frame = requestAnimationFrame(tick);
      } else {
        // Sleep until the idle picture can next change, and never redraw faster than IDLE_FRAME_MS.
        const wait = Math.max(nextIdleChangeMs(t, lastScene.current?.wind.streaks ?? 0), IDLE_FRAME_MS - (t - lastIdle.current));
        timer = window.setTimeout(() => {
          timer = 0;
          frame = requestAnimationFrame(tick);
        }, wait);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
    // paint reads the latest props through propsRef.
  }, [motionOn, animating, ending, props.flightId]);

  const showCounter = phase === 'flying' && motionOn && animKind !== undefined && !isMissKind(animKind);
  return (
    <div
      className={`hole-progress${motionOn ? ' motion-on' : ''}`}
      data-testid="hole-progress"
      role="progressbar"
      aria-label="Hole progress"
      aria-valuemin={0}
      aria-valuemax={HOLE_YARDS}
      aria-valuenow={props.progress}
      aria-valuetext={props.valueText}
      data-state={phase}
      data-anim-kind={animKind}
    >
      <canvas
        ref={canvasRef}
        className="hole-view"
        data-testid="hole-view"
        aria-hidden="true"
        data-art-px="3"
        data-mode={L.mode}
        width={L.storeW}
        height={L.storeH}
        style={{ width: L.Wc, height: L.H }}
      />
      <div className="view-overlays" aria-hidden="true">
        {SIGN_YARDS.map((y, i) => (
          <div
            key={y}
            ref={(el) => {
              signRefs.current[i] = el;
            }}
            className="yard-sign"
            data-testid="yard-sign"
            data-yards={y}
            data-visible="false"
          >
            {SIGN_LABEL[y]}
          </div>
        ))}
        <div ref={markerRef} className="ball-marker" data-testid="ball-marker" data-yards={holed ? 0 : remaining} data-holed={holed ? 'true' : undefined} />
        {phase !== 'flying' && (
          <div ref={tagRef} className="ball-tag" data-testid="ball-tag">
            {holed ? 'Holed' : `${remaining} yds`}
          </div>
        )}
        {showCounter && <div ref={counterRef} className="yardage-counter" data-testid="yardage-counter" />}
      </div>
    </div>
  );
}

/** The mini-map strip (§3.9): decorative, aria-hidden; the dot and trace are moved by `paint`. */
export const Minimap = memo(function Minimap({ L, hidden, mmRef }: { L: ViewLayout; hidden: boolean; mmRef: RefObject<HTMLDivElement | null> }) {
  const m = minimapRect(L);
  // Inner coordinates: the svg sits inside the 2 px border, so a minimap y maps to (y − m.y − 2).
  const shapes = minimapShapes(L);
  return (
    <div
      ref={mmRef}
      className="minimap"
      data-testid="minimap"
      aria-hidden="true"
      style={{ left: m.x, top: m.y, width: m.w, height: m.h, visibility: hidden ? 'hidden' : 'visible' }}
    >
      <svg width={m.w - 4} height={m.h - 4} viewBox={`0 0 ${m.w - 4} ${m.h - 4}`} shapeRendering="crispEdges" focusable="false">
        <g transform={`translate(${-m.x - 2} ${-m.y - 2})`}>
          {shapes.map((sh, i) => (
            <rect key={i} className={sh.cls} data-mm-band={sh.band} x={sh.rect.x} y={sh.rect.y} width={sh.rect.w} height={sh.rect.h} />
          ))}
          <line data-mm="trace" className="mm-trace" x1={m.x + 10} x2={m.x + 10} y1={0} y2={0} />
        </g>
      </svg>
      <span data-mm="dot" className="mm-dot" />
    </div>
  );
});
