/** Pure display helpers for the reveal card and result panel (specs/M1.md §7.5, §7.6). */
import type { ShotResult } from './engine';
import { fixture } from './questions';
import { TIER_NAME } from './rules';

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

export function tallyText(correct: number, answered: number): string {
  return `${correct} of ${answered} answered correctly`;
}

export interface RevealContent {
  title: string;
  /** Tier class for colour: a tier id, 'miss' or 'escape'. */
  tone: string;
  answer: string;
  counter: string;
  share?: string;
  hazard?: string;
  fact?: string;
}

const HAZARD_TEXT: Partial<Record<ShotResult['event'], string>> = {
  'wrong-rough': 'Gorse rough: next shot at 70%',
  'wrong-water': 'Heron Creek: +1 penalty stroke',
  'wrong-bunker': 'Bunker: escape question next',
  'wrong-putt': 'Missed putt',
  'escape-wrong-1': 'Still in the bunker',
  'escape-wrong-2': 'Dropped out of the bunker',
};

/** Reveal-card content for a landed stroke (§7.5). */
export function revealFor(shot: ShotResult): RevealContent {
  const quoted = `“${shot.answer}”`;
  const hazard = HAZARD_TEXT[shot.event];
  if (hazard) return { title: 'Not accepted', tone: 'miss', answer: quoted, counter: '+0 yds', hazard };
  if (shot.event === 'escape') return { title: 'Escaped', tone: 'escape', answer: quoted, counter: `+${shot.moved} yds` };
  const tier = shot.tier as keyof typeof TIER_NAME;
  return {
    title: TIER_NAME[tier],
    tone: tier,
    answer: quoted,
    counter: shot.event === 'putt' ? 'Holed!' : `+${shot.moved} yds`,
    share:
      shot.count !== undefined && shot.players ? `${pct(shot.count, shot.players)} of players gave this answer` : undefined,
    fact: shot.fact,
  };
}
