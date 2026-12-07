/** Pure timing helpers for the shot animation (specs/M1.md §8). */
import type { ShotEvent } from './engine';

export type AnimKind =
  | 'shot'
  | 'escape'
  | 'putt'
  | 'miss-rough'
  | 'miss-water'
  | 'miss-bunker'
  | 'miss-putt'
  | 'escape-miss';

/** Flight phase of shots, escapes and putts; the counter reaches its final value here. */
export const FLIGHT_MS = 1100;
/** Shots, escapes and putts land (settle bounce done) at this time. */
export const SHOT_LAND_MS = 1300;
/** Miss effects land at this time. */
export const MISS_LAND_MS = 1000;
/** Reveal fade-in after landing. */
export const REVEAL_FADE_MS = 200;

const KIND: Record<ShotEvent, AnimKind> = {
  'full-shot': 'shot',
  putt: 'putt',
  escape: 'escape',
  'wrong-rough': 'miss-rough',
  'wrong-water': 'miss-water',
  'wrong-bunker': 'miss-bunker',
  'wrong-putt': 'miss-putt',
  'escape-wrong-1': 'escape-miss',
  'escape-wrong-2': 'escape-miss',
};

export function animKind(event: ShotEvent): AnimKind {
  return KIND[event];
}

export function isMissKind(kind: AnimKind): boolean {
  return kind !== 'shot' && kind !== 'escape' && kind !== 'putt';
}

/** Animation kind and landing time; with motion off every event lands at 0 ms (§8.2, §8.3). */
export function animationPlan(event: ShotEvent, motionOn: boolean): { kind: AnimKind; landMs: number } {
  const kind = KIND[event];
  if (!motionOn) return { kind, landMs: 0 };
  return { kind, landMs: isMissKind(kind) ? MISS_LAND_MS : SHOT_LAND_MS };
}

/** Yardage counter at time t: round(moved × (1 − (1 − min(t/1100, 1))³)); never goes down. */
export function counterAt(moved: number, t: number): number {
  const p = Math.min(Math.max(t, 0) / FLIGHT_MS, 1);
  return Math.round(moved * (1 - (1 - p) ** 3));
}
