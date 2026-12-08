/** M2 §2: designed weather and fairness (acceptance criteria 1–16). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealCopy } from './display';
import {
  applyOutcome,
  currentQuestion,
  initialState,
  isOver,
  restart,
  submitAnswer,
  timeoutAnswer,
  type GameState,
  type Outcome,
} from './engine';
import { answersOfTier } from './questions';
import { CLUB_MAX, GREEN_YARDS, PICKUP_STROKES, clubFor, hazardAt, land, scoreFor, shotDistance, TIERS } from './rules';
import { timerView } from './timing';
import type { Lie, TierId } from './types';
import {
  CALM,
  WEATHERS,
  WIND_PCT,
  apexFactor,
  pennantFor,
  selectWeather,
  weatherById,
  weatherEffect,
  weatherFixture,
  weatherPlateText,
  weatherTitle,
  windPct,
  type Weather,
} from './weather';

const W = (id: string): Weather => weatherById(id)!;
const IDS = ['calm', 'breeze-head', 'strong-head', 'breeze-tail', 'strong-tail'] as const;
const ORDER = ['strong-head', 'breeze-head', 'calm', 'breeze-tail', 'strong-tail'] as const;
const L: Record<TierId, string> = { legendary: 'L', rare: 'R', uncommon: 'U', common: 'C', popular: 'P' };
const CLUBS = ['driver', 'iron', 'wedge'] as const;

/** Remaining after a correct tier-t full shot from r with the weather's club; 0 when r is on the green. */
function f(w: Weather, t: TierId, lie: Lie, r: number): number {
  const club = clubFor(r, w);
  if (club === 'putter') return 0;
  return land(r, shotDistance(CLUB_MAX[club], t, lie, w));
}
const onGreen = (r: number) => (r <= GREEN_YARDS ? 0 : r);

afterEach(() => vi.restoreAllMocks());

describe('A. weather factor and distance (§2.2–§2.4)', () => {
  it('AC1: WIND_PCT equals §2.2 cell for cell; calm is 100 for every tier', () => {
    expect(WIND_PCT).toEqual({
      calm: { legendary: 100, rare: 100, uncommon: 100, common: 100, popular: 100 },
      breeze: {
        head: { legendary: 99, rare: 98, uncommon: 96, common: 94, popular: 91 },
        tail: { legendary: 105, rare: 104, uncommon: 103, common: 102, popular: 101 },
      },
      strong: {
        head: { legendary: 98, rare: 97, uncommon: 94, common: 90, popular: 82 },
        tail: { legendary: 110, rare: 108, uncommon: 106, common: 104, popular: 103 },
      },
    });
    for (const t of TIERS) expect(windPct(CALM, t)).toBe(100);
  });

  it('AC2: shotDistance reproduces all 100 cells of §2.6.1; calm equals the M1 formula for every clubMax 1–300', () => {
    const table: Record<string, string> = {
      calm: '280/180/100/196 238/153/85/167 182/117/65/127 126/81/45/88 84/54/30/59',
      'breeze-head': '277/178/99/194 233/150/83/163 175/112/62/122 118/76/42/83 76/49/27/54',
      'strong-head': '274/176/98/192 231/148/82/162 171/110/61/120 113/73/41/79 69/44/25/48',
      'breeze-tail': '294/189/105/206 248/159/88/173 187/121/67/131 129/83/46/90 85/55/30/59',
      'strong-tail': '308/198/110/216 257/165/92/180 193/124/69/135 131/84/47/92 87/56/31/61',
    };
    let cells = 0;
    for (const id of IDS) {
      const w = W(id);
      const got = TIERS.map((t) =>
        [
          shotDistance(280, t, 'fairway', w),
          shotDistance(180, t, 'fairway', w),
          shotDistance(100, t, 'fairway', w),
          shotDistance(280, t, 'rough', w),
        ].join('/'),
      ).join(' ');
      expect(got, id).toBe(table[id]);
      cells += 20;
    }
    expect(cells).toBe(100);
    const pct = { legendary: 100, rare: 85, uncommon: 65, common: 45, popular: 30 };
    for (let c = 1; c <= 300; c++) {
      for (const t of TIERS) {
        for (const lie of ['tee', 'fairway', 'rough', 'green'] as const) {
          const m1 = Math.floor((c * pct[t] * (lie === 'rough' ? 70 : 100) + 5000) / 10000);
          expect(shotDistance(c, t, lie, CALM)).toBe(m1);
          expect(shotDistance(c, t, lie)).toBe(m1);
        }
      }
    }
  });

  it('AC3: clubFor gives the §2.4 switch points in every weather (each boundary and boundary + 1)', () => {
    const table: Record<string, [number, number]> = {
      calm: [60, 84],
      'breeze-head': [57, 79],
      'strong-head': [55, 74],
      'breeze-tail': [60, 85],
      'strong-tail': [61, 86],
    };
    for (const id of IDS) {
      const w = W(id);
      const [wedge, iron] = table[id];
      expect([30, 31, wedge, wedge + 1, iron, iron + 1].map((r) => clubFor(r, w)), id).toEqual([
        'putter',
        'wedge',
        'wedge',
        'iron',
        'iron',
        'driver',
      ]);
    }
    expect([30, 31, 60, 61, 84, 85].map((r) => clubFor(r))).toEqual(['putter', 'wedge', 'wedge', 'iron', 'iron', 'driver']);
    // "Any correct answer reaches the green from ≤" column.
    const reach: Record<string, number> = { calm: 114, 'breeze-head': 106, 'strong-head': 99, 'breeze-tail': 115, 'strong-tail': 117 };
    for (const id of IDS) {
      const w = W(id);
      let best = 0;
      for (let r = 31; r <= 440; r++) if (TIERS.every((t) => onGreen(f(w, t, 'fairway', r)) === 0)) best = r;
      expect(best, id).toBe(reach[id]);
    }
  });

  it('AC4: initialState() is calm, and initialState({ weather: calm }) deep-equals it; Play again keeps the weather', () => {
    expect(initialState().weather.id).toBe('calm');
    expect(initialState({ weather: CALM })).toEqual(initialState());
    const s = initialState({ weather: W('strong-tail'), timed: false });
    expect(restart(applyOutcome(s, { kind: 'wrong' }))).toEqual(s);
  });
});

/** Same-tier path from the tee in a weather. */
function sameTier(w: Weather, tier: TierId) {
  let s: GameState = initialState({ weather: w });
  const path = [s.remaining];
  while (!isOver(s)) {
    s = applyOutcome(s, { kind: 'correct', tier });
    path.push(s.holed ? 0 : s.remaining);
  }
  return { path: path.slice(0, -1).join('→') + '→holed', strokes: s.strokes, holed: s.holed };
}

describe('A. fairness tables (§2.6)', () => {
  it('AC5: the 25 same-tier paths and scores of §2.6.2', () => {
    const table: Record<TierId, string[]> = {
      legendary: ['440→160→3', '440→163→3', '440→166→3', '440→146→3', '440→132→3'],
      rare: ['440→202→3', '440→207→3', '440→209→3', '440→192→3', '440→183→3'],
      uncommon: ['440→258→76→3', '440→265→90→3', '440→269→98→3', '440→253→66→3', '440→247→54→3'],
      common: ['440→314→188→62→3', '440→322→204→86→3', '440→327→214→101→3', '440→311→182→53→7', '440→309→178→47→3'],
      popular: [
        '440→356→272→188→104→20',
        '440→364→288→212→136→60→11',
        '440→371→302→233→164→95→26',
        '440→355→270→185→100→15',
        '440→353→266→179→92→5',
      ],
    };
    for (const t of TIERS) {
      IDS.forEach((id, i) => {
        const got = sameTier(W(id), t);
        const want = table[t][i];
        expect(got.path, `${t} ${id}`).toBe(`${want}→holed`);
        expect(got.holed).toBe(true);
        expect(got.strokes, `${t} ${id}`).toBe(want.split('→').length);
      });
    }
  });

  it('AC6: rank strategies on the fixture (k-th most common answer every time), §2.6.3', () => {
    const table: Record<string, number[]> = {
      calm: [6, 5, 4, 4, 3, 3],
      'breeze-head': [7, 5, 4, 4, 4, 3],
      'strong-head': [7, 5, 4, 4, 4, 3],
      'breeze-tail': [6, 5, 4, 4, 3, 3],
      'strong-tail': [6, 5, 4, 4, 3, 3],
    };
    const paths: Record<string, string> = {};
    for (const id of IDS) {
      const totals = [1, 2, 3, 4, 5, 6].map((k) => {
        let s = initialState({ weather: W(id) });
        const path = [440];
        while (!isOver(s)) {
          const cur = currentQuestion(s)!;
          s = submitAnswer(s, cur.question.answers[k - 1].text).state;
          path.push(s.remaining);
        }
        expect(s.holed).toBe(true);
        if (k === 5) paths[id] = path.slice(0, 4).join('→');
        return s.strokes;
      });
      expect(totals, id).toEqual(table[id]);
    }
    expect(paths['breeze-head']).toBe('440→207→32→3');
    expect(paths['strong-head']).toBe('440→209→38→3');
  });

  it('AC7: birdie pairs from the tee in every weather, §2.6.4; birdie always possible; none with a Popular answer', () => {
    const want: Record<string, string[]> = {
      calm: ['LL', 'LR', 'LU', 'RL', 'RR', 'RU', 'UL', 'UR'],
      'breeze-head': ['LL', 'LR', 'LU', 'RL', 'RR', 'UL'],
      'strong-head': ['LL', 'LR', 'LU', 'RL', 'RR', 'UL'],
      'breeze-tail': ['CL', 'LC', 'LL', 'LR', 'LU', 'RL', 'RR', 'RU', 'UL', 'UR'],
      'strong-tail': ['CL', 'LC', 'LL', 'LR', 'LU', 'RL', 'RR', 'RU', 'UL', 'UR'],
    };
    for (const id of IDS) {
      const w = W(id);
      const pairs: string[] = [];
      for (const a of TIERS) for (const b of TIERS) if (onGreen(f(w, b, 'fairway', f(w, a, 'tee', 440))) === 0) pairs.push(L[a] + L[b]);
      expect(pairs.sort(), id).toEqual(want[id].sort());
      expect(pairs.length).toBeGreaterThan(0);
      expect(pairs.some((p) => p.includes('P'))).toBe(false);
    }
  });
});

interface Summary {
  max: number;
  pickedUp: boolean;
  /** Fewest Popular full shots on any path that ends on 9 strokes (Infinity if none). */
  minPopAt9: number;
  terminals: number;
}

/**
 * Every round from `s` where each answer is a correct tier, plus at most `misses` wrong answers (or timeouts),
 * a bunker escape always answered correctly. Memoised on the fields that decide the rest of the hole.
 */
function explore(s0: GameState, misses: number, useTimeout: boolean): Summary {
  const memo = new Map<string, Summary>();
  const go = (s: GameState, left: number): Summary => {
    if (isOver(s)) {
      return { max: s.strokes, pickedUp: s.pickedUp, minPopAt9: s.strokes === 9 && !s.pickedUp ? 0 : Infinity, terminals: 1 };
    }
    const key = `${s.remaining}|${s.lie}|${s.strokes}|${s.bunkerAttempt}|${left}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const kids: { sum: Summary; pop: number }[] = [];
    if (s.lie === 'bunker') {
      kids.push({ sum: go(applyOutcome(s, { kind: 'correct', tier: 'legendary' }), left), pop: 0 });
    } else {
      for (const t of TIERS) {
        const n = applyOutcome(s, { kind: 'correct', tier: t });
        kids.push({ sum: go(n, left), pop: t === 'popular' && n.lastShot!.event === 'full-shot' ? 1 : 0 });
      }
    }
    if (left > 0) {
      const n = useTimeout ? timeoutAnswer(s).state : applyOutcome(s, { kind: 'wrong' });
      kids.push({ sum: go(n, left - 1), pop: 0 });
    }
    const out: Summary = { max: 0, pickedUp: false, minPopAt9: Infinity, terminals: 0 };
    for (const k of kids) {
      out.max = Math.max(out.max, k.sum.max);
      out.pickedUp ||= k.sum.pickedUp;
      out.minPopAt9 = Math.min(out.minPopAt9, k.sum.minPopAt9 + k.pop);
      out.terminals += k.sum.terminals;
    }
    memo.set(key, out);
    return out;
  };
  return go(s0, misses);
}

/** Same as explore with exactly one miss: the rounds that used none are excluded. */
function exactlyOneMiss(w: Weather, useTimeout: boolean): Summary {
  // Rounds with ≤ 1 miss, minus the rounds with no miss: compute "exactly one" directly by forcing the miss.
  const memo = new Map<string, Summary>();
  const go = (s: GameState, left: number): Summary => {
    if (isOver(s)) {
      if (left > 0) return { max: -Infinity, pickedUp: false, minPopAt9: Infinity, terminals: 0 };
      return { max: s.strokes, pickedUp: s.pickedUp, minPopAt9: s.strokes === 9 && !s.pickedUp ? 0 : Infinity, terminals: 1 };
    }
    const key = `${s.remaining}|${s.lie}|${s.strokes}|${s.bunkerAttempt}|${left}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const kids: { sum: Summary; pop: number }[] = [];
    if (s.lie === 'bunker') {
      kids.push({ sum: go(applyOutcome(s, { kind: 'correct', tier: 'legendary' }), left), pop: 0 });
    } else {
      for (const t of TIERS) {
        const n = applyOutcome(s, { kind: 'correct', tier: t });
        kids.push({ sum: go(n, left), pop: t === 'popular' && n.lastShot!.event === 'full-shot' ? 1 : 0 });
      }
    }
    if (left > 0) {
      const n = useTimeout ? timeoutAnswer(s).state : applyOutcome(s, { kind: 'wrong' });
      kids.push({ sum: go(n, left - 1), pop: 0 });
    }
    const out: Summary = { max: -Infinity, pickedUp: false, minPopAt9: Infinity, terminals: 0 };
    for (const k of kids) {
      out.max = Math.max(out.max, k.sum.max);
      out.pickedUp ||= k.sum.pickedUp;
      out.minPopAt9 = Math.min(out.minPopAt9, k.sum.minPopAt9 + k.pop);
      out.terminals += k.sum.terminals;
    }
    memo.set(key, out);
    return out;
  };
  return go(initialState({ weather: w }), 1);
}

describe('A. guarantees (§2.6.5)', () => {
  it('AC8 (G1): over every all-correct tier sequence, nothing is picked up; worst 6/7/7/6/6 (≥ 2 inside the pickup)', () => {
    const want: Record<string, number> = { calm: 6, 'breeze-head': 7, 'strong-head': 7, 'breeze-tail': 6, 'strong-tail': 6 };
    for (const id of IDS) {
      const sum = explore(initialState({ weather: W(id) }), 0, false);
      expect(sum.pickedUp, id).toBe(false);
      expect(sum.max, id).toBe(want[id]);
      expect(PICKUP_STROKES - sum.max).toBeGreaterThanOrEqual(2);
      expect(sameTier(W(id), 'popular').strokes, `${id}: the worst is all-Popular`).toBe(want[id]);
    }
  });

  it('AC9 (G2): exactly one wrong answer (or timeout) is never picked up; worst 8 (calm, tails), 9 holed (heads) with ≥ 5 / ≥ 4 Popular shots', () => {
    const want: Record<string, number> = { calm: 8, 'breeze-head': 9, 'strong-head': 9, 'breeze-tail': 8, 'strong-tail': 8 };
    const minPop: Record<string, number> = { 'breeze-head': 5, 'strong-head': 4 };
    for (const useTimeout of [false, true]) {
      for (const id of IDS) {
        const sum = exactlyOneMiss(W(id), useTimeout);
        expect(sum.terminals, id).toBeGreaterThan(0);
        expect(sum.pickedUp, `${id} timeout=${useTimeout}`).toBe(false);
        expect(sum.max, `${id} timeout=${useTimeout}`).toBe(want[id]);
        if (minPop[id]) expect(sum.minPopAt9, id).toBeGreaterThanOrEqual(minPop[id]);
        else expect(sum.minPopAt9, id).toBe(Infinity);
      }
    }
  });

  it('AC10 (G3): M1 AC17 and AC18 hold in every weather with 0 violations', () => {
    for (const id of IDS) {
      const w = W(id);
      let violations = 0;
      for (const t of TIERS) {
        for (let r = 31; r <= 439; r++) if (onGreen(f(w, t, 'fairway', r)) > onGreen(f(w, t, 'fairway', r + 1))) violations++;
        for (let r = 341; r <= 439; r++) {
          if (onGreen(f(w, t, 'rough', r)) > onGreen(f(w, t, 'rough', r + 1))) violations++;
          if (f(w, t, 'rough', r) < f(w, t, 'fairway', r)) violations++;
        }
      }
      for (const lie of ['fairway', 'rough'] as const) {
        for (let r = 31; r <= 440; r++) for (let i = 1; i < TIERS.length; i++) if (f(w, TIERS[i - 1], lie, r) > f(w, TIERS[i], lie, r)) violations++;
      }
      // End to end, 5^6 sequences from every r.
      const next = TIERS.map((t) => Array.from({ length: 441 }, (_v, r) => (r <= 30 ? r : f(w, t, 'fairway', r))));
      const shotsToGreen = (start: number, n: number) => {
        let r = start;
        let x = n;
        for (let i = 0; i < 6; i++) {
          r = next[x % 5][r];
          x = Math.floor(x / 5);
          if (r <= 30) return i + 1;
        }
        return 7;
      };
      for (let r = 31; r <= 439; r++) for (let n = 0; n < 5 ** 6; n++) if (shotsToGreen(r, n) > shotsToGreen(r + 1, n)) violations++;
      expect(violations, id).toBe(0);
    }
  });

  it("AC11 (G6 and the owner's rule): strong head ≤ breeze head ≤ calm ≤ breeze tail ≤ strong tail; losses grow and gains shrink from Legendary to Popular", () => {
    for (const club of CLUBS) {
      for (const lie of ['fairway', 'rough'] as const) {
        for (const t of TIERS) {
          const ds = ORDER.map((id) => shotDistance(CLUB_MAX[club], t, lie, W(id)));
          for (let i = 1; i < ds.length; i++) expect(ds[i - 1], `${club} ${lie} ${t}`).toBeLessThanOrEqual(ds[i]);
        }
        for (const id of IDS) {
          const w = W(id);
          if (!w.direction) continue;
          const delta = TIERS.map((t) => shotDistance(CLUB_MAX[club], t, lie, w) - shotDistance(CLUB_MAX[club], t, lie, CALM));
          if (w.direction === 'head') {
            const loss = delta.map((d) => -d);
            for (let i = 1; i < loss.length; i++) expect(loss[i], `${id} ${club} ${lie}`).toBeGreaterThanOrEqual(loss[i - 1]);
            expect(loss[4]).toBeGreaterThan(loss[0]);
          } else {
            for (let i = 1; i < delta.length; i++) expect(delta[i], `${id} ${club} ${lie}`).toBeLessThanOrEqual(delta[i - 1]);
          }
          const pct = TIERS.map((t) => Math.abs(windPct(w, t) - 100));
          for (let i = 1; i < pct.length; i++) {
            if (w.direction === 'head') expect(pct[i]).toBeGreaterThanOrEqual(pct[i - 1]);
            else expect(pct[i]).toBeLessThanOrEqual(pct[i - 1]);
          }
        }
      }
    }
    const driver = (id: string) => TIERS.map((t) => shotDistance(280, t, 'fairway', W(id)) - shotDistance(280, t, 'fairway', CALM));
    expect(driver('strong-head')).toEqual([-6, -7, -11, -13, -15]);
    expect(driver('strong-tail')).toEqual([28, 19, 11, 5, 3]);
  });

  it('AC12: weather touches full shots only (putts, escapes, misses, timer, bands and pickup unchanged)', () => {
    const strip = (s: GameState) => ({ ...s, weather: null });
    const states = (w: Weather) => {
      const base = initialState({ weather: w });
      const at = (remaining: number, lie: Lie, extra: Partial<GameState> = {}) => ({ ...base, remaining, lie, ...extra });
      return {
        putt: applyOutcome(at(20, 'green', { strokes: 3 }), { kind: 'correct', tier: 'popular' }),
        escape: applyOutcome(at(120, 'bunker', { strokes: 2, bunkerAttempt: 1 }), { kind: 'correct', tier: 'legendary' }),
        escapeWrong: applyOutcome(at(120, 'bunker', { strokes: 2, bunkerAttempt: 1 }), { kind: 'wrong' }),
        wrong: [440, 300, 150, 20].map((r) => applyOutcome(at(r, r <= 30 ? 'green' : 'fairway', { strokes: 1 }), { kind: 'wrong' })),
        timeout: [440, 300, 150, 20].map((r) => timeoutAnswer(at(r, r <= 30 ? 'green' : 'fairway', { strokes: 1 })).state),
        pickup: applyOutcome(at(300, 'fairway', { strokes: 8 }), { kind: 'wrong' }),
      };
    };
    const calm = states(CALM);
    for (const id of IDS) {
      const s = states(W(id));
      expect(strip(s.putt)).toEqual(strip(calm.putt));
      expect(strip(s.escape)).toEqual(strip(calm.escape));
      expect(strip(s.escapeWrong)).toEqual(strip(calm.escapeWrong));
      s.wrong.forEach((x, i) => expect(strip(x)).toEqual(strip(calm.wrong[i])));
      s.timeout.forEach((x, i) => expect(strip(x)).toEqual(strip(calm.timeout[i])));
      expect(strip(s.pickup)).toEqual(strip(calm.pickup));
      expect(s.pickup.pickedUp).toBe(true);
    }
    expect(timerView(20000, 15000)).toEqual({ secondsLeft: 5, state: 'warning', warning: 5 });
    expect([440, 341, 340, 201, 200, 31, 30].map(hazardAt)).toEqual(['rough', 'rough', 'water', 'water', 'bunker', 'bunker', 'none']);
  });
});

/** Answer the first answer of the tier on the current main question. */
function typed(s: GameState, tier: TierId): GameState {
  const cur = currentQuestion(s)!;
  if (cur.kind !== 'main') throw new Error('not a main question');
  return submitAnswer(s, answersOfTier(cur.question, tier)[0].text).state;
}
const answer = (s: GameState, text: string) => submitAnswer(s, text).state;

describe('A. wind copy (§2.5, §7)', () => {
  it('AC13: the §2.5 examples and every §7 row; calm messages are M1; reveal-wind text or nothing', () => {
    // §7.1 strong-head birdie.
    let s = initialState({ weather: W('strong-head') });
    s = answer(s, 'Mayo');
    expect(s.lastShot).toMatchObject({ tier: 'rare', nominal: 231, moved: 231, windEffect: -7 });
    expect(s.lastShot!.message).toBe('Stroke 1: Rare answer. Driver 231 yds, headwind cost 7 yds. 209 yds to pin, Fairway.');
    expect(revealCopy(s.lastShot!, s)!.wind).toBe('Headwind cost 7 yds');
    s = answer(s, 'Oregon');
    expect(s.lastShot).toMatchObject({ tier: 'rare', nominal: 231, moved: 206, windEffect: 0 });
    expect(s.lastShot!.message).toBe('Stroke 2: Rare answer. Driver 206 yds, stopped pin-high. 3 yds to pin, Green.');
    expect(revealCopy(s.lastShot!, s)!.wind).toBeUndefined();
    s = answer(s, 'France');
    expect(s.lastShot!.message).toBe('Stroke 3: Popular answer. Holed out in 3.');
    expect(scoreFor(s.strokes, s.pickedUp).label).toBe('Birdie');

    // §7.2 strong-head all Popular.
    s = initialState({ weather: W('strong-head') });
    const rs = [371, 302, 233, 164, 95, 26];
    ['Dublin', 'New York', 'France', 'Alpha', 'Hydrogen', 'Brazil'].forEach((a, i) => {
      s = answer(s, a);
      const lie = rs[i] <= 30 ? 'Green' : 'Fairway';
      expect(s.lastShot!.message).toBe(`Stroke ${i + 1}: Popular answer. Driver 69 yds, headwind cost 15 yds. ${rs[i]} yds to pin, ${lie}.`);
      expect(revealCopy(s.lastShot!, s)!.wind).toBe('Headwind cost 15 yds');
    });
    s = answer(s, 'Paris');
    expect(s.lastShot!.message).toBe('Stroke 7: Popular answer. Holed out in 7.');
    expect(scoreFor(s.strokes, s.pickedUp)).toMatchObject({ label: 'Triple Bogey', vsParText: '+3' });

    // §7.3 strong-tail Legendary (Monaghan, the first Legendary in file order).
    s = initialState({ weather: W('strong-tail') });
    expect(answersOfTier(currentQuestion(s)!.question as never, 'legendary')[0].text).toBe('Monaghan');
    s = typed(s, 'legendary');
    expect(s.lastShot).toMatchObject({ moved: 308, nominal: 308, windEffect: 28 });
    expect(s.lastShot!.message).toBe('Stroke 1: Legendary answer. Driver 308 yds, tailwind added 28 yds. 132 yds to pin, Fairway.');
    expect(revealCopy(s.lastShot!, s)!.wind).toBe('Tailwind added 28 yds');
    expect(revealCopy(s.lastShot!, s)!.yards).toBe('+308 yds');

    // Calm: exactly M1 (no clause), §10.1 birdie route.
    s = initialState();
    s = typed(s, 'rare');
    expect(s.lastShot!.message).toBe('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    expect(revealCopy(s.lastShot!, s)!.wind).toBeUndefined();
    s = typed(s, 'uncommon');
    expect(s.lastShot!.message).toBe('Stroke 2: Uncommon answer. Driver 182 yds. 20 yds to pin, Green.');
    // Misses never carry a wind text.
    const miss = applyOutcome(initialState({ weather: W('strong-head') }), { kind: 'wrong' });
    expect(revealCopy(miss.lastShot!, miss)!.wind).toBeUndefined();
    expect(miss.lastShot!.message).toBe('Stroke 1: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
    // Finding (logged for the designer): §2.5's "longest" example (headwind cost and stopped pin-high together) cannot
    // occur. If the shorter, windy shot stops pin-high, the calm shot does too, so windEffect is 0. In a tailwind
    // both clauses can occur together.
    for (const id of ['breeze-head', 'strong-head']) {
      for (let r = 31; r <= 440; r++) {
        for (const t of TIERS) {
          const n = applyOutcome({ ...initialState({ weather: W(id) }), remaining: r, lie: 'fairway', strokes: 1 }, { kind: 'correct', tier: t });
          if (n.lastShot!.event === 'full-shot' && n.lastShot!.nominal > n.lastShot!.moved) expect(n.lastShot!.windEffect).toBe(0);
        }
      }
    }
    const tail = applyOutcome({ ...initialState({ weather: W('strong-tail') }), remaining: 89, lie: 'fairway', strokes: 7 }, {
      kind: 'correct',
      tier: 'popular',
    });
    expect(tail.lastShot!.message).toBe('Stroke 8: Popular answer. Driver 86 yds, tailwind added 2 yds, stopped pin-high. 3 yds to pin, Green.');
  });

  it('AC14: the fixture and selectWeather; titles, effects and plate texts of §2.8', () => {
    expect(weatherFixture.fixture).toBe(true);
    expect(WEATHERS.map((w) => w.id)).toEqual([...IDS]);
    expect(IDS).toContain(weatherFixture.default as (typeof IDS)[number]);
    const range = { calm: [0, 6], breeze: [7, 17], strong: [18, 30] } as const;
    for (const w of WEATHERS) {
      expect(w.direction === null, w.id).toBe(w.strength === 'calm');
      expect(w.mph).toBeGreaterThanOrEqual(range[w.strength][0]);
      expect(w.mph).toBeLessThanOrEqual(range[w.strength][1]);
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(selectWeather('').id).toBe('strong-head');
    expect(warn).toHaveBeenCalledTimes(0);
    expect(selectWeather('?weather=bogus').id).toBe('strong-head');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(selectWeather('?weather=calm').id).toBe('calm');
    expect(selectWeather('?debug=scene&weather=strong-tail').id).toBe('strong-tail');
    expect(selectWeather('?weather=calm&debug=scene&perf=1').id).toBe('calm');
    expect(warn).toHaveBeenCalledTimes(1);

    // Owner rule (§12.1) and loop-2 critic must-fixes 2–3: the owner's titles, words-only effects.
    const HEAD = 'Into the wind, common answers lose the most and rare answers punch through.';
    const TAIL = 'With the wind behind you, rare answers gain the most.';
    const copy: Record<string, [string, string, string]> = {
      calm: ['Calm', 'No wind today. Every shot flies its full distance.', 'Weather: calm. No effect on distance.'],
      'breeze-head': ['Breeze', HEAD, 'Weather: breeze. Common answers lose the most distance.'],
      'strong-head': ['Strong headwind', HEAD, 'Weather: strong headwind. Common answers lose the most distance.'],
      'breeze-tail': ['Breeze behind', TAIL, 'Weather: breeze behind. Rare answers gain the most distance.'],
      'strong-tail': ['Strong tailwind', TAIL, 'Weather: strong tailwind. Rare answers gain the most distance.'],
    };
    for (const id of IDS) {
      const w = W(id);
      expect([weatherTitle(w), weatherEffect(w), weatherPlateText(w)], id).toEqual(copy[id]);
      // Words only: no digit, percent sign, mph or km/h anywhere in the card, plate or screen-reader text.
      for (const t of [weatherTitle(w), weatherEffect(w), weatherPlateText(w)]) expect(t, `${id}: ${t}`).not.toMatch(/\d|%|mph|km\/?h/i);
    }
    expect(IDS.map((id) => pennantFor(W(id)))).toEqual(['hang', 'half', 'flat', 'half', 'flat']);
    expect(IDS.map((id) => apexFactor(W(id)))).toEqual([1, 1.15, 1.15, 0.9, 0.9]);
  });

  it('AC15 (G5): BFS over ≤ 9 strokes in every weather: a question in every live state, a result in every terminal one; timeout = wrong', () => {
    for (const id of IDS) {
      const key = (s: GameState) => JSON.stringify({ ...s, lastShot: null });
      const seen = new Map<string, GameState>();
      let frontier: GameState[] = [initialState({ weather: W(id) })];
      for (let depth = 0; depth <= 9 && frontier.length; depth++) {
        const next: GameState[] = [];
        for (const s of frontier) {
          if (seen.has(key(s))) continue;
          seen.set(key(s), s);
          if (isOver(s)) continue;
          const outcomes: Outcome[] =
            s.lie === 'bunker'
              ? [{ kind: 'correct', tier: 'legendary' }, { kind: 'wrong' }]
              : [...TIERS.map((tier): Outcome => ({ kind: 'correct', tier })), { kind: 'wrong' }];
          for (const o of outcomes) next.push(applyOutcome(s, o));
          next.push(timeoutAnswer(s).state);
        }
        // Loop-2 critic must-fix 7: dedupe each frontier before expanding it (the same state is reached by many
        // paths), which keeps the search well inside its time budget when the suite runs in parallel.
        const unique = new Map<string, GameState>();
        for (const s of next) if (!seen.has(key(s))) unique.set(key(s), s);
        frontier = [...unique.values()];
      }
      expect(frontier.every((s) => seen.has(key(s)) || isOver(s) || s.strokes <= 9)).toBe(true);
      // Checks are collected and asserted once per weather (an expect() per state made this test the slowest in
      // the suite; loop-2 critic must-fix 7).
      const bad: string[] = [];
      const norm = (x: GameState) => JSON.stringify({ ...x, timeouts: 0, lastShot: { ...x.lastShot!, timeout: false, message: '', answer: '' } });
      for (const s of seen.values()) {
        if (s.strokes > 9) bad.push(`strokes ${s.strokes}: ${key(s)}`);
        // Every correct full shot moves the ball ≥ 25 yds or stops pin-high (no trap).
        const shot = s.lastShot;
        if (shot?.event === 'full-shot' && !(shot.moved >= 25 || shot.to === 3)) bad.push(`trap: ${shot.message}`);
        if (isOver(s)) {
          if (!scoreFor(s.strokes, s.pickedUp).label) bad.push(`no result: ${key(s)}`);
          continue;
        }
        if (currentQuestion(s) === null) bad.push(`no question: ${key(s)}`);
        if (s.mainIndex >= 9) bad.push(`main queue exhausted: ${key(s)}`);
        const t = timeoutAnswer(s).state;
        const w = submitAnswer(s, 'xyzzy').state;
        if (norm(t) !== norm(w) || t.lastShot!.timeout !== true) bad.push(`timeout != wrong: ${key(s)}`);
      }
      expect(bad.slice(0, 5), id).toEqual([]);
      expect(seen.size, id).toBeGreaterThan(1000);
    }
  }, 30_000);

  it('AC16: determinism: the same answers and weather give identical states after every stroke', () => {
    const answers = ['Mayo', 'xyzzy', 'Oregon', 'Alpha', 'xyzzy', 'Hydrogen', 'Brazil', 'Paris', 'German'];
    for (const id of IDS) {
      const run = () => {
        let s = initialState({ weather: W(id) });
        const out: GameState[] = [];
        for (const a of answers) {
          if (isOver(s)) break;
          s = submitAnswer(s, a).state;
          out.push(s);
        }
        return out;
      };
      expect(run()).toEqual(run());
    }
  });
});
