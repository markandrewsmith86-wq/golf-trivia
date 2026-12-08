/**
 * M2 §5 / §8 F: the M1 carry-overs (AC43–AC52): compact layout, header at 320 px, reveal fit, finished screens,
 * refocus, guard keypress then hide, prompt announcement, touch wording, no half-covered sign, desktop.
 */
import { test, expect, type Page } from '@playwright/test';
import { BUNKER, QUESTION_READY, bottom, box, cx, cy, gapBetween, intersects, questionById, right, tid, type Box, type Step } from './support';
import {
  BIRDIE, BOGEY, PAR, ROUTE_71, ROUTE_72, TIMEOUT, dismissReveal, land, layoutOf, m2shot, playSteps, rectBox, scene, scrollDims, start, submit,
} from './m2-support';

const QUESTION_READY_TOUCH = 'Next question in a moment. Tap Hit to start now.';
const COMPACT_SIZES = [
  { width: 375, height: 548 }, { width: 320, height: 568 }, { width: 375, height: 667 }, { width: 1280, height: 600 }, { width: 390, height: 500 },
];
const vpName = (vp: { width: number; height: number }) => `${vp.width}×${vp.height}`;

const setHidden = (page: Page, hidden: boolean) => page.evaluate((h) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const winEvent = (page: Page, type: 'blur' | 'focus') => page.evaluate((t) => window.dispatchEvent(new Event(t)), type);

async function noScroll(page: Page, label: string) {
  const vp = page.viewportSize()!;
  const d = await scrollDims(page);
  expect(d.w, `${label}: scrollWidth`).toBeLessThanOrEqual(vp.width);
  expect(d.h, `${label}: scrollHeight`).toBeLessThanOrEqual(vp.height);
}
const inside = (b: Box, o: Box) => b.x >= o.x - 0.5 && b.y >= o.y - 0.5 && right(b) <= right(o) + 0.5 && bottom(b) <= bottom(o) + 0.5;

// ------------------------------------------------------------------------------------------------ AC43
for (const vp of COMPACT_SIZES) {
  test.describe(`AC43 compact layout ${vpName(vp)}`, () => {
    test.use({ viewport: vp });
    test('compact mode, header ≤ 84, no scroll, input row in the sheet, flag clear, sheet heights over three routes', async ({ page }) => {
      test.setTimeout(90_000);
      const sheetCheck = async (label: string) => {
        const sh = await box(tid(page, 'play-sheet'));
        const reveal = (await tid(page, 'reveal-card').count()) > 0;
        const twoLine = (await tid(page, 'last-shot').count()) > 0 && (await box(tid(page, 'last-shot'))).height > 20;
        const max = reveal ? 160 : twoLine ? 182 : 168;
        expect(sh.height, `${label}: play-sheet height (reveal ${reveal})`).toBeLessThanOrEqual(max);
      };
      for (const [name, steps] of [['birdie', BIRDIE], ['par', PAR], ['bogey', BOGEY]] as [string, Step[]][]) {
        await start(page);
        await expect(tid(page, 'play-screen')).toHaveAttribute('data-layout', 'compact');
        const header = await box(tid(page, 'play-header'));
        expect(bottom(header), 'header bottom').toBeLessThanOrEqual(84);
        await noScroll(page, `${name} play start`);
        const sheet = await box(tid(page, 'play-sheet'));
        for (const id of ['question-prompt', 'answer-input', 'answer-submit']) {
          const b = await box(tid(page, id));
          expect(inside(b, { x: 0, y: 0, width: vp.width, height: vp.height }), `${id} in viewport`).toBe(true);
          expect(inside(b, sheet), `${id} in play-sheet`).toBe(true);
        }
        expect(Math.abs(cy(await box(tid(page, 'answer-input'))) - cy(await box(tid(page, 'answer-submit'))))).toBeLessThanOrEqual(2);
        const flag = (await scene(page)).flag.rect;
        expect(flag.y, 'flag top ≥ header bottom + 4').toBeGreaterThanOrEqual(bottom(header) + 4);
        await sheetCheck(`${name} start`);
        if (name === 'birdie' && vp.width === 375 && vp.height === 548) await m2shot(page, 'play-start-compact-calm');
        for (let i = 0; i < steps.length; i++) {
          await submit(page, steps[i]);
          await land(page);
          if ((await tid(page, 'hole-result').count()) > 0) break;
          await sheetCheck(`${name} stroke ${i + 1}, reveal up`);
          await dismissReveal(page);
          await sheetCheck(`${name} stroke ${i + 1}, dismissed`);
        }
        await expect(tid(page, 'hole-result')).toBeVisible();
        await noScroll(page, `${name} finished`);
      }
    });
  });
}

// ------------------------------------------------------------------------------------------------ AC44
for (const vp of [{ width: 320, height: 568 }, { width: 320, height: 844 }]) {
  test.describe(`AC44 header at ${vpName(vp)}`, () => {
    test.use({ viewport: vp });
    test('every header child inside 0–320 without clipping; wordmark clear of Motion; status-row ≤ 2 lines in seven states', async ({ page }) => {
      test.setTimeout(90_000);
      const check = async (label: string) => {
        const r = await tid(page, 'play-header').evaluate((h) => {
          const out: string[] = [];
          for (const c of h.querySelectorAll('*')) {
            const e = c as HTMLElement;
            const cs = getComputedStyle(e);
            const b = e.getBoundingClientRect();
            let clipped = false;
            for (let a: HTMLElement | null = e; a && a !== h; a = a.parentElement) {
              const ac = getComputedStyle(a);
              const ab = a.getBoundingClientRect();
              if (ac.clip !== 'auto' || ac.clipPath !== 'none' || (ab.width <= 1 && ab.height <= 1)) clipped = true;
            }
            if (clipped || cs.display === 'none' || b.width === 0) continue; // visually hidden (clip pattern)
            if (b.left < -0.5 || b.right > 320.5) out.push(`${e.dataset.testid ?? e.tagName} x ${b.left}–${b.right}`);
            if (e.scrollWidth > e.clientWidth + 0.5 && cs.overflow !== 'visible') out.push(`${e.dataset.testid ?? e.tagName} scrollWidth ${e.scrollWidth} > ${e.clientWidth}`);
          }
          const sr = h.querySelector('[data-testid="status-row"]') as HTMLElement;
          const tops = new Set([...sr.querySelectorAll('li')].filter((li) => !(li as HTMLElement).hidden && getComputedStyle(li).display !== 'none').map((li) => Math.round(li.getBoundingClientRect().top)));
          return { out, lines: tops.size };
        });
        expect(r.out, `${label}: header children`).toEqual([]);
        expect(r.lines, `${label}: status-row lines`).toBeLessThanOrEqual(2);
        for (const id of ['wordmark', 'motion-toggle']) {
          const b = await box(tid(page, id));
          expect(b.x >= -0.5 && right(b) <= 320.5, `${label}: ${id} inside 0–320`).toBe(true);
        }
        expect(intersects(await box(tid(page, 'wordmark')), await box(tid(page, 'motion-toggle'))), `${label}: wordmark vs motion-toggle`).toBe(false);
      };
      // M1 §7.3 states: tee, fairway, rough, bunker (attempt 1), bunker (attempt 2), water penalty, green.
      await start(page);
      await check('tee');
      if (vp.height === 568) await m2shot(page, 'header-320');
      await playSteps(page, ['rare']);
      await check('fairway');
      await start(page);
      await playSteps(page, ['wrong']);
      await check('rough');
      await start(page);
      await playSteps(page, ['legendary', 'wrong']);
      await check('bunker attempt 1');
      await playSteps(page, ['wrong']);
      await check('bunker attempt 2');
      await start(page);
      await playSteps(page, ['uncommon', 'wrong']);
      await check('water penalty');
      await start(page);
      await playSteps(page, ['popular', 'rare', 'common']);
      await check('green');
    });
  });
}

// ------------------------------------------------------------------------------------------------ AC45
for (const vp of [...COMPACT_SIZES, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test.describe(`AC45 reveal fits ${vpName(vp)}`, () => {
    test.use({ viewport: vp });
    test('hero, card, rough miss and Offaly (fact): top-anchored, inside the band, ≤ revealMax, clear of the ball', async ({ page }) => {
      test.setTimeout(90_000);
      const L = layoutOf(page);
      const fits = async (label: string) => {
        const card = tid(page, 'reveal-card');
        await expect(card).toHaveAttribute('data-anchor', 'top');
        const p = await box(card);
        expect(p.y, `${label}: panel top ≥ bandTop`).toBeGreaterThanOrEqual(L.bandTop - 0.5);
        expect(bottom(p), `${label}: panel bottom ≤ bandBottom`).toBeLessThanOrEqual(L.bandBottom + 0.5);
        expect(p.height, `${label}: height ≤ revealMax ${L.revealMax}`).toBeLessThanOrEqual(L.revealMax + 0.5);
        expect(gapBetween(p, await box(tid(page, 'ball-marker'))), `${label}: gap to ball`).toBeGreaterThanOrEqual(8);
        expect(gapBetween(p, await box(tid(page, 'ball-tag'))), `${label}: gap to tag`).toBeGreaterThanOrEqual(8);
      };
      await start(page);
      await playSteps(page, ['rare']);
      await fits('birdie stroke 1 (hero)');
      if (vp.width === 390 && vp.height === 500) await m2shot(page, 'reveal-compact-500');
      await start(page);
      await playSteps(page, ['popular']);
      await fits('par stroke 1 (card)');
      await start(page);
      await playSteps(page, ['wrong']);
      await fits('rough miss (card)');
      await start(page);
      await page.keyboard.type('Offaly');
      await page.keyboard.press('Enter');
      await land(page);
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-tier', 'legendary');
      await fits('Offaly (legendary, fact)');
      const fact = questionById('m1-roi-counties').answers.find((a) => a.text === 'Offaly')!.fact!;
      if (L.revealMax >= 232) await expect(tid(page, 'reveal-fact')).toHaveCount(1);
      else await expect(tid(page, 'reveal-fact')).toHaveCount(0);
      await dismissReveal(page);
      const ls = tid(page, 'last-shot');
      await expect(ls).toContainText(fact);
      const lines = await ls.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      });
      expect(lines, 'last-shot ≤ 2 lines').toBeLessThanOrEqual(2);
      const sheet = await box(tid(page, 'play-sheet'));
      expect(sheet.height).toBeLessThanOrEqual(L.mode === 'compact' ? 182 : 244);
      expect(intersects(await box(tid(page, 'ball-tag')), sheet), 'ball-tag vs play-sheet').toBe(false);
    });
  });
}

// ------------------------------------------------------------------------------------------------ AC46
for (const vp of [{ width: 390, height: 844 }, { width: 375, height: 548 }, { width: 390, height: 500 }, { width: 1280, height: 800 }]) {
  test.describe(`AC46 finished and pickup ${vpName(vp)}`, () => {
    test.use({ viewport: vp });
    for (const kind of ['birdie', 'pickup'] as const) {
      test(kind, async ({ page }) => {
        await start(page);
        await playSteps(page, kind === 'birdie' ? BIRDIE : Array<Step>(9).fill('wrong'));
        await expect(tid(page, 'hole-result')).toBeVisible();
        await page.waitForTimeout(100);
        await noScroll(page, kind);
        for (const id of ['hole-result', 'play-again']) {
          expect(inside(await box(tid(page, id)), { x: 0, y: 0, width: vp.width, height: vp.height }), `${id} in viewport`).toBe(true);
        }
        const header = await box(tid(page, 'play-header'));
        const sheet = await box(tid(page, 'play-sheet'));
        const between = (b: Box, label: string) => {
          expect(b.y, `${label} top ≥ header bottom`).toBeGreaterThanOrEqual(bottom(header) - 0.5);
          expect(bottom(b), `${label} bottom ≤ sheet top`).toBeLessThanOrEqual(sheet.y + 0.5);
        };
        const s = await scene(page);
        if (kind === 'birdie') {
          between(rectBox(s.flag.rect), 'flag');
          await expect(tid(page, 'ball-tag')).toHaveText('Holed');
        } else {
          between(await box(tid(page, 'ball-marker')), 'ball-marker');
        }
        between(await box(tid(page, 'ball-tag')), 'ball-tag');
        const hit = await tid(page, 'ball-tag').evaluate((el) => {
          const r = el.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!at && (at === el || el.contains(at));
        });
        expect(hit, 'nothing covers the tag').toBe(true);
        if (vp.width === 390 && vp.height === 844 && kind === 'birdie') await m2shot(page, 'finished-birdie-regular');
        if (vp.width === 375 && vp.height === 548) await m2shot(page, kind === 'birdie' ? 'finished-birdie-compact' : 'pickup-compact');
      });
    }
  });
}

// ------------------------------------------------------------------------------------------------ AC47
for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test.describe(`AC47 C2 refocus never dismisses ${vpName(vp)}`, () => {
    test.use({ viewport: vp });
    const stroke1 = async (page: Page) => {
      await start(page, { clock: true });
      await submit(page, 'rare');
      await land(page);
    };
    const unchanged = async (page: Page) => {
      await expect(tid(page, 'answer-input')).toHaveValue('');
      await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
    };
    const pin = async (page: Page) => {
      await page.clock.runFor(1000);
      const p = await box(tid(page, 'reveal-card'));
      await page.mouse.click(cx(p), p.y + 16);
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-pinned', 'true');
    };
    test('(a) pinned: blur, focus, hidden/visible → still pinned; 60 s later still up', async ({ page }) => {
      await stroke1(page);
      await pin(page);
      await winEvent(page, 'blur');
      await winEvent(page, 'focus');
      await setHidden(page, true);
      await setHidden(page, false);
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-pinned', 'true');
      await expect(tid(page, 'question-prompt')).toHaveCount(0);
      await page.clock.runFor(60_000);
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await unchanged(page);
    });
    test('(b) unpinned: blur at +1000, focus at +4000 → resumes, removed exactly 5000 ms after the focus', async ({ page }) => {
      await stroke1(page);
      await page.clock.runFor(1000);
      await winEvent(page, 'blur');
      await page.clock.runFor(3000);
      await winEvent(page, 'focus');
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-dismiss-paused', 'false');
      await page.clock.runFor(4999);
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await page.clock.runFor(1);
      await expect(tid(page, 'reveal-card')).toHaveCount(0);
      await unchanged(page);
    });
    test('(c) pinned, real focus change to another page and back → still pinned', async ({ page, context }) => {
      await stroke1(page);
      await pin(page);
      const other = await context.newPage();
      await other.bringToFront();
      await page.bringToFront();
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-pinned', 'true');
      await page.clock.runFor(10_000);
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await unchanged(page);
      await other.close();
    });
  });
}

// ------------------------------------------------------------------------------------------------ AC48
for (const motion of ['reduce', 'no-preference'] as const) {
  test.describe(`AC48 C3 guard keypress then hide, ${motion === 'reduce' ? 'reduced motion' : 'motion on'}`, () => {
    test.use({ reducedMotion: motion });
    const landed = async (page: Page) => {
      await start(page, { clock: true });
      await submit(page, 'rare');
      if (motion === 'no-preference') await page.clock.runFor(1500);
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
      await page.clock.runFor(100);
      await page.keyboard.press('k');
      await expect(tid(page, 'answer-input')).toHaveValue('k');
    };
    const held = async (page: Page, label: string) => {
      await expect(tid(page, 'reveal-card'), `${label}: reveal present`).toHaveCount(1);
      await expect(tid(page, 'reveal-card'), `${label}: paused`).toHaveAttribute('data-dismiss-paused', 'true');
      await expect(tid(page, 'question-prompt'), `${label}: prompt absent`).toHaveCount(0);
      await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
      await expect(tid(page, 'answer-input')).toHaveValue('k');
    };
    const shown = async (page: Page) => {
      await expect(tid(page, 'reveal-card')).toHaveCount(0);
      await expect(tid(page, 'question-prompt')).toBeVisible();
      await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
      await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '20');
      await expect(tid(page, 'answer-input')).toHaveValue('k');
      await page.clock.runFor(19_999);
      await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
      await page.clock.runFor(1);
      if (motion === 'no-preference') {
        // The timeout happens now; with motion on its miss effect runs 1000 ms before the landing render.
        await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
        await page.clock.runFor(1000);
      }
      await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'true');
    };
    test('hidden at +150 holds the reveal (+300, +5000, +60000); visible dismisses in that render; timeout 20 s later', async ({ page }) => {
      await landed(page);
      await page.clock.runFor(50);
      await setHidden(page, true);
      await page.clock.runFor(150);
      await held(page, '+300');
      await page.clock.runFor(4700);
      await held(page, '+5000');
      await page.clock.runFor(55_000);
      await held(page, '+60000');
      await setHidden(page, false);
      await shown(page);
    });
    test('blur at +150 holds it; focus dismisses', async ({ page }) => {
      await landed(page);
      await page.clock.runFor(50);
      await winEvent(page, 'blur');
      await page.clock.runFor(150);
      await held(page, '+300');
      await page.clock.runFor(10_000);
      await held(page, '+10300');
      await winEvent(page, 'focus');
      await shown(page);
    });
    test('hidden at +150 and visible at +250 → dismissed at +300 as in M1', async ({ page }) => {
      await landed(page);
      await page.clock.runFor(50);
      await setHidden(page, true);
      await page.clock.runFor(100);
      await setHidden(page, false);
      await page.clock.runFor(49);
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await page.clock.runFor(1);
      await shown(page);
    });
  });
}

// ------------------------------------------------------------------------------------------------ AC49
test('AC49 C4: question-announce — set on Enter dismissal and in the bunker, not on Close/Tee off/Play again, emptied at submit, never otherwise', async ({ page }) => {
  await start(page);
  const ann = tid(page, 'question-announce');
  await expect(ann).toHaveAttribute('role', 'status');
  await expect(ann).toHaveAttribute('aria-live', 'polite');
  await expect(ann).toHaveText('');
  await page.evaluate(() => {
    const w = window as unknown as { __ann: string[] };
    w.__ann = [];
    const el = document.querySelector('[data-testid="question-announce"]')!;
    new MutationObserver(() => w.__ann.push(el.textContent ?? '')).observe(el, { subtree: true, childList: true, characterData: true });
  });
  const prompts: string[] = [];
  for (let i = 0; i < BIRDIE.length; i++) {
    await submit(page, BIRDIE[i]);
    await land(page);
    if (i < 2) {
      await dismissReveal(page);
      const id = (await tid(page, 'question-prompt').getAttribute('data-question-id'))!;
      prompts.push(questionById(id).prompt);
      await expect(ann).toHaveText(`Shot ${i + 2}: ${questionById(id).prompt}`);
    }
  }
  expect(prompts[0]).toBe('Name a US state whose name begins with M, N or O.');
  const seq = await page.evaluate(() => (window as unknown as { __ann: string[] }).__ann.filter((v, i, a) => i === 0 || v !== a[i - 1]));
  // The hole-out submit removes the question card with its region (nothing left to announce), so the last value
  // the observer sees is the Shot 3 text; the region is gone (or empty) on the finished screen.
  expect(seq).toEqual([`Shot 2: ${prompts[0]}`, '', `Shot 3: ${prompts[1]}`]);
  expect(((await ann.count()) === 0) || (await ann.textContent()) === '').toBe(true);
  // Play again → empty.
  await expect(tid(page, 'play-again')).toHaveAttribute('data-armed', 'true');
  await tid(page, 'play-again').click();
  await expect(ann).toHaveText('');
  // Bunker: Enter after the bunker entry.
  await start(page);
  await playSteps(page, ['legendary', 'wrong']);
  await dismissReveal(page);
  await expect(ann).toHaveText(`Bunker escape, attempt 1 of 2: ${BUNKER[0].prompt}`);
  // Close → not set; focus in the input.
  await start(page);
  await playSteps(page, ['rare']);
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-armed', 'true');
  await tid(page, 'reveal-dismiss').click();
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(ann).toHaveText('');
  await expect(tid(page, 'answer-input')).toBeFocused();
});

// ------------------------------------------------------------------------------------------------ AC50
test.describe('AC50 C5 touch wording', () => {
  test('touch context: Tap Hit wording, a tap on Hit dismisses with no stroke; ≤ 2 lines', async ({ browser }) => {
    for (const vp of [{ width: 390, height: 844 }, { width: 375, height: 548 }]) {
      const ctx = await browser.newContext({ isMobile: true, hasTouch: true, viewport: vp, deviceScaleFactor: 3, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      await start(page);
      await playSteps(page, ['rare']);
      await expect(tid(page, 'question-ready')).toHaveText(QUESTION_READY_TOUCH);
      expect((await box(tid(page, 'question-ready'))).height).toBeLessThanOrEqual(vp.height < 720 ? 44 : 48);
      if (vp.height === 844) await m2shot(page, 'touch-ready');
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-armed', 'true');
      await tid(page, 'answer-submit').tap();
      await expect(tid(page, 'reveal-card')).toHaveCount(0);
      await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
      await ctx.close();
    }
  });
  test.describe('desktop', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test('1280×800 with a mouse: the M1 text, ≤ 2 lines', async ({ page }) => {
      await start(page);
      await playSteps(page, ['rare']);
      await expect(tid(page, 'question-ready')).toHaveText(QUESTION_READY);
      expect((await box(tid(page, 'question-ready'))).height).toBeLessThanOrEqual(48);
    });
  });
});

// ------------------------------------------------------------------------------------------------ AC51
for (const vp of [{ width: 390, height: 844 }, { width: 375, height: 548 }, { width: 1280, height: 800 }]) {
  test.describe(`AC51 C6 no half-covered sign ${vpName(vp)}`, () => {
    test.use({ viewport: vp });
    test('every reveal state of the birdie, par, bogey and §7.2 routes', async ({ page }) => {
      test.setTimeout(120_000);
      const L = layoutOf(page);
      const during = async (label: string) => {
        const panel = await box(tid(page, 'reveal-card'));
        const s = await scene(page);
        for (const l of await tid(page, 'yard-sign').all()) {
          const yards = Number(await l.getAttribute('data-yards'));
          const vis = await l.getAttribute('data-visible');
          const css = await l.evaluate((e) => getComputedStyle(e).visibility);
          const sg = s.signs.find((x: { yards: number }) => x.yards === yards);
          if (vis === 'false') {
            expect(css, `${label}: sign ${yards} hidden`).toBe('hidden');
            expect(sg.postDrawn, `${label}: sign ${yards} post not drawn`).toBe(false);
          } else {
            expect(gapBetween(await box(l), panel), `${label}: sign ${yards} ≥ 8 px from the panel`).toBeGreaterThanOrEqual(8);
          }
        }
        for (const id of ['weather-plate', 'minimap']) {
          expect(await tid(page, id).evaluate((e) => getComputedStyle(e).visibility), `${label}: ${id} hidden`).toBe('hidden');
        }
      };
      const after = async (label: string) => {
        const s = await scene(page);
        for (const sg of s.signs as { yards: number; fontPx: number; a: number; rect: { y: number; h: number }; visible: boolean }[]) {
          const own = sg.fontPx >= 11 && sg.a >= -10 && sg.rect.y >= L.bandTop && sg.rect.y + sg.rect.h <= L.bandBottom;
          expect(sg.visible, `${label}: sign ${sg.yards} follows §3.4 alone`).toBe(own);
          await expect(page.locator(`[data-testid="yard-sign"][data-yards="${sg.yards}"]`)).toHaveAttribute('data-visible', String(own));
        }
      };
      for (const [name, weather, steps] of [['birdie', 'calm', BIRDIE], ['par', 'calm', PAR], ['bogey', 'calm', BOGEY], ['§7.2', 'strong-head', ROUTE_72]] as [string, string, Step[]][]) {
        await start(page, { weather });
        for (let i = 0; i < steps.length; i++) {
          await submit(page, steps[i]);
          await land(page);
          if ((await tid(page, 'hole-result').count()) > 0) break;
          await during(`${name} stroke ${i + 1}`);
          await dismissReveal(page);
          await after(`${name} stroke ${i + 1} dismissed`);
        }
      }
    });
  });
}

// ------------------------------------------------------------------------------------------------ AC52
for (const motion of ['reduce', 'no-preference'] as const) {
  for (const vp of [{ width: 1280, height: 800 }, { width: 1280, height: 600 }]) {
    test.describe(`AC52 desktop ${vpName(vp)}, ${motion === 'reduce' ? 'reduced motion' : 'motion on'}`, () => {
      test.use({ viewport: vp, reducedMotion: motion });
      test('column ≤ 480 centred; calm birdie, par, §10.5 and §7.1 routes complete; no scroll; flag clear; layout mode', async ({ page }) => {
        test.setTimeout(120_000);
        const desk = async (label: string) => {
          for (const id of ['play-header', 'play-sheet', 'hole-progress']) {
            const b = await box(tid(page, id));
            expect(b.width, `${label}: ${id} ≤ 480`).toBeLessThanOrEqual(480);
            expect(Math.abs(cx(b) - 640), `${label}: ${id} centred`).toBeLessThanOrEqual(1);
          }
          await noScroll(page, label);
          const header = await box(tid(page, 'play-header'));
          expect((await scene(page)).flag.rect.y, `${label}: flag top`).toBeGreaterThanOrEqual(bottom(header) + 4);
          await expect(tid(page, 'play-screen')).toHaveAttribute('data-layout', vp.height === 800 ? 'regular' : 'compact');
        };
        const routes: [string, string, Step[], string][] = [
          ['birdie', 'calm', BIRDIE, 'Birdie (-1)'], ['par', 'calm', PAR, 'Par (E)'], ['§10.5', 'calm', TIMEOUT, 'Bogey (+1)'], ['§7.1', 'strong-head', ROUTE_71, 'Birdie (-1)'],
        ];
        for (const [name, weather, steps, result] of routes) {
          await start(page, { weather, clock: name === '§10.5' });
          await desk(`${name} start`);
          if (name === 'birdie' && vp.height === 800 && motion === 'reduce') await m2shot(page, 'desktop-play');
          for (const s of steps) {
            await submit(page, s);
            await land(page);
          }
          await expect(tid(page, 'result-label')).toHaveText(result);
          await page.waitForTimeout(motion === 'reduce' ? 50 : 800);
          await noScroll(page, `${name} finished`);
        }
      });
    });
  }
}
