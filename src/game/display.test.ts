import { describe, expect, it } from 'vitest';
import { animationPlan, counterAt } from './anim';
import { pct, percentile, revealFor, tallyText } from './display';
import { initialState, submitAnswer, type GameState } from './engine';

describe('display helpers (§7.5, §7.6)', () => {
  it('AC31: pct, percentile and the bogey-route tally', () => {
    expect([26, 3, 412, 0, 1000].map((c) => pct(c, 1000))).toEqual(['2.6%', '0.3%', '41.2%', '0.0%', '100.0%']);
    expect([3, 4, 5, 6, 7, 8, 9].map((s) => percentile(s))).toEqual([94, 73, 44, 22, 11, 4, 0]);
    // §10.3 bogey route: Legendary, miss (bunker), escape, Popular, Popular putt.
    let s: GameState = initialState();
    for (const a of ['Monaghan', 'xyzzy', 'W', 'France', 'Alpha']) s = submitAnswer(s, a).state;
    expect(s).toMatchObject({ holed: true, strokes: 5, correct: 4, answered: 5 });
    expect(tallyText(s.correct, s.answered)).toBe('4 of 5 answered correctly');
  });

  it('reveal card content per §7.5', () => {
    const rare = submitAnswer(initialState(), 'Mayo').state.lastShot!;
    expect(revealFor(rare)).toEqual({
      title: 'Rare',
      tone: 'rare',
      answer: '“Mayo”',
      counter: '+238 yds',
      share: '2.6% of players gave this answer',
      fact: undefined,
    });
    const offaly = revealFor(submitAnswer(initialState(), 'offaly').state.lastShot!);
    expect(offaly).toMatchObject({ title: 'Legendary', answer: '“Offaly”', fact: "Offaly was known as King's County until 1922." });
    const miss = revealFor(submitAnswer(initialState(), '  zzz  ').state.lastShot!);
    expect(miss).toEqual({ title: 'Not accepted', tone: 'miss', answer: '“zzz”', counter: '+0 yds', hazard: 'Gorse rough: next shot at 70%' });

    const inBunker = submitAnswer(submitAnswer(initialState(), 'Monaghan').state, 'nope').state;
    expect(revealFor(inBunker.lastShot!).hazard).toBe('Bunker: escape question next');
    const still = submitAnswer(inBunker, 'X').state;
    expect(revealFor(still.lastShot!)).toMatchObject({ title: 'Not accepted', hazard: 'Still in the bunker' });
    expect(revealFor(submitAnswer(still, 'Y').state.lastShot!).hazard).toBe('Dropped out of the bunker');
    const escaped = revealFor(submitAnswer(inBunker, 'w').state.lastShot!);
    expect(escaped).toEqual({ title: 'Escaped', tone: 'escape', answer: '“W”', counter: '+50 yds' });

    const water = submitAnswer(submitAnswer(initialState(), 'Kerry').state, 'nope').state;
    expect(revealFor(water.lastShot!).hazard).toBe('Heron Creek: +1 penalty stroke');
    const putt: GameState = { ...initialState(), remaining: 20, lie: 'green', mainIndex: 2 };
    expect(revealFor(submitAnswer(putt, 'France').state.lastShot!).counter).toBe('Holed!');
    expect(revealFor(submitAnswer(putt, 'nope').state.lastShot!).hazard).toBe('Missed putt');
  });
});

describe('animation helpers (§8.3)', () => {
  it('AC32: animationPlan: shot/escape/putt 1300, misses 1000, motion off 0; counterAt monotone, 0 at start, final at ≥ 1100', () => {
    expect(animationPlan('full-shot', true)).toEqual({ kind: 'shot', landMs: 1300 });
    expect(animationPlan('escape', true)).toEqual({ kind: 'escape', landMs: 1300 });
    expect(animationPlan('putt', true)).toEqual({ kind: 'putt', landMs: 1300 });
    expect(animationPlan('wrong-rough', true)).toEqual({ kind: 'miss-rough', landMs: 1000 });
    expect(animationPlan('wrong-water', true)).toEqual({ kind: 'miss-water', landMs: 1000 });
    expect(animationPlan('wrong-bunker', true)).toEqual({ kind: 'miss-bunker', landMs: 1000 });
    expect(animationPlan('wrong-putt', true)).toEqual({ kind: 'miss-putt', landMs: 1000 });
    expect(animationPlan('escape-wrong-1', true)).toEqual({ kind: 'escape-miss', landMs: 1000 });
    expect(animationPlan('escape-wrong-2', true)).toEqual({ kind: 'escape-miss', landMs: 1000 });
    for (const e of ['full-shot', 'putt', 'escape', 'wrong-rough', 'wrong-water', 'escape-wrong-2'] as const) {
      expect(animationPlan(e, false).landMs).toBe(0);
    }
    expect(counterAt(238, 0)).toBe(0);
    expect(counterAt(238, 1100)).toBe(238);
    expect(counterAt(238, 1300)).toBe(238);
    let prev = -1;
    for (let t = 0; t <= 1300; t += 10) {
      const v = counterAt(238, t);
      expect(v, `t=${t}`).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});
