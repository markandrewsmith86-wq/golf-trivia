/**
 * Pure geometry of the behind-the-ball perspective view (specs/M2.md §3). Every number the canvas
 * renderer and the DOM overlays are drawn from comes from here: layout modes (§3.2), the ground
 * projection (§3.3), the world (§3.4), the shot and miss motion (§3.5–§3.6), the end-of-hole shot
 * and the scene snapshot the `?debug=scene` hook returns (§3.12). No DOM, no canvas, no question data.
 *
 * Coordinates: yards are measured from the tee (`s`, 0 at the tee, 440 at the pin) or to the pin
 * (`r = 440 − s`). Screen values are CSS px; scene x values are in viewport px (the play column's
 * left edge `x0` added), y values are the same in the column and the viewport.
 */
import { counterAt, type AnimKind } from '../game/anim';
import { apexFactor, pennantFor, type Weather } from '../game/weather';

export const HOLE_YARDS = 440;
/** One art pixel in CSS px (§3.1). */
export const ART_PX = 3;
/** Depth scale D (§3.3). */
export const DEPTH_D = 100;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Round half up (§3.2). */
export const roundHalfUp = (v: number) => Math.floor(v + 0.5);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const clamp01 = (v: number) => clamp(v, 0, 1);

// ---------------------------------------------------------------- layout (§3.2)

export type LayoutMode = 'regular' | 'compact';

export interface ViewLayout {
  W: number;
  H: number;
  /** Play-column width min(W, 480) and its left edge in the viewport. */
  Wc: number;
  x0: number;
  cx: number;
  mode: LayoutMode;
  /** Header reserve = band top; sheet reserve R; band bottom = H − R. */
  bandTop: number;
  sheetReserve: number;
  bandBottom: number;
  horizonY: number;
  ballY: number;
  /** Lateral scale, px per yard at the ball (Wc / 78). */
  K: number;
  revealMax: number;
  /** Canvas backing store, art px. */
  storeW: number;
  storeH: number;
}

export function viewLayout(W: number, H: number): ViewLayout {
  const Wc = Math.min(W, 480);
  const mode: LayoutMode = H >= 720 && Wc >= 360 ? 'regular' : 'compact';
  const regular = mode === 'regular';
  const bandTop = regular ? 124 : 84;
  const sheetReserve = regular ? 232 : 168;
  const bandBottom = H - sheetReserve;
  const band = bandBottom - bandTop;
  const horizonY = bandTop + roundHalfUp((regular ? 0.25 : 0.22) * band);
  const ballY = bandBottom - (regular ? 64 : 36);
  return {
    W,
    H,
    Wc,
    x0: (W - Wc) / 2,
    cx: Wc / 2,
    mode,
    bandTop,
    sheetReserve,
    bandBottom,
    horizonY,
    ballY,
    K: Wc / 78,
    revealMax: Math.min(232, ballY - 19 - (bandTop + 8)),
    storeW: Math.ceil(Wc / ART_PX),
    storeH: Math.ceil(H / ART_PX),
  };
}

// ---------------------------------------------------------------- projection (§3.3)

/** Depth scale q(a) = 100 / (100 + a). */
export const depthQ = (a: number) => DEPTH_D / (DEPTH_D + a);

/** Unrounded screen y (column px) of a ground point a yards ahead of the camera reference. */
export function groundY(L: ViewLayout, a: number): number {
  return L.horizonY + (L.ballY - L.horizonY) * depthQ(a);
}

/** Screen y and x (column px) of a ground point: y(a), x(a, lat), rounded half up (§3.3). */
export function project(L: ViewLayout, a: number, lat = 0): { x: number; y: number; q: number } {
  const q = depthQ(a);
  return { x: roundHalfUp(L.cx + lat * L.K * q), y: roundHalfUp(L.horizonY + (L.ballY - L.horizonY) * q), q };
}

/** Screen offset (px, upwards) of a height h yds above the ground at depth a. */
export const heightPx = (L: ViewLayout, h: number, a: number) => roundHalfUp(h * L.K * depthQ(a));

/** Depth a whose ground lies at screen y (inverse of y(a), unrounded). */
export function depthAtY(L: ViewLayout, y: number): number {
  const q = (y - L.horizonY) / (L.ballY - L.horizonY);
  return DEPTH_D / q - DEPTH_D;
}

// ---------------------------------------------------------------- the world (§3.4)

export const SIGN_YARDS = [440, 300, 200, 100] as const;
export type SignYards = (typeof SIGN_YARDS)[number];
export const SIGN_LABEL: Record<SignYards, string> = { 440: 'Tee 440', 300: '300', 200: '200', 100: '100' };
export const SIGN_LAT = -24;
/** Sign post height in yards (its label sits on top). */
export const SIGN_POST_YDS = 3.5;
export const BUNKERS: readonly { r: number; lat: number }[] = [
  { r: 172, lat: 26 },
  { r: 150, lat: -24 },
  { r: 45, lat: 20 },
  { r: 38, lat: -18 },
];
export const LAMP_LAT = 34;
export const LAMP_R = [400, 320, 240, 160, 80, 0] as const;

/** Heron Creek's centreline lat at r (linear, lat −30 at r 335 to +30 at r 205, continuing beyond). */
export const creekLat = (r: number) => -30 + ((335 - r) * 60) / 130;
/** The creek's lat at r, clamped to its ends (a water miss hops here, §3.6). */
export const creekLatClamped = (r: number) => clamp(creekLat(r), -30, 30);

/** Green half-width (lat) at r: ellipse centred r 5, ±15 lat × ±20 r; 0 outside. */
export function greenHalf(r: number, grow = 0): number {
  const dr = (r - 5) / (20 + grow);
  if (Math.abs(dr) >= 1) return 0;
  return (15 + grow) * Math.sqrt(1 - dr * dr);
}

// ---------------------------------------------------------------- motion (§3.6)

/** Airborne time F, landing render time and counter flight per kind (§3.6). */
export const SHOT_F = 1200;
export const ESCAPE_F = 1000;
export const PUTT_ROLL_MS = 1100;
export const SETTLE_MS = 300;
export const CAMERA_DELAY_MS = 150;
export const END_SHOT_MS = 600;

export function flightF(kind: AnimKind): number {
  return kind === 'escape' ? ESCAPE_F : kind === 'putt' ? PUTT_ROLL_MS : SHOT_F;
}

/** Ball's ground progress g(t) = 1 − (1 − u)², u = min(t / F, 1). */
export function groundProgress(t: number, F = SHOT_F): number {
  const u = clamp01(t / F);
  return 1 - (1 - u) ** 2;
}

export const smoothstep = (x: number) => x * x * (3 - 2 * x);

/** Camera progress e(t) = smoothstep(clamp((t − 150) / (F + 300 − 150), 0, 1)). */
export function cameraProgress(t: number, F = SHOT_F): number {
  return smoothstep(clamp01((t - CAMERA_DELAY_MS) / (F + SETTLE_MS - CAMERA_DELAY_MS)));
}

/** Apex height in yards: clamp(round(0.1 × moved), 3, 30) × (1.15 head | 1.0 calm | 0.9 tail). */
export function apexYds(moved: number, weather: Pick<Weather, 'direction'>): number {
  return clamp(roundHalfUp(0.1 * moved), 3, 30) * apexFactor(weather as Weather);
}

/** Ball height h(t) in yards: the arc plus a 1-yd bounce peaking at F + 100, gone by F + 300. */
export function heightYds(moved: number, weather: Pick<Weather, 'direction'>, t: number, F = SHOT_F): number {
  const u = clamp01(t / F);
  const arc = apexYds(moved, weather) * 4 * u * (1 - u);
  const bounce = t > F && t < F + 200 ? Math.sin((Math.PI * (t - F)) / 200) : 0;
  return arc + bounce;
}

export { counterAt };

// ---------------------------------------------------------------- the end-of-hole shot (§3.5)

/**
 * Camera reference (yds from the tee) that puts the cup (holed, r = 0) or the resting ball (picked up, r)
 * at yEnd = min(ballY, sheetTop − 40): solves y(a) = yEnd for a.
 */
export function endShotCamera(L: ViewLayout, sheetTop: number, r: number): number {
  const yEnd = Math.min(L.ballY, sheetTop - 40);
  const a = depthAtY(L, yEnd);
  return HOLE_YARDS - r - a;
}

// ---------------------------------------------------------------- scene (§3.12)

export type Lie = 'tee' | 'fairway' | 'rough' | 'bunker' | 'green';

export interface SceneFlight {
  kind: AnimKind;
  /** Remaining yards before and after (after = 0 when holed). */
  from: number;
  to: number;
  moved: number;
  /** ms since the submit. */
  t: number;
}

export interface SceneInput {
  L: ViewLayout;
  weather: Weather;
  phase: 'idle' | 'flying' | 'landed';
  motionOn: boolean;
  /** The resting state shown (after landing): remaining yards, lie, holed, picked up. */
  remaining: number;
  lie: Lie;
  holed: boolean;
  pickedUp: boolean;
  /** Present while a flight or miss effect plays (motion on). */
  flight: SceneFlight | null;
  /**
   * End-of-hole shot: the finished sheet's top, ms since the hole ended, and the camera when it ended
   * (the last stroke's starting point). Null while the hole is not over.
   */
  endShot: { sheetTop: number; t: number; fromCamera: number } | null;
  /** The reveal panel's rect (viewport px) while a reveal is up. */
  reveal: Rect | null;
  /** Minimap trace: remaining before and after the last stroke, until the next submit. */
  trace: { from: number; to: number } | null;
  /** ms clock for idle effects (halo, stars, streaks). */
  now: number;
}

export interface SceneSign {
  yards: SignYards;
  label: string;
  a: number;
  fontPx: number;
  visible: boolean;
  postDrawn: boolean;
  /** Label box, viewport px. */
  rect: Rect;
  /** Post foot and top (viewport px) for the renderer. */
  post: { x: number; y: number; top: number };
}

export interface Scene {
  state: 'idle' | 'flying' | 'landed';
  mode: LayoutMode;
  W: number;
  H: number;
  Wc: number;
  x0: number;
  bandTop: number;
  bandBottom: number;
  horizonY: number;
  ballY: number;
  K: number;
  cameraYds: number;
  ball: { yds: number; heightYds: number; x: number; y: number; r: number; visible: boolean; lat: number; groundA: number };
  shadow: { x: number; y: number; w: number; h: number };
  trail: { x: number; y: number }[];
  signs: SceneSign[];
  flag: { rect: Rect; pennant: 'hang' | 'half' | 'flat'; side: 'left'; poleX: number; footY: number; poleH: number };
  liePatch: Lie;
  wind: { id: string; streaks: number; streakDir: 'toward' | 'away' | null };
  minimap: { ballY: number; trace: { fromY: number; toY: number } | null };
  reveal: { rect: Rect } | null;
  /** Ball-tag rect (viewport px) when shown, else null. */
  tag: Rect | null;
  tagText: string | null;
  /** Yardage counter rect and value while a shot, escape or putt flies. */
  counter: { rect: Rect; value: number } | null;
  /** Effect parameters for the renderer. */
  fx: {
    kind: AnimKind | null;
    t: number;
    /** Sand puff progress 0..1 (or null) at a screen point. */
    puff: { x: number; y: number; p: number } | null;
    ripples: { x: number; y: number; p: number }[];
    tufts: { x: number; y: number; p: number } | null;
    /** Halo scale 0.9–1.0 (1 with motion off). */
    halo: number;
    twinkle: number;
    streakPhase: number;
  };
}

export const TAG_W = 64;
export const TAG_H = 18;
export const TAG_GAP = 12;
export const COUNTER_W = 88;
export const COUNTER_H = 24;
export const BALL_R = 5;
/** The smallest the ball is ever drawn, CSS px radius (2 × 2 art px + a 1-art-px ink outline). */
export const BALL_MIN_R = 3;
/** The counter plate keeps at least this far from the flag's rect (loop-2 critic must-fix 8). */
export const COUNTER_FLAG_GAP = 12;
export const PLATE_H: Record<LayoutMode, number> = { regular: 28, compact: 24 };

/** The `weather-plate` box (column px): x 8, y bandTop + 8, ≤ 240 wide. */
export function weatherPlateRect(L: ViewLayout, width = 200): Rect {
  return { x: 8, y: L.bandTop + 8, w: width, h: PLATE_H[L.mode] };
}

/** The `minimap` box (column px): x Wc − 28 … Wc − 8, y bandTop + 8 … bandBottom − 8. */
export function minimapRect(L: ViewLayout): Rect {
  return { x: L.Wc - 28, y: L.bandTop + 8, w: 20, h: L.bandBottom - 8 - (L.bandTop + 8) };
}

/** Minimap y (column px) of r yards to the pin: pin at the top, tee at the bottom, linear (4 px inset). */
export function minimapY(L: ViewLayout, r: number): number {
  const m = minimapRect(L);
  return roundHalfUp(m.y + 6 + (clamp(r, 0, HOLE_YARDS) / HOLE_YARDS) * (m.h - 12));
}

export type MinimapBand = 'rough' | 'fairway' | 'water' | 'sand' | 'green' | 'tee' | 'tick' | 'pole' | 'pin';
/**
 * The strip's painted shapes (column px; §3.9). Loop-2 critic must-fix 6a: a band from r0 to r1 spans
 * |y(r0) − y(r1)| px from the smaller y (the old code took y(r0) − y(r1), which was negative and clamped to 1 px).
 * Should-fix 6: the pin is a cream pole with a coral pennant, so it never reads as the amber ball dot.
 */
export function minimapShapes(L: ViewLayout): { band: MinimapBand; cls: string; rect: Rect }[] {
  const m = minimapRect(L);
  const x = m.x + 2; // inner left (inside the 2 px border); inner width 16
  const y = (r: number) => minimapY(L, r);
  const span = (r0: number, r1: number) => ({ y: Math.min(y(r0), y(r1)), h: Math.max(1, Math.abs(y(r0) - y(r1))) });
  const out: { band: MinimapBand; cls: string; rect: Rect }[] = [];
  const add = (band: MinimapBand, cls: string, rect: Rect) => out.push({ band, cls, rect });
  const rough = span(341, 440);
  add('rough', 'mm-rough', { x: x + 2, y: rough.y, w: 12, h: rough.h });
  const fw = span(31, 420);
  add('fairway', 'mm-fairway', { x: x + 5, y: fw.y, w: 6, h: fw.h });
  const tee = span(436, 444);
  add('tee', 'mm-tee', { x: x + 6, y: tee.y, w: 4, h: Math.max(2, tee.h) });
  // Heron Creek crossing band B (r 335 → 205), drawn as an unbroken diagonal of 2-px steps (post-pass should-fix 8:
  // the loop-2 strip drew at most 7 separate steps, which read as specks).
  const c0 = y(335);
  const c1 = y(205);
  // y grows towards the tee, so c0 (r 335) lies below c1 (r 205): count the steps on the absolute span (the loop-2
  // strip used the signed span, so it always drew just the two end steps).
  const steps = Math.max(1, Math.round(Math.abs(c1 - c0) / 2));
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    add('water', 'mm-water', { x: x + 1 + Math.round(k * 12), y: Math.round(c0 + k * (c1 - c0)), w: 3, h: 2 });
  }
  for (const b of BUNKERS) add('sand', 'mm-sand', { x: x + (b.lat > 0 ? 10 : 3), y: y(b.r) - 1, w: 3, h: 3 });
  const g = span(0, 30);
  add('green', 'mm-green', { x: x + 3, y: g.y, w: 10, h: g.h });
  for (const r of [300, 200, 100]) add('tick', 'mm-tick', { x: x, y: y(r), w: 3, h: 1 });
  add('pole', 'mm-pole', { x: x + 8, y: y(0) - 4, w: 1, h: 5 });
  add('pin', 'mm-pin', { x: x + 5, y: y(0) - 4, w: 3, h: 2 });
  return out;
}

/** Sign label font size round(18√q) and box (column px) at depth a. */
export function signBox(L: ViewLayout, yards: SignYards, a: number): { fontPx: number; rect: Rect; post: { x: number; y: number; top: number } } {
  const p = project(L, a, SIGN_LAT);
  const fontPx = roundHalfUp(18 * Math.sqrt(depthQ(a)));
  const top = p.y - heightPx(L, SIGN_POST_YDS, a);
  const label = SIGN_LABEL[yards];
  const w = Math.ceil(label.length * fontPx * 0.62) + 10;
  const h = fontPx + 8;
  // Centred on the post, but its right edge always stays left of cx − 12 (§3.4).
  const right = Math.min(p.x + w / 2, L.cx - 13);
  return { fontPx, rect: { x: roundHalfUp(right - w), y: top - h, w, h }, post: { x: p.x, y: p.y, top } };
}

export const near = (a: Rect, b: Rect, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
export const intersects = (a: Rect, b: Rect) => near(a, b, 0);
const shift = (r: Rect, dx: number): Rect => ({ ...r, x: r.x + dx });

/** Camera reference and the ball's pose at the scene's moment. */
interface Pose {
  camera: number;
  ballS: number;
  h: number;
  lat: number;
  visible: boolean;
  scale: number;
}

function restPose(inp: SceneInput): Pose {
  const s = HOLE_YARDS - (inp.holed ? 0 : inp.remaining);
  let camera = s;
  if (inp.endShot) {
    const target = endShotCamera(inp.L, inp.endShot.sheetTop, inp.holed ? 0 : inp.remaining);
    // The camera eases back from the resting ball (600 ms with motion on, a cut with motion off).
    const from = inp.endShot.fromCamera;
    const k = inp.motionOn ? smoothstep(clamp01(inp.endShot.t / END_SHOT_MS)) : 1;
    camera = from + (target - from) * k;
  }
  return { camera, ballS: s, h: 0, lat: 0, visible: !inp.holed, scale: 1 };
}

/** The ball and camera during a flight or miss effect (§3.6). */
export function flightPose(inp: Pick<SceneInput, 'weather'>, f: SceneFlight): Pose {
  const from = HOLE_YARDS - f.from;
  const t = Math.max(0, f.t);
  switch (f.kind) {
    case 'shot':
    case 'escape': {
      const F = flightF(f.kind);
      const ballS = from + f.moved * groundProgress(t, F);
      const camera = from + f.moved * cameraProgress(t, F);
      return { camera: Math.min(camera, ballS), ballS, h: heightYds(f.moved, inp.weather, t, F), lat: 0, visible: true, scale: 1 };
    }
    case 'putt': {
      const ballS = from + f.moved * groundProgress(t, PUTT_ROLL_MS);
      const shrink = clamp01((PUTT_ROLL_MS - t) / 100);
      return { camera: from, ballS, h: 0, lat: 0, visible: t < PUTT_ROLL_MS, scale: Math.max(0.3, shrink) };
    }
    case 'miss-rough': {
      const u = clamp01(t / 600);
      return { camera: from, ballS: from, h: 2 * 4 * u * (1 - u), lat: 0, visible: true, scale: 1 };
    }
    case 'miss-water': {
      const lat = creekLatClamped(f.from);
      const u = clamp01(t / 500);
      if (t < 500) return { camera: from, ballS: from, h: 3 * 4 * u * (1 - u), lat: lat * u, visible: true, scale: 1 };
      return { camera: from, ballS: from, h: 0, lat: t >= 900 ? 0 : lat, visible: t >= 900, scale: 1 };
    }
    case 'miss-bunker': {
      const u = clamp01(t / 300);
      return { camera: from, ballS: from, h: 2 * (1 - u), lat: 0, visible: true, scale: 1 };
    }
    case 'miss-putt': {
      const u = clamp01(t / 800);
      const lip = Math.max(0, f.from - 1);
      return { camera: from, ballS: from + lip * Math.sin(Math.PI * u), h: 0, lat: 0, visible: true, scale: 1 };
    }
    case 'escape-miss':
      return { camera: from, ballS: from, h: 0.6 * Math.sin(Math.PI * clamp01(t / 300)), lat: 0, visible: true, scale: 1 };
  }
}

/** Screen position (column px) of the ball for a pose, clamped into [bandTop + 8, bandBottom]. */
function ballScreen(L: ViewLayout, p: Pose): { x: number; y: number; groundY: number; a: number } {
  const a = p.ballS - p.camera;
  const g = project(L, a, p.lat);
  const y = clamp(g.y - heightPx(L, p.h, a), L.bandTop + 8, L.bandBottom);
  return { x: g.x, y, groundY: g.y, a };
}

const STREAKS = 8;

/** The full scene at one moment (§3.12). Pure: same input, same scene. */
export function sceneAt(inp: SceneInput): Scene {
  const { L } = inp;
  const f = inp.phase === 'flying' ? inp.flight : null;
  const pose = f ? flightPose(inp, f) : restPose(inp);
  const ball = ballScreen(L, pose);
  const x0 = L.x0;

  // Trail: the last 6 positions sampled 30 ms apart (shots and escapes, airborne only).
  const trail: { x: number; y: number }[] = [];
  if (f && (f.kind === 'shot' || f.kind === 'escape') && f.t < flightF(f.kind)) {
    for (let k = 1; k <= 6; k++) {
      const tk = f.t - 30 * k;
      if (tk < 0) break;
      const p = ballScreen(L, flightPose(inp, { ...f, t: tk }));
      trail.push({ x: p.x + x0, y: p.y });
    }
  }

  // Signs (§3.4, §3.10).
  const signs: SceneSign[] = SIGN_YARDS.map((yards) => {
    const a = HOLE_YARDS - yards - pose.camera;
    const b = signBox(L, yards, a);
    const rect = shift(b.rect, x0);
    let visible = b.fontPx >= 11 && a >= -10 && rect.y >= L.bandTop && rect.y + rect.h <= L.bandBottom;
    if (visible && inp.reveal && near(rect, inp.reveal, 8)) visible = false;
    return { yards, label: SIGN_LABEL[yards], a, fontPx: b.fontPx, visible, postDrawn: visible, rect, post: { ...b.post, x: b.post.x + x0 } };
  });

  // Flag (§3.4): pole height max(16, round(60 q)); the pennant flies left of the pole.
  const aPin = HOLE_YARDS - pose.camera;
  const pin = project(L, aPin, 0);
  const poleH = Math.max(16, roundHalfUp(60 * pin.q));
  const pennant = pennantFor(inp.weather);
  const penW = Math.max(9, roundHalfUp(poleH * 0.45));
  const flagRect: Rect = { x: pin.x - penW + x0, y: pin.y - poleH, w: penW + 3, h: poleH };

  const yds = pose.ballS;
  const shadowA = pose.ballS - pose.camera;
  const sq = depthQ(shadowA);
  // The shadow's y is the ball's ground point, so ball–shadow gap = the ball's height in px (0 at rest).
  const shadow = { x: ball.x + x0, y: ball.groundY, w: Math.max(4, roundHalfUp(12 * sq)), h: Math.max(2, roundHalfUp(5 * sq)) };

  // Tag, counter.
  const resting = inp.phase !== 'flying';
  let tag: Rect | null = null;
  let tagText: string | null = null;
  if (resting) {
    const anchor = inp.holed ? project(L, aPin, 0) : { x: ball.x, y: ball.y };
    tag = { x: anchor.x + TAG_GAP + x0, y: anchor.y - TAG_H / 2, w: TAG_W, h: TAG_H };
    tagText = inp.holed ? 'Holed' : `${inp.remaining} yds`;
  }
  let counter: Scene['counter'] = null;
  if (f && (f.kind === 'shot' || f.kind === 'escape' || f.kind === 'putt')) {
    const cy = clamp(ball.y, L.bandTop + COUNTER_H / 2, L.bandBottom - COUNTER_H / 2);
    const rect = { x: ball.x + TAG_GAP + x0, y: roundHalfUp(cy - COUNTER_H / 2), w: COUNTER_W, h: COUNTER_H };
    // Loop-2 critic must-fix 8: the plate never sits on the flag (it read as "the drive reached the pin"). It is
    // nudged right, clear of the flag's rect, keeping its vertical centre on the ball.
    if (near(rect, flagRect, COUNTER_FLAG_GAP)) rect.x = Math.max(rect.x, flagRect.x + flagRect.w + COUNTER_FLAG_GAP);
    counter = { rect, value: counterAt(f.moved, f.t, flightF(f.kind)) };
  }

  // Lie patch under the resting ball (the bunker patch also appears during a bunker miss).
  let liePatch: Lie = inp.lie;
  if (f?.kind === 'miss-bunker' && f.t >= 300) liePatch = 'bunker';
  else if (f?.kind === 'miss-rough' && f.t >= 300) liePatch = 'rough';
  else if (f) liePatch = inp.lie;

  // Effects.
  const t = f ? f.t : 0;
  let puff: Scene['fx']['puff'] = null;
  let tufts: Scene['fx']['tufts'] = null;
  const ripples: Scene['fx']['ripples'] = [];
  if (f) {
    const restP = project(L, HOLE_YARDS - f.from - pose.camera, 0);
    if (f.kind === 'escape' && t < 450) puff = { x: restP.x + x0, y: restP.y, p: t / 450 };
    if (f.kind === 'miss-bunker' && t >= 250 && t < 800) puff = { x: restP.x + x0, y: restP.y, p: (t - 250) / 550 };
    if (f.kind === 'escape-miss' && t < 600) puff = { x: restP.x + x0, y: restP.y, p: t / 600 };
    if (f.kind === 'miss-rough' && t < 800) tufts = { x: restP.x + x0, y: restP.y, p: t / 800 };
    if (f.kind === 'miss-water' && t >= 500 && t < 900) {
      const c = project(L, HOLE_YARDS - f.from - pose.camera, creekLatClamped(f.from));
      for (const d of [0, 120]) {
        const p = (t - 500 - d) / (400 - d);
        if (p > 0 && p < 1) ripples.push({ x: c.x + x0, y: c.y, p });
      }
      if (t < 650) puff = { x: c.x + x0, y: c.y, p: (t - 500) / 150 };
    }
  }

  const windy = inp.weather.strength !== 'calm';
  const streaks = inp.motionOn && windy ? STREAKS : 0;
  const streakDir = inp.weather.direction === 'head' ? 'toward' : inp.weather.direction === 'tail' ? 'away' : null;
  const idle = inp.motionOn ? inp.now : 0;

  let trace: Scene['minimap']['trace'] = null;
  if (inp.trace && !f) trace = { fromY: minimapY(L, inp.trace.from), toY: minimapY(L, inp.trace.to) };

  return {
    state: inp.phase,
    mode: L.mode,
    W: L.W,
    H: L.H,
    Wc: L.Wc,
    x0,
    bandTop: L.bandTop,
    bandBottom: L.bandBottom,
    horizonY: L.horizonY,
    ballY: L.ballY,
    K: L.K,
    cameraYds: pose.camera,
    ball: {
      yds,
      heightYds: pose.h,
      x: ball.x + x0,
      y: ball.y,
      // Loop-2 critic must-fix 8: never under BALL_MIN_R (a 2 × 2 art-pixel ball inside its ink outline).
      r: Math.max(BALL_MIN_R, BALL_R * pose.scale * Math.min(1, Math.max(0.35, depthQ(ball.a)))),
      visible: pose.visible,
      lat: pose.lat,
      groundA: ball.a,
    },
    shadow,
    trail,
    signs,
    flag: { rect: flagRect, pennant, side: 'left', poleX: pin.x + x0, footY: pin.y, poleH },
    liePatch,
    wind: { id: inp.weather.id, streaks, streakDir },
    minimap: { ballY: minimapY(L, HOLE_YARDS - yds), trace },
    reveal: inp.reveal ? { rect: inp.reveal } : null,
    tag,
    tagText,
    counter,
    fx: {
      kind: f ? f.kind : null,
      t,
      puff,
      ripples,
      tufts,
      halo: inp.motionOn ? 0.95 + 0.05 * Math.cos((2 * Math.PI * idle) / HALO_PERIOD_MS) : 1,
      twinkle: inp.motionOn ? Math.floor(idle / TWINKLE_MS) : 0,
      streakPhase: inp.motionOn ? idle / 1600 : 0,
    },
  };
}

// ---------------------------------------------------------------------------------------------- idle effects
export const HALO_PERIOD_MS = 2400;
export const TWINKLE_MS = 400;
export const IDLE_FRAME_MS = 70; // ≤ 15 fps (§3.8)

/** The halo's drawn radius in art pixels for a halo scale (0.9–1.0): the canvas resolution of the pulse. */
export const haloArtRadius = (halo: number) => Math.max(2, Math.round((11 * halo) / ART_PX));

/**
 * ms until the idle picture can next change (motion on, at rest): every idle frame while wind streaks move;
 * otherwise the next star-twinkle step or the next flip of the halo's drawn radius. Lets an idle page sleep
 * between visible changes instead of waking 15 times a second.
 */
export function nextIdleChangeMs(now: number, streaks: number): number {
  if (streaks > 0) return IDLE_FRAME_MS;
  const tw = TWINKLE_MS - (now % TWINKLE_MS);
  // haloArtRadius flips where 11 × halo / ART_PX crosses n + 0.5 for an integer n in the pulse range.
  const P = HALO_PERIOD_MS;
  const ph = ((now % P) + P) % P;
  let halo = Infinity;
  const lo = (11 * 0.9) / ART_PX;
  const hi = (11 * 1.0) / ART_PX;
  for (let n = Math.floor(lo); n + 0.5 <= hi; n++) {
    const c = (((n + 0.5) * ART_PX) / 11 - 0.95) / 0.05;
    if (c < -1 || c > 1) continue;
    const x = (Math.acos(c) / (2 * Math.PI)) * P;
    for (const at of [x, P - x, P + x, 2 * P - x]) if (at > ph) halo = Math.min(halo, at - ph);
  }
  return Math.max(1, Math.ceil(Math.min(tw, halo)));
}
