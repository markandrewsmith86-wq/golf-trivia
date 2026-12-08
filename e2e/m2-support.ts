/**
 * M2 playtest helpers (specs/M2.md §7, §8 C–G). The M1 support model covers calm; these helpers drive any weather
 * and read the §3.12 scene hook. Expected values below are copied from the spec, not imported from src/game.
 */
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { M2_SHOTS_DIR, armed, chooseAnswer, isClocked, scene, tid, type Box, type Scene, type Step } from './support';

export { scene, type Scene };

/** §2.7 fixture ids. */
export const WEATHER_IDS = ['calm', 'breeze-head', 'strong-head', 'breeze-tail', 'strong-tail'] as const;
export type WeatherId = (typeof WEATHER_IDS)[number];

/**
 * §2.8 copy with the owner's §12.1 rule (words only) and the loop-2 critic's must-fixes 2–3: the owner's titles,
 * one words-only effect sentence per direction, no digit, %, mph or km/h anywhere.
 */
const HEAD_EFFECT = 'Into the wind, common answers lose the most and rare answers punch through.';
const TAIL_EFFECT = 'With the wind behind you, rare answers gain the most.';
export const WEATHER_COPY: Record<WeatherId, { title: string; effect: string; sr: string }> = {
  calm: { title: 'Calm', effect: 'No wind today. Every shot flies its full distance.', sr: 'Weather: calm. No effect on distance.' },
  'breeze-head': { title: 'Breeze', effect: HEAD_EFFECT, sr: 'Weather: breeze. Common answers lose the most distance.' },
  'strong-head': { title: 'Strong headwind', effect: HEAD_EFFECT, sr: 'Weather: strong headwind. Common answers lose the most distance.' },
  'breeze-tail': { title: 'Breeze behind', effect: TAIL_EFFECT, sr: 'Weather: breeze behind. Rare answers gain the most distance.' },
  'strong-tail': { title: 'Strong tailwind', effect: TAIL_EFFECT, sr: 'Weather: strong tailwind. Rare answers gain the most distance.' },
};
/** Words only (owner rule): no digit, percent sign, mph or km/h. */
export const NO_NUMBERS = /\d|%|mph|km\/?h/i;
export const WIND_SENTENCE = 'Wind changes how far shots fly: into the wind, common answers lose the most and rare answers punch through.';

/** §3.2 layout table (bandTop, bandBottom, horizonY, ballY, revealMax, store). */
export const LAYOUTS: Record<string, { mode: 'regular' | 'compact'; bandTop: number; bandBottom: number; horizonY: number; ballY: number; revealMax: number; store: [number, number] }> = {
  '390x844': { mode: 'regular', bandTop: 124, bandBottom: 612, horizonY: 246, ballY: 548, revealMax: 232, store: [130, 282] },
  '414x896': { mode: 'regular', bandTop: 124, bandBottom: 664, horizonY: 259, ballY: 600, revealMax: 232, store: [138, 299] },
  '1280x800': { mode: 'regular', bandTop: 124, bandBottom: 568, horizonY: 235, ballY: 504, revealMax: 232, store: [160, 267] },
  '375x667': { mode: 'compact', bandTop: 84, bandBottom: 499, horizonY: 175, ballY: 463, revealMax: 232, store: [125, 223] },
  '375x548': { mode: 'compact', bandTop: 84, bandBottom: 380, horizonY: 149, ballY: 344, revealMax: 232, store: [125, 183] },
  '320x568': { mode: 'compact', bandTop: 84, bandBottom: 400, horizonY: 154, ballY: 364, revealMax: 232, store: [107, 190] },
  '1280x600': { mode: 'compact', bandTop: 84, bandBottom: 432, horizonY: 161, ballY: 396, revealMax: 232, store: [160, 200] },
  '390x500': { mode: 'compact', bandTop: 84, bandBottom: 332, horizonY: 139, ballY: 296, revealMax: 185, store: [130, 167] },
  '320x500': { mode: 'compact', bandTop: 84, bandBottom: 332, horizonY: 139, ballY: 296, revealMax: 185, store: [107, 167] },
};
export const layoutOf = (page: Page) => {
  const vp = page.viewportSize()!;
  const L = LAYOUTS[`${vp.width}x${vp.height}`];
  if (!L) throw new Error(`no §3.2 row for ${vp.width}x${vp.height}`);
  const Wc = Math.min(vp.width, 480);
  const x0 = (vp.width - Wc) / 2;
  return { ...L, W: vp.width, H: vp.height, Wc, x0, cx: x0 + Wc / 2 };
};

/** M1 §10 routes (calm) and the M2 §7 routes, as steps. */
export const BIRDIE: Step[] = ['rare', 'uncommon', 'popular'];
export const PAR: Step[] = ['popular', 'rare', 'common', 'popular'];
export const BOGEY: Step[] = ['legendary', 'wrong', 'escape', 'popular', 'popular'];
export const TIMEOUT: Step[] = ['rare', 'timeout', 'uncommon', 'popular'];
export const ROUTE_71: Step[] = ['rare', 'rare', 'popular'];
export const ROUTE_72: Step[] = Array<Step>(7).fill('popular');

export const SIZES = {
  regular: { width: 390, height: 844 },
  compact: { width: 375, height: 548 },
  desktop: { width: 1280, height: 800 },
} as const;

export interface GoOpts { weather?: string; query?: string; clock?: boolean; timer?: boolean }

/** Open the start screen with `?weather=…&debug=scene` (+ query). With `clock`, page.clock is installed and paused. */
export async function open(page: Page, o: GoOpts = {}) {
  if (o.clock && !clocked(page)) {
    await page.clock.install();
    M2_CLOCKED.add(page);
  }
  const w = o.weather === undefined ? 'weather=calm&' : o.weather === '' ? '' : `weather=${o.weather}&`;
  await page.goto(`/?${w}debug=scene${o.query ?? ''}`);
  await expect(tid(page, 'start-screen')).toBeVisible();
  if (clocked(page)) {
    const t = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(t + 1000);
  }
  if (o.timer === false) {
    await tid(page, 'timer-toggle').click();
    await tid(page, 'tee-off').focus();
  }
}

/** Open and Tee off; the answer input has focus. */
export async function start(page: Page, o: GoOpts = {}) {
  await open(page, o);
  await tid(page, 'tee-off').focus();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'play-screen')).toBeVisible();
  if (clocked(page)) await page.clock.runFor(50);
  await expect(tid(page, 'answer-input')).toBeFocused();
}

export const motionIsOn = async (page: Page) => (await tid(page, 'motion-toggle').getAttribute('aria-pressed')) === 'true';

/** Dismiss an up reveal with Enter once armed (no stroke). */
export async function dismissReveal(page: Page) {
  const card = tid(page, 'reveal-card');
  if ((await card.count()) === 0) return;
  if (clocked(page) && (await card.getAttribute('data-armed')) === 'false') await page.clock.runFor(300);
  await armed(page);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
}

/** Type the answer for `step` and press Enter (a reveal still up is dismissed first). Returns the typed text. */
export async function submit(page: Page, step: Step): Promise<string> {
  await dismissReveal(page);
  if ((await tid(page, 'hole-result').count()) > 0) throw new Error('hole is over');
  const { text } = await chooseAnswer(page, step);
  if (step === 'timeout') {
    await page.clock.runFor(20_000);
    return '';
  }
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  return text;
}

/** Wait for the landing render (runs the fake clock through the flight when installed). */
export async function land(page: Page) {
  const hp = tid(page, 'hole-progress');
  if ((await hp.getAttribute('data-state')) === 'flying' && clocked(page)) await page.clock.runFor(1600);
  await expect(hp).toHaveAttribute('data-state', 'landed', { timeout: 5000 });
  await expect(page.locator('[data-testid="reveal-card"], [data-testid="hole-result"]').first()).toBeVisible();
}

const M2_CLOCKED = new WeakSet<Page>();
/** Whether page.clock is installed (open({ clock }) or support.teeOff({ clock })). */
export const clocked = (page: Page) => isClocked(page) || M2_CLOCKED.has(page);

/** Play steps: submit + land each; the last reveal stays up. */
export async function playSteps(page: Page, steps: Step[], after?: (i: number) => Promise<void>) {
  for (let i = 0; i < steps.length; i++) {
    await submit(page, steps[i]);
    await land(page);
    if (after) await after(i);
  }
}

/**
 * Review screenshot (AC56). Loop-2 critic should-fix 7: never mid-fade. With motion on the reveal fades in over
 * 200 ms (a CSS animation, real time, not page.clock), so wait until the panel's own animations have finished.
 */
export async function m2shot(page: Page, name: string) {
  await page
    .waitForFunction(
      () => {
        const card = document.querySelector('[data-testid="reveal-card"]');
        return !card || card.getAnimations().every((a) => a.playState === 'finished' || a.effect?.getTiming().iterations === Infinity);
      },
      undefined,
      { timeout: 2000 },
    )
    .catch(() => undefined);
  if (await page.locator('[data-testid="reveal-card"].fade-in').count()) await page.waitForTimeout(250);
  await page.screenshot({ path: resolve(M2_SHOTS_DIR, `${name}.png`) });
}

export const rectBox = (r: { x: number; y: number; w: number; h: number }): Box => ({ x: r.x, y: r.y, width: r.w, height: r.h });

/** Visible (data-visible="true") yard-sign boxes. */
export async function visibleSigns(page: Page) {
  const out: { yards: string; b: Box; font: number; vis: string }[] = [];
  for (const l of await tid(page, 'yard-sign').all()) {
    if ((await l.getAttribute('data-visible')) !== 'true') continue;
    const b = (await l.boundingBox())!;
    const st = await l.evaluate((e) => ({ font: parseFloat(getComputedStyle(e).fontSize), vis: getComputedStyle(e).visibility }));
    out.push({ yards: (await l.getAttribute('data-yards'))!, b, font: st.font, vis: st.vis });
  }
  return out;
}

export const scrollDims = (page: Page) =>
  page.evaluate(() => ({
    w: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    h: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
  }));
