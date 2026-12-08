/**
 * Designed daily weather (specs/M2.md §2). Pure data and pure helpers.
 *
 * THE ONE PLACE the wind's effect on distance is decided: `WIND_PCT` below. The fixture
 * (`fixtures/m2-weather.json`) only lists which weathers exist, their authoring mph (never shown) and the default;
 * it can never change a distance. Owner questions on wind severity, tailwinds and the default
 * weather are open (spec §12): a change to the numbers is a change to this table only, and the
 * Vitest fairness checks (AC5–AC11, AC15) re-derive every guarantee from it.
 */
import fixtureJson from './fixtures/m2-weather.json';
import type { TierId } from './types';

export type WindStrength = 'calm' | 'breeze' | 'strong';
export type WindDirection = 'head' | 'tail';

export interface Weather {
  id: string;
  strength: WindStrength;
  /** Null exactly when strength is 'calm'. */
  direction: WindDirection | null;
  /** Authoring data only (calm 0–6, breeze 7–17, strong 18–30): never rendered (owner rule §12.1), never used for distance. */
  mph: number;
}

export interface WeatherFixture {
  fixture: boolean;
  _note: string;
  default: string;
  weather: Weather[];
}

/** §2.2 weather factor, percent, by strength, direction and rarity tier. Calm is 100 everywhere. */
export const WIND_PCT: {
  calm: Record<TierId, number>;
  breeze: Record<WindDirection, Record<TierId, number>>;
  strong: Record<WindDirection, Record<TierId, number>>;
} = {
  calm: { legendary: 100, rare: 100, uncommon: 100, common: 100, popular: 100 },
  breeze: {
    head: { legendary: 99, rare: 98, uncommon: 96, common: 94, popular: 91 },
    tail: { legendary: 105, rare: 104, uncommon: 103, common: 102, popular: 101 },
  },
  strong: {
    head: { legendary: 98, rare: 97, uncommon: 94, common: 90, popular: 82 },
    tail: { legendary: 110, rare: 108, uncommon: 106, common: 104, popular: 103 },
  },
};

export const weatherFixture = fixtureJson as WeatherFixture;

/** Every weather of the fixture, in file order. */
export const WEATHERS: readonly Weather[] = weatherFixture.weather;

export function weatherById(id: string): Weather | undefined {
  return WEATHERS.find((w) => w.id === id);
}

/** The engine's default weather: calm (so calm reproduces M1 exactly, §2.7). */
export const CALM: Weather = weatherById('calm')!;

/** The app's default: the fixture's `default` (§2.7, §12 Q3). */
export const DEFAULT_WEATHER: Weather = weatherById(weatherFixture.default)!;

/** Weather factor in percent for a tier (§2.2). */
export function windPct(weather: Pick<Weather, 'strength' | 'direction'>, tier: TierId): number {
  if (weather.strength === 'calm' || weather.direction === null) return WIND_PCT.calm[tier];
  return WIND_PCT[weather.strength][weather.direction][tier];
}

/**
 * The day's weather from the URL's search string (§2.7): `?weather=<fixture id>`, else the fixture's
 * default. An unknown, non-empty id logs one console.warn. Pure apart from that warning.
 */
export function selectWeather(search: string): Weather {
  const id = new URLSearchParams(search).get('weather');
  if (id) {
    const w = weatherById(id);
    if (w) return w;
    console.warn(`Unknown weather "${id}"; using "${DEFAULT_WEATHER.id}".`);
  }
  return DEFAULT_WEATHER;
}

// ---------------------------------------------------------------- copy (§2.8, owner rule §12.1)

/**
 * `weather-title`, in the owner's words (M2 §12.1 item 4, loop-2 critic must-fix 3): `Calm`, `Breeze`,
 * `Strong headwind`, `Breeze behind`, `Strong tailwind`. Words only: never a speed, unit or percentage, on the
 * card, the plate or the screen-reader text. The fixture's mph stays as authoring data and is never rendered.
 */
export function weatherTitle(w: Pick<Weather, 'strength' | 'direction'>): string {
  if (w.strength === 'calm' || !w.direction) return 'Calm';
  if (w.strength === 'breeze') return w.direction === 'head' ? 'Breeze' : 'Breeze behind';
  return w.direction === 'head' ? 'Strong headwind' : 'Strong tailwind';
}

/**
 * `weather-effect`: one sentence in words per direction (loop-2 critic must-fix 2). No numbers: the effect a
 * player sees in yards is the per-shot "headwind cost N yds" in the shot result and the reveal.
 */
export function weatherEffect(w: Pick<Weather, 'strength' | 'direction'>): string {
  if (w.strength === 'calm' || !w.direction) return 'No wind today. Every shot flies its full distance.';
  return w.direction === 'head'
    ? 'Into the wind, common answers lose the most and rare answers punch through.'
    : 'With the wind behind you, rare answers gain the most.';
}

/** The play plate's screen-reader text (§2.8): `Weather: {title, lower case after the first word}. {effect}`. */
export function weatherPlateText(w: Pick<Weather, 'strength' | 'direction'>): string {
  let effect = 'No effect on distance.';
  if (w.direction === 'head') effect = 'Common answers lose the most distance.';
  if (w.direction === 'tail') effect = 'Rare answers gain the most distance.';
  return `Weather: ${weatherTitle(w).toLowerCase()}. ${effect}`;
}

/** `How it works`'s wind sentence (§2.8). */
export const WIND_HOW =
  'Wind changes how far shots fly: into the wind, common answers lose the most and rare answers punch through.';

/** Pennant state on the pin (§2.8): hangs in calm, about 45° in a breeze, flat in a strong wind. */
export function pennantFor(w: Weather): 'hang' | 'half' | 'flat' {
  return w.strength === 'calm' ? 'hang' : w.strength === 'breeze' ? 'half' : 'flat';
}

/** Ball apex factor (§2.8, §3.6): balloons into the wind, bores with it. */
export function apexFactor(w: Weather): number {
  if (w.direction === 'head') return 1.15;
  if (w.direction === 'tail') return 0.9;
  return 1;
}
