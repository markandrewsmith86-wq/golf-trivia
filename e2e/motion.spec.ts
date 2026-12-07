/**
 * M1 v2 shot animation (specs/M1.md §8): AC56, 57, 58. This file overrides reducedMotion per describe.
 * Timings are measured inside the page with performance.now() (Enter keydown → MutationObserver records).
 */
import { test, expect, type Page } from '@playwright/test';
import { answerOfTier, questionById, shot, teeOff, tid, type TierId } from './support';

type Rec = { k: 'enter' | 'state' | 'kind' | 'text' | 'counter'; v: string; t: number };

async function instrument(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __log: { k: string; v: string; t: number }[] };
    w.__log = [];
    const push = (k: string, v: string) => w.__log.push({ k, v, t: performance.now() });
    document.addEventListener('keydown', (e) => { if (e.key === 'Enter') push('enter', ''); }, true);
    const hp = document.querySelector('[data-testid="hole-progress"]') as HTMLElement;
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.attributeName === 'data-state') push('state', hp.dataset.state ?? '');
        if (m.attributeName === 'data-anim-kind') push('kind', hp.dataset.animKind ?? '');
      }
    }).observe(hp, { attributes: true, attributeFilter: ['data-state', 'data-anim-kind'] });
    const sr = document.querySelector('[data-testid="shot-result"]')!;
    new MutationObserver(() => push('text', sr.textContent ?? '')).observe(sr, { childList: true, characterData: true, subtree: true });
    setInterval(() => {
      const c = document.querySelector('[data-testid="yardage-counter"]');
      if (c) push('counter', c.textContent ?? '');
    }, 50);
  });
}
const log = (page: Page) => page.evaluate(() => (window as unknown as { __log: Rec[] }).__log.slice());
const clear = (page: Page) => page.evaluate(() => { (window as unknown as { __log: Rec[] }).__log.length = 0; });

async function answerFor(page: Page, tier: TierId) {
  const id = (await tid(page, 'question-prompt').getAttribute('data-question-id'))!;
  return answerOfTier(questionById(id), tier).text;
}

/** Type + Enter, wait for landing; returns {flyMs, landMs} relative to the Enter keydown. */
async function timedStroke(page: Page, text: string, opts: { midShot?: string; midAt?: number } = {}) {
  await clear(page);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  if (opts.midShot) {
    await page.waitForTimeout(opts.midAt ?? 450);
    await shot(page, opts.midShot);
  }
  await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 4000 });
  const l = await log(page);
  const enter = l.find((r) => r.k === 'enter')!.t;
  const fly = l.find((r) => r.k === 'state' && r.v === 'flying');
  const land = l.find((r) => r.k === 'state' && r.v === 'landed');
  return { l, enter, flyMs: fly ? fly.t - enter : null, landMs: land ? land.t - enter : null, landT: land?.t ?? null };
}

test.describe('motion on (no-preference)', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('AC56: flight — flying ≤150 ms, input locked, monotone counter, lands 1100–2000 ms, text only at landing', async ({ page }) => {
    await teeOff(page);
    await expect(tid(page, 'motion-toggle')).toHaveText('Motion: On');
    await expect(tid(page, 'motion-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'idle');
    await instrument(page);
    const rare = await answerFor(page, 'rare');
    await page.keyboard.type(rare);
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'shot');
    await expect(tid(page, 'answer-input')).toHaveAttribute('readonly', '');
    await expect(tid(page, 'answer-input')).toBeFocused();
    await expect(tid(page, 'answer-submit')).toHaveAttribute('aria-disabled', 'true');
    await expect(tid(page, 'answer-submit')).toHaveText('Flying…');
    // Flying keeps the Hit colours (no greyed state).
    const colours = await tid(page, 'answer-submit').evaluate((el) => {
      const cs = getComputedStyle(el);
      return [cs.color, cs.backgroundColor, cs.opacity];
    });
    await expect(tid(page, 'shot-result')).toHaveText('');
    await page.waitForTimeout(350);
    await shot(page, 'motion-mid-flight');
    // Second Enter and typing during flight.
    await page.keyboard.press('Enter');
    await page.keyboard.type('Dublin');
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 4000 });
    const l = await log(page);
    const enter = l.find((r) => r.k === 'enter')!.t;
    const fly = l.find((r) => r.k === 'state' && r.v === 'flying')!;
    const land = l.find((r) => r.k === 'state' && r.v === 'landed')!;
    expect(fly.t - enter, 'flying after Enter (ms)').toBeLessThanOrEqual(150);
    const landMs = land.t - enter;
    expect(landMs, 'landed after Enter (ms)').toBeGreaterThanOrEqual(1100);
    expect(landMs).toBeLessThanOrEqual(2000);
    const counters = l.filter((r) => r.k === 'counter' && r.t >= enter && r.t < land.t).map((r) => Number(/\+(\d+) yds/.exec(r.v)?.[1]));
    expect(counters.length).toBeGreaterThan(10);
    for (let i = 1; i < counters.length; i++) expect(counters[i], `counter sample ${i}: ${counters.join(',')}`).toBeGreaterThanOrEqual(counters[i - 1]);
    expect(counters[0]).toBeLessThan(238);
    const texts = l.filter((r) => r.k === 'text');
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) expect(t.t, 'shot-result changed before landing').toBeGreaterThanOrEqual(land.t - 1);
    await expect(tid(page, 'yardage-counter')).toHaveText('+238 yds');
    await expect(tid(page, 'shot-result')).toHaveAttribute('data-distance', '238');
    await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    await expect(tid(page, 'answer-input')).not.toHaveAttribute('readonly', '');
    await expect(tid(page, 'answer-input')).toHaveValue('');
    await expect(tid(page, 'answer-input')).toBeFocused();
    await expect(tid(page, 'answer-submit')).toHaveText('Hit');
    const after = await tid(page, 'answer-submit').evaluate((el) => {
      const cs = getComputedStyle(el);
      return [cs.color, cs.backgroundColor, cs.opacity];
    });
    expect(after).toEqual(colours);
    await page.waitForTimeout(400);
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-us-states-mno');
    await shot(page, 'motion-reveal');
  });

  test('AC57: miss animations — rough, water, bunker kinds and 800–1600 ms landing (+ mid-effect screenshots)', async ({ page }) => {
    await teeOff(page);
    await instrument(page);
    const rough = await timedStroke(page, 'xyzzy', { midShot: 'miss-rough-mid', midAt: 400 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'miss-rough');
    expect(rough.flyMs).not.toBeNull();
    expect(rough.flyMs!).toBeLessThanOrEqual(150);
    expect(rough.landMs!).toBeGreaterThanOrEqual(800);
    expect(rough.landMs!).toBeLessThanOrEqual(1600);
    await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');

    // Water: fresh hole, Uncommon (→258) then a miss.
    await teeOff(page);
    await instrument(page);
    await timedStroke(page, await answerFor(page, 'uncommon'));
    const water = await timedStroke(page, 'xyzzy', { midShot: 'miss-water-mid', midAt: 450 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'miss-water');
    expect(water.flyMs).not.toBeNull();
    expect(water.landMs!).toBeGreaterThanOrEqual(800);
    expect(water.landMs!).toBeLessThanOrEqual(1600);
    await page.waitForTimeout(300);
    await shot(page, 'miss-water-landed-motion');

    // Bunker: fresh hole, Legendary (→160) then a miss; then escape (kind escape), and a miss on an escape.
    await teeOff(page);
    await instrument(page);
    const leg = await timedStroke(page, await answerFor(page, 'legendary'));
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'shot');
    expect(leg.landMs!).toBeGreaterThanOrEqual(1100);
    const bunker = await timedStroke(page, 'xyzzy', { midShot: 'miss-bunker-mid', midAt: 450 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'miss-bunker');
    expect(bunker.flyMs).not.toBeNull();
    expect(bunker.landMs!).toBeGreaterThanOrEqual(800);
    expect(bunker.landMs!).toBeLessThanOrEqual(1600);
    await page.waitForTimeout(300);
    await shot(page, 'miss-bunker-landed-motion');
    const escMiss = await timedStroke(page, 'nope');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'escape-miss');
    expect(escMiss.landMs!).toBeGreaterThanOrEqual(800);
    expect(escMiss.landMs!).toBeLessThanOrEqual(1600);
    const id = (await tid(page, 'question-prompt').getAttribute('data-question-id'))!;
    const esc = await timedStroke(page, questionById(id).answers[0].text, { midShot: 'escape-mid', midAt: 500 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'escape');
    expect(esc.landMs!).toBeGreaterThanOrEqual(1100);
    expect(esc.landMs!).toBeLessThanOrEqual(2000);
    await page.waitForTimeout(300);
    await shot(page, 'escape-landed-motion');
    // Putt kind: Popular from 110 → 26, then a putt.
    await timedStroke(page, await answerFor(page, 'popular'));
    const putt = await timedStroke(page, await answerFor(page, 'popular'), { midShot: 'putt-mid', midAt: 600 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'putt');
    expect(putt.landMs!).toBeGreaterThanOrEqual(1100);
    await expect(tid(page, 'yardage-counter')).toHaveText('Holed!');
    await expect(tid(page, 'play-again')).toBeFocused();
    await page.waitForTimeout(300);
    await shot(page, 'result-double-bogey-motion');
  });

  test('AC58b: Motion toggle → Off makes the next stroke skip flying', async ({ page }) => {
    await teeOff(page);
    await instrument(page);
    const toggle = tid(page, 'motion-toggle');
    await toggle.click();
    await expect(toggle).toHaveText('Motion: Off');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await tid(page, 'answer-input').click();
    const r = await timedStroke(page, await answerFor(page, 'rare'));
    expect(r.l.filter((x) => x.k === 'state' && x.v === 'flying')).toEqual([]);
    const txt = r.l.find((x) => x.k === 'text')!;
    expect(txt.t - r.enter, 'landed text within 100 ms').toBeLessThanOrEqual(100);
    expect(r.landMs!).toBeLessThanOrEqual(100);
    await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    // And back On: the next stroke flies again.
    await toggle.click();
    await expect(toggle).toHaveText('Motion: On');
    await tid(page, 'answer-input').click();
    const r2 = await timedStroke(page, await answerFor(page, 'uncommon'));
    expect(r2.flyMs).not.toBeNull();
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('AC58a: no flying over a full birdie route; landed within 100 ms of each Enter; toggle reads Off', async ({ page }) => {
    await teeOff(page);
    await expect(tid(page, 'motion-toggle')).toHaveText('Motion: Off');
    await expect(tid(page, 'motion-toggle')).toHaveAttribute('aria-pressed', 'false');
    await instrument(page);
    const all: Rec[] = [];
    for (const [i, tier] of (['rare', 'uncommon', 'popular'] as TierId[]).entries()) {
      const r = await timedStroke(page, await answerFor(page, tier));
      all.push(...r.l);
      const txt = r.l.find((x) => x.k === 'text');
      expect(txt, `stroke ${i + 1} text`).toBeTruthy();
      expect(txt!.t - r.enter, `stroke ${i + 1}: text within 100 ms`).toBeLessThanOrEqual(100);
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
      if (r.landMs !== null) expect(r.landMs).toBeLessThanOrEqual(100);
    }
    expect(all.filter((x) => x.k === 'state' && x.v === 'flying')).toEqual([]);
    await expect(tid(page, 'result-label')).toHaveText('Birdie (-1)');
  });
});
