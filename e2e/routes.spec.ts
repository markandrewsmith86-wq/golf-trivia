/**
 * M1 v3 scripted routes (specs/M1.md §10, §4.2): AC38–41, 43 (no "+0 yds"), 46, 47, 48, 51, 54, 59, 60, 62
 * (+ screenshots for AC67). Default project: reduced motion (playwright.config.ts).
 * Every stroke() also runs the landed-state checks of AC43/AC57/AC60 (support.checkLanded).
 */
import { test, expect, type Page } from '@playwright/test';
import {
  DISPLAY_STACK, Model, TIERS, VERIFIED_MAIN, box, bottom, cy, expectStartOfPlay, intersects, play, right, shot, stroke, teeOff, tid,
  type Step,
} from './support';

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
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
  const res = tid(page, 'shot-result');
  await expect(res).toHaveAttribute('data-tier', row.tier);
  await expect(res).toHaveAttribute('data-correct', row.tier === 'miss' ? 'false' : 'true');
  await expect(res).toHaveAttribute('data-distance', String(row.distance));
  await expect(res).toHaveAttribute('data-nominal', String(row.nominal));
  // AC41
  await expect(res).toHaveText(row.msg);
  await expect(res).toHaveAttribute('role', 'status');
  await expect(res).toHaveAttribute('aria-live', 'polite');
  // AC46: aria-valuenow = 440 − ball-marker[data-yards]
  const hp = tid(page, 'hole-progress');
  const by = Number(await tid(page, 'ball-marker').getAttribute('data-yards'));
  expect(by).toBe(row.yards);
  await expect(hp).toHaveAttribute('aria-valuemax', '440');
  await expect(hp).toHaveAttribute('aria-valuenow', String(row.lie === 'holed' ? 440 : 440 - by));
  if (row.lie === 'holed') await expect(hp).toHaveAttribute('aria-valuetext', 'Holed');
}

/** AC59 map geometry, as relationships, in a landed state at r yds. */
async function geometry(page: Page, r: number) {
  const sc: Record<string, { y: number; right: number }> = {};
  for (const s of await tid(page, 'yard-sign').all()) {
    const b = await box(s, 'yard-sign');
    sc[(await s.getAttribute('data-yards'))!] = { y: cy(b), right: right(b) };
  }
  expect(Object.keys(sc).sort()).toEqual(['100', '200', '300', '440']);
  const [c100, c200, c300, c440] = [sc['100'].y, sc['200'].y, sc['300'].y, sc['440'].y];
  expect(c100).toBeLessThan(c200);
  expect(c200).toBeLessThan(c300);
  expect(c300).toBeLessThan(c440);
  expect(Math.abs((c300 - c200) - (c200 - c100)), 'sign gaps equal').toBeLessThanOrEqual(2);
  expect(Math.abs((c440 - c300) - 1.4 * (c200 - c100)), 'c440−c300 = 1.4 × gap').toBeLessThanOrEqual(3);
  const k = (c440 - c100) / 340;
  const ball = await box(tid(page, 'ball-marker'), 'ball-marker');
  const expectedY = c100 + (r - 100) * k;
  expect(Math.abs(cy(ball) - expectedY), `ball centre y at ${r}: ${cy(ball)} vs ${expectedY}`).toBeLessThanOrEqual(3);
  const flag = await box(tid(page, 'pin-flag'), 'pin-flag');
  expect(Math.abs(bottom(flag) - (c100 - 100 * k)), `cup y ${bottom(flag)} vs ${c100 - 100 * k}`).toBeLessThanOrEqual(4);
  expect(Math.abs(ball.x + ball.width / 2 - 195), 'ball centre x').toBeLessThanOrEqual(3);
  for (const [y, s] of Object.entries(sc)) expect(s.right, `sign ${y} right edge < ball left`).toBeLessThan(ball.x);
  const tag = await box(tid(page, 'ball-tag'), 'ball-tag');
  expect(tag.x, 'ball-tag left > ball right').toBeGreaterThan(right(ball));
  const map = await box(tid(page, 'hole-progress'), 'hole-progress');
  const inside = (b: { x: number; y: number; width: number; height: number }) =>
    b.x >= map.x - 0.5 && b.y >= map.y - 0.5 && right(b) <= right(map) + 0.5 && bottom(b) <= bottom(map) + 0.5;
  for (const id of ['ball-tag', 'pin-flag', 'yard-sign', 'map-lamp', 'hazard-label']) {
    for (const l of await tid(page, id).all()) {
      const b = await box(l, id);
      expect(inside(b), `${id} ${JSON.stringify(b)} inside hole-progress`).toBe(true);
    }
  }
  const header = await box(tid(page, 'play-header'));
  const sheet = await box(tid(page, 'play-sheet'));
  const texts: Record<string, string> = {
    rough: 'Gorse rough 341–440 yds', water: 'Heron Creek Water 201–340', bunker: 'Bunkers 31–200 yds', green: 'Green 0–30 yds',
  };
  await expect(tid(page, 'hazard-label')).toHaveCount(4);
  for (const l of await tid(page, 'hazard-label').all()) {
    const band = (await l.getAttribute('data-band'))!;
    expect((await l.innerText()).replace(/\s+/g, ' ').trim(), `hazard-label ${band}`).toBe(texts[band]);
    const b = await box(l, band);
    expect(b.y, `${band} plate top ≥ header bottom`).toBeGreaterThanOrEqual(bottom(header));
    expect(bottom(b), `${band} plate bottom ≤ sheet top`).toBeLessThanOrEqual(sheet.y);
    expect(right(b), `${band} plate right ≤ 90`).toBeLessThanOrEqual(90);
  }
}

/** AC48: hole-out reveal over the map, clear of the green, flag and tag. */
async function expectHoleOutReveal(page: Page, title: string, note: string, putt?: string) {
  const card = tid(page, 'reveal-card');
  await expect(card).toHaveAttribute('data-hole-out', 'true');
  await expect(card).toHaveAttribute('data-size', 'hero');
  await expect(tid(page, 'reveal-title')).toHaveText(title);
  await expect(tid(page, 'reveal-note')).toHaveText(note);
  if (putt) await expect(tid(page, 'reveal-yards')).toHaveText(putt);
  const panel = await box(card, 'reveal-card');
  const flag = await box(tid(page, 'pin-flag'), 'pin-flag');
  const tag = await box(tid(page, 'ball-tag'), 'ball-tag');
  const sheet = await box(tid(page, 'play-sheet'), 'play-sheet');
  expect(panel.y, `reveal top ${panel.y} ≥ flag bottom ${bottom(flag)} + 40`).toBeGreaterThanOrEqual(bottom(flag) + 40);
  expect(bottom(panel), `reveal bottom ${bottom(panel)} ≤ sheet top ${sheet.y} − 8`).toBeLessThanOrEqual(sheet.y - 8);
  expect(intersects(panel, flag)).toBe(false);
  expect(intersects(panel, tag)).toBe(false);
  const titles = await page.getByTestId('reveal-title').allInnerTexts();
  for (const t of titles) expect(['Legendary', 'Rare', 'Uncommon', 'Common', 'Popular']).not.toContain(t.trim());
}

/** AC47: the finished screen. */
async function expectHoleOver(page: Page, strokes: number, vs: string, label: string, text: string, pctl: number, tally: string, note: string | null) {
  const hr = tid(page, 'hole-result');
  await expect(hr).toHaveAttribute('data-strokes', String(strokes));
  await expect(hr).toHaveAttribute('data-vs-par', vs);
  await expect(hr).toHaveAttribute('data-label', label);
  await expect(hr).toHaveAttribute('data-picked-up', 'false');
  await expect(hr).toHaveAttribute('data-penalties', '0');
  await expect(tid(page, 'result-score')).toHaveText(String(strokes));
  await expect(tid(page, 'result-label')).toHaveText(text);
  await expect(tid(page, 'result-percentile')).toHaveText(`Better than ${pctl}% of players`);
  await expect(tid(page, 'result-sample-note')).toHaveText('Sample data: 1,000 practice players (M1)');
  await expect(tid(page, 'answer-tally')).toHaveText(tally);
  if (note) await expect(tid(page, 'result-note')).toHaveText(note);
  else await expect(tid(page, 'result-note')).toHaveCount(0);
  for (const id of ['question-card', 'answer-input', 'answer-submit']) await expect(tid(page, id)).toHaveCount(0);
  await expect(tid(page, 'play-again')).toBeFocused();
  await expect(tid(page, 'club')).toHaveAttribute('data-club', 'none');
  await expect(tid(page, 'club')).toBeHidden();
  await expect(tid(page, 'distance-to-pin')).toBeHidden();
  await expect(tid(page, 'lie')).toHaveText('Holed');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'holed');
  const rowText = await tid(page, 'status-row').innerText();
  expect(rowText.match(/Holed/g)?.length, `status-row innerText "${rowText}"`).toBe(1);
  const ball = tid(page, 'ball-marker');
  await expect(ball).toHaveAttribute('data-holed', 'true');
  await expect(ball).not.toBeVisible();
  await expect(tid(page, 'ball-tag')).toHaveText('Holed');
  const tallyB = await box(tid(page, 'answer-tally'));
  const scoreB = await box(tid(page, 'result-score'));
  expect(bottom(tallyB), 'answer-tally above result-score').toBeLessThanOrEqual(scoreB.y);
  const st = await tid(page, 'result-score').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { size: parseFloat(cs.fontSize), family: cs.fontFamily };
  });
  expect(st.size).toBeGreaterThanOrEqual(64);
  expect(st.family).toBe(DISPLAY_STACK);
  const vp = page.viewportSize()!;
  for (const id of ['hole-result', 'play-again']) {
    const b = await box(tid(page, id));
    expect(b.x >= 0 && b.y >= 0 && right(b) <= vp.width && bottom(b) <= vp.height, `${id} ${JSON.stringify(b)} inside viewport`).toBe(true);
  }
}

async function runRoute(page: Page, steps: Step[], table: Row[], name: string) {
  const m = new Model();
  for (let i = 0; i < steps.length; i++) {
    await stroke(page, m, steps[i]);
    await expectRow(page, table[i]);
    if (name === 'bogey' && i === 0) {
      await geometry(page, 160);
      await shot(page, 'reveal-legendary');
    }
    if (name === 'birdie' && i === 0) {
      await geometry(page, 202);
      await shot(page, 'reveal-rare');
    }
    if (name === 'par' && i === 0) await shot(page, 'reveal-popular');
    if (name === 'par' && i === 2) await geometry(page, 3);
    if (name === 'bogey' && i === 1) {
      await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', 'bunker');
      await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-tungsten');
      await expect(tid(page, 'question-kicker')).toHaveText('Bunker escape');
      await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
      await shot(page, 'bogey-02-bunker-reveal');
    }
    if (name === 'bogey' && i === 2) {
      await expect(tid(page, 'bunker-attempt')).toHaveCount(0);
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-tier', 'escape');
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-correct', 'true');
      await shot(page, 'bogey-03-bunker-escape');
    }
    if (table[i].lie === 'green') await shot(page, `${name}-green`);
  }
  return m;
}

function trackRequests(page: Page) {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  return urls;
}
const ORIGIN = 'http://localhost:5179';

test.describe('§10 scripted routes', () => {
  test('AC38 AC41 AC43 AC46 AC47 AC48 AC59 AC60 AC62: birdie route §10.1', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await expectStartOfPlay(page);
    await geometry(page, 440);
    await shot(page, 'play-01-idle');
    await runRoute(page, ['rare', 'uncommon', 'popular'], BIRDIE, 'birdie');
    await expectHoleOver(page, 3, '-1', 'Birdie', 'Birdie (-1)', 94, '3 of 3 correct', 'Every answer right.');
    await expectHoleOutReveal(page, 'Birdie!', 'Popular answer, holed in 3.', 'Putt 20 yds');
    await shot(page, 'result-birdie');
    // Close at hole end: reveal gone, play-again keeps focus, result unchanged.
    await tid(page, 'reveal-dismiss').click();
    await expect(tid(page, 'reveal-card')).toHaveCount(0);
    await expect(tid(page, 'play-again')).toBeFocused();
    await expect(tid(page, 'shot-result')).toHaveText(BIRDIE[2].msg);
    await shot(page, 'result-birdie-closed');
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((u) => !u.startsWith(ORIGIN))).toEqual([]);
  });

  test('AC39 AC41 AC43 AC46 AC47 AC48 AC59 AC60 AC62: par route §10.2', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await runRoute(page, ['popular', 'rare', 'common', 'popular'], PAR, 'par');
    await expectHoleOver(page, 4, '0', 'Par', 'Par (E)', 73, '4 of 4 correct', 'Every answer right.');
    await expectHoleOutReveal(page, 'Par!', 'Popular answer, holed in 4.', 'Putt 3 yds');
    await shot(page, 'result-par');
    expect(urls.filter((u) => !u.startsWith(ORIGIN))).toEqual([]);
  });

  test('AC40 AC41 AC43 AC47 AC48 AC59 AC60 AC62: bogey via bunker §10.3', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await runRoute(page, ['legendary', 'wrong', 'escape', 'popular', 'popular'], BOGEY, 'bogey');
    await expectHoleOver(page, 5, '1', 'Bogey', 'Bogey (+1)', 44, '4 of 5 correct', null);
    await expectHoleOutReveal(page, 'Holed!', 'Popular answer, holed in 5.', 'Putt 26 yds');
    await shot(page, 'result-bogey');
    expect(urls.filter((u) => !u.startsWith(ORIGIN))).toEqual([]);
  });
});

test.describe('§4.2 one tier every stroke', () => {
  const expected: Record<string, { path: number[]; strokes: number; label: string; note: string }> = {
    legendary: { path: [160, 3, 0], strokes: 3, label: 'Birdie (-1)', note: 'Every answer right.' },
    rare: { path: [202, 3, 0], strokes: 3, label: 'Birdie (-1)', note: 'Every answer right.' },
    uncommon: { path: [258, 76, 3, 0], strokes: 4, label: 'Par (E)', note: 'Every answer right.' },
    common: { path: [314, 188, 62, 3, 0], strokes: 5, label: 'Bogey (+1)', note: 'Every answer right. Rarer picks fly further.' },
    popular: { path: [356, 272, 188, 104, 20, 0], strokes: 6, label: 'Double Bogey (+2)', note: 'Every answer right. Rarer picks fly further.' },
  };
  for (const tier of TIERS) {
    test(`all-${tier} round → ${expected[tier].strokes}`, async ({ page }) => {
      await teeOff(page);
      const m = new Model();
      const path: number[] = [];
      while (!m.over) {
        await stroke(page, m, tier);
        path.push(Number(await tid(page, 'distance-to-pin').getAttribute('data-yards')));
        if (m.strokes === 1 && (tier === 'uncommon' || tier === 'common')) await shot(page, `reveal-${tier}`);
      }
      expect(path).toEqual(expected[tier].path);
      await expect(tid(page, 'result-label')).toHaveText(expected[tier].label);
      await expect(tid(page, 'answer-tally')).toHaveText(`${expected[tier].strokes} of ${expected[tier].strokes} correct`);
      await expect(tid(page, 'result-note')).toHaveText(expected[tier].note);
      if (tier === 'popular') await shot(page, 'result-double-bogey');
    });
  }
});

test('AC51: keyboard only — birdie route with Enter and typing, focus after every stroke', async ({ page }) => {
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

test('AC51/§7.7: Tab order has no trap and the reveal never takes focus', async ({ page }) => {
  await teeOff(page);
  await stroke(page, new Model(), 'rare');
  await expect(tid(page, 'answer-input')).toBeFocused();
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    seen.push(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset?.testid ?? document.activeElement?.tagName ?? ''));
  }
  expect(seen).toContain('answer-submit');
  expect(seen).toContain('motion-toggle');
  expect(new Set(seen).size).toBeGreaterThan(2);
});

test('AC54: Play again restores the start of play, then the birdie route repeats identically', async ({ page }) => {
  await teeOff(page);
  const first = new Model();
  await play(page, first, ['rare', 'uncommon', 'popular']);
  const firstMsgs = first.message;
  await expect(tid(page, 'reveal-card')).toHaveCount(1); // hole-out reveal still up: Play again must clear it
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
  await expectHoleOver(page, 3, '-1', 'Birdie', 'Birdie (-1)', 94, '3 of 3 correct', 'Every answer right.');
});

test('AC54: Play again after the bogey route resets the bunker queue too', async ({ page }) => {
  await teeOff(page);
  await play(page, new Model(), ['legendary', 'wrong', 'escape', 'popular', 'popular']);
  await page.keyboard.press('Enter');
  await expectStartOfPlay(page);
  const m = new Model();
  await play(page, m, ['legendary', 'wrong']);
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-tungsten');
  expect(VERIFIED_MAIN.length).toBe(9);
});
