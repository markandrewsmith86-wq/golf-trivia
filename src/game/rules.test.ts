import { describe, expect, it } from 'vitest';
import { applyOutcome, initialState, isOver, type GameState } from './engine';
import {
  CLUB_MAX,
  GREEN_YARDS,
  PICKUP_STROKES,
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
import type { Lie, TierId } from './types';

/** Remaining after a correct tier-t full shot from r (§3.2 with the §2 club); 0 when r is on the green (holed). */
function f(t: TierId, lie: Lie, r: number): number {
  const club = clubFor(r);
  if (club === 'putter') return 0;
  return land(r, shotDistance(CLUB_MAX[club], t, lie));
}
const onGreen = (r: number) => (r <= GREEN_YARDS ? 0 : r);

describe('rarity tiers (§3.1)', () => {
  it('AC1: tier boundaries with n=1000 and n=7 (integer arithmetic)', () => {
    const cases: [number, number, TierId][] = [
      [0, 1000, 'legendary'],
      [9, 1000, 'legendary'],
      [10, 1000, 'rare'],
      [49, 1000, 'rare'],
      [50, 1000, 'uncommon'],
      [199, 1000, 'uncommon'],
      [200, 1000, 'common'],
      [400, 1000, 'common'],
      [401, 1000, 'popular'],
      [1000, 1000, 'popular'],
      [0, 7, 'legendary'],
      [1, 7, 'uncommon'],
      [2, 7, 'common'],
      [3, 7, 'popular'],
    ];
    for (const [c, n, tier] of cases) expect(tierFor(c, n), `${c}/${n}`).toBe(tier);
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

  it('AC2: the distance function reproduces all 30 cells of the §3.2 table', () => {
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

  it('lie factor: 70 from the rough, 100 from every other lie', () => {
    expect((['tee', 'fairway', 'green', 'bunker'] as const).map(lieFactor)).toEqual([100, 100, 100, 100]);
    expect(lieFactor('rough')).toBe(70);
  });
});

describe('clubs (§2)', () => {
  it('AC3: club function: 1, 30 putter; 31, 60 wedge; 61, 84 iron; 85, 114, 440 driver', () => {
    const cases: [number, string][] = [
      [1, 'putter'],
      [30, 'putter'],
      [31, 'wedge'],
      [60, 'wedge'],
      [61, 'iron'],
      [84, 'iron'],
      [85, 'driver'],
      [114, 'driver'],
      [440, 'driver'],
    ];
    for (const [r, club] of cases) expect(clubFor(r), `${r} yds`).toBe(club);
  });

  it('§2 consequence: any correct answer from 114 yds or closer finds the green', () => {
    for (let r = 31; r <= 114; r++) for (const t of TIERS) expect(f(t, 'fairway', r), `${t} from ${r}`).toBeLessThanOrEqual(30);
    expect(f('popular', 'fairway', 115)).toBeGreaterThan(30);
  });
});

describe('landing and bands (§1.1, §3.2)', () => {
  it('AC4: landing max(r − d, 3)', () => {
    const cases: [number, number, number][] = [
      [118, 126, 3],
      [202, 182, 20],
      [33, 30, 3],
      [34, 30, 4],
      [440, 84, 356],
      [104, 84, 20],
    ];
    for (const [r, d, out] of cases) expect(land(r, d), `${r}-${d}`).toBe(out);
  });

  it('lie after a move is green at 30 or under, else fairway (§1.2)', () => {
    expect([3, 30, 31, 356].map(lieAfterMove)).toEqual(['green', 'green', 'fairway', 'fairway']);
  });

  it('AC7: band lookup: 440, 341 rough; 340, 201 water; 200, 31 bunker; 30, 1 none', () => {
    expect([440, 341, 340, 201, 200, 31, 30, 1].map(hazardAt)).toEqual([
      'rough',
      'rough',
      'water',
      'water',
      'bunker',
      'bunker',
      'none',
      'none',
    ]);
  });
});

describe('score labels (§4.1)', () => {
  it('AC22: labels 3–9 (holed and picked up) and the "Label (vs)" text format', () => {
    const cases: [number, boolean, string, number, string][] = [
      [3, false, 'Birdie', -1, '-1'],
      [4, false, 'Par', 0, 'E'],
      [5, false, 'Bogey', 1, '+1'],
      [6, false, 'Double Bogey', 2, '+2'],
      [7, false, 'Triple Bogey', 3, '+3'],
      [8, false, 'Quadruple Bogey', 4, '+4'],
      [9, false, 'Quintuple Bogey', 5, '+5'],
      [9, true, 'Picked up', 5, '+5'],
    ];
    for (const [strokes, picked, label, vsPar, vsParText] of cases) {
      expect(scoreFor(strokes, picked), `${strokes}`).toEqual({ label, vsPar, vsParText });
    }
    const par = scoreFor(4, false);
    expect(`${par.label} (${par.vsParText})`).toBe('Par (E)');
    expect(`${scoreFor(3, false).label} (${scoreFor(3, false).vsParText})`).toBe('Birdie (-1)');
  });
});

describe('fairness and spread (§4)', () => {
  const sameTier = (tier: TierId) => {
    let s: GameState = initialState();
    const path = [s.remaining];
    while (!isOver(s)) {
      s = applyOutcome(s, { kind: 'correct', tier });
      path.push(s.holed ? 0 : s.remaining);
    }
    return { path, strokes: s.strokes, label: scoreFor(s.strokes, s.pickedUp).label };
  };

  it('AC16: same-tier paths and totals of §4.2; all-Popular ≤ 6, all-Common ≤ 5, pickup − all-Popular ≥ 2', () => {
    expect(sameTier('legendary')).toEqual({ path: [440, 160, 3, 0], strokes: 3, label: 'Birdie' });
    expect(sameTier('rare')).toEqual({ path: [440, 202, 3, 0], strokes: 3, label: 'Birdie' });
    expect(sameTier('uncommon')).toEqual({ path: [440, 258, 76, 3, 0], strokes: 4, label: 'Par' });
    expect(sameTier('common')).toEqual({ path: [440, 314, 188, 62, 3, 0], strokes: 5, label: 'Bogey' });
    expect(sameTier('popular')).toEqual({ path: [440, 356, 272, 188, 104, 20, 0], strokes: 6, label: 'Double Bogey' });
    expect(sameTier('popular').strokes).toBeLessThanOrEqual(6);
    expect(sameTier('common').strokes).toBeLessThanOrEqual(5);
    expect(PICKUP_STROKES - sameTier('popular').strokes).toBeGreaterThanOrEqual(2);
  });

  it('AC17: monotonicity per shot: onGreen(f(r)) ≤ onGreen(f(r+1)); rough ≥ fairway; rarer ≤ commoner', () => {
    for (const t of TIERS) {
      for (let r = 31; r <= 439; r++) {
        expect(onGreen(f(t, 'fairway', r)), `${t} fairway ${r}`).toBeLessThanOrEqual(onGreen(f(t, 'fairway', r + 1)));
      }
      for (let r = 341; r <= 439; r++) {
        expect(onGreen(f(t, 'rough', r)), `${t} rough ${r}`).toBeLessThanOrEqual(onGreen(f(t, 'rough', r + 1)));
        expect(f(t, 'rough', r), `${t} rough vs fairway ${r}`).toBeGreaterThanOrEqual(f(t, 'fairway', r));
      }
    }
    for (const lie of ['fairway', 'rough'] as const) {
      for (let r = 31; r <= 440; r++) {
        for (let i = 1; i < TIERS.length; i++) {
          expect(f(TIERS[i - 1], lie, r), `${TIERS[i - 1]} vs ${TIERS[i]} ${lie} ${r}`).toBeLessThanOrEqual(f(TIERS[i], lie, r));
        }
      }
    }
  });

  it('AC18: end to end: for every r in 31..439 and all 5^6 tier sequences, shots-to-green(r) ≤ shots-to-green(r + 1)', () => {
    // Precompute the next remaining for each tier and yardage on the fairway.
    const next = TIERS.map((t) => Array.from({ length: 441 }, (_v, r) => (r <= 30 ? r : f(t, 'fairway', r))));
    const NONE = 7;
    const shotsToGreen = (start: number, seq: number[]) => {
      let r = start;
      for (let i = 0; i < seq.length; i++) {
        r = next[seq[i]][r];
        if (r <= 30) return i + 1;
      }
      return NONE;
    };
    const seqs: number[][] = [];
    for (let n = 0; n < 5 ** 6; n++) {
      const seq: number[] = [];
      let x = n;
      for (let i = 0; i < 6; i++) {
        seq.push(x % 5);
        x = Math.floor(x / 5);
      }
      seqs.push(seq);
    }
    expect(seqs.length).toBe(15625);
    let violations = 0;
    for (let r = 31; r <= 439; r++) {
      for (const seq of seqs) if (shotsToGreen(r, seq) > shotsToGreen(r + 1, seq)) violations++;
    }
    expect(violations).toBe(0);
  });

  it('AC19: of the 25 tier pairs from the tee, exactly LL LR LU RL RR RU UL UR are on the green after 2 shots', () => {
    const letter: Record<TierId, string> = { legendary: 'L', rare: 'R', uncommon: 'U', common: 'C', popular: 'P' };
    const birdie: string[] = [];
    for (const a of TIERS) {
      for (const b of TIERS) {
        if (f(b, 'fairway', f(a, 'tee', 440)) <= 30) birdie.push(letter[a] + letter[b]);
      }
    }
    expect(birdie.sort()).toEqual(['LL', 'LR', 'LU', 'RL', 'RR', 'RU', 'UL', 'UR']);
  });
});
