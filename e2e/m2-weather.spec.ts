/**
 * M2 §8 D: weather (AC33–AC39) and G AC55 (no backend, no feed). Expected copy and route tables are the spec's
 * (§2.8, §7), with the owner's §12.1 rule: wind is shown in words only.
 */
import { test, expect, type Page } from '@playwright/test';
import { Model, bottom, box, right, tid } from './support';
import {
  NO_NUMBERS, ROUTE_71, ROUTE_72, SIZES, TIMEOUT, WEATHER_COPY, WEATHER_IDS, WIND_SENTENCE, dismissReveal, land, m2shot, open, scene, start, submit,
  type WeatherId,
} from './m2-support';

interface WRow { tier: string; nominal: number; moved: number; yards: number; lie: string; club: string; strokes: number; msg: string; wind: string | null }

/** §7.1 strong headwind, birdie. */
const R71: WRow[] = [
  { tier: 'rare', nominal: 231, moved: 231, yards: 209, lie: 'fairway', club: 'driver', strokes: 1, msg: 'Stroke 1: Rare answer. Driver 231 yds, headwind cost 7 yds. 209 yds to pin, Fairway.', wind: 'Headwind cost 7 yds' },
  { tier: 'rare', nominal: 231, moved: 206, yards: 3, lie: 'green', club: 'putter', strokes: 2, msg: 'Stroke 2: Rare answer. Driver 206 yds, stopped pin-high. 3 yds to pin, Green.', wind: null },
  { tier: 'popular', nominal: 3, moved: 3, yards: 0, lie: 'holed', club: 'none', strokes: 3, msg: 'Stroke 3: Popular answer. Holed out in 3.', wind: null },
];
/** §7.2 strong headwind, all Popular. */
const R72: WRow[] = [
  ...[371, 302, 233, 164, 95, 26].map((r, i): WRow => ({
    tier: 'popular', nominal: 69, moved: 69, yards: r, lie: r <= 30 ? 'green' : 'fairway', club: r <= 30 ? 'putter' : 'driver', strokes: i + 1,
    msg: `Stroke ${i + 1}: Popular answer. Driver 69 yds, headwind cost 15 yds. ${r} yds to pin, ${r <= 30 ? 'Green' : 'Fairway'}.`, wind: 'Headwind cost 15 yds',
  })),
  { tier: 'popular', nominal: 26, moved: 26, yards: 0, lie: 'holed', club: 'none', strokes: 7, msg: 'Stroke 7: Popular answer. Holed out in 7.', wind: null },
];

async function expectWRow(page: Page, row: WRow, label: string) {
  const res = tid(page, 'shot-result');
  await expect(res, label).toHaveText(row.msg);
  await expect(res).toHaveAttribute('data-tier', row.tier);
  await expect(res).toHaveAttribute('data-correct', 'true');
  await expect(res).toHaveAttribute('data-distance', String(row.moved));
  await expect(res).toHaveAttribute('data-nominal', String(row.nominal));
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', String(row.yards));
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', row.lie);
  await expect(tid(page, 'club')).toHaveAttribute('data-club', row.club);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(row.strokes));
  if (row.lie === 'holed') return;
  await expect(tid(page, 'reveal-yards')).toHaveText(`+${row.moved} yds`);
  if (row.wind) await expect(tid(page, 'reveal-wind')).toHaveText(row.wind);
  else await expect(tid(page, 'reveal-wind')).toHaveCount(0);
}

/**
 * Loop-2 critic must-fix 5 (AC33 geometric check): every hazard-label box lies fully inside the viewport and above
 * the start-sheet top, and elementFromPoint at its centre returns the label (nothing covers it).
 */
async function expectLegendClear(page: Page) {
  const r = await page.evaluate(() => {
    const sheetTop = document.querySelector('[data-testid="start-sheet"]')!.getBoundingClientRect().top;
    return [...document.querySelectorAll<HTMLElement>('[data-testid="hazard-label"]')].map((e) => {
      const b = e.getBoundingClientRect();
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { text: e.innerText.replace(/\s+/g, ' '), top: b.top, bottom: b.bottom, left: b.left, right: b.right, sheetTop, hit: !!hit && e.contains(hit), vw: innerWidth };
    });
  });
  expect(r).toHaveLength(4);
  for (const l of r) {
    expect(l.top, `${l.text} top in view`).toBeGreaterThanOrEqual(0);
    expect(l.left >= 0 && l.right <= l.vw, `${l.text} inside x`).toBe(true);
    expect(l.bottom, `${l.text} above the start sheet`).toBeLessThanOrEqual(l.sheetTop);
    expect(l.hit, `${l.text}: elementFromPoint at its centre returns it`).toBe(true);
  }
}

test.describe('AC33 hazard legend fully visible (loop-2 must-fix 5)', () => {
  for (const [w, h] of [[320, 568], [360, 640], [375, 548], [375, 667], [390, 500], [390, 844], [1280, 800]] as const) {
    test(`${w}×${h}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      for (const id of ['strong-head', 'calm'] as WeatherId[]) {
        await open(page, { weather: id });
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        await expectLegendClear(page);
      }
    });
  }
});

test('Owner rule: the weather is words only on the card, the plate and the screen-reader text, in all five weathers', async ({ page }) => {
  for (const id of WEATHER_IDS) {
    await open(page, { weather: id });
    const card = await tid(page, 'weather-card').innerText();
    expect(card, `${id} card`).not.toMatch(NO_NUMBERS);
    // (the snapshot's own `[level=2]` heading marker is not page text)
    expect((await tid(page, 'weather-card').ariaSnapshot()).replace(/\[level=\d\]/g, ''), `${id} card a11y`).not.toMatch(NO_NUMBERS);
    await tid(page, 'tee-off').click();
    const plate = tid(page, 'weather-plate');
    expect(await plate.innerText(), `${id} plate`).not.toMatch(NO_NUMBERS);
    expect(await tid(page, 'weather-plate-sr').textContent(), `${id} sr`).not.toMatch(NO_NUMBERS);
    expect((await plate.ariaSnapshot()).replace(/\[level=\d\]/g, ''), `${id} plate a11y`).not.toMatch(NO_NUMBERS);
    expect(await plate.evaluate((e) => e.outerHTML), `${id} plate html`).not.toMatch(/\d+\s*(mph|km)|%/i);
  }
});

// ------------------------------------------------------------------------------------------------ AC33
for (const [name, vp] of [['390×844', SIZES.regular], ['375×548', SIZES.compact]] as const) {
  test.describe(`AC33 start screen weather card ${name}`, () => {
    test.use({ viewport: vp });
    for (const id of ['calm', 'strong-head', 'breeze-tail'] as WeatherId[]) {
      test(id, async ({ page }) => {
        await open(page, { weather: id });
        const c = WEATHER_COPY[id];
        await expect(tid(page, 'start-screen')).toHaveAttribute('data-weather', id);
        await expect(tid(page, 'weather-kicker')).toHaveText("Today's weather");
        await expect(tid(page, 'weather-title')).toHaveText(c.title);
        await expect(tid(page, 'weather-effect')).toHaveText(c.effect);
        // Owner rule §12.1: words only, no speed, unit or percentage.
        expect(await tid(page, 'weather-card').textContent()).not.toMatch(NO_NUMBERS);
        const icon = tid(page, 'weather-card').getByTestId('weather-icon');
        await expect(icon).toHaveAttribute('data-wind', id);
        await expect(icon).toHaveAttribute('aria-hidden', 'true');
        const card = await box(tid(page, 'weather-card'));
        const sheet = await box(tid(page, 'start-sheet'));
        expect(card.x >= 0 && card.y >= 0 && right(card) <= vp.width && bottom(card) <= vp.height, `card ${JSON.stringify(card)} in viewport`).toBe(true);
        expect(bottom(card), 'card above start-sheet').toBeLessThanOrEqual(sheet.y);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        expect(await tid(page, 'how-it-works').textContent()).toContain(WIND_SENTENCE);
        const legend = tid(page, 'start-preview').getByTestId('hazard-legend');
        await expect(legend).toHaveCount(1);
        const texts = await legend.getByTestId('hazard-label').evaluateAll((ls) => ls.map((l) => (l.textContent ?? '').replace(/\s+/g, ' ').trim()));
        expect(texts).toEqual(['Gorse rough 341–440 yds', 'Heron Creek Water 201–340', 'Bunkers 31–200 yds', 'Green 0–30 yds']);
        await expectLegendClear(page);
        if (name === '390×844') await m2shot(page, `start-${id}`);
      });
    }
  });
}

// ------------------------------------------------------------------------------------------------ AC34
test('AC34: selection — default strong-head, calm, bogus → default (one warning), Play again and reload keep it', async ({ page }) => {
  const warns: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning') warns.push(m.text()); });
  await page.goto('/');
  await expect(tid(page, 'start-screen')).toHaveAttribute('data-weather', 'strong-head');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'play-screen')).toHaveAttribute('data-weather', 'strong-head');
  await page.goto('/?weather=calm');
  await expect(tid(page, 'start-screen')).toHaveAttribute('data-weather', 'calm');
  const before = warns.length;
  await page.goto('/?weather=bogus');
  await expect(tid(page, 'start-screen')).toHaveAttribute('data-weather', 'strong-head');
  expect(warns.length - before, 'one console.warn for an unknown id').toBe(1);
  // Play again keeps the weather; a reload returns to the start screen with it.
  await start(page, { weather: 'breeze-tail' });
  for (let i = 0; i < 9; i++) {
    await submit(page, 'wrong');
    await land(page);
  }
  await expect(tid(page, 'play-again')).toBeVisible();
  await expect(tid(page, 'play-again')).toHaveAttribute('data-armed', 'true');
  await tid(page, 'play-again').click();
  await expect(tid(page, 'play-screen')).toHaveAttribute('data-weather', 'breeze-tail');
  await page.reload();
  await expect(tid(page, 'start-screen')).toHaveAttribute('data-weather', 'breeze-tail');
});

// ------------------------------------------------------------------------------------------------ AC35
for (const motion of ['reduce', 'no-preference'] as const) {
  test.describe(`AC35 play plate, ${motion === 'reduce' ? 'reduced motion' : 'motion on'}`, () => {
    test.use({ reducedMotion: motion });
    for (const id of WEATHER_IDS) {
      test(id, async ({ page }) => {
        await start(page, { weather: id });
        const c = WEATHER_COPY[id];
        const plate = tid(page, 'weather-plate');
        const vis = plate.locator('[aria-hidden="true"]').first();
        await expect(vis).toHaveText(c.title);
        expect(await plate.innerText()).not.toMatch(NO_NUMBERS);
        expect((await tid(page, 'weather-plate-sr').innerText()).trim()).toBe(c.sr);
        expect(await plate.ariaSnapshot()).toContain(c.sr);
        expect(await plate.ariaSnapshot()).not.toContain(`${c.title}\n`);
        // DOM order: after play-header, before play-sheet.
        const order = await page.evaluate(() => {
          const q = (id: string) => document.querySelector(`[data-testid="${id}"]`)!;
          const f = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
          return f(q('play-header'), q('weather-plate')) && f(q('weather-plate'), q('play-sheet'));
        });
        expect(order).toBe(true);
        const s = await scene(page);
        expect(s.flag.pennant).toBe(id === 'calm' ? 'hang' : id.startsWith('breeze') ? 'half' : 'flat');
        expect(s.flag.side).toBe('left');
        if (motion === 'no-preference') {
          if (id === 'calm') expect(s.wind.streaks).toBe(0);
          else {
            expect(s.wind.streaks).toBeGreaterThanOrEqual(6);
            expect(s.wind.streakDir).toBe(id.endsWith('head') ? 'toward' : 'away');
          }
        } else {
          expect(s.wind.streaks, 'no streaks with reduced motion').toBe(0);
        }
        await submit(page, 'rare');
        await land(page);
        expect(await plate.evaluate((e) => getComputedStyle(e).visibility), 'hidden while the reveal is up').toBe('hidden');
        await dismissReveal(page);
        expect(await plate.evaluate((e) => getComputedStyle(e).visibility), 'visible after dismissal').toBe('visible');
      });
    }
  });
}

// ------------------------------------------------------------------------------------------------ AC36–AC38
test('AC36: §7.1 strong-head birdie route — every row, reveal-wind and the result', async ({ page }) => {
  await start(page, { weather: 'strong-head' });
  for (let i = 0; i < ROUTE_71.length; i++) {
    await submit(page, ROUTE_71[i]);
    await land(page);
    await expectWRow(page, R71[i], `§7.1 stroke ${i + 1}`);
    if (i === 0) await m2shot(page, 'reveal-hero-wind');
  }
  await expect(tid(page, 'result-score')).toHaveText('3');
  await expect(tid(page, 'result-label')).toHaveText('Birdie (-1)');
  await expect(tid(page, 'answer-tally')).toHaveText('3 of 3 correct');
  await expect(tid(page, 'result-percentile')).toHaveText('Better than 94% of players');
});

test('AC37: §7.2 strong-head all-Popular route — every message and the result fields', async ({ page }) => {
  await start(page, { weather: 'strong-head' });
  const typed: string[] = [];
  for (let i = 0; i < ROUTE_72.length; i++) {
    typed.push(await submit(page, ROUTE_72[i]));
    await land(page);
    await expectWRow(page, R72[i], `§7.2 stroke ${i + 1}`);
  }
  expect(typed).toEqual(['Dublin', 'New York', 'France', 'Alpha', 'Hydrogen', 'Brazil', 'Paris']);
  await expect(tid(page, 'result-score')).toHaveText('7');
  await expect(tid(page, 'result-label')).toHaveText('Triple Bogey (+3)');
  await expect(tid(page, 'answer-tally')).toHaveText('7 of 7 correct');
  await expect(tid(page, 'result-percentile')).toHaveText('Better than 11% of players');
  await expect(tid(page, 'result-note')).toHaveText('Every answer right. Rarer picks fly further.');
  await expect(tid(page, 'result-last')).toHaveText('Last putt: “Paris”, Popular answer, 26 yds.');
});

test('AC38: §7.3 strong-tail Legendary stroke', async ({ page }) => {
  await start(page, { weather: 'strong-tail' });
  const t = await submit(page, 'legendary');
  expect(t).toBe('Monaghan');
  await land(page);
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Legendary answer. Driver 308 yds, tailwind added 28 yds. 132 yds to pin, Fairway.');
  await expect(tid(page, 'reveal-wind')).toHaveText('Tailwind added 28 yds');
  await expect(tid(page, 'reveal-yards')).toHaveText('+308 yds');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-distance', '308');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-nominal', '308');
  // reveal-wind shares reveal-yards' row (adds no height): same vertical centre, to its right.
  const y = await box(tid(page, 'reveal-yards'));
  const w = await box(tid(page, 'reveal-wind'));
  expect(w.x).toBeGreaterThan(y.x);
  expect(Math.abs(w.y + w.height / 2 - (y.y + y.height / 2))).toBeLessThanOrEqual(6);
});

// ------------------------------------------------------------------------------------------------ AC39
test('AC39: misses ignore the weather — rough miss at the tee and the §10.5 timeout under strong-head', async ({ page }) => {
  await start(page, { weather: 'strong-head' });
  const m = new Model();
  await submit(page, 'wrong');
  await land(page);
  m.apply('wrong', 'xyzzy', null, 1000);
  await expect(tid(page, 'shot-result')).toHaveText(m.message);
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'rough');
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', '440');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await expect(tid(page, 'reveal-wind')).toHaveCount(0);

  await start(page, { weather: 'strong-head', clock: true });
  await submit(page, TIMEOUT[0]);
  await land(page);
  await submit(page, 'timeout');
  await land(page);
  // M1 §10.5 stroke 2 message, at this weather's lie (Rare under a strong headwind leaves 209, still in the creek band).
  await expect(tid(page, 'shot-result')).toHaveText("Stroke 2: Time's up. In the water: 1 penalty stroke, ball dropped. 209 yds to pin.");
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'true');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '3');
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '1');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'fairway');
});

// ------------------------------------------------------------------------------------------------ AC55
test('AC55: no backend, no feed — start screen and the §7.1 and §7.2 routes hit only the preview origin, with no fetch/XHR', async ({ page, baseURL }) => {
  const reqs: { url: string; type: string }[] = [];
  page.on('request', (r) => reqs.push({ url: r.url(), type: r.resourceType() }));
  await open(page, { weather: 'strong-head' });
  await page.keyboard.press('Enter');
  for (const s of ROUTE_71) { await submit(page, s); await land(page); }
  await start(page, { weather: 'strong-head' });
  for (const s of ROUTE_72) { await submit(page, s); await land(page); }
  const origin = new URL(baseURL!).origin;
  const foreign = reqs.filter((r) => new URL(r.url).origin !== origin);
  expect(foreign, 'requests off the preview origin').toEqual([]);
  expect(reqs.filter((r) => r.type === 'fetch' || r.type === 'xhr'), 'fetch/XHR').toEqual([]);
  expect(reqs.filter((r) => r.type === 'font'), 'font requests').toEqual([]);
});
