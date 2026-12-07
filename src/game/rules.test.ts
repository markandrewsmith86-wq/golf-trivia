import { describe, expect, it } from 'vitest';
import {
  CLUB_MAX,
  clubFor,
  hazardAt,
  land,
  lieAfterMove,
  lieFactor,
  scoreFor,
  shotDistance,
  tierFor,
  TIERS,
} from './rules';
import type { TierId } from './types';

describe('rarity tiers (§3.1)', () => {
  it('AC1: tier boundaries with n=1000', () => {
    const cases: [number, TierId][] = [
      [0, 'legendary'],
      [9, 'legendary'],
      [10, 'rare'],
      [49, 'rare'],
      [50, 'uncommon'],
      [199, 'uncommon'],
      [200, 'common'],
      [400, 'common'],
      [401, 'popular'],
      [1000, 'popular'],
    ];
    for (const [c, tier] of cases) expect(tierFor(c, 1000), `count ${c}`).toBe(tier);
  });

  it('AC1: tier boundaries with n=7 (integer arithmetic, no float edges)', () => {
    expect(tierFor(0, 7)).toBe('legendary');
    expect(tierFor(1, 7)).toBe('uncommon');
    expect(tierFor(2, 7)).toBe('common');
    expect(tierFor(3, 7)).toBe('popular');
  });
});

describe('shot distance (§3.2)', () => {
  const table: Record<string, number[]> = {
    'driver/fairway': [280, 238, 182, 126, 84],
    'driver/rough': [196, 167, 127, 88, 59],
    'iron/fairway': [180, 153, 117, 81, 54],
    'iron/rough': [126, 107, 82, 57, 38],
    'wedge/fairway': [100, 85, 65, 45, 30],
    'wedge/rough': [70, 60, 46, 32, 21],
  };

  it('AC2: reproduces all 30 cells of the distance table', () => {
    let cells = 0;
    for (const [key, row] of Object.entries(table)) {
      const [club, lie] = key.split('/') as ['driver' | 'iron' | 'wedge', 'fairway' | 'rough'];
      TIERS.forEach((tier, i) => {
        expect(shotDistance(CLUB_MAX[club], tier, lie), `${key} ${tier}`).toBe(row[i]);
        cells++;
      });
    }
    expect(cells).toBe(30);
  });

  it('tee, fairway, green and bunker lies all use lie factor 100; rough uses 70', () => {
    expect(lieFactor('tee')).toBe(100);
    expect(lieFactor('fairway')).toBe(100);
    expect(lieFactor('green')).toBe(100);
    expect(lieFactor('bunker')).toBe(100);
    expect(lieFactor('rough')).toBe(70);
  });

  it('rarer is never shorter: distance is monotonic in tier for every club and lie', () => {
    for (const club of ['driver', 'iron', 'wedge'] as const) {
      for (const lie of ['fairway', 'rough'] as const) {
        const ds = TIERS.map((t) => shotDistance(CLUB_MAX[club], t, lie));
        for (let i = 1; i < ds.length; i++) expect(ds[i - 1]).toBeGreaterThan(ds[i]);
      }
    }
  });
});

describe('clubs (§2)', () => {
  it('AC3: automatic club by remaining yardage', () => {
    expect(clubFor(1)).toBe('putter');
    expect(clubFor(30)).toBe('putter');
    expect(clubFor(31)).toBe('wedge');
    expect(clubFor(100)).toBe('wedge');
    expect(clubFor(101)).toBe('iron');
    expect(clubFor(180)).toBe('iron');
    expect(clubFor(181)).toBe('driver');
    expect(clubFor(400)).toBe('driver');
  });
});

describe('landing (§3.2 pin-high cap)', () => {
  it('AC4: remaining = max(r - d, 3)', () => {
    expect(land(120, 280)).toBe(3);
    expect(land(162, 54)).toBe(108);
    expect(land(33, 30)).toBe(3);
    expect(land(34, 30)).toBe(4);
    expect(land(400, 84)).toBe(316);
  });

  it('lie after a move is green at 30 or under, else fairway (§1.2)', () => {
    expect(lieAfterMove(3)).toBe('green');
    expect(lieAfterMove(30)).toBe('green');
    expect(lieAfterMove(31)).toBe('fairway');
  });
});

describe('hazard bands (§1.1)', () => {
  it('AC7: band lookup at every boundary', () => {
    expect(hazardAt(400)).toBe('rough');
    expect(hazardAt(301)).toBe('rough');
    expect(hazardAt(300)).toBe('water');
    expect(hazardAt(181)).toBe('water');
    expect(hazardAt(180)).toBe('bunker');
    expect(hazardAt(31)).toBe('bunker');
    expect(hazardAt(30)).toBe('none');
    expect(hazardAt(1)).toBe('none');
  });
});

describe('score vs par (§4)', () => {
  it('AC17: labels and vs-par values', () => {
    const cases: [number, boolean, string, number, string][] = [
      [3, false, 'Birdie', -1, '-1'],
      [4, false, 'Par', 0, 'E'],
      [5, false, 'Bogey', 1, '+1'],
      [6, false, 'Double Bogey', 2, '+2'],
      [7, false, 'Triple Bogey', 3, '+3'],
      [8, false, 'Quadruple Bogey', 4, '+4'],
      [8, true, 'Picked up', 4, '+4'],
    ];
    for (const [strokes, pickedUp, label, vs, text] of cases) {
      expect(scoreFor(strokes, pickedUp)).toEqual({ label, vsPar: vs, vsParText: text });
    }
  });
});
