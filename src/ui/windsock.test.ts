/**
 * Loop-2 critic must-fix 4: the windsock's five poses. Calm hangs short, a breeze is raised about 45°, a strong
 * wind is horizontal; head and tail differ by a chevron (down = towards you, up = towards the pin), not by the
 * sock pointing up or down; nothing is drawn outside the 20 × 20 viewBox.
 */
import { describe, expect, it } from 'vitest';
import { WEATHERS } from '../game/weather';
import { SOCK_GRID, sockPixels, type SockPixel } from './sockArt';

const bitmap = (px: SockPixel[]) => {
  const g: string[][] = Array.from({ length: SOCK_GRID }, () => Array<string>(SOCK_GRID).fill('.'));
  for (const p of px) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) g[y][x] = p.fill[0];
  return g.map((r) => r.join('')).join('\n');
};
const sock = (px: SockPixel[]) => px.filter((p) => p.fill === 'red' || p.fill === 'white');
const bbox = (px: SockPixel[]) => ({
  x0: Math.min(...px.map((p) => p.x)),
  y0: Math.min(...px.map((p) => p.y)),
  x1: Math.max(...px.map((p) => p.x + p.w)),
  y1: Math.max(...px.map((p) => p.y + p.h)),
});

describe('windsock (§2.8, loop-2 must-fix 4)', () => {
  it('every pixel of every pose lies inside the viewBox', () => {
    for (const w of WEATHERS) {
      for (const p of sockPixels(w)) {
        expect(p.x >= 0 && p.y >= 0 && p.x + p.w <= SOCK_GRID && p.y + p.h <= SOCK_GRID, `${w.id} ${JSON.stringify(p)}`).toBe(true);
        expect(Number.isInteger(p.x) && Number.isInteger(p.y) && p.w > 0 && p.h > 0).toBe(true);
      }
    }
  });

  it('the five poses are pairwise different pictures', () => {
    const maps = WEATHERS.map((w) => bitmap(sockPixels(w)));
    for (let i = 0; i < maps.length; i++) for (let j = i + 1; j < maps.length; j++) expect(maps[i], `${WEATHERS[i].id} vs ${WEATHERS[j].id}`).not.toBe(maps[j]);
  });

  it('calm hangs short (taller than wide), breeze about 45°, strong horizontal (wider than tall)', () => {
    const by = Object.fromEntries(WEATHERS.map((w) => [w.id, bbox(sock(sockPixels(w)))]));
    const ratio = (id: string) => (by[id].x1 - by[id].x0) / (by[id].y1 - by[id].y0);
    expect(ratio('calm')).toBeLessThan(0.6);
    for (const id of ['breeze-head', 'breeze-tail']) {
      expect(ratio(id)).toBeGreaterThan(0.75);
      expect(ratio(id)).toBeLessThan(1.35);
    }
    for (const id of ['strong-head', 'strong-tail']) expect(ratio(id)).toBeGreaterThan(2);
    // The calm sock is short: it hangs no lower than half the mast.
    expect(by.calm.y1).toBeLessThanOrEqual(12);
  });

  it('head and tail share the sock and differ only by the chevron, which points down (head) or up (tail); calm has none', () => {
    for (const s of ['breeze', 'strong'] as const) {
      const head = sockPixels({ strength: s, direction: 'head' });
      const tail = sockPixels({ strength: s, direction: 'tail' });
      expect(bitmap(sock(head))).toBe(bitmap(sock(tail)));
      const chev = (px: SockPixel[]) => px.filter((p) => p.fill === 'chevron');
      const width = (px: SockPixel[], y: number) => {
        const row = chev(px).filter((p) => p.y === y);
        return Math.max(...row.map((p) => p.x)) - Math.min(...row.map((p) => p.x));
      };
      const ys = [...new Set(chev(head).map((p) => p.y))].sort((a, b) => a - b);
      // Head: widest at the top, a point at the bottom (▼); tail the reverse (▲).
      expect(width(head, ys[0])).toBeGreaterThan(width(head, ys[ys.length - 1]));
      expect(width(tail, ys[0])).toBeLessThan(width(tail, ys[ys.length - 1]));
    }
    expect(sockPixels({ strength: 'calm', direction: null }).some((p) => p.fill === 'chevron')).toBe(false);
  });

  it('post-pass should-fix 8: every sock stripe is at least 2 × 2 grid px and is not cut by an outline drawn after it', () => {
    for (const w of Object.values(WEATHERS)) {
      const px = sockPixels(w);
      for (const p of sock(px)) {
        expect(p.w >= 2 && p.h >= 2, `${w.id} stripe ${JSON.stringify(p)}`).toBe(true);
        const later = px.slice(px.indexOf(p) + 1).filter((q) => q.fill === 'ink');
        const cut = later.some((q) => q.x < p.x + p.w && p.x < q.x + q.w && q.y < p.y + p.h && p.y < q.y + q.h);
        expect(cut, `${w.id} stripe ${JSON.stringify(p)} cut by a later outline`).toBe(false);
      }
    }
  });
});

