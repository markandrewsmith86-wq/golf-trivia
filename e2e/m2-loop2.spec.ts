/**
 * M2 loop 2: the critic's loop-1 must-fixes, each with the e2e check it asked for (critic.md, MUST-FIX 1, 4, 6, 8).
 * Must-fixes 2, 3 and 5 are checked in m2-weather.spec.ts (words-only weather, the owner's titles, the hazard
 * legend's geometry); must-fix 7 is a Vitest timing fix.
 */
import { test, expect, type Page } from '@playwright/test';
import { tid } from './support';
import { BIRDIE, WEATHER_IDS, land, open, playSteps, scene, start, submit } from './m2-support';

const motions = [
  ['reduced motion', 'reduce'],
  ['motion on', 'no-preference'],
] as const;

/** The hole result's stroke count, or null when the finished screen is gone. */
const resultStrokes = (page: Page) =>
  page.evaluate(() => document.querySelector('[data-testid="hole-result"]')?.getAttribute('data-strokes') ?? null);

// ------------------------------------------------------------------------------------------------ must-fix 1
for (const [label, motion] of motions) {
  test.describe(`Must-fix 1: Enter mashed through the final shot never wipes the scorecard (${label})`, () => {
    test.use({ reducedMotion: motion });
    for (const gap of [100, 200, 350]) {
      test(`Enter every ${gap} ms from the final putt; a deliberate Enter at 1100 ms restarts`, async ({ page }) => {
        await start(page, { clock: true });
        await playSteps(page, BIRDIE.slice(0, 2));
        await submit(page, 'popular'); // the final putt: holed in 3
        // The finished screen appears with the landing render: at once with reduced motion, at 1300 ms with motion on.
        const resultAt = motion === 'reduce' ? 0 : 1300;
        let t = 0;
        let presses = 0;
        while (t + gap < resultAt + 1000) {
          await page.clock.runFor(gap);
          t += gap;
          await page.keyboard.press('Enter');
          presses++;
          if (t >= resultAt) expect(await resultStrokes(page), `after the Enter at +${t} ms`).toBe('3');
        }
        expect(presses).toBeGreaterThanOrEqual(2);
        await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '3');
        await expect(tid(page, 'play-again')).toBeFocused();
        // A deliberate Enter past the guard, after 500 ms of keyboard quiet (should-fix 2), starts a new round.
        await page.clock.runFor(Math.max(resultAt + 1100 - t, 500));
        await expect(tid(page, 'play-again')).toHaveAttribute('data-armed', 'true');
        await page.keyboard.press('Enter');
        await expect(tid(page, 'hole-result')).toHaveCount(0);
        await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '0');
        await expect(tid(page, 'question-prompt')).toBeVisible();
      });
    }
  });
}

test('Must-fix 1: a held Enter (auto-repeat) after the guard never restarts; a fresh press after keyboard quiet does', async ({ page }) => {
  await start(page, { clock: true });
  await playSteps(page, BIRDIE);
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '3');
  await page.clock.runFor(500);
  await page.keyboard.down('Enter'); // goes down inside the guard
  await page.clock.runFor(800);
  await page.keyboard.down('Enter'); // auto-repeat (repeat: true) after the guard
  await page.keyboard.down('Enter');
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '3');
  await page.keyboard.up('Enter');
  await page.keyboard.press('Enter'); // fresh, but straight after the repeats: no keyboard quiet yet (should-fix 2)
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '3');
  await page.clock.runFor(500);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'hole-result')).toHaveCount(0);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '0');
});

test('Must-fix 1: a click on Play again inside the 1000 ms guard is ignored; after it, a click restarts', async ({ page }) => {
  await start(page, { clock: true });
  await playSteps(page, BIRDIE);
  await page.clock.runFor(900);
  await expect(tid(page, 'play-again')).toHaveAttribute('data-armed', 'false');
  await expect(tid(page, 'play-again')).toHaveAttribute('aria-disabled', 'true');
  await tid(page, 'play-again').click({ force: true }); // aria-disabled: Playwright would wait for it to enable
  await expect(tid(page, 'hole-result')).toHaveAttribute('data-strokes', '3');
  await page.clock.runFor(150);
  await expect(tid(page, 'play-again')).not.toHaveAttribute('aria-disabled', 'true');
  await tid(page, 'play-again').click();
  await expect(tid(page, 'hole-result')).toHaveCount(0);
});

// ------------------------------------------------------------------------------------------------ must-fix 4
/** Decode two PNG screenshots in the page and count the pixels that differ. */
async function pixelDiff(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async ([x, y]) => {
      const load = async (b64: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, c.width, c.height).data;
      };
      const [da, db] = [await load(x), await load(y)];
      if (da.length !== db.length) return Number.MAX_SAFE_INTEGER;
      let n = 0;
      for (let i = 0; i < da.length; i += 4) if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2]) n++;
      return n;
    },
    [a.toString('base64'), b.toString('base64')] as const,
  );
}

test('Must-fix 4: the five windsocks are pairwise pixel-different and drawn inside their SVG, at 40 px and 18 px', async ({ page }) => {
  const shots: Record<string, { big: Buffer; small: Buffer }> = {};
  for (const id of WEATHER_IDS) {
    await open(page, { weather: id });
    const big = tid(page, 'weather-card').getByTestId('weather-icon');
    await start(page, { weather: id });
    const small = tid(page, 'weather-plate').getByTestId('weather-icon');
    await expect(small).toHaveAttribute('data-wind', id);
    for (const [size, icon] of [[18, small]] as const) {
      const r = await icon.evaluate((svg) => {
        const box = svg.getBoundingClientRect();
        const kids = [...svg.querySelectorAll('rect')].map((k) => k.getBoundingClientRect());
        return { box: { l: box.left, t: box.top, r: box.right, b: box.bottom, w: box.width }, kids: kids.map((k) => ({ l: k.left, t: k.top, r: k.right, b: k.bottom })) };
      });
      expect(r.box.w, `${id} ${size} px`).toBeCloseTo(size, 0);
      for (const k of r.kids) expect(k.l >= r.box.l - 0.01 && k.t >= r.box.t - 0.01 && k.r <= r.box.r + 0.01 && k.b <= r.box.b + 0.01, `${id} ${size} px: ${JSON.stringify(k)} inside ${JSON.stringify(r.box)}`).toBe(true);
    }
    shots[id] = { big: Buffer.alloc(0), small: await small.screenshot() };
    // The 40 px card icon (start screen).
    await open(page, { weather: id });
    const r40 = await big.evaluate((svg) => {
      const box = svg.getBoundingClientRect();
      return { box: { l: box.left, t: box.top, r: box.right, b: box.bottom, w: box.width }, kids: [...svg.querySelectorAll('rect')].map((k) => { const b = k.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; }) };
    });
    expect(r40.box.w).toBeCloseTo(40, 0);
    for (const k of r40.kids) expect(k.l >= r40.box.l - 0.01 && k.t >= r40.box.t - 0.01 && k.r <= r40.box.r + 0.01 && k.b <= r40.box.b + 0.01, `${id} 40 px: ${JSON.stringify(k)}`).toBe(true);
    shots[id].big = await big.screenshot();
  }
  for (let i = 0; i < WEATHER_IDS.length; i++) {
    for (let j = i + 1; j < WEATHER_IDS.length; j++) {
      const [a, b] = [WEATHER_IDS[i], WEATHER_IDS[j]];
      expect(await pixelDiff(page, shots[a].big, shots[b].big), `40 px ${a} vs ${b}`).toBeGreaterThan(0);
      expect(await pixelDiff(page, shots[a].small, shots[b].small), `18 px ${a} vs ${b}`).toBeGreaterThan(0);
    }
  }
});

// ------------------------------------------------------------------------------------------------ must-fix 6
/** The minimap dot's centre y (viewport px) against the scene's minimap.ballY. */
async function expectDot(page: Page, label: string) {
  const r = await page.evaluate(() => {
    const dot = document.querySelector('[data-testid="minimap"] [data-mm="dot"]')!.getBoundingClientRect();
    const sc = (window as unknown as { __longShotScene: () => { minimap: { ballY: number } } }).__longShotScene();
    return { cy: dot.top + dot.height / 2, ballY: sc.minimap.ballY };
  });
  expect(Math.abs(r.cy - r.ballY), `${label}: dot centre ${r.cy} vs minimap.ballY ${r.ballY}`).toBeLessThanOrEqual(2);
}

for (const [label, motion] of motions) {
  test.describe(`Must-fix 6: minimap (${label})`, () => {
    test.use({ reducedMotion: motion });
    test('the dot sits at the ball at play start, after every shot and after Play again; bands have real heights', async ({ page }) => {
      await start(page, { clock: true });
      await expectDot(page, 'play start');
      // The tee end: the dot is at the bottom of the strip, not the pin end.
      const mm = await tid(page, 'minimap').boundingBox();
      const dot = await page.locator('[data-mm="dot"]').boundingBox();
      expect(dot!.y + dot!.height / 2, 'dot at the tee end').toBeGreaterThan(mm!.y + mm!.height * 0.8);
      // 6a: the band rects are as tall as their yards (no 1-px bands).
      const h = await page.evaluate(() =>
        Object.fromEntries([...document.querySelectorAll('[data-testid="minimap"] rect[data-mm-band]')].map((r) => [r.getAttribute('data-mm-band'), Number(r.getAttribute('height'))])),
      );
      expect(h.rough).toBeGreaterThan(20);
      expect(h.fairway).toBeGreaterThan(100);
      expect(h.green).toBeGreaterThan(5);
      await playSteps(page, BIRDIE.slice(0, 2), async (i) => {
        await expectDot(page, `after shot ${i + 1} (reveal up)`);
      });
      await submit(page, 'popular');
      await land(page);
      if (motion !== 'reduce') await page.clock.runFor(800);
      await expectDot(page, 'finished');
      await page.clock.runFor(1100);
      await tid(page, 'play-again').click();
      await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '0');
      await expectDot(page, 'after Play again');
      const sc = await scene(page);
      expect(sc.minimap.ballY).toBeGreaterThan(mm!.y + mm!.height * 0.8);
    });
  });
}

// ------------------------------------------------------------------------------------------------ must-fix 8
test.describe('Must-fix 8: the ball is visible in flight and the counter never sits on the flag', () => {
  test.use({ reducedMotion: 'no-preference' });
  for (const weather of ['calm', 'strong-head', 'strong-tail']) {
    test(weather, async ({ page }) => {
      await start(page, { clock: true, weather });
      for (const step of ['rare', 'uncommon'] as const) {
        await submit(page, step);
        let frames = 0;
        for (let t = 0; t < 1500; t += 16) {
          await page.clock.runFor(16);
          const r = await page.evaluate(() => {
            const sc = (window as unknown as { __longShotScene: () => { state: string; ball: { r: number; visible: boolean }; flag: { rect: { x: number; y: number; w: number; h: number } } } }).__longShotScene();
            const c = document.querySelector('[data-testid="yardage-counter"]');
            const b = c && getComputedStyle(c).visibility !== 'hidden' ? c.getBoundingClientRect() : null;
            return { state: sc.state, r: sc.ball.r, visible: sc.ball.visible, flag: sc.flag.rect, counter: b ? { x: b.left, y: b.top, w: b.width, h: b.height } : null };
          });
          if (r.state !== 'flying') break;
          frames++;
          if (r.visible) expect(r.r, `${step} +${t}: ball r`).toBeGreaterThanOrEqual(3);
          if (r.counter) {
            const f = r.flag;
            const c = r.counter;
            const hit = c.x < f.x + f.w && f.x < c.x + c.w && c.y < f.y + f.h && f.y < c.y + c.h;
            expect(hit, `${step} +${t}: counter ${JSON.stringify(c)} intersects the flag ${JSON.stringify(f)}`).toBe(false);
          }
        }
        expect(frames).toBeGreaterThan(30);
        await land(page);
      }
    });
  }
});
