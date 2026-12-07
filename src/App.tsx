import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { GAME_NAME, PITCH, TAGLINE, TODAY_LINE } from './brand';
import { animationPlan, type AnimKind } from './game/anim';
import { SAMPLE_NOTE, kickerText, percentile, resultNote, revealCopy, statusItems, tallyText, type StatusId } from './game/display';
import {
  EMPTY_ANSWER_MESSAGE,
  currentQuestion,
  initialState,
  isOver,
  lieStatus,
  submitAnswer,
  type GameState,
} from './game/engine';
import { HOLE, scoreFor } from './game/rules';
import { HazardLegend, HoleMap, HolePreview } from './ui/HoleMap';
import { HEADER_MIN, HOLE_END_REVEAL_GAP, mapLayout, type MapLayout } from './ui/layout';

type Phase = 'idle' | 'flying' | 'landed';

interface UiState {
  screen: 'start' | 'play';
  /** The engine's state: updated the moment an answer is judged (§8.1 step 1). */
  game: GameState;
  /** What the screen shows: the previous state until the ball lands. */
  shown: GameState;
  phase: Phase;
  animKind?: AnimKind;
  /** Bumped on every stroke, to key the flight timer and the reveal fade. */
  flightId: number;
  input: string;
  /** True after an empty submit, until the next non-empty submit (§5). */
  emptyError: boolean;
  /** The reveal is up from landing until typing, Escape, Close or the next submit (§7.5). */
  revealOpen: boolean;
  /** Bumped when focus should be re-applied (start, landing, dismissal, reset). */
  focusTick: number;
}

type Action =
  | { type: 'start' }
  | { type: 'input'; value: string }
  | { type: 'submit'; motionOn: boolean }
  | { type: 'land'; flightId: number }
  | { type: 'dismiss' }
  | { type: 'reset' };

function fresh(screen: UiState['screen'], focusTick: number, flightId = 0): UiState {
  const game = initialState();
  return { screen, game, shown: game, phase: 'idle', flightId, input: '', emptyError: false, revealOpen: false, focusTick };
}

function reducer(ui: UiState, action: Action): UiState {
  switch (action.type) {
    case 'start':
      return fresh('play', ui.focusTick + 1);
    case 'reset':
      return fresh('play', ui.focusTick + 1, ui.flightId + 1);
    case 'input':
      if (ui.phase === 'flying') return ui;
      return { ...ui, input: action.value, revealOpen: false };
    case 'dismiss':
      return ui.revealOpen ? { ...ui, revealOpen: false, focusTick: ui.focusTick + 1 } : ui;
    case 'submit': {
      if (ui.phase === 'flying') return ui; // input lock (§8.1)
      const r = submitAnswer(ui.game, ui.input);
      if (!r.ok) return r.reason === 'empty' ? { ...ui, emptyError: true } : ui;
      const plan = animationPlan(r.state.lastShot!.event, action.motionOn);
      const base = { ...ui, game: r.state, emptyError: false, animKind: plan.kind, flightId: ui.flightId + 1, revealOpen: false };
      if (plan.landMs === 0) return land(base);
      return { ...base, phase: 'flying' };
    }
    case 'land':
      if (ui.phase !== 'flying' || action.flightId !== ui.flightId) return ui;
      return land(ui);
  }
}

/** The landing render (§8.1 step 3): everything switches to the judged state at once. */
function land(ui: UiState): UiState {
  return { ...ui, shown: ui.game, phase: 'landed', input: '', revealOpen: true, focusTick: ui.focusTick + 1 };
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/** Milliseconds since the current flight started, ticking on animation frames while `active`. */
function useFlightClock(active: boolean, flightId: number): number {
  const [clock, setClock] = useState({ id: -1, t: 0 });
  useEffect(() => {
    if (!active) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      setClock({ id: flightId, t: Math.max(0, now - start) });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [active, flightId]);
  return active && clock.id === flightId ? clock.t : 0;
}

export default function App() {
  const [ui, dispatch] = useReducer(reducer, undefined, () => fresh('start', 0));
  const [motionOn, setMotionOn] = useState(() => !prefersReducedMotion());

  // Land the ball at the planned time (§8.1): 1300 ms for shots, 1000 ms for misses.
  useEffect(() => {
    if (ui.phase !== 'flying' || !ui.game.lastShot) return;
    const { landMs } = animationPlan(ui.game.lastShot.event, true);
    const id = ui.flightId;
    const timer = window.setTimeout(() => dispatch({ type: 'land', flightId: id }), landMs);
    return () => window.clearTimeout(timer);
  }, [ui.phase, ui.flightId, ui.game.lastShot]);

  function toggleMotion() {
    const next = !motionOn;
    setMotionOn(next);
    // Turning motion off mid-flight lands at once with the final values (§8.2).
    if (!next && ui.phase === 'flying') dispatch({ type: 'land', flightId: ui.flightId });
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

  if (ui.screen === 'start') return <StartScreen onTeeOff={() => dispatch({ type: 'start' })} />;
  return <PlayScreen ui={ui} dispatch={dispatch} motionOn={motionOn} motionToggle={motionToggle} />;
}

function StartScreen({ onTeeOff }: { onTeeOff: () => void }) {
  const teeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => teeRef.current?.focus(), []);
  return (
    <main className="start-screen" data-testid="start-screen">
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
      </header>
      <HolePreview />
      <section className="sheet start-sheet" data-testid="start-sheet" aria-label="Start">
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
        </details>
      </section>
    </main>
  );
}

/** Size of the play screen (the map's viewport), re-measured on resize. */
function useScreenSize(ref: RefObject<HTMLElement | null>): { W: number; H: number } {
  const [size, setSize] = useState(() => ({
    W: Math.min(typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 390, 480),
    H: typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 844,
  }));
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el || el.clientWidth === 0 || el.clientHeight === 0) return;
      const W = el.clientWidth;
      const H = el.clientHeight;
      setSize((s) => (s.W === W && s.H === H ? s : { W, H }));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [ref]);
  return size;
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

function PlayScreen({ ui, dispatch, motionOn, motionToggle }: PlayProps) {
  const screenRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);
  const { W, H } = useScreenSize(screenRef);
  const L = useMemo(() => mapLayout(W, H), [W, H]);

  const { shown, phase } = ui;
  const flying = phase === 'flying';
  const over = isOver(shown);
  const current = currentQuestion(shown);
  const t = useFlightClock(flying && motionOn, ui.flightId);
  const flyingShot = flying ? ui.game.lastShot : null;
  const stale = flying ? ' is-stale' : '';

  // Focus (§7.7): the input after Tee off, every landing, dismissal and Play again; Play again at hole end.
  useEffect(() => {
    if (isOver(ui.shown)) againRef.current?.focus();
    else inputRef.current?.focus();
  }, [ui.focusTick, ui.shown]);

  // Escape dismisses the reveal (§7.5).
  const revealUp = ui.revealOpen && !flying && shown.lastShot !== null;
  useEffect(() => {
    if (!revealUp) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dispatch({ type: 'dismiss' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [revealUp, dispatch]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    dispatch({ type: 'submit', motionOn });
  }

  return (
    <main className="play-screen" data-testid="play-screen" ref={screenRef}>
      <HoleMap
        L={L}
        lie={lieStatus(shown).id}
        remaining={shown.remaining}
        holed={shown.holed}
        pickedUp={shown.pickedUp}
        state={phase}
        animKind={ui.animKind}
        motionOn={motionOn}
        flight={
          flyingShot && ui.animKind
            ? { kind: ui.animKind, from: flyingShot.from, to: flyingShot.to, moved: flyingShot.moved, t }
            : null
        }
      />
      <HazardLegend L={L} />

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

      {/* The band between header and sheet: the hole shows through; the reveal sits here (§7.5). */}
      <div className="play-band">
        <div className="header-fade" aria-hidden="true" />
        {revealUp && shown.lastShot && (
          <RevealLayer key={ui.flightId} L={L} game={shown} animate={motionOn} onClose={() => dispatch({ type: 'dismiss' })} />
        )}
      </div>

      <section className="play-sheet" data-testid="play-sheet" aria-label="Your shot">
        <p
          className={`shot-result${stale}`}
          data-testid="shot-result"
          role="status"
          aria-live="polite"
          data-tier={shown.lastShot?.tier}
          data-correct={shown.lastShot ? String(shown.lastShot.correct) : undefined}
          data-distance={shown.lastShot?.moved}
          data-nominal={shown.lastShot?.nominal}
        >
          {shown.lastShot?.message ?? ''}
        </p>
        {over ? (
          <ResultPanel game={shown} againRef={againRef} onAgain={() => dispatch({ type: 'reset' })} />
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
            </div>
            <form className="answer-form" onSubmit={onSubmit} noValidate>
              {current && (
                <label
                  htmlFor="answer"
                  className="question-prompt"
                  data-testid="question-prompt"
                  data-question-id={current.question.id}
                  data-question-kind={current.kind}
                >
                  {current.question.prompt}
                </label>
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
                  aria-invalid={ui.emptyError ? 'true' : 'false'}
                  aria-describedby={ui.emptyError ? 'answer-error' : undefined}
                />
                <button type="submit" className="cta hit" data-testid="answer-submit" aria-disabled={flying ? 'true' : undefined}>
                  {flying ? 'Flying…' : 'Hit'}
                </button>
              </div>
              {ui.emptyError && (
                <p id="answer-error" className="error" data-testid="answer-error">
                  {EMPTY_ANSWER_MESSAGE}
                </p>
              )}
            </form>
          </section>
        )}
      </section>
      </div>
    </main>
  );
}

interface RevealProps {
  L: MapLayout;
  game: GameState;
  animate: boolean;
  onClose: () => void;
}

/** The reveal over the map, between the header and the sheet (§7.5). It never takes focus. */
function RevealLayer({ L, game, animate, onClose }: RevealProps) {
  const shot = game.lastShot!;
  const r = revealCopy(shot, game);
  const hero = r.size === 'hero';
  // At hole end the panel's top clears the cup by ≥ 40 px (the band starts at the header's
  // bottom, which is ≥ HEADER_MIN), and its bottom clears the sheet by ≥ 8 px (CSS padding).
  const top = r.holeOut ? Math.max(8, Math.round(L.pinY) + HOLE_END_REVEAL_GAP - HEADER_MIN) : 8;
  // On a hole-out the scrim starts just above the panel, so the lit green, flag and Holed tag stay bright.
  const scrim = r.holeOut
    ? { background: `linear-gradient(rgba(15, 23, 19, 0) ${top - 20}px, rgba(15, 23, 19, 0.7) ${top - 4}px)` }
    : undefined;
  return (
    <div className={`reveal-layer${hero ? ' hero' : ''}${r.holeOut ? ' hole-out' : ''}`} style={{ paddingTop: top, ...scrim }}>
      <section
        className={`reveal-card size-${r.size} tone-${r.tone}${animate ? ' fade-in' : ''}`}
        data-testid="reveal-card"
        data-tier={r.tier}
        data-correct={String(r.correct)}
        data-size={r.size}
        data-hole-out={r.holeOut ? 'true' : undefined}
        aria-label="Last shot"
      >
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
        {shot.tier === 'legendary' && animate && (
          <span className="sparkles" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <i key={i} className={`spark s${i}`} />
            ))}
          </span>
        )}
        <p className={`reveal-title t-${r.tone}`} data-testid="reveal-title">
          {r.title}
        </p>
        <p className="reveal-answer" data-testid="reveal-answer">
          {r.answer}
        </p>
        {r.yards && (
          <p className="reveal-yards" data-testid="reveal-yards">
            {r.yards}
          </p>
        )}
        {r.note && (
          <p className="reveal-note" data-testid="reveal-note">
            {r.note}
          </p>
        )}
        {r.share && (
          <p className="reveal-share" data-testid="reveal-share">
            {r.share}
          </p>
        )}
        {r.hazard && (
          <p className="reveal-hazard" data-testid="reveal-hazard">
            {r.hazard}
          </p>
        )}
        {r.fact && (
          <p className="reveal-fact" data-testid="reveal-fact">
            {r.fact}
          </p>
        )}
      </section>
    </div>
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
  return (
    <section
      className="hole-result"
      data-testid="hole-result"
      data-strokes={game.strokes}
      data-penalties={game.penalties}
      data-vs-par={score.vsPar}
      data-label={score.label}
      data-picked-up={game.pickedUp ? 'true' : 'false'}
      aria-labelledby="result-kicker"
    >
      <h2 id="result-kicker" className="result-kicker" data-testid="result-kicker">
        Hole complete
      </h2>
      <p className="answer-tally" data-testid="answer-tally" data-correct={game.correct} data-answered={game.answered}>
        {tallyText(game.correct, game.answered)}
      </p>
      <div className="score-row">
        <p className="result-score" data-testid="result-score">
          {game.strokes}
        </p>
        <div className="score-side">
          <p className="result-label" data-testid="result-label">
            {score.label} ({score.vsParText})
          </p>
          <p className="result-percentile" data-testid="result-percentile">
            Better than {percentile(game.strokes)}% of players
          </p>
          <p className="result-sample-note" data-testid="result-sample-note">
            {SAMPLE_NOTE}
          </p>
        </div>
      </div>
      {note && (
        <p className="result-note" data-testid="result-note">
          {note}
        </p>
      )}
      <button type="button" className="cta again" data-testid="play-again" ref={againRef} onClick={onAgain}>
        Play again
      </button>
    </section>
  );
}
