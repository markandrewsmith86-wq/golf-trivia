import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FLIGHT_MS, counterAt, isMissKind, type AnimKind } from '../game/anim';
import { BALL_PIXELS, PAL, buildScenery, creekY, lampPost, type Px } from './art';
import { COUNTER_H, COUNTER_W, TAG_GAP, TAG_H, TAG_W, mapLayout, yAt, type Band, type MapLayout } from './layout';

const rects = (px: Px[], keyPrefix: string) =>
  px.map((p, i) => (
    <rect key={`${keyPrefix}${i}`} x={p.x} y={p.y} width={p.w} height={p.h} fill={p.fill} opacity={p.o} className={p.cls} />
  ));

function Defs({ id, L }: { id: string; L: MapLayout }) {
  return (
    <defs>
      {/* Watercolour wash on pixels: a sparse 2-unit dither of lighter and darker paint (docs/ART.md §3). */}
      <pattern id={`${id}-wash`} width="8" height="8" patternUnits="userSpaceOnUse">
        <rect x="0" y="0" width="2" height="2" fill="#FFFFFF" opacity="0.06" />
        <rect x="4" y="4" width="2" height="2" fill="#FFFFFF" opacity="0.06" />
        <rect x="6" y="0" width="2" height="2" fill="#000000" opacity="0.08" />
        <rect x="2" y="6" width="2" height="2" fill="#000000" opacity="0.08" />
      </pattern>
      <pattern id={`${id}-ground`} width="12" height="12" patternUnits="userSpaceOnUse">
        <rect x="0" y="0" width="2" height="2" fill={PAL.pineDeep} />
        <rect x="6" y="6" width="2" height="2" fill={PAL.pineDeep} />
        <rect x="8" y="2" width="2" height="2" fill={PAL.pineMid} />
        <rect x="2" y="8" width="2" height="2" fill={PAL.pineMid} />
      </pattern>
      <radialGradient id={`${id}-glow`}>
        <stop offset="0%" stopColor={PAL.lamp} stopOpacity="0.3" />
        <stop offset="55%" stopColor={PAL.lamp} stopOpacity="0.1" />
        <stop offset="100%" stopColor={PAL.lamp} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}-halo`}>
        <stop offset="0%" stopColor={PAL.lamp} stopOpacity="0.75" />
        <stop offset="60%" stopColor={PAL.lamp} stopOpacity="0.4" />
        <stop offset="100%" stopColor={PAL.lamp} stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-vignette`} x1="0" x2="1" y1="0" y2="0">
        <stop offset="0%" stopColor={PAL.night} stopOpacity="0.5" />
        <stop offset="14%" stopColor={PAL.night} stopOpacity="0" />
        <stop offset="86%" stopColor={PAL.night} stopOpacity="0" />
        <stop offset="100%" stopColor={PAL.night} stopOpacity="0.5" />
      </linearGradient>
      <linearGradient id={`${id}-moon`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stopColor="#9CC8E6" stopOpacity="0.07" />
        <stop offset="45%" stopColor="#9CC8E6" stopOpacity="0" />
        <stop offset="100%" stopColor={PAL.night} stopOpacity="0.25" />
      </linearGradient>
      <clipPath id={`${id}-clip`}>
        <rect x={0} y={0} width={L.W} height={L.H} />
      </clipPath>
    </defs>
  );
}

/** Static scenery for one layout (memoised: it only changes with the viewport size). */
const Scenery = memo(function Scenery({ id, L, testIds }: { id: string; L: MapLayout; testIds: boolean }) {
  const sc = useMemo(() => buildScenery(L), [L]);
  const tid = (v: string) => (testIds ? v : undefined);
  const full = { x: 0, y: 0, width: L.W, height: L.H };
  return (
    <g clipPath={`url(#${id}-clip)`}>
      <rect {...full} fill={PAL.pine} />
      <rect {...full} fill={`url(#${id}-ground)`} />
      {rects(sc.ground, 'gd')}
      {rects(sc.path, 'pa')}
      {rects(sc.fairway, 'fw')}
      {rects(sc.green, 'gr')}
      {rects(sc.tee, 'te')}
      <rect {...full} fill={`url(#${id}-wash)`} />
      {rects(sc.gorse, 'go')}
      {rects(sc.creek, 'cr')}
      <g className="glints">{rects(sc.glints, 'gl')}</g>
      {rects(sc.bunkers, 'bu')}
      {rects(sc.bridge, 'br')}
      {rects(sc.walls, 'wa')}
      {rects(sc.shrubs, 'sh')}
      {rects(sc.sheep, 'sp')}
      {rects(sc.clubhouse, 'ch')}
      <g className="smoke-puffs">{rects(sc.smoke, 'sm')}</g>
      {rects(sc.trees, 'tr')}
      {sc.windows.map((w, i) => (
        <circle key={`wg${i}`} cx={w.x} cy={w.y} r={20} fill={`url(#${id}-glow)`} />
      ))}
      <rect {...full} fill={`url(#${id}-moon)`} pointerEvents="none" />
      <rect {...full} fill={`url(#${id}-vignette)`} pointerEvents="none" />

      {L.lamps.map((l, i) => (
        <g key={`lamp${i}`}>
          <circle cx={l.x} cy={l.y - 24} r={40} fill={`url(#${id}-glow)`} />
          <g data-testid={tid('map-lamp')}>{rects(lampPost(l.x, l.y), `lp${i}-`)}</g>
        </g>
      ))}

      {L.signs.map((s) => {
        const b = s.rect;
        return (
          <g key={s.yards}>
            <circle cx={b.x + b.w / 2} cy={b.y + b.h / 2} r={30} fill={`url(#${id}-glow)`} opacity={0.6} />
            {/* posts (outside the sign's box) */}
            <rect x={b.x + 10} y={b.y + b.h} width={4} height={6} fill={PAL.ink} />
            <rect x={b.x + b.w - 14} y={b.y + b.h} width={4} height={6} fill={PAL.ink} />
            <rect x={b.x + 11} y={b.y + b.h} width={2} height={5} fill={PAL.woodDark} />
            <rect x={b.x + b.w - 13} y={b.y + b.h} width={2} height={5} fill={PAL.woodDark} />
            <g data-testid={tid('yard-sign')} data-yards={testIds ? s.yards : undefined}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={PAL.ink} />
              <rect x={b.x + 2} y={b.y + 2} width={b.w - 4} height={b.h - 4} fill={PAL.wood} />
              <rect x={b.x + 2} y={b.y + 2} width={b.w - 4} height={1} fill={PAL.woodLight} />
              <rect x={b.x + 4} y={b.y + b.h - 4} width={b.w - 8} height={1} fill={PAL.woodDark} />
              <rect x={b.x + 2} y={b.y + 2} width={2} height={2} fill={PAL.woodDark} />
              <rect x={b.x + b.w - 4} y={b.y + 2} width={2} height={2} fill={PAL.woodDark} />
              <text x={b.x + b.w / 2} y={b.y + b.h / 2 + 4.5} textAnchor="middle" className="sign-text" fill={PAL.cream}>
                {s.label}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
});

/** Flag: pole at cx..cx+2 (its foot is the cup) with a lamp pennant flying left (§9.4). */
function Flag({ id, L, lit, testIds }: { id: string; L: MapLayout; lit: boolean; testIds: boolean }) {
  const { pole: p, pennant: f } = L;
  return (
    <g>
      <circle cx={f.x + 8} cy={f.y + 6} r={lit ? 30 : 20} fill={`url(#${id}-glow)`} opacity={lit ? 1 : 0.8} />
      <g data-testid={testIds ? 'pin-flag' : undefined}>
        <rect x={p.x} y={p.y} width={2} height={p.h} fill={PAL.cream} />
        <rect x={p.x + 2} y={p.y} width={1} height={p.h} fill={PAL.ink} />
        <rect x={f.x} y={f.y} width={f.w} height={f.h} fill={PAL.ink} />
        <rect x={f.x + 2} y={f.y + 2} width={f.w - 2} height={f.h - 4} fill={PAL.lamp} />
        <rect x={f.x + 2} y={f.y + 2} width={f.w - 2} height={2} fill={PAL.lampHi} />
        {/* swallow-tail notch on the flying (left) end */}
        <rect x={f.x} y={f.y + 4} width={4} height={4} fill={PAL.ink} />
      </g>
    </g>
  );
}

export interface Flight {
  kind: AnimKind;
  /** Yards to pin before and after (after = 0 when holed). */
  from: number;
  to: number;
  /** Yards actually moved (the counter's final value). */
  moved: number;
  /** Milliseconds since the stroke was played. */
  t: number;
}

interface Pose {
  y: number;
  lift: number;
  scale: number;
  visible: boolean;
  trail: { y: number; lift: number }[];
  effects: ReactNode;
}

const ease3 = (p: number) => 1 - (1 - p) ** 3;
const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

function puff(cx: number, cy: number, q: number, key: string, colours: [string, string]): ReactNode {
  if (q <= 0 || q >= 1) return null;
  const parts = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const d = 5 + q * (10 + (i % 3) * 4);
    parts.push(
      <rect
        key={`${key}${i}`}
        x={Math.round(cx + Math.cos(a) * d * 1.3) - 1}
        y={Math.round(cy + Math.sin(a) * d - q * 5) - 1}
        width={i % 2 ? 2 : 4}
        height={i % 2 ? 2 : 4}
        fill={i % 3 ? colours[0] : colours[1]}
        opacity={1 - q}
      />,
    );
  }
  return parts;
}

const SAND: [string, string] = [PAL.sand, PAL.sandLight];

function pose(L: MapLayout, f: Flight): Pose {
  const cx = L.cx;
  const yFrom = yAt(L, f.from);
  const yTo = yAt(L, f.to);
  const p = clamp01(f.t / FLIGHT_MS);
  const none: Pose = { y: yFrom, lift: 0, scale: 1, visible: true, trail: [], effects: null };
  const travel = (pp: number, height: number) => ({ y: yFrom + (yTo - yFrom) * ease3(pp), lift: height * Math.sin(Math.PI * pp) });

  switch (f.kind) {
    case 'shot':
    case 'escape': {
      const height = f.kind === 'shot' ? 10 : 6;
      const now = travel(p, height);
      const settle = f.t > FLIGHT_MS ? 3 * Math.sin(Math.PI * clamp01((f.t - FLIGHT_MS) / 200)) : 0;
      const trail = p < 1 ? [1, 2, 3, 4].map((i) => travel(clamp01(p - i * 0.045), height)) : [];
      const scale = f.kind === 'shot' ? 1 + 0.8 * Math.sin(Math.PI * p) : 1 + 0.4 * Math.sin(Math.PI * p);
      return {
        y: now.y,
        lift: now.lift + settle,
        scale,
        visible: true,
        trail,
        effects: f.kind === 'escape' ? puff(cx, yFrom, f.t / 450, 'ep', SAND) : null,
      };
    }
    case 'putt': {
      const pin = Math.round(L.pinY);
      const y = yFrom + (pin - yFrom) * (1 - (1 - p) ** 2);
      const visible = f.t < FLIGHT_MS;
      return { ...none, y, scale: visible ? 1 - 0.3 * clamp01((p - 0.85) / 0.15) : 0, visible };
    }
    case 'miss-rough': {
      const q = clamp01(f.t / 800);
      const hop = 6 * Math.abs(Math.sin(Math.PI * 2 * q)) * (1 - q);
      const tuftsFx = [-8, 0, 8].map((dx, i) => (
        <rect
          key={`tf${i}`}
          x={cx + dx - 1}
          y={Math.round(yFrom - 4 - q * (8 + i * 3))}
          width={2}
          height={4}
          fill={i === 1 ? PAL.roughLight : PAL.rough}
          opacity={1 - q}
        />
      ));
      return { ...none, lift: hop, effects: tuftsFx };
    }
    case 'miss-water': {
      const yCreek = creekY(L, cx);
      const q = clamp01(f.t / 300);
      if (f.t < 300) {
        return { ...none, y: yFrom + (yCreek - yFrom) * q, lift: 10 * Math.sin(Math.PI * q), scale: 1 + 0.3 * Math.sin(Math.PI * q) };
      }
      const rq = clamp01((f.t - 300) / 500);
      const rings = [0, 0.35].map((delay, i) => {
        const k = clamp01((rq - delay) / (1 - delay));
        return k > 0 && k < 1 ? (
          <ellipse
            key={`rp${i}`}
            cx={cx}
            cy={yCreek}
            rx={4 + k * 20}
            ry={2 + k * 9}
            fill="none"
            stroke={PAL.cream}
            strokeWidth={2}
            opacity={0.6 * (1 - k)}
          />
        ) : null;
      });
      const splash = puff(cx, yCreek, rq * 1.6, 'sp', [PAL.waterLight, PAL.cream]);
      return { ...none, visible: f.t >= 800, effects: [rings, splash] };
    }
    case 'miss-bunker': {
      const q = clamp01(f.t / 300);
      return { ...none, lift: 8 * (1 - q), scale: 1 + 0.3 * (1 - q), effects: puff(cx, yFrom, (f.t - 250) / 550, 'bp', SAND) };
    }
    case 'miss-putt': {
      const q = clamp01(f.t / 800);
      const lip = Math.round(L.pinY) + 6;
      return { ...none, y: yFrom + (lip - yFrom) * Math.sin(Math.PI * q) };
    }
    case 'escape-miss':
      return { ...none, lift: 3 * Math.sin(Math.PI * clamp01(f.t / 300)), effects: puff(cx, yFrom, f.t / 600, 'xp', SAND) };
  }
}

/** A patch of the lie under the resting ball, so the map shows a bunker or rough lie too. */
function LiePatch({ lie, x, y }: { lie: string; x: number; y: number }) {
  if (lie === 'bunker') {
    return (
      <g>
        <rect x={x - 16} y={y - 8} width={32} height={16} fill={PAL.ink} />
        <rect x={x - 12} y={y - 10} width={24} height={20} fill={PAL.ink} />
        <rect x={x - 14} y={y - 6} width={28} height={12} fill={PAL.sand} />
        <rect x={x - 10} y={y - 8} width={20} height={16} fill={PAL.sand} />
        <rect x={x - 10} y={y - 8} width={20} height={2} fill={PAL.sandDark} />
        <rect x={x - 8} y={y + 4} width={2} height={2} fill={PAL.sandLight} />
        <rect x={x + 8} y={y + 2} width={2} height={2} fill={PAL.sandLight} />
      </g>
    );
  }
  if (lie === 'rough') {
    return (
      <g>
        {[-14, -10, -6, 6, 10, 14, -2, 2].map((dx, i) => (
          <rect key={i} x={x + dx} y={y - 4 + (i % 3) * 2} width={2} height={6} fill={i % 2 ? PAL.roughLight : PAL.rough} />
        ))}
      </g>
    );
  }
  return null;
}

/** A lit tag (lamp fill, ink outline, night text) with its left edge at x, centred on y. */
function LitTag({ x, y, w, h, text, cls, testId }: { x: number; y: number; w: number; h: number; text: string; cls: string; testId: string }) {
  const top = Math.round(y - h / 2);
  return (
    <g data-testid={testId}>
      <rect x={x} y={top} width={w} height={h} fill={PAL.ink} />
      <rect x={x + 2} y={top + 2} width={w - 4} height={h - 4} fill={PAL.lamp} />
      <rect x={x + 2} y={top + 2} width={w - 4} height={2} fill={PAL.lampHi} />
      <text x={x + w / 2} y={top + h / 2 + (h > 20 ? 5.5 : 4.5)} textAnchor="middle" className={cls} fill={PAL.night}>
        {text}
      </text>
    </g>
  );
}

interface MapProps {
  L: MapLayout;
  /** Lie id at rest (tee, fairway, rough, bunker, green, holed, picked-up). */
  lie: string;
  /** Yards to pin shown at rest (the landed state), 0 when holed. */
  remaining: number;
  holed: boolean;
  /** Present while the ball is flying or a miss effect plays (motion on). */
  flight: Flight | null;
  state: 'idle' | 'flying' | 'landed';
  animKind?: AnimKind;
  motionOn: boolean;
  pickedUp: boolean;
}

/** The scenery, signs, lamps and flag: re-rendered only when the viewport or the holed state changes. */
const StaticMap = memo(function StaticMap({ L, holed }: { L: MapLayout; holed: boolean }) {
  return (
    <svg className="map-static" viewBox={`0 0 ${L.W} ${L.H}`} width={L.W} height={L.H} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <Defs id="hm" L={L} />
      <Scenery id="hm" L={L} testIds />
      <Flag id="hm" L={L} lit={holed} testIds />
    </svg>
  );
});

/** The full-bleed hole map with the ball: `hole-progress` (spec §7.3, §9.4). */
export function HoleMap({ L, lie, remaining, holed, flight, state, animKind, motionOn, pickedUp }: MapProps) {
  const cx = L.cx;
  const progress = holed ? 440 : 440 - remaining;
  const restY = yAt(L, holed ? 0 : remaining);
  const p = flight ? pose(L, flight) : null;
  const ballY = p ? p.y : restY;
  const lift = p ? p.lift : 0;
  const scale = p ? p.scale : 1;
  const ballVisible = p ? p.visible : !holed;
  const drawnY = Math.round(ballY - lift);
  const showCounter = flight && !isMissKind(flight.kind);
  let valueText = `${remaining} yds to pin`;
  if (holed) valueText = 'Holed';
  else if (pickedUp) valueText = `Picked up, ${remaining} yds to pin`;

  return (
    <div
      className={`hole-progress${motionOn ? ' motion-on' : ''}`}
      data-testid="hole-progress"
      role="progressbar"
      aria-label="Hole progress"
      aria-valuemin={0}
      aria-valuemax={440}
      aria-valuenow={progress}
      aria-valuetext={valueText}
      data-state={state}
      data-anim-kind={animKind}
    >
      {/* Static scenery in its own layer, so a flight frame only repaints the light live layer above it. */}
      <StaticMap L={L} holed={holed} />
      <svg className="map-live" viewBox={`0 0 ${L.W} ${L.H}`} width={L.W} height={L.H} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id="hl-glow">
            <stop offset="0%" stopColor={PAL.lamp} stopOpacity="0.3" />
            <stop offset="55%" stopColor={PAL.lamp} stopOpacity="0.1" />
            <stop offset="100%" stopColor={PAL.lamp} stopOpacity="0" />
          </radialGradient>
          <radialGradient id="hl-halo">
            <stop offset="0%" stopColor={PAL.lamp} stopOpacity="0.75" />
            <stop offset="60%" stopColor={PAL.lamp} stopOpacity="0.4" />
            <stop offset="100%" stopColor={PAL.lamp} stopOpacity="0" />
          </radialGradient>
        </defs>
        {!holed && <LiePatch lie={lie} x={cx} y={restY} />}

        {/* The shadow stays on the ground while the ball rises (top-down arc). */}
        {ballVisible && <ellipse cx={cx + lift * 0.5} cy={ballY + 4} rx={6} ry={3} fill={PAL.ink} opacity={0.5} />}
        {ballVisible && <circle cx={cx} cy={drawnY} r={22} fill="url(#hl-glow)" />}
        {p?.trail.map((d, i) => (
          <rect
            key={`trail${i}`}
            x={cx - 2 + (i % 2)}
            y={Math.round(d.y - d.lift) - 2}
            width={4 - Math.floor(i / 2)}
            height={4 - Math.floor(i / 2)}
            fill={i === 0 ? PAL.ball : PAL.lamp}
            opacity={0.85 - i * 0.18}
          />
        ))}
        {p?.effects}

        <g
          data-testid="ball-marker"
          data-yards={holed ? 0 : remaining}
          data-holed={holed ? 'true' : undefined}
          transform={`translate(${cx} ${drawnY})`}
          visibility={ballVisible ? 'visible' : 'hidden'}
        >
          <circle r={11} fill="url(#hl-halo)" className={state !== 'flying' && motionOn ? 'halo pulse' : 'halo'} />
          <g transform={`scale(${scale})`}>{rects(BALL_PIXELS, 'ball')}</g>
        </g>

        {state !== 'flying' && (
          <LitTag
            testId="ball-tag"
            x={cx + TAG_GAP}
            y={holed ? Math.round(L.pinY) : restY}
            w={TAG_W}
            h={TAG_H}
            text={holed ? 'Holed' : `${remaining} yds`}
            cls="tag-text"
          />
        )}
        {showCounter && (
          <LitTag
            testId="yardage-counter"
            x={cx + TAG_GAP}
            y={drawnY}
            w={COUNTER_W}
            h={COUNTER_H}
            text={`+${counterAt(flight.moved, flight.t)} yds`}
            cls="counter-text"
          />
        )}
      </svg>
    </div>
  );
}

/**
 * The four hazard plates over the map, in the left lane (§7.3, §9.4). A sibling of `hole-progress`.
 * `hidden` lists the plates a reveal panel would cut through; they step out of sight while it is up.
 */
export function HazardLegend({ L, hidden = [] }: { L: MapLayout; hidden?: readonly Band[] }) {
  return (
    <ul className="hazard-legend" data-testid="hazard-legend" aria-label="Hazards">
      {L.labels.map((l) => (
        <li
          key={l.band}
          className="hazard-label"
          data-testid="hazard-label"
          data-band={l.band}
          style={{
            left: l.rect.x,
            top: l.rect.y,
            width: l.rect.w,
            height: l.rect.h,
            // Hidden while a reveal panel would cut through it (§7.5).
            visibility: hidden.includes(l.band) ? 'hidden' : undefined,
          }}
        >
          <span className="hl-name">{l.name}</span> <span className="hl-range">{l.range}</span>
        </li>
      ))}
    </ul>
  );
}

/** Decorative preview of the hole for the start screen (aria-hidden, no test ids), sized to its box. */
export function HolePreview() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 390, h: 440 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  // A layout whose hole (flag top to clubhouse) exactly fills the box: pinY = 152, view from y 108.
  const L = useMemo(() => mapLayout(box.w, Math.max(box.h, 260) + 244), [box.w, box.h]);
  const top = Math.round(L.pinY) - 44;
  return (
    <div className="start-preview" data-testid="start-preview" aria-hidden="true" ref={ref}>
      <svg
        viewBox={`0 ${top} ${L.W} ${box.h}`}
        width="100%"
        height="100%"
        shapeRendering="crispEdges"
        focusable="false"
        preserveAspectRatio="xMidYMin slice"
      >
        <Defs id="pv" L={L} />
        <Scenery id="pv" L={L} testIds={false} />
        <Flag id="pv" L={L} lit={false} testIds={false} />
        <g transform={`translate(${L.cx} ${yAt(L, 440)})`}>
          <circle r={22} fill="url(#pv-glow)" />
          <circle r={11} fill="url(#pv-halo)" className="halo" />
          {rects(BALL_PIXELS, 'pb')}
        </g>
      </svg>
    </div>
  );
}
