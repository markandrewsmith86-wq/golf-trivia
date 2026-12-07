import { describe, expect, it } from 'vitest';
import { bunkerRects } from './art';
import { counterRect, intersects, mapLayout, obstacles, tagRect, yAt, type Rect } from './layout';

const right = (r: Rect) => r.x + r.w;
const bottom = (r: Rect) => r.y + r.h;

describe('map layout (§9.4)', () => {
  it('AC36: mapLayout(390, 844) numbers, lanes and no tag/counter collision at any yardage; mapLayout(390, 500) clamps s to 0.5', () => {
    const L = mapLayout(390, 844);
    expect(Math.abs(L.s - 436 / 440)).toBeLessThanOrEqual(0.0001);
    expect(L.teeY).toBe(588);
    expect(L.pinY).toBeCloseTo(152, 6);
    expect(L.cx).toBe(195);
    const y = (r: number) => yAt(L, r);
    expect([y(440), y(202), y(160), y(3)]).toEqual([588, 352, 311, 155]);

    const blockers = obstacles(L);
    expect(L.signs).toHaveLength(4);
    expect(L.labels).toHaveLength(4);
    expect(L.lamps.length).toBeGreaterThanOrEqual(3);

    // Tag and flight counter: in the tag lane and clear of every sign, lamp, flag and label, at every r and when holed.
    const tags: Rect[] = [tagRect(L, 'holed')];
    for (let r = 3; r <= 440; r++) tags.push(tagRect(L, r));
    for (const t of tags) {
      expect(t.w).toBe(64);
      expect(t.h).toBe(18);
      expect(t.x).toBeGreaterThanOrEqual(207);
      expect(right(t)).toBeLessThanOrEqual(300);
      for (const b of blockers) expect(intersects(t, b), `tag ${JSON.stringify(t)} vs ${JSON.stringify(b)}`).toBe(false);
    }
    for (let r = 3; r <= 440; r++) {
      const c = counterRect(L, r);
      expect(c.w).toBe(88);
      expect(c.h).toBe(24);
      expect(c.x).toBeGreaterThanOrEqual(207);
      expect(right(c)).toBeLessThanOrEqual(300);
      expect(c.y + c.h / 2).toBe(y(r));
      for (const b of blockers) expect(intersects(c, b), `counter at ${r}`).toBe(false);
    }
    // The holed tag is centred on the cup.
    expect(tagRect(L, 'holed').y + 9).toBe(152);

    // Lanes.
    for (const s of L.signs) {
      expect(s.rect.x).toBeGreaterThanOrEqual(90);
      expect(right(s.rect)).toBeLessThanOrEqual(150);
      expect(s.rect.w).toBeLessThanOrEqual(60);
      expect(s.rect.h).toBeLessThanOrEqual(20);
      expect(s.rect.y + s.rect.h / 2).toBe(y(s.yards));
    }
    expect(L.signs.map((s) => [s.yards, s.label])).toEqual([[440, 'Tee 440'], [300, '300'], [200, '200'], [100, '100']]);
    for (const l of L.labels) {
      expect(l.rect.x).toBeGreaterThanOrEqual(4);
      expect(right(l.rect)).toBeLessThanOrEqual(88);
      expect(Math.abs(l.rect.y + l.rect.h / 2 - y(l.yards))).toBeLessThanOrEqual(0.5);
    }
    expect(L.labels.map((l) => [l.band, l.yards, l.name, l.range])).toEqual([
      ['rough', 390, 'Gorse rough', '341–440 yds'],
      ['water', 270, 'Heron Creek', 'Water 201–340'],
      ['bunker', 115, 'Bunkers', '31–200 yds'],
      ['green', 15, 'Green', '0–30 yds'],
    ]);
    for (const lamp of L.lamps) {
      const r = lamp.rect;
      expect(right(r) <= 88 || r.x >= 304, `lamp at x ${r.x}`).toBe(true);
      for (const l of L.labels) expect(intersects(r, l.rect)).toBe(false);
      for (const s of L.signs) expect(intersects(r, s.rect)).toBe(false);
    }
    // Labels and signs never meet each other.
    for (const l of L.labels) for (const s of L.signs) expect(intersects(l.rect, s.rect)).toBe(false);

    // Flag: pole at cx (195–197) from pinY − 28 to pinY, pennant flying left.
    expect(L.pole).toEqual({ x: 195, y: 124, w: 2, h: 28 });
    expect(right(L.pennant)).toBeLessThanOrEqual(195);
    expect(L.flag.y).toBeGreaterThanOrEqual(124);
    expect(bottom(L.flag)).toBe(152);
    expect(right(L.flag)).toBeLessThan(207);

    // Sign 440 clears the sheet reserve (612) by ≥ 4.
    const tee = L.signs.find((s) => s.yards === 440)!;
    expect(bottom(tee.rect)).toBeLessThanOrEqual(612 - 4);
    expect(tee.rect.y).toBe(578);

    // Everything lies within x 0–390.
    for (const b of [...blockers, ...tags]) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(right(b)).toBeLessThanOrEqual(390);
    }

    // v4.1: no bunker under any ball tag; every bunker (ink outline included) at x ≤ cx + 10 or x ≥ cx + 80.
    const sand = bunkerRects(L);
    expect(sand).toHaveLength(4);
    for (const b of sand) {
      expect(right(b) <= L.cx + 10 || b.x >= L.cx + 80, `bunker ${JSON.stringify(b)}`).toBe(true);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(right(b)).toBeLessThanOrEqual(390);
      for (const t of tags) expect(intersects(t, b), `tag ${JSON.stringify(t)} on bunker ${JSON.stringify(b)}`).toBe(false);
    }
    // The 160 yds tag (bogey stroke 1) that sat on the 172-yd bunker in loop 4 is clear of sand.
    expect(sand.some((b) => intersects(tagRect(L, 160), b))).toBe(false);

    expect(mapLayout(390, 500).s).toBe(0.5);
    expect(mapLayout(390, 2000).s).toBe(1.25);
  });

  it('the lanes hold at other viewport heights: no tag or counter collision at 390 × 700 and 390 × 1000', () => {
    for (const H of [700, 1000]) {
      const L = mapLayout(390, H);
      const blockers = obstacles(L);
      for (let r = 3; r <= 440; r++) {
        for (const b of blockers) {
          expect(intersects(tagRect(L, r), b)).toBe(false);
          expect(intersects(counterRect(L, r), b)).toBe(false);
        }
      }
    }
  });
});
