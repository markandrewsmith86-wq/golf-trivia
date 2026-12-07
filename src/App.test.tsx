import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { answersOfTier, fixture } from './game/questions';
import { normalise } from './game/match';
import type { TierId } from './game/types';

afterEach(cleanup);

const byId = (id: string) => screen.getByTestId(id);
const attr = (id: string, name: string) => byId(id).getAttribute(name);

function answerOf(tier: TierId | 'any' | 'wrong'): string {
  if (tier === 'wrong') return 'xyzzy';
  const prompt = byId('question-prompt');
  const qid = prompt.getAttribute('data-question-id');
  if (prompt.getAttribute('data-question-kind') === 'bunker') {
    return fixture.bunker.find((q) => q.id === qid)!.answers[0].text;
  }
  const q = fixture.main.find((x) => x.id === qid)!;
  return tier === 'any' ? q.answers[0].text : answersOfTier(q, tier)[0].text;
}

async function hit(user: ReturnType<typeof userEvent.setup>, tier: TierId | 'any' | 'wrong') {
  await user.type(byId('answer-input'), `${answerOf(tier)}{Enter}`);
}

describe('App (DOM hooks from §7)', () => {
  it('renders the start state with every required data hook', () => {
    render(<App />);
    expect(byId('hole-name').textContent).toBe('Gorsemoor Links — Hole 1, The Creek');
    expect(byId('hole-par').textContent).toBe('Par 4');
    expect(attr('hole-par', 'data-par')).toBe('4');
    expect(byId('hole-yardage').textContent).toBe('400 yds');
    expect(byId('distance-to-pin').textContent).toBe('400 yds to pin');
    expect(attr('distance-to-pin', 'data-yards')).toBe('400');
    expect(byId('lie').textContent).toBe('Tee');
    expect(attr('lie', 'data-lie')).toBe('tee');
    expect(byId('club').textContent).toBe('Driver (280 yds)');
    expect(attr('club', 'data-club')).toBe('driver');
    expect(byId('stroke-count').textContent).toBe('Strokes: 0');
    expect(attr('stroke-count', 'data-strokes')).toBe('0');
    expect(byId('penalty-count').textContent).toBe('Penalties: 0');
    expect(attr('penalty-count', 'data-penalties')).toBe('0');
    const progress = byId('hole-progress');
    expect(progress.getAttribute('role')).toBe('progressbar');
    expect(progress.getAttribute('aria-valuemin')).toBe('0');
    expect(progress.getAttribute('aria-valuemax')).toBe('400');
    expect(progress.getAttribute('aria-valuenow')).toBe('0');
    expect(progress.getAttribute('aria-label')).toBe('Hole progress');
    expect(attr('question-prompt', 'data-question-id')).toBe('m1-ireland-counties');
    expect(attr('question-prompt', 'data-question-kind')).toBe('main');
    expect(screen.getByLabelText('Your answer')).toBe(byId('answer-input'));
    expect(byId('answer-submit').textContent).toBe('Hit');
    const result = byId('shot-result');
    expect(result.getAttribute('role')).toBe('status');
    expect(result.getAttribute('aria-live')).toBe('polite');
    expect(result.textContent).toBe('');
    expect(screen.queryByTestId('hole-result')).toBeNull();
    expect(screen.queryByTestId('play-again')).toBeNull();
    expect(screen.queryByTestId('bunker-attempt')).toBeNull();
    expect(screen.queryByTestId('answer-error')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
  });

  it('AC19 (DOM): an empty submit shows the error, sets aria-invalid and changes nothing', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(byId('answer-input'), '   {Enter}');
    expect(byId('answer-error').textContent).toBe('Type an answer first.');
    expect(attr('answer-input', 'aria-invalid')).toBe('true');
    expect(attr('stroke-count', 'data-strokes')).toBe('0');
    expect(attr('distance-to-pin', 'data-yards')).toBe('400');
    expect(attr('question-prompt', 'data-question-id')).toBe('m1-ireland-counties');
    await user.clear(byId('answer-input'));
    await hit(user, 'legendary');
    expect(screen.queryByTestId('answer-error')).toBeNull();
    expect(attr('answer-input', 'aria-invalid')).toBe('false');
  });

  it('bogey-via-bunker route updates every hook, then Play again resets', async () => {
    const user = userEvent.setup();
    render(<App />);
    await hit(user, 'legendary');
    expect(byId('shot-result').textContent).toMatch(/^Legendary answer\. Driver 280 yds\. 120 yds to pin, Fairway\.$/);
    expect(attr('shot-result', 'data-tier')).toBe('legendary');
    expect(attr('shot-result', 'data-distance')).toBe('280');
    expect(attr('club', 'data-club')).toBe('iron');
    expect(attr('hole-progress', 'aria-valuenow')).toBe('280');
    expect(document.activeElement).toBe(byId('answer-input'));

    await hit(user, 'wrong');
    expect(attr('lie', 'data-lie')).toBe('bunker');
    expect(attr('question-prompt', 'data-question-kind')).toBe('bunker');
    expect(byId('bunker-attempt').textContent).toBe('Escape attempt 1 of 2');
    expect(attr('bunker-attempt', 'data-attempt')).toBe('1');
    expect(byId('club').textContent).toBe('Wedge (bunker escape)');
    expect(attr('club', 'data-club')).toBe('wedge');
    expect(attr('shot-result', 'data-tier')).toBe('miss');

    await hit(user, 'any');
    expect(screen.queryByTestId('bunker-attempt')).toBeNull();
    expect(attr('shot-result', 'data-tier')).toBe('escape');
    expect(byId('shot-result').textContent).toBe('Out of the bunker. 70 yds to pin, Fairway.');

    await hit(user, 'rare');
    expect(attr('distance-to-pin', 'data-yards')).toBe('3');
    expect(byId('club').textContent).toBe('Putter');
    await hit(user, 'any');

    const result = byId('hole-result');
    expect(result.textContent).toBe('Hole complete: 5 strokes. Bogey (+1)');
    expect(result.getAttribute('data-strokes')).toBe('5');
    expect(result.getAttribute('data-vs-par')).toBe('1');
    expect(result.getAttribute('data-label')).toBe('Bogey');
    expect(result.getAttribute('data-picked-up')).toBe('false');
    expect(byId('distance-to-pin').textContent).toBe('Holed');
    expect(attr('distance-to-pin', 'data-yards')).toBe('0');
    expect(attr('hole-progress', 'aria-valuenow')).toBe('400');
    expect(screen.queryByTestId('question-prompt')).toBeNull();
    expect((byId('answer-input') as HTMLInputElement).disabled).toBe(true);
    expect((byId('answer-submit') as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(byId('play-again'));

    await user.keyboard('{Enter}');
    expect(attr('distance-to-pin', 'data-yards')).toBe('400');
    expect(attr('lie', 'data-lie')).toBe('tee');
    expect(attr('club', 'data-club')).toBe('driver');
    expect(attr('stroke-count', 'data-strokes')).toBe('0');
    expect(attr('penalty-count', 'data-penalties')).toBe('0');
    expect(attr('question-prompt', 'data-question-id')).toBe('m1-ireland-counties');
    expect(byId('shot-result').textContent).toBe('');
    expect(screen.queryByTestId('hole-result')).toBeNull();
    expect(document.activeElement).toBe(byId('answer-input'));
  });

  it('answer secrecy: no accepted answer for question 1 appears on screen at start or after a miss', async () => {
    const user = userEvent.setup();
    render(<App />);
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
