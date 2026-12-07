/**
 * Pure, deterministic M1 rules (specs/M1.md §1–§4). Integer arithmetic only.
 */
import type { ClubId, Hazard, Lie, TierId } from './types';

export const HOLE = {
  course: 'Gorsemoor Links',
  number: 1,
  name: 'The Creek',
  par: 4,
  yardage: 440,
} as const;

/** The hole is picked up at this many strokes (§3.5). */
export const PICKUP_STROKES = 9;
/** Full shots stop this far from the pin at the closest (§3.2). */
export const PIN_HIGH_YARDS = 3;
/** A correct bunker escape moves the ball this far (§3.4). */
export const BUNKER_ESCAPE_YARDS = 50;
/** Escape attempts per bunker visit before a free drop (§3.4). */
export const BUNKER_MAX_ATTEMPTS = 2;
/** Remaining yardage at or under which the ball is on the green. */
export const GREEN_YARDS = 30;

export const TIERS: readonly TierId[] = ['legendary', 'rare', 'uncommon', 'common', 'popular'];

export const TIER_PCT: Record<TierId, number> = {
  legendary: 100,
  rare: 85,
  uncommon: 65,
  common: 45,
  popular: 30,
};

export const TIER_NAME: Record<TierId, string> = {
  legendary: 'Legendary',
  rare: 'Rare',
  uncommon: 'Uncommon',
  common: 'Common',
  popular: 'Popular',
};

/** Rarity tier for an answer given by `count` of `players` players (§3.1). */
export function tierFor(count: number, players: number): TierId {
  const c100 = 100 * count;
  if (c100 < players) return 'legendary';
  if (c100 < 5 * players) return 'rare';
  if (c100 < 20 * players) return 'uncommon';
  if (c100 <= 40 * players) return 'common';
  return 'popular';
}

export const CLUB_MAX: Record<Exclude<ClubId, 'putter'>, number> = {
  driver: 280,
  iron: 180,
  wedge: 100,
};

export const CLUB_NAME: Record<ClubId, string> = {
  driver: 'Driver',
  iron: 'Iron',
  wedge: 'Wedge',
  putter: 'Putter',
};

/**
 * Shortest club whose Popular shot still reaches the green, else Driver (§2):
 * Putter ≤ 30, Wedge 31–60, Iron 61–84, Driver ≥ 85.
 */
export function clubFor(remaining: number): ClubId {
  if (remaining <= GREEN_YARDS) return 'putter';
  if (remaining <= GREEN_YARDS + 30) return 'wedge'; // Wedge × 30% = 30
  if (remaining <= GREEN_YARDS + 54) return 'iron'; // Iron × 30% = 54
  return 'driver';
}

/** 70 from the rough, otherwise 100 (§3.2). */
export function lieFactor(lie: Lie): number {
  return lie === 'rough' ? 70 : 100;
}

/** Shot distance in yards, rounded half up with integers only (§3.2). */
export function shotDistance(clubMax: number, tier: TierId, lie: Lie): number {
  return Math.floor((clubMax * TIER_PCT[tier] * lieFactor(lie) + 5000) / 10000);
}

/** Where the ball lands: never past or in the hole on a full shot (§3.2). */
export function land(remaining: number, distance: number): number {
  return Math.max(remaining - distance, PIN_HIGH_YARDS);
}

/** Lie after any move of the ball (shot, water drop, bunker exit) (§1.2). */
export function lieAfterMove(remaining: number): Lie {
  return remaining <= GREEN_YARDS ? 'green' : 'fairway';
}

/** Hazard triggered by a wrong answer at this remaining yardage (§1.1). */
export function hazardAt(remaining: number): Hazard {
  if (remaining > 340) return 'rough';
  if (remaining > 200) return 'water';
  if (remaining > GREEN_YARDS) return 'bunker';
  return 'none';
}

export interface ScoreResult {
  /** Score relative to par as a number, e.g. -1, 0, 4. */
  vsPar: number;
  /** Display form: "-1", "E", "+1". */
  vsParText: string;
  label: string;
}

const LABELS: Record<number, string> = {
  [-1]: 'Birdie',
  0: 'Par',
  1: 'Bogey',
  2: 'Double Bogey',
  3: 'Triple Bogey',
  4: 'Quadruple Bogey',
  5: 'Quintuple Bogey',
};

export function formatVsPar(vsPar: number): string {
  if (vsPar === 0) return 'E';
  return vsPar > 0 ? `+${vsPar}` : `-${-vsPar}`;
}

/** Score label vs par (§4). */
export function scoreFor(strokes: number, pickedUp: boolean, par: number = HOLE.par): ScoreResult {
  const vsPar = strokes - par;
  const label = pickedUp ? 'Picked up' : (LABELS[vsPar] ?? (vsPar < 0 ? 'Under par' : `${formatVsPar(vsPar)} over par`));
  return { vsPar, vsParText: formatVsPar(vsPar), label };
}

export const LIE_NAME: Record<Lie, string> = {
  tee: 'Tee',
  fairway: 'Fairway',
  rough: 'Rough',
  bunker: 'Bunker',
  green: 'Green',
};
