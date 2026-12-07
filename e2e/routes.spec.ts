/**
 * M1 v2 scripted routes (specs/M1.md §10, §4.2): AC35–38, 42, 43, 46, 49, 54 (+ screenshots for 59).
 * Default project: reduced motion (playwright.config.ts).
 */
import { test, expect, type Page } from '@playwright/test';
import { Model, TIERS, VERIFIED_MAIN, expectStartOfPlay, play, shot, stroke, teeOff, tid, type Step } from './support';

interface Row { tier: string; nominal: number; distance: number; yards: number; lie: string; club: string; strokes: number; msg: string }

/** The §10 tables, typed in literally (not derived from the model). */
const BIRDIE: Row[] = [
  { tier: 'rare', nominal: 238, distance: 238, yards: 202, lie: 'fairway', club: 'driver', strokes: 1, msg: 'Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.' },
  { tier: 'uncommon', nominal: 182, distance: 182, yards: 20, lie: 'green', club: 'putter', strokes: 2, msg: 'Stroke 2: Uncommon answer. Driver 182 yds. 20 yds to pin, Green.' },
  { tier: 'popular', nominal: 20, distance: 20, yards: 0, lie: 'holed', club: 'none', strokes: 3, msg: 'Stroke 3: Popular answer. Holed out in 3.' },
];
const PAR: Row[] = [
  { tier: 'popular', nominal: 84, distance: 84, yards: 356, lie: 'fairway', club: 'driver', strokes: 1, msg: 'Stroke 1: Popular answer. Driver 84 yds. 356 yds to pin, Fairway.' },
  { tier: 'rare', nominal: 238, distance: 238, yards: 118, lie: 'fairway', club: 'driver', strokes: 2, msg: 'Stroke 2: Rare answer. Driver 238 yds. 118 yds to pin, Fairway.' },
  { tier: 'common', nominal: 126, distance: 115, yards: 3, lie: 'green', club: 'putter', strokes: 3, msg: 'Stroke 3: Common answer. Driver 115 yds, stopped pin-high. 3 yds to pin, Green.' },
  { tier: 'popular', nominal: 3, distance: 3, yards: 0, lie: 'holed', club: 'none', strokes: 4, msg: 'Stroke 4: Popular answer. Holed out in 4.' },
];
const BOGEY: Row[] = [
  { tier: 'legendary', nominal: 280, distance: 280, yards: 160, lie: 'fairway', club: 'driver', strokes: 1, msg: 'Stroke 1: Legendary answer. Driver 280 yds. 160 yds to pin, Fairway.' },
  { tier: 'miss', nominal: 0, distance: 0, yards: 160, lie: 'bunker', club: 'wedge', strokes: 2, msg: 'Stroke 2: Not accepted. In the bunker: answer the escape question. 160 yds to pin.' },
  { tier: 'escape', nominal: 50, distance: 50, yards: 110, lie: 'fairway', club: 'driver', strokes: 3, msg: 'Stroke 3: Out of the bunker. 110 yds to pin, Fairway.' },
  { tier: 'popular', nominal: 84, distance: 84, yards: 26, lie: 'green', club: 'putter', strokes: 4, msg: 'Stroke 4: Popular answer. Driver 84 yds. 26 yds to pin, Green.' },
  { tier: 'popular', nominal: 26, distance: 26, yards: 0, lie: 'holed', club: 'none', strokes: 5, msg: 'Stroke 5: Popular answer. Holed out in 5.' },
];

async function expectRow(page: Page, row: Row) {
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', String(row.yards));
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', row.lie);
  await expect(tid(page, 'club')).toHaveAttribute('data-club', row.club);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(row.strokes));
  const res = tid(page, 'shot-result');
  await expect(res).toHaveAttribute('data-tier', row.tier);
  await expect(res).toHaveAttribute('data-distance', String(row.distance));
  await expect(res).toHaveAttribute('data-nominal', String(row.nominal));
  await expect(res).toHaveText(row.msg);
  await expect(res).toHaveAttribute('role', 'status');
  await expect(res).toHaveAttribute('aria-live', 'polite');
  // AC42
  const hp = tid(page, 'hole-progress');
  await expect(hp).toHaveAttribute('aria-valuemax', '440');
  await expect(hp).toHaveAttribute('aria-valuenow', String(440 - row.yards));
}

async function runRoute(page: Page, steps: Step[], table: Row[], name: string) {
  const origin = new URL(page.url()).origin;
  const m = new Model();
  for (let i = 0; i < steps.length; i++) {
    await stroke(page, m, steps[i]);
    await expectRow(page, table[i]);
    if (name === 'bogey' && i === 1) {
      await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', 'bunker');
      await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-tungsten');
      await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
      await shot(page, 'bogey-02-bunker-reveal');
    }
    if (name === 'bogey' && i === 2) {
      await expect(tid(page, 'bunker-attempt')).toHaveCount(0);
      await shot(page, 'bogey-03-bunker-escape');
    }
    if (table[i].lie === 'green') await shot(page, `${name}-green`);
  }
  return { m, origin };
}

async function expectHoleOver(page: Page, strokes: number, vs: string, label: string, text: string, pctl: number, tally: string) {
  const hr = tid(page, 'hole-result');
  await expect(hr).toHaveAttribute('data-strokes', String(strokes));
  await expect(hr).toHaveAttribute('data-vs-par', vs);
  await expect(hr).toHaveAttribute('data-label', label);
  await expect(hr).toHaveAttribute('data-picked-up', 'false');
  await expect(tid(page, 'result-score')).toHaveText(String(strokes));
  await expect(tid(page, 'result-label')).toHaveText(text);
  await expect(tid(page, 'result-percentile')).toHaveText(`Better than ${pctl}% of players`);
  await expect(tid(page, 'result-sample-note')).toHaveText('Sample data: 1,000 practice players (M1)');
  await expect(tid(page, 'answer-tally')).toHaveText(tally);
  await expect(tid(page, 'question-card')).toHaveCount(0);
  await expect(tid(page, 'answer-input')).toHaveCount(0);
  await expect(tid(page, 'answer-submit')).toHaveCount(0);
  await expect(tid(page, 'club')).toHaveText('—');
  await expect(tid(page, 'club')).toHaveAttribute('data-club', 'none');
  await expect(tid(page, 'lie')).toHaveText('Holed');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'holed');
  await expect(tid(page, 'play-again')).toBeFocused();
  await expect(tid(page, 'hole-progress')).toHaveAttribute('aria-valuenow', '440');
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
}

function trackRequests(page: Page) {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  return urls;
}

test.describe('§10 scripted routes', () => {
  test('AC35 AC38 AC42 AC43 AC54: birdie route §10.1', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await expectStartOfPlay(page);
    await shot(page, 'play-01-idle');
    await runRoute(page, ['rare', 'uncommon', 'popular'], BIRDIE, 'birdie');
    await expectHoleOver(page, 3, '-1', 'Birdie', 'Birdie (-1)', 94, '3 of 3 answered correctly');
    await shot(page, 'result-birdie');
    const origin = 'http://localhost:5179';
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((u) => !u.startsWith(origin))).toEqual([]);
  });

  test('AC36 AC38 AC43 AC54: par route §10.2', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await runRoute(page, ['popular', 'rare', 'common', 'popular'], PAR, 'par');
    await expectHoleOver(page, 4, '0', 'Par', 'Par (E)', 73, '4 of 4 answered correctly');
    await shot(page, 'result-par');
    expect(urls.filter((u) => !u.startsWith('http://localhost:5179'))).toEqual([]);
  });

  test('AC37 AC38 AC43 AC54: bogey via bunker §10.3', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await runRoute(page, ['legendary', 'wrong', 'escape', 'popular', 'popular'], BOGEY, 'bogey');
    await expectHoleOver(page, 5, '1', 'Bogey', 'Bogey (+1)', 44, '4 of 5 answered correctly');
    await shot(page, 'result-bogey');
    expect(urls.filter((u) => !u.startsWith('http://localhost:5179'))).toEqual([]);
  });
});

test.describe('§4.2 one tier every stroke', () => {
  const expected: Record<string, { path: number[]; strokes: number; label: string }> = {
    legendary: { path: [160, 3, 0], strokes: 3, label: 'Birdie (-1)' },
    rare: { path: [202, 3, 0], strokes: 3, label: 'Birdie (-1)' },
    uncommon: { path: [258, 76, 3, 0], strokes: 4, label: 'Par (E)' },
    common: { path: [314, 188, 62, 3, 0], strokes: 5, label: 'Bogey (+1)' },
    popular: { path: [356, 272, 188, 104, 20, 0], strokes: 6, label: 'Double Bogey (+2)' },
  };
  for (const tier of TIERS) {
    test(`all-${tier} round → ${expected[tier].strokes}`, async ({ page }) => {
      await teeOff(page);
      const m = new Model();
      const path: number[] = [];
      while (!m.over) {
        await stroke(page, m, tier);
        path.push(Number(await tid(page, 'distance-to-pin').getAttribute('data-yards')));
        if (m.strokes === 1) await shot(page, `reveal-${tier}`);
      }
      expect(path).toEqual(expected[tier].path);
      await expect(tid(page, 'result-label')).toHaveText(expected[tier].label);
      await expect(tid(page, 'answer-tally')).toHaveText(`${expected[tier].strokes} of ${expected[tier].strokes} answered correctly`);
    });
  }
});

test('AC46: keyboard only — birdie route with Enter and typing, focus after every stroke', async ({ page }) => {
  await page.goto('/');
  await expect(tid(page, 'tee-off')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-input')).toBeFocused();
  const m = new Model();
  // stroke() uses only keyboard.type + keyboard.press('Enter') and asserts focus (input, or play-again at the end).
  await play(page, m, ['rare', 'uncommon', 'popular']);
  await expect(tid(page, 'play-again')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-input')).toBeFocused();
  await expectStartOfPlay(page);
});

test('AC46: Tab order has no trap (input → Hit → … cycles back)', async ({ page }) => {
  await teeOff(page);
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    seen.push(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset?.testid ?? document.activeElement?.tagName ?? ''));
  }
  expect(seen).toContain('answer-submit');
  expect(seen).toContain('motion-toggle');
  expect(new Set(seen).size).toBeGreaterThan(2);
});

test('AC49: Play again restores the start of play, then the birdie route repeats identically', async ({ page }) => {
  await teeOff(page);
  const first = new Model();
  await play(page, first, ['rare', 'uncommon', 'popular']);
  const firstMsgs = first.message;
  await tid(page, 'play-again').click();
  await expect(tid(page, 'play-screen')).toBeVisible();
  await expect(tid(page, 'start-screen')).toHaveCount(0);
  await expect(tid(page, 'answer-input')).toBeFocused();
  await expectStartOfPlay(page);
  await expect(tid(page, 'shot-result')).toHaveText('');
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(tid(page, 'hole-result')).toHaveCount(0);
  const second = new Model();
  for (let i = 0; i < 3; i++) {
    await stroke(page, second, (['rare', 'uncommon', 'popular'] as Step[])[i]);
    await expectRow(page, BIRDIE[i]);
  }
  expect(second.message).toBe(firstMsgs);
  await expectHoleOver(page, 3, '-1', 'Birdie', 'Birdie (-1)', 94, '3 of 3 answered correctly');
});

test('Play again after the bogey route resets the bunker queue too', async ({ page }) => {
  await teeOff(page);
  await play(page, new Model(), ['legendary', 'wrong', 'escape', 'popular', 'popular']);
  await page.keyboard.press('Enter');
  const m = new Model();
  await play(page, m, ['legendary', 'wrong']);
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-tungsten');
  expect(VERIFIED_MAIN.length).toBe(9);
});
