import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { normalise } from './game/match';
import { answersOfTier, fixture } from './game/questions';
import type { TierId } from './game/types';

let reduceMotion = true;
beforeEach(() => {
  // M2 §10: the M1 suite plays in calm weather (the app's default is the fixture's strong headwind).
  window.history.replaceState(null, '', '/?weather=calm');
  reduceMotion = true;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce') ? reduceMotion : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const byId = (id: string) => screen.getByTestId(id);
const attr = (id: string, name: string) => byId(id).getAttribute(name);

function answerOf(tier: TierId | 'any' | 'wrong'): string {
  if (tier === 'wrong') return 'xyzzy';
  const prompt = byId('question-prompt');
  const qid = prompt.getAttribute('data-question-id');
  if (prompt.getAttribute('data-question-kind') === 'bunker') return fixture.bunker.find((q) => q.id === qid)!.answers[0].text;
  const q = fixture.main.find((x) => x.id === qid)!;
  return tier === 'any' ? q.answers[0].text : answersOfTier(q, tier)[0].text;
}

async function startPlay(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.keyboard('{Enter}');
}

/** v4.1: every dismiss trigger waits out the reveal's 300 ms guard (`data-armed`), as the route harness does. */
async function armed() {
  await waitFor(() => expect(attr('reveal-card', 'data-armed')).toBe('true'), { timeout: 2000 });
}

/** v4: after a non-final landing the reveal is up and the prompt hidden; Escape dismisses it (§7.5). */
async function ready(user: ReturnType<typeof userEvent.setup>) {
  if (screen.queryByTestId('reveal-card')) {
    await armed();
    await user.keyboard('{Escape}');
  }
  expect(screen.queryByTestId('reveal-card')).toBeNull();
}

async function hit(user: ReturnType<typeof userEvent.setup>, tier: TierId | 'any' | 'wrong') {
  await ready(user);
  await user.type(byId('answer-input'), `${answerOf(tier)}{Enter}`);
}

describe('start screen (§7.1)', () => {
  it('shows the wordmark, tagline, pitch and today line; Tee off is focused and opens play with the input focused', async () => {
    const user = userEvent.setup();
    render(<App />);
    const wordmark = byId('wordmark');
    expect(wordmark.tagName).toBe('H1');
    expect(wordmark.textContent).toBe('Long Shot');
    expect(byId('tagline').textContent).toBe('A daily golf trivia round');
    expect(byId('pitch').textContent).toBe('Every right answer is a shot. The rarer it is, the further it flies.');
    expect(byId('today').textContent).toBe('Today: Gorsemoor Links · Hole 1, The Creek');
    expect(byId('how-it-works').tagName).toBe('DETAILS');
    expect(byId('how-it-works').querySelectorAll('p')).toHaveLength(5); // M2 §2.7 adds the wind sentence
    expect(byId('how-it-works').textContent).toContain('Each question has 20 seconds; running out counts as a wrong answer.');
    // v4 timer setting: before Tee off in the sheet, default On, described by its note.
    expect(byId('timer-toggle').textContent).toBe('Timer: On');
    expect(attr('timer-toggle', 'aria-pressed')).toBe('true');
    expect(byId('timer-note').textContent).toBe('20 seconds a question. Run out of time and it counts as a miss.');
    expect(document.getElementById(attr('timer-toggle', 'aria-describedby')!)).toBe(byId('timer-note'));
    expect(byId('timer-toggle').compareDocumentPosition(byId('tee-off')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.activeElement).toBe(byId('tee-off'));
    expect(screen.queryByTestId('hole-progress')).toBeNull();
    await user.keyboard('{Enter}');
    expect(screen.queryByTestId('start-screen')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
    expect(attr('play-screen', 'data-timed')).toBe('true');
    expect(attr('question-timer', 'data-timer-state')).toBe('running');
    expect(screen.queryByTestId('timer-toggle')).toBeNull();
  });
});

describe('play screen (§7.2–§7.6), reduced motion', () => {
  it('renders the start of play with every required hook (header, map, plates, sheet)', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    expect(byId('play-header').contains(byId('wordmark'))).toBe(true);
    expect(byId('wordmark').textContent).toBe('Long Shot');
    expect(byId('hole-name').textContent).toBe('Gorsemoor Links — Hole 1, The Creek');
    expect(byId('hole-par').textContent).toBe('Par 4');
    expect(byId('hole-yardage').textContent).toBe('440 yds');
    expect(byId('distance-to-pin').textContent).toBe('440 yds to pin');
    expect(attr('lie', 'data-lie')).toBe('tee');
    expect(byId('club').textContent).toBe('Driver');
    expect(byId('stroke-count').textContent).toBe('Strokes 0');
    expect(byId('penalty-count').hidden).toBe(true);
    expect(attr('penalty-count', 'data-penalties')).toBe('0');
    const progress = byId('hole-progress');
    expect(progress.getAttribute('role')).toBe('progressbar');
    expect(progress.getAttribute('aria-valuemax')).toBe('440');
    expect(progress.getAttribute('aria-valuenow')).toBe('0');
    expect(progress.getAttribute('aria-valuetext')).toBe('440 yds to pin');
    expect(progress.getAttribute('data-state')).toBe('idle');
    expect(screen.getAllByTestId('yard-sign').map((s) => s.getAttribute('data-yards'))).toEqual(['440', '300', '200', '100']);
    expect(screen.getAllByTestId('yard-sign').map((s) => s.textContent)).toEqual(['Tee 440', '300', '200', '100']);
    expect(byId('ball-marker').getAttribute('data-yards')).toBe('440');
    expect(byId('ball-tag').textContent).toBe('440 yds');
    // M2: the play view is the perspective canvas; lamps, pin and hazard plates are drawn on it, not DOM hooks.
    expect(byId('hole-view').tagName).toBe('CANVAS');
    expect(attr('hole-view', 'aria-hidden')).toBe('true');
    expect(screen.queryByTestId('map-lamp')).toBeNull();
    expect(screen.queryByTestId('hazard-legend')).toBeNull();
    expect(attr('play-screen', 'data-weather')).toBe('calm');
    expect(byId('weather-plate-sr').textContent).toBe('Weather: calm. No effect on distance.');
    expect(byId('play-sheet').contains(byId('question-card'))).toBe(true);
    expect(byId('question-kicker').textContent).toBe('Shot 1 · Rarer answers fly further');
    expect(attr('question-prompt', 'data-question-id')).toBe('m1-roi-counties');
    expect(byId('question-prompt').tagName).toBe('LABEL');
    expect(screen.getByLabelText('Name one of the 26 counties of the Republic of Ireland.')).toBe(byId('answer-input'));
    expect(byId('answer-submit').textContent).toBe('Hit');
    expect(attr('shot-result', 'role')).toBe('status');
    expect(attr('shot-result', 'aria-live')).toBe('polite');
    expect(byId('shot-result').textContent).toBe('');
    expect(byId('shot-result').hasAttribute('data-distance')).toBe(false);
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(screen.queryByTestId('yardage-counter')).toBeNull();
    expect(byId('motion-toggle').textContent).toBe('Motion: Off');
    expect(attr('motion-toggle', 'aria-pressed')).toBe('false');
  });

  it('status row is one ul of single-text-node items; Strokes is read once; no dt/dd; penalties appear only when ≥ 1', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    const row = byId('status-row');
    expect(row.tagName).toBe('UL');
    expect(row.getAttribute('aria-label')).toBe('Hole status');
    const text = row.textContent ?? '';
    expect(text.match(/Strokes/g)).toHaveLength(1);
    expect(text).not.toContain('·');
    expect(document.querySelectorAll('dt, dd')).toHaveLength(0);
    for (const li of row.querySelectorAll('li')) expect(li.childNodes).toHaveLength(1);
    await hit(user, 'uncommon');
    await hit(user, 'wrong');
    expect(byId('penalty-count').hidden).toBe(false);
    expect(byId('penalty-count').textContent).toBe('1 penalty');
    expect(byId('stroke-count').textContent).toBe('Strokes 3');
  });

  it('empty submit shows the error, sets aria-invalid and changes nothing', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    await user.type(byId('answer-input'), '   {Enter}');
    expect(byId('answer-error').textContent).toBe('Type an answer first.');
    expect(attr('answer-input', 'aria-invalid')).toBe('true');
    expect(attr('stroke-count', 'data-strokes')).toBe('0');
    expect(attr('distance-to-pin', 'data-yards')).toBe('440');
    await user.clear(byId('answer-input'));
    await hit(user, 'legendary');
    expect(screen.queryByTestId('answer-error')).toBeNull();
    expect(attr('answer-input', 'aria-invalid')).toBe('false');
  });

  it('birdie route: hero reveal, typing dismisses it, hole-out reveal, result sheet, then Play again resets', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    await hit(user, 'rare');
    expect(byId('shot-result').textContent).toBe('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    expect(attr('shot-result', 'data-tier')).toBe('rare');
    expect(attr('shot-result', 'data-correct')).toBe('true');
    expect(attr('shot-result', 'data-distance')).toBe('238');
    expect(attr('shot-result', 'data-nominal')).toBe('238');
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    expect(attr('hole-progress', 'data-anim-kind')).toBe('shot');
    expect(attr('hole-progress', 'aria-valuenow')).toBe('238');
    expect(attr('reveal-card', 'data-size')).toBe('hero');
    expect(attr('reveal-card', 'data-correct')).toBe('true');
    expect(byId('reveal-title').textContent).toBe('Rare');
    expect(byId('reveal-answer').textContent).toBe('“Mayo”');
    expect(byId('reveal-yards').textContent).toBe('+238 yds');
    expect(byId('reveal-share').textContent).toBe('2.6% of players gave this answer');
    expect(byId('reveal-note').textContent).toBe('A rare find: 85% of the club.');
    expect(screen.queryByTestId('reveal-fact')).toBeNull();
    expect(screen.queryByTestId('yardage-counter')).toBeNull();
    expect(byId('ball-tag').textContent).toBe('202 yds');
    expect(byId('question-kicker').textContent).toBe('Shot 2');
    expect(document.activeElement).toBe(byId('answer-input'));
    // v4: while the reveal is up the next prompt is not rendered; question-ready labels the input.
    expect(screen.queryByTestId('question-prompt')).toBeNull();
    expect(byId('question-ready').textContent).toBe('Next question in a moment. Press Enter to start now.');
    expect(screen.getByLabelText('Next question in a moment. Press Enter to start now.')).toBe(byId('answer-input'));
    expect(document.body.textContent).not.toContain('Name a US state');
    expect(attr('question-timer', 'data-timer-state')).toBe('paused');
    expect(attr('question-timer', 'data-time-left')).toBe('20');

    // One typed character dismisses the reveal and goes into the input; the live text stays.
    await armed();
    await user.type(byId('answer-input'), 'M');
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect((byId('answer-input') as HTMLInputElement).value).toBe('M');
    expect(attr('question-prompt', 'data-question-id')).toBe('m1-us-states-mno');
    expect(attr('question-timer', 'data-timer-state')).toBe('running');
    expect(byId('shot-result').textContent).toBe('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    await user.clear(byId('answer-input'));
    await hit(user, 'uncommon');
    expect(attr('club', 'data-club')).toBe('putter');
    expect(attr('lie', 'data-lie')).toBe('green');
    expect(attr('reveal-card', 'data-size')).toBe('card');
    await hit(user, 'popular');
    expect(byId('shot-result').textContent).toBe('Stroke 3: Popular answer. Holed out in 3.');
    // v4: one finished screen, no reveal at hole end; the putt is in result-last.
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Birdie!|Par!|Holed!/);
    expect(byId('result-last').textContent).toBe('Last putt: “France”, Popular answer, 20 yds.');
    expect(document.body.textContent).not.toContain('of players gave this answer');
    expect(attr('hole-result', 'data-timeouts')).toBe('0');
    expect(attr('hole-result', 'data-timed')).toBe('true');
    expect(screen.queryByTestId('result-timed-note')).toBeNull();
    expect(screen.queryByTestId('question-timer')).toBeNull();

    // Hole over (§7.6): the form is removed, not disabled.
    for (const id of ['question-card', 'answer-input', 'answer-submit', 'question-prompt']) expect(screen.queryByTestId(id)).toBeNull();
    expect(byId('club').hidden).toBe(true);
    expect(attr('club', 'data-club')).toBe('none');
    expect(byId('distance-to-pin').hidden).toBe(true);
    expect(byId('lie').textContent).toBe('Holed');
    expect(attr('lie', 'data-lie')).toBe('holed');
    expect(attr('hole-progress', 'aria-valuenow')).toBe('440');
    expect(attr('hole-progress', 'aria-valuetext')).toBe('Holed');
    expect(attr('ball-marker', 'data-holed')).toBe('true');
    expect(byId('ball-tag').textContent).toBe('Holed');
    const result = byId('hole-result');
    expect(result.getAttribute('data-strokes')).toBe('3');
    expect(result.getAttribute('data-penalties')).toBe('0');
    expect(result.getAttribute('data-vs-par')).toBe('-1');
    expect(result.getAttribute('data-label')).toBe('Birdie');
    expect(result.getAttribute('data-picked-up')).toBe('false');
    expect(byId('result-kicker').textContent).toBe('Hole complete');
    expect(byId('answer-tally').textContent).toBe('3 of 3 correct');
    // The tally comes before the score in the sheet.
    expect(byId('answer-tally').compareDocumentPosition(byId('result-score')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(byId('result-score').textContent).toBe('3');
    expect(byId('result-label').textContent).toBe('Birdie (-1)');
    expect(byId('result-percentile').textContent).toBe('Better than 94% of players');
    expect(byId('result-sample-note').textContent).toBe('Sample data: 1,000 practice players (M1)');
    expect(byId('result-note').textContent).toBe('Every answer right.');
    expect(document.activeElement).toBe(byId('play-again'));
    expect(document.body.textContent).not.toContain('+0 yds');

    // Post-M1 fix, tightened in M2 loop 2 (critic must-fix 1): presses straight after the final putt never wipe
    // the result: not a click, not a mashed Enter, and not a held Enter's auto-repeat once the guard is over.
    expect(attr('play-again', 'data-armed')).toBe('false');
    expect(attr('play-again', 'aria-disabled')).toBe('true');
    fireEvent.click(byId('play-again'));
    expect(byId('hole-result')).toBeTruthy();
    await user.keyboard('{Enter}');
    expect(byId('hole-result')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 350));
    await user.keyboard('{Enter}');
    expect(byId('hole-result')).toBeTruthy();
    await waitFor(() => expect(attr('play-again', 'data-armed')).toBe('true'), { timeout: 2000 });
    // Armed, but the key went down before the guard ended and only repeats now: ignored.
    fireEvent.keyDown(byId('play-again'), { key: 'Enter', repeat: true });
    fireEvent.click(byId('play-again'), { detail: 0 });
    expect(byId('hole-result')).toBeTruthy();
    expect(attr('stroke-count', 'data-strokes')).toBe('3');
    // Should-fix 2: that keydown disarmed it again; a fresh Enter right after it is ignored too.
    expect(attr('play-again', 'data-armed')).toBe('false');
    expect(attr('play-again', 'aria-disabled')).toBe('true');
    await user.keyboard('{Enter}');
    expect(byId('hole-result')).toBeTruthy();
    // After 400 ms of keyboard quiet it re-arms, and one Enter restarts.
    await waitFor(() => expect(attr('play-again', 'data-armed')).toBe('true'), { timeout: 2000 });
    expect(byId('play-again').hasAttribute('aria-disabled')).toBe(false);

    await user.keyboard('{Enter}');
    expect(attr('distance-to-pin', 'data-yards')).toBe('440');
    expect(attr('lie', 'data-lie')).toBe('tee');
    expect(attr('club', 'data-club')).toBe('driver');
    expect(attr('stroke-count', 'data-strokes')).toBe('0');
    expect(attr('question-prompt', 'data-question-id')).toBe('m1-roi-counties');
    expect(byId('shot-result').textContent).toBe('');
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(screen.queryByTestId('hole-result')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
    expect(attr('question-timer', 'data-timer-state')).toBe('running');
    expect(attr('question-timer', 'data-time-left')).toBe('20');
  });

  it('Escape and Close dismiss the reveal and keep focus in the input', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    await hit(user, 'popular');
    expect(attr('reveal-card', 'data-size')).toBe('card');
    expect(byId('reveal-note').textContent).toBe('Safe and correct: 30% of the club.');
    await armed();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
    await hit(user, 'popular');
    expect(byId('reveal-dismiss').textContent).toBe('Close');
    await armed();
    await user.click(byId('reveal-dismiss'));
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
    expect(byId('shot-result').textContent).toBe('Stroke 2: Popular answer. Driver 84 yds. 272 yds to pin, Fairway.');
  });

  it('bunker miss shows the hazard reveal and the escape attempt; a wrong escape is tier escape, not correct; Offaly shows its fact', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    await user.type(byId('answer-input'), 'Offaly{Enter}');
    expect(byId('reveal-title').textContent).toBe('Legendary');
    expect(attr('reveal-card', 'data-size')).toBe('hero');
    expect(byId('reveal-fact').textContent).toBe("Offaly was known as King's County until 1922.");
    await hit(user, 'wrong');
    expect(byId('reveal-title').textContent).toBe('Not accepted');
    expect(attr('reveal-card', 'data-correct')).toBe('false');
    expect(byId('reveal-answer').textContent).toBe('“xyzzy”');
    expect(byId('reveal-hazard').textContent).toBe('Bunker: escape question next');
    expect(screen.queryByTestId('reveal-yards')).toBeNull();
    expect(screen.queryByTestId('reveal-share')).toBeNull();
    expect(byId('question-kicker').textContent).toBe('Bunker escape');
    expect(byId('bunker-attempt').textContent).toBe('Escape attempt 1 of 2');
    await ready(user);
    expect(attr('question-prompt', 'data-question-kind')).toBe('bunker');
    expect(byId('club').textContent).toBe('Wedge');
    expect(attr('hole-progress', 'data-anim-kind')).toBe('miss-bunker');
    await hit(user, 'wrong');
    expect(attr('shot-result', 'data-tier')).toBe('escape');
    expect(attr('shot-result', 'data-correct')).toBe('false');
    expect(attr('reveal-card', 'data-tier')).toBe('escape');
    expect(attr('reveal-card', 'data-correct')).toBe('false');
    expect(byId('bunker-attempt').textContent).toBe('Escape attempt 2 of 2');
    expect(document.body.textContent).not.toContain('+0 yds');
  });

  it('pickup: 9 misses → Picked up, +5, 0 of 9 correct, no result note', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    for (let i = 0; i < 9; i++) await hit(user, 'wrong');
    expect(attr('hole-result', 'data-label')).toBe('Picked up');
    expect(attr('hole-result', 'data-vs-par')).toBe('5');
    expect(attr('hole-result', 'data-picked-up')).toBe('true');
    expect(byId('lie').textContent).toBe('Picked up');
    expect(attr('lie', 'data-lie')).toBe('picked-up');
    expect(attr('hole-progress', 'aria-valuetext')).toBe('Picked up, 440 yds to pin');
    expect(byId('answer-tally').textContent).toBe('0 of 9 correct');
    expect(screen.queryByTestId('result-note')).toBeNull();
    expect(byId('result-percentile').textContent).toBe('Better than 0% of players');
    expect(byId('shot-result').textContent).toMatch(/Picked up after 9 strokes\.$/);
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(screen.queryByTestId('result-last')).toBeNull();
  });

  it('answer secrecy: no accepted answer for question 1 is on screen at start or after a miss', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    const q1 = fixture.main[0];
    const forms = q1.answers.flatMap((a) => [a.text, ...a.aliases]);
    const check = () => {
      const text = normalise(document.body.textContent ?? '');
      for (const f of forms) {
        const re = new RegExp(`(^|[^\\p{L}])${normalise(f).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'u');
        expect(re.test(text), f).toBe(false);
      }
    };
    check();
    await hit(user, 'wrong');
    check();
  });
});

describe('shot animation (§8), motion on', () => {
  function type(value: string) {
    if (screen.queryByTestId('reveal-card')) {
      if (attr('reveal-card', 'data-armed') !== 'true') act(() => void vi.advanceTimersByTime(300)); // v4.1 guard
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    }
    const input = byId('answer-input');
    fireEvent.change(input, { target: { value } });
    fireEvent.submit(input.closest('form')!);
  }

  it('flight: flying state, input lock, stale text faded not changed, counter beside the ball, lands at 1300 ms', () => {
    reduceMotion = false;
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    expect(byId('motion-toggle').textContent).toBe('Motion: On');
    expect(attr('motion-toggle', 'aria-pressed')).toBe('true');
    type('xyzzy');
    act(() => void vi.advanceTimersByTime(1100));
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    const before = byId('shot-result').textContent;
    type('xyzzy');
    // A miss: no counter, no reveal, stale text faded with a class, text unchanged.
    expect(attr('hole-progress', 'data-state')).toBe('flying');
    expect(screen.queryByTestId('yardage-counter')).toBeNull();
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(byId('shot-result').className).toContain('is-stale');
    expect(byId('question-kicker').className).toContain('is-stale');
    expect(byId('shot-result').textContent).toBe(before);
    act(() => void vi.advanceTimersByTime(1010));
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    expect(byId('shot-result').className).not.toContain('is-stale');

    // A Rare shot from the rough (question 3): the counter rides beside the ball and never goes down.
    type('Netherlands');
    expect(attr('hole-progress', 'data-state')).toBe('flying');
    expect(attr('hole-progress', 'data-anim-kind')).toBe('shot');
    expect(byId('answer-input').hasAttribute('readonly')).toBe(true);
    expect(attr('answer-submit', 'aria-disabled')).toBe('true');
    expect(byId('answer-submit').textContent).toBe('Flying…');
    expect(screen.queryByTestId('ball-tag')).toBeNull();
    expect(attr('stroke-count', 'data-strokes')).toBe('2');
    // A second Enter during flight adds no stroke.
    fireEvent.submit(byId('answer-input').closest('form')!);
    let prev = 0;
    for (let t = 50; t < 1450; t += 50) { // M2 AC19: shots land at 1500 ms
      act(() => void vi.advanceTimersByTime(50));
      expect(attr('hole-progress', 'data-state')).toBe('flying');
      const v = Number(/^\+(\d+) yds$/.exec(byId('yardage-counter').textContent ?? '')![1]);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    act(() => void vi.advanceTimersByTime(110));
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    expect(screen.queryByTestId('yardage-counter')).toBeNull();
    expect(attr('shot-result', 'data-distance')).toBe('167');
    expect(byId('reveal-yards').textContent).toBe('+167 yds');
    expect(attr('stroke-count', 'data-strokes')).toBe('3');
    expect(byId('answer-input').hasAttribute('readonly')).toBe(false);
    expect((byId('answer-input') as HTMLInputElement).value).toBe('');
    expect(byId('answer-submit').textContent).toBe('Hit');
    expect(document.activeElement).toBe(byId('answer-input'));
  });

  it('Motion Off mid-flight lands at once with the final values; Motion Off skips flying on the next stroke', () => {
    reduceMotion = false;
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    type('Mayo');
    act(() => void vi.advanceTimersByTime(400));
    expect(attr('hole-progress', 'data-state')).toBe('flying');
    fireEvent.click(byId('motion-toggle'));
    expect(byId('motion-toggle').textContent).toBe('Motion: Off');
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    expect(byId('reveal-yards').textContent).toBe('+238 yds');
    expect(byId('shot-result').textContent).toBe('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    expect(screen.queryByTestId('yardage-counter')).toBeNull();
    // The cancelled timer does not land a second time.
    act(() => void vi.advanceTimersByTime(2000));
    expect(attr('stroke-count', 'data-strokes')).toBe('1');
    type('xyzzy');
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    expect(byId('shot-result').textContent).toBe('Stroke 2: Not accepted. In the water: 1 penalty stroke, ball dropped. 202 yds to pin.');
  });
});

describe('v4: reveal dismissal, timer and timer setting (§3.6, §7.1, §7.5, §7.9)', () => {
  it("owner's desktop bug: after a click on the panel or the map (focus on <body>), typing dismisses the reveal and the key reaches the input", async () => {
    const user = userEvent.setup();
    await startPlay(user);
    await hit(user, 'rare');
    await armed();
    // v4.1: a click inside the panel pins it (no dismissal), and keeps focus in the input.
    await user.click(byId('reveal-title'));
    expect(byId('reveal-card')).toBeTruthy();
    expect(attr('reveal-card', 'data-pinned')).toBe('true');
    expect(byId('reveal-pinned').textContent).toBe('Pinned');
    expect(document.activeElement).toBe(byId('answer-input'));
    // Focus somewhere that is not the input, as a mouse click on the page does on desktop.
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    await user.keyboard('O');
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
    expect((byId('answer-input') as HTMLInputElement).value).toBe('O');
  });

  it('a click outside the panel dismisses; a click on Hit only dismisses (no stroke, no error); focusing the input by click dismisses', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    await hit(user, 'popular');
    await armed();
    await user.click(byId('hole-progress'));
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));

    await hit(user, 'popular');
    await armed();
    await user.click(byId('answer-submit'));
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(attr('stroke-count', 'data-strokes')).toBe('2');
    expect(screen.queryByTestId('answer-error')).toBeNull();
    expect(byId('question-prompt')).toBeTruthy();

    await hit(user, 'popular');
    await armed();
    await user.keyboard('{Enter}'); // Enter only dismisses
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(attr('stroke-count', 'data-strokes')).toBe('3');
    expect(screen.queryByTestId('answer-error')).toBeNull();

    await hit(user, 'popular');
    await armed();
    (document.activeElement as HTMLElement).blur();
    await user.click(byId('answer-input'));
    expect(screen.queryByTestId('reveal-card')).toBeNull();
  });

  it('timer UI: ring between input and Hit, warnings at 10 s and 5 s, polite announcements, timeout at 20 s with "Time\'s up"', () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    const timer = byId('question-timer');
    expect(byId('answer-input').compareDocumentPosition(timer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(timer.compareDocumentPosition(byId('answer-submit')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(attr('question-timer', 'data-time-limit')).toBe('20');
    expect(attr('timer-label', 'aria-hidden')).toBe('true');
    expect(byId('timer-label').textContent).toBe('20');
    const desc = attr('answer-input', 'aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent).join(' ');
    expect(desc).toContain('20 seconds per question.');
    expect(attr('timer-announce', 'role')).toBe('status');
    expect(attr('timer-announce', 'aria-live')).toBe('polite');

    act(() => void vi.advanceTimersByTime(9999));
    expect(attr('question-timer', 'data-timer-state')).toBe('running');
    expect(attr('question-timer', 'data-time-left')).toBe('11');
    expect(screen.queryByTestId('timer-warning')).toBeNull();
    expect(byId('timer-announce').textContent).toBe('');
    act(() => void vi.advanceTimersByTime(1));
    expect(attr('question-timer', 'data-timer-state')).toBe('warning');
    expect(attr('question-timer', 'data-warning')).toBe('10');
    expect(byId('timer-warning').textContent).toBe('10 s left');
    expect(byId('timer-announce').textContent).toBe('Shot 1: 10 seconds left.');
    act(() => void vi.advanceTimersByTime(5000));
    expect(attr('question-timer', 'data-warning')).toBe('5');
    expect(attr('question-timer', 'data-time-left')).toBe('5');
    expect(byId('timer-warning').textContent).toBe('5 s left');
    expect(byId('timer-announce').textContent).toBe('Shot 1: 5 seconds left.');

    fireEvent.change(byId('answer-input'), { target: { value: 'Dub' } });
    act(() => void vi.advanceTimersByTime(5000));
    expect(attr('stroke-count', 'data-strokes')).toBe('1');
    expect(attr('shot-result', 'data-timeout')).toBe('true');
    expect(attr('shot-result', 'data-tier')).toBe('miss');
    expect(byId('shot-result').textContent).toBe("Stroke 1: Time's up. In the rough: next shot at 70%. 440 yds to pin.");
    expect(byId('reveal-title').textContent).toBe("Time's up");
    expect(attr('reveal-card', 'data-timeout')).toBe('true');
    expect(byId('reveal-hazard').textContent).toBe('Gorse rough: next shot at 70%');
    expect(screen.queryByTestId('reveal-answer')).toBeNull();
    expect((byId('answer-input') as HTMLInputElement).value).toBe('');
    expect(document.body.textContent).not.toContain('Dub');
    expect(attr('question-timer', 'data-timer-state')).toBe('paused');

    // The reveal goes by itself at 6 s; the next question and its clock start in the same render.
    act(() => void vi.advanceTimersByTime(5999));
    expect(byId('reveal-card')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(attr('question-prompt', 'data-question-id')).toBe('m1-us-states-mno');
    expect(attr('question-timer', 'data-timer-state')).toBe('running');
    expect(byId('timer-announce').textContent).toBe('');
    expect(document.activeElement).toBe(byId('answer-input'));
    act(() => void vi.advanceTimersByTime(1000));
    expect(attr('question-timer', 'data-time-left')).toBe('19');
  });

  it('hover pauses the reveal (data-dismiss-paused) and it resumes with at least 2 s', () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    fireEvent.change(byId('answer-input'), { target: { value: 'Mayo' } });
    fireEvent.submit(byId('answer-input').closest('form')!);
    act(() => void vi.advanceTimersByTime(5000));
    expect(attr('reveal-card', 'data-dismiss-paused')).toBe('false');
    fireEvent.pointerEnter(byId('reveal-card'), { pointerType: 'mouse' });
    expect(attr('reveal-card', 'data-dismiss-paused')).toBe('true');
    act(() => void vi.advanceTimersByTime(10000));
    expect(byId('reveal-card')).toBeTruthy();
    fireEvent.pointerLeave(byId('reveal-card'), { pointerType: 'mouse' });
    expect(attr('reveal-card', 'data-dismiss-paused')).toBe('false');
    act(() => void vi.advanceTimersByTime(1999));
    expect(byId('reveal-card')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByTestId('reveal-card')).toBeNull();
  });

  it('Timer: Off → an untimed round: no ring, warning, announcer or description; "Untimed" tag; never times out; result says "Untimed round · not ranked"', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(byId('timer-toggle'));
    expect(byId('timer-toggle').textContent).toBe('Timer: Off');
    expect(attr('timer-toggle', 'aria-pressed')).toBe('false');
    expect(byId('timer-note').textContent).toBe('Timer off: an untimed round, not entered on the global leaderboard.');
    await user.click(byId('timer-toggle'));
    expect(byId('timer-toggle').textContent).toBe('Timer: On');
    await user.click(byId('timer-toggle'));
    await user.click(byId('tee-off'));
    expect(attr('play-screen', 'data-timed')).toBe('false');
    for (const id of ['question-timer', 'timer-warning', 'timer-announce', 'timer-desc', 'timer-toggle']) expect(screen.queryByTestId(id)).toBeNull();
    expect(byId('untimed-tag').textContent).toBe('Untimed');
    expect(attr('answer-input', 'aria-describedby')).toBeNull();
    await hit(user, 'rare');
    await hit(user, 'uncommon');
    await hit(user, 'popular');
    expect(attr('hole-result', 'data-timed')).toBe('false');
    expect(attr('hole-result', 'data-timeouts')).toBe('0');
    // v4.1 (AC83): result-unranked in the percentile's place; no percentile, sample note or result-timed-note.
    expect(byId('result-unranked').textContent).toBe('Untimed round · not ranked');
    for (const id of ['result-percentile', 'result-sample-note', 'result-timed-note']) expect(screen.queryByTestId(id)).toBeNull();
    await user.keyboard('{Enter}'); // Play again keeps the setting
    expect(attr('play-screen', 'data-timed')).toBe('false');
    expect(screen.queryByTestId('question-timer')).toBeNull();
  });

  it('flight note: "Playing the shot…" only during a flight with motion on, aria-hidden, outside the live region', () => {
    reduceMotion = false;
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    expect(screen.queryByTestId('flight-note')).toBeNull();
    fireEvent.change(byId('answer-input'), { target: { value: 'Mayo' } });
    fireEvent.submit(byId('answer-input').closest('form')!);
    expect(byId('flight-note').textContent).toBe('Playing the shot…');
    expect(attr('flight-note', 'aria-hidden')).toBe('true');
    expect(byId('shot-result').contains(byId('flight-note'))).toBe(false);
    expect(attr('question-timer', 'data-timer-state')).toBe('paused');
    act(() => void vi.advanceTimersByTime(1500));
    expect(screen.queryByTestId('flight-note')).toBeNull();
  });
});

describe('v4.1: text events, Android keydown, guard, pin, last-shot (§7.5)', () => {
  function landRare() {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    fireEvent.change(byId('answer-input'), { target: { value: 'Mayo' } });
    fireEvent.submit(byId('answer-input').closest('form')!);
    expect(attr('reveal-card', 'data-armed')).toBe('false');
    act(() => void vi.advanceTimersByTime(299));
    expect(attr('reveal-card', 'data-armed')).toBe('false');
    act(() => void vi.advanceTimersByTime(1));
    expect(attr('reveal-card', 'data-armed')).toBe('true');
  }

  it('a beforeinput/input event (IME commit, dictation) dismisses the reveal and keeps the text', () => {
    landRare();
    const input = byId('answer-input') as HTMLInputElement;
    fireEvent(input, new InputEvent('beforeinput', { bubbles: true, data: 'Ohio', inputType: 'insertText' }));
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    fireEvent.change(input, { target: { value: 'Ohio' } });
    expect(input.value).toBe('Ohio');
    expect(byId('question-prompt')).toBeTruthy();
  });

  it('a keydown with key "Unidentified" / keyCode 229 (Android) dismisses and focuses the input', () => {
    landRare();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 'Unidentified', keyCode: 229 });
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
  });

  it('a paste aimed at Close is prevented and its text appended to the input', () => {
    landRare();
    const close = byId('reveal-dismiss');
    const ev = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: (t: string) => string } };
    ev.clipboardData = { getData: (t: string) => (t === 'text/plain' ? 'Kerry' : '') };
    act(() => void close.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(true);
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect((byId('answer-input') as HTMLInputElement).value).toBe('Kerry');
    expect(document.activeElement).toBe(byId('answer-input'));
  });

  it('a repeated Enter keydown is prevented (no submit); typing inside the guard lands at once and dismisses at +300', () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    const held = fireEvent.keyDown(byId('answer-input'), { key: 'Enter', repeat: true });
    expect(held).toBe(false); // default prevented: no implicit submission
    fireEvent.change(byId('answer-input'), { target: { value: 'Mayo' } });
    fireEvent.submit(byId('answer-input').closest('form')!);
    act(() => void vi.advanceTimersByTime(100));
    fireEvent.keyDown(byId('answer-input'), { key: 'k' });
    fireEvent.change(byId('answer-input'), { target: { value: 'k' } });
    expect(byId('reveal-card')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(199));
    expect(byId('reveal-card')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect((byId('answer-input') as HTMLInputElement).value).toBe('k');
    expect(attr('question-timer', 'data-time-left')).toBe('20');
    expect(attr('question-timer', 'data-timer-state')).toBe('running');
  });

  it('pin: a pointerdown on the panel shows "Pinned" and stops the countdown; last-shot shows after dismissal, plain text', () => {
    landRare();
    fireEvent.pointerDown(byId('reveal-title'), { pointerType: 'touch' });
    expect(attr('reveal-card', 'data-pinned')).toBe('true');
    expect(attr('reveal-card', 'data-dismiss-paused')).toBe('true');
    expect(byId('reveal-pinned').textContent).toBe('Pinned');
    act(() => void vi.advanceTimersByTime(60000));
    expect(byId('reveal-card')).toBeTruthy();
    expect(screen.queryByTestId('last-shot')).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    const line = byId('last-shot');
    expect(line.textContent).toBe('Last shot: “Mayo”, 2.6% of players.');
    expect(line.getAttribute('role')).toBeNull();
    expect(line.getAttribute('aria-live')).toBeNull();
    // An empty submit: the error takes the slot.
    fireEvent.submit(byId('answer-input').closest('form')!);
    expect(byId('answer-error')).toBeTruthy();
    expect(screen.queryByTestId('last-shot')).toBeNull();
  });
});

