import { describe, expect, it } from 'vitest';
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
import { answersOfTier, defaultBank } from './questions';
import { scoreFor, TIERS } from './rules';
import type { TierId } from './types';

const WRONG = 'xyzzy';
const VERIFIED_IDS = defaultBank.main.map((q) => q.id);
const last = <T,>(xs: T[]) => xs[xs.length - 1];

/** Answer of the tier on the current main question (first in file order, §10). */
function typed(s: GameState, tier: TierId): GameState {
  const cur = currentQuestion(s)!;
  if (cur.kind !== 'main') throw new Error('not a main question');
  const r = submitAnswer(s, answersOfTier(cur.question, tier)[0].text);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

function timeout(s: GameState): GameState {
  const r = timeoutAnswer(s);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

function wrong(s: GameState): GameState {
  const r = submitAnswer(s, WRONG);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

/**
 * A timeout's state with the fields that are meant to differ normalised away: the timeout flag,
 * the message, the submitted text (none for a timeout) and the timeouts counter (§3.6 rule 4).
 */
function comparable(s: GameState) {
  const { timeouts: _t, lastShot, ...rest } = s;
  if (!lastShot) return { ...rest, lastShot };
  const { timeout: _f, message: _m, answer: _a, ...shot } = lastShot;
  return { ...rest, lastShot: shot };
}

/** Assert timeout(s) is the wrong-answer transition of s, apart from flag, message and text; returns it. */
function expectLikeWrong(s: GameState): GameState {
  const t = timeout(s);
  const w = wrong(s);
  expect(comparable(t)).toEqual(comparable(w));
  expect(t.lastShot!.timeout).toBe(true);
  expect(w.lastShot!.timeout).toBe(false);
  expect(t.lastShot!.answer).toBe('');
  expect(t.timeouts).toBe(s.timeouts + 1);
  expect(w.timeouts).toBe(s.timeouts);
  return t;
}

describe('timeouts in the engine (§3.6, §10.4)', () => {
  it('AC68: timeoutAnswer from each §10.4 position equals the wrong answer there (flag and message apart); the queues advance alike', () => {
    // Tee → rough.
    const s1 = expectLikeWrong(initialState());
    expect(s1).toMatchObject({ strokes: 1, remaining: 440, lie: 'rough', penalties: 0, mainIndex: 1 });

    // Uncommon (258), then timeout in band B → water, penalty, dropped.
    const atWater = typed(initialState(), 'uncommon');
    const s2 = expectLikeWrong(atWater);
    expect(s2).toMatchObject({ strokes: 3, penalties: 1, remaining: 258, lie: 'fairway', mainIndex: 2 });
    expect(currentQuestion(s2)!.question.id).toBe('m1-eu-members');

    // Legendary (160), then timeout in band C → bunker attempt 1; the main queue does not move on the escape.
    const atBunker = typed(initialState(), 'legendary');
    const b1 = expectLikeWrong(atBunker);
    expect(b1).toMatchObject({ strokes: 2, remaining: 160, lie: 'bunker', bunkerAttempt: 1, bunkerIndex: 0, mainIndex: 2 });
    expect(currentQuestion(b1)!.question.id).toBe('m1-bunker-tungsten');
    // Escape attempt 1 times out → attempt 2; the bunker queue advances.
    const b2 = expectLikeWrong(b1);
    expect(b2).toMatchObject({ strokes: 3, lie: 'bunker', bunkerAttempt: 2, bunkerIndex: 1, mainIndex: 2 });
    expect(b2.lastShot).toMatchObject({ tier: 'escape', correct: false, timeout: true, event: 'escape-wrong-1' });
    // Attempt 2 times out → dropped out at 160, fairway, no penalty.
    const b3 = expectLikeWrong(b2);
    expect(b3).toMatchObject({ strokes: 4, penalties: 0, remaining: 160, lie: 'fairway', bunkerAttempt: 0, bunkerIndex: 2, mainIndex: 2 });

    // Rare, Uncommon (20, green), then timeout → missed putt; the next main question is m1-greek-letters.
    const onGreen = typed(typed(initialState(), 'rare'), 'uncommon');
    expect(onGreen).toMatchObject({ remaining: 20, lie: 'green' });
    const g = expectLikeWrong(onGreen);
    expect(g).toMatchObject({ strokes: 3, remaining: 20, lie: 'green', penalties: 0 });
    expect(currentQuestion(g)!.question.id).toBe('m1-greek-letters');

    // 9 timeouts from the tee → picked up, the 9 verified main ids served in order.
    let s = initialState();
    const served: string[] = [];
    while (!isOver(s)) {
      served.push(currentQuestion(s)!.question.id);
      s = expectLikeWrong(s);
    }
    expect(s).toMatchObject({ strokes: 9, pickedUp: true, holed: false, timeouts: 9, answered: 9, correct: 0 });
    expect(scoreFor(s.strokes, s.pickedUp)).toMatchObject({ label: 'Picked up', vsPar: 5 });
    expect(served).toEqual(VERIFIED_IDS);
  });

  it("AC69: the six timeout messages of §7.4, the pickup suffix, and data-tier/data-correct/data-timeout values", () => {
    const tee = timeout(initialState());
    const water = timeout(typed(initialState(), 'uncommon'));
    const bunker = timeout(typed(initialState(), 'legendary'));
    const esc1 = timeout(bunker);
    const esc2 = timeout(esc1);
    const putt = timeout(typed(typed(initialState(), 'rare'), 'uncommon'));
    expect([tee, water, bunker, esc1, esc2, putt].map((s) => s.lastShot!.message)).toEqual([
      "Stroke 1: Time's up. In the rough: next shot at 70%. 440 yds to pin.",
      "Stroke 2: Time's up. In the water: 1 penalty stroke, ball dropped. 258 yds to pin.",
      "Stroke 2: Time's up. In the bunker: answer the escape question. 160 yds to pin.",
      "Stroke 3: Time's up. Still in the bunker. One more escape attempt.",
      "Stroke 4: Time's up. Ball dropped out of the bunker. 160 yds to pin, Fairway.",
      "Stroke 3: Time's up. Missed putt. 20 yds to pin.",
    ]);
    for (const s of [tee, water, bunker, putt]) expect(s.lastShot).toMatchObject({ tier: 'miss', correct: false, timeout: true, moved: 0, nominal: 0 });
    for (const s of [esc1, esc2]) expect(s.lastShot).toMatchObject({ tier: 'escape', correct: false, timeout: true, moved: 0, nominal: 0 });
    // Every other stroke has timeout false.
    expect(typed(initialState(), 'rare').lastShot!.timeout).toBe(false);
    expect(wrong(initialState()).lastShot!.timeout).toBe(false);

    let s = initialState();
    for (let i = 0; i < 9; i++) s = timeout(s);
    expect(s.lastShot!.message).toMatch(/ Picked up after 9 strokes\.$/);
    expect(s.lastShot!.message.startsWith("Stroke 9: Time's up. ")).toBe(true);
    // Water at 8 by timeout → score 9, not 10.
    const eight: GameState = { ...initialState(), remaining: 250, lie: 'fairway', strokes: 8, mainIndex: 8 };
    expect(timeout(eight)).toMatchObject({ strokes: 9, pickedUp: true, penalties: 1 });
  });

  it('AC72: over every state reachable in ≤ 9 strokes, a timeout equals a wrong answer; timeouts alone always end the hole by 9 strokes; every live state has a question', () => {
    const key = (s: GameState) => JSON.stringify({ ...s, lastShot: null });
    const seen = new Map<string, GameState>();
    let frontier: GameState[] = [initialState()];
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
      }
      frontier = next;
    }
    let live = 0;
    for (const s of seen.values()) {
      if (isOver(s)) {
        expect(timeoutAnswer(s)).toMatchObject({ ok: false, reason: 'over' });
        continue;
      }
      live++;
      expect(currentQuestion(s), key(s)).not.toBeNull();
      expectLikeWrong(s);
      // Only timeouts from here: the hole ends (pickup at the latest) by 9 strokes, never trapped.
      let t = s;
      let n = 0;
      while (!isOver(t)) {
        expect(currentQuestion(t)).not.toBeNull();
        t = timeout(t);
        expect(++n).toBeLessThanOrEqual(9);
      }
      expect(t.strokes).toBeLessThanOrEqual(9);
      expect(t.holed || t.pickedUp).toBe(true);
    }
    expect(live).toBeGreaterThan(100);
  });

  it('AC73: timed flag: default true; untimed rejects timeouts with no state change; finished state keeps timed and counts timeouts; restart keeps timed', () => {
    expect(initialState().timed).toBe(true);
    expect(initialState({ timed: true }).timed).toBe(true);
    const untimed = initialState({ timed: false });
    expect(untimed).toMatchObject({ timed: false, timeouts: 0 });
    const rejected = timeoutAnswer(untimed);
    expect(rejected).toEqual({ ok: false, reason: 'untimed', state: untimed });
    expect(rejected.state).toBe(untimed);

    // §10.1 birdie, untimed: finished state keeps timed false, 0 timeouts.
    let u = untimed;
    for (const tier of ['rare', 'uncommon', 'popular'] as TierId[]) u = typed(u, tier);
    expect(u).toMatchObject({ holed: true, strokes: 3, timed: false, timeouts: 0 });
    expect(restart(u)).toEqual(initialState({ timed: false }));

    // §10.5, timed: Rare, timeout, Uncommon, Popular → 5, one timeout, timed true.
    const t = typed(typed(timeout(typed(initialState(), 'rare')), 'uncommon'), 'popular');
    expect(t).toMatchObject({ holed: true, strokes: 5, penalties: 1, timed: true, timeouts: 1, answered: 4, correct: 3 });
    expect(restart(t)).toEqual(initialState({ timed: true }));
    // Strokes after the timeout are numbered across the penalty.
    expect(last([t]).lastShot!.message).toBe('Stroke 5: Popular answer. Holed out in 5.');
  });
});
