import { useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import {
  EMPTY_ANSWER_MESSAGE,
  clubLabel,
  currentClub,
  currentQuestion,
  initialState,
  isOver,
  submitAnswer,
  type GameState,
} from './game/engine';
import { HOLE, LIE_NAME, TIER_NAME, scoreFor } from './game/rules';
import { HoleStrip } from './ui/HoleStrip';

interface UiState {
  game: GameState;
  /** True after an empty submit, until the next non-empty submit (spec §5). */
  emptyError: boolean;
  /** Bumped on every stroke and reset, to drive focus. */
  turn: number;
}

type Action = { type: 'submit'; input: string } | { type: 'reset' };

const START: UiState = { game: initialState(), emptyError: false, turn: 0 };

function reducer(ui: UiState, action: Action): UiState {
  if (action.type === 'reset') return { game: initialState(), emptyError: false, turn: ui.turn + 1 };
  const r = submitAnswer(ui.game, action.input);
  if (!r.ok) return r.reason === 'empty' ? { ...ui, emptyError: true } : ui;
  return { game: r.state, emptyError: false, turn: ui.turn + 1 };
}

function shareText(count: number, players: number): string {
  const share = Math.round((count * 1000) / players) / 10;
  return `${count} of ${players.toLocaleString('en-GB')} players (${share}%) gave this answer.`;
}

export default function App() {
  const [ui, dispatch] = useReducer(reducer, START);
  const [answer, setAnswer] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);
  const { game } = ui;
  const over = isOver(game);
  const current = currentQuestion(game);
  const shot = game.lastShot;
  const score = scoreFor(game.strokes, game.pickedUp);

  // Focus: the answer box on load, after each stroke and after Play again; Play again when the hole ends.
  useEffect(() => {
    if (over) againRef.current?.focus();
    else inputRef.current?.focus();
  }, [ui.turn, over]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (over) return;
    dispatch({ type: 'submit', input: answer });
    if (answer.trim() !== '') setAnswer('');
  }

  function playAgain() {
    setAnswer('');
    dispatch({ type: 'reset' });
  }

  return (
    <div className="app">
      <header className="hole-header">
        <h1 data-testid="hole-name">
          {HOLE.course} — Hole {HOLE.number}, {HOLE.name}
        </h1>
        <p className="hole-meta">
          <span data-testid="hole-par" data-par={HOLE.par}>
            Par {HOLE.par}
          </span>
          <span aria-hidden="true"> · </span>
          <span data-testid="hole-yardage">{HOLE.yardage} yds</span>
        </p>
      </header>

      <main>
        <HoleStrip remaining={game.remaining} lie={game.lie} holed={game.holed} />

        {over && (
          <section className="card scorecard" aria-labelledby="scorecard-heading">
            <h2 id="scorecard-heading">Scorecard</h2>
            <p
              className="hole-result"
              data-testid="hole-result"
              data-strokes={game.strokes}
              data-vs-par={score.vsPar}
              data-label={score.label}
              data-picked-up={game.pickedUp ? 'true' : 'false'}
            >
              Hole complete: {game.strokes} strokes. {score.label} ({score.vsParText})
            </p>
            <table>
              <thead>
                <tr>
                  <th scope="col">Hole</th>
                  <th scope="col">Par</th>
                  <th scope="col">Strokes</th>
                  <th scope="col">Penalties</th>
                  <th scope="col">vs par</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{HOLE.number}</td>
                  <td>{HOLE.par}</td>
                  <td>{game.strokes}</td>
                  <td>{game.penalties}</td>
                  <td>{score.vsParText}</td>
                </tr>
              </tbody>
            </table>
            <button type="button" className="again" data-testid="play-again" ref={againRef} onClick={playAgain}>
              Play again
            </button>
          </section>
        )}

        <dl className="status">
          <div>
            <dt>To pin</dt>
            <dd data-testid="distance-to-pin" data-yards={game.holed ? 0 : game.remaining}>
              {game.holed ? 'Holed' : `${game.remaining} yds to pin`}
            </dd>
          </div>
          <div>
            <dt>Lie</dt>
            <dd data-testid="lie" data-lie={game.lie}>
              {LIE_NAME[game.lie]}
            </dd>
          </div>
          <div className="status-wide">
            <dt>Club</dt>
            <dd data-testid="club" data-club={currentClub(game)}>
              {clubLabel(game)}
            </dd>
          </div>
          <div>
            <dt>Strokes</dt>
            <dd data-testid="stroke-count" data-strokes={game.strokes}>
              Strokes: {game.strokes}
            </dd>
          </div>
          <div>
            <dt>Penalties</dt>
            <dd data-testid="penalty-count" data-penalties={game.penalties}>
              Penalties: {game.penalties}
            </dd>
          </div>
        </dl>

        <section className="card question" aria-labelledby="question-heading">
          <h2 id="question-heading">{over ? 'Hole over' : current?.kind === 'bunker' ? 'Bunker escape' : 'Your shot'}</h2>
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
          {game.lie === 'bunker' && !over && (
            <p className="bunker-attempt" data-testid="bunker-attempt" data-attempt={game.bunkerAttempt}>
              Escape attempt {game.bunkerAttempt} of 2
            </p>
          )}
          <form className="answer-form" onSubmit={onSubmit} noValidate>
            <label htmlFor="answer">Your answer</label>
            <div className="answer-row">
              <input
                id="answer"
                ref={inputRef}
                data-testid="answer-input"
                type="text"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                disabled={over}
                aria-invalid={ui.emptyError ? 'true' : 'false'}
                aria-describedby={ui.emptyError ? 'answer-error' : undefined}
              />
              <button type="submit" data-testid="answer-submit" disabled={over}>
                Hit
              </button>
            </div>
            {ui.emptyError && (
              <p id="answer-error" className="error" data-testid="answer-error">
                {EMPTY_ANSWER_MESSAGE}
              </p>
            )}
          </form>
        </section>

        <section className="card result" aria-labelledby="result-heading">
          <h2 id="result-heading">Last shot</h2>
          {shot && (
            <p className={`tier-badge tier-${shot.tier}`} aria-hidden="true">
              {shot.tier === 'miss' ? 'Miss' : shot.tier === 'escape' ? 'Escape' : TIER_NAME[shot.tier]}
              {shot.distance > 0 && shot.event !== 'putt' ? ` · ${shot.distance} yds` : ''}
            </p>
          )}
          <p
            className="shot-message"
            data-testid="shot-result"
            role="status"
            aria-live="polite"
            data-tier={shot?.tier}
            data-distance={shot?.distance}
          >
            {shot?.message ?? ''}
          </p>
          {shot?.count !== undefined && shot.players !== undefined && (
            <p className="share" data-testid="shot-share">
              {shareText(shot.count, shot.players)}
            </p>
          )}
          {!shot && <p className="hint">Rarer correct answers fly further.</p>}
        </section>

      </main>
    </div>
  );
}
