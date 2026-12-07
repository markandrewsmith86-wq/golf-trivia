/**
 * The play session's state machine (specs/M1.md §3.6, §7.5, §8): engine state, flight phase,
 * question clock and reveal lifetime. Pure: every time-dependent action carries `now`
 * (a `performance.now()` reading taken by the caller), so Vitest drives it with plain numbers
 * and Playwright's `page.clock` drives the app through the same code.
 */
import { animationPlan, type AnimKind } from '../game/anim';
import { initialState, isOver, restart, submitAnswer, timeoutAnswer, type GameState } from '../game/engine';
import {
  questionLimitMs,
  announceText,

  revealDeadline,
  revealPause,
  revealResume,
  revealStart,
  timerView,
  type RevealClock,
  type TimerWarning,
} from '../game/timing';

/** The limit of the question being played (engine state) or shown (§3.6), from the one pure helper. */
const limitOf = (g: GameState) => questionLimitMs({ lie: g.lie });

export type Phase = 'idle' | 'flying' | 'landed';

export interface UiState {
  screen: 'start' | 'play';
  /** The engine's state: updated the moment an answer is judged (§8.1 step 1). */
  game: GameState;
  /** What the screen shows: the previous state until the ball lands. */
  shown: GameState;
  phase: Phase;
  animKind?: AnimKind;
  /** Bumped on every stroke, to key the flight timer and the reveal. */
  flightId: number;
  input: string;
  /** True after an empty submit, until the next non-empty submit (§5). */
  emptyError: boolean;
  /** The reveal's countdown while it is up (landing → dismissal), else null (§7.5). */
  reveal: RevealClock | null;
  /** Pause causes: a mouse/pen pointer over the panel, focus inside it. */
  revealHover: boolean;
  revealFocus: boolean;
  /** When the current question's clock started (performance.now), or null when it is not running. */
  clockStart: number | null;
  /** Time left when the last question's clock stopped (frozen display, announcement), until a question is shown. */
  stoppedLeftMs: number | null;
  /** Shot number k of that question. */
  stoppedShot: number;
  /** Bumped when focus should go to the input (or Play again at hole end). */
  focusTick: number;
}

export type Action =
  | { type: 'start'; timed: boolean; now: number }
  | { type: 'reset'; now: number }
  | { type: 'input'; value: string }
  | { type: 'submit'; motionOn: boolean; now: number }
  | { type: 'timeout'; motionOn: boolean; now: number }
  | { type: 'land'; flightId: number; now: number }
  | { type: 'dismiss'; now: number; focus: boolean }
  | { type: 'revealExpire'; now: number }
  | { type: 'revealHover'; on: boolean; now: number }
  | { type: 'revealFocus'; on: boolean; now: number };

export function freshSession(screen: UiState['screen'], game: GameState, now: number, focusTick = 0, flightId = 0): UiState {
  return {
    screen,
    game,
    shown: game,
    phase: 'idle',
    flightId,
    input: '',
    emptyError: false,
    reveal: null,
    revealHover: false,
    revealFocus: false,
    // The clock starts when the question is shown with the input ready: Tee off and Play again.
    clockStart: screen === 'play' && game.timed && !isOver(game) ? now : null,
    stoppedLeftMs: null,
    stoppedShot: 0,
    focusTick,
  };
}

export function initialSession(): UiState {
  return freshSession('start', initialState(), 0);
}

/** The running question's limit in ms. */
export function sessionLimitMs(ui: UiState): number {
  return limitOf(ui.game);
}

/** Elapsed time on the running question clock, or null. */
export function clockElapsed(ui: UiState, now: number): number | null {
  return ui.clockStart === null ? null : now - ui.clockStart;
}

/** Stop the running clock at a stroke (submit or timeout) and remember what it showed. */
function stopClock(ui: UiState, now: number, timedOut: boolean): Pick<UiState, 'clockStart' | 'stoppedLeftMs' | 'stoppedShot'> {
  if (ui.clockStart === null) return { clockStart: null, stoppedLeftMs: null, stoppedShot: 0 };
  const left = timedOut ? 0 : Math.max(0, limitOf(ui.game) - (now - ui.clockStart));
  return { clockStart: null, stoppedLeftMs: left, stoppedShot: ui.game.strokes + 1 };
}

/** Start a stroke's flight, or land at once with motion off (§8.1, §8.2). */
function play(ui: UiState, next: GameState, motionOn: boolean, now: number, timedOut: boolean, input: string): UiState {
  const plan = animationPlan(next.lastShot!.event, motionOn);
  const base: UiState = {
    ...ui,
    ...stopClock(ui, now, timedOut),
    game: next,
    input,
    emptyError: false,
    animKind: plan.kind,
    flightId: ui.flightId + 1,
    reveal: null,
  };
  if (plan.landMs === 0) return land(base, now);
  return { ...base, phase: 'flying' };
}

/** The landing render (§8.1 step 3): the judged state, the reveal and its 6 s countdown, or the finished screen. */
function land(ui: UiState, now: number): UiState {
  const over = isOver(ui.game);
  return {
    ...ui,
    shown: ui.game,
    phase: 'landed',
    input: '',
    reveal: over ? null : revealStart(now),
    revealHover: false,
    revealFocus: false,
    focusTick: ui.focusTick + 1,
  };
}

/** The reveal goes; the next question is shown and its clock starts (§8.1 step 5). */
function dismiss(ui: UiState, now: number, focus: boolean): UiState {
  if (!ui.reveal) return ui;
  const showQuestion = !isOver(ui.shown);
  return {
    ...ui,
    reveal: null,
    revealHover: false,
    revealFocus: false,
    clockStart: showQuestion && ui.shown.timed ? now : null,
    stoppedLeftMs: null,
    focusTick: focus ? ui.focusTick + 1 : ui.focusTick,
  };
}

function setPause(ui: UiState, hover: boolean, focus: boolean, now: number): UiState {
  if (!ui.reveal) return ui;
  const wasPaused = ui.revealHover || ui.revealFocus;
  const paused = hover || focus;
  let reveal = ui.reveal;
  if (paused && !wasPaused) reveal = revealPause(reveal, now);
  if (!paused && wasPaused) reveal = revealResume(reveal, now);
  return { ...ui, reveal, revealHover: hover, revealFocus: focus };
}

function timeout(ui: UiState, motionOn: boolean, now: number): UiState {
  if (ui.screen !== 'play' || ui.phase === 'flying' || ui.clockStart === null) return ui;
  if (now - ui.clockStart < limitOf(ui.game)) return ui; // a stale or early check
  const r = timeoutAnswer(ui.game);
  if (!r.ok) return ui;
  // Typed but unsubmitted text is discarded, never auto-submitted (§3.6 rule 3).
  return play(ui, r.state, motionOn, now, true, '');
}

export function reducer(ui: UiState, action: Action): UiState {
  switch (action.type) {
    case 'start':
      return freshSession('play', initialState({ timed: action.timed }), action.now, ui.focusTick + 1);
    case 'reset':
      return freshSession('play', restart(ui.game), action.now, ui.focusTick + 1, ui.flightId + 1);
    case 'input':
      if (ui.phase === 'flying') return ui;
      return { ...ui, input: action.value };
    case 'submit': {
      if (ui.phase === 'flying') return ui; // input lock (§8.1)
      if (ui.reveal) return dismiss(ui, action.now, true); // Enter/Hit only dismisses (§7.5 trigger 6)
      // At 20000 ms the timeout wins, even if the timer callback has not run yet (§3.6 rule 3).
      const elapsed = clockElapsed(ui, action.now);
      if (elapsed !== null && elapsed >= limitOf(ui.game)) return timeout(ui, action.motionOn, action.now);
      const r = submitAnswer(ui.game, ui.input);
      if (!r.ok) return r.reason === 'empty' ? { ...ui, emptyError: true } : ui; // the clock keeps running (§5)
      return play(ui, r.state, action.motionOn, action.now, false, ui.input);
    }
    case 'timeout':
      return timeout(ui, action.motionOn, action.now);
    case 'land':
      if (ui.phase !== 'flying' || action.flightId !== ui.flightId) return ui;
      return land(ui, action.now);
    case 'dismiss':
      return dismiss(ui, action.now, action.focus);
    case 'revealExpire': {
      if (!ui.reveal) return ui;
      const deadline = revealDeadline(ui.reveal);
      if (deadline === null || action.now < deadline) return ui;
      return dismiss(ui, action.now, true);
    }
    case 'revealHover':
      return setPause(ui, action.on, ui.revealFocus, action.now);
    case 'revealFocus':
      return setPause(ui, ui.revealHover, action.on, action.now);
  }
}

// ---------------------------------------------------------------- what the timer shows (§7.9)

export type TimerUiState = 'running' | 'paused' | 'warning' | 'expired';

export interface TimerDisplay {
  /** The limit in ms (`data-time-limit` = limitMs / 1000). */
  limitMs: number;
  secondsLeft: number;
  state: TimerUiState;
  warning: TimerWarning;
  /** Arc fraction 0..1 (stepped to whole seconds; the component drains it smoothly with motion on). */
  fraction: number;
  /** `timer-announce` text. */
  announce: string;
  /** `timer-warning` text on the kicker row, or null. */
  warningText: string | null;
}

/** The question timer's display, or null when there is none (untimed round, start screen, hole over). */
export function timerDisplay(ui: UiState, now: number): TimerDisplay | null {
  if (ui.screen !== 'play' || !ui.shown.timed || isOver(ui.shown)) return null;
  const announceStopped =
    ui.stoppedLeftMs === null ? '' : announceText(ui.stoppedShot, timerView(limitOf(ui.shown), limitOf(ui.shown) - ui.stoppedLeftMs).warning);
  if (ui.phase === 'flying') {
    const left = ui.stoppedLeftMs ?? limitOf(ui.shown);
    const v = timerView(limitOf(ui.shown), limitOf(ui.shown) - left);
    if (left <= 0) return { limitMs: limitOf(ui.shown), secondsLeft: 0, state: 'expired', warning: 5, fraction: 0, announce: announceStopped, warningText: null };
    return { limitMs: limitOf(ui.shown), secondsLeft: v.secondsLeft, state: 'paused', warning: null, fraction: left / limitOf(ui.shown), announce: announceStopped, warningText: null };
  }
  const elapsed = clockElapsed(ui, now);
  if (ui.reveal || elapsed === null) {
    // While a reveal is up the next question's full limit shows, paused (§7.9).
    return { limitMs: limitOf(ui.shown), secondsLeft: limitOf(ui.shown) / 1000, state: 'paused', warning: null, fraction: 1, announce: announceStopped, warningText: null };
  }
  const v = timerView(limitOf(ui.shown), elapsed);
  return {
    limitMs: limitOf(ui.shown),
    secondsLeft: v.secondsLeft,
    state: v.state,
    warning: v.warning,
    fraction: v.state === 'expired' ? 0 : Math.min(1, (v.secondsLeft * 1000) / limitOf(ui.shown)),
    announce: announceText(ui.shown.strokes + 1, v.warning),
    warningText: v.state === 'warning' ? `${v.warning} s left` : null,
  };
}


