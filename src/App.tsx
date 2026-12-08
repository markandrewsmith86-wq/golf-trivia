import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { GAME_NAME, PITCH, TAGLINE, TODAY_LINE } from './brand';
import { animationPlan } from './game/anim';
import {
  WIND_HOW,
  selectWeather,
  weatherEffect,
  weatherPlateText,
  weatherTitle,
  type Weather,
} from './game/weather';
import {
  SAMPLE_NOTE,
  UNRANKED_NOTE,
  kickerText,
  lastShotText,
  percentile,
  resultLast,
  resultNote,
  revealCopy,
  statusItems,
  tallyText,
  type RevealCopy,
  type StatusId,
} from './game/display';
import { EMPTY_ANSWER_MESSAGE, currentQuestion, isOver, type GameState } from './game/engine';
import { HOLE, scoreFor } from './game/rules';
import { REVEAL_FADE_OUT_MS, fractionLeft, nextTickAt, playAgainAllows, playAgainArmAt, type KeyDownMark } from './game/timing';
import { HolePreview } from './ui/HoleMap';
import { VIEW_FLAGS } from './ui/flags';
import { Minimap, PerspectiveView } from './ui/PlayView';
import { viewLayout, weatherPlateRect } from './ui/view';
import { WindSock } from './ui/WindSock';
import {
  initialSession,
  reducer,
  revealArmAt,
  revealDeadlineOf,
  sessionLimitMs,
  timerDisplay,
  type Action,
  type TimerDisplay,
  type UiState,
} from './ui/session';

/** The only time source (§7.9): Playwright's page.clock and Vitest fake timers both control it. */
const now = () => performance.now();

export const TIMER_NOTE_ON = '20 seconds a question. Run out of time and it counts as a miss.';
export const TIMER_NOTE_OFF = 'Timer off: an untimed round, not entered on the global leaderboard.';
export const QUESTION_READY = 'Next question in a moment. Press Enter to start now.';
/** (M2 C5) The same on a touch-only device. */
export const QUESTION_READY_TOUCH = 'Next question in a moment. Tap Hit to start now.';

function isTouchOnly(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(hover: none) and (pointer: coarse)').matches
    : false;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/**
 * Run `fn` once `now()` has reached `time` (absolute). Re-arms if a timer fires a little early, which
 * real timers may do against performance.now(); under page.clock or fake timers it fires exactly once.
 * Returns a cancel function.
 */
function at(time: number, fn: () => void): () => void {
  let id = 0;
  const check = () => {
    const left = time - now();
    if (left > 0) id = window.setTimeout(check, Math.ceil(left));
    else fn();
  };
  id = window.setTimeout(check, Math.max(0, Math.ceil(time - now())));
  return () => window.clearTimeout(id);
}

export default function App() {
  const [ui, dispatch] = useReducer(reducer, undefined, initialSession);
  // M2 §2.7: the day's weather, read once on load (`?weather=` is a test and dev hook).
  const weather = useMemo(() => selectWeather(typeof location !== 'undefined' ? location.search : ''), []);
  const [motionOn, setMotionOn] = useState(() => !prefersReducedMotion());
  // Timer setting (§7.1): chosen on the start screen, then locked for the round in the game state.
  const [timed, setTimed] = useState(true);

  // Land the ball at the planned time (§8.1): 1300 ms for shots, 1000 ms for misses.
  useEffect(() => {
    if (ui.phase !== 'flying' || !ui.game.lastShot) return;
    const { landMs } = animationPlan(ui.game.lastShot.event, true);
    const id = ui.flightId;
    const timer = window.setTimeout(() => dispatch({ type: 'land', flightId: id, now: now() }), landMs);
    return () => window.clearTimeout(timer);
  }, [ui.phase, ui.flightId, ui.game.lastShot]);

  // v4.1: the reveal's countdown also pauses while the tab is hidden or the window is blurred. Window
  // focus comes from blur/focus events only (document.hasFocus() is false in headless browsers), and
  // document.hidden is read when the event fires.
  useEffect(() => {
    const onVisibility = () => dispatch({ type: 'page', hidden: document.hidden, now: now() });
    const onBlur = (e: Event) => {
      if (e.target === window) dispatch({ type: 'page', blurred: true, now: now() });
    };
    const onFocus = (e: Event) => {
      if (e.target === window) dispatch({ type: 'page', blurred: false, now: now() });
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [dispatch]);

  function toggleMotion() {
    const next = !motionOn;
    setMotionOn(next);
    // Turning motion off mid-flight lands at once with the final values (§8.2).
    if (!next && ui.phase === 'flying') dispatch({ type: 'land', flightId: ui.flightId, now: now() });
  }

  const motionToggle = (
    <button
      type="button"
      className="motion-toggle"
      data-testid="motion-toggle"
      aria-pressed={motionOn ? 'true' : 'false'}
      onClick={toggleMotion}
    >
      Motion: {motionOn ? 'On' : 'Off'}
    </button>
  );

  if (ui.screen === 'start') {
    return (
      <StartScreen
        timed={timed}
        weather={weather}
        onToggleTimer={() => setTimed((v) => !v)}
        onTeeOff={() => dispatch({ type: 'start', timed, weather, now: now() })}
      />
    );
  }
  return <PlayScreen ui={ui} dispatch={dispatch} motionOn={motionOn} motionToggle={motionToggle} />;
}

function StartScreen({
  timed,
  weather,
  onToggleTimer,
  onTeeOff,
}: {
  timed: boolean;
  weather: Weather;
  onToggleTimer: () => void;
  onTeeOff: () => void;
}) {
  const teeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => teeRef.current?.focus(), []);
  return (
    <main className="start-screen" data-testid="start-screen" data-weather={weather.id}>
      <header className="start-head">
        <h1 className="wordmark wordmark-big" data-testid="wordmark">
          {GAME_NAME}
        </h1>
        <p className="tagline" data-testid="tagline">
          {TAGLINE}
        </p>
        <p className="pitch" data-testid="pitch">
          {PITCH}
        </p>
        <p className="today" data-testid="today">
          {TODAY_LINE}
        </p>
        <section className="weather-card" data-testid="weather-card" aria-labelledby="weather-kicker">
          <WindSock weather={weather} />
          <div className="weather-text">
            <h2 id="weather-kicker" className="weather-kicker" data-testid="weather-kicker">
              Today's weather
            </h2>
            <p className="weather-title" data-testid="weather-title">
              {weatherTitle(weather)}
            </p>
            <p className="weather-effect" data-testid="weather-effect">
              {weatherEffect(weather)}
            </p>
          </div>
        </section>
      </header>
      <HolePreview />
      <section className="sheet start-sheet" data-testid="start-sheet" aria-label="Start">
        <div className="timer-setting">
          <button
            type="button"
            className="timer-toggle"
            data-testid="timer-toggle"
            aria-pressed={timed ? 'true' : 'false'}
            aria-describedby="timer-note"
            onClick={onToggleTimer}
          >
            Timer: {timed ? 'On' : 'Off'}
          </button>
          <p id="timer-note" className="timer-note" data-testid="timer-note">
            {timed ? TIMER_NOTE_ON : TIMER_NOTE_OFF}
          </p>
        </div>
        <button type="button" className="cta tee-off" data-testid="tee-off" ref={teeRef} onClick={onTeeOff}>
          Tee off
        </button>
        <details className="how" data-testid="how-it-works">
          <summary>How it works</summary>
          <p>
            Every right answer is a shot: club distance × rarity, so the fewer players who gave your answer, the further
            it flies.
          </p>
          <p>
            Under 1% of players: 100% of the club · 1–5%: 85% · 5–20%: 65% · 20–40%: 45% · over 40%: 30%. A wrong answer
            goes nowhere and finds the hazard.
          </p>
          <p>
            Your caddie hands you the shortest club that gets even a Popular answer onto the green. If no club can, you
            get the Driver.
          </p>
          <p>Each question has 20 seconds; running out counts as a wrong answer.</p>
          <p>{WIND_HOW}</p>
        </details>
      </section>
    </main>
  );
}

/** Size of the viewport (the view's W × H, §3.2), re-measured on resize. */
function useScreenSize(): { W: number; H: number } {
  const read = () => ({
    W: typeof document !== 'undefined' && document.documentElement.clientWidth ? document.documentElement.clientWidth : 390,
    H: typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 844,
  });
  const [size, setSize] = useState(read);
  useLayoutEffect(() => {
    const measure = () => {
      const next = read();
      setSize((s) => (s.W === next.W && s.H === next.H ? s : next));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return size;
}

/**
 * Runs the question clock (§3.6): re-renders at each whole-second boundary and dispatches the
 * timeout at the limit. The chain reschedules itself inside the timer callback, so it never
 * waits on a render; a hidden tab keeps counting (wall-clock time) and, when it comes back,
 * an expired clock is handled at once.
 */
function useQuestionClock(clockStart: number | null, limitMs: number, dispatch: (a: Action) => void, motionRef: RefObject<boolean>) {
  const [, setTick] = useState(0);
  useLayoutEffect(() => {
    if (clockStart === null) return;
    let id = 0;
    const schedule = () => {
      const elapsed = now() - clockStart;
      if (elapsed >= limitMs) {
        dispatch({ type: 'timeout', motionOn: motionRef.current, now: now() });
        return;
      }
      id = window.setTimeout(() => {
        setTick((t) => t + 1);
        schedule();
      }, Math.max(1, clockStart + nextTickAt(limitMs, elapsed) - now()));
    };
    schedule();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      dispatch({ type: 'timeout', motionOn: motionRef.current, now: now() }); // ignored unless expired
      setTick((t) => t + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [clockStart, limitMs, dispatch, motionRef]);
}

interface PlayProps {
  ui: UiState;
  dispatch: (a: Action) => void;
  motionOn: boolean;
  motionToggle: ReactNode;
}

const DATA_ATTR: Record<StatusId, string> = {
  'distance-to-pin': 'data-yards',
  lie: 'data-lie',
  club: 'data-club',
  'stroke-count': 'data-strokes',
  'penalty-count': 'data-penalties',
};

/** Elements that act on a click themselves: a dismissing click on one keeps its own focus. */
const CONTROL = 'button, input, select, textarea, summary, a[href], [tabindex]';

function PlayScreen({ ui, dispatch, motionOn, motionToggle }: PlayProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  // Should-fix 3 (loop 2): during a flight the note is centred between the sheet's content top and the bottom of the
  // (faded) kicker row, so no blank line is left between "Playing the shot…" and the prompt. One layout read when
  // the flight starts, never in the frame loop.
  const minimapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hitRef = useRef<HTMLButtonElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);
  const { W, H } = useScreenSize();
  const L = useMemo(() => viewLayout(W, H), [W, H]);
  const compact = L.mode === 'compact';
  const touch = useMemo(() => isTouchOnly(), []);

  const { shown, phase } = ui;
  const flying = phase === 'flying';
  const over = isOver(shown);
  const current = currentQuestion(shown);
  const flyingShot = flying ? ui.game.lastShot : null;
  const stale = flying ? ' is-stale' : '';
  const revealUp = ui.reveal !== null && !flying;
  const copy = revealUp && shown.lastShot ? revealCopy(shown.lastShot, shown) : null;
  // §3.2: the fact is shown only when the reveal may be 232 px tall; otherwise last-shot carries it.
  const showFact = L.revealMax >= 232;

  const motionRef = useRef(motionOn);
  useLayoutEffect(() => {
    motionRef.current = motionOn;
  });
  useQuestionClock(ui.clockStart, sessionLimitMs(ui), dispatch, motionRef);
  const timer = timerDisplay(ui, now());

  // Focus (§7.7). The app's own focus calls are flagged, so they never count as a user focus (§7.5 trigger 3).
  const ownFocus = useRef(false);
  // A layout effect, so keys typed right after Tee off, a landing or Play again already reach the input.
  useLayoutEffect(() => {
    if (isOver(ui.shown)) {
      againRef.current?.focus();
      return;
    }
    const input = inputRef.current;
    if (!input || document.activeElement === input) return;
    ownFocus.current = true;
    input.focus();
    ownFocus.current = false;
  }, [ui.focusTick, ui.shown]);

  // ------------------------------------------------------------ reveal dismissal (§7.5)
  // Bound once on the document, in the capture phase, so every trigger is seen wherever focus is.
  // (Loop-3 bug: dismissal listened only to the input's change event and to Escape, so on desktop a
  // key pressed after a click on the panel or the map, with focus on <body>, never reached it.)
  const revealUpRef = useRef(revealUp);
  useLayoutEffect(() => {
    revealUpRef.current = revealUp;
  });
  const blockFocusSteal = useRef(false);
  const swallowHitClick = useRef(false);
  // M2 C2: only a pointer, key or text event from the player makes a focus a "user focus". A window refocus
  // (focus, visibilitychange, pageshow) restores focus to the input with no such event, so it never dismisses.
  const userGesture = useRef(false);
  useEffect(() => {
    const on = () => {
      userGesture.current = true;
    };
    const off = () => {
      userGesture.current = false;
    };
    document.addEventListener('keydown', on, true);
    document.addEventListener('pointerdown', on, true);
    document.addEventListener('keyup', off);
    document.addEventListener('click', off);
    window.addEventListener('blur', off);
    return () => {
      document.removeEventListener('keydown', on, true);
      document.removeEventListener('pointerdown', on, true);
      document.removeEventListener('keyup', off);
      document.removeEventListener('click', off);
      window.removeEventListener('blur', off);
    };
  }, []);
  useEffect(() => {
    const inputFocused = () => document.activeElement === inputRef.current && inputRef.current !== null;
    const close = (focus: boolean, text = false) =>
      dispatch({ type: 'dismiss', now: now(), focus, text, announce: text || (focus && inputFocused()) });
    const focusInput = () => {
      const input = inputRef.current;
      if (input && document.activeElement !== input) {
        ownFocus.current = true;
        input.focus();
        ownFocus.current = false;
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      swallowHitClick.current = false;
      // v4.1 Guard: a held key's repeats never dismiss and never submit (a held Enter acts once).
      if (e.repeat) {
        if (e.key === 'Enter') e.preventDefault();
        return;
      }
      if (!revealUpRef.current) return;
      const target = e.target instanceof Element ? e.target : null;
      const input = inputRef.current;
      // v4.1: Android and IME keyboards report key "Unidentified" / keyCode 229: that is typing too.
      if (e.key === 'Unidentified' || e.keyCode === 229 || e.isComposing) {
        close(false, true);
        focusInput();
        return;
      }
      if (e.key === 'Escape') {
        close(true);
        return;
      }
      if (e.key === 'Enter') {
        // In the input, the form's submit dismisses (no stroke); a focused button does its own job.
        if (target === input || target?.closest('button, summary, a[href]')) return;
        e.preventDefault();
        close(true);
        return;
      }
      const printable = e.key.length === 1 && !e.metaKey && !(e.ctrlKey && !e.altKey);
      if (!printable && e.key !== 'Backspace' && e.key !== 'Delete') return;
      if (e.key === ' ' && target?.closest('button, summary')) return; // Space activates the button
      close(false, true);
      // The character goes into the input: focus moves there before the browser inserts it.
      focusInput();
    };
    const onComposition = () => {
      if (!revealUpRef.current) return;
      close(false, true);
      focusInput();
    };
    // v4.1 trigger 2b: any text event (IME commit, dictation, voice control, paste) dismisses, and the
    // text lands in the input. Inside the input it lands natively; never cleared or rewritten.
    const onTextEvent = (e: Event) => {
      // Enter in the input fires beforeinput "insertLineBreak" in Chromium: that is trigger 6 (Enter only
      // dismisses, after the guard), handled by the form's submit, not text.
      const kind = (e as InputEvent).inputType;
      if (kind === 'insertLineBreak' || kind === 'insertParagraph') return;
      if (revealUpRef.current) close(false, true);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!revealUpRef.current) return;
      const input = inputRef.current;
      if (input && e.target !== input) {
        // A paste aimed elsewhere (e.g. at Close): append its plain text to the input instead.
        e.preventDefault();
        const text = e.clipboardData?.getData('text/plain') ?? '';
        if (text) dispatch({ type: 'input', value: input.value + text });
        focusInput();
      }
      close(false, true);
    };
    const onPointerDown = (e: PointerEvent) => {
      blockFocusSteal.current = false;
      swallowHitClick.current = false;
      if (!revealUpRef.current) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target && panelRef.current?.contains(target)) {
        // v4.1: a tap or click on the panel (not Close) pins it; Close handles itself.
        if (!target.closest('[data-testid="reveal-dismiss"]')) dispatch({ type: 'pin', now: now() });
        return;
      }
      const control = target?.closest(CONTROL) ?? null;
      if (control && control === hitRef.current) {
        // Hit = Enter: dismiss only, no stroke and no error; typing continues in the input.
        swallowHitClick.current = true;
        blockFocusSteal.current = true;
        close(true);
      } else if (control) {
        close(false); // the input takes focus itself; another control keeps it and does its job
      } else {
        blockFocusSteal.current = true; // map, header text, sheet: focus stays in (or returns to) the input
        close(true);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (!blockFocusSteal.current) return;
      blockFocusSteal.current = false;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('compositionstart', onComposition, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('beforeinput', onTextEvent, true);
    document.addEventListener('input', onTextEvent, true);
    document.addEventListener('paste', onPaste, true);
    return () => {
      document.removeEventListener('beforeinput', onTextEvent, true);
      document.removeEventListener('input', onTextEvent, true);
      document.removeEventListener('paste', onPaste, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('compositionstart', onComposition, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('mousedown', onMouseDown, true);
    };
  }, [dispatch]);

  // v4.1 Guard: `data-armed` turns true 300 ms after the landing render (and a typed-in-guard reveal goes then).
  const armAt = revealArmAt(ui);
  useLayoutEffect(() => {
    if (armAt === null) return;
    return at(armAt, () => dispatch({ type: 'arm', now: now() }));
  }, [armAt, dispatch]);

  // The 6 s auto-dismiss (paused while hovered, focused, hidden, blurred or pinned; never in an untimed
  // round), with a 150 ms fade-out when motion is on.
  const deadline = revealDeadlineOf(ui);
  const [fadingFor, setFadingFor] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (deadline === null) return;
    const cancelExpire = at(deadline, () =>
      dispatch({ type: 'revealExpire', now: now(), announce: document.activeElement === inputRef.current && inputRef.current !== null }),
    );
    const fade = motionOn ? window.setTimeout(() => setFadingFor(deadline), Math.max(0, deadline - REVEAL_FADE_OUT_MS - now())) : 0;
    return () => {
      cancelExpire();
      window.clearTimeout(fade);
    };
  }, [deadline, motionOn, dispatch]);
  const fading = motionOn && deadline !== null && fadingFor === deadline;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    dispatch({ type: 'submit', motionOn, now: now() });
  }

  function onHitClick(e: ReactMouseEvent) {
    // The pointerdown on Hit already dismissed the reveal; its click must not also submit.
    if (swallowHitClick.current) {
      swallowHitClick.current = false;
      e.preventDefault();
    }
  }

  // v4.1: the share % and fact of the last correct full shot, after its reveal (§7.5), until the next stroke.
  const lastShot = ui.lastShotShown && !revealUp && !flying ? lastShotText(shown.lastShot) : null;

  const describedBy = [timer ? 'timer-desc' : null, ui.emptyError ? 'answer-error' : null].filter(Boolean).join(' ') || undefined;
  // M2 C4: the shown prompt, set only in the render where it appears with focus already in the input.
  let announce = '';
  if (ui.announce && !revealUp && !flying && current) {
    announce =
      current.kind === 'bunker'
        ? `Bunker escape, attempt ${shown.bunkerAttempt} of 2: ${current.question.prompt}`
        : `Shot ${shown.strokes + 1}: ${current.question.prompt}`;
  }
  // M2 compact (§3.2): answer-error and last-shot take shot-result's line; shot-result is then visually hidden.
  const resultCovered = compact && (ui.emptyError || lastShot !== null);
  // Should-fix 3: the resting shot-result's in-flow height, kept on the sheet as --sr-h. Measured only in a resting
  // render with no reveal up (never the submit or landing frame) and only when the shot-result line can have changed.
  // In flight the faded shot-result leaves the flow and that space moves below the prompt, so the note sits right
  // above the prompt while the input and Hit stay put.
  const srMessage = shown.lastShot?.message ?? '';
  const resting = !flying && !revealUp;
  useLayoutEffect(() => {
    if (!resting) return;
    const sheet = sheetRef.current;
    const sr = sheet?.querySelector<HTMLElement>('[data-testid="shot-result"]');
    if (!sheet || !sr) return;
    const cs = getComputedStyle(sr);
    // Out of the flow already (compact: covered by answer-error or last-shot): nothing to keep.
    const h = cs.position === 'absolute' ? 0 : sr.offsetHeight + (parseFloat(cs.marginBottom) || 0);
    sheet.style.setProperty('--sr-h', `${h}px`);
  }, [resting, srMessage, resultCovered, W, H]);
  let valueText = `${shown.remaining} yds to pin`;
  if (shown.holed) valueText = 'Holed';
  else if (shown.pickedUp) valueText = `Picked up, ${shown.remaining} yds to pin`;
  const plate = weatherPlateRect(L);

  return (
    <main
      className={`play-screen layout-${L.mode}${VIEW_FLAGS.overlays ? '' : ' no-overlays'}`}
      data-testid="play-screen"
      data-timed={shown.timed ? 'true' : 'false'}
      data-weather={shown.weather.id}
      data-layout={L.mode}
    >
      <PerspectiveView
        L={L}
        weather={shown.weather}
        phase={phase}
        animKind={ui.animKind}
        motionOn={motionOn}
        remaining={shown.remaining}
        lie={shown.lie}
        holed={shown.holed}
        pickedUp={shown.pickedUp}
        flight={flyingShot && ui.flightAt !== null ? { from: flyingShot.from, to: flyingShot.to, moved: flyingShot.moved, at: ui.flightAt } : null}
        flightId={ui.flightId}
        landedAt={ui.landedAt}
        lastFrom={shown.lastShot ? shown.lastShot.from : null}
        trace={!flying && shown.lastShot ? { from: shown.lastShot.from, to: shown.lastShot.to } : null}
        panelRef={panelRef}
        revealUp={copy !== null}
        sheetRef={sheetRef}
        minimapRef={minimapRef}
        valueText={valueText}
        progress={shown.holed ? 440 : 440 - shown.remaining}
      />

      <div className="play-ui">
        <header className="play-header" data-testid="play-header">
          <div className="header-row">
            <h1 className="wordmark wordmark-small" data-testid="wordmark">
              {GAME_NAME}
            </h1>
            {motionToggle}
          </div>
          <p className="hole-line">
            <span data-testid="hole-name">
              {HOLE.course} — Hole {HOLE.number}, {HOLE.name}
            </span>
            <span className="hole-facts">
              <span data-testid="hole-par" data-par={HOLE.par}>
                Par {HOLE.par}
              </span>
              <span aria-hidden="true"> · </span>
              <span data-testid="hole-yardage">{HOLE.yardage} yds</span>
            </span>
          </p>
          <ul className="status-row" data-testid="status-row" aria-label="Hole status">
            {statusItems(shown).map((item) => (
              <li key={item.id} data-testid={item.id} {...{ [DATA_ATTR[item.id]]: item.data }} hidden={item.hidden}>
                {item.text}
              </li>
            ))}
          </ul>
        </header>

        {/* M2 §2.8: the day's weather on a plate at the band's top-left; hidden while a reveal is up. */}
        <div
          className="weather-plate"
          data-testid="weather-plate"
          style={{ left: plate.x, top: plate.y, height: plate.h, visibility: copy ? 'hidden' : 'visible' }}
        >
          <span className="plate-visible" aria-hidden="true">
            <WindSock weather={shown.weather} small />
            <span className="plate-title">{weatherTitle(shown.weather)}</span>
          </span>
          <span className="sr-only" data-testid="weather-plate-sr">
            {weatherPlateText(shown.weather)}
          </span>
        </div>
        <Minimap L={L} hidden={copy !== null} mmRef={minimapRef} />
        <div className="reveal-warm" aria-hidden="true" />

        {/* The band between header and sheet: the hole shows through. */}
        <div className="play-band">
          <div className="header-fade" aria-hidden="true" />
        </div>
        {copy && (
          <div key={ui.flightId} className={`reveal-layer anchor-top${copy.size === 'hero' ? ' hero' : ''}`} style={{ top: L.bandTop }}>
            <section
              ref={panelRef}
              className={`reveal-card size-${copy.size} tone-${copy.tone}${motionOn ? ' fade-in' : ''}${fading ? ' fade-out' : ''}`}
              style={{ maxHeight: L.revealMax }}
              data-testid="reveal-card"
              data-tier={copy.tier}
              data-correct={String(copy.correct)}
              data-timeout={String(copy.timeout)}
              data-size={copy.size}
              data-anchor="top"
              data-dismiss-paused={ui.reveal?.runningSince === null ? 'true' : 'false'}
              data-armed={ui.revealArmed ? 'true' : 'false'}
              data-pinned={ui.revealPinned ? 'true' : 'false'}
              aria-label="Last shot"
              // A click inside the panel pins it (v4.1, handled on pointerdown), and must not take focus from the input.
              onMouseDown={(e) => e.preventDefault()}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'touch') dispatch({ type: 'revealHover', on: true, now: now() });
              }}
              onPointerLeave={(e) => {
                if (e.pointerType !== 'touch') dispatch({ type: 'revealHover', on: false, now: now() });
              }}
              onFocus={() => dispatch({ type: 'revealFocus', on: true, now: now() })}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dispatch({ type: 'revealFocus', on: false, now: now() });
              }}
            >
              <RevealContent
                copy={showFact ? copy : { ...copy, fact: undefined }}
                pinned={ui.revealPinned}
                sparkles={shown.lastShot?.tier === 'legendary' && motionOn}
                onClose={() => dispatch({ type: 'dismiss', now: now(), focus: true, announce: false })}
              />
            </section>
          </div>
        )}

        {/* Loop-2 critic should-fix 3: while "Playing the shot…" shows, the faded shot-result leaves the flow (text and
            live region untouched), so the note sits over the faded kicker row right above the prompt, on every stroke. */}
        <section className={`play-sheet${flying && motionOn ? ' in-flight' : ''}`} data-testid="play-sheet" aria-label="Your shot" ref={sheetRef}>
          {flying && motionOn && (
            <p
              className="flight-note"
              data-testid="flight-note"
              aria-hidden="true"
            >
              Playing the shot…
            </p>
          )}
          <p
            className={`shot-result${stale}${resultCovered ? ' covered' : ''}`}
            data-testid="shot-result"
            role="status"
            aria-live="polite"
            data-tier={shown.lastShot?.tier}
            data-correct={shown.lastShot ? String(shown.lastShot.correct) : undefined}
            data-timeout={shown.lastShot ? String(shown.lastShot.timeout) : undefined}
            data-distance={shown.lastShot?.moved}
            data-nominal={shown.lastShot?.nominal}
          >
            {shown.lastShot?.message ?? ''}
          </p>
          {over ? (
            <ResultPanel game={shown} againRef={againRef} onAgain={() => dispatch({ type: 'reset', now: now() })} />
          ) : (
            <section className="question-card" data-testid="question-card" aria-labelledby="question-kicker">
              <div className="kicker-row">
                <h2 id="question-kicker" className={`question-kicker${stale}`} data-testid="question-kicker">
                  {kickerText(shown)}
                </h2>
                {shown.lie === 'bunker' && (
                  <p className={`bunker-attempt${stale}`} data-testid="bunker-attempt" data-attempt={shown.bunkerAttempt}>
                    Escape attempt {shown.bunkerAttempt} of 2
                  </p>
                )}
                {timer?.warningText && (
                  <p className={`timer-warning w${timer.warning}`} data-testid="timer-warning">
                    {timer.warningText}
                  </p>
                )}
                {!shown.timed && (
                  <p className="untimed-tag" data-testid="untimed-tag">
                    Untimed
                  </p>
                )}
              </div>
              <form className="answer-form" onSubmit={onSubmit} noValidate>
                {revealUp ? (
                  <label htmlFor="answer" className="question-prompt question-ready" data-testid="question-ready">
                    {touch ? QUESTION_READY_TOUCH : QUESTION_READY}
                  </label>
                ) : (
                  current && (
                    <label
                      htmlFor="answer"
                      className="question-prompt"
                      data-testid="question-prompt"
                      data-question-id={current.question.id}
                      data-question-kind={current.kind}
                    >
                      {current.question.prompt}
                    </label>
                  )
                )}
                <div className="input-row">
                  <input
                    id="answer"
                    ref={inputRef}
                    data-testid="answer-input"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    enterKeyHint="go"
                    placeholder="Your answer"
                    value={ui.input}
                    readOnly={flying}
                    onChange={(e) => dispatch({ type: 'input', value: e.target.value })}
                    onFocus={() => {
                      // A user focus (Tab, Shift+Tab, click, tap) dismisses the reveal (§7.5 trigger 3). The app's own
                      // focus calls and a window refocus are not user focus (M2 C2).
                      if (!ownFocus.current && userGesture.current && revealUpRef.current) {
                        dispatch({ type: 'dismiss', now: now(), focus: false, announce: false });
                      }
                    }}
                    aria-invalid={ui.emptyError ? 'true' : 'false'}
                    aria-describedby={describedBy}
                  />
                  {timer && <QuestionTimer timer={timer} clockStart={ui.clockStart} smooth={motionOn} />}
                  <button
                    type="submit"
                    ref={hitRef}
                    className="cta hit"
                    data-testid="answer-submit"
                    aria-disabled={flying ? 'true' : undefined}
                    onClick={onHitClick}
                  >
                    {flying ? 'Flying…' : 'Hit'}
                  </button>
                </div>
                {ui.emptyError ? (
                  <p id="answer-error" className="error" data-testid="answer-error">
                    {EMPTY_ANSWER_MESSAGE}
                  </p>
                ) : (
                  lastShot && (
                    <p className="last-shot" data-testid="last-shot">
                      {lastShot}
                    </p>
                  )
                )}
              </form>
              <p className="sr-only" data-testid="question-announce" role="status" aria-live="polite">
                {announce}
              </p>
              {timer && (
                <>
                  <p id="timer-desc" className="sr-only" data-testid="timer-desc">
                    20 seconds per question.
                  </p>
                  <p className="sr-only" data-testid="timer-announce" role="status" aria-live="polite">
                    {timer.announce}
                  </p>
                </>
              )}
            </section>
          )}
        </section>
      </div>
    </main>
  );
}

const RING_R = 20;
const RING_C = 2 * Math.PI * RING_R;
const ringOffset = (frac: number) => String(-(1 - frac) * RING_C);

/**
 * The countdown ring between the input and Hit (§7.9). The arc empties clockwise from 12 o'clock:
 * it drains smoothly on animation frames with motion on, and steps with the number otherwise.
 */
function QuestionTimer({ timer, clockStart, smooth }: { timer: TimerDisplay; clockStart: number | null; smooth: boolean }) {
  const arcRef = useRef<SVGCircleElement>(null);
  const live = smooth && clockStart !== null && (timer.state === 'running' || timer.state === 'warning');
  const { limitMs } = timer;
  useEffect(() => {
    if (!live || clockStart === null) return;
    let frame = requestAnimationFrame(function tick() {
      arcRef.current?.setAttribute('stroke-dashoffset', ringOffset(fractionLeft(limitMs, now() - clockStart)));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [live, clockStart, limitMs]);
  const frac = live && clockStart !== null ? fractionLeft(limitMs, now() - clockStart) : timer.fraction;
  const tone = timer.state === 'expired' || timer.warning === 5 ? 'error' : timer.warning === 10 ? 'lamp' : 'mint';
  const warned = timer.state === 'warning' || timer.state === 'expired';
  return (
    <div
      className={`question-timer tone-${tone}`}
      data-testid="question-timer"
      data-time-left={timer.secondsLeft}
      data-time-limit={limitMs / 1000}
      data-timer-state={timer.state}
      data-warning={warned && timer.warning !== null ? timer.warning : undefined}
    >
      <svg className="timer-ring" width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" focusable="false">
        <circle className="timer-track" cx="22" cy="22" r={RING_R} />
        <circle
          ref={arcRef}
          className="timer-arc"
          data-testid="timer-arc"
          cx="22"
          cy="22"
          r={RING_R}
          strokeDasharray={`${RING_C} ${RING_C}`}
          strokeDashoffset={ringOffset(frac)}
          transform="rotate(-90 22 22)"
        />
      </svg>
      <span className="timer-label" data-testid="timer-label" aria-hidden="true">
        {timer.secondsLeft}
      </span>
    </div>
  );
}

function RevealContent({ copy, pinned, sparkles, onClose }: { copy: RevealCopy; pinned: boolean; sparkles: boolean; onClose: () => void }) {
  return (
    <>
      {pinned && (
        <p className="reveal-pinned" data-testid="reveal-pinned">
          Pinned
        </p>
      )}
      <button
        type="button"
        className="reveal-dismiss"
        data-testid="reveal-dismiss"
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClose}
      >
        Close
      </button>
      {sparkles && (
        <span className="sparkles" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <i key={i} className={`spark s${i}`} />
          ))}
        </span>
      )}
      <p className={`reveal-title t-${copy.tone}`} data-testid="reveal-title">
        {copy.title}
      </p>
      {copy.answer && (
        <p className="reveal-answer" data-testid="reveal-answer">
          {copy.answer}
        </p>
      )}
      {copy.yards && (
        <p className="reveal-yards-row">
          <span className="reveal-yards" data-testid="reveal-yards">
            {copy.yards}
          </span>
          {copy.wind && (
            <span className="reveal-wind" data-testid="reveal-wind">
              {copy.wind}
            </span>
          )}
        </p>
      )}
      {copy.note && (
        <p className="reveal-note" data-testid="reveal-note">
          {copy.note}
        </p>
      )}
      {copy.share && (
        <p className="reveal-share" data-testid="reveal-share">
          {copy.share}
        </p>
      )}
      {copy.hazard && (
        <p className="reveal-hazard" data-testid="reveal-hazard">
          {copy.hazard}
        </p>
      )}
      {copy.fact && (
        <p className="reveal-fact" data-testid="reveal-fact">
          {copy.fact}
        </p>
      )}
    </>
  );
}

function ResultPanel({
  game,
  againRef,
  onAgain,
}: {
  game: GameState;
  againRef: RefObject<HTMLButtonElement | null>;
  onAgain: () => void;
}) {
  const score = scoreFor(game.strokes, game.pickedUp);
  const note = resultNote(game.correct, game.answered, game.strokes);
  // M2 loop 2 (critic must-fix 1, should-fix 2): Play again ignores every activation for PLAY_AGAIN_GUARD_MS after
  // the result appears, and a key activation counts only after PLAY_AGAIN_QUIET_MS of keyboard quiet (no keydown,
  // repeats included) and only from a fresh keydown, so Enter mashed or held through the final shot never wipes the
  // scorecard (`playAgainAllows`). Until armed the button is aria-disabled and looks inactive; a keydown disarms it
  // again until the keyboard has been quiet for PLAY_AGAIN_QUIET_MS.
  const [armed, setArmed] = useState(false);
  const resultAt = useRef(now());
  const keys = useRef<{ last: KeyDownMark | null; prevAt: number | null }>({ last: null, prevAt: null });
  useEffect(() => {
    resultAt.current = now();
    let id = 0;
    const arm = () => {
      window.clearTimeout(id);
      const wait = playAgainArmAt(resultAt.current, keys.current.last?.at ?? null) - now();
      if (wait <= 0) setArmed(true);
      else id = window.setTimeout(arm, wait);
    };
    arm();
    const onDown = (e: KeyboardEvent) => {
      keys.current = { last: { at: now(), repeat: e.repeat }, prevAt: keys.current.last?.at ?? null };
      setArmed(false);
      arm();
    };
    document.addEventListener('keydown', onDown, true);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('keydown', onDown, true);
    };
  }, []);
  const lastLine = resultLast(game);
  return (
    <section
      className="hole-result"
      data-testid="hole-result"
      data-strokes={game.strokes}
      data-penalties={game.penalties}
      data-vs-par={score.vsPar}
      data-label={score.label}
      data-picked-up={game.pickedUp ? 'true' : 'false'}
      data-timeouts={game.timeouts}
      data-timed={game.timed ? 'true' : 'false'}
      aria-labelledby="result-kicker"
    >
      <h2 id="result-kicker" className="result-kicker" data-testid="result-kicker">
        Hole complete
      </h2>
      <p className="answer-tally" data-testid="answer-tally" data-correct={game.correct} data-answered={game.answered}>
        {tallyText(game.correct, game.answered, game.timeouts)}
      </p>
      <div className="score-row">
        <p className="result-score" data-testid="result-score">
          {game.strokes}
        </p>
        <div className="score-side">
          <p className="result-label" data-testid="result-label">
            {score.label} ({score.vsParText})
          </p>
          {game.timed ? (
            <>
              <p className="result-percentile" data-testid="result-percentile">
                Better than {percentile(game.strokes)}% of players
              </p>
              <p className="result-sample-note" data-testid="result-sample-note">
                {SAMPLE_NOTE}
              </p>
            </>
          ) : (
            // v4.1: untimed rounds are off the global ranking, so no percentile (owner rule).
            <p className="result-unranked" data-testid="result-unranked">
              {UNRANKED_NOTE}
            </p>
          )}
        </div>
      </div>
      {lastLine && (
        <p className="result-last" data-testid="result-last">
          {lastLine}
        </p>
      )}
      {note && (
        <p className="result-note" data-testid="result-note">
          {note}
        </p>
      )}
      <button
        type="button"
        className="cta again"
        data-testid="play-again"
        data-armed={armed ? 'true' : 'false'}
        aria-disabled={armed ? undefined : 'true'}
        ref={againRef}
        onClick={(e) => {
          // A click with detail 0 comes from the keyboard (Enter or Space on the focused button).
          const keyboard = e.detail === 0;
          const k = keys.current;
          if (playAgainAllows({ resultAt: resultAt.current, now: now(), keyboard, key: k.last, prevKeyDownAt: k.prevAt })) onAgain();
        }}
      >
        Play again
      </button>
    </section>
  );
}
