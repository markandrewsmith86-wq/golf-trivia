/**
 * M2 §8 G: axe (AC53), contrast pairs (AC54), the remaining review screenshots (AC56), and the §2.5 longest-message
 * measurement. axe-core needs real time (it schedules its own timers), so no page.clock here.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { box, tid } from './support';
import { SIZES, dismissReveal, land, m2shot, open, playSteps, start, submit } from './m2-support';

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).analyze();
  const summary = r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
  const ran = [...r.passes, ...r.incomplete, ...r.violations].some((x) => x.id === 'color-contrast');
  expect(ran, `color-contrast evaluated on ${label}`).toBe(true);
}

test('AC53: axe — start (calm, strong-head, breeze-tail), play start, hero with reveal-wind, card, bunker, 5 s warning, finished, pickup (regular)', async ({ page }) => {
  test.setTimeout(180_000);
  for (const w of ['calm', 'strong-head', 'breeze-tail']) {
    await open(page, { weather: w });
    await axe(page, `start ${w}`);
  }
  await start(page, { weather: 'strong-head' });
  await axe(page, 'play start regular');
  await submit(page, 'rare');
  await land(page);
  await expect(tid(page, 'reveal-wind')).toBeVisible();
  await axe(page, 'hero reveal with reveal-wind');
  await submit(page, 'rare');
  await land(page);
  await submit(page, 'popular');
  await land(page);
  await axe(page, 'finished (regular)');
  await start(page);
  await playSteps(page, ['popular']);
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-size', 'card');
  await axe(page, 'card reveal');
  await start(page);
  await playSteps(page, ['legendary', 'wrong']);
  await axe(page, 'bunker with reveal');
  await dismissReveal(page);
  await expect(tid(page, 'timer-warning')).toHaveText('5 s left', { timeout: 20_000 });
  await axe(page, 'timer warning at 5 s');
  await start(page);
  await playSteps(page, Array(9).fill('wrong'));
  await axe(page, 'pickup (regular)');
});

test.describe('AC53 compact', () => {
  test.use({ viewport: SIZES.compact });
  test('axe — play start, finished and pickup in compact', async ({ page }) => {
    test.setTimeout(120_000);
    await start(page, { weather: 'strong-head' });
    await axe(page, 'play start compact');
    await playSteps(page, ['rare', 'rare', 'popular']);
    await axe(page, 'finished (compact)');
    await start(page);
    await playSteps(page, Array(9).fill('wrong'));
    await axe(page, 'pickup (compact)');
  });
});

test('AC53 touch: axe on a touch-context reveal', async ({ browser }) => {
  const ctx = await browser.newContext({ isMobile: true, hasTouch: true, viewport: SIZES.regular, deviceScaleFactor: 3, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await start(page, { weather: 'strong-head' });
  await playSteps(page, ['rare']);
  await axe(page, 'touch reveal');
  await ctx.close();
});

// ------------------------------------------------------------------------------------------------ AC54
test('AC54: every M2 text pair is an existing §9.1 pair (no new tokens)', async ({ page }) => {
  const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
  const T = { night: '#0F1713', raised: '#21332A', cream: '#F4EAD5', parchment: '#CFC3A6', mint: '#86D6B4', wood: '#5B3A1F' };
  const bgOf = (page: Page, id: string) => tid(page, id).evaluate((e) => {
    for (let a: Element | null = e; a; a = a.parentElement) {
      const c = getComputedStyle(a).backgroundColor;
      if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
    }
    return '';
  });
  const fg = (page: Page, id: string) => tid(page, id).evaluate((e) => getComputedStyle(e).color);
  await open(page, { weather: 'strong-head' });
  expect(await fg(page, 'weather-kicker')).toBe(rgb(T.mint));
  expect(await bgOf(page, 'weather-kicker')).toBe(rgb(T.night));
  expect(await fg(page, 'weather-title')).toBe(rgb(T.cream));
  expect(await fg(page, 'weather-effect')).toBe(rgb(T.parchment));
  expect(await bgOf(page, 'weather-effect')).toBe(rgb(T.night));
  await tid(page, 'tee-off').focus();
  await page.keyboard.press('Enter');
  const plateTitle = page.locator('[data-testid="weather-plate"] .plate-title');
  expect(await plateTitle.evaluate((e) => getComputedStyle(e).color)).toBe(rgb(T.cream));
  expect(await bgOf(page, 'weather-plate')).toBe(rgb(T.night));
  const sign = page.locator('[data-testid="yard-sign"][data-visible="true"]').first();
  expect(await sign.evaluate((e) => getComputedStyle(e).color)).toBe(rgb(T.cream));
  expect(await sign.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(rgb(T.wood));
  await submit(page, 'rare');
  await land(page);
  expect(await fg(page, 'reveal-wind')).toBe(rgb(T.parchment));
  // The panel's raised fill is its pixel border-image (centre fill #21332A), not a background colour: nothing between
  // reveal-wind and the panel paints a background, and the panel's fill is --raised.
  const panel = await tid(page, 'reveal-wind').evaluate((e) => {
    const between: string[] = [];
    let a: Element | null = e;
    for (; a && (a as HTMLElement).dataset.testid !== 'reveal-card'; a = a.parentElement) between.push(getComputedStyle(a).backgroundColor);
    return { between, fill: a ? getComputedStyle(a).borderImageSource : '' };
  });
  expect(panel.between.every((c) => c === 'rgba(0, 0, 0, 0)')).toBe(true);
  expect(panel.fill).toContain('%2321332A');
});

// ------------------------------------------------------------------------------------------------ §2.5 longest message
test('§2.5: the longest wind message fits in 2 lines at 13 px in 358 px (measured and logged)', async ({ page }) => {
  await start(page, { weather: 'strong-head' });
  const longest = 'Stroke 9: Uncommon answer. Driver 117 yds, headwind cost 11 yds, stopped pin-high. 3 yds to pin, Green.';
  const r = await tid(page, 'shot-result').evaluate((el, text) => {
    const c = el.cloneNode(false) as HTMLElement;
    c.removeAttribute('data-testid');
    c.removeAttribute('role');
    c.removeAttribute('aria-live');
    c.style.width = '358px';
    c.style.position = 'absolute';
    c.style.visibility = 'hidden';
    c.textContent = text;
    el.parentElement!.appendChild(c);
    const cs = getComputedStyle(c);
    const out = { h: c.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight), fs: parseFloat(cs.fontSize) };
    c.remove();
    return out;
  }, longest);
  const lines = Math.round(r.h / r.lh);
  console.log(`§2.5 longest message at ${r.fs}px in 358px: ${lines} line(s) (${r.h}px, line-height ${r.lh}px)`);
  expect(r.fs).toBe(13);
  expect(lines).toBeLessThanOrEqual(2);
});

// ------------------------------------------------------------------------------------------------ AC56 (the rest)
test('AC56: play-start-regular (strong head, 390×844)', async ({ page }) => {
  await start(page, { weather: 'strong-head' });
  await page.waitForTimeout(100);
  await m2shot(page, 'play-start-regular');
});
test.describe('AC56 compact', () => {
  test.use({ viewport: SIZES.compact });
  test('play-start-compact (strong head, 375×548)', async ({ page }) => {
    await start(page, { weather: 'strong-head' });
    await page.waitForTimeout(100);
    await m2shot(page, 'play-start-compact');
  });
});
test.describe('AC56 motion on', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('flight-mid-strong-head (§7.1 stroke 1 at 600 ms)', async ({ page }) => {
    await start(page, { weather: 'strong-head', clock: true });
    await submit(page, 'rare');
    await page.clock.runFor(600);
    await m2shot(page, 'flight-mid-strong-head');
    await page.clock.runFor(1000);
    await land(page);
    await expect(tid(page, 'reveal-yards')).toHaveText('+231 yds');
    expect((await box(tid(page, 'reveal-card'))).height).toBeGreaterThan(0);
  });
});
