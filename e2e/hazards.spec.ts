/**
 * M1 v4.1 hazards, reveal content and sizes, input rules and secrecy:
 * AC42, 43, 44, 45, 49, 52, 53, 63 (+ draft never served, rough recovery, bunker drop-out, missed putt).
 * Reduced motion (default project), timer On. Every stroke() runs the AC43/AC57/AC60/AC82 landed checks with the
 * reveal up, then (once `data-armed="true"`, v4.1) presses Enter to dismiss it (§10) unless `keep` is set.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  DRAFT_IDS, FIXTURE, Model, VERIFIED_MAIN, answerOfTier, armed, bottom, box, dismiss, play, questionById, shot, stroke, teeOff, tid, pctText,
} from './support';

/** Record every text mutation of shot-result (characterData or childList) in the page. */
async function observeShotResult(page: Page) {
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="shot-result"]')!;
    const w = window as unknown as { __texts: string[] };
    w.__texts = [];
    new MutationObserver(() => w.__texts.push(el.textContent ?? '')).observe(el, { childList: true, characterData: true, subtree: true });
  });
}
const texts = (page: Page) => page.evaluate(() => (window as unknown as { __texts: string[] }).__texts.slice());

test('AC42 AC43: two identical misses at the tee are announced twice; no "+0 yds"', async ({ page }) => {
  await teeOff(page);
  await observeShotResult(page);
  const m = new Model();
  await stroke(page, m, 'wrong', { keep: true });
  const s1 = 'Stroke 1: Not accepted. In the rough: next shot at 70%. 440 yds to pin.';
  const s2 = 'Stroke 2: Not accepted. In the rough: next shot at 70%. 440 yds to pin.';
  await expect(tid(page, 'shot-result')).toHaveText(s1);
  const after1 = await texts(page);
  await shot(page, 'miss-rough-landed');
  await dismiss(page, m);
  await shot(page, 'status-row-rough');
  await stroke(page, m, 'wrong', { keep: true });
  await expect(tid(page, 'shot-result')).toHaveText(s2);
  const all = await texts(page);
  expect(after1).toContain(s1);
  expect(all.length).toBeGreaterThan(after1.length);
  expect(all.slice(after1.length)).toContain(s2);
  await expect(tid(page, 'club')).toHaveText('Driver at 70%');
  // AC43: miss reveal has no yards/share
  await expect(tid(page, 'reveal-yards')).toHaveCount(0);
  await expect(tid(page, 'reveal-share')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.innerText)).not.toContain('+0 yds');
});

test('rough recovery: Legendary from the rough is Driver 196 (70%), then 100% again', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['wrong']);
  await stroke(page, m, 'legendary', { keep: true });
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 2: Legendary answer. Driver 196 yds. 244 yds to pin, Fairway.');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-nominal', '196');
  await stroke(page, m, 'legendary', { keep: true });
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 3: Legendary answer. Driver 241 yds, stopped pin-high. 3 yds to pin, Green.');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-nominal', '280');
});

test('AC43: reveal content — Rare, Popular, bunker miss, wrong escape, fact, no fact', async ({ page }) => {
  await teeOff(page);
  const q1 = questionById('m1-roi-counties');
  const rare = answerOfTier(q1, 'rare');
  await stroke(page, new Model(), 'rare', { keep: true });
  await expect(tid(page, 'reveal-title')).toHaveText('Rare');
  await expect(tid(page, 'reveal-answer')).toHaveText(`“${rare.text}”`);
  await expect(tid(page, 'reveal-yards')).toHaveText('+238 yds');
  await expect(tid(page, 'reveal-share')).toHaveText(`${pctText(rare.count!, 1000)} of players gave this answer`);
  await expect(tid(page, 'reveal-note')).toHaveText('A rare find: 85% of the club.');
  expect(rare.fact).toBeUndefined();
  await expect(tid(page, 'reveal-fact')).toHaveCount(0);

  await teeOff(page);
  const pop = answerOfTier(q1, 'popular');
  await stroke(page, new Model(), 'popular', { keep: true });
  await expect(tid(page, 'reveal-title')).toHaveText('Popular');
  await expect(tid(page, 'reveal-answer')).toHaveText(`“${pop.text}”`);
  await expect(tid(page, 'reveal-note')).toHaveText('Safe and correct: 30% of the club.');

  // Fact: the Q1 answer that has a fact in the fixture (Offaly), typed by its fixture text.
  await teeOff(page);
  const offaly = q1.answers.find((a) => a.fact)!;
  expect(offaly.text).toBe('Offaly');
  await page.keyboard.type(offaly.text);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'reveal-title')).toHaveText('Legendary');
  await expect(tid(page, 'reveal-fact')).toHaveText("Offaly was known as King's County until 1922.");
  await expect(tid(page, 'reveal-fact')).toHaveText(offaly.fact!);
  await expect(tid(page, 'reveal-share')).toHaveText(`${pctText(offaly.count!, 1000)} of players gave this answer`);
  await shot(page, 'reveal-legendary-fact');
  // Bunker miss (dismiss first, once armed: §10 v4.1).
  await armed(page);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'question-prompt')).toBeVisible();
  await page.keyboard.type('xyzzy');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-correct', 'false');
  await expect(tid(page, 'reveal-title')).toHaveText('Not accepted');
  await expect(tid(page, 'reveal-answer')).toHaveText('“xyzzy”');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Bunker: escape question next');
  await expect(tid(page, 'reveal-yards')).toHaveCount(0);
  await expect(tid(page, 'reveal-share')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.innerText)).not.toContain('+0 yds');
  await shot(page, 'miss-bunker-landed');
  // Wrong escape.
  await armed(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type('xyzzy');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="reveal-card"][data-tier="escape"][data-correct="false"]')).toHaveCount(1);
});

test('AC44: hero vs card sizes; panel inside the band; heights ≤ 232 (fact) / ≤ 208', async ({ page }) => {
  const sizeCheck = async (size: 'hero' | 'card', label: string, maxH: number) => {
    const card = tid(page, 'reveal-card');
    await expect(card).toHaveAttribute('data-size', size);
    const panel = await box(card, 'reveal-card');
    const fs = await tid(page, 'reveal-title').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    if (size === 'hero') {
      expect(panel.width, `${label}: hero panel width`).toBeGreaterThanOrEqual(358);
      expect(fs, `${label}: hero title size`).toBeGreaterThanOrEqual(44);
    } else {
      expect(fs, `${label}: card title size`).toBeGreaterThanOrEqual(32);
      expect.soft(Math.round(panel.width), `${label}: card width (§7.5: 342)`).toBe(342);
    }
    const header = await box(tid(page, 'play-header'));
    const sheet = await box(tid(page, 'play-sheet'));
    expect(panel.y, `${label}: panel top ${panel.y} ≥ header bottom ${bottom(header)}`).toBeGreaterThanOrEqual(bottom(header) - 0.5);
    expect(bottom(panel), `${label}: panel bottom ${bottom(panel)} ≤ sheet top ${sheet.y}`).toBeLessThanOrEqual(sheet.y + 0.5);
    expect(panel.height, `${label}: panel height`).toBeLessThanOrEqual(maxH);
    test.info().annotations.push({ type: `AC44 ${label}`, description: JSON.stringify(panel) });
  };
  const q1 = questionById('m1-roi-counties');

  // Offaly (Legendary, with a fact) → hero, ≤ 232.
  await teeOff(page);
  await page.keyboard.type(q1.answers.find((a) => a.fact)!.text);
  await page.keyboard.press('Enter');
  await sizeCheck('hero', 'Offaly', 232);

  // Birdie stroke 1 (Rare) → hero; Dublin (Popular) → card; both ≤ 208.
  await teeOff(page);
  await stroke(page, new Model(), 'rare', { keep: true });
  await sizeCheck('hero', 'Rare', 208);
  await teeOff(page);
  await stroke(page, new Model(), 'popular', { keep: true });
  await sizeCheck('card', 'Popular', 208);
});

test('AC45: water miss — penalty, strokes 3, next message is Stroke 4', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['uncommon']);
  await stroke(page, m, 'wrong', { keep: true });
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '1');
  await expect(tid(page, 'penalty-count')).toBeVisible();
  await expect(tid(page, 'penalty-count')).toHaveText('1 penalty');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '3');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 2: Not accepted. In the water: 1 penalty stroke, ball dropped. 258 yds to pin.');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Heron Creek: +1 penalty stroke');
  await shot(page, 'miss-water-landed');
  await dismiss(page, m);
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', VERIFIED_MAIN[2].id);
  await shot(page, 'status-row-water');
  await stroke(page, m, 'popular', { keep: true });
  await expect(tid(page, 'shot-result')).toHaveText(/^Stroke 4: /);
});

test('AC43: bunker drop-out — wrong escapes have data-tier escape and data-correct false; no penalty', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['legendary', 'wrong']);
  await stroke(page, m, 'wrong', { keep: true });
  await expect(page.locator('[data-testid="reveal-card"][data-tier="escape"][data-correct="false"]')).toHaveCount(1);
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-tier', 'escape');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-correct', 'false');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 3: Still in the bunker. One more escape attempt.');
  await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 2 of 2');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Still in the bunker');
  await expect(tid(page, 'reveal-yards')).toHaveCount(0);
  await shot(page, 'bunker-attempt-2');
  await dismiss(page, m);
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-australia');
  await stroke(page, m, 'wrong', { keep: true });
  await expect(page.locator('[data-testid="reveal-card"][data-tier="escape"][data-correct="false"]')).toHaveCount(1);
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 4: Ball dropped out of the bunker. 160 yds to pin, Fairway.');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Dropped out of the bunker');
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
  await dismiss(page, m);
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', 'main');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', VERIFIED_MAIN[2].id);
  // A new wrong in band C starts a new visit at attempt 1 with the next bunker question.
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-hastings');
  await stroke(page, m, 'escape', { keep: true });
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 6: Out of the bunker. 110 yds to pin, Fairway.');
  await expect(tid(page, 'reveal-title')).toHaveText('Escaped');
});

test('missed putt: wrong on the green costs a stroke, ball stays, no hazard; finished screen has no reveal', async ({ page }) => {
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['rare', 'uncommon']);
  await stroke(page, m, 'wrong', { keep: true });
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 3: Not accepted. Missed putt. 20 yds to pin.');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Missed putt');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'green');
  await shot(page, 'miss-putt-landed');
  await stroke(page, m, 'popular');
  await expect(tid(page, 'result-label')).toHaveText('Par (E)');
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(tid(page, 'answer-tally')).toHaveText('3 of 4 correct');
  await expect(tid(page, 'result-note')).toHaveCount(0);
});

test('AC49 + draft never served: 9 × xyzzy → picked up, every verified id served in order', async ({ page }) => {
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
  await expect(tid(page, 'answer-tally')).toHaveText('0 of 9 correct');
  await expect(tid(page, 'result-note')).toHaveCount(0);
  await expect(tid(page, 'result-last')).toHaveCount(0);
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(tid(page, 'shot-result')).toHaveText(/ Picked up after 9 strokes\.$/);
  await expect(tid(page, 'hole-progress')).toHaveAttribute('aria-valuetext', 'Picked up, 440 yds to pin');
  await expect(tid(page, 'result-label')).toHaveText('Picked up (+5)');
  await expect(tid(page, 'result-percentile')).toHaveText('Better than 0% of players');
  await expect(tid(page, 'play-again')).toBeFocused();
  const tag = await box(tid(page, 'ball-tag'));
  const sheet = await box(tid(page, 'play-sheet'));
  expect(tag.y + tag.height, `ball-tag bottom vs pickup sheet top ${sheet.y}`).toBeLessThanOrEqual(sheet.y);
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
  await expect(tid(page, 'stroke-count')).toHaveText('Strokes 9');
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '9');
  await expect(tid(page, 'penalty-count')).toHaveText('1 penalty');
  await expect(tid(page, 'result-score')).toHaveText('9');
  await expect(tid(page, 'answer-tally')).toHaveText('1 of 9 correct');
  await shot(page, 'result-pickup-water');
});

test('AC52: empty and spaces-only submits change nothing; sheet ≤ 232 px with the error', async ({ page }) => {
  await teeOff(page);
  await play(page, new Model(), ['legendary', 'wrong']); // bunker state, prompt shown after dismissal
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
  expect((await box(tid(page, 'play-sheet'))).height).toBeLessThanOrEqual(232);
  await page.keyboard.type('    ');
  await tid(page, 'answer-submit').click();
  await expect(tid(page, 'answer-error')).toHaveText('Type an answer first.');
  await expect(tid(page, 'answer-input')).toHaveAttribute('aria-invalid', 'true');
  expect(await snap()).toEqual(before);
  expect((await box(tid(page, 'play-sheet'))).height).toBeLessThanOrEqual(232);
  await shot(page, 'empty-submit-error');
  // Empty submit at the start (no shot-result yet).
  await teeOff(page);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-error')).toHaveText('Type an answer first.');
  expect((await box(tid(page, 'play-sheet'))).height).toBeLessThanOrEqual(232);
  await page.keyboard.type(questionById('m1-roi-counties').answers[0].text);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-input')).toHaveAttribute('aria-invalid', 'false');
  await expect(tid(page, 'answer-error')).toHaveCount(0);
});

test('AC53: accent/case folding — "  kÉrry " is accepted on Q1', async ({ page }) => {
  await teeOff(page);
  await page.keyboard.type('  kÉrry ');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'shot-result')).not.toHaveAttribute('data-tier', 'miss');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-correct', 'true');
  await expect(tid(page, 'reveal-answer')).toHaveText('“Kerry”');
});

test('AC63: no answer of Q1 in the page at start or after a miss; no next prompt while any reveal is up', async ({ page }) => {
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
  await page.goto('/?weather=calm&debug=scene');
  await expect(tid(page, 'tee-off')).toBeFocused();
  await check();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'play-screen')).toBeVisible();
  await check();
  await page.keyboard.type('xyzzy');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await check();
  // While any reveal is up: no question-prompt, and no text of the next question's prompt, in the DOM.
  const reveals: string[] = [];
  const m = new Model();
  m.apply('wrong', 'xyzzy', null);
  const seq = ['wrong', 'legendary', 'wrong', 'popular', 'wrong', 'escape', 'wrong'] as const;
  for (const step of [null, ...seq]) {
    if (step) await stroke(page, m, step, { keep: true });
    if (m.over) break;
    await expect(tid(page, 'reveal-card')).toHaveCount(1);
    await expect(tid(page, 'question-prompt')).toHaveCount(0);
    const html = await page.content();
    const nextPrompt = questionById(m.questionId!).prompt;
    expect(html.includes(nextPrompt), `next prompt "${nextPrompt}" in the DOM while the reveal is up`).toBe(false);
    reveals.push(`${m.questionId}`);
    await dismiss(page, m);
  }
  test.info().annotations.push({ type: 'AC63 reveals checked', description: reveals.join(', ') });
  expect(reveals.length).toBeGreaterThanOrEqual(5);
});
