/**
 * The windsock's pixels (specs/M2.md §2.8; loop-2 critic must-fix 4), pure. Drawn on a 20 × 20 grid with no
 * rotation, so nothing can fall outside the viewBox. Strength sets the pose (calm hangs short, breeze about 45°,
 * strong horizontal); direction is a chevron (down = towards you for head, up = towards the pin for tail).
 */
import type { Weather } from '../game/weather';

export type SockFill = 'ink' | 'mast' | 'red' | 'white' | 'chevron';
export interface SockPixel {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: SockFill;
}

export const SOCK_GRID = 20;

/** The sock's pixels for a weather, in a 20 × 20 grid (pure; Vitest checks bounds and that all five differ). */
export function sockPixels(w: Pick<Weather, 'strength' | 'direction'>): SockPixel[] {
  const out: SockPixel[] = [];
  const px = (x: number, y: number, ww: number, h: number, fill: SockFill) => out.push({ x, y, w: ww, h, fill });
  // Mast on the left, with an ink edge.
  px(2, 1, 3, 18, 'ink');
  px(3, 1, 1, 18, 'mast');
  const seg = (i: number): SockFill => (i % 2 ? 'white' : 'red');
  if (w.strength === 'calm' || !w.direction) {
    // Hangs short and limp beside the mast: three stripes going down.
    for (let i = 0; i < 3; i++) {
      const wd = i === 2 ? 2 : 3;
      px(4, 2 + i * 3, wd + 2, 4, 'ink');
      px(5, 3 + i * 3, wd, 2, seg(i));
    }
    return out;
  }
  if (w.strength === 'strong') {
    // Straight out: four stripes, tapering from the mouth at the mast.
    const hs = [5, 5, 4, 3];
    let x = 4;
    for (let i = 0; i < 4; i++) {
      const h = hs[i];
      const y = 2 + Math.floor((5 - h) / 2);
      px(x, y - 1, 5, h + 2, 'ink');
      px(x + 1, y, 3, h, seg(i));
      x += 3;
    }
  } else {
    // Breeze: raised about 45°, a stair of four stripes down and away from the mast.
    for (let i = 0; i < 4; i++) {
      const s = 4 - Math.min(i, 2);
      px(4 + i * 2, 2 + i * 2, s + 1, s + 1, 'ink');
      px(5 + i * 2, 3 + i * 2, s - 1, s - 1, seg(i));
    }
  }
  // Direction chevron at the bottom right: down for a headwind (towards you), up for a tailwind (towards the pin).
  const cx = 14;
  const head = w.direction === 'head';
  for (let j = 0; j < 4; j++) {
    const y = 13 + j;
    const half = head ? 3 - j : j;
    px(cx - half - 1, y, 1, 1, 'ink');
    px(cx + half + 1, y, 1, 1, 'ink');
    px(cx - half, y, 1, 1, 'chevron');
    px(cx + half, y, 1, 1, 'chevron');
  }
  px(cx - 1, head ? 17 : 12, 3, 1, 'ink');
  return out;
}

