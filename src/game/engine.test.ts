import { describe, expect, it } from 'vitest';
import {
  applyOutcome,
  clubLabel,
  currentClub,
  currentQuestion,
  initialState,
  isOver,
  submitAnswer,
  type GameState,
  type Outcome,
} from './engine';
import { answersOfTier, defaultBank } from './questions';
import { scoreFor, TIERS } from './rules';
import type { TierId } from './types';

type Step = TierId | 'wrong';

const WRONG = 'xyzzy';

function outcomeOf(step: Step): Outcome {
  return step === 'wrong' ? { kind: 'wrong' } : { kind: 'correct', tier: step };
}

/** Play a list of judged outcomes; returns every state after each stroke. */
function playOutcomes(steps: Step[], from: GameState = initialState()): GameState[] {
  const states: GameState[] = [];
  let s = from;
  for (const step of steps) {
    s = applyOutcome(s, outcomeOf(step));
    states.push(s);
  }
  return states;
}

/** Answer text of the required tier for the current question (or the sentinel / bunker answer). */
function answerFor(state: GameState, step: Step | 'any'): string {
  const cur = currentQuestion(state)!;
  if (step === 'wrong') return WRONG;
  if (cur.kind === 'bunker' || step === 'any') return cur.question.answers[0].text;
  return answersOfTier(cur.question, step)[0].text;
}

/** Play typed answers through submitAnswer, picking answers from the fixture by tier. */
function playTyped(steps: (Step | 'any')[]): GameState[] {
  const states: GameState[] = [];
  let s = initialState();
  for (const step of steps) {
    const r = submitAnswer(s, answerFor(s, step));
    expect(r.ok).toBe(true);
    s = r.state;
    states.push(s);
  }
  return states;
}

const last = <T,>(xs: T[]) => xs[xs.length - 1];

describe('start state (§7)', () => {
  it('starts at 400 yds on the tee with the Driver, 0 strokes, question 1', () => {
    const s = initialState();
    expect(s).toMatchObject({ remaining: 400, lie: 'tee', strokes: 0, penalties: 0, holed: false, pickedUp: false });
    expect(currentClub(s)).toBe('driver');
    expect(clubLabel(s)).toBe('Driver (280 yds)');
    expect(currentQuestion(s)).toMatchObject({ kind: 'main', question: { id: 'm1-ireland-counties' } });
    expect(s.lastShot).toBeNull();
  });
});

describe('putting (§3.3)', () => {
  it.each(TIERS)('AC5: a %s answer from <= 30 yds holes out and costs one stroke', (tier) => {
    for (const r of [30, 3, 1]) {
      const from: GameState = { ...initialState(), remaining: r, lie: 'green', strokes: 2, mainIndex: 2 };
      const s = applyOutcome(from, { kind: 'correct', tier });
      expect(s.holed).toBe(true);
      expect(s.strokes).toBe(3);
      expect(s.remaining).toBe(0);
      expect(s.lastShot?.message).toBe(`${tier[0].toUpperCase()}${tier.slice(1)} answer. Holed out in 3.`);
      expect(currentQuestion(s)).toBeNull();
    }
  });

  it('AC6: a wrong putt costs one stroke, no hazard, ball and lie unchanged, next main question', () => {
    const from: GameState = { ...initialState(), remaining: 3, lie: 'green', strokes: 2, mainIndex: 2 };
    const s = applyOutcome(from, { kind: 'wrong' });
    expect(s).toMatchObject({ strokes: 3, remaining: 3, lie: 'green', penalties: 0, mainIndex: 3, holed: false });
    expect(currentQuestion(s)).toMatchObject({ kind: 'main', question: { id: defaultBank.main[3].id } });
    expect(s.lastShot).toMatchObject({ tier: 'miss', distance: 0, message: 'Not accepted. Missed putt. 3 yds to pin.' });
    expect(clubLabel(s)).toBe('Putter');
  });
});

describe('rough (§3.4)', () => {
  it('AC8: wrong at the tee -> rough; next Legendary flies 196 to 204 fairway; following shot back to factor 100', () => {
    const [s1, s2, s3] = playOutcomes(['wrong', 'legendary', 'common']);
    expect(s1).toMatchObject({ strokes: 1, remaining: 400, lie: 'rough' });
    expect(s1.lastShot?.message).toBe('Not accepted. In the rough: next shot at 70%. 400 yds to pin.');
    expect(clubLabel(s1)).toBe('Driver (280 yds) — 70% from rough');
    expect(s2).toMatchObject({ strokes: 2, remaining: 204, lie: 'fairway' });
    expect(s2.lastShot).toMatchObject({ distance: 196, message: 'Legendary answer. Driver 196 yds. 204 yds to pin, Fairway.' });
    // Common Driver at factor 100 = 126 (at factor 70 it would be 88).
    expect(s3.lastShot?.distance).toBe(126);
    expect(s3.remaining).toBe(78);
  });

  it('a second wrong answer from the rough keeps the lie rough', () => {
    const [, s2] = playOutcomes(['wrong', 'wrong']);
    expect(s2).toMatchObject({ strokes: 2, remaining: 400, lie: 'rough' });
  });
});

describe('water (§3.4)', () => {
  it('AC9: Uncommon then wrong in band B -> strokes 3, penalties 1, 218 fairway, next is main question 3', () => {
    const [s1, s2] = playOutcomes(['uncommon', 'wrong']);
    expect(s1.remaining).toBe(218);
    expect(s2).toMatchObject({ strokes: 3, penalties: 1, remaining: 218, lie: 'fairway' });
    expect(s2.lastShot?.message).toBe('Not accepted. In the water: 1 penalty stroke, ball dropped. 218 yds to pin.');
    expect(currentQuestion(s2)).toMatchObject({ kind: 'main', question: { id: defaultBank.main[2].id } });
    expect(defaultBank.main[2].id).toBe('m1-eu-members');
  });
});

describe('bunker (§3.4)', () => {
  it('AC10: wrong in band C -> bunker attempt 1, next question is a bunker question, main queue does not advance', () => {
    const [s1, s2] = playOutcomes(['legendary', 'wrong']);
    expect(s1.remaining).toBe(120);
    expect(s2).toMatchObject({ lie: 'bunker', bunkerAttempt: 1, strokes: 2, remaining: 120, mainIndex: 2 });
    expect(s2.lastShot?.message).toBe('Not accepted. In the bunker: answer the escape question. 120 yds to pin.');
    expect(currentQuestion(s2)).toMatchObject({ kind: 'bunker', question: { id: 'm1-bunker-tungsten' } });
    expect(clubLabel(s2)).toBe('Wedge (bunker escape)');
    expect(currentClub(s2)).toBe('wedge');
    // The escape attempt does not consume a main question.
    const s3 = applyOutcome(s2, { kind: 'correct', tier: 'legendary' });
    expect(s3.mainIndex).toBe(2);
    expect(currentQuestion(s3)).toMatchObject({ kind: 'main', question: { id: 'm1-eu-members' } });
  });

  it('AC11: correct escape moves max(r - 50, 3), fairway, next main question', () => {
    const [, , s3] = playOutcomes(['legendary', 'wrong', 'legendary']);
    expect(s3).toMatchObject({ remaining: 70, lie: 'fairway', bunkerAttempt: 0, strokes: 3 });
    expect(s3.lastShot).toMatchObject({ tier: 'escape', distance: 50, message: 'Out of the bunker. 70 yds to pin, Fairway.' });
    expect(currentQuestion(s3)?.kind).toBe('main');
  });

  it('AC11: greenside escape from 60 lands at 10 on the green; from 40 it stops at 3', () => {
    const at60: GameState = { ...initialState(), remaining: 60, lie: 'bunker', bunkerAttempt: 1, strokes: 3, mainIndex: 3 };
    const s = applyOutcome(at60, { kind: 'correct', tier: 'legendary' });
    expect(s).toMatchObject({ remaining: 10, lie: 'green' });
    expect(s.lastShot?.message).toBe('Out of the bunker. 10 yds to pin, Green.');
    expect(currentQuestion(s)).toMatchObject({ kind: 'main', question: { id: defaultBank.main[3].id } });
    const at40 = applyOutcome({ ...at60, remaining: 40 }, { kind: 'correct', tier: 'legendary' });
    expect(at40).toMatchObject({ remaining: 3, lie: 'green' });
  });

  it('AC12: double miss -> dropped out at 120 fairway, strokes 4, penalties 0; a later visit restarts at attempt 1', () => {
    const [, , s3, s4] = playOutcomes(['legendary', 'wrong', 'wrong', 'wrong']);
    expect(s3).toMatchObject({ lie: 'bunker', bunkerAttempt: 2 });
    expect(s3.lastShot?.message).toBe('Still in the bunker. One more escape attempt.');
    expect(currentQuestion(s3)).toMatchObject({ kind: 'bunker', question: { id: 'm1-bunker-australia' } });
    expect(s4).toMatchObject({ strokes: 4, penalties: 0, remaining: 120, lie: 'fairway', bunkerAttempt: 0 });
    expect(s4.lastShot).toMatchObject({ tier: 'escape', message: 'Ball dropped out of the bunker. 120 yds to pin, Fairway.' });
    // Main question 2 was consumed by the wrong answer that found the bunker; question 3 is next.
    expect(currentQuestion(s4)).toMatchObject({ kind: 'main', question: { id: 'm1-eu-members' } });
    const s5 = applyOutcome(s4, { kind: 'wrong' });
    expect(s5).toMatchObject({ lie: 'bunker', bunkerAttempt: 1 });
  });

  it('AC13: the bunker queue wraps: the 5th escape attempt in one hole serves m1-bunker-tungsten again', () => {
    // From the real start a 5th attempt needs 1 approach + 3 bunker entries + 4 attempts = 8 strokes, so the
    // pickup ends the hole first. The wrap is therefore checked from a synthetic 0-stroke state in band C.
    const from: GameState = { ...initialState(), remaining: 120, lie: 'fairway' };
    const served: string[] = [];
    let s = from;
    for (let i = 0; i < 7; i++) {
      const cur = currentQuestion(s)!;
      if (cur.kind === 'bunker') served.push(cur.question.id);
      s = applyOutcome(s, { kind: 'wrong' });
    }
    // Strokes 7: entry, 2 misses (drop), entry, 2 misses (drop), entry -> 5th attempt is now served.
    expect(s).toMatchObject({ strokes: 7, lie: 'bunker', bunkerAttempt: 1, pickedUp: false });
    served.push(currentQuestion(s)!.question.id);
    expect(served).toEqual([
      'm1-bunker-tungsten',
      'm1-bunker-australia',
      'm1-bunker-hastings',
      'm1-bunker-potassium',
      'm1-bunker-tungsten',
    ]);
  });
});

describe('pickup (§3.5)', () => {
  it('AC14: 8 wrong answers from the tee -> picked up, strokes 8, +4, no 9th question', () => {
    const states = playOutcomes(Array<Step>(8).fill('wrong'));
    const s = last(states);
    expect(s).toMatchObject({ strokes: 8, pickedUp: true, holed: false });
    expect(isOver(s)).toBe(true);
    expect(currentQuestion(s)).toBeNull();
    expect(scoreFor(s.strokes, s.pickedUp)).toEqual({ label: 'Picked up', vsPar: 4, vsParText: '+4' });
    expect(s.lastShot?.message).toBe(
      'Not accepted. In the rough: next shot at 70%. 400 yds to pin. Picked up after 8 strokes.',
    );
    expect(states.slice(0, 7).every((x) => !isOver(x))).toBe(true);
    // Further input is ignored.
    expect(applyOutcome(s, { kind: 'correct', tier: 'legendary' })).toBe(s);
    expect(submitAnswer(s, 'Cork')).toMatchObject({ ok: false, reason: 'over' });
  });

  it('AC15: water at 7 strokes ends the hole with score 8 picked up, not 9', () => {
    const from: GameState = { ...initialState(), remaining: 250, lie: 'fairway', strokes: 7, mainIndex: 7 };
    const s = applyOutcome(from, { kind: 'wrong' });
    expect(s).toMatchObject({ strokes: 8, penalties: 1, pickedUp: true });
    expect(scoreFor(s.strokes, s.pickedUp)).toMatchObject({ label: 'Picked up', vsPar: 4 });
    expect(s.lastShot?.message).toBe(
      'Not accepted. In the water: 1 penalty stroke, ball dropped. 250 yds to pin. Picked up after 8 strokes.',
    );
  });

  it('pickup also applies on an escape attempt that reaches 8 strokes', () => {
    const from: GameState = { ...initialState(), remaining: 120, lie: 'bunker', bunkerAttempt: 1, strokes: 7, mainIndex: 6 };
    const s = applyOutcome(from, { kind: 'wrong' });
    expect(s).toMatchObject({ strokes: 8, pickedUp: true });
  });
});

describe('reference routes (§8.4)', () => {
  const route = (tier: TierId) => playOutcomes(Array<Step>(8).fill(tier)).filter((_s, i, a) => i === 0 || !isOver(a[i - 1]));

  it.each([
    ['popular', [316, 232, 148, 94, 64, 34, 4, 0], 8, 'Quadruple Bogey'],
    ['common', [274, 148, 67, 22, 0], 5, 'Bogey'],
    ['uncommon', [218, 36, 3, 0], 4, 'Par'],
    ['rare', [162, 9, 0], 3, 'Birdie'],
  ] as const)('AC16: all-%s gives remaining %j and %i strokes', (tier, seq, strokes, label) => {
    const states = route(tier);
    expect(states.map((s) => s.remaining)).toEqual(seq);
    const end = last(states);
    expect(end).toMatchObject({ holed: true, pickedUp: false, strokes });
    expect(scoreFor(end.strokes, end.pickedUp).label).toBe(label);
  });

  it('AC16: all-Legendary holes out in 3', () => {
    const states = route('legendary');
    expect(states.map((s) => s.remaining)).toEqual([120, 3, 0]);
  });

  it('AC16: no sequence of correct answers holes out in fewer than 3 strokes (all 5x5 tier pairs)', () => {
    for (const a of TIERS) {
      for (const b of TIERS) {
        const [s1, s2] = playOutcomes([a, b]);
        expect(s1.holed || s2.holed, `${a},${b}`).toBe(false);
        expect(s2.remaining).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('§8.1 birdie route via typed answers', () => {
    const states = playTyped(['legendary', 'legendary', 'any']);
    expect(states.map((s) => [s.remaining, s.lie])).toEqual([
      [120, 'fairway'],
      [3, 'green'],
      [0, 'green'],
    ]);
    expect(states[1].lastShot?.message).toBe('Legendary answer. Iron 180 yds. 3 yds to pin, Green.');
    expect(last(states)).toMatchObject({ strokes: 3, penalties: 0, holed: true });
  });

  it('§8.2 par route via typed answers', () => {
    const states = playTyped(['rare', 'common', 'legendary', 'any']);
    expect(states.map((s) => s.remaining)).toEqual([162, 81, 3, 0]);
    expect(states[0].lastShot?.message).toBe('Rare answer. Driver 238 yds. 162 yds to pin, Fairway.');
    expect(last(states)).toMatchObject({ strokes: 4, holed: true });
    expect(scoreFor(4, false).label).toBe('Par');
  });

  it('§8.3 bogey-via-bunker route via typed answers', () => {
    const states = playTyped(['legendary', 'wrong', 'any', 'rare', 'any']);
    expect(states.map((s) => [s.remaining, s.lie])).toEqual([
      [120, 'fairway'],
      [120, 'bunker'],
      [70, 'fairway'],
      [3, 'green'],
      [0, 'green'],
    ]);
    expect(currentQuestion(states[1])?.question.id).toBe('m1-bunker-tungsten');
    expect(last(states)).toMatchObject({ strokes: 5, penalties: 0, holed: true });
  });
});

describe('input handling (§5)', () => {
  it.each(['', '   ', '\t \n'])('AC19: empty input %j is rejected with no state change', (input) => {
    const before = playOutcomes(['legendary', 'wrong'])[1];
    const snapshot = structuredClone(before);
    const r = submitAnswer(before, input);
    expect(r).toMatchObject({ ok: false, reason: 'empty' });
    expect(r.state).toBe(before);
    expect(before).toEqual(snapshot);
  });

  it('a wrong typed answer is a miss and reveals no accepted answer', () => {
    const r = submitAnswer(initialState(), WRONG);
    expect(r.ok && r.state.lastShot?.tier).toBe('miss');
    const msg = r.state.lastShot!.message.toLowerCase();
    for (const a of defaultBank.main[0].answers) expect(msg).not.toContain(a.text.toLowerCase());
  });

  it('AC20: the draft question is never served; 8 strokes serve the 8 verified main ids in order', () => {
    const served: string[] = [];
    let s = initialState();
    while (!isOver(s)) {
      served.push(currentQuestion(s)!.question.id);
      s = applyOutcome(s, { kind: 'correct', tier: 'popular' });
    }
    expect(served).toEqual([
      'm1-ireland-counties',
      'm1-us-states',
      'm1-eu-members',
      'm1-greek-letters',
      'm1-first-20-elements',
      'm1-african-countries',
      'm1-eu-capitals',
      'm1-us-state-capitals',
    ]);
  });
});

describe('determinism and liveness', () => {
  it('AC22: replaying the same answers from the start yields identical states after every stroke', () => {
    const answers = ['Cork', 'xyzzy', 'Laois', 'xyzzy', 'W', 'Malta', 'Alpha', 'Ny', 'Helium'];
    const run = () => {
      const out: GameState[] = [];
      let s = initialState();
      for (const a of answers) {
        s = submitAnswer(s, a).state;
        out.push(structuredClone(s));
      }
      return out;
    };
    expect(run()).toEqual(run());
  });

  it('AC23: every reachable non-terminal state serves a question that accepts a correct answer', () => {
    const key = (s: GameState) => JSON.stringify({ ...s, lastShot: null });
    const seen = new Set<string>();
    const queue: GameState[] = [initialState()];
    let terminal = 0;
    while (queue.length) {
      const s = queue.shift()!;
      if (seen.has(key(s))) continue;
      seen.add(key(s));
      if (isOver(s)) {
        terminal++;
        expect(currentQuestion(s)).toBeNull();
        expect(s.strokes).toBeLessThanOrEqual(8);
        continue;
      }
      const cur = currentQuestion(s);
      expect(cur, key(s)).not.toBeNull();
      // A correct typed answer exists and is accepted (strokes advance, not a miss).
      const r = submitAnswer(s, cur!.question.answers[0].text);
      expect(r.ok).toBe(true);
      expect(r.state.strokes).toBeGreaterThan(s.strokes);
      expect(r.state.lastShot?.tier).not.toBe('miss');
      const outcomes: Outcome[] =
        s.lie === 'bunker'
          ? [{ kind: 'correct', tier: 'legendary' }, { kind: 'wrong' }]
          : [...TIERS.map((tier): Outcome => ({ kind: 'correct', tier })), { kind: 'wrong' }];
      for (const o of outcomes) queue.push(applyOutcome(s, o));
    }
    expect(terminal).toBeGreaterThan(0);
  });
});
