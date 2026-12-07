/**
 * AC24–AC28, AC32, AC36: the three scripted routes of specs/M1.md §8, with the exact per-stroke
 * values from the §8 tables asserted literally (and every other hook checked against the model).
 */
import { test, expect, type Page } from '@playwright/test';
import { Model, expectStartState, shot, stroke, tid, type Step } from './support';

interface Row { step: Step; q: string; yards: number; lie: string; nextClub: string | null; msg: string }

const BIRDIE: Row[] = [
  { step: 'legendary', q: 'm1-ireland-counties', yards: 120, lie: 'fairway', nextClub: 'iron', msg: 'Legendary answer. Driver 280 yds. 120 yds to pin, Fairway.' },
  { step: 'legendary', q: 'm1-us-states', yards: 3, lie: 'green', nextClub: 'putter', msg: 'Legendary answer. Iron 180 yds. 3 yds to pin, Green.' },
  { step: 'any', q: 'm1-eu-members', yards: 0, lie: '', nextClub: null, msg: 'Popular answer. Holed out in 3.' },
];
const PAR: Row[] = [
  { step: 'rare', q: 'm1-ireland-counties', yards: 162, lie: 'fairway', nextClub: 'iron', msg: 'Rare answer. Driver 238 yds. 162 yds to pin, Fairway.' },
  { step: 'common', q: 'm1-us-states', yards: 81, lie: 'fairway', nextClub: 'wedge', msg: 'Common answer. Iron 81 yds. 81 yds to pin, Fairway.' },
  { step: 'legendary', q: 'm1-eu-members', yards: 3, lie: 'green', nextClub: 'putter', msg: 'Legendary answer. Wedge 100 yds. 3 yds to pin, Green.' },
  { step: 'any', q: 'm1-greek-letters', yards: 0, lie: '', nextClub: null, msg: 'Popular answer. Holed out in 4.' },
];
const BOGEY: Row[] = [
  { step: 'legendary', q: 'm1-ireland-counties', yards: 120, lie: 'fairway', nextClub: 'iron', msg: 'Legendary answer. Driver 280 yds. 120 yds to pin, Fairway.' },
  { step: 'wrong', q: 'm1-us-states', yards: 120, lie: 'bunker', nextClub: 'wedge', msg: 'Not accepted. In the bunker: answer the escape question. 120 yds to pin.' },
  { step: 'escape', q: 'm1-bunker-tungsten', yards: 70, lie: 'fairway', nextClub: 'wedge', msg: 'Out of the bunker. 70 yds to pin, Fairway.' },
  { step: 'rare', q: 'm1-eu-members', yards: 3, lie: 'green', nextClub: 'putter', msg: 'Rare answer. Wedge 85 yds. 3 yds to pin, Green.' },
  { step: 'any', q: 'm1-greek-letters', yards: 0, lie: '', nextClub: null, msg: 'Popular answer. Holed out in 5.' },
];

/** Play a route; literal §8 table values asserted after each stroke on top of the model check. */
async function playRoute(page: Page, rows: Row[], name: string | null, how: 'enter' | 'click' = 'click') {
  const m = new Model();
  for (const [i, r] of rows.entries()) {
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', r.q);
    if (r.step === 'escape') {
      await expect(tid(page, 'club')).toHaveText('Wedge (bunker escape)');
    }
    await stroke(page, m, r.step, how);
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(i + 1));
    await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', String(r.yards));
    await expect(tid(page, 'hole-progress')).toHaveAttribute('aria-valuenow', String(400 - r.yards));
    await expect(tid(page, 'shot-result')).toHaveText(r.msg);
    if (r.lie) await expect(tid(page, 'lie')).toHaveAttribute('data-lie', r.lie);
    if (r.nextClub) await expect(tid(page, 'club')).toHaveAttribute('data-club', r.nextClub);
    if (name) {
      if (i === 0) await shot(page, `${name}-02-after-shot`);
      if (r.lie === 'green') await shot(page, `${name}-0${i + 2}-green`);
      if (r.lie === 'bunker') await shot(page, `${name}-0${i + 2}-bunker`);
    }
  }
  return m;
}

test.describe('scripted routes §8', () => {
  let requests: string[];
  test.beforeEach(async ({ page }) => {
    requests = [];
    page.on('request', (req) => requests.push(req.url()));
    await page.goto('/');
    await expectStartState(page);
  });
  test.afterEach(async ({ baseURL }) => {
    // AC36: every network request goes to the app server's origin.
    const origin = new URL(baseURL!).origin;
    const foreign = requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin);
    expect(foreign, 'requests to other origins').toEqual([]);
    expect(requests.length).toBeGreaterThan(0);
  });

  test('AC24/27/28/36: birdie route §8.1 — 3 strokes, Birdie (-1)', async ({ page }) => {
    await shot(page, 'birdie-01-start');
    await playRoute(page, BIRDIE, 'birdie');
    const hr = tid(page, 'hole-result');
    await expect(hr).toHaveText('Hole complete: 3 strokes. Birdie (-1)');
    await expect(hr).toHaveAttribute('data-strokes', '3');
    await expect(hr).toHaveAttribute('data-vs-par', '-1');
    await expect(hr).toHaveAttribute('data-label', 'Birdie');
    await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
    await shot(page, 'birdie-09-scorecard');
  });

  test('AC25/27/36: par route §8.2 — 4 strokes, Par (E)', async ({ page }) => {
    await shot(page, 'par-01-start');
    await playRoute(page, PAR, 'par');
    const hr = tid(page, 'hole-result');
    await expect(hr).toHaveText('Hole complete: 4 strokes. Par (E)');
    await expect(hr).toHaveAttribute('data-strokes', '4');
    await expect(hr).toHaveAttribute('data-vs-par', '0');
    await expect(hr).toHaveAttribute('data-label', 'Par');
    await shot(page, 'par-09-scorecard');
  });

  test('AC26/27/36: bogey-via-bunker route §8.3 — 5 strokes, Bogey (+1)', async ({ page }) => {
    await shot(page, 'bogey-01-start');
    // Stroke-by-stroke bunker checks of AC26.
    const m = new Model();
    await stroke(page, m, 'legendary', 'click');
    await shot(page, 'bogey-02-after-shot');
    await stroke(page, m, 'wrong', 'click');
    await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'bunker');
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', 'bunker');
    await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
    await expect(tid(page, 'club')).toHaveText('Wedge (bunker escape)');
    await shot(page, 'bogey-03-bunker');
    await stroke(page, m, 'escape', 'click');
    await expect(tid(page, 'bunker-attempt')).toHaveCount(0);
    await expect(tid(page, 'shot-result')).toHaveAttribute('data-tier', 'escape');
    await expect(tid(page, 'shot-result')).toHaveAttribute('data-distance', '50');
    await stroke(page, m, 'rare', 'click');
    await shot(page, 'bogey-05-green');
    await stroke(page, m, 'any', 'click');
    const hr = tid(page, 'hole-result');
    await expect(hr).toHaveText('Hole complete: 5 strokes. Bogey (+1)');
    await expect(hr).toHaveAttribute('data-strokes', '5');
    await expect(hr).toHaveAttribute('data-vs-par', '1');
    await expect(hr).toHaveAttribute('data-label', 'Bogey');
    await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
    await shot(page, 'bogey-09-scorecard');
    // Literal table replay for the same route via the shared helper is covered by AC32 below.
  });

  for (const [name, rows, strokes, label] of [
    ['birdie', BIRDIE, 3, 'Birdie'],
    ['par', PAR, 4, 'Par'],
    ['bogey', BOGEY, 5, 'Bogey'],
  ] as const) {
    test(`AC32: Play again after the ${name} route resets fully and the route replays identically`, async ({ page }) => {
      await playRoute(page, rows, null);
      await tid(page, 'play-again').click();
      await expectStartState(page);
      await expect(tid(page, 'shot-result')).toHaveText('');
      await expect(tid(page, 'answer-input')).toBeFocused();
      await expect(tid(page, 'answer-input')).toBeEnabled();
      await playRoute(page, rows, null);
      await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', String(strokes));
      await expect(tid(page, 'hole-result')).toHaveAttribute('data-label', label);
    });
  }
});
