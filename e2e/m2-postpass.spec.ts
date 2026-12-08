/**
 * M2 loop 2, post-pass: the critic's should-fixes 2 (Play again needs keyboard quiet, and shows when it is armed)
 * and 3 (no blank gap under "Playing the shot…" from stroke 2 on). The art should-fix is checked in m2-art.spec.ts.
 */
import { test, expect, type Page } from '@playwright/test';
import { tid, type Step } from './support';
import { BIRDIE, BOGEY, PAR, dismissReveal, land, playSteps, start, submit } from './m2-support';

const resultStrokes = (page: Page) =>
  page.evaluate(() => document.querySelector('[data-testid="hole-result"]')?.getAttribute('data-strokes') ?? null);

// ------------------------------------------------------------------------------------------------ should-fix 2
test.describe('Should-fix 2: Play again counts a key only after 400 ms of keyboard quiet past the 1 s guard', () => {
  for (const [label, motion] of [
    ['reduced motion', 'reduce'],
    ['motion on', 'no-preference'],
  ] as const) {
    test(`Enter every 100 ms for 3 s keeps the result; one Enter after 500 ms of quiet restarts (${label})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await start(page, { clock: true });
      await playSteps(page, BIRDIE);
      await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '3');
      const again = tid(page, 'play-again');
      await expect(again).toBeFocused();
      // Not armed yet: aria-disabled, and an unlit outline rather than the lit lamp button.
      await expect(again).toHaveAttribute('aria-disabled', 'true');
      await expect(again).toHaveAttribute('data-armed', 'false');
      const unlit = await again.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(unlit, 'unarmed background').toBe('rgba(0, 0, 0, 0)');
      // Mash Enter every 100 ms for 3 s (well past the 1 s guard).
      for (let t = 100; t <= 3000; t += 100) {
        await page.clock.runFor(100);
        await page.keyboard.press('Enter');
        expect(await resultStrokes(page), `after the Enter at +${t} ms`).toBe('3');
        if (t > 1000) await expect(again, `disarmed while keys keep coming (+${t} ms)`).toHaveAttribute('aria-disabled', 'true');
      }
      // 500 ms of quiet: armed and lit.
      await page.clock.runFor(500);
      await expect(again).toHaveAttribute('data-armed', 'true');
      await expect(again).not.toHaveAttribute('aria-disabled', 'true');
      const lit = await again.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(lit, 'armed background is the lamp').toBe('rgb(232, 169, 58)');
      await page.keyboard.press('Enter');
      await expect(tid(page, 'hole-result')).toHaveCount(0);
      await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '0');
      await expect(tid(page, 'question-prompt')).toBeVisible();
    });
  }

  test('a press 300 ms after the last one, past the guard, is still ignored', async ({ page }) => {
    await start(page, { clock: true });
    await playSteps(page, BIRDIE);
    await page.clock.runFor(1200);
    await page.keyboard.press('Shift'); // any key counts as keyboard activity
    await page.clock.runFor(300);
    await page.keyboard.press('Enter');
    expect(await resultStrokes(page)).toBe('3');
    await page.clock.runFor(450);
    await page.keyboard.press('Space');
    await expect(tid(page, 'hole-result')).toHaveCount(0);
  });
});

// ------------------------------------------------------------------------------------------------ should-fix 3
test.describe('Should-fix 3: no blank gap under "Playing the shot…" on any stroke', () => {
  test.use({ reducedMotion: 'no-preference' });
  const cases: [string, { width: number; height: number }, Step[]][] = [
    ['regular, par route', { width: 390, height: 844 }, PAR],
    ['regular, bogey route (bunker)', { width: 390, height: 844 }, BOGEY],
    ['compact, par route', { width: 375, height: 548 }, PAR],
    ['compact 320×568, bogey route', { width: 320, height: 568 }, BOGEY],
  ];
  for (const [label, vp, steps] of cases) {
    test(`flight-note bottom to question-prompt top ≤ 8 px on every stroke (${label})`, async ({ page }) => {
      await page.setViewportSize(vp);
      await start(page, { clock: true });
      const tops = () =>
        page.evaluate(() => {
          const y = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().top;
          return { sheet: y('play-sheet'), input: y('answer-input') };
        });
      for (let i = 0; i < steps.length; i++) {
        await dismissReveal(page);
        const rest = await tops();
        await submit(page, steps[i]);
        const hp = tid(page, 'hole-progress');
        if ((await hp.getAttribute('data-state')) !== 'flying') {
          await land(page);
          continue; // a miss with no flight note (none on these routes' scored strokes)
        }
        await page.clock.runFor(200);
        const note = tid(page, 'flight-note');
        await expect(note).toBeVisible();
        const g = await page.evaluate(() => {
          const n = document.querySelector('[data-testid="flight-note"]')!.getBoundingClientRect();
          const q = document.querySelector('[data-testid="question-prompt"]')!.getBoundingClientRect();
          const sr = document.querySelector('[data-testid="shot-result"]') as HTMLElement;
          return { gap: q.top - n.bottom, text: sr.textContent, live: sr.getAttribute('aria-live') };
        });
        expect(g.gap, `stroke ${i + 1}: gap below the flight note`).toBeLessThanOrEqual(8);
        expect(g.gap, `stroke ${i + 1}: the note does not overlap the prompt`).toBeGreaterThanOrEqual(0);
        expect(g.live).toBe('polite');
        // Everything above the input keeps its place: the freed space goes below the prompt. (The M1 last-shot line
        // under the input still leaves at submit, so the sheet's own top may drop by that line.)
        const fly = await tops();
        expect(Math.abs(fly.input - fly.sheet - (rest.input - rest.sheet)), `stroke ${i + 1}: input steady within the sheet`).toBeLessThanOrEqual(0.5);
        if (i > 0) expect(g.text, `stroke ${i + 1}: the faded shot-result keeps its text`).not.toBe('');
        await land(page);
      }
    });
  }
});
