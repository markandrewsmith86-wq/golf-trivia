/**
 * M2 §3.8 / AC32 (exit criterion): 60 fps under the mid-range phone profile. Real time (no page.clock):
 * Chromium, 390×844, deviceScaleFactor 3, isMobile, hasTouch, CDP CPU throttle ×4, `?weather=strong-head&perf=1`,
 * the §7.2 route (6 drives + the putt). Every number is logged. Recalibrated after the M2 loop-2 critic: moving frames
 * (strictly between the first flight interval and the landing render) and transition frames are judged apart.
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
  const moving: number[] = [];
  const transition: number[] = [];
  const ltMoving: number[] = [];
  const ltTransition: number[] = [];
  const drives: string[] = [];
  const windows: { k: number; from: number; to: number }[] = [];
  for (let k = 0; k < ROUTE_72.length; k++) {
    await dismissReveal(page);
    const t0 = await page.evaluate(() => performance.now());
    await submit(page, ROUTE_72[k]);
    // Hands off during the flight: Playwright's own polling (toHaveAttribute) runs script in the page, ~17 ms a poll
    // under the ×4 throttle, which landed in the first moving frames. Wait on the Node side past the longest flight
    // (§3.6, 1.5 s), then check the landing; the rAF logger has recorded every frame meanwhile.
    await page.waitForTimeout(2000);
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 10_000 });
    const r = await page.evaluate((from) => {
      const w = window as unknown as { __raf: { t: number; s: string }[]; __lt: { start: number; dur: number }[] };
      const xs = w.__raf.filter((x) => x.t >= from);
      const a = xs.findIndex((x) => x.s === 'flying');
      const b = xs.findIndex((x, i) => i > a && x.s !== 'flying');
      const win = a >= 0 && b > a ? xs.slice(a, b + 1) : [];
      const land = win.length ? win[win.length - 1].t : performance.now();
      // §3.8 (recalibrated): the submit transition runs from the last resting frame to the second in-flight frame
      // (the submit commit, then the first flight interval); the landing transition is the last interval.
      const pre = a > 0 ? xs[a - 1].t : from;
      const subEnd = win.length > 1 ? win[1].t : land;
      const landFrom = win.length > 1 ? win[win.length - 2].t : land;
      const lt = w.__lt.filter((e) => e.start >= from && e.start <= land);
      const inTransition = (e: { start: number }) => (e.start >= pre && e.start < subEnd) || e.start >= landFrom;
      return {
        span: [pre, land] as [number, number],
        iv: win.slice(1).map((x, i) => x.t - win[i].t),
        pre: a > 0 ? xs[a].t - xs[a - 1].t : 0,
        ltT: lt.filter(inTransition).map((e) => e.dur),
        ltM: lt.filter((e) => !inTransition(e)).map((e) => e.dur),
        ms: win.length ? land - win[0].t : 0,
      };
    }, t0);
    windows.push({ k: k + 1, from: r.span[0], to: r.span[1] });
    const mv = r.iv.slice(1, -1);
    const tr = [r.pre, r.iv[0], r.iv[r.iv.length - 1]];
    if (k < 6) {
      intervals.push(...r.iv);
      moving.push(...mv);
      transition.push(...tr);
    }
    ltMoving.push(...r.ltM);
    ltTransition.push(...r.ltT);
    drives.push(
      `stroke ${k + 1}: ${r.iv.length} intervals over ${r.ms.toFixed(0)} ms, transitions [submit ${tr[0].toFixed(1)}, first ${tr[1].toFixed(1)}, landing ${tr[2].toFixed(1)}] ms, ` +
        `moving max ${Math.max(0, ...mv).toFixed(1)} ms, longtasks transition [${r.ltT.map((d) => d.toFixed(0)).join(', ')}] moving [${r.ltM.map((d) => d.toFixed(0)).join(', ')}]`,
    );
  }
  await expect(tid(page, 'result-label')).toHaveText('Triple Bogey (+3)');
  const draw = await page.evaluate(() => (window as unknown as { __longShotPerf: { frames: { t: number; drawMs: number }[]; redraws: number } }).__longShotPerf);
  const drawMs = draw.frames.map((f) => f.drawMs);
  // The three slowest draws, and where each fell (in a stroke's flight window, or between strokes).
  const slowest = [...draw.frames]
    .sort((p, q) => q.drawMs - p.drawMs)
    .slice(0, 3)
    .map((f) => {
      const w = windows.find((x) => f.t >= x.from && f.t <= x.to);
      return `${f.drawMs.toFixed(1)} ms (${w ? `stroke ${w.k} flight` : 'between strokes'})`;
    });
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
    moving: { intervals: moving.length, max: +Math.max(...moving).toFixed(1), longtasks: ltMoving.map((d) => +d.toFixed(0)) },
    transition: { intervals: transition.length, max: +Math.max(...transition).toFixed(1), longtasks: ltTransition.map((d) => +d.toFixed(0)) },
    drawMs: { frames: drawMs.length, redraws: draw.redraws, p95: +pct(drawMs, 95).toFixed(2), max: +Math.max(...drawMs).toFixed(2), slowest },
  };
  console.log(`AC32 perf (CPU ×4, dSF 3, 390×844, strong headwind):\n${drives.join('\n')}\n${JSON.stringify(r, null, 2)}`);
  test.info().annotations.push({ type: 'AC32', description: JSON.stringify(r) });

  // Whole window (every flight interval of the six drives).
  const need = baseline < 0.95 ? baseline - 0.02 : 0.95;
  expect(share(intervals, 20), `≥ ${(100 * need).toFixed(1)}% of intervals ≤ 20 ms`).toBeGreaterThanOrEqual(need);
  expect(pct(intervals, 99), 'p99 ≤ 34 ms').toBeLessThanOrEqual(34);
  // Moving frames: at most a two-frame drop, and no long task.
  expect(Math.max(...moving), 'moving frames: max ≤ 51 ms').toBeLessThanOrEqual(51);
  expect(ltMoving, 'moving frames: no longtask').toEqual([]);
  // Transition frames (submit commit + first flight interval, landing render): at most a three-frame drop each.
  for (const v of transition) expect(v, 'transition interval ≤ 67 ms').toBeLessThanOrEqual(67);
  for (const d of ltTransition) expect(d, 'transition longtask ≤ 70 ms').toBeLessThanOrEqual(70);
  // App draw cost.
  expect(pct(drawMs, 95), 'drawMs p95 ≤ 8').toBeLessThanOrEqual(8);
  expect(Math.max(...drawMs), 'drawMs max ≤ 16').toBeLessThanOrEqual(16);
});
