/**
 * Canvas renderer of the perspective view (specs/M2.md §3.1, §3.4, §3.8). Draws one `Scene` onto a
 * low-resolution canvas (one art pixel = 3 CSS px): sky, horizon, ground rows, scenery sprites, the ball,
 * its shadow and trail, the flag and the sign posts. It draws NO text and is never given question data
 * (§3.11): its only inputs are the scene and the layout.
 *
 * Colours: only the M1 §9.1 tokens and each token's wash (lightened 8%), used as 2×2 dither patterns;
 * glows and shadows use those colours at ≤ 30% opacity. Every colour it sets is recorded in `colours`.
 * Cost: sky, stars and dunes are drawn once per viewport size into an offscreen canvas; ground rows are
 * `fillRect` runs (one per feature per row); sprites are a few rects each.
 */
import {
  ART_PX,
  haloArtRadius,
  BUNKERS,
  HOLE_YARDS,
  LAMP_LAT,
  LAMP_R,
  creekLat,
  depthAtY,
  depthQ,
  greenHalf,
  heightPx,
  roundHalfUp,
  type Scene,
  type ViewLayout,
} from './view';

/** M1 §9.1 palette tokens. */
export const TOKENS = {
  night: '#0F1713',
  surface: '#18251E',
  raised: '#21332A',
  cream: '#F4EAD5',
  parchment: '#CFC3A6',
  lamp: '#E8A93A',
  mint: '#86D6B4',
  sky: '#9CC8E6',
  error: '#FF9C8A',
  wood: '#5B3A1F',
  ink: '#0A0F0C',
  pine: '#24402F',
  moss: '#3F6141',
  rough: '#4E5A2C',
  water: '#2F6C82',
  sand: '#CDB57E',
  green: '#5E9E4E',
  ball: '#FFFDF5',
} as const;
export type Token = keyof typeof TOKENS;

/** A token's wash shade: the base lightened 8% towards white (M1's watercolour-on-pixels rule). */
const WASH = new Map<string, string>();
export function wash(hex: string): string {
  // Memoised (post-pass, §3.8): the ground rows ask for the same few washes every frame, and building the string each
  // time was most of the renderer's garbage (and so of the GC pauses that landed in a frame).
  const hit = WASH.get(hex);
  if (hit) return hit;
  const out = washOf(hex);
  WASH.set(hex, out);
  return out;
}
function washOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (255 - c) * 0.08));
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** Every colour the renderer may use: the tokens and their washes. */
export const PALETTE: ReadonlySet<string> = new Set(Object.values(TOKENS).flatMap((c) => [c, wash(c)]));
/** Bunker lie: the sand splash's half widths per art row (widest 2 × 11 + 1 = 23 art px, ≥ 3× the 5-px ball). */
export const LIE_SAND_HALVES: readonly number[] = [5, 8, 10, 11, 11, 11, 10, 8, 5];
/** The splash is centred this many art px left of the ball, so the ball tag (to the ball's right) hides less of it. */
export const LIE_SAND_DX = -3;
/** Rough lie: grass blades as (dx, height, lean) in art px round the ball's ground point. */
export const LIE_ROUGH_BLADES: readonly (readonly [number, number, number])[] = [
  [-11, 3, 0],
  [-8, 3, -1],
  [-5, 5, 0],
  [-3, 3, 1],
  [3, 4, -1],
  [6, 5, 1],
  [9, 3, 0],
];
/** Lamp glow rings: (radius fraction, alpha), hoisted so a frame allocates nothing for them. */
const GLOW_RINGS: readonly (readonly [number, number])[] = [
  [1, 0.1],
  [0.66, 0.15],
  [0.33, 0.2],
];
/** The only opacities below 1 it uses: glows, shadows and the trail (§3.1, §3.6). */
export const GLOW_ALPHAS: readonly number[] = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6];

/** The subset of CanvasRenderingContext2D the renderer uses (so Vitest can drive it with a mock). */
export interface Ctx2D {
  fillStyle: string | CanvasPattern | CanvasGradient;
  strokeStyle: string | CanvasPattern | CanvasGradient;
  globalAlpha: number;
  imageSmoothingEnabled: boolean;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: CanvasImageSource, dx: number, dy: number): void;
  createPattern(image: CanvasImageSource, repetition: string | null): CanvasPattern | null;
}
export interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: '2d'): Ctx2D | null;
}
export type MakeCanvas = (w: number, h: number) => CanvasLike;

/** mulberry32 seeded PRNG (§3.1: stars from seed 1). */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Sprite {
  /** Depth (yds ahead of the camera) for back-to-front order. */
  a: number;
  /** 0 dune, 1 scrub, 2 tee marker, 3 tree, 4 gorse, 5 lamp, 6 sign, 7 flag. */
  kind: number;
  /** Index into that kind's list. */
  i: number;
}

/** Static world sprites, generated once (deterministic). */
const WORLD = (() => {
  const rnd = mulberry32(7);
  const trees: { r: number; lat: number; h: number }[] = [];
  for (let r = 500; r >= -80; r -= 25) {
    for (const side of [-1, 1]) trees.push({ r: r + Math.round(rnd() * 10), lat: side * (44 + Math.round(rnd() * 26)), h: 7 + Math.round(rnd() * 4) });
  }
  const gorse: { r: number; lat: number }[] = [];
  for (let r = 344; r <= 440; r += 7) {
    for (const side of [-1, 1]) gorse.push({ r: r + Math.round(rnd() * 4), lat: side * (20 + Math.round(rnd() * 20)) });
  }
  const lamps = LAMP_R.flatMap((r) => [-1, 1].map((side) => ({ r, lat: side * LAMP_LAT })));
  // Loop-2 art (critic should-fix 2): the rough is broken up everywhere, not only in band A. Grass tufts in the
  // near field (they shrink to nothing far away) and dark scrub bushes along both sides of the whole hole.
  const trnd = mulberry32(13);
  const tufts: { r: number; lat: number; k: number }[] = [];
  for (let r = 500; r >= -45; r -= 4) {
    for (const side of [-1, 1]) {
      tufts.push({ r: r + trnd() * 4, lat: side * (19.5 + trnd() * 22), k: Math.floor(trnd() * 3) });
    }
  }
  const scrub: { r: number; lat: number; w: number }[] = [];
  for (let r = 336; r >= -30; r -= 11) {
    for (const side of [-1, 1]) {
      if (trnd() < 0.25) continue;
      scrub.push({ r: r + Math.round(trnd() * 6), lat: side * (23 + Math.round(trnd() * 16)), w: 2.5 + trnd() * 2 });
    }
  }
  // Dunes behind the green (§3.4 "beyond the pin"): pine-silhouette mounds with marram grass.
  const dunes: { r: number; lat: number; w: number; h: number }[] = [];
  for (let lat = -66; lat <= 66; lat += 13) {
    dunes.push({ r: -40 - Math.round(trnd() * 16), lat: lat + Math.round(trnd() * 6 - 3), w: 9 + trnd() * 6, h: 2.5 + trnd() * 2.5 });
  }
  // Post-pass art (critic should-fix 4): mottled patches in the rough, so the dark ground is not one flat dither.
  // Olive (rough) and dark (pine) blotches either side of the fairway, in world yards, so they recede with depth.
  const mrnd = mulberry32(29);
  const mottles: { r: number; lat: number; dr: number; dl: number; k: number }[] = [];
  for (let r = 470; r >= -30; r -= 9) {
    for (const side of [-1, 1]) {
      if (mrnd() < 0.2) continue;
      mottles.push({ r: r + mrnd() * 6, lat: side * (24 + mrnd() * 34), dr: 2.5 + mrnd() * 3, dl: 4 + mrnd() * 6, k: mrnd() < 0.55 ? 0 : 1 });
    }
  }
  return { trees, gorse, lamps, tufts, scrub, dunes, mottles };
})();

export interface Renderer {
  draw(scene: Scene, L: ViewLayout): void;
  /** Every fillStyle / strokeStyle string set, on the canvas and the offscreen ones (AC22, AC31). */
  colours: Set<string>;
  /** Every globalAlpha below 1 set. */
  alphas: Set<number>;
}

export function createRenderer(canvas: CanvasLike, makeCanvas: MakeCanvas): Renderer | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const colours = new Set<string>();
  const alphas = new Set<number>();
  const S = ART_PX;

  // Post-pass (§3.8 budget): the main canvas skips a fillStyle set that would not change it (each set parses the
  // colour; a frame makes hundreds). Reset at the start of every draw, since a resize clears the context state.
  let mainFill: string | CanvasPattern | null = null;
  const fill = (c: Ctx2D, colour: string | CanvasPattern) => {
    if (c === ctx) {
      if (colour === mainFill) return;
      mainFill = colour;
    }
    if (typeof colour === 'string') colours.add(colour);
    c.fillStyle = colour;
  };
  const alpha = (c: Ctx2D, a: number) => {
    if (a < 1) alphas.add(a);
    c.globalAlpha = a;
  };

  /** A 2×2 dither of a token and its wash, as a repeating pattern. */
  const patterns = new Map<string, CanvasPattern | string>();
  const dither = (base: string): CanvasPattern | string => {
    const hit = patterns.get(base);
    if (hit) return hit;
    const tile = makeCanvas(2, 2);
    const tc = tile.getContext('2d');
    let out: CanvasPattern | string = base;
    if (tc) {
      fill(tc, base);
      tc.fillRect(0, 0, 2, 2);
      fill(tc, wash(base));
      tc.fillRect(1, 0, 1, 1);
      tc.fillRect(0, 1, 1, 1);
      out = ctx.createPattern(tile as unknown as CanvasImageSource, 'repeat') ?? base;
    }
    colours.add(base);
    colours.add(wash(base));
    patterns.set(base, out);
    return out;
  };

  // ------------------------------------------------------------ sky, stars, dunes: once per size
  let skyKey = '';
  let sky: CanvasLike | null = null;
  let stars: { x: number; y: number }[] = [];
  const buildSky = (L: ViewLayout) => {
    const key = `${L.storeW}x${L.storeH}:${L.horizonY}`;
    if (key === skyKey) return;
    skyKey = key;
    const hRow = Math.floor(L.horizonY / S);
    sky = makeCanvas(L.storeW, hRow + 1);
    const c = sky.getContext('2d');
    if (!c) return;
    c.imageSmoothingEnabled = false;
    // Three stepped bands: night at the top, surface, raised nearest the horizon.
    const b1 = Math.floor(hRow * 0.55);
    const b2 = Math.floor(hRow * 0.82);
    fill(c, TOKENS.night);
    c.fillRect(0, 0, L.storeW, b1);
    fill(c, TOKENS.surface);
    c.fillRect(0, b1, L.storeW, b2 - b1);
    fill(c, TOKENS.raised);
    c.fillRect(0, b2, L.storeW, hRow + 1 - b2);
    // 24 stars (mulberry32, seed 1).
    const rnd = mulberry32(1);
    stars = [];
    for (let i = 0; i < 24; i++) stars.push({ x: Math.floor(rnd() * L.storeW), y: Math.floor(rnd() * Math.max(1, b2 - 2)) });
    fill(c, TOKENS.cream);
    for (const st of stars) c.fillRect(st.x, st.y, 1, 1);
    // Pine-silhouette dunes and a strip of sea at the horizon.
    const drnd = mulberry32(3);
    fill(c, TOKENS.pine);
    let x = 0;
    while (x < L.storeW) {
      const w = 4 + Math.floor(drnd() * 7);
      const h = 1 + Math.floor(drnd() * 3);
      c.fillRect(x, hRow - h, w, h);
      x += w;
    }
    fill(c, TOKENS.water);
    c.fillRect(0, hRow, L.storeW, 1);
  };

  const hRowOf = (l: ViewLayout) => Math.floor(l.horizonY / S);

  // ------------------------------------------------------------ helpers in art px
  let L!: ViewLayout;
  const spritePool: Sprite[] = [];
  const spriteSort: Sprite[] = [];
  let spriteN = 0;
  const byDepth = (p: Sprite, q: Sprite) => q.a - p.a;
  let cam = 0;
  /** Column px → art px. */
  const ax = (x: number) => Math.floor(x / S);
  /**
   * World (r, lat) → screen, into one shared point (post-pass: no allocation per sprite per frame, less GC in flight).
   * Same numbers as `project` in view.ts; a caller reads it before the next call.
   */
  const pt = { a: 0, x: 0, y: 0, q: 0 };
  const projectInto = (a: number, lat: number) => {
    const q = depthQ(a);
    pt.a = a;
    pt.q = q;
    pt.x = roundHalfUp(L.cx + lat * L.K * q);
    pt.y = roundHalfUp(L.horizonY + (L.ballY - L.horizonY) * q);
    return pt;
  };
  const at = (r: number, lat: number) => projectInto(HOLE_YARDS - r - cam, lat);
  const rect = (x: number, y: number, w: number, h: number) => {
    if (w <= 0 || h <= 0) return;
    ctx.fillRect(x, y, w, h);
  };

  /** Ridge runs per art row (x, width pairs), rebuilt when the backing store's width changes. */
  const ridgeRuns = new Map<number, number[]>();
  let ridgeW = 0;
  /** One ground row (art row `row`): features as fillRect runs. */
  // Loop 2 (perf): one hoisted span helper instead of a closure per ground row (less GC per frame).
  // The current row and its depth scale, as object fields (a double in a closure `let` is re-boxed on every write).
  const spanAt = { row: 0, q: 0.5 };
  const span = (lat0: number, lat1: number, colour: string | CanvasPattern) => {
    const q = spanAt.q;
    const x0 = Math.max(0, Math.floor((L.cx + lat0 * L.K * q) / S));
    const x1 = Math.min(L.storeW, Math.ceil((L.cx + lat1 * L.K * q) / S));
    if (x1 <= x0) return;
    fill(ctx, colour);
    ctx.fillRect(x0, spanAt.row, x1 - x0, 1);
  };
  const groundRow = (row: number, aMax: number) => {
    const yc = (row + 0.5) * S;
    const a = depthAtY(L, yc);
    if (a > aMax) {
      // Past the dunes: pine-silhouette dunes, then a strip of sea at the horizon.
      const k = row - hRowOf(L);
      fill(ctx, k <= 3 ? TOKENS.water : dither(TOKENS.pine));
      rect(0, row, L.storeW, 1);
      // Loop-2 art: dune ridges (moss crests in seeded runs) break up the far ground. Runs are cached per row.
      if (k > 3 && k % 5 === 4) {
        let runs = ridgeRuns.get(row);
        if (!runs) {
          runs = [];
          const rr = mulberry32(row * 31 + 5);
          for (let x = Math.floor(rr() * 6); x < L.storeW; x += 9 + Math.floor(rr() * 9)) runs.push(x, 3 + Math.floor(rr() * 5));
          ridgeRuns.set(row, runs);
        }
        fill(ctx, TOKENS.moss);
        for (let i = 0; i < runs.length; i += 2) rect(runs[i], row, runs[i + 1], 1);
      }
      return;
    }
    const q = depthQ(a);
    const r = HOLE_YARDS - (cam + a);
    spanAt.row = row;
    spanAt.q = q;
    // Mottles in the rough (drawn first: the fairway, creek, bunkers and green sit on top).
    // Index loops in the per-row code (post-pass, GC): no iterator objects, ~280 a frame otherwise.
    const mottles = WORLD.mottles;
    for (let mi = 0; mi < mottles.length; mi++) {
      const m = mottles[mi];
      const dr = (r - m.r) / m.dr;
      if (dr <= -1 || dr >= 1) continue;
      const half = m.dl * Math.sqrt(1 - dr * dr);
      // Solid palette colours, not dither patterns: a pattern fill costs several times a solid one (§3.8 budget).
      span(m.lat - half, m.lat + half, m.k === 0 ? TOKENS.rough : TOKENS.pine);
    }
    // Fairway with mowing stripes every 10 yds of r.
    if (r >= 31 && r <= 420) span(-18, 18, Math.floor(r / 10) % 2 === 0 ? TOKENS.pine : wash(TOKENS.pine));
    // Tee box (loop-2 art): a short-mown box with an ink outline and a cream edge all round.
    if (r >= 435.4 && r <= 444.6) {
      span(-6.7, 6.7, TOKENS.ink);
      if (r < 436.2 || r > 443.8) span(-6, 6, TOKENS.cream);
      else {
        span(-6, 6, TOKENS.cream);
        span(-5.3, 5.3, Math.floor(r) % 2 ? TOKENS.green : wash(TOKENS.green));
      }
    }
    // Heron Creek and the plank footbridge.
    if (r >= 180 && r <= 365) {
      const c = creekLat(r);
      span(c - 3.6, c + 3.6, TOKENS.ink);
      span(c - 3, c + 3, TOKENS.water);
      if (Math.floor(r) % 9 === 0) span(c - 0.6, c + 0.6, TOKENS.cream);
      if (r >= 345 && r <= 351) span(-39, -33, TOKENS.wood);
    }
    // Pot bunkers with an ink lip.
    for (let bi = 0; bi < BUNKERS.length; bi++) {
      const b = BUNKERS[bi];
      const dr = (r - b.r) / 3;
      if (Math.abs(dr) >= 1) continue;
      const half = 5 * Math.sqrt(1 - dr * dr);
      span(b.lat - half - 0.8, b.lat + half + 0.8, TOKENS.ink);
      span(b.lat - half, b.lat + half, TOKENS.sand);
    }
    // Green with a dithered fringe.
    const fringe = greenHalf(r, 3);
    if (fringe > 0) span(-fringe, fringe, dither(TOKENS.green));
    const g = greenHalf(r);
    if (g > 0) span(-g, g, TOKENS.green);
  };

  // ------------------------------------------------------------ sprites
  /**
   * A tree (post-pass art, critic should-fix 4): a rounded, lumpy canopy on a short trunk instead of a block. The
   * canopy is a stack of up to 6 bands with an elliptical profile, outlined in ink, with a moss light on its upper
   * left and a pine shade underneath; the trunk is wood. A few rects per band (§3.8 budget).
   */
  /** One canopy band's rows and half width (shared state, no per-frame allocation). */
  const tb = { y0: 0, y1: 0, half: 0, lump: 0 };
  const treeBand = (i: number, top: number, ch: number, nb: number, w: number) => {
    tb.y0 = top + Math.floor((i * ch) / nb);
    tb.y1 = top + Math.floor(((i + 1) * ch) / nb);
    const v = ((i + 0.5) / nb) * 2 - 1;
    // A lumpy profile: the top band is narrower and a little off-centre, like two crowns merging.
    tb.half = Math.max(1, Math.round((w / 2) * Math.sqrt(Math.max(0.15, 1 - v * v * 0.9))));
    tb.lump = i === 0 && w >= 6 ? 1 : 0;
  };
  const tree = (t: { r: number; lat: number; h: number }) => {
    const p = at(t.r, t.lat);
    const hh = Math.max(3, Math.round(heightPx(L, t.h, p.a) / S));
    const w = Math.max(2, Math.round(heightPx(L, t.h * 0.62, p.a) / S));
    const x = ax(p.x);
    const y = ax(p.y);
    const trunk = Math.max(1, Math.round(hh * 0.22));
    const ch = hh - trunk; // canopy height
    const top = y - hh;
    // Bands: up to 5 for a near tree, 3 for a small far one (most of the 48 are far; §3.8 budget).
    const nb = Math.min(ch, w >= 6 ? 5 : 3);
    // Trunk.
    fill(ctx, TOKENS.ink);
    rect(x - 1, y - trunk - 1, 3, trunk + 1);
    fill(ctx, TOKENS.wood);
    rect(x, y - trunk, 1, trunk);
    // Canopy bands: ink first (one px larger all round), then pine, then the moss lights: three fill styles a tree.
    fill(ctx, TOKENS.ink);
    for (let i = 0; i < nb; i++) {
      treeBand(i, top, ch, nb, w);
      rect(x - tb.half - 1 + tb.lump, tb.y0 - (i === 0 ? 1 : 0), 2 * tb.half + 2 - tb.lump, tb.y1 - tb.y0 + (i === 0 ? 1 : 0) + (i === nb - 1 ? 1 : 0));
    }
    fill(ctx, TOKENS.pine);
    for (let i = 1; i < nb; i++) {
      treeBand(i, top, ch, nb, w);
      rect(x - tb.half, tb.y0, 2 * tb.half, tb.y1 - tb.y0);
    }
    fill(ctx, TOKENS.moss);
    for (let i = 0; i < nb - 1 || i === 0; i++) {
      treeBand(i, top, ch, nb, w);
      if (i === 0) rect(x - tb.half + tb.lump, tb.y0, 2 * tb.half - tb.lump, tb.y1 - tb.y0);
      else if (tb.half >= 3) rect(x - tb.half + 1, tb.y0, Math.max(1, Math.floor(tb.half / 2)), Math.max(1, Math.floor((tb.y1 - tb.y0) / 2)));
    }
  };
  const gorse = (g: { r: number; lat: number }) => {
    const p = at(g.r, g.lat);
    const w = Math.max(1, Math.round(heightPx(L, 3, p.a) / S));
    const h = Math.max(1, Math.round(w / 2));
    const x = ax(p.x);
    const y = ax(p.y);
    fill(ctx, TOKENS.ink);
    rect(x - 1, y - h - 1, w + 2, h + 1);
    fill(ctx, TOKENS.rough);
    rect(x, y - h, w, h);
    fill(ctx, TOKENS.lamp);
    rect(x + Math.floor(w / 3), y - h, 1, 1);
    if (w > 3) rect(x + w - 2, y - h + 1, 1, 1);
  };
  /**
   * Grass tufts: a ground-level texture pass drawn before the sorted sprites, batched by colour (one fillStyle per
   * colour), and only in the near field (a −40…90) where they are at least one art pixel tall (§3.8 budget).
   */
  // Post-pass (§3.8, GC): fixed typed arrays with counters, not arrays emptied and regrown every frame.
  const tuftRuns = [0, 1, 2].map(() => new Int32Array(WORLD.tufts.length * 3));
  const tuftN = [0, 0, 0];
  const TUFT_COLOURS = [TOKENS.rough, TOKENS.rough, TOKENS.pine];
  const tuftPass = () => {
    tuftN[0] = tuftN[1] = tuftN[2] = 0;
    const tufts = WORLD.tufts;
    for (let ti = 0; ti < tufts.length; ti++) {
      const t = tufts[ti];
      const a = HOLE_YARDS - t.r - cam;
      if (a < -40 || a > 90) continue;
      const p = projectInto(a, t.lat);
      const h = Math.round(heightPx(L, 1.3 + t.k * 0.35, a) / S);
      if (h < 1) continue;
      const x = ax(p.x);
      if (x < -1 || x > L.storeW) continue;
      const rk = tuftRuns[t.k];
      const n = tuftN[t.k];
      rk[n] = x;
      rk[n + 1] = ax(p.y);
      rk[n + 2] = h;
      tuftN[t.k] = n + 3;
    }
    for (let k = 0; k < 3; k++) {
      if (!tuftN[k]) continue;
      fill(ctx, TUFT_COLOURS[k]);
      const rk = tuftRuns[k];
      for (let i = 0; i < tuftN[k]; i += 3) {
        const x = rk[i];
        const y = rk[i + 1];
        const h = rk[i + 2];
        rect(x, y - h, 1, h);
        if (h >= 2) {
          rect(x - 1, y - h + 1, 1, h - 1);
          rect(x + 1, y - h + 1, 1, h - 1);
        }
      }
    }
  };
  const scrubBush = (b: { r: number; lat: number; w: number }) => {
    const p = at(b.r, b.lat);
    const w = Math.max(1, Math.round(heightPx(L, b.w, p.a) / S));
    const h = Math.max(1, Math.round(w * 0.55));
    const x = ax(p.x) - Math.floor(w / 2);
    const y = ax(p.y);
    fill(ctx, TOKENS.ink);
    rect(x - 1, y - h, w + 2, h + 1);
    rect(x, y - h - 1, w, 1);
    fill(ctx, TOKENS.pine);
    rect(x, y - h, w, h);
    if (w >= 3) {
      fill(ctx, TOKENS.moss);
      rect(x + 1, y - h, Math.max(1, Math.floor(w / 3)), 1);
    }
  };
  const dune = (d: { r: number; lat: number; w: number; h: number }) => {
    const p = at(d.r, d.lat);
    const w = Math.max(2, Math.round(heightPx(L, d.w, p.a) / S));
    const h = Math.max(1, Math.round(heightPx(L, d.h, p.a) / S));
    const x = ax(p.x);
    const y = ax(p.y);
    for (let k = 0; k < h; k++) {
      const half = Math.max(1, Math.round((w / 2) * Math.sqrt(1 - (k / h) ** 2)));
      fill(ctx, TOKENS.ink);
      rect(x - half - 1, y - k - 1, 2 * half + 2, 1);
      fill(ctx, k === h - 1 ? TOKENS.moss : TOKENS.pine);
      rect(x - half, y - k, 2 * half, 1);
    }
    // Marram grass on the crest.
    if (w >= 6) {
      fill(ctx, TOKENS.sand);
      rect(x - 1, y - h - 1, 1, 1);
      rect(x + 2, y - h, 1, 1);
    }
  };
  const teeMarker = (lat: number) => {
    const p = at(438, lat);
    const s2 = Math.max(1, Math.round(heightPx(L, 0.9, p.a) / S));
    const x = ax(p.x);
    const y = ax(p.y);
    fill(ctx, TOKENS.ink);
    rect(x - 1, y - s2 - 1, s2 + 2, s2 + 2);
    fill(ctx, TOKENS.error);
    rect(x, y - s2, s2, s2);
  };
  const glow = (x: number, y: number, radius: number) => {
    fill(ctx, TOKENS.lamp);
    for (let g = 0; g < GLOW_RINGS.length; g++) {
      const k = GLOW_RINGS[g][0];
      const o = GLOW_RINGS[g][1];
      const rr = Math.max(1, Math.round(radius * k));
      alpha(ctx, o);
      rect(x - rr, y - rr, 2 * rr + 1, 2 * rr + 1);
    }
    alpha(ctx, 1);
  };
  const lamp = (l: { r: number; lat: number }) => {
    const p = at(l.r, l.lat);
    const hh = Math.max(2, Math.round(heightPx(L, 5, p.a) / S));
    const x = ax(p.x);
    const y = ax(p.y);
    glow(x, y - hh, Math.max(2, Math.round(hh * 0.6)));
    fill(ctx, TOKENS.ink);
    rect(x - 1, y - hh, 3, hh);
    fill(ctx, TOKENS.wood);
    rect(x, y - hh + 1, 1, hh - 1);
    fill(ctx, TOKENS.lamp);
    rect(x - 1, y - hh - 1, 3, 2);
  };
  const signPost = (s: Scene['signs'][number]) => {
    if (!s.postDrawn) return;
    const x = ax(s.post.x - L.x0);
    const y = ax(s.post.y);
    const top = ax(s.post.top);
    glow(x, top, 3);
    fill(ctx, TOKENS.ink);
    rect(x - 1, top, 3, y - top + 1);
    fill(ctx, TOKENS.wood);
    rect(x, top, 1, y - top);
  };
  const flag = (sc: Scene) => {
    const f = sc.flag;
    const x = ax(f.poleX - L.x0);
    const foot = ax(f.footY);
    const ph = Math.max(5, Math.round(f.poleH / S));
    const top = foot - ph;
    // Cup (loop-2 art): an ink hole with a pale rim, sized by depth so it reads when the camera is close.
    const aPin = HOLE_YARDS - cam;
    const holed = sc.tagText === 'Holed';
    const cw = Math.max(holed ? 5 : 3, Math.round(heightPx(L, 1.4, aPin) / S) | 1);
    const ch = Math.max(1, Math.round(cw / 3));
    const cx0 = x - Math.floor(cw / 2);
    fill(ctx, wash(TOKENS.green));
    rect(cx0 - 1, foot - ch, cw + 2, ch + 2);
    fill(ctx, TOKENS.ink);
    rect(cx0, foot - ch + 1, cw, ch);
    if (holed) {
      // Holed: the ball sits in the cup, the pin glows, and a few cream sparkles hang round the flag.
      glow(x, foot, Math.max(3, cw));
      fill(ctx, TOKENS.ball);
      rect(x, foot - ch + 1, 1, 1);
      fill(ctx, TOKENS.cream);
      const sp = Math.max(3, Math.round(f.poleH / S / 2));
      for (const [dx, dy] of [[-sp - 2, -sp], [sp + 1, -2 * sp], [-2 * sp, -2 * sp - 1], [sp + 2, -sp + 1], [2, -3 * sp]]) rect(x + dx, foot + dy, 1, 1);
    }
    // Pole: cream with an ink shade.
    fill(ctx, TOKENS.cream);
    rect(x, top, 1, ph);
    fill(ctx, TOKENS.ink);
    rect(x + 1, top, 1, ph);
    // Pennant, always to the left of the pole.
    const pw = Math.max(3, Math.round((f.rect.w - 3) / S));
    const ink = (px: number, py: number, w: number, h: number) => {
      fill(ctx, TOKENS.ink);
      rect(px - 1, py - 1, w + 2, h + 2);
    };
    if (f.pennant === 'flat') {
      ink(x - pw, top, pw, 2);
      fill(ctx, TOKENS.lamp);
      rect(x - pw, top, pw, 2);
    } else if (f.pennant === 'half') {
      for (let i = 0; i < pw; i++) {
        fill(ctx, TOKENS.ink);
        rect(x - 1 - i - 1, top + i, 2, 3);
      }
      fill(ctx, TOKENS.lamp);
      for (let i = 0; i < pw; i++) rect(x - 1 - i, top + i, 1, 2);
    } else {
      ink(x - 2, top, 2, pw);
      fill(ctx, TOKENS.lamp);
      rect(x - 2, top, 2, pw);
    }
  };

  /**
   * The patch under a ball at rest (post-pass art, critic should-fix 4). (x, y) is the ball's ground point in art px.
   * Bunker: a raked sand splash LIE_SAND_W art px wide (≥ 3× the 5-px ball) with an ink lip. Rough: an olive patch
   * with tall grass blades round the ball. Tee: the cream tee-box edge dots and a wooden peg. Green: a mown strip.
   */
  const liePatch = (sc: Scene, x: number, y: number) => {
    if (sc.liePatch === 'bunker') {
      // Rows from y − 3 down (the ball sits in the upper middle); half widths give an ellipse.
      const halves = LIE_SAND_HALVES;
      const cx = x + LIE_SAND_DX;
      const n = halves.length;
      fill(ctx, TOKENS.ink);
      for (let i = 0; i < n; i++) rect(cx - halves[i] - 1, y - 3 + i, 2 * halves[i] + 3, 1);
      rect(cx - halves[0], y - 4, 2 * halves[0] + 1, 1);
      rect(cx - halves[n - 1], y - 3 + n, 2 * halves[n - 1] + 1, 1);
      fill(ctx, TOKENS.sand);
      for (let i = 0; i < n; i++) rect(cx - halves[i], y - 3 + i, 2 * halves[i] + 1, 1);
      // Rake lines and a few darker grains.
      fill(ctx, wash(TOKENS.sand));
      rect(cx - 9, y + 1, 5, 1);
      rect(cx + 5, y + 1, 5, 1);
      rect(cx - 7, y + 3, 15, 1);
      fill(ctx, TOKENS.rough);
      rect(cx - 8, y - 1, 1, 1);
      rect(cx + 7, y + 4, 1, 1);
    } else if (sc.liePatch === 'rough') {
      // An olive patch, dithered, wider than the ball by far.
      fill(ctx, dither(TOKENS.rough));
      rect(x - 9, y - 1, 19, 6);
      rect(x - 12, y, 25, 4);
      // Tall blades: pine stems with moss tips, leaning, some in front of the ball's foot.
      for (const [dx, h, lean] of LIE_ROUGH_BLADES) {
        fill(ctx, TOKENS.ink);
        rect(x + dx - 1, y - h, 3, h + 1);
        fill(ctx, TOKENS.pine);
        rect(x + dx, y - h + 1, 1, h);
        fill(ctx, TOKENS.moss);
        rect(x + dx + lean, y - h, 1, 1);
      }
    } else if (sc.liePatch === 'green') {
      fill(ctx, TOKENS.green);
      rect(x - 4, y + 1, 9, 2);
    } else if (sc.liePatch === 'tee') {
      fill(ctx, TOKENS.cream);
      rect(x - 3, y + 2, 1, 1);
      rect(x + 3, y + 2, 1, 1);
      fill(ctx, TOKENS.wood);
      rect(x, y + 1, 1, 2);
    }
  };

  const puff = (p: { x: number; y: number; p: number }, colours: [string, string]) => {
    if (p.p <= 0 || p.p >= 1) return;
    const x = ax(p.x - L.x0);
    const y = ax(p.y);
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      const d = 1 + p.p * (3 + (i % 3));
      fill(ctx, i % 3 ? colours[0] : colours[1]);
      rect(x + Math.round(Math.cos(ang) * d * 1.4), y + Math.round(Math.sin(ang) * d - p.p * 3), 1, 1);
    }
  };

  function draw(sc: Scene, layout: ViewLayout) {
    L = layout;
    mainFill = null;
    cam = sc.cameraYds;
    ctx!.imageSmoothingEnabled = false;
    if (canvas.width !== L.storeW || canvas.height !== L.storeH) {
      canvas.width = L.storeW;
      canvas.height = L.storeH;
      ctx!.imageSmoothingEnabled = false;
    }
    buildSky(L);
    if (ridgeW !== L.storeW) {
      ridgeW = L.storeW;
      ridgeRuns.clear();
    }
    const hRow = Math.floor(L.horizonY / S);
    if (sky) ctx!.drawImage(sky as unknown as CanvasImageSource, 0, 0);
    // Star twinkle (motion on only): three stars dim in turn.
    if (sc.fx.twinkle) {
      fill(ctx!, TOKENS.raised);
      for (let k = 0; k < 3; k++) {
        const st = stars[(sc.fx.twinkle * 7 + k * 5) % stars.length];
        if (st) rect(st.x, st.y, 1, 1);
      }
    }
    // Wind streaks in the sky (motion on, wind not calm).
    if (sc.wind.streaks > 0) {
      fill(ctx!, TOKENS.cream);
      alpha(ctx!, 0.3);
      const rnd = mulberry32(11);
      for (let i = 0; i < sc.wind.streaks; i++) {
        const base = rnd();
        const yb = 2 + Math.floor(rnd() * Math.max(1, hRow - 6));
        let ph = (sc.fx.streakPhase + base) % 1;
        if (sc.wind.streakDir === 'away') ph = 1 - ph;
        const side = i % 2 ? 1 : -1;
        const len = 3 + (i % 3);
        const x = Math.round(L.storeW / 2 + side * (4 + ph * L.storeW * 0.6)) - (side < 0 ? len : 0);
        const y = yb + Math.round(ph * 4);
        rect(x, y, len, 1);
      }
      alpha(ctx!, 1);
    }

    // Ground: rough everywhere (dithered moss), then each row's features.
    fill(ctx!, dither(TOKENS.moss));
    rect(0, hRow + 1, L.storeW, L.storeH - hRow - 1);
    const aMax = HOLE_YARDS - cam + 60;
    for (let row = hRow + 1; row < L.storeH; row++) groundRow(row, aMax);

    // Sprites, back to front; culled behind the viewer (a < −40) and past the dunes.
    // Loop 2 (perf): a reused sprite list of (depth, kind, index), no per-frame closures.
    spriteN = 0;
    const push = (r: number, kind: number, i: number) => {
      const a = HOLE_YARDS - r - cam;
      if (a < -40 || a > aMax) return;
      let sp = spritePool[spriteN];
      if (!sp) spritePool[spriteN] = sp = { a: 0, kind: 0, i: 0 };
      sp.a = a;
      sp.kind = kind;
      sp.i = i;
      spriteN++;
    };
    tuftPass();
    WORLD.dunes.forEach((d, i) => push(d.r, 0, i));
    WORLD.scrub.forEach((b, i) => push(b.r, 1, i));
    push(438, 2, 0);
    push(438, 2, 1);
    WORLD.trees.forEach((t, i) => push(t.r, 3, i));
    WORLD.gorse.forEach((g, i) => push(g.r, 4, i));
    WORLD.lamps.forEach((l, i) => push(l.r, 5, i));
    sc.signs.forEach((s, i) => push(HOLE_YARDS - (s.a + cam), 6, i));
    push(0, 7, 0);
    spritePool.length = Math.max(spritePool.length, spriteN);
    const live = spriteSort;
    live.length = spriteN;
    for (let i = 0; i < spriteN; i++) live[i] = spritePool[i];
    live.sort(byDepth);
    for (let i = 0; i < spriteN; i++) {
      const sp = live[i];
      switch (sp.kind) {
        case 0: dune(WORLD.dunes[sp.i]); break;
        case 1: scrubBush(WORLD.scrub[sp.i]); break;
        case 2: teeMarker(sp.i === 0 ? -4.5 : 4.5); break;
        case 3: tree(WORLD.trees[sp.i]); break;
        case 4: gorse(WORLD.gorse[sp.i]); break;
        case 5: lamp(WORLD.lamps[sp.i]); break;
        case 6: signPost(sc.signs[sp.i]); break;
        default: flag(sc);
      }
    }

    // The ball: lie patch, shadow, trail, halo, ball, effects.
    const bx = ax(sc.ball.x - L.x0);
    const by = ax(sc.ball.y);
    if (sc.state !== 'flying' && sc.ball.visible) liePatch(sc, bx, by + 1);
    if (sc.fx.tufts) {
      const p = sc.fx.tufts;
      fill(ctx!, TOKENS.rough);
      for (const dx of [-3, 0, 3]) rect(ax(p.x - L.x0) + dx, ax(p.y) - 2 - Math.round(p.p * 4), 1, 2);
    }
    if (sc.ball.visible) {
      fill(ctx!, TOKENS.ink);
      alpha(ctx!, 0.3);
      const sw = Math.max(2, Math.round(sc.shadow.w / S));
      rect(ax(sc.shadow.x - L.x0) - Math.floor(sw / 2), ax(sc.shadow.y + 2), sw, 1); // drawn 2 px under the ground point
      alpha(ctx!, 1);
    }
    sc.trail.forEach((p, i) => {
      fill(ctx!, TOKENS.ball);
      alpha(ctx!, [0.6, 0.5, 0.4, 0.3, 0.2, 0.1][i]);
      rect(ax(p.x - L.x0), ax(p.y), 1, 1);
    });
    alpha(ctx!, 1);
    for (const rp of sc.fx.ripples) {
      const x = ax(rp.x - L.x0);
      const y = ax(rp.y);
      const rr = 1 + Math.round(rp.p * 5);
      fill(ctx!, TOKENS.cream);
      alpha(ctx!, rp.p < 0.5 ? 0.6 : 0.3);
      rect(x - rr, y - 1, 1, 1);
      rect(x + rr, y - 1, 1, 1);
      rect(x - Math.floor(rr / 2), y - 1 - Math.ceil(rr / 3), rr, 1);
      rect(x - Math.floor(rr / 2), y - 1 + Math.ceil(rr / 3), rr, 1);
      alpha(ctx!, 1);
    }
    if (sc.ball.visible) {
      const big = sc.ball.r >= 4;
      if (sc.state !== 'flying') {
        // Halo (radius 11 CSS px), pulsing 0.9–1.0 with motion on.
        const hr = haloArtRadius(sc.fx.halo);
        fill(ctx!, TOKENS.lamp);
        alpha(ctx!, 0.25);
        rect(bx - hr, by - hr + 1, 2 * hr + 1, 2 * hr - 1);
        rect(bx - hr + 1, by - hr, 2 * hr - 1, 2 * hr + 1);
        alpha(ctx!, 1);
      }
      if (sc.state === 'flying') {
        // Loop-2 critic must-fix 8: the lamp halo stays with the ball in flight, so a distant ball still reads.
        const hr = big ? 3 : 2;
        fill(ctx!, TOKENS.lamp);
        alpha(ctx!, 0.25);
        rect(bx - hr, by - hr + 1, 2 * hr + 2, 2 * hr);
        rect(bx - hr + 1, by - hr, 2 * hr, 2 * hr + 2);
        alpha(ctx!, 1);
      }
      if (big) {
        fill(ctx!, TOKENS.ink);
        rect(bx - 2, by - 1, 5, 3);
        rect(bx - 1, by - 2, 3, 5);
        fill(ctx!, TOKENS.ball);
        rect(bx - 1, by - 1, 3, 3);
      } else {
        // Never smaller than 2 × 2 art px of ball inside a 1-art-px ink outline (scene.ball.r ≥ 3 CSS px).
        fill(ctx!, TOKENS.ink);
        rect(bx - 1, by - 1, 4, 4);
        fill(ctx!, TOKENS.ball);
        rect(bx, by, 2, 2);
      }
    }
    if (sc.fx.puff) {
      const water = sc.fx.kind === 'miss-water';
      puff(sc.fx.puff, water ? [TOKENS.cream, wash(TOKENS.water)] : [TOKENS.sand, wash(TOKENS.sand)]);
    }
  }

  return { draw, colours, alphas };
}
