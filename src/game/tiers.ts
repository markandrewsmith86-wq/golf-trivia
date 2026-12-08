/** Rarity tiers (specs/M1.md §3.1). Shared by the rules and the weather table; re-exported by rules.ts. */
import type { TierId } from './types';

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
