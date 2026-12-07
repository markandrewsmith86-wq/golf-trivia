import { useEffect, useReducer, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { GAME_NAME, PITCH, TAGLINE, TODAY_LINE } from './brand';
import { animationPlan, counterAt, isMissKind, FLIGHT_MS, type AnimKind } from './game/anim';
import { SAMPLE_NOTE, percentile, revealFor, tallyText } from './game/display';
import {
  EMPTY_ANSWER_MESSAGE,
  clubLabel,
  currentClub,
  currentQuestion,
  initialState,
  isOver,
  lieStatus,
  submitAnswer,
  type GameState,
  type ShotResult,
} from './game/engine';
import { HOLE, scoreFor } from './game/rules';
import { HoleMap, HolePreview } from './ui/HoleMap';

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
  /** Bumped when focus should be re-applied (start, landing, reset). */
  focusTick: number;
}

type Action =
  | { type: 'start' }
  | { type: 'input'; value: string }
  | { type: 'submit'; motionOn: boolean }
  | { type: 'land'; flightId: number }
  | { type: 'reset' };

function fresh(screen: UiState['screen'], focusTick: number, flightId = 0): UiState {
  const game = initialState();
  return { screen, game, shown: game, phase: 'idle', flightId, input: '', emptyError: false, focusTick };
}

function reducer(ui: UiState, action: Action): UiState {
  switch (action.type) {
    case 'start':
      return fresh('play', ui.focusTick + 1);
    case 'reset':
      return fresh('play', ui.focusTick + 1, ui.flightId + 1);
    case 'input':
      return ui.phase === 'flying' ? ui : { ...ui, input: action.value };
    case 'submit': {
      if (ui.phase === 'flying') return ui; // input lock (§8.1)
      const r = submitAnswer(ui.game, ui.input);
      if (!r.ok) return r.reason === 'empty' ? { ...ui, emptyError: true } : ui;
      const plan = animationPlan(r.state.lastShot!.event, action.motionOn);
      const base = { ...ui, game: r.state, emptyError: false, animKind: plan.kind, flightId: ui.flightId + 1 };
      if (plan.landMs === 0) {
        return { ...base, shown: r.state, phase: 'landed', input: '', focusTick: ui.focusTick + 1 };
      }
      return { ...base, phase: 'flying' };
    }
    case 'land':
      if (ui.phase !== 'flying' || action.flightId !== ui.flightId) return ui;
      return { ...ui, shown: ui.game, phase: 'landed', input: '', focusTick: ui.focusTick + 1 };
  }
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

  const motionToggle = (
    <button
      type="button"
      className="motion-toggle"
      data-testid="motion-toggle"
      aria-pressed={motionOn ? 'true' : 'false'}
      onClick={() => setMotionOn((m) => !m)}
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
      <div className="start-art">
        <HolePreview />
      </div>
      <section className="sheet" aria-label="Start">
        <button type="button" className="cta" data-testid="tee-off" ref={teeRef} onClick={onTeeOff}>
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

interface PlayProps {
  ui: UiState;
  dispatch: (a: Action) => void;
  motionOn: boolean;
  motionToggle: ReactNode;
}

function PlayScreen({ ui, dispatch, motionOn, motionToggle }: PlayProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);
  const { shown, phase } = ui;
  const flying = phase === 'flying';
  const over = isOver(shown);
  const current = currentQuestion(shown);
  const t = useFlightClock(flying && motionOn, ui.flightId);
  const flyingShot = flying ? ui.game.lastShot : null;
  const lie = lieStatus(shown);

  // Focus (§7.7): the input after Tee off, every landing and Play again; Play again at hole end.
  useEffect(() => {
    if (isOver(ui.shown)) againRef.current?.focus();
    else inputRef.current?.focus();
  }, [ui.focusTick, ui.shown]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    dispatch({ type: 'submit', motionOn });
  }

  return (
    <main className="play-screen" data-testid="play-screen">
      <header className="top-bar">
        <h1 className="wordmark wordmark-small" data-testid="wordmark">
          {GAME_NAME}
        </h1>
        {motionToggle}
      </header>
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
        <li data-testid="distance-to-pin" data-yards={shown.holed ? 0 : shown.remaining}>
          {shown.holed ? 'Holed' : `${shown.remaining} yds to pin`}
        </li>
        <li data-testid="lie" data-lie={lie.id}>
          {lie.text}
        </li>
        <li data-testid="club" data-club={currentClub(shown)}>
          {clubLabel(shown)}
        </li>
        <li data-testid="stroke-count" data-strokes={shown.strokes}>
          {`Strokes: ${shown.strokes}`}
        </li>
        <li data-testid="penalty-count" data-penalties={shown.penalties}>
          {`Penalties: ${shown.penalties}`}
        </li>
      </ul>

      <div className="play-grid">
        <div className="left-col">
          {over ? (
            <ResultPanel game={shown} againRef={againRef} onAgain={() => dispatch({ type: 'reset' })} />
          ) : (
            <section className="question-card" data-testid="question-card" aria-labelledby="question-heading">
              <h2 id="question-heading" className="card-kicker">
                {current?.kind === 'bunker' ? 'Bunker escape' : `Shot ${shown.strokes + 1}`}
              </h2>
              {current && (
                <p
                  className="prompt"
                  data-testid="question-prompt"
                  data-question-id={current.question.id}
                  data-question-kind={current.kind}
                >
                  {current.question.prompt}
                </p>
              )}
              {shown.lie === 'bunker' && (
                <p className="bunker-attempt" data-testid="bunker-attempt" data-attempt={shown.bunkerAttempt}>
                  Escape attempt {shown.bunkerAttempt} of 2
                </p>
              )}
              <form className="answer-form" onSubmit={onSubmit} noValidate>
                <label htmlFor="answer">Your answer</label>
                <input
                  id="answer"
                  ref={inputRef}
                  data-testid="answer-input"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  value={ui.input}
                  readOnly={flying}
                  onChange={(e) => dispatch({ type: 'input', value: e.target.value })}
                  aria-invalid={ui.emptyError ? 'true' : 'false'}
                  aria-describedby={ui.emptyError ? 'answer-error' : undefined}
                />
                <button type="submit" className="cta hit" data-testid="answer-submit" aria-disabled={flying ? 'true' : undefined}>
                  {flying ? 'Flying…' : 'Hit'}
                </button>
                {ui.emptyError && (
                  <p id="answer-error" className="error" data-testid="answer-error">
                    {EMPTY_ANSWER_MESSAGE}
                  </p>
                )}
              </form>
            </section>
          )}

          {flyingShot ? (
            <FlightCounter shot={flyingShot} t={t} />
          ) : (
            shown.lastShot ? (
              <RevealCard key={ui.flightId} shot={shown.lastShot} animate={motionOn} />
            ) : (
              <RarityHint />
            )
          )}

          <p
            className="shot-result"
            data-testid="shot-result"
            role="status"
            aria-live="polite"
            data-tier={shown.lastShot?.tier}
            data-distance={shown.lastShot?.moved}
            data-nominal={shown.lastShot?.nominal}
          >
            {shown.lastShot?.message ?? ''}
          </p>
        </div>

        <HoleMap
          lie={lie.id}
          remaining={shown.remaining}
          holed={shown.holed}
          state={phase}
          animKind={ui.animKind}
          motionOn={motionOn}
          flight={flyingShot && ui.animKind ? { kind: ui.animKind, from: flyingShot.from, to: flyingShot.to, t } : null}
        />
      </div>

      <ul className="hazard-legend" data-testid="hazard-legend" aria-label="Map legend">
        <li>
          <span className="swatch sw-rough" aria-hidden="true" />
          Gorse rough 440–341 yds
        </li>
        <li>
          <span className="swatch sw-water" aria-hidden="true" />
          Heron Creek (water) 340–201 yds
        </li>
        <li>
          <span className="swatch sw-sand" aria-hidden="true" />
          Bunkers 200–31 yds
        </li>
        <li>
          <span className="swatch sw-green" aria-hidden="true" />
          Green 30–0 yds
        </li>
      </ul>
    </main>
  );
}

const LADDER = [
  ['legendary', 'Legendary', 'under 1%', '100%'],
  ['rare', 'Rare', '1–5%', '85%'],
  ['uncommon', 'Uncommon', '5–20%', '65%'],
  ['common', 'Common', '20–40%', '45%'],
  ['popular', 'Popular', 'over 40%', '30%'],
] as const;

/** Before the first stroke the reveal slot explains the rarity ladder (players who gave the answer → club %). */
function RarityHint() {
  return (
    <section className="hint-card" aria-labelledby="hint-heading">
      <h2 id="hint-heading" className="card-kicker">
        Rarer flies further
      </h2>
      <ul className="ladder">
        {LADDER.map(([id, name, share, club]) => (
          <li key={id}>
            <span className={`t-${id}`}>{name}</span>
            <span>{share}</span>
            <span className="pct">{club}</span>
          </li>
        ))}
      </ul>
      <p>Share of players giving your answer, and how much of the club you get.</p>
    </section>
  );
}

/** During flight the reveal slot shows only the ticking yardage counter (§8.1 step 2). */
function FlightCounter({ shot, t }: { shot: ShotResult; t: number }) {
  const miss = isMissKind(animationPlan(shot.event, true).kind);
  const text = shot.event === 'putt' && t >= FLIGHT_MS ? 'Holed!' : `+${counterAt(miss ? 0 : shot.moved, t)} yds`;
  return (
    <section className="reveal-card flying" data-testid="reveal-card" aria-label="Shot in flight">
      <p className="yardage-counter" data-testid="yardage-counter">
        {text}
      </p>
    </section>
  );
}

function RevealCard({ shot, animate }: { shot: ShotResult; animate: boolean }) {
  const r = revealFor(shot);
  return (
    <section
      className={`reveal-card tone-${r.tone}${animate ? ' fade-in' : ''}`}
      data-testid="reveal-card"
      data-tier={shot.tier}
      aria-label="Last shot"
    >
      {r.tone === 'legendary' && animate && (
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
      <p className="yardage-counter" data-testid="yardage-counter">
        {r.counter}
      </p>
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
  return (
    <section
      className="hole-result"
      data-testid="hole-result"
      data-strokes={game.strokes}
      data-vs-par={score.vsPar}
      data-label={score.label}
      data-picked-up={game.pickedUp ? 'true' : 'false'}
      aria-labelledby="result-heading"
    >
      <h2 id="result-heading" className="card-kicker">
        Hole complete
      </h2>
      <p className="result-score" data-testid="result-score">
        {game.strokes}
      </p>
      <p className="result-label" data-testid="result-label">
        {score.label} ({score.vsParText})
      </p>
      <p className="result-percentile" data-testid="result-percentile">
        Better than {percentile(game.strokes)}% of players
      </p>
      <p className="result-sample-note" data-testid="result-sample-note">
        {SAMPLE_NOTE}
      </p>
      <p className="answer-tally" data-testid="answer-tally" data-correct={game.correct} data-answered={game.answered}>
        {tallyText(game.correct, game.answered)}
      </p>
      <button type="button" className="cta again" data-testid="play-again" ref={againRef} onClick={onAgain}>
        Play again
      </button>
    </section>
  );
}
