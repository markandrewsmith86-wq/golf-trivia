/**
 * Full rounds and hazard play (specs/M1.md §3.3–§3.5, §4, §6.3): all-rare / all-common / all-popular /
 * all-uncommon rounds, a wrong answer into each hazard, missed putt, bunker escape and dropout,
 * pickup at 8, water at 7, draft question never served.
 */
import { test, expect } from '@playwright/test';
import { Model, VERIFIED_MAIN, expectStartState, shot, stroke, tid, type Step } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expectStartState(page);
});

async function playAll(page: import('@playwright/test').Page, step: Step) {
  const m = new Model();
  const yards: number[] = [];
  const served: string[] = [];
  while (!m.over) {
    served.push((await tid(page, 'question-prompt').getAttribute('data-question-id'))!);
    await stroke(page, m, step);
    yards.push(Number(await tid(page, 'distance-to-pin').getAttribute('data-yards')));
  }
  return { m, yards, served };
}

test('all-Rare round: 400→162→9→holed, 3 strokes, Birdie (-1)', async ({ page }) => {
  const { yards } = await playAll(page, 'rare');
  expect(yards).toEqual([162, 9, 0]);
  await expect(tid(page, 'hole-result')).toHaveText('Hole complete: 3 strokes. Birdie (-1)');
});

test('all-Common round: 400→274→148→67→22→holed, 5 strokes, Bogey (+1)', async ({ page }) => {
  const { yards } = await playAll(page, 'common');
  expect(yards).toEqual([274, 148, 67, 22, 0]);
  await expect(tid(page, 'hole-result')).toHaveText('Hole complete: 5 strokes. Bogey (+1)');
});

test('all-Uncommon round: 400→218→36→3→holed, 4 strokes, Par (E)', async ({ page }) => {
  const { yards } = await playAll(page, 'uncommon');
  expect(yards).toEqual([218, 36, 3, 0]);
  await expect(tid(page, 'hole-result')).toHaveText('Hole complete: 4 strokes. Par (E)');
});

test('all-Legendary round: 3 strokes, Birdie (-1)', async ({ page }) => {
  const { yards } = await playAll(page, 'legendary');
  expect(yards).toEqual([120, 3, 0]);
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '3');
});

test('all-Popular round: 8 strokes holed, Quadruple Bogey (+4), not picked up; draft never served', async ({ page }) => {
  const { yards, served } = await playAll(page, 'popular');
  expect(yards).toEqual([316, 232, 148, 94, 64, 34, 4, 0]);
  const hr = tid(page, 'hole-result');
  await expect(hr).toHaveText('Hole complete: 8 strokes. Quadruple Bogey (+4)');
  await expect(hr).toHaveAttribute('data-picked-up', 'false');
  // AC20 end-to-end: the 8 served ids are exactly the verified main ids in file order; draft absent.
  expect(served).toEqual(VERIFIED_MAIN.map((q) => q.id));
  expect(served).not.toContain('m1-draft-shakespeare');
  expect(served).toHaveLength(8);
});

test('rough: wrong from the tee → Rough, club shows 70%, next Legendary Driver flies 196 to 204', async ({ page }) => {
  const m = new Model();
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'rough');
  await expect(tid(page, 'club')).toHaveText('Driver (280 yds) — 70% from rough');
  await expect(tid(page, 'shot-result')).toHaveText('Not accepted. In the rough: next shot at 70%. 400 yds to pin.');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-tier', 'miss');
  await shot(page, 'hazard-rough');
  await stroke(page, m, 'legendary');
  await expect(tid(page, 'shot-result')).toHaveText('Legendary answer. Driver 196 yds. 204 yds to pin, Fairway.');
  // Following shot is back to factor 100: Common Driver 126.
  await stroke(page, m, 'common');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-distance', '126');
});

test('water: Uncommon to 218 then wrong → 2 strokes added, 1 penalty, dropped at 218 fairway', async ({ page }) => {
  const m = new Model();
  await stroke(page, m, 'uncommon');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '3');
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '1');
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', '218');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'fairway');
  await expect(tid(page, 'shot-result')).toHaveText('Not accepted. In the water: 1 penalty stroke, ball dropped. 218 yds to pin.');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-eu-members');
  await shot(page, 'hazard-water');
});

test('bunker: wrong in band C → bunker, then correct escape out 50 yds', async ({ page }) => {
  const m = new Model();
  await stroke(page, m, 'legendary');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText('Not accepted. In the bunker: answer the escape question. 120 yds to pin.');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-tungsten');
  await shot(page, 'hazard-bunker');
  await stroke(page, m, 'escape');
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', '70');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-eu-members');
});

test('bunker: two wrong escapes → dropped out at 120 fairway, no penalty; next visit restarts at attempt 1', async ({ page }) => {
  const m = new Model();
  await stroke(page, m, 'legendary');
  await stroke(page, m, 'wrong');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText('Still in the bunker. One more escape attempt.');
  await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 2 of 2');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-australia');
  await shot(page, 'hazard-bunker-attempt-2');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText('Ball dropped out of the bunker. 120 yds to pin, Fairway.');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '4');
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'fairway');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-eu-members');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-hastings');
});

test('greenside escape lands on the green, then a missed putt', async ({ page }) => {
  // Route to a bunker at ≤ 80 yds: Legendary 400→120, Common Iron 81 → 39 (band C), wrong → bunker.
  const m = new Model();
  await stroke(page, m, 'legendary');
  await stroke(page, m, 'common');
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', '39');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'bunker');
  await stroke(page, m, 'escape');
  await expect(tid(page, 'shot-result')).toHaveText('Out of the bunker. 3 yds to pin, Green.');
  await expect(tid(page, 'club')).toHaveText('Putter');
  // Missed putt: +1 stroke, ball stays, lie green, no hazard, next main question.
  const qBefore = await tid(page, 'question-prompt').getAttribute('data-question-id');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText('Not accepted. Missed putt. 3 yds to pin.');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'green');
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
  await expect(tid(page, 'bunker-attempt')).toHaveCount(0);
  const qAfter = await tid(page, 'question-prompt').getAttribute('data-question-id');
  expect(qAfter).not.toBe(qBefore);
  await shot(page, 'hazard-missed-putt');
  await stroke(page, m, 'any');
  await expect(tid(page, 'hole-result')).toHaveText('Hole complete: 6 strokes. Double Bogey (+2)');
});

test('pickup at 8: eight wrong answers from the tee → Picked up (+4), no 9th question', async ({ page }) => {
  const m = new Model();
  for (let i = 0; i < 8; i++) await stroke(page, m, 'wrong');
  const hr = tid(page, 'hole-result');
  await expect(hr).toHaveText('Hole complete: 8 strokes. Picked up (+4)');
  await expect(hr).toHaveAttribute('data-picked-up', 'true');
  await expect(hr).toHaveAttribute('data-vs-par', '4');
  await expect(hr).toHaveAttribute('data-label', 'Picked up');
  await expect(tid(page, 'shot-result')).toHaveText(
    'Not accepted. In the rough: next shot at 70%. 400 yds to pin. Picked up after 8 strokes.',
  );
  await expect(tid(page, 'question-prompt')).toHaveCount(0);
  await shot(page, 'pickup-scorecard');
});

test('water at 7 strokes ends the hole at 8 picked up, not 9', async ({ page }) => {
  const m = new Model();
  for (let i = 0; i < 6; i++) await stroke(page, m, 'wrong'); // 6 strokes, rough at 400
  await stroke(page, m, 'legendary'); // 196 from rough → 204 (band B), 7 strokes
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', '204');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '7');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '8');
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-picked-up', 'true');
  await expect(tid(page, 'hole-result')).toHaveText('Hole complete: 8 strokes. Picked up (+4)');
});

test('AC31: "  kÉrry " is accepted on question 1', async ({ page }) => {
  await tid(page, 'answer-input').fill('  kÉrry ');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await expect(tid(page, 'shot-result')).not.toHaveAttribute('data-tier', 'miss');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-tier', 'uncommon'); // Kerry 70/1000
});
