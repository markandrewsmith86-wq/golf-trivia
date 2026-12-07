/**
 * M1 v2 start screen, a11y, layout and map geometry: AC34, 45, 50, 51, 52, 53 (+ start screenshot for 59).
 */
import { test, expect, type Page, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { DISPLAY_STACK, Model, play, shot, stroke, teeOff, tid } from './support';

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).analyze();
  const summary = r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
  // color-contrast was actually evaluated (in passes or incomplete, not skipped).
  const ran = [...r.passes, ...r.incomplete, ...r.violations].some((x) => x.id === 'color-contrast');
  expect(ran, `color-contrast evaluated on ${label}`).toBe(true);
  return r;
}

async function noHScroll(page: Page) {
  const sw = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
  expect(sw).toBeLessThanOrEqual(390);
}

test('AC34: start screen wordmark, tagline, pitch, today, Tee off focus and size', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Long Shot — Gorsemoor Links');
  const wm = tid(page, 'wordmark');
  await expect(wm).toHaveText('Long Shot');
  expect(await wm.evaluate((el) => el.tagName)).toBe('H1');
  const wst = await wm.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { family: cs.fontFamily, weight: Number(cs.fontWeight), size: parseFloat(cs.fontSize) };
  });
  expect(wst.family).toBe(DISPLAY_STACK);
  expect(wst.weight).toBeGreaterThanOrEqual(700);
  expect(wst.size).toBeGreaterThanOrEqual(44);
  const tg = tid(page, 'tagline');
  await expect(tg).toHaveText('A daily golf trivia round');
  const tst = await tg.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { tt: cs.textTransform, ls: parseFloat(cs.letterSpacing), fs: parseFloat(cs.fontSize) };
  });
  expect(tst.tt).toBe('uppercase');
  expect(tst.ls / tst.fs).toBeGreaterThanOrEqual(0.1);
  await expect(tid(page, 'pitch')).toHaveText('Every right answer is a shot. The rarer it is, the further it flies.');
  await expect(tid(page, 'today')).toHaveText('Today: Gorsemoor Links · Hole 1, The Creek');
  const tee = tid(page, 'tee-off');
  await expect(tee).toHaveText('Tee off');
  await expect(tee).toBeFocused();
  expect((await tee.boundingBox())!.height).toBeGreaterThanOrEqual(56);
  const how = tid(page, 'how-it-works');
  expect(await how.evaluate((el) => el.tagName)).toBe('DETAILS');
  await how.locator('summary').click();
  await expect(how).toContainText('Your caddie hands you the shortest club that gets even a Popular answer onto the green. If no club can, you get the Driver.');
  await how.locator('summary').click();
  await shot(page, 'start');
  await noHScroll(page);
  await tee.focus();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'play-screen')).toBeVisible();
  await expect(tid(page, 'answer-input')).toBeFocused();
  // play-bar wordmark
  const small = await tid(page, 'wordmark').evaluate((el) => ({ tag: el.tagName, size: parseFloat(getComputedStyle(el).fontSize) }));
  expect(small.tag).toBe('H1');
  expect(small.size).toBeGreaterThanOrEqual(22);
});

test('AC45: status row is a single ul; Strokes/Penalties once; ≤ 64 px; no dt/dd', async ({ page }) => {
  await teeOff(page);
  const check = async (label: string) => {
    const row = tid(page, 'status-row');
    expect(await row.evaluate((el) => el.tagName)).toBe('UL');
    await expect(row).toHaveAttribute('aria-label', 'Hole status');
    await expect(page.locator('[data-testid="status-row"]')).toHaveCount(1);
    const text = (await row.textContent())!;
    expect(text.match(/Strokes/g)?.length).toBe(1);
    expect(text.match(/Penalties/g)?.length).toBe(1);
    expect.soft((await row.boundingBox())!.height, `status-row height (${label})`).toBeLessThanOrEqual(64);
    expect(await page.locator('dt, dd').count()).toBe(0);
    // each item a single text node
    const nodes = await row.locator('li').evaluateAll((lis) => lis.map((li) => li.childNodes.length));
    expect(nodes.every((n) => n === 1)).toBe(true);
  };
  await check('start');
  // rough club label is the longest
  await play(page, new Model(), ['wrong']);
  await check('rough');
  await shot(page, 'status-row-rough');
  await teeOff(page);
  await play(page, new Model(), ['legendary', 'wrong']);
  await check('bunker');
});

async function size(l: Locator) {
  const b = (await l.boundingBox())!;
  return { w: b.width, h: b.height };
}

test('AC50: touch targets ≥ 44×44', async ({ page }) => {
  await page.goto('/');
  for (const id of ['tee-off']) {
    const s = await size(tid(page, id));
    expect(s.w).toBeGreaterThanOrEqual(44);
    expect(s.h).toBeGreaterThanOrEqual(44);
  }
  await page.keyboard.press('Enter');
  for (const id of ['answer-input', 'answer-submit', 'motion-toggle']) {
    const s = await size(tid(page, id));
    expect(s.w, id).toBeGreaterThanOrEqual(44);
    expect(s.h, id).toBeGreaterThanOrEqual(44);
  }
  await play(page, new Model(), ['rare', 'uncommon', 'popular']);
  const s = await size(tid(page, 'play-again'));
  expect(s.w).toBeGreaterThanOrEqual(44);
  expect(s.h).toBeGreaterThanOrEqual(56);
});

test('AC51: axe — zero violations on start, play start, reveal, bunker+reveal, empty error, finished hole, pickup', async ({ page }) => {
  await page.goto('/');
  await axe(page, 'start');
  await page.locator('summary').click();
  await axe(page, 'start (how it works open)');
  await page.keyboard.press('Escape');
  await tid(page, 'tee-off').click();
  await expect(tid(page, 'play-screen')).toBeVisible();
  await axe(page, 'play start');
  await page.keyboard.press('Enter');
  await axe(page, 'empty-submit error');
  const m = new Model();
  await stroke(page, m, 'legendary');
  await axe(page, 'reveal (legendary)');
  await stroke(page, m, 'wrong');
  await expect(tid(page, 'reveal-hazard')).toHaveText('Bunker: escape question next');
  await axe(page, 'bunker with reveal');
  await stroke(page, m, 'escape');
  await stroke(page, m, 'popular');
  await stroke(page, m, 'popular');
  await axe(page, 'finished hole (bogey)');
  await teeOff(page);
  await play(page, new Model(), Array(9).fill('wrong'));
  await axe(page, 'finished hole (pickup)');
});

test.describe('motion on', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('AC51: axe — zero violations mid-flight and on the landed reveal (motion on)', async ({ page }) => {
    await teeOff(page);
    await page.keyboard.type('Mayo');
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
    await page.waitForTimeout(250);
    await axe(page, 'flying');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 3000 });
    await page.waitForTimeout(400); // reveal fade done
    await axe(page, 'landed reveal (motion on)');
  });
});

test('AC52: layout — no horizontal scroll; question card top/input bottom; map beside the card', async ({ page }) => {
  await page.goto('/');
  await noHScroll(page);
  await page.keyboard.press('Enter');
  await noHScroll(page);
  const card = (await tid(page, 'question-card').boundingBox())!;
  const input = (await tid(page, 'answer-input').boundingBox())!;
  const map = (await tid(page, 'hole-progress').boundingBox())!;
  expect(card.y).toBeLessThanOrEqual(210);
  expect(input.y + input.height).toBeLessThanOrEqual(470);
  expect(map.x + map.width).toBeLessThanOrEqual(390);
  expect(map.x).toBeGreaterThan(card.x + card.width);
  expect(map.width).toBe(128);
  expect(map.height).toBeGreaterThanOrEqual(400);
  // Legend below the grid, texts exact.
  const legend = tid(page, 'hazard-legend');
  await expect(legend.locator('li')).toHaveText([
    'Gorse rough 440–341 yds',
    'Heron Creek (water) 340–201 yds',
    'Bunkers 200–31 yds',
    'Green 30–0 yds',
  ]);
  expect((await legend.boundingBox())!.y).toBeGreaterThanOrEqual(map.y + map.height);
  // After a long reveal (bunker) and on finished screens
  await play(page, new Model(), ['legendary', 'wrong']);
  await noHScroll(page);
  await teeOff(page);
  await play(page, new Model(), ['rare', 'uncommon', 'popular']);
  await noHScroll(page);
  await teeOff(page);
  await play(page, new Model(), Array(9).fill('wrong'));
  await noHScroll(page);
});

async function inside(inner: Locator, outer: Locator, label: string) {
  const i = (await inner.boundingBox())!;
  const o = (await outer.boundingBox())!;
  expect(i, `${label} has a box`).toBeTruthy();
  const ok = i.x >= o.x - 0.5 && i.y >= o.y - 0.5 && i.x + i.width <= o.x + o.width + 0.5 && i.y + i.height <= o.y + o.height + 0.5;
  expect(ok, `${label} ${JSON.stringify(i)} inside map ${JSON.stringify(o)}`).toBe(true);
}

async function geometry(page: Page, r: number) {
  const map = tid(page, 'hole-progress');
  const mb = (await map.boundingBox())!;
  const ball = (await tid(page, 'ball-marker').boundingBox())!;
  const cy = ball.y + ball.height / 2;
  const expected = mb.y + ((24 + r) * mb.height) / 488;
  expect(Math.abs(cy - expected), `ball centre y at ${r}: ${cy} vs ${expected}`).toBeLessThanOrEqual(3);
  await inside(tid(page, 'ball-marker'), map, `ball-marker @${r}`);
  await inside(tid(page, 'ball-tag'), map, `ball-tag @${r}`);
  await inside(tid(page, 'pin-flag'), map, `pin-flag @${r}`);
  for (const s of await tid(page, 'yard-sign').all()) await inside(s, map, `yard-sign ${await s.getAttribute('data-yards')}`);
  return cy;
}

async function signCentres(page: Page) {
  const out: Record<string, number> = {};
  for (const s of await tid(page, 'yard-sign').all()) {
    const b = (await s.boundingBox())!;
    out[(await s.getAttribute('data-yards'))!] = b.y + b.height / 2;
  }
  return out;
}

test('AC53: map geometry — signs ordered, ball y per yardage, nothing clipped', async ({ page }) => {
  await teeOff(page);
  await expect(tid(page, 'yard-sign')).toHaveCount(4);
  const labels = await tid(page, 'yard-sign').evaluateAll((els) => els.map((e) => [e.getAttribute('data-yards'), e.textContent]));
  expect(Object.fromEntries(labels)).toEqual({ '440': 'Tee 440', '300': '300', '200': '200', '100': '100' });
  const sc = await signCentres(page);
  expect(Object.keys(sc).sort()).toEqual(['100', '200', '300', '440']);
  expect(sc['100']).toBeLessThan(sc['200']);
  expect(sc['200']).toBeLessThan(sc['300']);
  expect(sc['300']).toBeLessThan(sc['440']);
  await geometry(page, 440);
  const m = new Model();
  await stroke(page, m, 'rare');
  const cy = await geometry(page, 202);
  expect(cy).toBeGreaterThan(sc['200']);
  expect(cy).toBeLessThan(sc['300']);
  await stroke(page, m, 'uncommon');
  await geometry(page, 20);
  await stroke(page, m, 'popular');
  await inside(tid(page, 'pin-flag'), tid(page, 'hole-progress'), 'pin-flag holed');
  await inside(tid(page, 'ball-tag'), tid(page, 'hole-progress'), 'ball-tag holed');
  // par stroke 3 → 3 yds
  await teeOff(page);
  const p = new Model();
  await play(page, p, ['popular', 'rare', 'common']);
  await geometry(page, 3);
  // bunker lie (tag and lie patch)
  await teeOff(page);
  await play(page, new Model(), ['legendary', 'wrong']);
  await geometry(page, 160);
});
