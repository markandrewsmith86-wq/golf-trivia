/**
 * Pixel-art scenery for the full-bleed hole map (docs/ART.md §7, spec §9.4).
 * Everything is axis-aligned rects on a 4-unit pixel grid with 2-unit ink outlines, rendered with
 * `shape-rendering="crispEdges"`, so it reads as painted chunky pixels. Deterministic: a seeded
 * PRNG places tufts, gorse, trees and sheep, so the art is identical on every render.
 * All positions come from `mapLayout(W, H)`: the hole runs down the centreline cx, pin at the
 * top, tee at the bottom; scenery fills the outer lanes and continues under the sheet.
 */
import { intersects, yAt, type MapLayout, type Rect } from './layout';

export const PAL = {
  night: '#0F1713',
  ink: '#0A0F0C',
  cream: '#F4EAD5',
  lamp: '#E8A93A',
  lampHi: '#F3C56A',
  pine: '#24402F',
  pineDeep: '#1B3324',
  pineMid: '#2A4A36',
  treeDark: '#142A1C',
  treeMid: '#24402F',
  moss: '#3F6141',
  mossLight: '#4A6E48',
  fringe: '#355A3B',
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
  greenFringe: '#4F8442',
  wood: '#5B3A1F',
  woodLight: '#7A5230',
  woodDark: '#432A16',
  ball: '#FFFDF5',
  stone: '#5E6A62',
  stoneLight: '#7A867D',
  stoneDark: '#434D47',
  path: '#5F5440',
  pathLight: '#776A4F',
  wool: '#D6CEBB',
  woolShade: '#AFA690',
  sheepFace: '#2B2722',
  wall: '#9E967F',
  wallShade: '#7E7764',
  slate: '#2F3D45',
  slateLight: '#435560',
} as const;

export interface Px {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  o?: number;
  cls?: string;
}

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

const fillRows = (rows: Row[], fill: string, o?: number): Px[] =>
  rows.map((r) => ({ x: r.x0, y: r.y, w: r.x1 - r.x0, h: r.h, fill, o }));

/** Fill rows with an ink outline of `ink` units around the whole stepped shape. */
function outlined(rows: Row[], fill: string, ink = 2): Px[] {
  const out: Px[] = rows.map((r) => ({ x: r.x0 - ink, y: r.y - ink, w: r.x1 - r.x0 + 2 * ink, h: r.h + 2 * ink, fill: PAL.ink }));
  return out.concat(fillRows(rows, fill));
}

const grow = (r: Rect, d: number): Rect => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d });

// ---------------------------------------------------------------- hole shape

/** Fairway half-width at r yards: narrow through the gorse, widest over the creek, tapering to the green. */
function fairwayHalf(r: number): number {
  if (r > 340) return 22;
  if (r > 300) return 22 + Math.round(((340 - r) / 40) * 16);
  if (r > 200) return 38;
  if (r > 60) return 38 - Math.round(((200 - r) / 140) * 8);
  return 30;
}

/** Gentle wiggle of the fairway (≤ 4 units), so cx ± 44 always holds it. */
const fairwayShift = (y: number) => snap(Math.sin(y / 90) * 4, 2);

/** Yards to pin at map y (inverse of yAt, unrounded). */
const yardsAt = (L: MapLayout, y: number) => (y - L.pinY) / L.s;

export function creekY(L: MapLayout, x: number): number {
  const y0 = yAt(L, 292);
  const y1 = yAt(L, 248);
  return snap(y0 + ((y1 - y0) * x) / L.W + 5 * Math.sin(x / 37), 2);
}

export interface Scenery {
  ground: Px[];
  path: Px[];
  fairway: Px[];
  green: Px[];
  tee: Px[];
  gorse: Px[];
  creek: Px[];
  glints: Px[];
  bunkers: Px[];
  walls: Px[];
  bridge: Px[];
  clubhouse: Px[];
  /** Lit windows, for the glow circles. */
  windows: { x: number; y: number }[];
  smoke: Px[];
  trees: Px[];
  sheep: Px[];
  shrubs: Px[];
}

// ---------------------------------------------------------------- ground

function ground(L: MapLayout): Px[] {
  const rand = mulberry32(3);
  const out: Px[] = [];
  // Painterly mottling: big soft stepped blobs of darker and lighter grass.
  for (let i = 0; i < 46; i++) {
    const x = rand() * L.W;
    const y = rand() * L.H;
    const rx = 20 + rand() * 46;
    const ry = 10 + rand() * 22;
    out.push(...fillRows(ellipseRows(snap(x, 4), snap(y, 4), rx, ry, 4), rand() < 0.6 ? PAL.pineDeep : PAL.pineMid, 0.7));
  }
  // Tufts of grass over the semi-rough.
  for (let i = 0; i < 420; i++) {
    const x = snap(rand() * L.W, 2);
    const y = snap(rand() * L.H, 2);
    const r = yardsAt(L, y);
    if (r > -40 && r < 445 && Math.abs(x - L.cx - fairwayShift(y)) < fairwayHalf(r) + 6) continue;
    const tall = rand() < 0.5;
    out.push({ x, y, w: 2, h: tall ? 4 : 2, fill: PAL.treeDark });
    out.push({ x: x + 2, y: y + 2, w: 2, h: 2, fill: rand() < 0.5 ? PAL.moss : PAL.mossLight, o: 0.8 });
  }
  return out;
}

// ---------------------------------------------------------------- fairway, green, tee

function fairway(L: MapLayout): Px[] {
  const rows: Row[] = [];
  const top = snap(yAt(L, 26), 4);
  const bottom = snap(L.teeY - 16, 4);
  for (let y = top; y < bottom; y += 4) {
    const hw = fairwayHalf(yardsAt(L, y));
    const c = L.cx + fairwayShift(y);
    rows.push({ y, x0: c - hw, x1: c + hw, h: 4 });
  }
  // A darker first cut around the fairway, then the ink edge, then the mown grass.
  const cut: Px[] = rows.map((r) => ({ x: r.x0 - 6, y: r.y, w: r.x1 - r.x0 + 12, h: 4, fill: PAL.fringe }));
  const out = cut.concat(outlined(rows, PAL.moss));
  for (const r of rows) {
    if (Math.floor(r.y / 20) % 2 === 0) out.push({ x: r.x0, y: r.y, w: r.x1 - r.x0, h: 4, fill: PAL.mossLight });
  }
  // A few divots and dew pixels.
  const rand = mulberry32(17);
  for (const r of rows) {
    if (rand() < 0.22) out.push({ x: snap(r.x0 + 4 + rand() * (r.x1 - r.x0 - 8), 2), y: r.y + 2, w: 2, h: 2, fill: rand() < 0.5 ? PAL.fringe : '#5A8257' });
  }
  return out;
}

function green(L: MapLayout): Px[] {
  const cx = L.cx;
  const cy = snap(L.pinY + 6, 2);
  const fringe = outlined(ellipseRows(cx, cy, 46, 28, 4), PAL.greenFringe);
  const putting = fillRows(ellipseRows(cx, cy, 40, 23, 4), PAL.green);
  // Dithered fringe pixels and light catching the top-left.
  const dither: Px[] = [];
  for (const r of ellipseRows(cx, cy, 43, 26, 4)) {
    for (let x = r.x0; x < r.x1; x += 8) dither.push({ x: x + ((r.y / 4) % 2 ? 4 : 0), y: r.y, w: 2, h: 2, fill: PAL.green, o: 0.6 });
  }
  const sheen = fillRows(ellipseRows(cx - 10, cy - 8, 18, 9, 2), PAL.greenLight, 0.75);
  const py = Math.round(L.pinY);
  const cup: Px[] = [
    { x: cx - 3, y: py - 2, w: 8, h: 4, fill: PAL.ink },
    { x: cx - 1, y: py - 3, w: 4, h: 6, fill: PAL.ink },
  ];
  return [...fringe, ...dither, ...putting, ...sheen, ...cup];
}

/** The tee: a narrow box along the line of play (clear of the tag lane at cx + 12), with markers. */
function tee(L: MapLayout): Px[] {
  const x = L.cx - 12;
  const y = L.teeY - 20;
  return [
    { x: x - 2, y: y - 2, w: 28, h: 44, fill: PAL.ink },
    { x, y, w: 24, h: 40, fill: PAL.cream, o: 0.8 },
    { x: x + 2, y: y + 2, w: 20, h: 36, fill: PAL.green },
    { x: x + 2, y: y + 2, w: 20, h: 4, fill: PAL.greenLight },
    { x: x + 2, y: y + 20, w: 20, h: 2, fill: PAL.greenFringe, o: 0.6 },
    { x: x + 2, y: y + 30, w: 20, h: 2, fill: PAL.greenFringe, o: 0.6 },
    // tee markers either side of the ball
    { x: x + 3, y: y + 8, w: 4, h: 4, fill: PAL.ink },
    { x: x + 4, y: y + 9, w: 2, h: 2, fill: PAL.lamp },
    { x: x + 17, y: y + 8, w: 4, h: 4, fill: PAL.ink },
    { x: x + 18, y: y + 9, w: 2, h: 2, fill: PAL.lamp },
  ];
}

// ---------------------------------------------------------------- hazards

function creek(L: MapLayout): { body: Px[]; glints: Px[] } {
  const ink: Px[] = [];
  const body: Px[] = [];
  const banks: Px[] = [];
  const glints: Px[] = [];
  const rand = mulberry32(7);
  for (let x = -4; x < L.W + 4; x += 4) {
    const cy = creekY(L, x);
    ink.push({ x, y: cy - 10, w: 4, h: 20, fill: PAL.ink });
    body.push({ x, y: cy - 8, w: 4, h: 16, fill: PAL.water });
    body.push({ x, y: cy + 2, w: 4, h: 6, fill: PAL.waterDark });
    body.push({ x, y: cy - 8, w: 4, h: 2, fill: PAL.waterLight, o: 0.55 });
    // reeds and bank stones
    if (rand() < 0.35) banks.push({ x, y: cy - 14, w: 2, h: 4, fill: PAL.mossLight }, { x: x + 2, y: cy - 12, w: 2, h: 2, fill: PAL.roughLight });
    if (rand() < 0.25) banks.push({ x, y: cy + 10, w: 4, h: 2, fill: PAL.stoneLight, o: 0.8 });
  }
  for (let x = 4; x < L.W; x += 14) {
    const cy = creekY(L, x);
    const off = snap((rand() - 0.5) * 8, 2);
    glints.push({ x, y: cy - 2 + off, w: 4 + (rand() < 0.4 ? 2 : 0), h: 2, fill: PAL.cream, o: 0.75, cls: `glint glint-${Math.floor(rand() * 3)}` });
  }
  return { body: [...ink, ...body, ...banks], glints };
}

function bunker(cx: number, cy: number, rx: number, ry: number, seed: number): Px[] {
  const rows = ellipseRows(cx, cy, rx, ry, 4);
  const out = outlined(rows, PAL.sand);
  const first = rows[0];
  if (first) out.push({ x: first.x0, y: first.y, w: first.x1 - first.x0, h: 4, fill: PAL.sandDark });
  const rand = mulberry32(seed);
  rows.slice(1).forEach((r, i) => {
    // rake lines and lit grains
    if (i % 2 === 1 && r.x1 - r.x0 > 12) out.push({ x: r.x0 + 4, y: r.y + 1, w: r.x1 - r.x0 - 8, h: 1, fill: PAL.sandDark, o: 0.55 });
    if (rand() < 0.7) out.push({ x: snap(r.x0 + 2 + rand() * Math.max(2, r.x1 - r.x0 - 6), 2), y: r.y + 2, w: 2, h: 2, fill: PAL.sandLight });
  });
  return out;
}

/**
 * Bunker centres and radii. v4.1 (§9.4): no bunker may run under the ball tag, so every bunker lies at
 * x ≤ cx + 10 or x ≥ cx + 80 (the widest tag ends at cx + 76). The two right-hand bunkers moved right,
 * into the edge of the right scenery lane; the left-hand ones are unchanged.
 */
function bunkerSpots(L: MapLayout): [number, number, number, number][] {
  const c = L.cx;
  const y = (r: number) => yAt(L, r);
  return [
    [c - 58, y(150), 18, 12],
    [c + 101, y(172), 18, 12],
    [c + 97, y(40), 14, 10],
    [c - 52, y(22), 10, 8],
  ];
}

function bunkers(L: MapLayout): Px[] {
  return bunkerSpots(L).flatMap(([x, y, rx, ry], i) => bunker(x, y, rx, ry, i + 1));
}

/** Bounding box of a set of pixels. */
function boundsOf(px: Px[]): Rect {
  const x0 = Math.min(...px.map((p) => p.x));
  const y0 = Math.min(...px.map((p) => p.y));
  const x1 = Math.max(...px.map((p) => p.x + p.w));
  const y1 = Math.max(...px.map((p) => p.y + p.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** (v4.1, AC36) The drawn box of every bunker, ink outline included, in map units. */
export function bunkerRects(L: MapLayout): Rect[] {
  return bunkerSpots(L).map(([x, y, rx, ry], i) => boundsOf(bunker(x, y, rx, ry, i + 1)));
}

/** Gorse rough either side of the fairway in band A (341–440 yds), with amber flowers. */
function gorse(L: MapLayout, keepOut: Rect[]): Px[] {
  const rand = mulberry32(21);
  const out: Px[] = [];
  const y0 = yAt(L, 344);
  const y1 = yAt(L, 438);
  for (let y = y0; y < y1; y += 9) {
    for (let x = 8 + rand() * 10; x < L.W - 6; x += 22 + rand() * 16) {
      const r = yardsAt(L, y);
      const gap = Math.abs(x - L.cx - fairwayShift(y)) - fairwayHalf(r);
      if (gap < 10) continue;
      const rx = 7 + snap(rand() * 6, 2);
      const ry = 5 + snap(rand() * 3, 2);
      const box = { x: x - rx - 2, y: y - ry - 2, w: 2 * rx + 4, h: 2 * ry + 4 };
      if (keepOut.some((k) => intersects(k, box))) continue;
      const cx = snap(x, 2);
      const cy = snap(y + rand() * 4, 2);
      out.push(...outlined(ellipseRows(cx, cy, rx, ry, 2), rand() < 0.5 ? PAL.rough : PAL.roughDark));
      out.push({ x: cx - rx + 4, y: cy - ry + 2, w: 4, h: 2, fill: PAL.roughLight });
      out.push({ x: cx + 2, y: cy + 2, w: 2, h: 2, fill: PAL.roughDark });
      const flowers = 1 + Math.floor(rand() * 3);
      for (let f = 0; f < flowers; f++) {
        out.push({ x: snap(cx - rx + 3 + rand() * (2 * rx - 6), 2), y: snap(cy - ry + 2 + rand() * (2 * ry - 4), 2), w: 2, h: 2, fill: rand() < 0.6 ? PAL.lamp : PAL.lampHi });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- path, bridge, walls

/** Cart path waypoints: from the clubhouse up the right lane, over the footbridge, to the green. */
function pathPoints(L: MapLayout): [number, number][] {
  const c = L.cx;
  const y = (r: number) => yAt(L, r);
  return [
    [c + 128, L.H - 120],
    [c + 140, L.teeY + 8],
    [c + 144, y(360)],
    [c + 141, creekY(L, c + 141) + 18],
    [c + 141, creekY(L, c + 141) - 18],
    [c + 136, y(170)],
    [c + 124, y(70)],
    [c + 96, y(16)],
    [c + 56, y(4)],
  ];
}

function path(L: MapLayout): Px[] {
  const pts = pathPoints(L);
  const out: Px[] = [];
  const rand = mulberry32(31);
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
    for (let k = 0; k <= steps; k++) {
      const x = snap(ax + ((bx - ax) * k) / steps, 2);
      const y = snap(ay + ((by - ay) * k) / steps, 4);
      out.push({ x: x - 6, y, w: 12, h: 4, fill: PAL.pineDeep });
      out.push({ x: x - 4, y, w: 8, h: 4, fill: PAL.path });
      if (rand() < 0.3) out.push({ x: x - 2 + snap(rand() * 4, 2), y, w: 2, h: 2, fill: PAL.pathLight });
    }
  }
  return out;
}

function bridgeRect(L: MapLayout): Rect {
  const x = L.cx + 141;
  const cy = creekY(L, x);
  return { x: x - 10, y: cy - 16, w: 20, h: 32 };
}

/** A wooden footbridge carrying the path over Heron Creek. */
function bridge(L: MapLayout): Px[] {
  const b = bridgeRect(L);
  const out: Px[] = [{ x: b.x + 2, y: b.y, w: b.w - 4, h: b.h, fill: PAL.ink }];
  for (let y = b.y + 2; y < b.y + b.h - 2; y += 4) {
    out.push({ x: b.x + 4, y, w: b.w - 8, h: 3, fill: (y / 4) % 2 ? PAL.wood : PAL.woodLight });
  }
  // rails and posts
  for (const x of [b.x, b.x + b.w - 4]) {
    out.push({ x, y: b.y - 2, w: 4, h: b.h + 4, fill: PAL.ink });
    out.push({ x: x + 1, y: b.y, w: 2, h: b.h, fill: PAL.woodLight });
    out.push({ x: x - 1, y: b.y - 4, w: 6, h: 4, fill: PAL.ink }, { x: x - 1, y: b.y + b.h, w: 6, h: 4, fill: PAL.ink });
  }
  return out;
}

/** A dry-stone wall from x0 to x1 at y (two courses of stones on ink), with optional gaps. */
function wall(x0: number, x1: number, y: number, gaps: [number, number][], seed: number): Px[] {
  const rand = mulberry32(seed);
  const out: Px[] = [];
  const inGap = (x: number) => gaps.some(([a, b]) => x + 6 > a && x < b);
  for (let x = snap(x0, 2); x < x1; x += 6) {
    if (inGap(x)) continue;
    out.push({ x: x - 1, y: y - 1, w: 8, h: 10, fill: PAL.ink });
  }
  for (let course = 0; course < 2; course++) {
    for (let x = snap(x0, 2) + (course ? 3 : 0); x < x1 - 2; x += 6) {
      if (inGap(x)) continue;
      const shade = rand();
      out.push({ x, y: y + course * 4, w: 5, h: 3, fill: shade < 0.3 ? PAL.stoneDark : shade < 0.8 ? PAL.stone : PAL.stoneLight });
      if (course === 0 && rand() < 0.4) out.push({ x: x + 1, y, w: 2, h: 1, fill: PAL.stoneLight });
    }
  }
  // moss on the coping
  for (let x = snap(x0, 4); x < x1; x += 12) if (!inGap(x) && rand() < 0.5) out.push({ x, y: y - 2, w: 4, h: 2, fill: PAL.mossLight });
  return out;
}

function wallRects(L: MapLayout): { rects: Rect[]; px: Px[] } {
  const yR = yAt(L, 322);
  const yL = yAt(L, 214);
  const pathX = L.cx + 144;
  const right = wall(L.lanes.rightScenery[0], L.W, yR, [[pathX - 8, pathX + 8]], 41);
  const left = wall(0, L.lanes.leftScenery[1] - 2, yL, [[30, 40]], 43);
  return {
    rects: [
      { x: L.lanes.rightScenery[0] - 2, y: yR - 3, w: L.W, h: 12 },
      { x: 0, y: yL - 3, w: L.lanes.leftScenery[1], h: 12 },
    ],
    px: [...right, ...left],
  };
}

// ---------------------------------------------------------------- clubhouse

function clubhouseRect(L: MapLayout): Rect {
  return { x: L.cx + 92, y: L.teeY + 14, w: 92, h: 76 };
}

/** A small whitewashed links clubhouse below the tee, with a slate roof and lit windows. */
function clubhouse(L: MapLayout): { px: Px[]; windows: { x: number; y: number }[]; smoke: Px[] } {
  const r = clubhouseRect(L);
  const x0 = snap(r.x, 2);
  const y0 = snap(r.y, 2);
  const w = 88;
  const out: Px[] = [];
  const windows: { x: number; y: number }[] = [];
  // shadow
  out.push({ x: x0 + 6, y: y0 + 70, w: w, h: 6, fill: PAL.ink, o: 0.4 });
  // chimney (behind the roof ridge)
  out.push({ x: x0 + 14, y: y0 - 10, w: 12, h: 18, fill: PAL.ink });
  out.push({ x: x0 + 16, y: y0 - 8, w: 8, h: 14, fill: PAL.stone });
  out.push({ x: x0 + 16, y: y0 - 8, w: 8, h: 2, fill: PAL.stoneLight });
  // roof: stepped slate, widening downwards
  const roofH = 26;
  for (let i = 0; i < roofH; i += 2) {
    const inset = snap(10 - (i * 10) / roofH, 2);
    out.push({ x: x0 + inset - 2, y: y0 + i - 2, w: w - 2 * inset + 4, h: 4, fill: PAL.ink });
  }
  for (let i = 0; i < roofH - 2; i += 2) {
    const inset = snap(10 - (i * 10) / roofH, 2);
    out.push({ x: x0 + inset, y: y0 + i, w: w - 2 * inset, h: 2, fill: i % 6 === 0 ? PAL.slateLight : PAL.slate });
  }
  out.push({ x: x0 + 10, y: y0, w: w - 20, h: 2, fill: PAL.slateLight });
  // dormer with a lit window
  out.push({ x: x0 + 50, y: y0 + 4, w: 16, h: 16, fill: PAL.ink });
  out.push({ x: x0 + 52, y: y0 + 6, w: 12, h: 12, fill: PAL.wall });
  out.push({ x: x0 + 54, y: y0 + 9, w: 8, h: 8, fill: PAL.lamp });
  out.push({ x: x0 + 57, y: y0 + 9, w: 2, h: 8, fill: PAL.woodDark });
  out.push({ x: x0 + 54, y: y0 + 9, w: 8, h: 2, fill: PAL.lampHi });
  windows.push({ x: x0 + 58, y: y0 + 13 });
  // walls
  const wy = y0 + roofH - 2;
  out.push({ x: x0 - 2, y: wy, w: w + 4, h: 44, fill: PAL.ink });
  out.push({ x: x0, y: wy + 2, w, h: 40, fill: PAL.wall });
  out.push({ x: x0, y: wy + 2, w, h: 3, fill: PAL.wallShade });
  out.push({ x: x0, y: wy + 38, w, h: 4, fill: PAL.wallShade });
  // three lit windows and a door
  for (const wx of [x0 + 8, x0 + 28, x0 + 66]) {
    out.push({ x: wx - 2, y: wy + 10, w: 14, h: 16, fill: PAL.ink });
    out.push({ x: wx, y: wy + 12, w: 10, h: 12, fill: PAL.lamp });
    out.push({ x: wx, y: wy + 12, w: 10, h: 2, fill: PAL.lampHi });
    out.push({ x: wx + 4, y: wy + 12, w: 2, h: 12, fill: PAL.woodDark }, { x: wx, y: wy + 17, w: 10, h: 2, fill: PAL.woodDark });
    windows.push({ x: wx + 5, y: wy + 18 });
  }
  out.push({ x: x0 + 44, y: wy + 14, w: 16, h: 28, fill: PAL.ink });
  out.push({ x: x0 + 46, y: wy + 16, w: 12, h: 26, fill: PAL.wood });
  out.push({ x: x0 + 46, y: wy + 16, w: 12, h: 2, fill: PAL.woodLight });
  out.push({ x: x0 + 55, y: wy + 28, w: 2, h: 2, fill: PAL.lamp });
  // smoke from the chimney (decorative, drifting pixels)
  const smoke: Px[] = [
    { x: x0 + 18, y: y0 - 16, w: 4, h: 4, fill: PAL.stoneLight, o: 0.35, cls: 'smoke s0' },
    { x: x0 + 22, y: y0 - 24, w: 4, h: 4, fill: PAL.stoneLight, o: 0.25, cls: 'smoke s1' },
    { x: x0 + 18, y: y0 - 32, w: 6, h: 4, fill: PAL.stoneLight, o: 0.15, cls: 'smoke s2' },
  ];
  return { px: out, windows, smoke };
}

// ---------------------------------------------------------------- trees, shrubs, sheep

function tree(cx: number, cy: number, size: number): Px[] {
  const out: Px[] = [];
  out.push(...fillRows(ellipseRows(cx + 5, cy + size - 2, size, 4, 2), PAL.ink, 0.35));
  const lumps = [
    ...ellipseRows(cx, cy, size, size, 2),
    ...ellipseRows(cx - size / 2, cy + 2, size * 0.6, size * 0.6, 2),
    ...ellipseRows(cx + size / 2, cy + 1, size * 0.55, size * 0.6, 2),
    ...ellipseRows(cx, cy - size / 2, size * 0.6, size * 0.55, 2),
  ];
  out.push(...outlined(lumps, PAL.treeDark));
  for (const r of ellipseRows(cx, cy, size, size, 2)) {
    if (r.y < cy) out.push({ x: r.x0 + 2, y: r.y, w: Math.max(0, r.x1 - r.x0 - 6), h: r.h, fill: PAL.treeMid });
  }
  // lit crown pixels, like lamplight on the top-left
  out.push({ x: snap(cx - size / 2, 2), y: snap(cy - size / 2, 2), w: 4, h: 2, fill: PAL.moss });
  out.push({ x: snap(cx - size / 2 + 2, 2), y: snap(cy - size / 2 - 2, 2), w: 2, h: 2, fill: PAL.mossLight });
  out.push({ x: snap(cx + 2, 2), y: snap(cy - 2, 2), w: 2, h: 2, fill: PAL.moss, o: 0.8 });
  out.push({ x: snap(cx - size / 4, 2), y: snap(cy + size / 4, 2), w: 2, h: 2, fill: PAL.pineMid });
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
    const tier = (k * 3) % 1;
    const hw = snap(2 + size * (0.35 + 0.65 * k) * (0.55 + 0.45 * tier), 2);
    rows.push({ y, x0: cx - hw, x1: cx + hw, h: 2 });
  }
  out.push(...fillRows(ellipseRows(cx + 4, top + h, size * 0.8, 3, 2), PAL.ink, 0.35));
  out.push(...outlined(rows, PAL.treeDark));
  for (const r of rows) out.push({ x: r.x0, y: r.y, w: 2, h: 2, fill: PAL.treeMid });
  out.push({ x: cx - 1, y: top, w: 2, h: 2, fill: PAL.moss });
  out.push({ x: cx - 1, y: top + h, w: 2, h: 3, fill: PAL.wood });
  return out;
}

function shrub(cx: number, cy: number, size: number): Px[] {
  const out = outlined(ellipseRows(cx, cy, size, size * 0.7, 2), PAL.treeDark);
  out.push({ x: cx - 2, y: cy - 2, w: 2, h: 2, fill: PAL.moss });
  return out;
}

/** A grazing sheep (side view, about 14 × 10), facing left or right. */
function sheep(x: number, y: number, facing: 1 | -1): Px[] {
  const f = (dx: number, w: number) => (facing === 1 ? x + dx : x - dx - w);
  return [
    { x: f(-6, 16), y: y + 6, w: 16, h: 2, fill: PAL.ink, o: 0.35 },
    // legs
    { x: f(-4, 2), y: y + 3, w: 2, h: 4, fill: PAL.sheepFace },
    { x: f(4, 2), y: y + 3, w: 2, h: 4, fill: PAL.sheepFace },
    // woolly body with an ink outline
    { x: f(-6, 14), y: y - 4, w: 14, h: 8, fill: PAL.ink },
    { x: f(-5, 12), y: y - 5, w: 12, h: 10, fill: PAL.ink },
    { x: f(-4, 12), y: y - 4, w: 12, h: 8, fill: PAL.wool },
    { x: f(-5, 14), y: y - 3, w: 14, h: 6, fill: PAL.wool },
    { x: f(-4, 12), y: y + 1, w: 12, h: 2, fill: PAL.woolShade },
    { x: f(-2, 2), y: y - 4, w: 2, h: 2, fill: PAL.cream },
    { x: f(2, 2), y: y - 3, w: 2, h: 2, fill: PAL.cream },
    // head, grazing
    { x: f(8, 6), y: y - 2, w: 6, h: 6, fill: PAL.ink },
    { x: f(9, 4), y: y - 1, w: 4, h: 4, fill: PAL.sheepFace },
    { x: f(9, 2), y: y - 2, w: 2, h: 2, fill: PAL.woolShade },
  ];
}

interface Spot {
  x: number;
  y: number;
  size: number;
}

function placeTrees(L: MapLayout, keepOut: Rect[]): Px[] {
  const rand = mulberry32(5);
  const spots: Spot[] = [];
  const ok = (x: number, y: number, size: number) => {
    const box = { x: x - size - 2, y: y - size - 2, w: 2 * size + 8, h: 2 * size + 6 };
    if (box.x + box.w > L.lanes.tag[0] && box.x < L.lanes.tag[1] && y > L.pinY - 20) return false; // keep the tag lane open
    if (box.x + box.w > L.lanes.fairway[0] - 4 && box.x < L.lanes.fairway[1] + 4 && y > L.pinY - 30) return false;
    if (Math.abs(y - creekY(L, x)) < size + 12) return false;
    if (keepOut.some((k) => intersects(k, box))) return false;
    return !spots.some((s) => Math.hypot(s.x - x, s.y - y) < (s.size + size) * 0.85);
  };
  const tryAdd = (x: number, y: number, size: number) => {
    const sx = snap(x, 2);
    const sy = snap(y, 2);
    if (ok(sx, sy, size)) spots.push({ x: sx, y: sy, size });
  };
  // A backdrop of trees behind the green (mostly under the header fade).
  for (let x = 10; x < L.W; x += 26 + rand() * 10) tryAdd(x, L.pinY - 44 - rand() * 30, 12 + snap(rand() * 6, 2));
  // Outer lanes: dense along the edges, looser towards the hole.
  for (let y = L.pinY - 30; y < L.H; y += 14 + rand() * 10) {
    tryAdd(4 + rand() * 30, y, 10 + snap(rand() * 6, 2));
    tryAdd(L.lanes.leftScenery[1] - 20 - rand() * 30, y + 6, 9 + snap(rand() * 5, 2));
    tryAdd(L.W - 6 - rand() * 26, y + 3, 10 + snap(rand() * 7, 2));
    tryAdd(L.lanes.rightScenery[0] + 10 + rand() * 36, y + 9, 9 + snap(rand() * 5, 2));
  }
  // Under the sheet, around the tee and the clubhouse.
  for (let y = L.teeY + 30; y < L.H; y += 22) {
    for (let x = 12 + rand() * 20; x < L.W; x += 34 + rand() * 20) tryAdd(x, y + rand() * 10, 10 + snap(rand() * 6, 2));
  }
  spots.sort((a, b) => a.y - b.y);
  return spots.flatMap((s, i) => (i % 3 === 1 ? conifer(s.x, s.y, s.size) : tree(s.x, s.y, s.size)));
}

function placeShrubs(L: MapLayout, keepOut: Rect[]): Px[] {
  const rand = mulberry32(61);
  const out: Px[] = [];
  for (let i = 0; i < 40; i++) {
    const x = snap(L.lanes.signs[0] + rand() * (L.lanes.signs[1] - L.lanes.signs[0]), 2);
    const y = snap(L.pinY + 40 + rand() * (L.teeY - L.pinY), 2);
    const box = { x: x - 8, y: y - 8, w: 16, h: 14 };
    if (keepOut.some((k) => intersects(k, box))) continue;
    if (Math.abs(y - creekY(L, x)) < 16) continue;
    if (Math.abs(x - L.cx - fairwayShift(y)) < fairwayHalf(yardsAt(L, y)) + 12) continue;
    out.push(...shrub(x, y, 5 + snap(rand() * 2, 2)));
  }
  return out;
}

function sheepSpots(L: MapLayout): { x: number; y: number; facing: 1 | -1 }[] {
  const c = L.cx;
  return [
    { x: c + 120, y: yAt(L, 198), facing: 1 }, // v4.1: below the moved 172-yd bunker, off its sand
    { x: c + 168, y: yAt(L, 160), facing: -1 },
    { x: c + 160, y: yAt(L, 200), facing: 1 },
    { x: c - 76, y: yAt(L, 238), facing: -1 },
  ];
}

// ---------------------------------------------------------------- assembly

/** All static scenery for a layout. */
export function buildScenery(L: MapLayout): Scenery {
  const walls = wallRects(L);
  const club = clubhouse(L);
  const sheepAt = sheepSpots(L);
  const sheepRects = sheepAt.map((s) => ({ x: s.x - 12, y: s.y - 8, w: 24, h: 18 }));
  const pathRects = pathPoints(L).map(([x, y]) => ({ x: x - 8, y: y - 8, w: 16, h: 16 }));
  // Keep scenery off the plates, signs and lamps, so text and posts always read cleanly.
  const plates = [
    ...L.labels.map((l) => grow(l.rect, 4)),
    ...L.signs.map((s) => grow(s.rect, 6)),
    ...L.lamps.map((l) => grow(l.rect, 4)),
  ];
  const sand = bunkerSpots(L).map(([x, y, rx, ry]) => ({ x: x - rx - 6, y: y - ry - 6, w: 2 * rx + 12, h: 2 * ry + 12 }));
  const keepOut = [...plates, ...walls.rects, ...sheepRects, ...pathRects, ...sand, bridgeRect(L), grow(clubhouseRect(L), 4)];
  const water = creek(L);
  return {
    ground: ground(L),
    path: path(L),
    fairway: fairway(L),
    green: green(L),
    tee: tee(L),
    gorse: gorse(L, [...L.signs.map((s) => grow(s.rect, 4)), grow(clubhouseRect(L), 4)]),
    creek: water.body,
    glints: water.glints,
    bunkers: bunkers(L),
    walls: walls.px,
    bridge: bridge(L),
    clubhouse: club.px,
    windows: club.windows,
    smoke: club.smoke,
    trees: placeTrees(L, keepOut),
    sheep: sheepAt.flatMap((s) => sheep(s.x, s.y, s.facing)),
    shrubs: placeShrubs(L, keepOut),
  };
}

/** Lamp post and lantern head inside its layout rect (post foot at x, y). */
export function lampPost(x: number, y: number): Px[] {
  return [
    { x: x - 4, y: y, w: 8, h: 2, fill: PAL.ink },
    { x: x - 2, y: y - 20, w: 4, h: 21, fill: PAL.ink },
    { x: x - 1, y: y - 19, w: 2, h: 19, fill: PAL.woodLight },
    { x: x - 5, y: y - 30, w: 10, h: 11, fill: PAL.ink },
    { x: x - 3, y: y - 28, w: 6, h: 7, fill: PAL.lamp },
    { x: x - 3, y: y - 28, w: 6, h: 2, fill: PAL.lampHi },
    { x: x - 1, y: y - 28, w: 2, h: 7, fill: PAL.ink, o: 0.5 },
  ];
}

/** Pixel ball (10 × 10 with a 2-unit ink outline) as rects relative to its centre. */
export const BALL_PIXELS: Px[] = [
  { x: -4, y: -6, w: 8, h: 12, fill: PAL.ink },
  { x: -6, y: -4, w: 12, h: 8, fill: PAL.ink },
  { x: -5, y: -5, w: 10, h: 10, fill: PAL.ink },
  { x: -2, y: -4, w: 4, h: 8, fill: PAL.ball },
  { x: -4, y: -2, w: 8, h: 4, fill: PAL.ball },
  { x: -3, y: -3, w: 6, h: 6, fill: PAL.ball },
  { x: -2, y: -3, w: 2, h: 2, fill: '#FFFFFF' },
  { x: 1, y: 1, w: 2, h: 2, fill: '#E2DCCB' },
];
