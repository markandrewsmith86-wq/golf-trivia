/**
 * M1 v2 hazards, reveal card, input rules and secrecy: AC39, 40, 41, 44, 47, 48, 55 (+ draft never served).
 * Reduced motion (default project).
 */
import { test, expect, type Page } from '@playwright/test';
import { DRAFT_IDS, FIXTURE, Model, VERIFIED_MAIN, answerOfTier, play, questionById, shot, stroke, teeOff, tid, pctText } from './support';

/** Record every text mutation of shot-result (characterData or childList) in the page. */
async function observeShotResult(page: Page) {
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="shot-result"]')!;
    const w = window as unknown as { __texts: string[] };
    w.__texts = [];
    new MutationObserver(() => w.__texts.push(el.textContent ?? '')).observe(el, { childList: true, characterData: true, subtree: true });
  });
}

test('AC39: two identical misses at the tee are announced twice', async ({ page }) => {
  await teeOff(page);
  await observeShotResult(page);
  const m = new Model();
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
  const after1 = await page.evaluate(() => (window as unknown as { __texts: string[] }).__texts.slice());
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 2: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
  const all = await page.evaluate(() => (window as unknown as { __texts: string[] }).__texts.slice());
  expect(after1.length).toBeGreaterThanOrEqual(1);
  expect(after1).toContain('Stroke 1: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
  expect(all.length).toBeGreaterThan(after1.length);
  expect(all.slice(after1.length)).toContain('Stroke 2: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');
  await expect(tid(page, 'club')).toHaveText('Driver (280 yds) — 70% from rough');
  await shot(page, 'miss-rough-landed');
});

test('rough recovery: Legendary from the rough is Driver 196 (70%), then 100% again', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['wrong', 'legendary']);
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 2: Legendary answer. Driver 196 yds. 244 yds to pin, Fairway.');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-nominal', '196');
  await stroke(page, m, 'legendary');
  // 244 − 280 → capped at 3 (factor 100 again).
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 3: Legendary answer. Driver 241 yds, stopped pin-high. 3 yds to pin, Green.');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-nominal', '280');
});

test('AC40: reveal card for a Rare shot, a bunker miss, a fact and no fact', async ({ page }) => {
  await teeOff(page);
  const q1 = questionById('m1-roi-counties');
  const rare = answerOfTier(q1, 'rare');
  const m = new Model();
  await stroke(page, m, 'rare');
  await expect(tid(page, 'reveal-title')).toHaveText('Rare');
  await expect(tid(page, 'reveal-answer')).toHaveText(`“${rare.text}”`);
  await expect(tid(page, 'yardage-counter')).toHaveText('+238 yds');
  await expect(tid(page, 'reveal-share')).toHaveText(`${pctText(rare.count!, 1000)} of players gave this answer`);
  expect(rare.fact).toBeUndefined();
  await expect(tid(page, 'reveal-fact')).toHaveCount(0);
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-tier', 'rare');
  // reveal-title ≥ 28 px in the display stack
  const fs = await tid(page, 'reveal-title').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fs).toBeGreaterThanOrEqual(28);

  // Fact: Offaly on Q1 after Play again path (fresh page).
  await teeOff(page);
  await page.keyboard.type('Offaly');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'reveal-title')).toHaveText('Legendary');
  await expect(tid(page, 'reveal-fact')).toHaveText("Offaly was known as King's County until 1922.");
  await expect(tid(page, 'reveal-share')).toHaveText('0.2% of players gave this answer');
  await shot(page, 'reveal-legendary-fact');
  // Bunker miss.
  await page.keyboard.type('xyzzy');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'reveal-title')).toHaveText('Not accepted');
  await expect(tid(page, 'reveal-answer')).toHaveText('“xyzzy”');
  await expect(tid(page, 'yardage-counter')).toHaveText('+0 yds');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Bunker: escape question next');
  await expect(tid(page, 'reveal-share')).toHaveCount(0);
  await shot(page, 'miss-bunker-landed');
});

test('AC41: water miss — penalty, strokes 3, next message is Stroke 4', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['uncommon', 'wrong']);
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '1');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '3');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 2: Not accepted. In the water: 1 penalty stroke, ball dropped. 258 yds to pin.');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Heron Creek: +1 penalty stroke');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', VERIFIED_MAIN[2].id);
  await shot(page, 'miss-water-landed');
  await stroke(page, m, 'popular');
  await expect(tid(page, 'shot-result')).toHaveText(/^Stroke 4: /);
});

test('bunker drop-out: two wrong escapes → dropped at the same yardage, fairway, no penalty', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['legendary', 'wrong']);
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 3: Still in the bunker. One more escape attempt.');
  await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 2 of 2');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-australia');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Still in the bunker');
  await shot(page, 'bunker-attempt-2');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 4: Ball dropped out of the bunker. 160 yds to pin, Fairway.');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Dropped out of the bunker');
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', 'main');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', VERIFIED_MAIN[2].id);
  // A new wrong in band C starts a new visit at attempt 1 with the next bunker question.
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-hastings');
  await stroke(page, m, 'escape');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 6: Out of the bunker. 110 yds to pin, Fairway.');
});

test('missed putt: wrong on the green costs a stroke, ball stays, no hazard', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['rare', 'uncommon', 'wrong']);
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 3: Not accepted. Missed putt. 20 yds to pin.');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Missed putt');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'green');
  await shot(page, 'miss-putt-landed');
  await stroke(page, m, 'popular');
  await expect(tid(page, 'result-label')).toHaveText('Par (E)');
});

test('AC44 + draft never served: 9 × xyzzy → picked up, every verified id served in order', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  const ids: string[] = [];
  for (let i = 0; i < 9; i++) {
    ids.push((await tid(page, 'question-prompt').getAttribute('data-question-id'))!);
    await stroke(page, m, 'wrong');
  }
  expect(ids).toEqual(VERIFIED_MAIN.map((q) => q.id));
  for (const d of DRAFT_IDS) expect(ids).not.toContain(d);
  const hr = tid(page, 'hole-result');
  await expect(hr).toHaveAttribute('data-label', 'Picked up');
  await expect(hr).toHaveAttribute('data-vs-par', '5');
  await expect(hr).toHaveAttribute('data-picked-up', 'true');
  await expect(tid(page, 'lie')).toHaveText('Picked up');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'picked-up');
  await expect(tid(page, 'answer-tally')).toHaveText('0 of 9 answered correctly');
  await expect(tid(page, 'shot-result')).toHaveText(/ Picked up after 9 strokes\.$/);
  await expect(tid(page, 'result-label')).toHaveText('Picked up (+5)');
  await expect(tid(page, 'result-percentile')).toHaveText('Better than 0% of players');
  await shot(page, 'result-pickup');
});

test('pickup via water from 8: 7 misses, Legendary from rough, water → 9 picked up (not 10)', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['wrong', 'wrong', 'wrong', 'wrong', 'wrong', 'wrong', 'wrong', 'legendary']);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '8');
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', '244');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'shot-result')).toHaveText(
    'Stroke 9: Not accepted. In the water: 1 penalty stroke, ball dropped. 244 yds to pin. Picked up after 9 strokes.',
  );
  await expect(tid(page, 'stroke-count')).toHaveText('Strokes: 9');
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '9');
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '1');
  await expect(tid(page, 'result-score')).toHaveText('9');
  await expect(tid(page, 'answer-tally')).toHaveText('1 of 9 answered correctly');
  await shot(page, 'result-pickup-water');
});

test('AC47: empty and spaces-only submits change nothing', async ({ page }) => {
  await teeOff(page);
  await play(page, new Model(), ['legendary', 'wrong']); // in a bunker state: queues non-trivial
  const snap = async () => ({
    strokes: await tid(page, 'stroke-count').getAttribute('data-strokes'),
    yards: await tid(page, 'distance-to-pin').getAttribute('data-yards'),
    qid: await tid(page, 'question-prompt').getAttribute('data-question-id'),
    msg: await tid(page, 'shot-result').textContent(),
  });
  const before = await snap();
  await expect(tid(page, 'answer-error')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-error')).toHaveText('Type an answer first.');
  await expect(tid(page, 'answer-input')).toHaveAttribute('aria-invalid', 'true');
  expect(await snap()).toEqual(before);
  await page.keyboard.type('    ');
  await tid(page, 'answer-submit').click();
  await expect(tid(page, 'answer-error')).toHaveText('Type an answer first.');
  await expect(tid(page, 'answer-input')).toHaveAttribute('aria-invalid', 'true');
  expect(await snap()).toEqual(before);
  await shot(page, 'empty-submit-error');
  await tid(page, 'answer-input').fill('W');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-input')).toHaveAttribute('aria-invalid', 'false');
  await expect(tid(page, 'answer-error')).toHaveCount(0);
});

test('AC48: accent/case folding — "  kÉrry " is accepted on Q1', async ({ page }) => {
  await teeOff(page);
  await page.keyboard.type('  kÉrry ');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-tier', 'uncommon');
  await expect(tid(page, 'shot-result')).not.toHaveAttribute('data-tier', 'miss');
  await expect(tid(page, 'reveal-answer')).toHaveText('“Kerry”');
});

test('AC55: no accepted answer or alias of Q1 is in the page text at start or after a miss', async ({ page }) => {
  const q1 = FIXTURE.main.find((q) => q.id === 'm1-roi-counties')!;
  const forms = q1.answers.flatMap((a) => [a.text, ...a.aliases]);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const check = async () => {
    const text = await page.evaluate(() => document.body.innerText);
    const html = await page.content();
    for (const f of forms) {
      const re = new RegExp(`(^|[^\\p{L}])${esc(f)}($|[^\\p{L}])`, 'iu');
      expect(re.test(text), `innerText contains ${f}`).toBe(false);
      expect(re.test(html), `HTML contains ${f}`).toBe(false);
    }
  };
  await page.goto('/');
  await check();
  await page.keyboard.press('Enter');
  await check();
  await page.keyboard.type('xyzzy');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await check();
});
