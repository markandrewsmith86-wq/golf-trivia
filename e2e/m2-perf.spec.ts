/**
 * M2 §3.8 / AC32 (exit criterion): 60 fps under the mid-range phone profile. Real time (no page.clock):
 * Chromium, 390×844, deviceScaleFactor 3, isMobile, hasTouch, CDP CPU throttle ×4, `?weather=strong-head&perf=1`,
 * the §7.2 route (6 drives + the putt). Every number is logged.
 */
import { test, expect, type Page } from '@playwright/test';
import { tid } from './support';
import { ROUTE_72, dismissReveal, start, submit } from './m2-support';

const RAF_LOGGER = () => {
  const w = window as unknown as { __raf: { t: number; s: string }[]; __lt: { start: number; dur: number }[]; __rafOn: boolean };
  w.__raf = [];
  w.__lt = [];
  w.__rafOn = true;
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__lt.push({ start: e.startTime, dur: e.duration }); }).observe({ type: 'longtask', buffered: true });
  } catch { /* longtask unsupported */ }
  const loop = (t: number) => {
    const hp = document.querySelector('[data-testid="hole-progress"]') as HTMLElement | null;
    w.__raf.push({ t, s: hp?.dataset.state ?? '' });
    if (w.__rafOn) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : NaN;
};
const share = (xs: number[], lim: number) => xs.filter((x) => x <= lim).length / xs.length;

async function throttle(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}

test('AC32: performance under the mid-range phone profile (§7.2 route, strong headwind, motion on)', async ({ browser }) => {
  test.setTimeout(240_000);
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: 'no-preference',
  });
  await ctx.addInitScript(RAF_LOGGER);

  // Calibration: the same logger for 2 s on a blank page, same context and throttle.
  const blank = await ctx.newPage();
  await throttle(blank);
  await blank.goto('/favicon.svg');
  await blank.evaluate(RAF_LOGGER);
  await blank.waitForTimeout(2000);
  const cal = await blank.evaluate(() => (window as unknown as { __raf: { t: number }[] }).__raf.map((r) => r.t));
  const calIv = cal.slice(1).map((t, i) => t - cal[i]).slice(5);
  const baseline = share(calIv, 20);
  await blank.close();

  const page = await ctx.newPage();
  await throttle(page);
  await start(page, { weather: 'strong-head', query: '&perf=1' });
  const intervals: number[] = [];
  const longtasks: number[] = [];
  const drives: string[] = [];
  for (let k = 0; k < ROUTE_72.length; k++) {
    await dismissReveal(page);
    const t0 = await page.evaluate(() => performance.now());
    await submit(page, ROUTE_72[k]);
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 10_000 });
    await page.waitForTimeout(100);
    const r = await page.evaluate((from) => {
      const w = window as unknown as { __raf: { t: number; s: string }[]; __lt: { start: number; dur: number }[] };
      const xs = w.__raf.filter((x) => x.t >= from);
      const a = xs.findIndex((x) => x.s === 'flying');
      const b = xs.findIndex((x, i) => i > a && x.s !== 'flying');
      const win = a >= 0 && b > a ? xs.slice(a, b + 1) : [];
      const land = win.length ? win[win.length - 1].t : performance.now();
      return {
        iv: win.slice(1).map((x, i) => x.t - win[i].t),
        lt: w.__lt.filter((e) => e.start >= from && e.start <= land).map((e) => e.dur),
        ms: win.length ? land - win[0].t : 0,
      };
    }, t0);
    if (k < 6) intervals.push(...r.iv);
    longtasks.push(...r.lt);
    drives.push(`stroke ${k + 1}: ${r.iv.length} intervals over ${r.ms.toFixed(0)} ms, max ${Math.max(0, ...r.iv).toFixed(1)} ms, longtasks ${r.lt.length}`);
  }
  await expect(tid(page, 'result-label')).toHaveText('Triple Bogey (+3)');
  const draw = await page.evaluate(() => (window as unknown as { __longShotPerf: { frames: { drawMs: number }[]; redraws: number } }).__longShotPerf);
  const drawMs = draw.frames.map((f) => f.drawMs);
  await ctx.close();

  const r = {
    calibration: { intervals: calIv.length, le20: +(100 * baseline).toFixed(1), p99: +pct(calIv, 99).toFixed(1), max: +Math.max(...calIv).toFixed(1) },
    flights: {
      intervals: intervals.length,
      le20: +(100 * share(intervals, 20)).toFixed(1),
      p50: +pct(intervals, 50).toFixed(1),
      p95: +pct(intervals, 95).toFixed(1),
      p99: +pct(intervals, 99).toFixed(1),
      max: +Math.max(...intervals).toFixed(1),
    },
    drawMs: { frames: drawMs.length, redraws: draw.redraws, p95: +pct(drawMs, 95).toFixed(2), max: +Math.max(...drawMs).toFixed(2) },
    longtasks: longtasks.length,
  };
  console.log(`AC32 perf (CPU ×4, dSF 3, 390×844, strong headwind):\n${drives.join('\n')}\n${JSON.stringify(r, null, 2)}`);
  test.info().annotations.push({ type: 'AC32', description: JSON.stringify(r) });

  const need = baseline < 0.95 ? baseline - 0.02 : 0.95;
  expect(share(intervals, 20), `≥ ${(100 * need).toFixed(1)}% of intervals ≤ 20 ms`).toBeGreaterThanOrEqual(need);
  expect(pct(intervals, 99), 'p99 ≤ 34 ms').toBeLessThanOrEqual(34);
  expect(Math.max(...intervals), 'max ≤ 50 ms').toBeLessThanOrEqual(50);
  expect(pct(drawMs, 95), 'drawMs p95 ≤ 8').toBeLessThanOrEqual(8);
  expect(Math.max(...drawMs), 'drawMs max ≤ 16').toBeLessThanOrEqual(16);
  expect(longtasks, 'no longtask between submit and landing').toEqual([]);
});
