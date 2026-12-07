/** Pure display helpers for the status row, reveal and result sheet (specs/M1.md §7.3, §7.5, §7.6). */
import { currentClub, isOver, lieStatus, type GameState, type ShotResult } from './engine';
import { fixture } from './questions';
import { CLUB_NAME, TIER_NAME } from './rules';
import type { TierId } from './types';

/** Share of players as a one-decimal percentage, rounded half up in integers: 26 of 1000 → "2.6%". */
export function pct(count: number, players: number): string {
  const tenths = Math.floor((count * 1000 + Math.floor(players / 2)) / players);
  return `${Math.floor(tenths / 10)}.${tenths % 10}%`;
}

/** X in "Better than X% of players": floor(100 × players with a strictly higher score / total). */
export function percentile(score: number, sample: Record<string, number> = fixture.sampleScores): number {
  let total = 0;
  let worse = 0;
  for (const [k, n] of Object.entries(sample)) {
    total += n;
    if (Number(k) > score) worse += n;
  }
  return total === 0 ? 0 : Math.floor((100 * worse) / total);
}

export const SAMPLE_NOTE = 'Sample data: 1,000 practice players (M1)';

/** `answer-tally` text (§7.6): "{N} of {M} correct". */
export function tallyText(correct: number, answered: number): string {
  return `${correct} of ${answered} correct`;
}

/** `result-note` (§7.6): only when every answer was right (N = M ≥ 1). */
export function resultNote(correct: number, answered: number, score: number): string | null {
  if (answered < 1 || correct !== answered) return null;
  return score <= 4 ? 'Every answer right.' : 'Every answer right. Rarer picks fly further.';
}

// ---------------------------------------------------------------- status row (§7.3)

export type StatusId = 'distance-to-pin' | 'lie' | 'club' | 'stroke-count' | 'penalty-count';

export interface StatusItem {
  id: StatusId;
  text: string;
  hidden: boolean;
  /** The item's data attribute (data-yards, data-lie, data-club, data-strokes, data-penalties). */
  data: string;
}

/** The five status items, in order, with their text and hidden flag (AC34). */
export function statusItems(state: GameState): StatusItem[] {
  const over = isOver(state);
  const yards = state.holed ? 0 : state.remaining;
  const club = currentClub(state);
  const lie = lieStatus(state);
  let clubText = 'No club';
  if (club !== 'none') {
    clubText = CLUB_NAME[club];
    if (state.lie === 'rough') clubText = `${clubText} at 70%`;
  }
  const p = state.penalties;
  return [
    { id: 'distance-to-pin', text: `${yards} yds to pin`, hidden: over, data: String(yards) },
    { id: 'lie', text: lie.text, hidden: false, data: lie.id },
    { id: 'club', text: clubText, hidden: over, data: club },
    { id: 'stroke-count', text: `Strokes ${state.strokes}`, hidden: false, data: String(state.strokes) },
    { id: 'penalty-count', text: p === 1 ? '1 penalty' : `${p} penalties`, hidden: p === 0, data: String(p) },
  ];
}

/** Texts of the visible status items, in order. */
export function visibleStatus(state: GameState): string[] {
  return statusItems(state)
    .filter((i) => !i.hidden)
    .map((i) => i.text);
}

// ---------------------------------------------------------------- kicker (§7.2)

export function kickerText(state: GameState): string {
  if (state.lie === 'bunker') return 'Bunker escape';
  return state.strokes === 0 ? 'Shot 1 · Rarer answers fly further' : `Shot ${state.strokes + 1}`;
}

// ---------------------------------------------------------------- reveal (§7.5)

export const FRAMING: Record<TierId, string> = {
  legendary: 'Under 1% found this. Full power.',
  rare: 'A rare find: 85% of the club.',
  uncommon: 'Off the beaten track: 65% of the club.',
  common: 'Solid answer: 45% of the club.',
  popular: 'Safe and correct: 30% of the club.',
};

const HAZARD_TEXT: Partial<Record<ShotResult['event'], string>> = {
  'wrong-rough': 'Gorse rough: next shot at 70%',
  'wrong-water': 'Heron Creek: +1 penalty stroke',
  'wrong-bunker': 'Bunker: escape question next',
  'wrong-putt': 'Missed putt',
  'escape-wrong-1': 'Still in the bunker',
  'escape-wrong-2': 'Dropped out of the bunker',
};

export interface RevealCopy {
  size: 'hero' | 'card';
  holeOut: boolean;
  correct: boolean;
  /** `data-tier` (a tier id, 'miss' or 'escape'). */
  tier: ShotResult['tier'];
  /** Colour class of the title: a tier id, 'holed', 'miss' or 'escape'. */
  tone: string;
  title: string;
  answer: string;
  yards?: string;
  share?: string;
  note?: string;
  hazard?: string;
  fact?: string;
}

/** Hole-out title by score: 3 Birdie!, 4 Par!, 5–9 Holed! (§7.5). */
export function holeOutTitle(score: number): string {
  if (score <= 3) return 'Birdie!';
  if (score === 4) return 'Par!';
  return 'Holed!';
}

/**
 * Reveal content for a landed stroke (§7.5). `state` is the state after the stroke; it gives
 * the score on a hole-out.
 */
export function revealCopy(shot: ShotResult, state: GameState): RevealCopy {
  const answer = `“${shot.answer}”`;
  const base = { tier: shot.tier, correct: shot.correct, answer };
  const hazard = HAZARD_TEXT[shot.event];
  if (hazard) return { ...base, size: 'card', holeOut: false, tone: 'miss', title: 'Not accepted', hazard };
  if (shot.event === 'escape') {
    return { ...base, size: 'card', holeOut: false, tone: 'escape', title: 'Escaped', yards: `+${shot.moved} yds`, note: 'Back in play.' };
  }
  const tier = shot.tier as TierId;
  const share = shot.count !== undefined && shot.players ? `${pct(shot.count, shot.players)} of players gave this answer` : undefined;
  const extras = { ...(share ? { share } : {}), ...(shot.fact ? { fact: shot.fact } : {}) };
  if (shot.event === 'putt') {
    return {
      ...base,
      ...extras,
      size: 'hero',
      holeOut: true,
      tone: 'holed',
      title: holeOutTitle(state.strokes),
      yards: `Putt ${shot.moved} yds`,
      note: `${TIER_NAME[tier]} answer, holed in ${state.strokes}.`,
    };
  }
  return {
    ...base,
    ...extras,
    size: tier === 'legendary' || tier === 'rare' ? 'hero' : 'card',
    holeOut: false,
    tone: tier,
    title: TIER_NAME[tier],
    yards: `+${shot.moved} yds`,
    note: FRAMING[tier],
  };
}
