/**
 * M1 hole state machine (specs/M1.md §3, §6.3, §7.1). Pure and deterministic:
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
  /** Nominal yards of the shot: tier distance for a full shot, 50 for an escape, yards holed for a putt, 0 otherwise. */
  distance: number;
  /** Count / players of the matched answer, for full shots and putts. */
  count?: number;
  players?: number;
  message: string;
  pickedUp: boolean;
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
  holed: boolean;
  pickedUp: boolean;
  lastShot: ShotResult | null;
}

export type Outcome = { kind: 'correct'; tier: TierId; count?: number; players?: number } | { kind: 'wrong' };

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
  holed: false,
  pickedUp: false,
  lastShot: null,
}) as GameState;

export function initialState(): GameState {
  return { ...START_STATE };
}

export function isOver(state: GameState): boolean {
  return state.holed || state.pickedUp;
}

/** Club in play; escapes are played with the wedge (§3.4). */
export function currentClub(state: GameState): ClubId {
  return state.lie === 'bunker' ? 'wedge' : clubFor(state.remaining);
}

/** Club display text per §7. */
export function clubLabel(state: GameState): string {
  if (state.lie === 'bunker') return 'Wedge (bunker escape)';
  const club = clubFor(state.remaining);
  const base = club === 'putter' ? CLUB_NAME.putter : `${CLUB_NAME[club]} (${CLUB_MAX[club]} yds)`;
  return state.lie === 'rough' ? `${base} — 70% from rough` : base;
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

function withPickup(state: GameState, shot: Omit<ShotResult, 'pickedUp'>): GameState {
  if (!state.holed && state.strokes >= PICKUP_STROKES) {
    // Score is capped at double par even when a water penalty would take it past (§3.5).
    return {
      ...state,
      strokes: PICKUP_STROKES,
      pickedUp: true,
      lastShot: { ...shot, pickedUp: true, message: `${shot.message} Picked up after ${PICKUP_STROKES} strokes.` },
    };
  }
  return { ...state, lastShot: { ...shot, pickedUp: false } };
}

/** Apply an already-judged outcome to the current question. Returns the same state if the hole is over. */
export function applyOutcome(state: GameState, outcome: Outcome): GameState {
  if (isOver(state)) return state;
  if (state.lie === 'bunker') return applyEscape(state, outcome.kind === 'correct');

  const next: GameState = { ...state, strokes: state.strokes + 1, mainIndex: state.mainIndex + 1 };
  const club = clubFor(state.remaining);

  if (outcome.kind === 'correct') {
    const tierName = TIER_NAME[outcome.tier];
    const stats = { count: outcome.count, players: outcome.players };
    if (club === 'putter') {
      return withPickup(
        { ...next, remaining: 0, lie: 'green', holed: true },
        { event: 'putt', tier: outcome.tier, distance: state.remaining, ...stats, message: `${tierName} answer. Holed out in ${next.strokes}.` },
      );
    }
    const d = shotDistance(CLUB_MAX[club], outcome.tier, state.lie);
    const remaining = land(state.remaining, d);
    const lie = lieAfterMove(remaining);
    return withPickup(
      { ...next, remaining, lie },
      {
        event: 'full-shot',
        tier: outcome.tier,
        distance: d,
        ...stats,
        message: `${tierName} answer. ${CLUB_NAME[club]} ${d} yds. ${remaining} yds to pin, ${LIE_NAME[lie]}.`,
      },
    );
  }

  const r = state.remaining;
  switch (hazardAt(r)) {
    case 'rough':
      return withPickup(
        { ...next, lie: 'rough' },
        { event: 'wrong-rough', tier: 'miss', distance: 0, message: `Not accepted. In the rough: next shot at 70%. ${r} yds to pin.` },
      );
    case 'water':
      return withPickup(
        { ...next, strokes: next.strokes + 1, penalties: next.penalties + 1, lie: 'fairway' },
        {
          event: 'wrong-water',
          tier: 'miss',
          distance: 0,
          message: `Not accepted. In the water: 1 penalty stroke, ball dropped. ${r} yds to pin.`,
        },
      );
    case 'bunker':
      return withPickup(
        { ...next, lie: 'bunker', bunkerAttempt: 1 },
        {
          event: 'wrong-bunker',
          tier: 'miss',
          distance: 0,
          message: `Not accepted. In the bunker: answer the escape question. ${r} yds to pin.`,
        },
      );
    case 'none':
      return withPickup(
        { ...next, lie: 'green' },
        { event: 'wrong-putt', tier: 'miss', distance: 0, message: `Not accepted. Missed putt. ${r} yds to pin.` },
      );
  }
}

function applyEscape(state: GameState, correct: boolean): GameState {
  const next: GameState = { ...state, strokes: state.strokes + 1, bunkerIndex: state.bunkerIndex + 1 };
  if (correct) {
    const remaining = land(state.remaining, BUNKER_ESCAPE_YARDS);
    const lie = lieAfterMove(remaining);
    return withPickup(
      { ...next, remaining, lie, bunkerAttempt: 0 },
      {
        event: 'escape',
        tier: 'escape',
        distance: BUNKER_ESCAPE_YARDS,
        message: `Out of the bunker. ${remaining} yds to pin, ${LIE_NAME[lie]}.`,
      },
    );
  }
  if (state.bunkerAttempt < BUNKER_MAX_ATTEMPTS) {
    return withPickup(
      { ...next, bunkerAttempt: state.bunkerAttempt + 1 },
      { event: 'escape-wrong-1', tier: 'escape', distance: 0, message: 'Still in the bunker. One more escape attempt.' },
    );
  }
  return withPickup(
    { ...next, lie: 'fairway', bunkerAttempt: 0 },
    {
      event: 'escape-wrong-2',
      tier: 'escape',
      distance: 0,
      message: `Ball dropped out of the bunker. ${state.remaining} yds to pin, Fairway.`,
    },
  );
}

export type SubmitResult = { ok: true; state: GameState } | { ok: false; reason: 'empty' | 'over'; state: GameState };

export const EMPTY_ANSWER_MESSAGE = 'Type an answer first.';

/** Judge typed input against the current question and play the stroke (§5). */
export function submitAnswer(state: GameState, input: string, bank: QuestionBank = defaultBank): SubmitResult {
  const current = currentQuestion(state, bank);
  if (!current) return { ok: false, reason: 'over', state };
  if (normalise(input) === '') return { ok: false, reason: 'empty', state };
  const match = matchAnswer(current.question.answers, input);
  if (!match) return { ok: true, state: applyOutcome(state, { kind: 'wrong' }) };
  if (current.kind === 'bunker') return { ok: true, state: applyOutcome(state, { kind: 'correct', tier: 'legendary' }) };
  const q = current.question;
  return {
    ok: true,
    state: applyOutcome(state, { kind: 'correct', tier: answerTier(q, match), count: match.count ?? 0, players: q.players }),
  };
}
