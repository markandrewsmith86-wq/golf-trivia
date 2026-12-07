import { describe, expect, it } from 'vitest';
import {
  applyOutcome,
  clubLabel,
  currentClub,
  currentQuestion,
  initialState,
  isOver,
  lieStatus,
  submitAnswer,
  type GameState,
  type Outcome,
} from './engine';
import { answersOfTier, defaultBank, fixture } from './questions';
import { scoreFor, TIERS } from './rules';
import type { TierId } from './types';

type Step = TierId | 'wrong';
const WRONG = 'xyzzy';
const VERIFIED_IDS = [
  'm1-roi-counties',
  'm1-us-states-mno',
  'm1-eu-members',
  'm1-greek-letters',
  'm1-first-20-elements',
  'm1-south-america',
  'm1-eu-capitals',
  'm1-eu-languages',
  'm1-soviet-republics',
];

const outcomeOf = (step: Step): Outcome => (step === 'wrong' ? { kind: 'wrong' } : { kind: 'correct', tier: step });

/** Play judged outcomes; returns every state after each stroke. */
function playOutcomes(steps: Step[], from: GameState = initialState()): GameState[] {
  const states: GameState[] = [];
  let s = from;
  for (const step of steps) {
    s = applyOutcome(s, outcomeOf(step));
    states.push(s);
  }
  return states;
}

/** Answer text of the required tier for the current question (first in file order), the sentinel, or the bunker answer. */
function answerFor(state: GameState, step: Step | 'any'): string {
  const cur = currentQuestion(state)!;
  if (step === 'wrong') return WRONG;
  if (cur.kind === 'bunker' || step === 'any') return cur.question.answers[0].text;
  return answersOfTier(cur.question, step)[0].text;
}

function playTyped(steps: (Step | 'any')[], from: GameState = initialState()): GameState[] {
  const states: GameState[] = [];
  let s = from;
  for (const step of steps) {
    const r = submitAnswer(s, answerFor(s, step));
    expect(r.ok).toBe(true);
    s = r.state;
    states.push(s);
  }
  return states;
}

const last = <T,>(xs: T[]) => xs[xs.length - 1];

describe('start state (§7.3)', () => {
  it('starts at 440 yds on the tee with the Driver, 0 strokes, question m1-roi-counties', () => {
    const s = initialState();
    expect(s).toMatchObject({ remaining: 440, lie: 'tee', strokes: 0, penalties: 0, answered: 0, correct: 0 });
    expect(currentClub(s)).toBe('driver');
    expect(clubLabel(s)).toBe('Driver (280 yds)');
    expect(currentQuestion(s)?.question.id).toBe('m1-roi-counties');
  });
});

describe('putting (§3.3)', () => {
  it.each(TIERS)('AC5: from ≤ 30 yds a %s answer holes out; strokes +1', (tier) => {
    for (const r of [1, 20, 30]) {
      const from: GameState = { ...initialState(), remaining: r, lie: 'green', strokes: 2, mainIndex: 2 };
      const s = applyOutcome(from, { kind: 'correct', tier });
      expect(s).toMatchObject({ holed: true, strokes: 3, remaining: 0 });
      expect(s.lastShot).toMatchObject({ event: 'putt', moved: r, nominal: r });
    }
  });

  it('AC6: a wrong putt costs one stroke, no hazard, ball and lie unchanged, next main question', () => {
    const from: GameState = { ...initialState(), remaining: 20, lie: 'green', strokes: 2, mainIndex: 2 };
    const s = applyOutcome(from, { kind: 'wrong' });
    expect(s).toMatchObject({ strokes: 3, remaining: 20, lie: 'green', penalties: 0, holed: false });
    expect(s.lastShot?.message).toBe('Stroke 3: Not accepted. Missed putt. 20 yds to pin.');
    expect(currentQuestion(s)).toMatchObject({ kind: 'main', question: { id: VERIFIED_IDS[3] } });
  });
});

describe('hazards (§3.4, §10.4)', () => {
  it('AC8: wrong at the tee → strokes 1, 440 rough; Legendary from rough (Driver 196) → 244 fairway; next shot factor 100', () => {
    const [s1, s2, s3] = playOutcomes(['wrong', 'legendary', 'legendary']);
    expect(s1).toMatchObject({ strokes: 1, remaining: 440, lie: 'rough' });
    expect(s1.lastShot?.message).toBe('Stroke 1: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
    expect(clubLabel(s1)).toBe('Driver (280 yds) — 70% from rough');
    expect(s2).toMatchObject({ strokes: 2, remaining: 244, lie: 'fairway' });
    expect(s2.lastShot).toMatchObject({ moved: 196, nominal: 196 });
    // 244 − 280 → capped at 3: factor 100 again (a 70% shot would be 196 → 48).
    expect(s3.lastShot).toMatchObject({ nominal: 280, moved: 241 });
    // A wrong answer from the rough keeps the lie rough.
    expect(playOutcomes(['wrong', 'wrong'])[1].lie).toBe('rough');
  });

  it('AC9: Uncommon (440→258), wrong in band B → strokes 3, penalties 1, 258 fairway; next is main question 3', () => {
    const [, s2] = playOutcomes(['uncommon', 'wrong']);
    expect(s2).toMatchObject({ strokes: 3, penalties: 1, remaining: 258, lie: 'fairway' });
    expect(s2.lastShot?.message).toBe('Stroke 2: Not accepted. In the water: 1 penalty stroke, ball dropped. 258 yds to pin.');
    expect(currentQuestion(s2)).toMatchObject({ kind: 'main', question: { id: VERIFIED_IDS[2] } });
    // The next answer is stroke 4.
    expect(applyOutcome(s2, { kind: 'correct', tier: 'popular' }).lastShot?.message).toMatch(/^Stroke 4: /);
  });

  it('AC10: wrong in band C → lie bunker, attempt 1, next is the next bunker question; main queue does not advance', () => {
    const [s1, s2] = playOutcomes(['legendary', 'wrong']);
    expect(s1.remaining).toBe(160);
    expect(s2).toMatchObject({ lie: 'bunker', bunkerAttempt: 1, strokes: 2, remaining: 160, mainIndex: 2 });
    expect(currentQuestion(s2)).toMatchObject({ kind: 'bunker', question: { id: 'm1-bunker-tungsten' } });
    expect(currentClub(s2)).toBe('wedge');
    expect(clubLabel(s2)).toBe('Wedge (bunker escape)');
    expect(s2.lastShot?.message).toBe('Stroke 2: Not accepted. In the bunker: answer the escape question. 160 yds to pin.');
    // A correct escape does not consume a main question either.
    const s3 = applyOutcome(s2, { kind: 'correct', tier: 'legendary' });
    expect(currentQuestion(s3)).toMatchObject({ kind: 'main', question: { id: VERIFIED_IDS[2] } });
  });

  it('AC11: correct escape max(r − 50, 3): 60 → 10 green (moved 50); 52 → 3 green (moved 49); 160 → 110 fairway', () => {
    const esc = (r: number) =>
      applyOutcome({ ...initialState(), remaining: r, lie: 'bunker', bunkerAttempt: 1, strokes: 2, mainIndex: 2 }, {
        kind: 'correct',
        tier: 'legendary',
      });
    expect(esc(60)).toMatchObject({ remaining: 10, lie: 'green', bunkerAttempt: 0 });
    expect(esc(60).lastShot).toMatchObject({ tier: 'escape', moved: 50, nominal: 50 });
    expect(esc(52)).toMatchObject({ remaining: 3, lie: 'green' });
    expect(esc(52).lastShot).toMatchObject({ moved: 49, nominal: 50 });
    expect(esc(160)).toMatchObject({ remaining: 110, lie: 'fairway' });
    expect(esc(160).lastShot?.message).toBe('Stroke 3: Out of the bunker. 110 yds to pin, Fairway.');
    expect(currentQuestion(esc(160))?.kind).toBe('main');
  });

  it('AC12: double miss: Legendary (160), wrong → attempt 1, wrong → attempt 2, wrong → 160 fairway; strokes 4; new visit restarts at 1', () => {
    const [, s2, s3, s4] = playOutcomes(['legendary', 'wrong', 'wrong', 'wrong']);
    expect(s2).toMatchObject({ lie: 'bunker', bunkerAttempt: 1 });
    expect(s3).toMatchObject({ lie: 'bunker', bunkerAttempt: 2, strokes: 3 });
    expect(s3.lastShot?.message).toBe('Stroke 3: Still in the bunker. One more escape attempt.');
    expect(s4).toMatchObject({ strokes: 4, penalties: 0, remaining: 160, lie: 'fairway', bunkerAttempt: 0 });
    expect(s4.lastShot?.message).toBe('Stroke 4: Ball dropped out of the bunker. 160 yds to pin, Fairway.');
    const s5 = applyOutcome(s4, { kind: 'wrong' });
    expect(s5).toMatchObject({ lie: 'bunker', bunkerAttempt: 1 });
  });

  it('AC13: the bunker queue wraps: from a synthetic 0-stroke bunker state the 5th escape attempt serves m1-bunker-tungsten', () => {
    // From the real start a 5th attempt needs too many strokes (pickup ends the hole); checked synthetically.
    let s: GameState = { ...initialState(), remaining: 120, lie: 'bunker', bunkerAttempt: 1 };
    const served: string[] = [];
    while (served.length < 5) {
      const cur = currentQuestion(s)!;
      if (cur.kind === 'bunker') served.push(cur.question.id);
      if (served.length === 5) break;
      s = applyOutcome(s, { kind: 'wrong' });
    }
    expect(s.pickedUp).toBe(false);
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
  it('AC14: 9 wrong answers from the tee → strokes 9, picked up, "Picked up", +5; exactly the 9 verified ids served', () => {
    const served: string[] = [];
    let s = initialState();
    while (!isOver(s)) {
      served.push(currentQuestion(s)!.question.id);
      s = submitAnswer(s, WRONG).state;
    }
    // Rough at the tee: the ball never moves, so every answer is a main question.
    expect(served).toEqual(VERIFIED_IDS);
    expect(s).toMatchObject({ strokes: 9, pickedUp: true, holed: false, answered: 9, correct: 0 });
    expect(scoreFor(s.strokes, s.pickedUp)).toEqual({ label: 'Picked up', vsPar: 5, vsParText: '+5' });
    expect(s.lastShot?.message).toBe(
      'Stroke 9: Not accepted. In the rough: next shot at 70%. 440 yds to pin. Picked up after 9 strokes.',
    );
    expect(lieStatus(s)).toEqual({ id: 'picked-up', text: 'Picked up' });
    expect(currentClub(s)).toBe('none');
    expect(clubLabel(s)).toBe('—');
    expect(currentQuestion(s)).toBeNull();
    expect(applyOutcome(s, { kind: 'correct', tier: 'legendary' })).toBe(s);
    expect(submitAnswer(s, 'Dublin')).toMatchObject({ ok: false, reason: 'over' });
  });

  it('AC15: water at 8 → score 9 picked up (not 10); holed on stroke 9 → Quintuple Bogey, +5, not picked up', () => {
    const water = applyOutcome({ ...initialState(), remaining: 250, lie: 'fairway', strokes: 8, mainIndex: 8 }, { kind: 'wrong' });
    expect(water).toMatchObject({ strokes: 9, penalties: 1, pickedUp: true });
    expect(water.lastShot?.message).toBe(
      'Stroke 9: Not accepted. In the water: 1 penalty stroke, ball dropped. 250 yds to pin. Picked up after 9 strokes.',
    );
    const holed = applyOutcome({ ...initialState(), remaining: 20, lie: 'green', strokes: 8, mainIndex: 8 }, {
      kind: 'correct',
      tier: 'popular',
    });
    expect(holed).toMatchObject({ strokes: 9, holed: true, pickedUp: false });
    expect(scoreFor(holed.strokes, holed.pickedUp)).toEqual({ label: 'Quintuple Bogey', vsPar: 5, vsParText: '+5' });
    expect(lieStatus(holed)).toEqual({ id: 'holed', text: 'Holed' });
  });
});

describe('scripted routes (§10.1–§10.3)', () => {
  const view = (s: GameState) => ({
    remaining: s.holed ? 0 : s.remaining,
    lie: lieStatus(s).id,
    club: currentClub(s),
    tier: s.lastShot?.tier,
    distance: s.lastShot?.moved,
    nominal: s.lastShot?.nominal,
    message: s.lastShot?.message,
  });

  it('§10.1 birdie route: Rare, Uncommon, Popular putt', () => {
    const states = playTyped(['rare', 'uncommon', 'popular']);
    expect(states.map(view)).toEqual([
      { remaining: 202, lie: 'fairway', club: 'driver', tier: 'rare', distance: 238, nominal: 238, message: 'Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.' },
      { remaining: 20, lie: 'green', club: 'putter', tier: 'uncommon', distance: 182, nominal: 182, message: 'Stroke 2: Uncommon answer. Driver 182 yds. 20 yds to pin, Green.' },
      { remaining: 0, lie: 'holed', club: 'none', tier: 'popular', distance: 20, nominal: 20, message: 'Stroke 3: Popular answer. Holed out in 3.' },
    ]);
    expect(last(states).lastShot?.answer).toBe('France');
    expect(last(states)).toMatchObject({ strokes: 3, penalties: 0, answered: 3, correct: 3 });
  });

  it('§10.2 par route: Popular, Rare, Common capped pin-high, Popular putt', () => {
    const states = playTyped(['popular', 'rare', 'common', 'popular']);
    expect(states.map(view)).toEqual([
      { remaining: 356, lie: 'fairway', club: 'driver', tier: 'popular', distance: 84, nominal: 84, message: 'Stroke 1: Popular answer. Driver 84 yds. 356 yds to pin, Fairway.' },
      { remaining: 118, lie: 'fairway', club: 'driver', tier: 'rare', distance: 238, nominal: 238, message: 'Stroke 2: Rare answer. Driver 238 yds. 118 yds to pin, Fairway.' },
      { remaining: 3, lie: 'green', club: 'putter', tier: 'common', distance: 115, nominal: 126, message: 'Stroke 3: Common answer. Driver 115 yds, stopped pin-high. 3 yds to pin, Green.' },
      { remaining: 0, lie: 'holed', club: 'none', tier: 'popular', distance: 3, nominal: 3, message: 'Stroke 4: Popular answer. Holed out in 4.' },
    ]);
    expect(states[0].lastShot?.answer).toBe('Dublin');
    expect(states[2].lastShot?.answer).toBe('Germany');
  });

  it('§10.3 bogey via bunker: Legendary, miss (bunker), escape W, Popular, Popular putt', () => {
    const states = playTyped(['legendary', 'wrong', 'any', 'popular', 'popular']);
    expect(states.map(view)).toEqual([
      { remaining: 160, lie: 'fairway', club: 'driver', tier: 'legendary', distance: 280, nominal: 280, message: 'Stroke 1: Legendary answer. Driver 280 yds. 160 yds to pin, Fairway.' },
      { remaining: 160, lie: 'bunker', club: 'wedge', tier: 'miss', distance: 0, nominal: 0, message: 'Stroke 2: Not accepted. In the bunker: answer the escape question. 160 yds to pin.' },
      { remaining: 110, lie: 'fairway', club: 'driver', tier: 'escape', distance: 50, nominal: 50, message: 'Stroke 3: Out of the bunker. 110 yds to pin, Fairway.' },
      { remaining: 26, lie: 'green', club: 'putter', tier: 'popular', distance: 84, nominal: 84, message: 'Stroke 4: Popular answer. Driver 84 yds. 26 yds to pin, Green.' },
      { remaining: 0, lie: 'holed', club: 'none', tier: 'popular', distance: 26, nominal: 26, message: 'Stroke 5: Popular answer. Holed out in 5.' },
    ]);
    expect(currentQuestion(states[1])?.question.id).toBe('m1-bunker-tungsten');
    expect(states[1].lastShot?.answer).toBe('xyzzy');
    expect(states[2].lastShot?.answer).toBe('W');
    expect(last(states)).toMatchObject({ strokes: 5, penalties: 0, answered: 5, correct: 4 });
  });

  it('§7.4: two identical misses in a row produce different, stroke-numbered messages', () => {
    const [s1, s2] = playOutcomes(['wrong', 'wrong']);
    expect(s1.lastShot?.message).toBe('Stroke 1: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
    expect(s2.lastShot?.message).toBe('Stroke 2: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
  });
});

describe('strategies on the real fixture (§4.3, §4.5)', () => {
  it('AC20: answering the k-th most common answer every stroke gives 6, 5, 4, 4, 3, 3 for k = 1..6', () => {
    const totals = [1, 2, 3, 4, 5, 6].map((k) => {
      let s = initialState();
      while (!isOver(s)) {
        const cur = currentQuestion(s)!;
        s = submitAnswer(s, cur.question.answers[k - 1].text).state;
      }
      expect(s.holed).toBe(true);
      return s.strokes;
    });
    expect(totals).toEqual([6, 5, 4, 4, 3, 3]);
  });

  it('AC21: one-miss table of §4.5 reproduces exactly; none is picked up', () => {
    const table: Record<TierId, (number | null)[]> = {
      legendary: [4, 5, 4, null, null, null],
      rare: [5, 5, 4, null, null, null],
      uncommon: [5, 6, 5, 5, null, null],
      common: [6, 7, 6, 6, 6, null],
      popular: [8, 8, 8, 8, 8, 7],
    };
    for (const tier of TIERS) {
      table[tier].forEach((expected, i) => {
        const missAt = i + 1;
        let s = initialState();
        let answers = 0;
        let missed = false;
        while (!isOver(s)) {
          answers++;
          if (answers === missAt) {
            s = applyOutcome(s, { kind: 'wrong' });
            missed = true;
          } else {
            s = applyOutcome(s, { kind: 'correct', tier });
          }
        }
        if (expected === null) {
          expect(missed, `${tier} miss at ${missAt} should not be reachable`).toBe(false);
        } else {
          expect(missed).toBe(true);
          expect(s.pickedUp, `${tier} @${missAt}`).toBe(false);
          expect(s.strokes, `${tier} miss at ${missAt}`).toBe(expected);
        }
      });
    }
  });
});

describe('input handling (§5, §6.5)', () => {
  it.each(['', '   ', '\t \n'])('AC24: empty input %j is rejected; strokes, yardage, lie, queues and tallies unchanged', (input) => {
    const before = playOutcomes(['legendary', 'wrong'])[1];
    const snapshot = structuredClone(before);
    const r = submitAnswer(before, input);
    expect(r).toMatchObject({ ok: false, reason: 'empty' });
    expect(r.state).toBe(before);
    expect(before).toEqual(snapshot);
  });

  it('a wrong typed answer is a miss and its message names no accepted answer', () => {
    const r = submitAnswer(initialState(), WRONG);
    expect(r.ok && r.state.lastShot?.tier).toBe('miss');
    const msg = r.state.lastShot!.message.toLowerCase();
    for (const a of defaultBank.main[0].answers) expect(msg).not.toContain(a.text.toLowerCase());
  });

  it('AC25: the draft is never served; 9 strokes serve the 9 verified main ids of §6.2 in order', () => {
    const served: string[] = [];
    let s = initialState();
    for (let i = 0; i < 9; i++) {
      const cur = currentQuestion(s)!;
      served.push(cur.question.id);
      // Wrong at the tee keeps the ball in the rough: never a bunker, so every stroke is a main question.
      s = applyOutcome(s, { kind: 'wrong' });
    }
    expect(served).toEqual(VERIFIED_IDS);
    expect(served).not.toContain('m1-draft-shakespeare');
    expect(fixture.main[2].id).toBe('m1-draft-shakespeare');
  });

  it('a correct answer carries its canonical text and verified fact (Offaly)', () => {
    const s = submitAnswer(initialState(), "king's county").state;
    expect(s.lastShot).toMatchObject({ answer: 'Offaly', tier: 'legendary', fact: "Offaly was known as King's County until 1922." });
    expect(submitAnswer(initialState(), 'Dublin').state.lastShot?.fact).toBeUndefined();
  });
});

describe('determinism and liveness', () => {
  it('AC29: the same answer list from the start gives an identical state after every stroke', () => {
    const answers = ['Mayo', 'Ohio', 'xyzzy', 'W', 'Malta', 'Alpha', 'Ny', 'Helium', 'Peru'];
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

  it('AC30: every reachable non-terminal state has a question that accepts a correct answer; every terminal state has a result', () => {
    const key = (s: GameState) => JSON.stringify({ ...s, lastShot: null, answered: 0, correct: 0 });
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
        expect(s.strokes).toBeLessThanOrEqual(9);
        expect(scoreFor(s.strokes, s.pickedUp).label).toBeTruthy();
        continue;
      }
      const cur = currentQuestion(s);
      expect(cur, key(s)).not.toBeNull();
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
