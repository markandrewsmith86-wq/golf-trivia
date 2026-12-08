/**
 * M1 hole state machine (specs/M1.md §3, §6.5, §7.4). Pure and deterministic:
 * every function returns a new state and never mutates its input.
 */
import { matchAnswer, normalise } from './match';
import { answerTier, defaultBank } from './questions';
import {
  BUNKER_ESCAPE_YARDS,
  BUNKER_MAX_ATTEMPTS,
  CLUB_MAX,
  CLUB_NAME,
  HOLE,
  LIE_NAME,
  PICKUP_STROKES,
  TIER_NAME,
  clubFor,
  hazardAt,
  land,
  lieAfterMove,
  shotDistance,
} from './rules';
import type { BunkerQuestion, ClubId, Lie, MainQuestion, QuestionBank, TierId } from './types';
import { CALM, type Weather } from './weather';

export type ShotTier = TierId | 'miss' | 'escape';

export type ShotEvent =
  | 'full-shot'
  | 'putt'
  | 'wrong-rough'
  | 'wrong-water'
  | 'wrong-bunker'
  | 'wrong-putt'
  | 'escape'
  | 'escape-wrong-1'
  | 'escape-wrong-2';

export interface ShotResult {
  event: ShotEvent;
  tier: ShotTier;
  /** Whether the answer was accepted (`data-correct`, §7.3). */
  correct: boolean;
  /** Stroke number k of this answer (strokes before it + 1), the message prefix (§7.4). */
  stroke: number;
  /** Yards the ball actually moved (`data-distance`, §7.3). */
  moved: number;
  /** Nominal yards: tier distance, 50 for an escape, yards holed for a putt, 0 for misses (`data-nominal`). */
  nominal: number;
  /** Remaining yards before and after the stroke (after = 0 when holed). */
  from: number;
  to: number;
  /** Canonical answer for a correct answer, else the trimmed input (reveal card). */
  answer: string;
  /** Verified fact of the matched answer, if any. */
  fact?: string;
  /** Count / players of the matched answer, for full shots and putts. */
  count?: number;
  players?: number;
  message: string;
  pickedUp: boolean;
  /** True when the question timed out (§3.6): `data-timeout`. Nothing was submitted, so `answer` is ''. */
  timeout: boolean;
  /**
   * (M2 §2.5) Correct full shots only: the yards the wind changed on this shot, `moved − calmMoved` with the
   * same club and lie (< 0 headwind cost, > 0 tailwind gain, 0 no change).
   */
  windEffect?: number;
}

export interface GameState {
  remaining: number;
  lie: Lie;
  strokes: number;
  penalties: number;
  /** Index of the next main question. */
  mainIndex: number;
  /** Index of the next bunker question (wraps). */
  bunkerIndex: number;
  /** Current escape attempt (1 or 2) while the lie is bunker, else 0. */
  bunkerAttempt: number;
  /** Non-empty answers submitted this hole (escapes too) and how many were correct (§7.6). */
  answered: number;
  correct: number;
  holed: boolean;
  pickedUp: boolean;
  lastShot: ShotResult | null;
  /** The round's timer setting (§3.6): false = an untimed round. Chosen before Tee off and kept by Play again. */
  timed: boolean;
  /** Questions that timed out this hole (`hole-result[data-timeouts]`). */
  timeouts: number;
  /** (M2 §2.7) The day's weather, fixed for the round: set at Tee off and kept by Play again. */
  weather: Weather;
}

export type Outcome =
  | { kind: 'correct'; tier: TierId; count?: number; players?: number; answer?: string; fact?: string }
  | { kind: 'wrong'; answer?: string; timeout?: boolean };

export type CurrentQuestion =
  | { kind: 'main'; question: MainQuestion }
  | { kind: 'bunker'; question: BunkerQuestion };

export const START_STATE: GameState = Object.freeze({
  remaining: HOLE.yardage,
  lie: 'tee',
  strokes: 0,
  penalties: 0,
  mainIndex: 0,
  bunkerIndex: 0,
  bunkerAttempt: 0,
  answered: 0,
  correct: 0,
  holed: false,
  pickedUp: false,
  lastShot: null,
  timed: true,
  timeouts: 0,
  weather: CALM,
}) as GameState;

/** The start of a hole. `timed` defaults to true (Timer: On, §3.6); `weather` to calm (M2 §2.7). */
export function initialState(opts: { timed?: boolean; weather?: Weather } = {}): GameState {
  return { ...START_STATE, timed: opts.timed ?? true, weather: opts.weather ?? CALM };
}

export function isOver(state: GameState): boolean {
  return state.holed || state.pickedUp;
}

/** Club in play, or 'none' once the hole is over; escapes are played with the wedge (§3.4, §7.3). */
export function currentClub(state: GameState): ClubId | 'none' {
  if (isOver(state)) return 'none';
  return state.lie === 'bunker' ? 'wedge' : clubFor(state.remaining, state.weather);
}

/** Lie id and text for the status row, including the hole-over values (§7.3). */
export function lieStatus(state: GameState): { id: string; text: string } {
  if (state.holed) return { id: 'holed', text: 'Holed' };
  if (state.pickedUp) return { id: 'picked-up', text: 'Picked up' };
  return { id: state.lie, text: LIE_NAME[state.lie] };
}

/** The question being asked now, or null once the hole is over. */
export function currentQuestion(state: GameState, bank: QuestionBank = defaultBank): CurrentQuestion | null {
  if (isOver(state)) return null;
  if (state.lie === 'bunker') {
    return { kind: 'bunker', question: bank.bunker[state.bunkerIndex % bank.bunker.length] };
  }
  const question = bank.main[state.mainIndex];
  return question ? { kind: 'main', question } : null;
}

type ShotDraft = Omit<ShotResult, 'pickedUp' | 'stroke' | 'message' | 'from' | 'to' | 'correct' | 'timeout'> & { body: string };

/** "Time's up. " replaces "Not accepted. ", or is put in front of the two escape texts (§7.4). */
export function timeoutBody(body: string): string {
  const NA = 'Not accepted. ';
  return `Time's up. ${body.startsWith(NA) ? body.slice(NA.length) : body}`;
}

/** Finish a stroke: stroke prefix, tallies and the pickup cap (§3.5, §7.4). */
function finish(before: GameState, after: GameState, correct: boolean, shot: ShotDraft, timeout = false): GameState {
  const stroke = before.strokes + 1;
  const { body: plain, ...rest } = shot;
  const body = timeout ? timeoutBody(plain) : plain;
  const base = {
    ...rest,
    ...(timeout ? { answer: '' } : {}),
    correct,
    timeout,
    stroke,
    from: before.remaining,
    to: after.holed ? 0 : after.remaining,
  };
  const tallied: GameState = {
    ...after,
    answered: before.answered + 1,
    correct: before.correct + (correct ? 1 : 0),
    timeouts: before.timeouts + (timeout ? 1 : 0),
  };
  if (!tallied.holed && tallied.strokes >= PICKUP_STROKES) {
    // The score is capped at 9 even when a water penalty would take it to 10 (§3.5).
    return {
      ...tallied,
      strokes: PICKUP_STROKES,
      pickedUp: true,
      lastShot: {
        ...base,
        pickedUp: true,
        message: `Stroke ${stroke}: ${body} Picked up after ${PICKUP_STROKES} strokes.`,
      },
    };
  }
  return { ...tallied, lastShot: { ...base, pickedUp: false, message: `Stroke ${stroke}: ${body}` } };
}

/** Apply an already-judged outcome to the current question. Returns the same state if the hole is over. */
export function applyOutcome(state: GameState, outcome: Outcome): GameState {
  if (isOver(state)) return state;
  if (state.lie === 'bunker') return applyEscape(state, outcome);

  const next: GameState = { ...state, strokes: state.strokes + 1, mainIndex: state.mainIndex + 1 };
  const club = clubFor(state.remaining, state.weather);
  const r = state.remaining;

  if (outcome.kind === 'correct') {
    const tierName = TIER_NAME[outcome.tier];
    const extra = {
      tier: outcome.tier,
      answer: outcome.answer ?? '',
      count: outcome.count,
      players: outcome.players,
      ...(outcome.fact ? { fact: outcome.fact } : {}),
    };
    if (club === 'putter') {
      return finish(state, { ...next, remaining: 0, lie: 'green', holed: true }, true, {
        event: 'putt',
        moved: r,
        nominal: r,
        ...extra,
        body: `${tierName} answer. Holed out in ${next.strokes}.`,
      });
    }
    const nominal = shotDistance(CLUB_MAX[club], outcome.tier, state.lie, state.weather);
    const remaining = land(r, nominal);
    const moved = r - remaining;
    const lie = lieAfterMove(remaining);
    const windEffect = windEffectOf(r, moved, CLUB_MAX[club], outcome.tier, state.lie);
    const capped = nominal > moved ? ', stopped pin-high' : '';
    return finish(state, { ...next, remaining, lie }, true, {
      event: 'full-shot',
      moved,
      nominal,
      windEffect,
      ...extra,
      body: `${tierName} answer. ${CLUB_NAME[club]} ${moved} yds${windClause(windEffect)}${capped}. ${remaining} yds to pin, ${LIE_NAME[lie]}.`,
    });
  }

  const miss = { tier: 'miss' as const, moved: 0, nominal: 0, answer: outcome.answer ?? '' };
  const to = outcome.timeout === true;
  switch (hazardAt(r)) {
    case 'rough':
      return finish(state, { ...next, lie: 'rough' }, false, {
        event: 'wrong-rough',
        ...miss,
        body: `Not accepted. In the rough: next shot at 70%. ${r} yds to pin.`,
      }, to);
    case 'water':
      return finish(
        state,
        { ...next, strokes: next.strokes + 1, penalties: next.penalties + 1, lie: 'fairway' },
        false,
        { event: 'wrong-water', ...miss, body: `Not accepted. In the water: 1 penalty stroke, ball dropped. ${r} yds to pin.` },
        to,
      );
    case 'bunker':
      return finish(state, { ...next, lie: 'bunker', bunkerAttempt: 1 }, false, {
        event: 'wrong-bunker',
        ...miss,
        body: `Not accepted. In the bunker: answer the escape question. ${r} yds to pin.`,
      }, to);
    case 'none':
      return finish(state, { ...next, lie: 'green' }, false, {
        event: 'wrong-putt',
        ...miss,
        body: `Not accepted. Missed putt. ${r} yds to pin.`,
      }, to);
  }
}

function applyEscape(state: GameState, outcome: Outcome): GameState {
  const next: GameState = { ...state, strokes: state.strokes + 1, bunkerIndex: state.bunkerIndex + 1 };
  const answer = outcome.answer ?? '';
  if (outcome.kind === 'correct') {
    const remaining = land(state.remaining, BUNKER_ESCAPE_YARDS);
    const lie = lieAfterMove(remaining);
    return finish(state, { ...next, remaining, lie, bunkerAttempt: 0 }, true, {
      event: 'escape',
      tier: 'escape',
      moved: state.remaining - remaining,
      nominal: BUNKER_ESCAPE_YARDS,
      answer,
      body: `Out of the bunker. ${remaining} yds to pin, ${LIE_NAME[lie]}.`,
    });
  }
  const fail = { tier: 'escape' as const, moved: 0, nominal: 0, answer };
  const to = outcome.kind === 'wrong' && outcome.timeout === true;
  if (state.bunkerAttempt < BUNKER_MAX_ATTEMPTS) {
    return finish(state, { ...next, bunkerAttempt: state.bunkerAttempt + 1 }, false, {
      event: 'escape-wrong-1',
      ...fail,
      body: 'Still in the bunker. One more escape attempt.',
    }, to);
  }
  return finish(state, { ...next, lie: 'fairway', bunkerAttempt: 0 }, false, {
    event: 'escape-wrong-2',
    ...fail,
    body: `Ball dropped out of the bunker. ${state.remaining} yds to pin, Fairway.`,
  }, to);
}

export type SubmitResult = { ok: true; state: GameState } | { ok: false; reason: 'empty' | 'over'; state: GameState };

export const EMPTY_ANSWER_MESSAGE = 'Type an answer first.';

/** Judge typed input against the current question and play the stroke (§5). */
export function submitAnswer(state: GameState, input: string, bank: QuestionBank = defaultBank): SubmitResult {
  const current = currentQuestion(state, bank);
  if (!current) return { ok: false, reason: 'over', state };
  if (normalise(input) === '') return { ok: false, reason: 'empty', state };
  const match = matchAnswer(current.question.answers, input);
  if (!match) return { ok: true, state: applyOutcome(state, { kind: 'wrong', answer: input.trim() }) };
  if (current.kind === 'bunker') {
    return { ok: true, state: applyOutcome(state, { kind: 'correct', tier: 'legendary', answer: match.text }) };
  }
  const q = current.question;
  return {
    ok: true,
    state: applyOutcome(state, {
      kind: 'correct',
      tier: answerTier(q, match),
      count: match.count ?? 0,
      players: q.players,
      answer: match.text,
      fact: match.fact,
    }),
  };
}

export type TimeoutResult = { ok: true; state: GameState } | { ok: false; reason: 'untimed' | 'over'; state: GameState };

/**
 * The question ran out of time (§3.6, §8.3): exactly the transition of a wrong answer in this
 * state (hazard, penalty, missed putt, failed escape, pickup), with `lastShot.timeout = true`,
 * the §7.4 "Time's up." text and no submitted text. Rejected, with no state change, in an
 * untimed round or once the hole is over.
 */
export function timeoutAnswer(state: GameState): TimeoutResult {
  if (!state.timed) return { ok: false, reason: 'untimed', state };
  if (isOver(state)) return { ok: false, reason: 'over', state };
  return { ok: true, state: applyOutcome(state, { kind: 'wrong', timeout: true }) };
}

/** Play again (§7.6): a fresh hole with the same timer setting and the same weather (M2 §2.1). */
export function restart(state: GameState): GameState {
  return initialState({ timed: state.timed, weather: state.weather });
}

/**
 * (M2 §2.5) The yards the wind actually changed on a full shot from r that moved `moved`: the same club and
 * lie in calm would have moved r − max(r − D(calm), 3).
 */
export function windEffectOf(r: number, moved: number, clubMax: number, tier: TierId, lie: Lie): number {
  const calmMoved = r - land(r, shotDistance(clubMax, tier, lie, CALM));
  return moved - calmMoved;
}

/** (M2 §2.5) `, headwind cost {n} yds` / `, tailwind added {n} yds`, or nothing when the wind changed nothing. */
export function windClause(windEffect: number): string {
  if (windEffect < 0) return `, headwind cost ${-windEffect} yds`;
  if (windEffect > 0) return `, tailwind added ${windEffect} yds`;
  return '';
}
