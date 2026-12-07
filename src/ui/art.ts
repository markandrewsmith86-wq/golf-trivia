/**
 * Pixel-art scenery for the vertical hole (docs/ART.md §7, spec §9.4).
 * Everything is built from axis-aligned rects on a 2/4-unit grid so it renders as
 * chunky pixels with `shape-rendering="crispEdges"`. Deterministic: a seeded PRNG
 * places tufts, flowers and trees, so the art is identical on every render.
 * Map space: viewBox 0 0 128 488, y = 24 + yards to pin, centreline x = 64.
 * Scenery is also drawn from x −64 to 192 so the start-screen preview can show a wider view.
 */

export const PAL = {
  night: '#0F1713',
  ink: '#0A0F0C',
  cream: '#F4EAD5',
  lamp: '#E8A93A',
  pine: '#24402F',
  pineDeep: '#1B3324',
  treeDark: '#142A1C',
  treeMid: '#24402F',
  moss: '#3F6141',
  mossLight: '#4A6E48',
  rough: '#4E5A2C',
  roughDark: '#3A4521',
  roughLight: '#69773A',
  water: '#2F6C82',
  waterDark: '#24566A',
  waterLight: '#4B8EA3',
  sand: '#CDB57E',
  sandDark: '#A8915C',
  sandLight: '#E0CB98',
  green: '#5E9E4E',
  greenLight: '#71B25E',
  fringe: '#4F8442',
  wood: '#5B3A1F',
  woodLight: '#7A5230',
  ball: '#FFFDF5',
} as const;

export const MAP_W = 128;
export const MAP_H = 488;
export const PIN_Y = 24;
export const CENTRE_X = 64;
export const yOf = (yards: number) => PIN_Y + yards;

export interface Px {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  o?: number;
  cls?: string;
}

/** Row span of a stepped shape: [y, x0, x1) with row height h. */
interface Row {
  y: number;
  x0: number;
  x1: number;
  h: number;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const snap = (v: number, g = 2) => Math.round(v / g) * g;

/** Stepped ellipse rows on a `step`-unit grid. */
function ellipseRows(cx: number, cy: number, rx: number, ry: number, step = 4): Row[] {
  const rows: Row[] = [];
  for (let y = cy - ry; y < cy + ry; y += step) {
    const dy = (y + step / 2 - cy) / ry;
    const half = rx * Math.sqrt(Math.max(0, 1 - dy * dy));
    const hw = snap(half, 2);
    if (hw <= 0) continue;
    rows.push({ y: snap(y, 2), x0: snap(cx - hw, 2), x1: snap(cx + hw, 2), h: step });
  }
  return rows;
}

/** Fill rows with an ink outline of `ink` units around the whole stepped shape. */
function outlined(rows: Row[], fill: string, ink = 2): Px[] {
  const out: Px[] = rows.map((r) => ({ x: r.x0 - ink, y: r.y - ink, w: r.x1 - r.x0 + 2 * ink, h: r.h + 2 * ink, fill: PAL.ink }));
  for (const r of rows) out.push({ x: r.x0, y: r.y, w: r.x1 - r.x0, h: r.h, fill });
  return out;
}

// ---------------------------------------------------------------- fairway

/** Fairway half-width at map y (narrow through the gorse, widest at the creek, tapering to the green). */
function fairwayHalf(y: number): number {
  const r = y - PIN_Y;
  if (r > 340) return 10;
  if (r > 324) return 16;
  if (r > 200) return 22;
  if (r > 60) return 20 - Math.round(((200 - r) / 140) * 4);
  return 14;
}

function fairwayShift(y: number): number {
  // A gentle dog-leg wiggle, snapped to the 4-unit grid; the centreline stays inside the fairway.
  return snap(Math.sin(y / 70) * 4, 4);
}

export function fairway(): Px[] {
  const rows: Row[] = [];
  for (let y = 48; y < 456; y += 4) {
    const hw = fairwayHalf(y);
    const cx = CENTRE_X + fairwayShift(y);
    rows.push({ y, x0: cx - hw, x1: cx + hw, h: 4 });
  }
  const out = outlined(rows, PAL.moss);
  // Mowing stripes: every other 16-unit band a touch lighter.
  for (const r of rows) {
    if (Math.floor(r.y / 16) % 2 === 0) out.push({ x: r.x0, y: r.y, w: r.x1 - r.x0, h: 4, fill: PAL.mossLight });
  }
  return out;
}

// ---------------------------------------------------------------- tee and green

export function teeBox(): Px[] {
  const y = yOf(440);
  return [
    { x: 50, y: y - 10, w: 24, h: 20, fill: PAL.ink },
    { x: 52, y: y - 8, w: 20, h: 16, fill: PAL.cream, o: 0.85 },
    { x: 54, y: y - 6, w: 16, h: 12, fill: PAL.green },
    { x: 54, y: y - 6, w: 16, h: 2, fill: PAL.greenLight },
    // tee markers
    { x: 54, y: y + 3, w: 2, h: 2, fill: PAL.lamp },
    { x: 68, y: y + 3, w: 2, h: 2, fill: PAL.lamp },
  ];
}

export function green(): Px[] {
  const cx = CENTRE_X;
  const cy = 36;
  const fringe = outlined(ellipseRows(cx, cy, 30, 22, 4), PAL.fringe);
  const putting = ellipseRows(cx, cy, 25, 18, 4).map((r) => ({ x: r.x0, y: r.y, w: r.x1 - r.x0, h: r.h, fill: PAL.green }));
  // Light catching the top-left of the green.
  const sheen = ellipseRows(cx - 6, cy - 6, 12, 8, 2).map((r) => ({ x: r.x0, y: r.y, w: r.x1 - r.x0, h: r.h, fill: PAL.greenLight, o: 0.7 }));
  const cup: Px[] = [
    { x: 62, y: 23, w: 4, h: 3, fill: PAL.ink },
  ];
  return [...fringe, ...putting, ...sheen, ...cup];
}

// ---------------------------------------------------------------- hazards

/** Creek centre y at x (a diagonal from lower-left to upper-right, about 290 → 250 yds). */
export function creekY(x: number): number {
  return snap(306 - x * 0.28, 2);
}

export function creek(): { body: Px[]; glints: Px[] } {
  const body: Px[] = [];
  const ink: Px[] = [];
  const glints: Px[] = [];
  for (let x = -64; x < 192; x += 4) {
    const cy = creekY(x);
    ink.push({ x, y: cy - 8, w: 4, h: 16, fill: PAL.ink });
    body.push({ x, y: cy - 6, w: 4, h: 12, fill: PAL.water });
    body.push({ x, y: cy + 2, w: 4, h: 4, fill: PAL.waterDark });
  }
  const rand = mulberry32(7);
  for (let x = -60; x < 188; x += 10) {
    const cy = creekY(x);
    const off = snap((rand() - 0.5) * 6, 2);
    glints.push({ x, y: cy - 2 + off, w: 4, h: 2, fill: PAL.cream, o: 0.75, cls: `glint glint-${Math.floor(rand() * 3)}` });
  }
  // Footbridge at the left edge (wood planks across the creek).
  const bridge: Px[] = [];
  const bx = 10;
  const top = creekY(bx) - 12;
  bridge.push({ x: bx - 2, y: top - 2, w: 16, h: 28, fill: PAL.ink });
  for (let i = 0; i < 6; i++) bridge.push({ x: bx, y: top + i * 4, w: 12, h: 3, fill: i % 2 ? PAL.wood : PAL.woodLight });
  bridge.push({ x: bx - 2, y: top - 2, w: 2, h: 28, fill: PAL.woodLight });
  bridge.push({ x: bx + 12, y: top - 2, w: 2, h: 28, fill: PAL.woodLight });
  return { body: [...ink, ...body, ...bridge], glints };
}

function bunker(cx: number, cy: number, rx: number, ry: number): Px[] {
  const rows = ellipseRows(cx, cy, rx, ry, 4);
  const out = outlined(rows, PAL.sand);
  // Lip shadow along the top rows, light pixels lower down.
  const first = rows[0];
  if (first) out.push({ x: first.x0, y: first.y, w: first.x1 - first.x0, h: 2, fill: PAL.sandDark });
  rows.slice(1).forEach((r, i) => {
    if (i % 2 === 0) out.push({ x: r.x0 + 2, y: r.y + 2, w: 2, h: 2, fill: PAL.sandLight });
    if (i % 2 === 1 && r.x1 - r.x0 > 8) out.push({ x: r.x1 - 6, y: r.y, w: 2, h: 2, fill: PAL.sandLight });
  });
  return out;
}

export function bunkers(): Px[] {
  return [
    ...bunker(96, yOf(162), 12, 10), // right, mid-approach
    ...bunker(36, yOf(140), 10, 8), // left, short of the 100 sign
    ...bunker(92, yOf(40), 10, 8), // guarding the green, front right
    ...bunker(36, yOf(22), 6, 6), // pot bunker, back left of the green
  ];
}

// ---------------------------------------------------------------- rough, ground texture

/** Gorse rough either side of the fairway around the tee (341–440 yds), with amber flowers. */
export function gorse(): Px[] {
  const rand = mulberry32(21);
  const out: Px[] = [];
  const clumps: [number, number, number, number][] = [];
  for (let y = yOf(436); y > yOf(346); y -= 12) {
    for (const side of [-1, 1]) {
      const hw = fairwayHalf(y) + fairwayShift(y) * side;
      const x = CENTRE_X + side * (hw + 8 + rand() * 30) + fairwayShift(y);
      clumps.push([snap(x, 4), snap(y + rand() * 6, 2), 6 + snap(rand() * 6, 2), 4 + snap(rand() * 4, 2)]);
    }
  }
  // Extra clumps further out (seen in the wide preview).
  for (let y = yOf(440); y > 40; y -= 22) {
    for (const x of [-48 + rand() * 30, 150 + rand() * 30]) clumps.push([snap(x, 4), snap(y, 2), 6, 4]);
  }
  for (const [cx, cy, rx, ry] of clumps) {
    if (cx > 2 && cx < 48 && signNear(cy)) continue; // keep the yardage signs readable
    out.push(...outlined(ellipseRows(cx, cy, rx, ry, 2), PAL.rough));
    out.push({ x: cx - 2, y: cy - ry + 2, w: 2, h: 2, fill: PAL.roughLight });
    out.push({ x: cx + 2, y: cy, w: 2, h: 2, fill: PAL.roughDark });
    if (rand() < 0.7) out.push({ x: cx - rx / 2, y: cy - 2, w: 2, h: 2, fill: PAL.lamp });
    if (rand() < 0.5) out.push({ x: cx + rx / 2 - 2, y: cy + 2, w: 2, h: 2, fill: PAL.lamp });
  }
  return out;
}

/** Grass tufts scattered over the semi-rough (decorative texture). */
export function tufts(): Px[] {
  const rand = mulberry32(99);
  const out: Px[] = [];
  for (let i = 0; i < 140; i++) {
    const x = snap(-60 + rand() * 248, 2);
    const y = snap(50 + rand() * 420, 2);
    if (Math.abs(x - CENTRE_X - fairwayShift(y)) < fairwayHalf(y) + 4) continue;
    if (x > 2 && x < 48 && signNear(y)) continue;
    out.push({ x, y, w: 2, h: 4, fill: PAL.pineDeep });
    out.push({ x: x + 2, y: y + 2, w: 2, h: 2, fill: PAL.moss, o: 0.8 });
  }
  return out;
}

// ---------------------------------------------------------------- trees and lamps

const SIGN_YARDS = [440, 300, 200, 100] as const;
function signNear(y: number): boolean {
  return SIGN_YARDS.some((s) => Math.abs(yOf(s) - y) < 18);
}

function tree(cx: number, cy: number, size: number): Px[] {
  const out: Px[] = [];
  // Ground shadow to the lower right.
  out.push(...ellipseRows(cx + 4, cy + size - 2, size, 4, 2).map((r) => ({ x: r.x0, y: r.y, w: r.x1 - r.x0, h: r.h, fill: PAL.ink, o: 0.35 })));
  const lumps = [
    ...ellipseRows(cx, cy, size, size, 2),
    ...ellipseRows(cx - size / 2, cy + 2, size * 0.6, size * 0.6, 2),
    ...ellipseRows(cx + size / 2, cy + 1, size * 0.55, size * 0.6, 2),
    ...ellipseRows(cx, cy - size / 2, size * 0.6, size * 0.55, 2),
  ];
  const canopy = ellipseRows(cx, cy, size, size, 2);
  out.push(...outlined(lumps, PAL.treeDark));
  // Mid tone on the upper half, highlight pixels top-left, like lamp/moonlight on the crown.
  for (const r of canopy) {
    if (r.y < cy) out.push({ x: r.x0 + 2, y: r.y, w: Math.max(0, r.x1 - r.x0 - 6), h: r.h, fill: PAL.treeMid });
  }
  out.push({ x: cx - size / 2, y: cy - size / 2, w: 4, h: 2, fill: PAL.moss });
  out.push({ x: cx - size / 2 + 2, y: cy - size / 2 - 2, w: 2, h: 2, fill: PAL.mossLight });
  out.push({ x: cx + 2, y: cy - 2, w: 2, h: 2, fill: PAL.moss, o: 0.8 });
  return out;
}

/** A stepped pixel conifer: three tiers widening downwards, with a lit left edge. */
function conifer(cx: number, cy: number, size: number): Px[] {
  const out: Px[] = [];
  const rows: Row[] = [];
  const h = size * 2 + 4;
  const top = cy - size - 2;
  for (let y = top; y < top + h; y += 2) {
    const k = (y - top) / h;
    const tier = (k * 3) % 1; // saw-tooth gives the layered branches
    const hw = snap(2 + size * (0.35 + 0.65 * k) * (0.55 + 0.45 * tier), 2);
    rows.push({ y, x0: cx - hw, x1: cx + hw, h: 2 });
  }
  out.push(...ellipseRows(cx + 4, top + h, size * 0.8, 3, 2).map((r) => ({ x: r.x0, y: r.y, w: r.x1 - r.x0, h: r.h, fill: PAL.ink, o: 0.35 })));
  out.push(...outlined(rows, PAL.treeDark));
  for (const r of rows) out.push({ x: r.x0, y: r.y, w: 2, h: 2, fill: PAL.treeMid });
  out.push({ x: cx - 1, y: top, w: 2, h: 2, fill: PAL.moss });
  out.push({ x: cx - 1, y: top + h, w: 2, h: 3, fill: PAL.wood });
  return out;
}

export function trees(): Px[] {
  const rand = mulberry32(5);
  const spots: [number, number, number][] = [];
  // Right edge of the play map (x ≈ 112–132): a broken line of trees.
  for (let y = 70; y < 470; y += 26) {
    if (Math.abs(y - creekY(120)) < 16) continue;
    spots.push([snap(118 + rand() * 10, 2), snap(y + rand() * 8, 2), 8 + snap(rand() * 4, 2)]);
  }
  // Left edge, between the signs.
  for (let y = 60; y < 470; y += 30) {
    if (signNear(y) || Math.abs(y - creekY(0)) < 18) continue;
    spots.push([snap(-2 + rand() * 6, 2), snap(y, 2), 8 + snap(rand() * 4, 2)]);
  }
  // Behind the green.
  spots.push([24, 10, 8], [108, 8, 10]);
  // Wider scenery for the preview: looser copses, open links between them.
  for (let y = 20; y < 480; y += 34) {
    if (rand() < 0.75) spots.push([snap(-52 + rand() * 36, 2), snap(y, 2), 8 + snap(rand() * 5, 2)]);
    if (rand() < 0.75) spots.push([snap(146 + rand() * 36, 2), snap(y + 14, 2), 8 + snap(rand() * 5, 2)]);
  }
  spots.sort((a, b) => a[1] - b[1]);
  return spots.flatMap(([x, y, s], i) => (i % 3 === 1 ? conifer(x, y, s) : tree(x, y, s)));
}

export interface Lamp {
  x: number;
  y: number;
}
export const LAMPS: Lamp[] = [
  { x: 116, y: 236 },
  { x: 108, y: 408 },
  { x: -30, y: 120 },
  { x: 160, y: 60 },
];

export function lampPost({ x, y }: Lamp): Px[] {
  return [
    { x: x - 1, y: y - 22, w: 4, h: 24, fill: PAL.ink },
    { x: x, y: y - 20, w: 2, h: 20, fill: PAL.woodLight },
    { x: x - 3, y: y - 28, w: 8, h: 8, fill: PAL.ink },
    { x: x - 1, y: y - 26, w: 4, h: 4, fill: PAL.lamp },
    { x: x - 3, y: y, w: 8, h: 2, fill: PAL.ink },
  ];
}

// ---------------------------------------------------------------- signs

export const SIGNS = [
  { yards: 440, label: 'Tee 440' },
  { yards: 300, label: '300' },
  { yards: 200, label: '200' },
  { yards: 100, label: '100' },
] as const;

/** Sign board geometry (x 4–44), centred vertically on the sign's yardage. */
export function signBoard(yards: number): { x: number; y: number; w: number; h: number } {
  return { x: 4, y: yOf(yards) - 8, w: 40, h: 16 };
}

/** Pixel ball (8×8, round corners) as rects relative to its centre. */
export const BALL_PIXELS: Px[] = [
  // 2-unit ink outline around an 8×8 round pixel ball.
  { x: -4, y: -6, w: 8, h: 12, fill: PAL.ink },
  { x: -6, y: -4, w: 12, h: 8, fill: PAL.ink },
  { x: -5, y: -5, w: 10, h: 10, fill: PAL.ink },
  { x: -2, y: -4, w: 4, h: 8, fill: PAL.ball },
  { x: -4, y: -2, w: 8, h: 4, fill: PAL.ball },
  { x: -3, y: -3, w: 6, h: 6, fill: PAL.ball },
  { x: -2, y: -3, w: 2, h: 2, fill: '#FFFFFF' },
  { x: 1, y: 1, w: 2, h: 2, fill: '#E2DCCB' },
];
