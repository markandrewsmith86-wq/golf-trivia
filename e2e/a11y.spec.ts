/**
 * Accessibility, keyboard, input and secrecy criteria (specs/M1.md §5, §7.2): AC29, AC30, AC33–AC35, AC37.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { FIXTURE, Model, expectStartState, shot, stroke, tid } from './support';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expectStartState(page);
});

const focusedTestId = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).analyze();
  const summary = r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

test('AC29: birdie route keyboard-only (type + Enter), focus on input at load, after each stroke and after Play again', async ({ page }) => {
  expect(await focusedTestId(page)).toBe('answer-input');
  const m = new Model();
  await stroke(page, m, 'legendary', 'enter');
  expect(await focusedTestId(page)).toBe('answer-input');
  await stroke(page, m, 'legendary', 'enter');
  expect(await focusedTestId(page)).toBe('answer-input');
  await stroke(page, m, 'any', 'enter');
  await expect(tid(page, 'hole-result')).toHaveText('Hole complete: 3 strokes. Birdie (-1)');
  // Input is disabled at hole end, so focus is on Play again; activate it with Enter.
  expect(await focusedTestId(page)).toBe('play-again');
  await page.keyboard.press('Enter');
  await expectStartState(page);
  expect(await focusedTestId(page)).toBe('answer-input');
  // No keyboard trap: Tab moves from the input to Hit and on out.
  await page.keyboard.press('Tab');
  expect(await focusedTestId(page)).toBe('answer-submit');
  await page.keyboard.press('Shift+Tab');
  expect(await focusedTestId(page)).toBe('answer-input');
});

test('AC30: empty and spaces-only Enter shows the error, sets aria-invalid, and changes nothing', async ({ page }) => {
  const input = tid(page, 'answer-input');
  for (const text of ['', '    ']) {
    await input.fill(text);
    await page.keyboard.press('Enter');
    await expect(tid(page, 'answer-error')).toHaveText('Type an answer first.');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '0');
    await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', '400');
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-ireland-counties');
    await expect(tid(page, 'shot-result')).toHaveText('');
  }
  await shot(page, 'empty-submit-error');
  // Also via the Hit button mid-hole, then a non-empty submit clears aria-invalid.
  const m = new Model();
  await stroke(page, m, 'legendary', 'click');
  await input.fill(' ');
  await tid(page, 'answer-submit').click();
  await expect(tid(page, 'answer-error')).toBeVisible();
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-us-states');
  await input.fill('');
  await stroke(page, m, 'legendary', 'click');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(tid(page, 'answer-error')).toHaveCount(0);
});

test('AC33: input, Hit and Play again are each at least 44×44 CSS px', async ({ page }) => {
  for (const id of ['answer-input', 'answer-submit']) {
    const b = (await tid(page, id).boundingBox())!;
    expect(b.width, `${id} width`).toBeGreaterThanOrEqual(44);
    expect(b.height, `${id} height`).toBeGreaterThanOrEqual(44);
  }
  const m = new Model();
  for (const s of ['legendary', 'legendary', 'any'] as const) await stroke(page, m, s);
  const b = (await tid(page, 'play-again').boundingBox())!;
  expect(b.width).toBeGreaterThanOrEqual(44);
  expect(b.height).toBeGreaterThanOrEqual(44);
});

test('AC34/AC35: axe zero violations and no horizontal scroll on start, hazards and finished screens', async ({ page }) => {
  const noHScroll = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await axe(page, 'start');
  await noHScroll();
  const m = new Model();
  await stroke(page, m, 'wrong');
  await axe(page, 'rough');
  await stroke(page, m, 'legendary'); // 204, band B
  await stroke(page, m, 'wrong');
  await axe(page, 'water');
  await shot(page, 'hazard-water-axe');
  await page.goto('/');
  const m2 = new Model();
  await stroke(page, m2, 'legendary');
  await stroke(page, m2, 'wrong');
  await axe(page, 'bunker');
  await stroke(page, m2, 'wrong');
  await axe(page, 'bunker attempt 2');
  await stroke(page, m2, 'escape'); // correct on attempt 2 → out to 70
  await stroke(page, m2, 'legendary');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'green');
  await axe(page, 'green');
  await stroke(page, m2, 'any');
  await expect(tid(page, 'hole-result')).toBeVisible();
  await axe(page, 'finished');
  await noHScroll();
  // Empty-submit error state too.
  await page.goto('/');
  await page.keyboard.press('Enter');
  await axe(page, 'empty error');
});

function wholeWordHits(text: string): string[] {
  const q = FIXTURE.main.find((x) => x.id === 'm1-ireland-counties')!;
  const terms = q.answers.flatMap((a) => [a.text, ...a.aliases]);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return terms.filter((t) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(t)}($|[^\\p{L}\\p{N}])`, 'iu').test(text));
}

test('AC37: no accepted answer or alias of question 1 is visible at start or after a wrong answer', async ({ page }) => {
  expect(wholeWordHits(await page.evaluate(() => document.body.innerText))).toEqual([]);
  await stroke(page, new Model(), 'wrong');
  expect(wholeWordHits(await page.evaluate(() => document.body.innerText))).toEqual([]);
  // Stronger: not anywhere in the DOM markup either (attributes, hidden nodes).
  const html = await page.content();
  expect(wholeWordHits(html.replace(/<script[\s\S]*?<\/script>/g, ''))).toEqual([]);
});

test('live region: shot-result is role=status aria-live=polite and is the same node across strokes', async ({ page }) => {
  const res = tid(page, 'shot-result');
  await expect(res).toHaveAttribute('role', 'status');
  await expect(res).toHaveAttribute('aria-live', 'polite');
  await res.evaluate((el) => ((window as unknown as { __live: Element }).__live = el));
  const m = new Model();
  await stroke(page, m, 'rare');
  await stroke(page, m, 'wrong'); // 162 is band C → bunker
  const same = await res.evaluate((el) => el === (window as unknown as { __live: Element }).__live);
  expect(same, 'live region node persisted (not remounted), so screen readers announce updates').toBe(true);
});
