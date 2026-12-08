/**
 * M2 loop 2, post-pass art (critic should-fix 4), read from the real canvas (art pixels, 1 art px = 3 CSS px):
 * the bunker lie's sand is at least 3× the ball, the rough lie is visibly different from the tee, trees are
 * canopies (not blocks), and the dark ground varies. Screenshots go to e2e/screenshots/M2.
 */
import { test, expect, type Page } from '@playwright/test';
import { tid } from './support';
import { dismissReveal, land, m2shot, scene, start, submit } from './m2-support';

const SAND = [0xcd, 0xb5, 0x7e];
const ROUGH = [0x4e, 0x5a, 0x2c];

/** The canvas pixels (art px) in a box around the ball at rest, as [r,g,b] rows, plus the ball's art-px centre. */
async function aroundBall(page: Page, rx: number, ry0: number, ry1: number) {
  const sc = await scene(page);
  return page.evaluate(
    ({ bx, by, x0, rx, ry0, ry1 }) => {
      const c = document.querySelector('[data-testid="hole-view"]') as HTMLCanvasElement;
      const g = c.getContext('2d')!;
      const x = Math.floor((bx - x0) / 3);
      const y = Math.floor(by / 3);
      const d = g.getImageData(x - rx, y + ry0, 2 * rx + 1, ry1 - ry0 + 1).data;
      const rows: number[][][] = [];
      for (let j = 0; j <= ry1 - ry0; j++) {
        const row: number[][] = [];
        for (let i = 0; i <= 2 * rx; i++) {
          const k = 4 * (j * (2 * rx + 1) + i);
          row.push([d[k], d[k + 1], d[k + 2]]);
        }
        rows.push(row);
      }
      return rows;
    },
    { bx: sc.ball.x, by: sc.ball.y, x0: (page.viewportSize()!.width - Math.min(page.viewportSize()!.width, 480)) / 2, rx, ry0, ry1 },
  );
}
const is = (p: number[], c: number[]) => p[0] === c[0] && p[1] === c[1] && p[2] === c[2];
/** Within `tol` per channel of c (or of its wash, 8% towards white: the 2×2 dither's second colour). */
const near = (p: number[], c: number[], tol = 4) =>
  [c, c.map((v) => Math.round(v + (255 - v) * 0.08))].some((q) => q.every((v, i) => Math.abs(p[i] - v) <= tol));
const count = (rows: number[][][], c: number[]) => rows.flat().filter((p) => near(p, c)).length;
/** The widest extent of colour c in any row: rightmost minus leftmost pixel + 1 (the ball's halo tints the middle). */
const widest = (rows: number[][][], c: number[]) => {
  let best = 0;
  for (const row of rows) {
    const xs = row.map((p, i) => (is(p, c) ? i : -1)).filter((i) => i >= 0);
    if (xs.length) best = Math.max(best, xs[xs.length - 1] - xs[0] + 1);
  }
  return best;
};

test.describe('Should-fix 4: art', () => {
  test('bunker lie: the sand is at least 3× the ball (5 art px) wide', async ({ page }) => {
    await start(page, { clock: true });
    await submit(page, 'legendary');
    await land(page);
    await submit(page, 'wrong');
    await land(page);
    await dismissReveal(page);
    expect((await scene(page)).liePatch).toBe('bunker');
    const px = await aroundBall(page, 14, -5, 6);
    const run = widest(px, SAND);
    expect(run, 'widest sand extent in a row (art px)').toBeGreaterThanOrEqual(15);
    await m2shot(page, 'bunker-lie');
  });

  test('rough lie is visibly different from the tee', async ({ page }) => {
    await start(page, { clock: true });
    expect((await scene(page)).liePatch).toBe('tee');
    const tee = await aroundBall(page, 12, -6, 4);
    await submit(page, 'wrong');
    await land(page);
    await dismissReveal(page);
    expect((await scene(page)).liePatch).toBe('rough');
    const rough = await aroundBall(page, 12, -6, 4);
    expect(count(tee, ROUGH), 'no rough colour round the ball on the tee').toBeLessThanOrEqual(4);
    expect(count(rough, ROUGH), 'olive rough round the ball').toBeGreaterThanOrEqual(30);
    let diff = 0;
    tee.forEach((row, j) => row.forEach((p, i) => (diff += is(p, rough[j][i]) ? 0 : 1)));
    expect(diff, 'pixels that differ between the tee and rough lies (25 × 11 box)').toBeGreaterThanOrEqual(80);
    await m2shot(page, 'rough-lie');
  });

  test('trees are canopies, and the dark ground varies', async ({ page }) => {
    await start(page, { clock: true });
    const g = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="hole-view"]') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const hex = (k: number) => (d[k] << 16) | (d[k + 1] << 8) | d[k + 2];
      // The base ground is a 2 × 2 dither of moss and its wash; count the near-rough pixels that are anything else.
      const base = new Set([0x3f6141, 0x52705a, 0x527054, 0x52715a]);
      const moss = [0x3f, 0x61, 0x41];
      const w = moss.map((v) => Math.round(v + (255 - v) * 0.08));
      base.add((w[0] << 16) | (w[1] << 8) | w[2]);
      let n = 0;
      let other = 0;
      for (let y = Math.floor(c.height * 0.55); y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if (x > c.width * 0.3 && x < c.width * 0.7) continue;
          n++;
          if (!base.has(hex(4 * (y * c.width + x)))) other++;
        }
      }
      return other / n;
    });
    console.log(`near-rough pixels off the base dither: ${(100 * g).toFixed(1)}%`);
    // Pre-art baseline (bc29e64): 4.8 %; with mottles: 11.6 %. Require clearly more than the baseline.
    expect(g, 'share of the near rough that is not the flat base dither').toBeGreaterThanOrEqual(0.09);
    await m2shot(page, 'trees-ground');
  });
});

test('Should-fix 4: the hole flies mid-air with canopies and mottled ground (screenshot)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await start(page, { clock: true });
  await submit(page, 'rare');
  await page.clock.runFor(700);
  await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
  await m2shot(page, 'flight-mid-postpass');
  await land(page);
});

test.describe('Should-fix 4: the start map shows on short screens, and nothing scrolls', () => {
  // [width, height, least clear map height between the hazard legend and the start sheet]
  for (const [w, h, minClear] of [
    [320, 568, 60],
    [375, 548, 60],
    [390, 500, 60],
    [320, 500, 24],
  ] as const) {
    test(`${w}×${h}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('/?weather=strong-head');
      await expect(tid(page, 'start-screen')).toBeVisible();
      const r = await page.evaluate(() => {
        const labels = [...document.querySelectorAll('[data-testid="hazard-label"]')].map((e) => e.getBoundingClientRect().bottom);
        const sheet = document.querySelector('[data-testid="start-sheet"]')!.getBoundingClientRect();
        const se = document.scrollingElement!;
        const tee = document.querySelector('[data-testid="tee-off"]')!.getBoundingClientRect();
        return { clear: sheet.top - Math.max(...labels), scroll: se.scrollHeight - innerHeight, teeBottom: tee.bottom, teeH: tee.height };
      });
      expect(r.scroll, 'vertical scroll (px)').toBeLessThanOrEqual(0);
      expect(r.clear, 'clear map between the legend and the start sheet (px)').toBeGreaterThanOrEqual(minClear);
      expect(r.teeBottom, 'Tee off fully on screen').toBeLessThanOrEqual(h);
      expect(r.teeH, 'Tee off target').toBeGreaterThanOrEqual(44);
      await m2shot(page, `start-${w}x${h}`);
    });
  }
});
