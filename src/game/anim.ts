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

/** (M2 §3.6) A full shot is airborne for 1200 ms; the yardage counter reaches its final value then. */
export const FLIGHT_MS = 1200;
/** (M2 §3.6) Full shots land (landing render) at 1500 ms: 1200 airborne plus a 300 ms settle. */
export const SHOT_LAND_MS = 1500;
/** (M2 §3.6) Escapes (1000 ms airborne) and putts (1100 ms roll) land at 1300 ms. */
export const SHORT_LAND_MS = 1300;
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

/**
 * Animation kind and landing time (M2 §3.6): shot 1500, escape 1300, putt 1300, every miss 1000; with
 * motion off every event lands at 0 ms (M1 §8.2).
 */
export function animationPlan(event: ShotEvent, motionOn: boolean): { kind: AnimKind; landMs: number } {
  const kind = KIND[event];
  if (!motionOn) return { kind, landMs: 0 };
  if (isMissKind(kind)) return { kind, landMs: MISS_LAND_MS };
  return { kind, landMs: kind === 'shot' ? SHOT_LAND_MS : SHORT_LAND_MS };
}

/**
 * Yardage counter at time t (M2 §3.6): round(moved × g(t)), g = 1 − (1 − min(t / F, 1))², the ball's ground
 * progress. 0 at t = 0, `moved` from t = F on, never decreasing. F = 1200 for a shot, 1000 for an escape.
 */
export function counterAt(moved: number, t: number, F = FLIGHT_MS): number {
  const u = Math.min(Math.max(t, 0) / F, 1);
  return Math.round(moved * (1 - (1 - u) ** 2));
}
