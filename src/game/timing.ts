/**
 * Pure timing rules for the question clock and the reveal's lifetime (specs/M1.md §3.6, §7.5,
 * §7.9, §8.3). Plain numbers in, plain values out: the UI feeds them `performance.now()`
 * differences, Vitest feeds them literals.
 */

/** Time allowed for every question, main and bunker escape alike (§3.6). */
export const QUESTION_LIMIT_MS = 20000;
/** The reveal goes by itself this long after the landing render (§7.5). */
export const REVEAL_MS = 6000;
/** After a pause, the reveal resumes with at least this long left (§7.5, WCAG 2.2.2). */
export const REVEAL_MIN_RESUME_MS = 2000;
/** (v4.1) For the first 300 ms of a reveal every dismiss trigger is ignored (`data-armed="false"`, §7.5 Guard). */
export const REVEAL_GUARD_MS = 300;
/**
 * (M2 loop 2, critic must-fix 1) Play again ignores every activation for this long after the result appears, so
 * mashing Enter through the final shot can never wipe the scorecard.
 */
export const PLAY_AGAIN_GUARD_MS = 1000;

/** Loop-2 critic should-fix 2: a key press on Play again needs this much keyboard quiet (no keydown, repeats included) first. */
export const PLAY_AGAIN_QUIET_MS = 400;

/** One keydown seen while the result is up (or just before it): when, and whether it was an auto-repeat. */
export interface KeyDownMark {
  at: number;
  repeat: boolean;
}

/**
 * When Play again is armed: PLAY_AGAIN_GUARD_MS after the result appeared, and PLAY_AGAIN_QUIET_MS after the last
 * keydown (any key, auto-repeats included). Pure.
 */
export function playAgainArmAt(resultAt: number, lastKeyDownAt: number | null): number {
  return Math.max(resultAt + PLAY_AGAIN_GUARD_MS, lastKeyDownAt === null ? -Infinity : lastKeyDownAt + PLAY_AGAIN_QUIET_MS);
}

/**
 * Whether an activation of Play again counts (M2 loop 2 critic must-fix 1, tightened by should-fix 2). Pure.
 * - A keyboard activation (Enter or Space on the button, `keyboard: true`) is judged by the keydown that made it
 *   (`key`, the latest keydown): it must be fresh (not an auto-repeat), at or after the 1 s guard, and at least
 *   PLAY_AGAIN_QUIET_MS after the keydown before it (`prevKeyDownAt`). Mashed, held or repeating keys never restart.
 * - A pointer activation needs the button armed at `now` (guard over, and keyboard quiet since `key`).
 */
export function playAgainAllows(o: { resultAt: number; now: number; keyboard: boolean; key: KeyDownMark | null; prevKeyDownAt: number | null }): boolean {
  if (!o.keyboard) return o.now >= playAgainArmAt(o.resultAt, o.key ? o.key.at : o.prevKeyDownAt);
  if (!o.key || o.key.repeat) return false;
  return o.key.at >= playAgainArmAt(o.resultAt, o.prevKeyDownAt);
}

/** With motion on, the reveal fades out over its last 150 ms (§7.5). */
export const REVEAL_FADE_OUT_MS = 150;
/**
 * The time limit for a question (owner-confirmed 2026-12-07: 20 s for every question, bunker
 * escapes included). The one place the limit is decided, so a later rule (e.g. by lie) changes
 * only this function.
 */
export function questionLimitMs(_question?: { lie?: string; kind?: 'main' | 'bunker' }): number {
  return QUESTION_LIMIT_MS;
}

/** Warning thresholds, in ms of time left (§3.6 rule 6). */
export const WARN_10_MS = 10000;
export const WARN_5_MS = 5000;

export type TimerState = 'running' | 'warning' | 'expired';
export type TimerWarning = 10 | 5 | null;

export interface TimerView {
  /** max(0, ceil((limit − elapsed) / 1000)): `data-time-left`. */
  secondsLeft: number;
  state: TimerState;
  warning: TimerWarning;
}

/** The clock's display for an elapsed time (§8.3). `paused` is a UI state and is not computed here. */
export function timerView(limitMs: number, elapsedMs: number): TimerView {
  const left = limitMs - elapsedMs;
  const secondsLeft = Math.max(0, Math.ceil(left / 1000));
  if (left <= 0) return { secondsLeft, state: 'expired', warning: 5 };
  if (left <= WARN_5_MS) return { secondsLeft, state: 'warning', warning: 5 };
  if (left <= WARN_10_MS) return { secondsLeft, state: 'warning', warning: 10 };
  return { secondsLeft, state: 'running', warning: null };
}

/** Elapsed times of the two announcements, at 10 s and 5 s left. */
export function timerAnnouncements(limitMs: number): [number, number] {
  return [limitMs - WARN_10_MS, limitMs - WARN_5_MS];
}

/** `timer-announce` text for a warning level on shot k (§7.9), or '' when none was reached. */
export function announceText(shot: number, warning: TimerWarning): string {
  return warning === null ? '' : `Shot ${shot}: ${warning} seconds left.`;
}

/** Fraction of the limit left, 0..1, for the ring's arc. */
export function fractionLeft(limitMs: number, elapsedMs: number): number {
  return Math.min(1, Math.max(0, (limitMs - elapsedMs) / limitMs));
}

/** When the displayed whole second next changes (or the clock expires), as elapsed ms. */
export function nextTickAt(limitMs: number, elapsedMs: number): number {
  if (elapsedMs >= limitMs) return limitMs;
  return Math.min(limitMs, (Math.floor(elapsedMs / 1000) + 1) * 1000);
}

// ---------------------------------------------------------------- reveal lifetime (§7.5)

/** The reveal's countdown: time left, and when it last started running (null while paused). */
export interface RevealClock {
  leftMs: number;
  runningSince: number | null;
}

export function revealStart(now: number): RevealClock {
  return { leftMs: REVEAL_MS, runningSince: now };
}

/** Pause: the count stops (hover or focus inside the panel). */
export function revealPause(c: RevealClock, now: number): RevealClock {
  if (c.runningSince === null) return c;
  return { leftMs: c.leftMs - (now - c.runningSince), runningSince: null };
}

/** Resume: the count continues with max(left, 2000) ms. */
export function revealResume(c: RevealClock, now: number): RevealClock {
  if (c.runningSince !== null) return c;
  return { leftMs: Math.max(c.leftMs, REVEAL_MIN_RESUME_MS), runningSince: now };
}

/** Absolute removal time, or null while paused. */
export function revealDeadline(c: RevealClock): number | null {
  return c.runningSince === null ? null : c.runningSince + c.leftMs;
}

export interface RevealEvent {
  /**
   * `pause`/`resume`: the merged pause stream (hover, focus inside, hidden tab, blurred window: a pause
   * when the first reason starts, a resume when the last ends). `pin` (v4.1): a tap or click on the panel.
   */
  type: 'pause' | 'resume' | 'pin';
  /** ms after the reveal appeared. */
  at: number;
}

export interface RevealTimerOptions {
  /** (v4.1) An untimed round's reveal never goes by itself. Default true. */
  timed?: boolean;
}

/**
 * Removal time in ms after the reveal appears, given its pause/resume/pin events in order (§8.3).
 * No events → 6000. Events at or after the removal are ignored (it is gone by then). Returns
 * Infinity if it ends paused, and null (never auto-dismissed) once pinned or in an untimed round.
 */
export function revealTimer(events: readonly RevealEvent[], opts: RevealTimerOptions = {}): number | null {
  if (opts.timed === false) return null;
  let c = revealStart(0);
  for (const e of events) {
    const deadline = revealDeadline(c);
    if (deadline !== null && e.at >= deadline) break;
    if (e.type === 'pin') return null;
    c = e.type === 'pause' ? revealPause(c, e.at) : revealResume(c, e.at);
  }
  return revealDeadline(c) ?? Infinity;
}
