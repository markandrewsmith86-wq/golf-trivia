/**
 * M2 §8 C: the perspective view (AC24–AC31). Every test reads the §3.12 scene hook (`?debug=scene`).
 * Flight tests use page.clock, so every animation frame is sampled deterministically.
 */
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { answerOfTier, bottom, box, cy, intersects, questionById, right, tid } from './support';
import {
  SIZES, dismissReveal, open, land, layoutOf, m2shot, playSteps, rectBox, scene, start, submit, visibleSigns,
} from './m2-support';

// M1 §9.1 tokens (the only colours) and the renderer's lightened wash of each (§3.1): the palette, read from the
// token CSS so the test does not import the renderer.
const CSS = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

interface Sample {
  t: number;
  state: string;
  kind: string;
  s: {
    cameraYds: number; horizonY: number; bandTop: number; bandBottom: number;
    ball: { x: number; y: number; yds: number; visible: boolean }; shadow: { y: number }; trail: number;
    signs: { yards: number; a: number; postY: number; visible: boolean }[];
    liePatch: string; trace: { fromY: number; toY: number } | null; mmBall: number; streaks: number;
  } | null;
  counter: { x: number; y: number; w: number; h: number; text: string } | null;
  signBoxes: { x: number; y: number; w: number; h: number }[];
  zero: boolean;
  tag: boolean;
  yards: string | null;
}

/** Record one sample per animation frame and per DOM mutation on hole-progress state. */
async function sampler(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __m2s: unknown[]; __m2stop: boolean; __longShotScene: () => Record<string, unknown> | null };
    w.__m2s = [];
    w.__m2stop = false;
    const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
    const take = () => {
      const hp = q('hole-progress');
      const sc = w.__longShotScene() as null | {
        cameraYds: number; horizonY: number; bandTop: number; bandBottom: number;
        ball: { x: number; y: number; yds: number; visible: boolean }; shadow: { y: number }; trail: unknown[];
        signs: { yards: number; a: number; post: { y: number }; visible: boolean }[]; liePatch: string;
        minimap: { ballY: number; trace: { fromY: number; toY: number } | null }; wind: { streaks: number };
      };
      const c = q('yardage-counter');
      const cr = c?.getBoundingClientRect();
      w.__m2s.push({
        t: performance.now(),
        state: hp?.dataset.state ?? '',
        kind: hp?.dataset.animKind ?? '',
        s: sc && {
          cameraYds: sc.cameraYds, horizonY: sc.horizonY, bandTop: sc.bandTop, bandBottom: sc.bandBottom,
          ball: { x: sc.ball.x, y: sc.ball.y, yds: sc.ball.yds, visible: sc.ball.visible }, shadow: { y: sc.shadow.y }, trail: sc.trail.length,
          signs: sc.signs.map((s) => ({ yards: s.yards, a: s.a, postY: s.post.y, visible: s.visible })),
          liePatch: sc.liePatch, trace: sc.minimap.trace, mmBall: sc.minimap.ballY, streaks: sc.wind.streaks,
        },
        counter: c && cr ? { x: cr.left, y: cr.top, w: cr.width, h: cr.height, text: c.textContent ?? '' } : null,
        signBoxes: [...document.querySelectorAll('[data-testid="yard-sign"]')]
          .filter((e) => getComputedStyle(e).visibility !== 'hidden')
          .map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }),
        zero: document.body.innerText.includes('+0 yds'),
        tag: !!q('ball-tag'),
        yards: q('reveal-yards')?.textContent ?? null,
      });
    };
    const loop = () => { if (w.__m2stop) return; take(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    new MutationObserver(take).observe(q('hole-progress')!, { attributes: true, attributeFilter: ['data-state'] });
    take();
  });
}
const samples = (page: Page) => page.evaluate(() => (window as unknown as { __m2s: Sample[] }).__m2s.slice());
const stopSampler = (page: Page) => page.evaluate(() => { (window as unknown as { __m2stop: boolean }).__m2stop = true; });
const near2 = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// ------------------------------------------------------------------------------------------------ AC24
test('AC24: structure at 390×844 calm — canvas, store, pixelated, progressbar, layout, no M1 map hooks, scene values', async ({ page }) => {
  await start(page, { weather: 'calm' });
  const view = tid(page, 'hole-view');
  expect(await view.evaluate((e) => e.tagName)).toBe('CANVAS');
  await expect(view).toHaveAttribute('aria-hidden', 'true');
  const b = await box(view);
  expect(near2(b.width, 390, 1) && near2(b.height, 844, 1), `canvas box ${JSON.stringify(b)}`).toBe(true);
  const st = await view.evaluate((e) => ({ w: (e as HTMLCanvasElement).width, h: (e as HTMLCanvasElement).height, ir: getComputedStyle(e).imageRendering }));
  expect([st.w, st.h]).toEqual([130, 282]);
  expect(st.ir).toBe('pixelated');
  const hp = tid(page, 'hole-progress');
  await expect(hp).toHaveAttribute('role', 'progressbar');
  await expect(hp).toHaveAttribute('aria-valuemin', '0');
  await expect(hp).toHaveAttribute('aria-valuemax', '440');
  await expect(hp).toHaveAttribute('aria-valuenow', '0');
  await expect(hp).toHaveAttribute('aria-valuetext', '440 yds to pin');
  await expect(page.locator('[data-testid="play-screen"][data-layout="regular"][data-weather="calm"]')).toHaveCount(1);
  for (const id of ['pin-flag', 'map-lamp', 'hazard-label', 'hazard-legend']) {
    await expect(tid(page, 'play-screen').getByTestId(id), `${id} not in play-screen`).toHaveCount(0);
  }
  const s = await scene(page);
  expect(s.horizonY).toBe(246);
  expect(s.ballY).toBe(548);
  expect(s.bandTop).toBe(124);
  expect(s.bandBottom).toBe(612);
  expect(s.mode).toBe('regular');
});

// ------------------------------------------------------------------------------------------------ AC25
async function atRest(page: Page, r: number, lie: string, label: string) {
  const L = layoutOf(page);
  const header = await box(tid(page, 'play-header'));
  const sheet = await box(tid(page, 'play-sheet'));
  const ball = await box(tid(page, 'ball-marker'), 'ball-marker');
  expect(near2(ball.x + ball.width / 2, L.cx, 2) && near2(cy(ball), L.ballY, 2), `${label}: ball-marker centre ${JSON.stringify(ball)} vs (${L.cx}, ${L.ballY})`).toBe(true);
  await expect(tid(page, 'ball-tag')).toHaveText(`${r} yds`);
  const tag = await box(tid(page, 'ball-tag'), 'ball-tag');
  expect(tag.x, `${label}: tag left > ball right`).toBeGreaterThan(right(ball));
  expect(tag.y, `${label}: tag below header`).toBeGreaterThanOrEqual(bottom(header));
  expect(bottom(tag), `${label}: tag above sheet`).toBeLessThanOrEqual(sheet.y);
  const s = await scene(page);
  expect(s.liePatch, `${label}: liePatch`).toBe(lie);
  for (const sg of await visibleSigns(page)) {
    expect(sg.font, `${label}: sign ${sg.yards} font`).toBeGreaterThanOrEqual(11);
    expect(sg.vis, `${label}: sign ${sg.yards} visibility`).toBe('visible');
    expect(right(sg.b), `${label}: sign ${sg.yards} right < ball left`).toBeLessThan(ball.x);
    expect(intersects(tag, sg.b), `${label}: tag vs sign ${sg.yards}`).toBe(false);
  }
  for (const id of ['weather-plate', 'minimap']) {
    const l = tid(page, id);
    if ((await l.evaluate((e) => getComputedStyle(e).visibility)) === 'hidden') continue;
    expect(intersects(tag, await box(l)), `${label}: tag vs ${id}`).toBe(false);
  }
  expect(s.flag.rect.y, `${label}: flag top ${s.flag.rect.y} ≥ header bottom ${bottom(header)} + 4`).toBeGreaterThanOrEqual(bottom(header) + 4);
  const hit = await tid(page, 'ball-tag').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!at && (at === el || el.contains(at));
  });
  expect(hit, `${label}: elementFromPoint at ball-tag`).toBe(true);
}

for (const [name, vp] of [['390×844', SIZES.regular], ['375×548', SIZES.compact]] as const) {
  test.describe(`AC25 at rest ${name}`, () => {
    test.use({ viewport: vp });
    test('start, birdie 1, bogey 1, bogey 2 (bunker), par 3', async ({ page }) => {
      await start(page);
      await atRest(page, 440, 'tee', 'start');
      await playSteps(page, ['rare']);
      await dismissReveal(page);
      await atRest(page, 202, 'fairway', 'birdie stroke 1');
      await start(page);
      await playSteps(page, ['legendary']);
      await dismissReveal(page);
      await atRest(page, 160, 'fairway', 'bogey stroke 1');
      await playSteps(page, ['wrong']);
      await dismissReveal(page);
      await atRest(page, 160, 'bunker', 'bogey stroke 2');
      if (name === '390×844') await m2shot(page, 'bunker-lie');
      await start(page);
      await playSteps(page, ['popular', 'rare', 'common']);
      await dismissReveal(page);
      await atRest(page, 3, 'green', 'par stroke 3');
      if (name === '390×844') await m2shot(page, 'green-approach');
    });
  });
}

// ------------------------------------------------------------------------------------------------ AC26
test.describe('AC26 flight (motion on, page.clock)', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('birdie stroke 1 (Rare 238): camera follow, ground rolls, ball in band, shadow, trail, counter, landing', async ({ page }) => {
    await start(page, { clock: true });
    const L = layoutOf(page);
    const before = await tid(page, 'shot-result').textContent();
    const timerLeft = await tid(page, 'question-timer').getAttribute('data-time-left');
    await sampler(page);
    await page.keyboard.type(answerOfTier(questionById('m1-roi-counties'), 'rare').text);
    const enter = await page.evaluate(() => performance.now());
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
    // M1 AC64 items: readonly input, Flying…, timer paused and unchanged, flight-note, stale text unchanged.
    expect(await tid(page, 'answer-input').getAttribute('readonly')).not.toBeNull();
    await expect(tid(page, 'answer-submit')).toHaveText('Flying…');
    await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'paused');
    await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', timerLeft!);
    await expect(tid(page, 'flight-note')).toHaveText('Playing the shot…');
    await expect(tid(page, 'shot-result')).toHaveText(before ?? '');
    await page.keyboard.press('Enter'); // a second Enter during flight adds no stroke
    await page.clock.runFor(600);
    await m2shot(page, 'flight-mid');
    const mid = (await scene(page)) as { ball: { y: number }; shadow: { y: number }; trail: unknown[] };
    expect(mid.trail.length, 'trail ≥ 3 points at 600 ms').toBeGreaterThanOrEqual(3);
    expect(mid.shadow.y - mid.ball.y, 'ball–shadow gap mid-flight').toBeGreaterThan(0);
    await expect(tid(page, 'shot-result')).toHaveText(before ?? '');
    await page.clock.runFor(1600);
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
    await page.clock.runFor(300);
    await stopSampler(page);
    await m2shot(page, 'flight-landed');
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
    const all = (await samples(page)).filter((x) => x.t >= enter);
    const flyAt = all.find((x) => x.state === 'flying')!;
    const landAt = all.find((x) => x.state === 'landed' && x.t > flyAt.t)!;
    expect(flyAt.t - enter, 'flying within 150 ms').toBeLessThanOrEqual(150);
    const landMs = landAt.t - enter;
    expect(landMs, 'landing 1400–2100 ms after Enter').toBeGreaterThanOrEqual(1400);
    expect(landMs).toBeLessThanOrEqual(2100);
    const fly = all.filter((x) => x.state === 'flying' && x.s);
    expect(fly.length, 'frames sampled in flight').toBeGreaterThan(40);
    let cam = -1;
    const prevSign: Record<number, number> = {};
    let prevCount = 0;
    for (const x of fly) {
      const s = x.s!;
      expect(s.cameraYds, `camera non-decreasing at ${x.t - enter}`).toBeGreaterThanOrEqual(cam);
      expect(s.cameraYds, 'camera never passes the ball').toBeLessThanOrEqual(s.ball.yds + 1e-6);
      cam = s.cameraYds;
      expect(s.horizonY).toBe(246);
      for (const sg of s.signs) {
        if (sg.yards >= 440) continue; // signs ahead of the ball
        if (prevSign[sg.yards] !== undefined) expect(sg.postY, `sign ${sg.yards} ground y non-decreasing`).toBeGreaterThanOrEqual(prevSign[sg.yards] - 1e-6);
        prevSign[sg.yards] = sg.postY;
      }
      expect(s.ball.y).toBeGreaterThanOrEqual(L.bandTop + 8);
      expect(s.ball.y).toBeLessThanOrEqual(L.bandBottom);
      expect(near2(s.ball.x, L.cx, 0.5), `ball.x ${s.ball.x} = cx`).toBe(true);
      expect(s.shadow.y, 'shadow on or below the ball').toBeGreaterThanOrEqual(s.ball.y - 1e-6);
      if (x.counter) {
        const c = x.counter;
        expect(c.x, 'counter left ≥ ball x + 12').toBeGreaterThanOrEqual(s.ball.x + 12 - 0.5);
        expect(Math.abs(c.y + c.h / 2 - s.ball.y), 'counter centred on the ball').toBeLessThanOrEqual(16);
        expect(c.y).toBeGreaterThanOrEqual(L.bandTop - 0.5);
        expect(c.y + c.h).toBeLessThanOrEqual(L.bandBottom + 0.5);
        for (const sb of x.signBoxes) expect(intersects({ x: c.x, y: c.y, width: c.w, height: c.h }, { x: sb.x, y: sb.y, width: sb.w, height: sb.h }), 'counter vs visible sign').toBe(false);
        if (c.text === '') continue; // before the first yard the counter is empty (never "+0 yds")
        const v = Number(/^\+(\d+) yds$/.exec(c.text)?.[1]);
        expect(v, `counter "${c.text}"`).toBeGreaterThanOrEqual(prevCount);
        prevCount = v;
      }
    }
    expect(fly.filter((x) => x.counter).length, 'counter present during the flight').toBeGreaterThan(30);
    const after = all.filter((x) => x.t >= landAt.t);
    for (const x of after) {
      expect(x.counter, 'counter gone at landing').toBeNull();
      expect(x.s!.trail, 'trail empty after landing').toBe(0);
      expect(x.s!.shadow.y - x.s!.ball.y, 'ball on its shadow at landing').toBeLessThanOrEqual(0.5);
    }
    expect(after[0].s!.cameraYds).toBe(238);
    await expect(tid(page, 'reveal-yards')).toHaveText('+238 yds');
    await expect(tid(page, 'ball-tag')).toHaveText('202 yds');
    const s = await scene(page);
    expect(s.minimap.trace, 'minimap trace').toBeTruthy();
    const before440 = all[0].s!.mmBall;
    expect(s.minimap.trace.fromY).toBe(before440);
    expect(s.minimap.trace.toY).toBe(s.minimap.ballY);
    expect(s.minimap.trace.fromY).toBeGreaterThan(s.minimap.trace.toY);
    expect(all.some((x) => x.zero), '+0 yds never shown').toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------ AC27
async function effect(page: Page, step: Parameters<typeof submit>[1], midShot?: string, midAt = 500) {
  await dismissReveal(page);
  await sampler(page);
  const enter = await page.evaluate(() => performance.now());
  await submit(page, step);
  if (midShot) {
    await page.clock.runFor(midAt);
    await m2shot(page, midShot);
    await page.clock.runFor(1700 - midAt);
  } else {
    await page.clock.runFor(1700);
  }
  await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
  await stopSampler(page);
  const all = (await samples(page)).filter((x) => x.t >= enter);
  const flyIdx = all.findIndex((x) => x.state === 'flying');
  const landIdx = all.findIndex((x, i) => i > flyIdx && x.state === 'landed');
  return { all, enter, fly: all.slice(flyIdx, landIdx), landed: all[landIdx], landMs: all[landIdx].t - enter, kind: all[flyIdx]?.kind };
}

test.describe('AC27 misses, escape, putt (motion on, page.clock)', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('rough, water and bunker misses; the escape moves the camera 50 yds', async ({ page }) => {
    await start(page, { clock: true });
    const L = layoutOf(page);
    const rough = await effect(page, 'wrong');
    expect(rough.kind).toBe('miss-rough');
    expect(rough.landMs).toBeGreaterThanOrEqual(800);
    expect(rough.landMs).toBeLessThanOrEqual(1600);
    expect(new Set(rough.fly.map((x) => x.s!.cameraYds)).size, 'camera constant').toBe(1);
    expect(rough.fly.some((x) => x.counter), 'no counter').toBe(false);
    expect(rough.all.some((x) => x.zero), '+0 yds').toBe(false);
    expect(rough.landed.s!.liePatch).toBe('rough');

    await start(page, { clock: true });
    await effect(page, 'uncommon');
    const water = await effect(page, 'wrong', 'miss-water-mid', 500);
    expect(water.kind).toBe('miss-water');
    expect(water.fly.some((x) => Math.abs(x.s!.ball.x - L.cx) > 2), 'ball leaves cx').toBe(true);
    expect(near2(water.landed.s!.ball.x, L.cx, 0.5), 'ball back at cx').toBe(true);
    expect(water.fly.some((x) => x.counter)).toBe(false);

    await start(page, { clock: true });
    await effect(page, 'legendary');
    const bunker = await effect(page, 'wrong');
    expect(bunker.kind).toBe('miss-bunker');
    expect(bunker.landed.s!.liePatch).toBe('bunker');
    const esc = await effect(page, 'escape');
    expect(esc.kind).toBe('escape');
    expect(esc.landed.s!.cameraYds - esc.all[0].s!.cameraYds, 'escape moves the camera 50 yds').toBe(50);
  });

  for (const [name, vp] of [['390×844', SIZES.regular], ['375×548', SIZES.compact]] as const) {
    test(`birdie putt at ${name}: ball hidden, finished screen, end-of-hole shot keeps the flag and Holed tag in view`, async ({ page }) => {
      await page.setViewportSize(vp);
      await start(page, { clock: true });
      await effect(page, 'rare');
      await effect(page, 'uncommon');
      const putt = await effect(page, 'popular');
      expect(putt.kind).toBe('putt');
      await expect(tid(page, 'hole-result')).toBeVisible();
      await page.clock.runFor(800);
      const s = await scene(page);
      expect(s.ball.visible, 'ball hidden in the cup').toBe(false);
      const header = await box(tid(page, 'play-header'));
      const sheet = await box(tid(page, 'play-sheet'));
      const flag = rectBox(s.flag.rect);
      expect(flag.y, 'flag top ≥ header bottom').toBeGreaterThanOrEqual(bottom(header));
      expect(bottom(flag), 'flag bottom ≤ sheet top').toBeLessThanOrEqual(sheet.y);
      await expect(tid(page, 'ball-tag')).toHaveText('Holed');
      const tag = await box(tid(page, 'ball-tag'));
      expect(tag.y).toBeGreaterThanOrEqual(bottom(header));
      expect(bottom(tag)).toBeLessThanOrEqual(sheet.y);
    });
  }
});

// ------------------------------------------------------------------------------------------------ AC28
test('AC28: reduced motion — never flying, lands within 100 ms, one camera cut per stroke, no counter/trail/streaks, trace kept; idle redraws flat', async ({ page }) => {
  await start(page, { weather: 'strong-head', query: '&perf=1' });
  await page.evaluate(() => {
    const w = window as unknown as { __flying: number };
    w.__flying = 0;
    const hp = document.querySelector('[data-testid="hole-progress"]') as HTMLElement;
    new MutationObserver(() => { if (hp.dataset.state === 'flying') w.__flying++; }).observe(hp, { attributes: true, attributeFilter: ['data-state'] });
  });
  await sampler(page);
  const steps = ['rare', 'rare', 'popular'] as const;
  for (let i = 0; i < steps.length; i++) {
    await dismissReveal(page);
    const camBefore = (await scene(page)).cameraYds;
    const n0 = (await samples(page)).length;
    const t0 = await page.evaluate(() => performance.now());
    await submit(page, steps[i]);
    const tl = await page.evaluate(() => performance.now());
    await land(page);
    expect(tl - t0, `stroke ${i + 1}: landed within 100 ms`).toBeLessThanOrEqual(100);
    await page.waitForTimeout(100);
    const xs = (await samples(page)).slice(n0);
    const cams = [...new Set([camBefore, ...xs.map((x) => x.s!.cameraYds)])];
    expect(cams.length, `stroke ${i + 1}: one camera cut (${cams.join(',')})`).toBeLessThanOrEqual(2);
    if (i < 2) {
      await expect(tid(page, 'reveal-card')).toBeVisible();
      expect((await scene(page)).minimap.trace, `stroke ${i + 1}: trace`).toBeTruthy();
    }
  }
  const all = await samples(page);
  expect(all.some((x) => x.counter), 'no counter').toBe(false);
  expect(all.some((x) => x.s && x.s.trail > 0), 'no trail').toBe(false);
  expect(all.some((x) => x.s && x.s.streaks > 0), 'no streaks').toBe(false);
  expect(await page.evaluate(() => (window as unknown as { __flying: number }).__flying)).toBe(0);
  await stopSampler(page);
  const r0 = await page.evaluate(() => (window as unknown as { __longShotPerf: { redraws: number } }).__longShotPerf.redraws);
  await page.waitForTimeout(3000);
  const r1 = await page.evaluate(() => (window as unknown as { __longShotPerf: { redraws: number } }).__longShotPerf.redraws);
  expect(r1, 'no idle redraws with reduced motion').toBe(r0);
});

// ------------------------------------------------------------------------------------------------ AC29
test.describe('AC29 motion toggle mid-flight', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('Rare at 390×844, Motion Off at 400 ms lands within 100 ms with the final values', async ({ page }) => {
    await start(page, { clock: true });
    await sampler(page);
    await submit(page, 'rare');
    await page.clock.runFor(400);
    const pre = (await samples(page)).filter((x) => x.counter).map((x) => Number(/\+(\d+)/.exec(x.counter!.text)?.[1]));
    const last = pre[pre.length - 1];
    const click = await page.evaluate(() => performance.now());
    await tid(page, 'motion-toggle').click();
    await page.clock.runFor(100);
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
    await stopSampler(page);
    const xs = await samples(page);
    const landed = xs.find((x) => x.t >= click && x.state === 'landed')!;
    expect(landed.t - click, 'landed within 100 ms of the click').toBeLessThanOrEqual(100);
    await expect(tid(page, 'reveal-yards')).toHaveText('+238 yds');
    expect((await scene(page)).cameraYds).toBe(238);
    for (const x of xs.filter((y) => y.t >= click)) {
      expect(x.zero).toBe(false);
      if (x.counter) expect(Number(/\+(\d+)/.exec(x.counter.text)?.[1])).toBeGreaterThanOrEqual(last);
    }
  });
});

// ------------------------------------------------------------------------------------------------ AC30
test.describe('AC30 idle cost', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('motion on: ≤ 75 redraws in 5 s and no longtask; Motion Off: none', async ({ page }) => {
    await start(page, { weather: 'strong-head', query: '&perf=1' });
    await page.evaluate(() => {
      const w = window as unknown as { __lt: number };
      w.__lt = 0;
      new PerformanceObserver((l) => { w.__lt += l.getEntries().length; }).observe({ type: 'longtask' });
    });
    const redraws = () => page.evaluate(() => (window as unknown as { __longShotPerf: { redraws: number } }).__longShotPerf.redraws);
    await page.waitForTimeout(300);
    const a = await redraws();
    await page.waitForTimeout(5000);
    const b = await redraws();
    const lt = await page.evaluate(() => (window as unknown as { __lt: number }).__lt);
    test.info().annotations.push({ type: 'AC30 idle redraws (5 s, strong head, motion on)', description: `${b - a}; longtasks ${lt}` });
    console.log(`AC30 idle redraws in 5 s (strong head, motion on): ${b - a}; longtasks: ${lt}`);
    expect(b - a).toBeLessThanOrEqual(75);
    expect(lt).toBe(0);
    await tid(page, 'motion-toggle').click();
    await tid(page, 'answer-input').focus();
    await page.waitForTimeout(200);
    const c = await redraws();
    await page.waitForTimeout(5000);
    expect(await redraws(), 'Motion Off: no idle redraws').toBe(c);
  });
});

// ------------------------------------------------------------------------------------------------ AC31
function paletteFromCss(): Set<string> {
  const root = /:root\s*\{([^}]*)\}/.exec(CSS)![1];
  const toks = [...root.matchAll(/--[\w-]+:\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => m[1].toLowerCase());
  const wash = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (255 - c) * 0.08));
    return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  };
  return new Set(toks.flatMap((t) => [t, wash(t)]));
}

test.describe('AC31 pixel art', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('palette-only colours over a flight; the view is on the 3-px grid; no <img>, no image requests', async ({ page }) => {
    const images: string[] = [];
    page.on('request', (r) => { if (r.resourceType() === 'image' || /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/.test(r.url())) images.push(r.url()); });
    await start(page, { clock: true });
    await submit(page, 'rare');
    await page.clock.runFor(1700);
    await land(page);
    const logged = await page.evaluate(() => (window as unknown as { __longShotColours: () => { colours: string[]; alphas: number[] } }).__longShotColours());
    const palette = paletteFromCss();
    const off = logged.colours.map((c) => c.toLowerCase()).filter((c) => !palette.has(c));
    expect(off, `colours outside the M1 tokens and their washes: ${off.join(', ')}`).toEqual([]);
    for (const a of logged.alphas) expect(a, 'alpha ≤ 0.6 (glows, shadows, trail)').toBeLessThanOrEqual(0.6);
    expect(await page.locator('img').count()).toBe(0);
    expect(images.filter((u) => !/favicon/.test(u)), 'image requests').toEqual([]);

    // Grid check with overlays hidden, at rest.
    // ?overlays=0 hides every DOM overlay and the play UI (so the input is not focusable): Tee off by hand.
    await open(page, { query: '&overlays=0' });
    await tid(page, 'tee-off').focus();
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-view')).toBeVisible();
    await page.clock.runFor(200);
    const png = await tid(page, 'hole-view').screenshot();
    const diff = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let bad = 0;
      const W = c.width;
      const H = c.height;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          // Nearest-neighbour down by 3 then up by 3: every pixel takes its 3×3 cell's top-left value.
          const sx = x - (x % 3);
          const sy = y - (y % 3);
          const i = (y * W + x) * 4;
          const j = (sy * W + sx) * 4;
          if (d[i] !== d[j] || d[i + 1] !== d[j + 1] || d[i + 2] !== d[j + 2]) bad++;
        }
      }
      return { bad, total: W * H, W, H };
    }, png.toString('base64'));
    console.log(`AC31 grid: ${diff.bad} of ${diff.total} px (${((100 * diff.bad) / diff.total).toFixed(3)}%) differ after ÷3 ×3 (${diff.W}×${diff.H})`);
    expect(diff.bad / diff.total).toBeLessThanOrEqual(0.01);
  });
});
