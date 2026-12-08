/**
 * M1 v4.1 shot animation (specs/M1.md §8): AC64, 65, 66, 85 (flight note). This file overrides reducedMotion per describe.
 * Real time (no page.clock): the timer-paused-in-flight check with the fake clock is AC77 in timer.spec.ts.
 * Timings are measured inside the page with performance.now() (Enter keydown → MutationObserver records),
 * and flight geometry is sampled inside the page every 50 ms.
 */
import { test, expect, type Page } from '@playwright/test';
import { answerOfTier, armed, box, questionById, shot, teeOff, tid, type TierId } from './support';

type Rec = { k: string; v: string; t: number; ok?: boolean; info?: string };

async function instrument(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __log: { k: string; v: string; t: number; ok?: boolean; info?: string }[] };
    w.__log = [];
    const push = (k: string, v: string, extra: { ok?: boolean; info?: string } = {}) => w.__log.push({ k, v, t: performance.now(), ...extra });
    const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
    document.addEventListener('keydown', (e) => { if (e.key === 'Enter') push('enter', ''); }, true);
    const hp = q('hole-progress') as HTMLElement;
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.attributeName === 'data-state') push('state', hp.dataset.state ?? '');
        if (m.attributeName === 'data-anim-kind') push('kind', hp.dataset.animKind ?? '');
      }
    }).observe(hp, { attributes: true, attributeFilter: ['data-state', 'data-anim-kind'] });
    const sr = q('shot-result')!;
    new MutationObserver((ms) => {
      for (const m of ms) if (m.type === 'childList' || m.type === 'characterData') push('text', sr.textContent ?? '');
    }).observe(sr, { childList: true, characterData: true, subtree: true });
    const R = (el: Element) => el.getBoundingClientRect();
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    setInterval(() => {
      const state = hp.dataset.state ?? '';
      // M2 loop 2 (harness): the counter is empty and visibility:hidden until the ball has moved 1 yd (loop-1 fix b), so
      // a sample taken in that first frame is not a counter reading.
      const cEl = q('yardage-counter');
      const c = cEl && getComputedStyle(cEl).visibility !== 'hidden' ? cEl : null;
      const body = document.body.innerText;
      push('sample', state, {
        info: JSON.stringify({
          counter: c?.textContent ?? null,
          reveal: !!q('reveal-card'),
          tag: !!q('ball-tag'),
          zero: body.includes('+0 yds'),
        }),
      });
      if (c) {
        const cr = R(c);
        const ball = R(q('ball-marker')!);
        // M2 §9 (AC64 amended): the counter never intersects a visible yard-sign.
        const obstacles = [...document.querySelectorAll('[data-testid="yard-sign"]')].filter((o) => getComputedStyle(o).visibility !== 'hidden');
        const clash = obstacles.filter((o) => hit(cr, R(o))).map((o) => (o as HTMLElement).dataset.testid);
        const right = cr.left > ball.right;
        const vc = Math.abs((cr.top + cr.bottom) / 2 - (ball.top + ball.bottom) / 2) <= 16;
        push('counter', c.textContent ?? '', {
          ok: right && vc && clash.length === 0,
          info: JSON.stringify({ c: [cr.left, cr.top, cr.width, cr.height], ball: [ball.left, ball.top, ball.right, ball.bottom], right, vc, clash }),
        });
      }
    }, 50);
  });
}
const log = (page: Page) => page.evaluate(() => (window as unknown as { __log: Rec[] }).__log.slice());
const clear = (page: Page) => page.evaluate(() => { (window as unknown as { __log: Rec[] }).__log.length = 0; });
const counterVal = (s: string) => Number(/\+(\d+) yds/.exec(s)?.[1]);

/** §10 v4.1: a reveal hides the next prompt; once armed (300 ms guard), Enter dismisses it (no stroke). */
async function dismissIfUp(page: Page) {
  if ((await tid(page, 'reveal-card').count()) > 0) {
    await armed(page);
    await page.keyboard.press('Enter');
    await expect(tid(page, 'reveal-card')).toHaveCount(0);
  }
  if ((await tid(page, 'hole-result').count()) === 0) await expect(tid(page, 'question-prompt')).toBeVisible();
}

async function answerFor(page: Page, tier: TierId) {
  await dismissIfUp(page);
  const id = (await tid(page, 'question-prompt').getAttribute('data-question-id'))!;
  return answerOfTier(questionById(id), tier).text;
}

/** Type + Enter, wait for landing; returns timings relative to the Enter keydown. */
async function timedStroke(page: Page, text: string, opts: { midShot?: string; midAt?: number; after?: number } = {}) {
  await dismissIfUp(page);
  await clear(page);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  if (opts.midShot) {
    await page.waitForTimeout(opts.midAt ?? 450);
    await shot(page, opts.midShot);
  }
  await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 4000 });
  await page.waitForTimeout(opts.after ?? 320);
  const l = await log(page);
  const enter = l.find((r) => r.k === 'enter')!.t;
  const fly = l.find((r) => r.k === 'state' && r.v === 'flying');
  const land = l.find((r) => r.k === 'state' && r.v === 'landed');
  return { l, enter, flyMs: fly ? fly.t - enter : null, landMs: land ? land.t - enter : null, landT: land?.t ?? null };
}

test.describe('motion on (no-preference)', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('AC64: flight — flying ≤150 ms, input locked, counter beside the ball and monotone, stale text faded not changed, lands 1400–2100 ms (M2 amended)', async ({ page }) => {
    await teeOff(page);
    await expect(tid(page, 'motion-toggle')).toHaveText('Motion: On');
    await expect(tid(page, 'motion-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'idle');
    await instrument(page);
    const hitColours = () => tid(page, 'answer-submit').evaluate((el) => {
      const cs = getComputedStyle(el);
      return [cs.color, cs.backgroundColor, cs.opacity];
    });
    const idleColours = await hitColours();
    await page.keyboard.type(await answerFor(page, 'rare'));
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'shot');
    await expect(tid(page, 'answer-input')).toHaveAttribute('readonly', '');
    await expect(tid(page, 'answer-input')).toBeFocused();
    await expect(tid(page, 'answer-submit')).toHaveAttribute('aria-disabled', 'true');
    await expect(tid(page, 'answer-submit')).toHaveText('Flying…');
    expect(await hitColours(), 'Hit keeps its colours while Flying…').toEqual(idleColours);
    await expect(tid(page, 'reveal-card')).toHaveCount(0);
    await expect(tid(page, 'ball-tag')).toHaveCount(0);
    // v4: the question clock is paused (frozen) during the flight; the flight note shows.
    const timer = tid(page, 'question-timer');
    await expect(timer).toHaveAttribute('data-timer-state', 'paused');
    const frozen = await timer.getAttribute('data-time-left');
    const fn = tid(page, 'flight-note');
    await expect(fn).toBeVisible();
    await expect(fn).toHaveText('Playing the shot…');
    await expect(fn).toHaveAttribute('aria-hidden', 'true');
    await page.waitForTimeout(350);
    await expect(timer).toHaveAttribute('data-timer-state', 'paused');
    await expect(timer).toHaveAttribute('data-time-left', frozen!);
    await shot(page, 'motion-mid-flight');
    // Second Enter and typing during flight add no stroke.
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
    expect(landMs, 'landed after Enter (ms)').toBeGreaterThanOrEqual(1400);
    expect(landMs).toBeLessThanOrEqual(2100);
    const flying = l.filter((r) => r.t > fly.t && r.t < land.t);
    // Every 50 ms sample during flight has a counter, no reveal, no ball-tag.
    const samples = flying.filter((r) => r.k === 'sample').map((r) => JSON.parse(r.info!));
    expect(samples.length).toBeGreaterThan(15);
    for (const s of samples) {
      expect(s.counter, 'counter present in every flight sample').not.toBeNull();
      expect(s.reveal, 'no reveal during flight').toBe(false);
      expect(s.tag, 'no ball-tag during flight').toBe(false);
    }
    const counters = flying.filter((r) => r.k === 'counter');
    for (const c of counters) expect(c.ok, `counter geometry ${c.v} ${c.info}`).toBe(true);
    const vals = counters.map((r) => counterVal(r.v));
    for (let i = 1; i < vals.length; i++) expect(vals[i], `counter values ${vals.join(',')}`).toBeGreaterThanOrEqual(vals[i - 1]);
    expect(vals[0]).toBeLessThan(238);
    // At landing.
    await expect(tid(page, 'yardage-counter')).toHaveCount(0);
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
    const dist = await tid(page, 'shot-result').getAttribute('data-distance');
    await expect(tid(page, 'reveal-yards')).toHaveText('+238 yds');
    await expect(tid(page, 'reveal-yards')).toHaveText(`+${dist} yds`);
    await expect(tid(page, 'ball-tag')).toHaveCount(1);
    await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    await expect.poll(() => tid(page, 'shot-result').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await expect(tid(page, 'answer-input')).not.toHaveAttribute('readonly', '');
    await expect(tid(page, 'answer-input')).toHaveValue('');
    await expect(tid(page, 'answer-input')).toBeFocused();
    await expect(tid(page, 'answer-submit')).toHaveText('Hit');
    // v4: at landing the next prompt is hidden behind question-ready; the clock shows paused at 20.
    await expect(tid(page, 'question-prompt')).toHaveCount(0);
    await expect(tid(page, 'question-ready')).toHaveText('Next question in a moment. Press Enter to start now.');
    await expect(timer).toHaveAttribute('data-timer-state', 'paused');
    await expect(timer).toHaveAttribute('data-time-left', '20');
    await expect(tid(page, 'flight-note')).toHaveCount(0);
    await page.waitForTimeout(300);
    await shot(page, 'motion-reveal');
    await armed(page);
    await page.keyboard.press('Enter');
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-us-states-mno');

    // Second stroke's flight: stale text faded by opacity, unchanged, no mutation until landing; then announced.
    const prevText = (await tid(page, 'shot-result').textContent())!;
    const prevKicker = (await tid(page, 'question-kicker').textContent())!;
    await clear(page);
    await page.keyboard.type(await answerFor(page, 'uncommon'));
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
    await page.waitForTimeout(300);
    const mid = await page.evaluate(() => {
      const sr = document.querySelector('[data-testid="shot-result"]') as HTMLElement;
      const k = document.querySelector('[data-testid="question-kicker"]') as HTMLElement;
      const cs = getComputedStyle(sr);
      return {
        srOpacity: getComputedStyle(sr).opacity, kOpacity: getComputedStyle(k).opacity, srText: sr.textContent, kText: k.textContent,
        display: cs.display, visibility: cs.visibility, ariaHidden: sr.closest('[aria-hidden="true"]') !== null,
        role: sr.getAttribute('role'), live: sr.getAttribute('aria-live'),
      };
    });
    expect(mid.srOpacity).toBe('0');
    expect(mid.kOpacity).toBe('0');
    expect(mid.srText).toBe(prevText);
    expect(mid.kText).toBe(prevKicker);
    expect(mid.display).not.toBe('none');
    expect(mid.visibility).toBe('visible');
    expect(mid.ariaHidden).toBe(false);
    expect([mid.role, mid.live]).toEqual(['status', 'polite']);
    await shot(page, 'motion-mid-flight-2');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 4000 });
    const l2 = await log(page);
    const land2 = l2.find((r) => r.k === 'state' && r.v === 'landed')!;
    const muts = l2.filter((r) => r.k === 'text');
    expect(muts.length, 'live region mutated at landing').toBeGreaterThan(0);
    for (const t of muts) expect(t.t, 'shot-result changed before landing').toBeGreaterThanOrEqual(land2.t - 1);
    await expect(tid(page, 'shot-result')).toHaveText('Stroke 2: Uncommon answer. Driver 182 yds. 20 yds to pin, Green.');
    await expect.poll(() => tid(page, 'shot-result').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await expect.poll(() => tid(page, 'question-kicker').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });

  test('AC65: miss animations — rough, water, bunker: no counter, no reveal before landing, never "+0 yds"', async ({ page }) => {
    const checkMiss = (r: Awaited<ReturnType<typeof timedStroke>>, kind: string) => {
      expect(r.flyMs, `${kind}: flying`).not.toBeNull();
      expect(r.landMs!, `${kind}: land ms`).toBeGreaterThanOrEqual(800);
      expect(r.landMs!, `${kind}: land ms`).toBeLessThanOrEqual(1600);
      const window = r.l.filter((x) => x.k === 'sample' && x.t >= r.enter && x.t <= r.landT! + 300).map((x) => ({ t: x.t, ...JSON.parse(x.info!) }));
      expect(window.length, `${kind}: samples`).toBeGreaterThan(10);
      for (const s of window) {
        expect(s.zero, `${kind}: "+0 yds" in page`).toBe(false);
        expect(s.counter, `${kind}: counter during a miss`).toBeNull();
        if (s.t < r.landT!) expect(s.reveal, `${kind}: reveal before landing`).toBe(false);
      }
      expect(r.l.filter((x) => x.k === 'counter')).toEqual([]);
    };
    await teeOff(page);
    await instrument(page);
    const rough = await timedStroke(page, 'xyzzy', { midShot: 'miss-rough-mid', midAt: 400 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'miss-rough');
    checkMiss(rough, 'rough');
    await expect(tid(page, 'reveal-title')).toHaveText('Not accepted');
    await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Not accepted. In the rough: next shot at 70%. 440 yds to pin.');

    // Water: fresh hole, Uncommon (→258) then a miss.
    await teeOff(page);
    await instrument(page);
    await timedStroke(page, await answerFor(page, 'uncommon'));
    const water = await timedStroke(page, 'xyzzy', { midShot: 'miss-water-mid', midAt: 450 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'miss-water');
    checkMiss(water, 'water');
    await expect(tid(page, 'reveal-title')).toHaveText('Not accepted');
    await shot(page, 'miss-water-landed-motion');

    // Bunker: fresh hole, Legendary (→160) then a miss; then an escape miss and an escape.
    await teeOff(page);
    await instrument(page);
    const leg = await timedStroke(page, await answerFor(page, 'legendary'));
    expect(leg.landMs!).toBeGreaterThanOrEqual(1100);
    const bunker = await timedStroke(page, 'xyzzy', { midShot: 'miss-bunker-mid', midAt: 450 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'miss-bunker');
    checkMiss(bunker, 'bunker');
    await expect(tid(page, 'reveal-title')).toHaveText('Not accepted');
    await shot(page, 'miss-bunker-landed-motion');
    const escMiss = await timedStroke(page, 'nope');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'escape-miss');
    checkMiss(escMiss, 'escape-miss');
    await dismissIfUp(page);
    const id = (await tid(page, 'question-prompt').getAttribute('data-question-id'))!;
    const esc = await timedStroke(page, questionById(id).answers[0].text, { midShot: 'escape-mid', midAt: 500 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'escape');
    expect(esc.landMs!).toBeGreaterThanOrEqual(1100);
    expect(esc.landMs!).toBeLessThanOrEqual(2000);
    await shot(page, 'escape-landed-motion');
    // Putt: Popular from 110 → 26, then a putt; counter ends at +26 yds.
    await timedStroke(page, await answerFor(page, 'popular'));
    const putt = await timedStroke(page, await answerFor(page, 'popular'), { midShot: 'putt-mid', midAt: 600 });
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'putt');
    expect(putt.landMs!).toBeGreaterThanOrEqual(1100);
    const pc = putt.l.filter((x) => x.k === 'counter').map((x) => counterVal(x.v));
    expect(pc.length).toBeGreaterThan(0);
    expect(Math.max(...pc)).toBeLessThanOrEqual(26);
    await expect(tid(page, 'reveal-card')).toHaveCount(0);
    // Legendary, bunker miss, escape miss, escape, Popular, Popular putt = 6.
    await expect(tid(page, 'result-label')).toHaveText('Double Bogey (+2)');
    await expect(tid(page, 'result-last')).toHaveText('Last putt: “Alpha”, Popular answer, 26 yds.');
    await expect(tid(page, 'play-again')).toBeFocused();
    await shot(page, 'result-bogey-motion');
  });

  test('AC66b: Motion toggle → Off makes the next stroke skip flying', async ({ page }) => {
    await teeOff(page);
    await instrument(page);
    const toggle = tid(page, 'motion-toggle');
    await toggle.click();
    await expect(toggle).toHaveText('Motion: Off');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await tid(page, 'answer-input').click();
    const r = await timedStroke(page, await answerFor(page, 'rare'));
    expect(r.l.filter((x) => x.k === 'state' && x.v === 'flying')).toEqual([]);
    expect(r.l.filter((x) => x.k === 'counter')).toEqual([]);
    const txt = r.l.find((x) => x.k === 'text')!;
    expect(txt.t - r.enter, 'landed text within 100 ms').toBeLessThanOrEqual(100);
    await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    // And back On: the next stroke flies again.
    await toggle.click();
    await expect(toggle).toHaveText('Motion: On');
    await tid(page, 'answer-input').click();
    const r2 = await timedStroke(page, await answerFor(page, 'uncommon'));
    expect(r2.flyMs).not.toBeNull();
  });

  test('AC66c: Motion off mid-flight lands at once with the final values; the counter never drops or shows +0', async ({ page }) => {
    await teeOff(page);
    await instrument(page);
    await page.evaluate(() => {
      const w = window as unknown as { __mid: Record<string, unknown> };
      w.__mid = { samples: [] as unknown[] };
      const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || w.__mid.enter) return;
        w.__mid.enter = performance.now();
        setTimeout(() => {
          const pre = q('yardage-counter')?.textContent ?? null;
          w.__mid.pre = pre;
          w.__mid.preState = (q('hole-progress') as HTMLElement).dataset.state;
          const hp = q('hole-progress') as HTMLElement;
          new MutationObserver(() => {
            if (hp.dataset.state === 'landed' && !w.__mid.landed) {
              w.__mid.landed = performance.now();
              w.__mid.atLand = {
                yards: q('reveal-yards')?.textContent ?? null,
                text: q('shot-result')?.textContent ?? null,
                counter: q('yardage-counter')?.textContent ?? null,
              };
            }
          }).observe(hp, { attributes: true, attributeFilter: ['data-state'] });
          w.__mid.click = performance.now();
          (q('motion-toggle') as HTMLButtonElement).click();
          const start = performance.now();
          const iv = setInterval(() => {
            (w.__mid.samples as unknown[]).push({
              t: performance.now() - start,
              state: (q('hole-progress') as HTMLElement).dataset.state,
              counter: q('yardage-counter')?.textContent ?? null,
              zero: document.body.innerText.includes('+0 yds'),
              yards: q('reveal-yards')?.textContent ?? null,
            });
            if (performance.now() - start >= 300) clearInterval(iv);
          }, 20);
        }, 400);
      }, true);
    });
    await page.keyboard.type(await answerFor(page, 'rare'));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    const mid = await page.evaluate(() => (window as unknown as { __mid: Record<string, unknown> }).__mid) as {
      enter: number; click: number; landed?: number; pre: string | null; preState: string;
      atLand?: { yards: string | null; text: string | null; counter: string | null };
      samples: { t: number; state: string; counter: string | null; zero: boolean; yards: string | null }[];
    };
    expect(mid.preState, 'still flying at the 400 ms click').toBe('flying');
    expect(mid.pre, 'counter visible before the click').not.toBeNull();
    expect(mid.landed, 'landed after the click').toBeTruthy();
    expect(mid.landed! - mid.click, 'landed within 100 ms of the click').toBeLessThanOrEqual(100);
    expect(mid.atLand!.yards).toBe('+238 yds');
    expect(mid.atLand!.text).toBe('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
    const preVal = counterVal(mid.pre!);
    expect(mid.samples.length).toBeGreaterThanOrEqual(10);
    for (const s of mid.samples) {
      expect(s.zero, `+0 yds at ${s.t} ms after click`).toBe(false);
      if (s.counter) expect(counterVal(s.counter), `counter dropped at ${s.t}`).toBeGreaterThanOrEqual(preVal);
    }
    await expect(tid(page, 'motion-toggle')).toHaveText('Motion: Off');
    await expect(tid(page, 'reveal-yards')).toHaveText('+238 yds');
    await expect(tid(page, 'answer-input')).not.toHaveAttribute('readonly', '');
    test.info().annotations.push({ type: 'mid-flight toggle', description: JSON.stringify({ pre: mid.pre, landedAfterClickMs: mid.landed! - mid.click }) });
  });

  test('AC85: flight note — visible over the faded shot-result during stroke 2, no gap at the sheet top, live region untouched', async ({ page }) => {
    await teeOff(page);
    await instrument(page);
    await timedStroke(page, await answerFor(page, 'rare'));
    await dismissIfUp(page);
    const before = await box(tid(page, 'shot-result'), 'shot-result before flight');
    await clear(page);
    await page.keyboard.type(await answerFor(page, 'uncommon'));
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
    await page.waitForTimeout(250);
    const fn = tid(page, 'flight-note');
    await expect(fn).toBeVisible();
    await expect(fn).toHaveText('Playing the shot…');
    await expect(fn).toHaveAttribute('aria-hidden', 'true');
    const nb = await box(fn, 'flight-note');
    const overlap = nb.x < before.x + before.width && before.x < nb.x + nb.width && nb.y < before.y + before.height && before.y < nb.y + nb.height;
    expect(overlap, `flight-note ${JSON.stringify(nb)} overlaps shot-result's pre-flight box ${JSON.stringify(before)}`).toBe(true);
    const gap = await page.evaluate(() => {
      const sheet = document.querySelector('[data-testid="play-sheet"]') as HTMLElement;
      const cs = getComputedStyle(sheet);
      const contentTop = sheet.getBoundingClientRect().top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
      // first visible (opacity > 0) element in the sheet, by top edge, looking through the question card's parts too
      const els = [...sheet.querySelectorAll('*')].filter((e) => {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        for (let x: Element | null = e; x && x !== sheet.parentElement; x = x.parentElement) {
          const s = getComputedStyle(x);
          if (parseFloat(s.opacity) === 0 || s.visibility === 'hidden' || s.display === 'none') return false;
        }
        return true;
      });
      const top = Math.min(...els.map((e) => e.getBoundingClientRect().top));
      const first = els.find((e) => e.getBoundingClientRect().top === top) as HTMLElement;
      return { gap: top - contentTop, first: first?.dataset?.testid ?? first?.className };
    });
    expect(gap.gap, `gap from sheet content top to first visible child (${gap.first})`).toBeLessThanOrEqual(16);
    await shot(page, 'flight-note');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 4000 });
    const l = await log(page);
    const land = l.find((r) => r.k === 'state' && r.v === 'landed')!;
    for (const t of l.filter((r) => r.k === 'text')) expect(t.t, 'shot-result mutated before landing').toBeGreaterThanOrEqual(land.t - 1);
    await expect(fn).toHaveCount(0);
    test.info().annotations.push({ type: 'AC85', description: JSON.stringify({ note: nb, before, gap }) });
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('AC66a: no flying over a full birdie route; landed within 100 ms of each Enter; no counter; toggle reads Off', async ({ page }) => {
    await teeOff(page);
    await expect(tid(page, 'motion-toggle')).toHaveText('Motion: Off');
    await expect(tid(page, 'motion-toggle')).toHaveAttribute('aria-pressed', 'false');
    await instrument(page);
    const all: Rec[] = [];
    for (const [i, tier] of (['rare', 'uncommon', 'popular'] as TierId[]).entries()) {
      const r = await timedStroke(page, await answerFor(page, tier), { after: 100 });
      all.push(...r.l);
      const txt = r.l.find((x) => x.k === 'text');
      expect(txt, `stroke ${i + 1} text`).toBeTruthy();
      expect(txt!.t - r.enter, `stroke ${i + 1}: text within 100 ms`).toBeLessThanOrEqual(100);
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
      if (r.landMs !== null) expect(r.landMs).toBeLessThanOrEqual(100);
    }
    expect(all.filter((x) => x.k === 'state' && x.v === 'flying')).toEqual([]);
    expect(all.filter((x) => x.k === 'counter')).toEqual([]);
    for (const s of all.filter((x) => x.k === 'sample')) expect(JSON.parse(s.info!).counter).toBeNull();
    await expect(tid(page, 'result-label')).toHaveText('Birdie (-1)');
  });

  test('AC85: flight note is never rendered with reduced motion', async ({ page }) => {
    await teeOff(page);
    await page.evaluate(() => {
      const w = window as unknown as { __fn: number };
      w.__fn = 0;
      new MutationObserver(() => { if (document.querySelector('[data-testid="flight-note"]')) w.__fn++; })
        .observe(document.body, { subtree: true, childList: true });
    });
    for (const tier of ['rare', 'uncommon', 'popular'] as TierId[]) {
      await page.keyboard.type(await answerFor(page, tier));
      await page.keyboard.press('Enter');
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
    }
    expect(await page.evaluate(() => (window as unknown as { __fn: number }).__fn)).toBe(0);
    await expect(tid(page, 'flight-note')).toHaveCount(0);
  });
});
