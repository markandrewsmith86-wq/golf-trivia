/**
 * The play session's state machine (specs/M1.md §3.6, §7.5, §8): engine state, flight phase,
 * question clock and reveal lifetime. Pure: every time-dependent action carries `now`
 * (a `performance.now()` reading taken by the caller), so Vitest drives it with plain numbers
 * and Playwright's `page.clock` drives the app through the same code.
 */
import { animationPlan, type AnimKind } from '../game/anim';
import { lastShotText } from '../game/display';
import { initialState, isOver, restart, submitAnswer, timeoutAnswer, type GameState } from '../game/engine';
import { CALM, type Weather } from '../game/weather';
import {
  questionLimitMs,
  announceText,
  REVEAL_GUARD_MS,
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
  /** (v4.1) When the reveal appeared (landing render, performance.now), for the 300 ms guard; null with no reveal. */
  revealAt: number | null;
  /** (v4.1) `data-armed`: false for the first 300 ms of a reveal (§7.5 Guard). */
  revealArmed: boolean;
  /** (v4.1) Text was typed during the guard: the reveal goes as soon as it is armed. */
  revealQueued: boolean;
  /** (v4.1) Pinned by a tap or click on the panel (timed rounds): the countdown stops for good. */
  revealPinned: boolean;
  /** (v4.1) Page-level pause causes, tracked all the time: `document.hidden`, and window blur → focus. */
  pageHidden: boolean;
  windowBlurred: boolean;
  /** (v4.1) `last-shot` shows: set when a correct full shot's reveal is dismissed, cleared at the next stroke. */
  lastShotShown: boolean;
  /** When the current question's clock started (performance.now), or null when it is not running. */
  clockStart: number | null;
  /** Time left when the last question's clock stopped (frozen display, announcement), until a question is shown. */
  stoppedLeftMs: number | null;
  /** Shot number k of that question. */
  stoppedShot: number;
  /** Bumped when focus should go to the input (or Play again at hole end). */
  focusTick: number;
  /** (M2 §3.6) When the current flight started (the submit render), performance.now; null when not flying. */
  flightAt: number | null;
  /** (M2 §3.5) When the shown state landed (the landing render), for the end-of-hole shot. */
  landedAt: number | null;
  /**
   * (M2 §5 C4) `question-announce` holds the shown prompt: set in the render where the question appears while
   * focus already is (and stays) in the input; cleared at the next submit or timeout, Tee off and Play again.
   */
  announce: boolean;
}

export type Action =
  | { type: 'start'; timed: boolean; now: number; weather?: Weather }
  | { type: 'reset'; now: number }
  | { type: 'input'; value: string }
  | { type: 'submit'; motionOn: boolean; now: number }
  | { type: 'timeout'; motionOn: boolean; now: number }
  | { type: 'land'; flightId: number; now: number }
  /**
   * A dismiss trigger (§7.5). `text` (v4.1): typing or a text event (triggers 2 and 2b), which during the
   * 300 ms guard is kept (the text lands natively) and dismisses when the guard ends; every other trigger
   * is ignored during the guard.
   */
  | { type: 'dismiss'; now: number; focus: boolean; text?: boolean; announce?: boolean }
  | { type: 'arm'; now: number }
  | { type: 'pin'; now: number }
  | { type: 'page'; now: number; hidden?: boolean; blurred?: boolean }
  | { type: 'revealExpire'; now: number; announce?: boolean }
  | { type: 'revealHover'; on: boolean; now: number }
  | { type: 'revealFocus'; on: boolean; now: number };

/** Page-level state carried from one session to the next (Tee off, Play again). */
type PageState = Pick<UiState, 'pageHidden' | 'windowBlurred'>;

export function freshSession(
  screen: UiState['screen'],
  game: GameState,
  now: number,
  focusTick = 0,
  flightId = 0,
  page: PageState = { pageHidden: false, windowBlurred: false },
): UiState {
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
    revealAt: null,
    revealArmed: false,
    revealQueued: false,
    revealPinned: false,
    pageHidden: page.pageHidden,
    windowBlurred: page.windowBlurred,
    lastShotShown: false,
    // The clock starts when the question is shown with the input ready: Tee off and Play again.
    clockStart: screen === 'play' && game.timed && !isOver(game) ? now : null,
    stoppedLeftMs: null,
    stoppedShot: 0,
    focusTick,
    flightAt: null,
    landedAt: screen === 'play' ? now : null,
    announce: false,
  };
}

export function initialSession(): UiState {
  return freshSession('start', initialState(), 0);
}

/** The running question's limit in ms. */
export function sessionLimitMs(ui: UiState): number {
  return limitOf(ui.game);
}

/** (v4.1) Whether any pause reason holds for the reveal (§7.5 Pause), or it is pinned. */
export function revealHeld(ui: Pick<UiState, 'revealHover' | 'revealFocus' | 'pageHidden' | 'windowBlurred' | 'revealPinned'>): boolean {
  return ui.revealHover || ui.revealFocus || ui.pageHidden || ui.windowBlurred || ui.revealPinned;
}

/**
 * When the reveal goes by itself (absolute performance.now), or null: no reveal, paused, pinned, or an
 * untimed round, whose reveal never auto-dismisses (v4.1).
 */
export function revealDeadlineOf(ui: UiState): number | null {
  if (!ui.reveal || ui.phase === 'flying' || !ui.shown.timed || ui.revealPinned) return null;
  return revealDeadline(ui.reveal);
}

/** (v4.1) When the 300 ms guard ends (absolute), or null when there is no unarmed reveal. */
export function revealArmAt(ui: UiState): number | null {
  if (!ui.reveal || ui.phase === 'flying' || ui.revealArmed || ui.revealAt === null) return null;
  return ui.revealAt + REVEAL_GUARD_MS;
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
    revealAt: null,
    revealArmed: false,
    revealQueued: false,
    revealPinned: false,
    lastShotShown: false,
    announce: false,
    flightAt: now,
  };
  if (plan.landMs === 0) return land(base, now);
  return { ...base, phase: 'flying' };
}

/** The landing render (§8.1 step 3): the judged state, the reveal and its 6 s countdown, or the finished screen. */
function land(ui: UiState, now: number): UiState {
  const over = isOver(ui.game);
  // A reveal that appears in a hidden tab or a blurred window starts paused (v4.1).
  const held = ui.pageHidden || ui.windowBlurred;
  const clock = over ? null : held ? revealPause(revealStart(now), now) : revealStart(now);
  return {
    ...ui,
    shown: ui.game,
    phase: 'landed',
    input: '',
    reveal: clock,
    revealHover: false,
    revealFocus: false,
    revealAt: over ? null : now,
    revealArmed: false,
    revealQueued: false,
    revealPinned: false,
    focusTick: ui.focusTick + 1,
    flightAt: null,
    landedAt: now,
  };
}

/**
 * The reveal goes; the next question is shown and its clock starts (§8.1 step 5). `announce` (M2 C4): focus
 * is already in the input and stays there, so `question-announce` reads the new prompt.
 */
function dismiss(ui: UiState, now: number, focus: boolean, announce = false): UiState {
  if (!ui.reveal) return ui;
  const showQuestion = !isOver(ui.shown);
  return {
    ...ui,
    reveal: null,
    revealHover: false,
    revealFocus: false,
    revealAt: null,
    revealArmed: false,
    revealQueued: false,
    revealPinned: false,
    // v4.1: the share % and fact of a correct full shot stay in `last-shot` until the next stroke.
    lastShotShown: lastShotText(ui.shown.lastShot) !== null,
    clockStart: showQuestion && ui.shown.timed ? now : null,
    stoppedLeftMs: null,
    focusTick: focus ? ui.focusTick + 1 : ui.focusTick,
    announce: showQuestion && announce,
  };
}

/** (M2 C3) Whether the page is visible and the window focused. */
const pageActive = (ui: Pick<UiState, 'pageHidden' | 'windowBlurred'>) => !ui.pageHidden && !ui.windowBlurred;

/** Whether the reveal is past its 300 ms guard at `now` (v4.1). */
const armed = (ui: UiState, now: number) => ui.revealArmed || (ui.revealAt !== null && now - ui.revealAt >= REVEAL_GUARD_MS);

/** A dismiss trigger, through the 300 ms guard (§7.5 Guard, v4.1). */
function guardedDismiss(ui: UiState, now: number, focus: boolean, text: boolean, announce = false): UiState {
  if (!ui.reveal || ui.phase === 'flying') return ui;
  if (armed(ui, now)) return dismiss(ui, now, focus, announce);
  // In the guard: typed text has landed in the input already; the reveal goes when the guard ends.
  return text && !ui.revealQueued ? { ...ui, revealQueued: true } : ui;
}

/** Apply a change of pause causes: pause when the first starts, resume (≥ 2 s) when the last ends. */
function withCauses(ui: UiState, next: Partial<PageState & Pick<UiState, 'revealHover' | 'revealFocus' | 'revealPinned'>>, now: number): UiState {
  const after = { ...ui, ...next };
  if (!ui.reveal || ui.phase === 'flying') return after;
  const was = revealHeld(ui);
  const is = revealHeld(after);
  let reveal = ui.reveal;
  if (is && !was) reveal = revealPause(reveal, now);
  if (!is && was) reveal = revealResume(reveal, now);
  return { ...after, reveal };
}

function timeout(ui: UiState, motionOn: boolean, now: number): UiState {
  if (ui.screen !== 'play' || ui.phase === 'flying' || ui.clockStart === null) return ui;
  if (now - ui.clockStart < limitOf(ui.game)) return ui; // a stale or early check
  const r = timeoutAnswer(ui.game);
  if (!r.ok) return ui;
  // Typed but unsubmitted text is discarded, never auto-submitted (§3.6 rule 3).
  return play(ui, r.state, motionOn, now, true, '');
}

const carryPage = (ui: UiState): PageState => ({ pageHidden: ui.pageHidden, windowBlurred: ui.windowBlurred });

export function reducer(ui: UiState, action: Action): UiState {
  switch (action.type) {
    case 'start':
      return freshSession(
        'play',
        initialState({ timed: action.timed, weather: action.weather ?? CALM }),
        action.now,
        ui.focusTick + 1,
        0,
        carryPage(ui),
      );
    case 'reset':
      return freshSession('play', restart(ui.game), action.now, ui.focusTick + 1, ui.flightId + 1, carryPage(ui));
    case 'input':
      if (ui.phase === 'flying') return ui;
      return { ...ui, input: action.value };
    case 'submit': {
      if (ui.phase === 'flying') return ui; // input lock (§8.1)
      // Enter/Hit only dismisses (§7.5 trigger 6), and not during the 300 ms guard (v4.1).
      // Enter or Hit with focus in the input: the new prompt is announced (M2 C4).
      if (ui.reveal) return guardedDismiss(ui, action.now, true, false, true);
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
      // Typing and text events always count as focus already in the input (M2 C4).
      return guardedDismiss(ui, action.now, action.focus, action.text === true, action.announce ?? action.text === true);
    case 'arm': {
      if (!ui.reveal || ui.phase === 'flying' || ui.revealArmed || !armed(ui, action.now)) return ui;
      // M2 C3: a dismissal deferred by the guard waits until the page is visible and the window focused.
      if (ui.revealQueued && pageActive(ui)) return dismiss(ui, action.now, true, true);
      return { ...ui, revealArmed: true };
    }
    case 'pin':
      // Timed rounds only; a second tap does nothing (no toggle). Untimed: nothing to pin (§7.5 Pin).
      if (!ui.reveal || ui.phase === 'flying' || !ui.shown.timed || ui.revealPinned) return ui;
      return withCauses(ui, { revealPinned: true }, action.now);
    case 'page': {
      const next: Partial<PageState> = {};
      if (action.hidden !== undefined) next.pageHidden = action.hidden;
      if (action.blurred !== undefined) next.windowBlurred = action.blurred;
      if ((next.pageHidden ?? ui.pageHidden) === ui.pageHidden && (next.windowBlurred ?? ui.windowBlurred) === ui.windowBlurred) return ui;
      const after = withCauses(ui, next, action.now);
      // M2 C3: the player had typed during the guard ("go"): the deferred dismissal runs once visible and focused.
      if (after.reveal && after.phase !== 'flying' && after.revealQueued && after.revealArmed && pageActive(after)) {
        return dismiss(after, action.now, true, true);
      }
      return after;
    }
    case 'revealExpire': {
      const deadline = revealDeadlineOf(ui);
      if (deadline === null || action.now < deadline) return ui;
      return dismiss(ui, action.now, true, action.announce === true);
    }
    case 'revealHover':
      if (!ui.reveal || ui.revealHover === action.on) return ui;
      return withCauses(ui, { revealHover: action.on }, action.now);
    case 'revealFocus':
      if (!ui.reveal || ui.revealFocus === action.on) return ui;
      return withCauses(ui, { revealFocus: action.on }, action.now);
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


