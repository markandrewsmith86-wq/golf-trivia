/** M2 §3: view geometry, motion helpers and the renderer (acceptance criteria 17–23). */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { animationPlan, counterAt, type AnimKind } from '../game/anim';
import type { ShotEvent } from '../game/engine';
import { weatherById, type Weather } from '../game/weather';
import { GLOW_ALPHAS, PALETTE, TOKENS, createRenderer, wash, type CanvasLike, type Ctx2D } from './renderer';
import {
  BALL_R,
  BALL_MIN_R,
  COUNTER_FLAG_GAP,
  minimapShapes,
  minimapY,
  HALO_PERIOD_MS,
  IDLE_FRAME_MS,
  TWINKLE_MS,
  haloArtRadius,
  nextIdleChangeMs,
  COUNTER_H,
  SHOT_F,
  TAG_H,
  apexYds,
  cameraProgress,
  endShotCamera,
  groundProgress,
  intersects,
  minimapRect,
  near,
  project,
  sceneAt,
  viewLayout,
  weatherPlateRect,
  type Lie,
  type SceneInput,
  type ViewLayout,
} from './view';

const W = (id: string): Weather => weatherById(id)!;
const VIEWPORTS: [number, number][] = [
  [390, 844],
  [414, 896],
  [1280, 800],
  [375, 667],
  [375, 548],
  [320, 568],
  [1280, 600],
  [390, 500],
  [320, 500],
];

function input(L: ViewLayout, over: Partial<SceneInput> = {}): SceneInput {
  return {
    L,
    weather: W('calm'),
    phase: 'landed',
    motionOn: false,
    remaining: 440,
    lie: 'tee',
    holed: false,
    pickedUp: false,
    flight: null,
    endShot: null,
    reveal: null,
    trace: null,
    now: 0,
    ...over,
  };
}

describe('B. layout and projection (§3.2, §3.3)', () => {
  it('AC17: viewLayout returns every cell of the §3.2 table and the mode boundaries', () => {
    const table: [number, number, string, number, number, number, number, number, string][] = [
      [390, 844, 'regular', 124, 612, 246, 548, 232, '130×282'],
      [414, 896, 'regular', 124, 664, 259, 600, 232, '138×299'],
      [1280, 800, 'regular', 124, 568, 235, 504, 232, '160×267'],
      [375, 667, 'compact', 84, 499, 175, 463, 232, '125×223'],
      [375, 548, 'compact', 84, 380, 149, 344, 232, '125×183'],
      [320, 568, 'compact', 84, 400, 154, 364, 232, '107×190'],
      [1280, 600, 'compact', 84, 432, 161, 396, 232, '160×200'],
      [390, 500, 'compact', 84, 332, 139, 296, 185, '130×167'],
      [320, 500, 'compact', 84, 332, 139, 296, 185, '107×167'],
    ];
    for (const [w, h, mode, bandTop, bandBottom, horizonY, ballY, revealMax, store] of table) {
      const L = viewLayout(w, h);
      expect([L.mode, L.bandTop, L.bandBottom, L.horizonY, L.ballY, L.revealMax, `${L.storeW}×${L.storeH}`], `${w}×${h}`).toEqual([
        mode,
        bandTop,
        bandBottom,
        horizonY,
        ballY,
        revealMax,
        store,
      ]);
      expect(L.K).toBeCloseTo(Math.min(w, 480) / 78, 10);
      expect(L.x0).toBe((w - Math.min(w, 480)) / 2);
    }
    expect(viewLayout(390, 720).mode).toBe('regular');
    expect(viewLayout(390, 719).mode).toBe('compact');
    expect(viewLayout(359, 844).mode).toBe('compact');
    expect(viewLayout(360, 844).mode).toBe('regular');
  });

  it('AC18: project gives the §3.3 values; y strictly decreasing in a (a ≥ −40); x symmetric in lat', () => {
    const L = viewLayout(390, 844);
    expect([0, 50, 100, 200, 440].map((a) => project(L, a).y)).toEqual([548, 447, 397, 347, 302]);
    expect(project(L, 0, -24).x).toBe(75);
    const S = viewLayout(375, 548);
    expect([0, 100, 440].map((a) => project(S, a).y)).toEqual([344, 247, 185]);
    for (const Lx of [L, S]) {
      // Strictly decreasing on the unrounded projection; the rounded y never increases.
      for (let a = -40; a < 1000; a++) {
        expect(Lx.horizonY + (Lx.ballY - Lx.horizonY) * (100 / (101 + a))).toBeLessThan(Lx.horizonY + (Lx.ballY - Lx.horizonY) * (100 / (100 + a)));
        expect(project(Lx, a + 1).y).toBeLessThanOrEqual(project(Lx, a).y);
      }
      for (const a of [-30, 0, 77, 300]) {
        for (const lat of [1, 18, 24, 40]) {
          // Symmetric about cx (exactly before rounding; the half-up rounding can move one side by ≤ 1 px).
          expect(Math.abs(project(Lx, a, lat).x + project(Lx, a, -lat).x - 2 * Lx.cx)).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('B. motion helpers (§3.6)', () => {
  it('AC19: counterAt, apex and the flight constraints over moved 1–310, t 0–1500 and every viewport', () => {
    for (const moved of [1, 50, 238, 310]) {
      expect(counterAt(moved, 0)).toBe(0);
      let prev = 0;
      for (let t = 0; t <= 1500; t += 5) {
        const v = counterAt(moved, t);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
        if (t >= SHOT_F) expect(v).toBe(moved);
      }
    }
    expect(apexYds(238, W('calm'))).toBe(24);
    expect(apexYds(238, W('strong-head'))).toBeCloseTo(27.6, 10);
    expect(apexYds(238, W('strong-tail'))).toBeCloseTo(21.6, 10);
    expect(apexYds(10, W('calm'))).toBe(3);
    expect(apexYds(400, W('calm'))).toBe(30);
    expect(groundProgress(600)).toBe(0.75);
    expect(cameraProgress(150)).toBe(0);
    expect(cameraProgress(1500)).toBe(1);

    let checks = 0;
    const bad: string[] = [];
    const fail = (m: string) => {
      if (bad.length < 20) bad.push(m);
    };
    for (const [w, h] of VIEWPORTS) {
      const L = viewLayout(w, h);
      for (const weather of [W('calm'), W('strong-head')]) {
        for (let moved = 1; moved <= 310; moved++) {
          let prevCam = -Infinity;
          for (let t = 0; t <= 1500; t += 10) {
            const sc = sceneAt(input(L, { weather, phase: 'flying', motionOn: true, flight: { kind: 'shot', from: 440, to: 440 - moved, moved, t } }));
            const at = `${w}×${h} ${weather.id} moved ${moved} t ${t}`;
            if (sc.ball.yds - sc.cameraYds < 0) fail(`${at}: a_b < 0`);
            if (sc.cameraYds < prevCam) fail(`${at}: camera went back`);
            prevCam = sc.cameraYds;
            if (t >= 1500 && sc.cameraYds !== moved) fail(`${at}: camera ${sc.cameraYds} at landing`);
            if (sc.ball.y < L.bandTop + 8 || sc.ball.y > L.bandBottom) fail(`${at}: ball y ${sc.ball.y}`);
            if (Math.abs(sc.ball.x - (L.x0 + L.cx)) > 0.5) fail(`${at}: ball x ${sc.ball.x}`);
            const c = sc.counter!.rect;
            if (c.y < L.bandTop || c.y + c.h > L.bandBottom) fail(`${at}: counter ${JSON.stringify(c)}`);
            // Loop-2 critic must-fix 8: the ball is never under 3 CSS px, and the counter never on the flag.
            if (sc.ball.r < BALL_MIN_R) fail(`${at}: ball r ${sc.ball.r}`);
            if (near(c, sc.flag.rect, COUNTER_FLAG_GAP)) fail(`${at}: counter ${JSON.stringify(c)} on the flag ${JSON.stringify(sc.flag.rect)}`);
            checks++;
          }
        }
      }
    }
    expect(bad).toEqual([]);
    expect(checks).toBe(9 * 2 * 310 * 151);
  }, 120_000);

  it('AC20: animationPlan: shot 1500, escape 1300, putt 1300, every miss 1000, motion off 0', () => {
    const want: [ShotEvent, AnimKind, number][] = [
      ['full-shot', 'shot', 1500],
      ['escape', 'escape', 1300],
      ['putt', 'putt', 1300],
      ['wrong-rough', 'miss-rough', 1000],
      ['wrong-water', 'miss-water', 1000],
      ['wrong-bunker', 'miss-bunker', 1000],
      ['wrong-putt', 'miss-putt', 1000],
      ['escape-wrong-1', 'escape-miss', 1000],
      ['escape-wrong-2', 'escape-miss', 1000],
    ];
    for (const [e, kind, ms] of want) {
      expect(animationPlan(e, true)).toEqual({ kind, landMs: ms });
      expect(animationPlan(e, false)).toEqual({ kind, landMs: 0 });
    }
  });
});

const lieAt = (r: number): Lie => (r <= 30 ? 'green' : r === 440 ? 'tee' : 'fairway');

describe('B. the scene at rest (§3.4, §3.5)', () => {
  it('AC21: tag, signs, flag and the end-of-hole shot for every r 3–440, holed and picked up, at every viewport', () => {
    for (const [w, h] of VIEWPORTS) {
      const L = viewLayout(w, h);
      const plate = { ...weatherPlateRect(L, Math.min(240, L.Wc - 60)), x: weatherPlateRect(L).x + L.x0 };
      const mm = { ...minimapRect(L), x: minimapRect(L).x + L.x0 };
      const cases: Partial<SceneInput>[] = [];
      for (let r = 3; r <= 440; r++) cases.push({ remaining: r, lie: lieAt(r) });
      cases.push({ remaining: 0, lie: 'green', holed: true, endShot: { sheetTop: L.bandBottom, t: 600, fromCamera: 420 } });
      cases.push({ remaining: 120, lie: 'fairway', pickedUp: true, endShot: { sheetTop: L.bandBottom, t: 600, fromCamera: 320 } });
      for (const c of cases) {
        const sc = sceneAt(input(L, c));
        const label = `${w}×${h} r${c.remaining}${c.holed ? ' holed' : ''}${c.pickedUp ? ' picked up' : ''}`;
        const tag = sc.tag!;
        expect(tag.y, label).toBeGreaterThanOrEqual(L.bandTop);
        expect(tag.y + TAG_H, label).toBeLessThanOrEqual(L.bandBottom);
        for (const s of sc.signs) {
          if (!s.visible) continue;
          expect(intersects(tag, s.rect), `${label}: tag vs sign ${s.yards}`).toBe(false);
          expect(s.fontPx).toBe(Math.floor(18 * Math.sqrt(100 / (100 + s.a)) + 0.5));
          expect(s.fontPx).toBeGreaterThanOrEqual(11);
          expect(s.rect.x + s.rect.w, `${label}: sign ${s.yards} right edge`).toBeLessThan(L.x0 + L.cx - 12);
        }
        expect(intersects(tag, plate), `${label}: tag vs weather plate`).toBe(false);
        expect(intersects(tag, mm), `${label}: tag vs minimap`).toBe(false);
        expect(sc.flag.rect.y, `${label}: flag top`).toBeGreaterThanOrEqual(L.bandTop + 4);
        expect(sc.flag.rect.x, label).toBeLessThanOrEqual(sc.flag.poleX);
        expect(sc.flag.side).toBe('left');
      }
    }
    // endShotCamera puts the cup or the ball at min(ballY, sheetTop − 40) ± 1.
    for (const [w, h, sheetTop] of [
      [390, 844, 524],
      [375, 548, 288],
      [390, 500, 240],
    ]) {
      const L = viewLayout(w, h);
      const yEnd = Math.min(L.ballY, sheetTop - 40);
      const cHoled = endShotCamera(L, sheetTop, 0);
      expect(Math.abs(project(L, 440 - cHoled).y - yEnd), `${w}×${h} holed`).toBeLessThanOrEqual(1);
      for (const r of [3, 60, 200, 440]) {
        const c = endShotCamera(L, sheetTop, r);
        expect(Math.abs(project(L, 440 - r - c).y - yEnd), `${w}×${h} r${r}`).toBeLessThanOrEqual(1);
      }
      const holed = sceneAt(input(L, { remaining: 0, lie: 'green', holed: true, endShot: { sheetTop, t: 600, fromCamera: 420 } }));
      expect(Math.abs(holed.flag.footY - yEnd)).toBeLessThanOrEqual(1);
      expect(holed.flag.rect.y).toBeGreaterThanOrEqual(L.bandTop + 4);
      expect(holed.tag!.y + TAG_H).toBeLessThanOrEqual(sheetTop);
      expect(holed.ball.visible).toBe(false);
    }
  });

  it('§3.10: a sign within 8 px of the reveal panel is hidden and its post is not drawn', () => {
    const L = viewLayout(390, 844);
    const panel = { x: 8, y: L.bandTop + 8, w: 374, h: 232 };
    for (let r = 3; r <= 440; r += 3) {
      const sc = sceneAt(input(L, { remaining: r, lie: lieAt(r), reveal: panel }));
      for (const s of sc.signs) {
        if (s.visible) expect(near(s.rect, panel, 8)).toBe(false);
        expect(s.postDrawn).toBe(s.visible);
      }
    }
  });
});

describe('B. renderer (§3.1, §3.11)', () => {
  /** A mock 2D context that records every call and every style set. */
  function mockCanvas(log: { calls: Set<string>; styles: string[]; alphas: number[] }): CanvasLike {
    const ctx: Record<string, unknown> = {};
    const target = {
      _fill: '',
      _stroke: '',
      _alpha: 1,
      imageSmoothingEnabled: true,
    };
    const proxy = new Proxy(ctx, {
      get(_t, prop: string) {
        if (prop === 'fillStyle') return target._fill;
        if (prop === 'strokeStyle') return target._stroke;
        if (prop === 'globalAlpha') return target._alpha;
        if (prop === 'imageSmoothingEnabled') return target.imageSmoothingEnabled;
        if (prop === 'createPattern') return () => ({ pattern: true });
        return (..._args: unknown[]) => {
          log.calls.add(prop);
        };
      },
      set(_t, prop: string, value) {
        if (prop === 'fillStyle' || prop === 'strokeStyle') {
          if (typeof value === 'string') log.styles.push(value);
          if (prop === 'fillStyle') target._fill = value;
          else target._stroke = value;
        } else if (prop === 'globalAlpha') {
          log.alphas.push(value);
          target._alpha = value;
        } else if (prop === 'imageSmoothingEnabled') {
          target.imageSmoothingEnabled = value;
        } else {
          log.calls.add(`set:${prop}`);
        }
        return true;
      },
    });
    return { width: 0, height: 0, getContext: () => proxy as unknown as Ctx2D };
  }

  it('AC22: over a full flight and every miss effect the renderer draws no text, uses palette colours only and imports no question data', () => {
    const log = { calls: new Set<string>(), styles: [] as string[], alphas: [] as number[] };
    const r = createRenderer(mockCanvas(log), () => mockCanvas(log))!;
    const L = viewLayout(390, 844);
    const kinds: [AnimKind, number, number][] = [
      ['shot', 440, 238],
      ['escape', 160, 50],
      ['putt', 20, 20],
      ['miss-rough', 440, 0],
      ['miss-water', 258, 0],
      ['miss-bunker', 160, 0],
      ['miss-putt', 20, 0],
      ['escape-miss', 160, 0],
    ];
    for (const weather of [W('calm'), W('strong-head'), W('breeze-tail')]) {
      for (const [kind, from, moved] of kinds) {
        for (let t = 0; t <= 1500; t += 50) {
          r.draw(sceneAt(input(L, { weather, phase: 'flying', motionOn: true, now: t, flight: { kind, from, to: from - moved, moved, t } })), L);
        }
      }
      for (const lie of ['tee', 'fairway', 'rough', 'bunker', 'green'] as const) {
        r.draw(sceneAt(input(L, { weather, motionOn: true, now: 999, remaining: lie === 'green' ? 12 : 160, lie })), L);
      }
    }
    expect(log.calls.has('fillText')).toBe(false);
    expect(log.calls.has('strokeText')).toBe(false);
    expect([...log.calls].filter((c) => /text|font/i.test(c))).toEqual([]);
    expect(log.styles.length).toBeGreaterThan(1000);
    const bad = [...new Set(log.styles)].filter((c) => !PALETTE.has(c));
    expect(bad).toEqual([]);
    for (const c of r.colours) expect(PALETTE.has(c), c).toBe(true);
    for (const a of log.alphas) expect(a === 1 || GLOW_ALPHAS.includes(a), `alpha ${a}`).toBe(true);
    expect(wash(TOKENS.ink)).toMatch(/^#[0-9A-F]{6}$/);

    // No question data reaches the renderer: neither it nor anything it imports (value imports) touches the questions.
    const here = dirname(new URL(import.meta.url).pathname);
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gm)) {
        const spec = m[1];
        expect(spec, `${file} imports ${spec}`).not.toMatch(/questions|m1-questions/);
        if (spec.startsWith('.') && !spec.endsWith('.json')) {
          const base = resolve(dirname(file), spec);
          visit([`${base}.ts`, `${base}.tsx`].find((f) => { try { readFileSync(f); return true; } catch { return false; } })!);
        }
      }
    };
    visit(resolve(here, 'renderer.ts'));
    visit(resolve(here, 'view.ts'));
    expect(seen.size).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('AC23: during the §7.1 stroke 1 flight the ground rolls towards the viewer and the horizon never moves', () => {
    for (const [w, h] of [[390, 844], [375, 548]] as const) {
      const L = viewLayout(w, h);
      let prev: Record<number, number> = {};
      let horizon = -1;
      for (let t = 0; t <= 1500; t += 10) {
        const sc = sceneAt(input(L, { weather: W('strong-head'), phase: 'flying', motionOn: true, flight: { kind: 'shot', from: 440, to: 209, moved: 231, t } }));
        if (horizon < 0) horizon = sc.horizonY;
        expect(sc.horizonY).toBe(horizon);
        const next: Record<number, number> = {};
        for (const s of sc.signs) {
          if (s.a < 0) continue;
          next[s.yards] = s.post.y;
          if (prev[s.yards] !== undefined) expect(s.post.y, `sign ${s.yards} at ${t}`).toBeGreaterThanOrEqual(prev[s.yards]);
        }
        prev = next;
      }
    }
  });

  it('the scene keeps the ball 5 px at rest, its tag 12 px right of it and the counter centred on the ball', () => {
    const L = viewLayout(390, 844);
    const sc = sceneAt(input(L, { remaining: 202, lie: 'fairway' }));
    expect(sc.ball).toMatchObject({ x: 195, y: 548, r: BALL_R, visible: true });
    expect(sc.tag).toEqual({ x: 207, y: 539, w: 64, h: 18 });
    const f = sceneAt(input(L, { phase: 'flying', motionOn: true, flight: { kind: 'shot', from: 440, to: 202, moved: 238, t: 600 } }));
    expect(Math.abs(f.counter!.rect.y + COUNTER_H / 2 - f.ball.y)).toBeLessThanOrEqual(16);
    expect(f.trail.length).toBeGreaterThanOrEqual(3);
    expect(f.shadow.y).toBeGreaterThanOrEqual(f.ball.y);
  });
});

describe('loop-2 critic must-fixes 6 and 8 (minimap, ball in flight)', () => {
  it('every flight frame from any lie: ball r ≥ 3 CSS px, the counter ≥ 12 px clear of the flag rect, centred on the ball', () => {
    const bad: string[] = [];
    for (const [w, h] of VIEWPORTS) {
      const L = viewLayout(w, h);
      for (const weather of [W('calm'), W('strong-head'), W('strong-tail')]) {
        for (const from of [440, 371, 300, 209, 160, 120, 76, 45]) {
          for (let moved = 1; moved <= from - 3; moved += 3) {
            for (const kind of ['shot', 'escape'] as const) {
              for (let t = 0; t <= (kind === 'shot' ? 1500 : 1300); t += 20) {
                const sc = sceneAt(input(L, { weather, phase: 'flying', motionOn: true, flight: { kind, from, to: from - moved, moved, t } }));
                const at = `${w}×${h} ${weather.id} ${kind} from ${from} moved ${moved} t ${t}`;
                if (sc.ball.r < 3) bad.push(`${at}: r ${sc.ball.r}`);
                const c = sc.counter!.rect;
                if (near(c, sc.flag.rect, 12)) bad.push(`${at}: counter on flag`);
                if (Math.abs(c.y + c.h / 2 - sc.ball.y) > 16 && c.y > L.bandTop && c.y + c.h < L.bandBottom) bad.push(`${at}: counter off the ball`);
                if (c.x < sc.ball.x + 12) bad.push(`${at}: counter left of ball + 12`);
                if (bad.length > 10) break;
              }
            }
          }
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
  }, 120_000);

  it('a putt shrinks into the cup but the visible ball is never drawn under 3 CSS px', () => {
    const L = viewLayout(390, 844);
    for (let t = 0; t <= 1300; t += 10) {
      const sc = sceneAt(input(L, { phase: 'flying', motionOn: true, remaining: 0, lie: 'green', holed: true, flight: { kind: 'putt', from: 20, to: 0, moved: 20, t } }));
      if (sc.ball.visible) expect(sc.ball.r, `t ${t}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('minimap bands span |y(r0) − y(r1)| from the smaller y, inside the strip; the pin is not amber', () => {
    for (const [w, h] of VIEWPORTS) {
      const L = viewLayout(w, h);
      const m = minimapRect(L);
      const shapes = minimapShapes(L);
      const of = (band: string) => shapes.filter((s) => s.band === band);
      const span = (r0: number, r1: number) => Math.abs(minimapY(L, r0) - minimapY(L, r1));
      expect(of('rough')[0].rect).toMatchObject({ y: minimapY(L, 341), h: span(341, 440) });
      expect(of('fairway')[0].rect).toMatchObject({ y: minimapY(L, 31), h: span(31, 420) });
      expect(of('green')[0].rect).toMatchObject({ y: minimapY(L, 0), h: span(0, 30) });
      expect(of('rough')[0].rect.h).toBeGreaterThan(20);
      expect(of('fairway')[0].rect.h).toBeGreaterThan(100);
      expect(of('water').length).toBeGreaterThanOrEqual(2);
      // Post-pass should-fix 8: the creek is one unbroken diagonal, each 2-px step touching the one before.
      const wtr = of('water').map((s) => s.rect);
      for (let i = 1; i < wtr.length; i++) {
        expect(Math.abs(wtr[i].y - wtr[i - 1].y), `${w}×${h} creek step ${i} (y)`).toBeLessThanOrEqual(2);
        expect(wtr[i].x - (wtr[i - 1].x + wtr[i - 1].w), `${w}×${h} creek step ${i} (x)`).toBeLessThanOrEqual(0);
      }
      const wy0 = Math.min(...wtr.map((r) => r.y));
      const wy1 = Math.max(...wtr.map((r) => r.y + r.h));
      expect(wy1 - wy0, `${w}×${h} creek length`).toBeGreaterThanOrEqual(Math.abs(minimapY(L, 205) - minimapY(L, 335)));
      expect(of('sand')).toHaveLength(4);
      for (const s of shapes) {
        const r = s.rect;
        expect(r.h, `${w}×${h} ${s.band}`).toBeGreaterThan(0);
        expect(r.x >= m.x + 2 && r.x + r.w <= m.x + m.w - 2 && r.y >= m.y + 2 && r.y + r.h <= m.y + m.h - 2, `${w}×${h} ${s.band} ${JSON.stringify(r)} inside ${JSON.stringify(m)}`).toBe(true);
      }
      // The pin is a cream pole with a coral pennant (CSS classes mm-pole, mm-pin); the ball dot is the amber lamp.
      expect(of('pin')[0].cls).toBe('mm-pin');
    }
    const css = readFileSync(resolve(dirname(new URL(import.meta.url).pathname), '../index.css'), 'utf8');
    expect(css).toMatch(/\.mm-pin\s*\{\s*fill:\s*var\(--error\)/);
    expect(css).toMatch(/\.mm-dot\s*\{[^}]*background:\s*var\(--lamp\)/);
  });
});

describe('§3.8 idle redraws: the idle loop sleeps until the picture can change', () => {
  const halo = (t: number) => haloArtRadius(0.95 + 0.05 * Math.cos((2 * Math.PI * t) / HALO_PERIOD_MS));
  const twinkle = (t: number) => Math.floor(t / TWINKLE_MS);
  it('wakes every idle frame (≤ 15 fps) while wind streaks move', () => {
    expect(nextIdleChangeMs(0, 8)).toBe(IDLE_FRAME_MS);
    expect(IDLE_FRAME_MS).toBeGreaterThanOrEqual(1000 / 15 - 1);
  });
  it('in calm, nothing drawn changes before the wake-up, and something does by then', () => {
    let changes = 0;
    for (let t = 0; t < 3 * HALO_PERIOD_MS; t += 7) {
      const w = nextIdleChangeMs(t, 0);
      expect(w).toBeGreaterThanOrEqual(1);
      for (const d of [1, Math.floor(w / 2), w - 1]) {
        if (d < 1 || d >= w) continue;
        expect(halo(t + d), `halo at ${t}+${d}`).toBe(halo(t));
        expect(twinkle(t + d), `twinkle at ${t}+${d}`).toBe(twinkle(t));
      }
      if (halo(t + w) !== halo(t) || twinkle(t + w) !== twinkle(t)) changes++;
    }
    expect(changes).toBeGreaterThan(0);
    // The pulse is visible at canvas resolution: the drawn radius takes two values over a period.
    const radii = new Set(Array.from({ length: 240 }, (_, i) => halo(i * 10)));
    expect(radii.size).toBe(2);
  });
});
