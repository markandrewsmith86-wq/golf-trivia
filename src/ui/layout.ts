/**
 * Pure hole-map geometry (specs/M1.md §9.4, AC36). Every number the map, its plates and the
 * reveal are positioned from comes from `mapLayout(W, H)`; the components only render it.
 * 1 SVG unit = 1 CSS px. The vertical mapping depends only on the viewport size, so the map
 * never rescales when the status row wraps or the sheet grows.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SignYards = 440 | 300 | 200 | 100;
export type Band = 'rough' | 'water' | 'bunker' | 'green';

export interface SignSpot {
  yards: SignYards;
  label: string;
  /** The board, ink outline included (≤ 60 × 20), centred on y(yards). The post is drawn outside it. */
  rect: Rect;
}

export interface LampSpot {
  /** Foot of the post (x is the post centre). */
  x: number;
  y: number;
  /** Post and lantern head, ink included. */
  rect: Rect;
}

export interface LabelSpot {
  band: Band;
  name: string;
  range: string;
  /** Yardage the plate is centred on (the band's middle). */
  yards: number;
  rect: Rect;
}

export interface MapLayout {
  W: number;
  H: number;
  /** Centreline x (W / 2). */
  cx: number;
  /** Scale, px per yard. */
  s: number;
  teeY: number;
  pinY: number;
  /** Sheet reserve at the bottom (the sheet never exceeds it while a question is on screen). */
  sheetReserve: number;
  /** Lanes (§9.4 table), x ranges. */
  lanes: {
    leftScenery: [number, number];
    signs: [number, number];
    fairway: [number, number];
    tag: [number, number];
    rightScenery: [number, number];
  };
  signs: SignSpot[];
  lamps: LampSpot[];
  labels: LabelSpot[];
  /** Pole x cx..cx+2 from pinY − 28 to pinY (its foot is the cup). */
  pole: Rect;
  /** Pennant, flying left of the pole (right edge = cx). */
  pennant: Rect;
  /** Union of pole (with its 1 px shade) and pennant. */
  flag: Rect;
}

/** Sheet reserve, tee pad and top reserve (124 px max header + 28 px flag), §9.4. */
export const SHEET_RESERVE = 232;
export const TEE_PAD = 24;
export const TOP_RESERVE = 152;
export const FLAG_H = 28;
export const TAG_W = 64;
export const TAG_H = 18;
export const COUNTER_W = 88;
export const COUNTER_H = 24;
/** Gap between the ball centre and a tag's left edge. */
export const TAG_GAP = 12;
export const SIGN_W = 60;
export const SIGN_H = 20;
export const LABEL_W = 84;
export const LABEL_H = 34;
export const LAMP_W = 10;
export const LAMP_H = 32;
/** Header height with a one-line status row: 4 + 44 + 18 + 4 + 20 + 8 (§7.2). It is never shorter. */
export const HEADER_MIN = 98;
/** The hole-out reveal's top sits at least this far below the cup (§7.5). */
export const HOLE_END_REVEAL_GAP = 40;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Scale s = clamp((H − 408) / 440, 0.5, 1.25) px per yard. */
export function scaleFor(H: number): number {
  return clamp((H - (SHEET_RESERVE + TEE_PAD + TOP_RESERVE)) / 440, 0.5, 1.25);
}

/** Ball centre y for r yards to pin: round(pinY + r·s). */
export function yAt(L: Pick<MapLayout, 'pinY' | 's'>, r: number): number {
  return Math.round(L.pinY + r * L.s);
}

const SIGN_SPOTS: { yards: SignYards; label: string }[] = [
  { yards: 440, label: 'Tee 440' },
  { yards: 300, label: '300' },
  { yards: 200, label: '200' },
  { yards: 100, label: '100' },
];

const LABEL_SPOTS: { band: Band; name: string; range: string; yards: number }[] = [
  { band: 'rough', name: 'Gorse rough', range: '341–440 yds', yards: 390 },
  { band: 'water', name: 'Heron Creek', range: 'Water 201–340', yards: 270 },
  { band: 'bunker', name: 'Bunkers', range: '31–200 yds', yards: 115 },
  { band: 'green', name: 'Green', range: '0–30 yds', yards: 15 },
];

/**
 * Lamp posts: side, x offset from the centreline, yardage of the post foot. Placed in yard
 * space between the hazard plates, so they scale with the hole and never meet a plate.
 */
const LAMP_SPOTS: { dx: number; yards: number }[] = [
  { dx: -155, yards: 190 },
  { dx: -170, yards: 330 },
  { dx: 131, yards: 62 },
  { dx: 157, yards: 232 },
  { dx: 137, yards: 408 },
];

export function mapLayout(W: number, H: number): MapLayout {
  const cx = W / 2;
  const s = scaleFor(H);
  const teeY = H - SHEET_RESERVE - TEE_PAD;
  const pinY = teeY - 440 * s;
  const base = { pinY, s };
  const y = (r: number) => yAt(base, r);

  // Lanes from the centreline (§9.4); at W = 390 they are exactly the table's numbers.
  const labelX = Math.max(4, cx - 191);
  const signX = Math.max(labelX + LABEL_W + 2, cx - 105);
  const lanes: MapLayout['lanes'] = {
    leftScenery: [0, cx - 107],
    signs: [signX, signX + SIGN_W],
    fairway: [cx - 44, cx + 44],
    tag: [cx + TAG_GAP, cx + 105],
    rightScenery: [cx + 109, W],
  };

  const signs = SIGN_SPOTS.map((sp) => ({
    ...sp,
    rect: { x: signX, y: y(sp.yards) - SIGN_H / 2, w: SIGN_W, h: SIGN_H },
  }));

  const labels = LABEL_SPOTS.map((sp) => ({
    ...sp,
    rect: { x: labelX, y: y(sp.yards) - LABEL_H / 2, w: LABEL_W, h: LABEL_H },
  }));

  // A lamp that would touch a plate (only possible on very short viewports) is left out.
  const lamps = LAMP_SPOTS.map(({ dx, yards }) => {
    const x = Math.round(cx + dx);
    const foot = y(yards);
    return { x, y: foot, rect: { x: x - LAMP_W / 2, y: foot - LAMP_H + 2, w: LAMP_W, h: LAMP_H } };
  }).filter((l) => l.rect.y > 0 && !labels.some((lb) => intersects(lb.rect, l.rect)));

  const pinTop = Math.round(pinY) - FLAG_H;
  const pole = { x: cx, y: pinTop, w: 2, h: FLAG_H };
  const pennant = { x: cx - 16, y: pinTop, w: 16, h: 12 };
  const flag = { x: pennant.x, y: pinTop, w: 16 + 3, h: FLAG_H };

  return { W, H, cx, s, teeY, pinY, sheetReserve: SHEET_RESERVE, lanes, signs, lamps, labels, pole, pennant, flag };
}

/** The resting ball tag: 64 × 18, left edge cx + 12, centred on the ball (or on the cup when holed). */
export function tagRect(L: MapLayout, r: number | 'holed'): Rect {
  const yc = r === 'holed' ? Math.round(L.pinY) : yAt(L, r);
  return { x: L.cx + TAG_GAP, y: yc - TAG_H / 2, w: TAG_W, h: TAG_H };
}

/** The flight counter: 88 × 24, left edge cx + 12, centred on the ball at r yards (or at a drawn y). */
export function counterRect(L: MapLayout, r: number, drawnY?: number): Rect {
  const yc = drawnY ?? yAt(L, r);
  return { x: L.cx + TAG_GAP, y: Math.round(yc) - COUNTER_H / 2, w: COUNTER_W, h: COUNTER_H };
}

export function intersects(a: Rect, b: Rect): boolean {  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Every rect that carries text or a post: signs, lamps, labels and the flag (AC36). */
export function obstacles(L: MapLayout): Rect[] {
  return [...L.signs.map((s) => s.rect), ...L.lamps.map((l) => l.rect), ...L.labels.map((l) => l.rect), L.flag];
}
