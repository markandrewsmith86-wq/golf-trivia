import { describe, expect, it } from 'vitest';
import { animationPlan, counterAt } from './anim';
import {
  FRAMING,
  UNRANKED_NOTE,
  lastShotText,
  pct,
  percentile,
  resultLast,
  resultNote,
  revealCopy,
  statusItems,
  tallyText,
  visibleStatus,
  type RevealCopy,
} from './display';
import { applyOutcome, initialState, submitAnswer, timeoutAnswer, type GameState } from './engine';
import { answersOfTier, defaultBank } from './questions';
import { TIERS } from './rules';
import type { TierId } from './types';

/** Play typed answers from a state; returns every state after each stroke. */
function play(answers: string[], from: GameState = initialState()): GameState[] {
  const out: GameState[] = [];
  let s = from;
  for (const a of answers) {
    const r = submitAnswer(s, a);
    if (!r.ok) throw new Error(`rejected ${a}`);
    s = r.state;
    out.push(s);
  }
  return out;
}

const last = <T,>(xs: T[]) => xs[xs.length - 1];
/** First answer in file order with the tier, on main question index i (§10). */
const ans = (i: number, tier: TierId) => answersOfTier(defaultBank.main[i], tier)[0].text;
const reveal = (s: GameState) => revealCopy(s.lastShot!, s);
/** The question timed out in state s (§3.6). */
const timedOut = (s: GameState) => {
  const r = timeoutAnswer(s);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
};

// The §10 routes, as typed answers.
const BIRDIE = [ans(0, 'rare'), ans(1, 'uncommon'), ans(2, 'popular')];
const PAR = [ans(0, 'popular'), ans(1, 'rare'), ans(2, 'common'), ans(3, 'popular')];
const BOGEY = [ans(0, 'legendary'), 'xyzzy', 'W', ans(2, 'popular'), ans(3, 'popular')];

describe('display helpers (§7.5, §7.6)', () => {
  it('AC31: pct, percentile, the bogey-route tally "4 of 5 correct", the timeout tally "3 of 4 correct · 1 timed out" and the result note', () => {
    expect([26, 3, 412, 0, 1000].map((c) => pct(c, 1000))).toEqual(['2.6%', '0.3%', '41.2%', '0.0%', '100.0%']);
    expect([3, 4, 5, 6, 7, 8, 9].map((s) => percentile(s))).toEqual([94, 73, 44, 22, 11, 4, 0]);
    const s = last(play(BOGEY));
    expect(s).toMatchObject({ holed: true, strokes: 5, correct: 4, answered: 5 });
    expect(tallyText(s.correct, s.answered)).toBe('4 of 5 correct');
    expect(tallyText(s.correct, s.answered, s.timeouts)).toBe('4 of 5 correct'); // no suffix when T = 0 (v4.1)
    // §10.5: Rare, timeout (water), Uncommon, Popular putt → 3 of 4 (the timeout counts in M).
    const afterTimeout = timedOut(play([ans(0, 'rare')])[0]);
    const t = last(play([ans(2, 'uncommon'), ans(3, 'popular')], afterTimeout));
    expect(t).toMatchObject({ holed: true, strokes: 5, penalties: 1, correct: 3, answered: 4, timeouts: 1 });
    expect(tallyText(t.correct, t.answered, t.timeouts)).toBe('3 of 4 correct · 1 timed out');
    // v4.1: 9 timeouts from the tee → picked up, "0 of 9 correct · 9 timed out" (one line, ≤ 30 characters).
    let p = initialState();
    for (let i = 0; i < 9; i++) p = timedOut(p);
    expect(p).toMatchObject({ pickedUp: true, strokes: 9, correct: 0, answered: 9, timeouts: 9 });
    const nine = tallyText(p.correct, p.answered, p.timeouts);
    expect(nine).toBe('0 of 9 correct · 9 timed out');
    expect(nine.length).toBeLessThanOrEqual(30);
    expect(UNRANKED_NOTE).toBe('Untimed round · not ranked');
    expect(resultNote(3, 3, 3)).toBe('Every answer right.');
    expect(resultNote(4, 4, 4)).toBe('Every answer right.');
    expect(resultNote(6, 6, 6)).toBe('Every answer right. Rarer picks fly further.');
    expect(resultNote(4, 5, 5)).toBeNull();
    expect(resultNote(0, 0, 9)).toBeNull();
    expect(resultNote(0, 9, 9)).toBeNull();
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
    for (const e of ['full-shot', 'putt', 'escape', 'wrong-rough', 'wrong-water', 'wrong-bunker', 'wrong-putt', 'escape-wrong-1', 'escape-wrong-2'] as const) {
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

describe('status row helper (§7.3)', () => {
  it('AC34: statusItems gives the visible texts of the 7 measured states, hides distance/club at hole end and penalties at 0', () => {
    const start = initialState();
    const rough = last(play(['xyzzy']));
    const water = last(play([ans(0, 'uncommon'), 'xyzzy']));
    const bunker = last(play([ans(0, 'legendary'), 'xyzzy']));
    const birdie = play(BIRDIE);
    const green = birdie[1];
    const holed = birdie[2];
    const pickedUp = last(play(Array(9).fill('xyzzy')));

    expect(visibleStatus(start)).toEqual(['440 yds to pin', 'Tee', 'Driver', 'Strokes 0']);
    expect(visibleStatus(rough)).toEqual(['440 yds to pin', 'Rough', 'Driver at 70%', 'Strokes 1']);
    expect(visibleStatus(water)).toEqual(['258 yds to pin', 'Fairway', 'Driver', 'Strokes 3', '1 penalty']);
    expect(visibleStatus(bunker)).toEqual(['160 yds to pin', 'Bunker', 'Wedge', 'Strokes 2']);
    expect(visibleStatus(green)).toEqual(['20 yds to pin', 'Green', 'Putter', 'Strokes 2']);
    expect(visibleStatus(holed)).toEqual(['Holed', 'Strokes 3']);
    expect(visibleStatus(pickedUp)).toEqual(['Picked up', 'Strokes 9']);

    // Order and hidden flags.
    const ids = ['distance-to-pin', 'lie', 'club', 'stroke-count', 'penalty-count'];
    for (const s of [start, rough, water, bunker, green, holed, pickedUp]) expect(statusItems(s).map((i) => i.id)).toEqual(ids);
    const hiddenOf = (s: GameState) => Object.fromEntries(statusItems(s).map((i) => [i.id, i.hidden]));
    expect(hiddenOf(start)).toEqual({ 'distance-to-pin': false, lie: false, club: false, 'stroke-count': false, 'penalty-count': true });
    expect(hiddenOf(water)['penalty-count']).toBe(false);
    for (const s of [holed, pickedUp]) {
      expect(hiddenOf(s)['distance-to-pin']).toBe(true);
      expect(hiddenOf(s).club).toBe(true);
      expect(statusItems(s).find((i) => i.id === 'club')!.data).toBe('none');
    }
    expect(statusItems(holed).find((i) => i.id === 'distance-to-pin')!.data).toBe('0');
    expect(statusItems(holed).find((i) => i.id === 'lie')!.data).toBe('holed');
    expect(statusItems(pickedUp).find((i) => i.id === 'lie')!.data).toBe('picked-up');

    // Penalty wording.
    const pen = (n: number) => statusItems({ ...initialState(), penalties: n }).find((i) => i.id === 'penalty-count')!;
    expect(pen(1)).toMatchObject({ text: '1 penalty', hidden: false, data: '1' });
    expect(pen(3)).toMatchObject({ text: '3 penalties', hidden: false, data: '3' });
    expect(pen(0)).toMatchObject({ hidden: true, data: '0' });

    // Any rough state shows "Driver at 70%"; any bunker state shows "Wedge".
    for (const s of play(['xyzzy', 'xyzzy', 'xyzzy'])) expect(visibleStatus(s)[2]).toBe('Driver at 70%');
    const twoBunkers = play([ans(0, 'legendary'), 'xyzzy', 'nope']);
    for (const s of twoBunkers.slice(1)) {
      expect(s.lie).toBe('bunker');
      expect(visibleStatus(s)[2]).toBe('Wedge');
    }
    const atEighty: GameState = { ...initialState(), remaining: 80, lie: 'bunker', bunkerAttempt: 1, strokes: 2, mainIndex: 2 };
    expect(visibleStatus(atEighty)[2]).toBe('Wedge');

    // "Holed" is never written twice.
    for (const s of [start, rough, water, bunker, green, holed, pickedUp, ...play(PAR), ...play(BOGEY)]) {
      expect(visibleStatus(s).join(' ').match(/Holed/g)?.length ?? 0).toBeLessThanOrEqual(1);
    }
  });
});

describe('reveal copy helper (§7.5)', () => {
  /** Every reveal output string, for the "+0 yds" check. */
  const strings = (r: RevealCopy) => Object.values(r).filter((v): v is string => typeof v === 'string');

  it('AC35: titles, framing lines, escapes, misses, timeouts and sizes reproduce §7.5; no reveal at hole end; result-last; never "+0 yds"', () => {
    const seen: RevealCopy[] = [];
    const take = (s: GameState) => {
      const r = reveal(s);
      expect(r).not.toBeNull();
      seen.push(r!);
      return r!;
    };

    // Correct full shots, one per tier, from the tee (question 1).
    const sizes: Record<TierId, string> = { legendary: 'hero', rare: 'hero', uncommon: 'card', common: 'card', popular: 'card' };
    const titles: Record<TierId, string> = { legendary: 'Legendary', rare: 'Rare', uncommon: 'Uncommon', common: 'Common', popular: 'Popular' };
    for (const tier of TIERS) {
      const s = last(play([ans(0, tier)]));
      const r = take(s);
      expect(r, tier).toMatchObject({
        title: titles[tier],
        tone: tier,
        tier,
        correct: true,
        timeout: false,
        size: sizes[tier],
        note: FRAMING[tier],
        answer: `“${ans(0, tier)}”`,
        yards: `+${s.lastShot!.moved} yds`,
      });
      expect(r.share).toMatch(/^\d+\.\d% of players gave this answer$/);
      expect(r.hazard).toBeUndefined();
    }
    expect(FRAMING).toEqual({
      legendary: 'Under 1% found this. Full power.',
      rare: 'A rare find: 85% of the club.',
      uncommon: 'Off the beaten track: 65% of the club.',
      common: 'Solid answer: 45% of the club.',
      popular: 'Safe and correct: 30% of the club.',
    });
    // The birdie route's first stroke (Mayo, 2.6%), and the Offaly fact.
    expect(take(play(BIRDIE)[0])).toEqual({
      size: 'hero',
      correct: true,
      timeout: false,
      tier: 'rare',
      tone: 'rare',
      title: 'Rare',
      answer: '“Mayo”',
      yards: '+238 yds',
      share: '2.6% of players gave this answer',
      note: 'A rare find: 85% of the club.',
    });
    expect(take(last(play(['offaly'])))).toMatchObject({ title: 'Legendary', answer: '“Offaly”', fact: "Offaly was known as King's County until 1922." });

    // v4: a stroke that ends the hole has no reveal (one finished screen), holed or picked up.
    for (const route of [BIRDIE, PAR, BOGEY, Array(9).fill('xyzzy')]) expect(reveal(last(play(route)))).toBeNull();
    const nine = applyOutcome({ ...initialState(), remaining: 20, lie: 'green', strokes: 8, mainIndex: 8 }, { kind: 'correct', tier: 'common', answer: 'Ukraine' });
    expect(reveal(nine)).toBeNull();

    // result-last (§7.6): the holing putt; none for a pickup.
    expect(resultLast(last(play(BIRDIE)))).toBe('Last putt: “France”, Popular answer, 20 yds.');
    expect(resultLast(last(play(PAR)))).toBe('Last putt: “Alpha”, Popular answer, 3 yds.');
    expect(resultLast(last(play(BOGEY)))).toBe('Last putt: “Alpha”, Popular answer, 26 yds.');
    expect(resultLast(nine)).toBe('Last putt: “Ukraine”, Common answer, 20 yds.');
    expect(resultLast(last(play(Array(9).fill('xyzzy'))))).toBeNull();
    expect(resultLast(play(BIRDIE)[0])).toBeNull();

    // Escapes.
    const inBunker = last(play([ans(0, 'legendary'), 'xyzzy']));
    expect(take(last(play(['w'], inBunker)))).toEqual({
      size: 'card', correct: true, timeout: false, tier: 'escape', tone: 'escape', title: 'Escaped', answer: '“W”', yards: '+50 yds', note: 'Back in play.',
    });
    const [still, dropped] = play(['nope', 'again'], inBunker);
    expect(take(still)).toEqual({
      size: 'card', correct: false, timeout: false, tier: 'escape', tone: 'miss', title: 'Not accepted', answer: '“nope”', hazard: 'Still in the bunker',
    });
    expect(take(dropped)).toMatchObject({ correct: false, tier: 'escape', title: 'Not accepted', hazard: 'Dropped out of the bunker', size: 'card' });

    // The four miss kinds, and the same positions timed out (v4 timeout column).
    const tee = initialState();
    const atWater = play([ans(0, 'uncommon')])[0];
    const atBunker = play([ans(0, 'legendary')])[0];
    const onGreen = { ...initialState(), remaining: 20, lie: 'green' as const, mainIndex: 2 };
    const misses: [GameState, string][] = [
      [tee, 'Gorse rough: next shot at 70%'],
      [atWater, 'Heron Creek: +1 penalty stroke'],
      [atBunker, 'Bunker: escape question next'],
      [onGreen, 'Missed putt'],
    ];
    for (const [s, hazard] of misses) {
      expect(take(last(play(['xyzzy'], s))), hazard).toMatchObject({ title: 'Not accepted', tier: 'miss', correct: false, timeout: false, size: 'card', hazard });
      const t = take(timedOut(s));
      expect(t, hazard).toEqual({ title: "Time's up", tier: 'miss', correct: false, timeout: true, size: 'card', tone: 'miss', hazard });
    }
    expect(reveal(last(play(['  zzz  '])))!.answer).toBe('“zzz”');
    const escT1 = timedOut(inBunker);
    expect(take(escT1)).toEqual({ title: "Time's up", tier: 'escape', correct: false, timeout: true, size: 'card', tone: 'miss', hazard: 'Still in the bunker' });
    expect(take(timedOut(escT1))).toEqual({ title: "Time's up", tier: 'escape', correct: false, timeout: true, size: 'card', tone: 'miss', hazard: 'Dropped out of the bunker' });

    // Misses, wrong escapes and timeouts never have yards, share, note or fact; timeouts have no answer.
    for (const r of seen.filter((x) => !x.correct)) {
      expect(r.yards).toBeUndefined();
      expect(r.share).toBeUndefined();
      expect(r.note).toBeUndefined();
      expect(r.fact).toBeUndefined();
      if (r.timeout) expect(r.answer).toBeUndefined();
    }
    // Hero exactly for Legendary and Rare.
    for (const r of seen) expect(r.size).toBe(r.tier === 'legendary' || r.tier === 'rare' ? 'hero' : 'card');

    // No output string, for any event of any route (plus 9 misses and every case above), contains "+0 yds".
    for (const s of [...play(BIRDIE), ...play(PAR), ...play(BOGEY), ...play(Array(9).fill('xyzzy'))]) {
      const r = reveal(s);
      if (r) seen.push(r);
      expect(s.lastShot!.message).not.toContain('+0 yds');
    }
    for (const r of seen) for (const v of strings(r)) expect(v).not.toContain('+0 yds');
  });
});

describe('last-shot line (§7.5, v4.1)', () => {
  it('AC92 (helper): a correct full shot gives "Last shot: “{canonical}”, {pct} of players." plus the fact; misses, escapes, timeouts and putts give none', () => {
    // Offaly (Legendary, 2 of 1000, with a fact).
    const offaly = play(['offaly'])[0];
    expect(lastShotText(offaly.lastShot)).toBe("Last shot: “Offaly”, 0.2% of players. Offaly was known as King's County until 1922.");
    // Birdie stroke 1 (Rare, no fact): the same pct the reveal showed.
    const mayo = play([ans(0, 'rare')])[0];
    expect(lastShotText(mayo.lastShot)).toBe('Last shot: “Mayo”, 2.6% of players.');
    expect(reveal(mayo)!.share).toBe('2.6% of players gave this answer');
    // None for a miss, a timeout, an escape (right or wrong) or a putt.
    const bogey = play(BOGEY);
    expect(lastShotText(bogey[1].lastShot)).toBeNull(); // miss into the bunker
    expect(lastShotText(bogey[2].lastShot)).toBeNull(); // escape
    expect(lastShotText(timedOut(initialState()).lastShot)).toBeNull();
    expect(lastShotText(last(play(BIRDIE)).lastShot)).toBeNull(); // the holing putt
    expect(lastShotText(play(['xyzzy'])[0].lastShot)).toBeNull();
    expect(lastShotText(undefined)).toBeNull();
  });
});
