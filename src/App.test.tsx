import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { normalise } from './game/match';
import { answersOfTier, fixture } from './game/questions';
import type { TierId } from './game/types';

let reduceMotion = true;
beforeEach(() => {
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

async function hit(user: ReturnType<typeof userEvent.setup>, tier: TierId | 'any' | 'wrong') {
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
    expect(byId('how-it-works').querySelectorAll('p')).toHaveLength(3);
    expect(document.activeElement).toBe(byId('tee-off'));
    expect(screen.queryByTestId('hole-progress')).toBeNull();
    await user.keyboard('{Enter}');
    expect(screen.queryByTestId('start-screen')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
  });
});

describe('play screen (§7.2–§7.6), reduced motion', () => {
  it('renders the start of play with every required hook', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    expect(byId('wordmark').textContent).toBe('Long Shot');
    expect(byId('hole-name').textContent).toBe('Gorsemoor Links — Hole 1, The Creek');
    expect(byId('hole-par').textContent).toBe('Par 4');
    expect(byId('hole-yardage').textContent).toBe('440 yds');
    expect(byId('distance-to-pin').textContent).toBe('440 yds to pin');
    expect(attr('lie', 'data-lie')).toBe('tee');
    expect(byId('club').textContent).toBe('Driver (280 yds)');
    expect(byId('stroke-count').textContent).toBe('Strokes: 0');
    expect(byId('penalty-count').textContent).toBe('Penalties: 0');
    const progress = byId('hole-progress');
    expect(progress.getAttribute('role')).toBe('progressbar');
    expect(progress.getAttribute('aria-valuemax')).toBe('440');
    expect(progress.getAttribute('aria-valuenow')).toBe('0');
    expect(progress.getAttribute('data-state')).toBe('idle');
    expect(screen.getAllByTestId('yard-sign').map((s) => s.getAttribute('data-yards'))).toEqual(['440', '300', '200', '100']);
    expect(screen.getAllByTestId('yard-sign').map((s) => s.textContent)).toEqual(['Tee 440', '300', '200', '100']);
    expect(byId('ball-marker').getAttribute('data-yards')).toBe('440');
    expect(byId('ball-tag').textContent).toBe('440 yds');
    expect(byId('pin-flag')).toBeTruthy();
    expect(attr('question-prompt', 'data-question-id')).toBe('m1-roi-counties');
    expect(screen.getByLabelText('Your answer')).toBe(byId('answer-input'));
    expect(byId('answer-submit').textContent).toBe('Hit');
    expect(attr('shot-result', 'role')).toBe('status');
    expect(attr('shot-result', 'aria-live')).toBe('polite');
    expect(byId('shot-result').textContent).toBe('');
    expect(byId('shot-result').hasAttribute('data-distance')).toBe(false);
    expect(screen.queryByTestId('reveal-card')).toBeNull();
    expect(byId('motion-toggle').textContent).toBe('Motion: Off');
    expect(attr('motion-toggle', 'aria-pressed')).toBe('false');
    expect(byId('hazard-legend').textContent).toContain('Heron Creek (water) 340–201 yds');
  });

  it('status row is one ul; Strokes and Penalties are each read once; no dt/dd', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    const row = byId('status-row');
    expect(row.tagName).toBe('UL');
    expect(row.getAttribute('aria-label')).toBe('Hole status');
    const text = row.textContent ?? '';
    expect(text.match(/Strokes/g)).toHaveLength(1);
    expect(text.match(/Penalties/g)).toHaveLength(1);
    expect(document.querySelectorAll('dt, dd')).toHaveLength(0);
    for (const li of row.querySelectorAll('li')) expect(li.childNodes).toHaveLength(1);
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

  it('birdie route: hooks, reveal card, hole over, result panel, then Play again resets', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    await hit(user, 'rare');
    expect(byId('shot-result').textContent).toBe('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    expect(attr('shot-result', 'data-tier')).toBe('rare');
    expect(attr('shot-result', 'data-distance')).toBe('238');
    expect(attr('shot-result', 'data-nominal')).toBe('238');
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    expect(attr('hole-progress', 'data-anim-kind')).toBe('shot');
    expect(attr('hole-progress', 'aria-valuenow')).toBe('238');
    expect(byId('reveal-title').textContent).toBe('Rare');
    expect(byId('reveal-answer').textContent).toBe('“Mayo”');
    expect(byId('yardage-counter').textContent).toBe('+238 yds');
    expect(byId('reveal-share').textContent).toBe('2.6% of players gave this answer');
    expect(screen.queryByTestId('reveal-fact')).toBeNull();
    expect(byId('ball-tag').textContent).toBe('202 yds');
    expect(document.activeElement).toBe(byId('answer-input'));

    await hit(user, 'uncommon');
    expect(attr('club', 'data-club')).toBe('putter');
    expect(attr('lie', 'data-lie')).toBe('green');
    await hit(user, 'popular');
    expect(byId('shot-result').textContent).toBe('Stroke 3: Popular answer. Holed out in 3.');
    expect(byId('yardage-counter').textContent).toBe('Holed!');

    // Hole over (§7.6): the form is removed, not disabled.
    for (const id of ['question-card', 'answer-input', 'answer-submit', 'question-prompt']) expect(screen.queryByTestId(id)).toBeNull();
    expect(byId('club').textContent).toBe('—');
    expect(attr('club', 'data-club')).toBe('none');
    expect(byId('lie').textContent).toBe('Holed');
    expect(attr('lie', 'data-lie')).toBe('holed');
    expect(byId('distance-to-pin').textContent).toBe('Holed');
    expect(attr('hole-progress', 'aria-valuenow')).toBe('440');
    expect(byId('ball-tag').textContent).toBe('Holed');
    const result = byId('hole-result');
    expect(result.getAttribute('data-strokes')).toBe('3');
    expect(result.getAttribute('data-vs-par')).toBe('-1');
    expect(result.getAttribute('data-label')).toBe('Birdie');
    expect(result.getAttribute('data-picked-up')).toBe('false');
    expect(byId('result-score').textContent).toBe('3');
    expect(byId('result-label').textContent).toBe('Birdie (-1)');
    expect(byId('result-percentile').textContent).toBe('Better than 94% of players');
    expect(byId('result-sample-note').textContent).toBe('Sample data: 1,000 practice players (M1)');
    expect(byId('answer-tally').textContent).toBe('3 of 3 answered correctly');
    expect(document.activeElement).toBe(byId('play-again'));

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
  });

  it('bunker miss shows the hazard reveal and the escape attempt; Offaly shows its fact', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    await user.type(byId('answer-input'), 'Offaly{Enter}');
    expect(byId('reveal-title').textContent).toBe('Legendary');
    expect(byId('reveal-fact').textContent).toBe("Offaly was known as King's County until 1922.");
    await hit(user, 'wrong');
    expect(byId('reveal-title').textContent).toBe('Not accepted');
    expect(byId('reveal-answer').textContent).toBe('“xyzzy”');
    expect(byId('reveal-hazard').textContent).toBe('Bunker: escape question next');
    expect(byId('bunker-attempt').textContent).toBe('Escape attempt 1 of 2');
    expect(attr('question-prompt', 'data-question-kind')).toBe('bunker');
    expect(byId('club').textContent).toBe('Wedge (bunker escape)');
    expect(attr('hole-progress', 'data-anim-kind')).toBe('miss-bunker');
  });

  it('pickup: 9 misses → Picked up, +5, 0 of 9 answered correctly', async () => {
    const user = userEvent.setup();
    await startPlay(user);
    for (let i = 0; i < 9; i++) await hit(user, 'wrong');
    expect(attr('hole-result', 'data-label')).toBe('Picked up');
    expect(attr('hole-result', 'data-vs-par')).toBe('5');
    expect(attr('hole-result', 'data-picked-up')).toBe('true');
    expect(byId('lie').textContent).toBe('Picked up');
    expect(attr('lie', 'data-lie')).toBe('picked-up');
    expect(byId('answer-tally').textContent).toBe('0 of 9 answered correctly');
    expect(byId('result-percentile').textContent).toBe('Better than 0% of players');
    expect(byId('shot-result').textContent).toMatch(/Picked up after 9 strokes\.$/);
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
    const input = byId('answer-input');
    fireEvent.change(input, { target: { value } });
    fireEvent.submit(input.closest('form')!);
  }

  it('flight: flying state, input lock, monotone counter, lands at 1300 ms; text updates only at landing', () => {
    reduceMotion = false;
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    expect(byId('motion-toggle').textContent).toBe('Motion: On');
    expect(attr('motion-toggle', 'aria-pressed')).toBe('true');
    type('Mayo');
    expect(attr('hole-progress', 'data-state')).toBe('flying');
    expect(attr('hole-progress', 'data-anim-kind')).toBe('shot');
    expect(byId('answer-input').hasAttribute('readonly')).toBe(true);
    expect(attr('answer-submit', 'aria-disabled')).toBe('true');
    expect(byId('answer-submit').textContent).toBe('Flying…');
    expect(byId('shot-result').textContent).toBe('');
    expect(attr('stroke-count', 'data-strokes')).toBe('0');
    // A second Enter during flight adds no stroke.
    fireEvent.submit(byId('answer-input').closest('form')!);
    let prev = 0;
    for (let t = 50; t < 1300; t += 50) {
      act(() => void vi.advanceTimersByTime(50));
      if (t < 1300 - 50) {
        expect(attr('hole-progress', 'data-state')).toBe('flying');
        const v = Number(/\+(\d+) yds/.exec(byId('yardage-counter').textContent ?? '')![1]);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
    act(() => void vi.advanceTimersByTime(60));
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    expect(byId('yardage-counter').textContent).toBe('+238 yds');
    expect(byId('shot-result').textContent).toBe('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    expect(attr('stroke-count', 'data-strokes')).toBe('1');
    expect(byId('answer-input').hasAttribute('readonly')).toBe(false);
    expect((byId('answer-input') as HTMLInputElement).value).toBe('');
    expect(byId('answer-submit').textContent).toBe('Hit');
    expect(document.activeElement).toBe(byId('answer-input'));
  });

  it('a miss lands at 1000 ms with kind miss-rough; Motion Off makes the next stroke skip flying', () => {
    reduceMotion = false;
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(byId('tee-off'));
    type('xyzzy');
    expect(attr('hole-progress', 'data-anim-kind')).toBe('miss-rough');
    act(() => void vi.advanceTimersByTime(990));
    expect(attr('hole-progress', 'data-state')).toBe('flying');
    act(() => void vi.advanceTimersByTime(20));
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    fireEvent.click(byId('motion-toggle'));
    expect(byId('motion-toggle').textContent).toBe('Motion: Off');
    type('xyzzy');
    expect(attr('hole-progress', 'data-state')).toBe('landed');
    expect(byId('shot-result').textContent).toBe('Stroke 2: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
  });
});
