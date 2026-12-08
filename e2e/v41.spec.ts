/**
 * M1 v4.1 (specs/M1.md §0.1, §7.5, loop 5): AC88 hidden tab / blur, AC89 Enter guard, AC90 untimed reveal,
 * AC91 pin, AC92 last-shot, and the critic's loop-4 blocker 1 (text that arrives without a printable keydown) inside
 * and after the 300 ms guard, in 4 configs, under page.clock.
 *
 * Every input here is a trusted event: page.keyboard / page.mouse / page.touchscreen, or CDP Input.dispatchKeyEvent /
 * Input.insertText. Hidden tab and blur are driven in the page as §12/AC88 prescribe (headless Chromium never changes
 * visibility itself). page.clock is installed before page.goto and paused (support.teeOff({ clock: true })), so time
 * moves only with runFor; "+N ms" is measured from the landing render (performance.now() in a MutationObserver).
 * The owner's rule (no prompt is ever shown without a running clock) is monitored in every timed test here.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  Model, QUESTION_LIMIT_MS, REVEAL_GUARD_MS, REVEAL_MS, answerOfTier, armed, bottom, box, chooseAnswer, cx, cy, dismiss,
  expectLastShot, intersects, pctText, play, promptClockReport, questionById, right, shot, stroke, teeOff, tid,
  watchPromptClock, VERIFIED_MAIN, type Answer, type Step,
} from './support';

const VIEWPORTS = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
const MOTIONS = ['reduce', 'no-preference'] as const;
const cfgName = (vp: { width: number; height: number }, motion: string) => `${vp.width}×${vp.height}, ${motion === 'reduce' ? 'reduced motion' : 'motion on'}`;

// ------------------------------------------------------------------------------------------------ page helpers
const setHidden = (page: Page, hidden: boolean) => page.evaluate((h) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const winEvent = (page: Page, type: 'blur' | 'focus') => page.evaluate((t) => window.dispatchEvent(new Event(t)), type);
const now = (page: Page) => page.evaluate(() => performance.now());
const card = (page: Page) => tid(page, 'reveal-card');
const timer = (page: Page) => tid(page, 'question-timer');

/** Arm a landing recorder: performance.now() of the next landing render (data-state → landed with a new stroke). */
async function watchLanding(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __land: number | null; __revealSeen: boolean; __pausedAtFirst: string | null };
    w.__land = null;
    w.__pausedAtFirst = null;
    const hp = document.querySelector('[data-testid="hole-progress"]') as HTMLElement;
    const sr = document.querySelector('[data-testid="shot-result"]') as HTMLElement;
    const before = sr.textContent;
    const mo = new MutationObserver(() => {
      if (w.__land !== null) return;
      const rc = document.querySelector('[data-testid="reveal-card"]') as HTMLElement | null;
      if (hp.dataset.state === 'landed' && sr.textContent !== before) {
        w.__land = performance.now();
        w.__pausedAtFirst = rc?.dataset.dismissPaused ?? null;
        mo.disconnect();
      }
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}
const landedAt = (page: Page) => page.evaluate(() => (window as unknown as { __land: number | null }).__land);

/** After a submit: on motion on, run the fake clock in 50 ms steps until the landing render. Returns ms since landing. */
async function toLanding(page: Page, motionOn: boolean) {
  if (motionOn) for (let i = 0; i < 60 && (await landedAt(page)) === null; i++) await page.clock.runFor(50);
  const land = await landedAt(page);
  expect(land, 'landed').not.toBeNull();
  return (await now(page)) - land!;
}
/** Run the fake clock until `ms` after the landing render. */
async function runTo(page: Page, ms: number) {
  const land = (await landedAt(page))!;
  const t = (await now(page)) - land;
  expect(t, `clock already past +${ms} (at +${t})`).toBeLessThanOrEqual(ms);
  if (ms > t) await page.clock.runFor(ms - t);
}

/** Type and submit an answer for `step` on the question shown; returns ms since the landing render. */
async function submit(page: Page, m: Model, step: Step, motionOn: boolean) {
  const { text, ans, q } = await chooseAnswer(page, step);
  await watchLanding(page);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  m.apply(step, text, ans, q.players ?? 1000);
  const since = await toLanding(page, motionOn);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(m.strokes));
  return since;
}

/** Fresh timed round (page.clock), birdie stroke 1 (Rare, hero) — reveal up; returns the model. */
async function birdie1(page: Page, motionOn: boolean, timer = true) {
  await teeOff(page, { clock: true, timer });
  const m = new Model(timer);
  await submit(page, m, 'rare', motionOn);
  await expect(card(page)).toHaveAttribute('data-size', 'hero');
  await expect(tid(page, 'question-prompt')).toHaveCount(0);
  return m;
}

/** A point on the map in the band, ≥ 20 px from the panel (left scenery lane). */
async function mapPoint(page: Page) {
  const panel = await box(card(page));
  const header = await box(tid(page, 'play-header'));
  const sheet = await box(tid(page, 'play-sheet'));
  const map = await box(tid(page, 'hole-progress'));
  const anchor = await card(page).getAttribute('data-anchor');
  const y = anchor === 'top' ? (bottom(panel) + sheet.y) / 2 : (bottom(header) + panel.y) / 2;
  expect(Math.min(Math.abs(y - panel.y), Math.abs(y - bottom(panel)))).toBeGreaterThanOrEqual(20);
  return { x: map.x + 30, y };
}
/** Panel centre (away from Close in the top-right corner). */
async function panelCentre(page: Page) {
  const p = await box(card(page));
  return { x: cx(p), y: cy(p) };
}

async function expectQuestionShown(page: Page, m: Model) {
  await expect(card(page)).toHaveCount(0);
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', m.questionId!);
  if (m.timed) {
    await expect(timer(page)).toHaveAttribute('data-timer-state', 'running');
    await expect(timer(page)).toHaveAttribute('data-time-left', '20');
  } else {
    await expect(timer(page)).toHaveCount(0);
  }
}
async function expectRevealHeld(page: Page, m: Model, label: string) {
  await expect(card(page), `${label}: reveal present`).toHaveCount(1);
  await expect(tid(page, 'question-prompt'), `${label}: prompt absent`).toHaveCount(0);
  await expect(tid(page, 'stroke-count'), `${label}: strokes`).toHaveAttribute('data-strokes', String(m.strokes));
  if (m.timed) {
    await expect(timer(page), `${label}: clock paused`).toHaveAttribute('data-timer-state', 'paused');
    await expect(timer(page), `${label}: clock at 20`).toHaveAttribute('data-time-left', '20');
  }
}
async function ownerRuleOk(page: Page, label: string) {
  const r = await promptClockReport(page);
  expect(r.bad, `${label}: owner rule (prompt only with a running clock)`).toEqual([]);
}

// ============================================================================================== blocker 1 (4 configs)
type TextPath = 'insertText' | 'pasteInput' | 'pasteClose' | 'android229Text' | 'android229Alone' | 'key';
const PATHS: TextPath[] = ['insertText', 'pasteInput', 'pasteClose', 'android229Text', 'android229Alone', 'key'];
const EXPECT_VALUE: Record<TextPath, string> = {
  insertText: 'Kerry', pasteInput: 'Kerry', pasteClose: 'Kerry', android229Text: 'k', android229Alone: '', key: 'k',
};

async function fireText(page: Page, path: TextPath) {
  const cdp = await page.context().newCDPSession(page);
  const android = { type: 'rawKeyDown', key: 'Unidentified', code: '', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 } as const;
  const androidUp = { ...android, type: 'keyUp' } as const;
  switch (path) {
    case 'insertText': await page.keyboard.insertText('Kerry'); break;
    case 'pasteInput': await page.keyboard.press('ControlOrMeta+V'); break;
    case 'pasteClose':
      await page.keyboard.press('Shift+Tab');
      await expect(tid(page, 'reveal-dismiss')).toBeFocused();
      await page.keyboard.press('ControlOrMeta+V');
      break;
    case 'android229Text':
      await cdp.send('Input.dispatchKeyEvent', android);
      await cdp.send('Input.insertText', { text: 'k' });
      await cdp.send('Input.dispatchKeyEvent', androidUp);
      break;
    case 'android229Alone':
      await cdp.send('Input.dispatchKeyEvent', android);
      await cdp.send('Input.dispatchKeyEvent', androidUp);
      break;
    case 'key': await page.keyboard.press('k'); break;
  }
  await cdp.detach();
}

for (const vp of VIEWPORTS) {
  for (const motion of MOTIONS) {
    test.describe(`blocker 1 / AC81 10–12 + AC89 text in the guard — ${cfgName(vp, motion)} (page.clock)`, () => {
      test.use({ viewport: vp, reducedMotion: motion, permissions: ['clipboard-read', 'clipboard-write'] });
      const motionOn = motion === 'no-preference';

      for (const phase of ['inside guard (+100 ms)', 'armed (+1000 ms)'] as const) {
        test(`text paths dismiss the reveal and land in the input — ${phase}`, async ({ page }) => {
          test.setTimeout(180_000);
          const log: string[] = [];
          for (const path of PATHS) {
            const m = await birdie1(page, motionOn);
            await watchPromptClock(page);
            await page.evaluate(() => navigator.clipboard.writeText('Kerry'));
            // A monitor of "reveal up while the input holds text", sampled on every mutation and frame.
            await page.evaluate(() => {
              const w = window as unknown as { __both: { first: number | null; last: number | null } };
              w.__both = { first: null, last: null };
              const check = () => {
                const up = !!document.querySelector('[data-testid="reveal-card"]');
                const v = (document.querySelector('[data-testid="answer-input"]') as HTMLInputElement | null)?.value ?? '';
                if (up && v !== '') {
                  const t = performance.now();
                  if (w.__both.first === null) w.__both.first = t;
                  w.__both.last = t;
                }
              };
              new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
              document.addEventListener('input', check, true);
              const loop = () => { check(); requestAnimationFrame(loop); };
              requestAnimationFrame(loop);
            });
            const at = phase.startsWith('inside') ? 100 : 1000;
            await runTo(page, at);
            await expect(card(page)).toHaveAttribute('data-armed', at < REVEAL_GUARD_MS ? 'false' : 'true');
            await fireText(page, path);
            const want = EXPECT_VALUE[path];
            const input = tid(page, 'answer-input');
            // The text is in the input at once (never lost, never cleared).
            await expect(input, `${path}: value at once`).toHaveValue(want);
            if (at < REVEAL_GUARD_MS) {
              // Inside the guard: the reveal is still seen until +300, then goes; value untouched.
              await expect(card(page), `${path}: reveal up inside the guard`).toHaveCount(1);
              await expect(input).toBeFocused();
              await runTo(page, 299);
              await expect(card(page), `${path}: present at +299`).toHaveCount(1);
              await expect(tid(page, 'question-prompt')).toHaveCount(0);
              await page.clock.runFor(1);
              await expect(card(page), `${path}: absent at +300`).toHaveCount(0);
            } else {
              await expect(card(page), `${path}: dismissed at once when armed`).toHaveCount(0);
            }
            await expect(input).toBeFocused();
            await expect(input).toHaveValue(want);
            await expectQuestionShown(page, m);
            await expectLastShot(page, m);
            const both = await page.evaluate(() => (window as unknown as { __both: { first: number | null; last: number | null } }).__both);
            const land = (await landedAt(page))!;
            const upWithText = both.first === null ? 0 : both.last! - both.first;
            if (at >= REVEAL_GUARD_MS) expect(both.first, `${path}: reveal never up with text in the input`).toBeNull();
            else expect(both.last! - land, `${path}: reveal with text in the input only until +300 (last ${both.last! - land})`).toBeLessThan(REVEAL_GUARD_MS);
            await ownerRuleOk(page, `${path} ${phase}`);
            // Sanity: a few seconds later the question clock really runs.
            await page.clock.runFor(1000);
            await expect(timer(page)).toHaveAttribute('data-time-left', '19');
            log.push(`${path}: value "${want}", reveal+text overlap ${Math.round(upWithText)} ms`);
          }
          test.info().annotations.push({ type: `blocker 1 ${phase}`, description: log.join(' | ') });
        });
      }
    });
  }
}

// ============================================================================================== AC88
for (const vp of VIEWPORTS) {
  for (const motion of MOTIONS) {
    test.describe(`AC88 hidden tab and blur — ${cfgName(vp, motion)} (page.clock)`, () => {
      test.use({ viewport: vp, reducedMotion: motion });
      const motionOn = motion === 'no-preference';

      test('hidden at +1000 pauses the reveal; 60 s later nothing started; visible resumes with 5000 left', async ({ page }) => {
        const m = await birdie1(page, motionOn);
        await watchPromptClock(page);
        await runTo(page, 1000);
        await setHidden(page, true);
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'true');
        await page.clock.runFor(60_000);
        await expectRevealHeld(page, m, 'hidden 60 s');
        await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'false');
        await setHidden(page, false);
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'false');
        await page.clock.runFor(4999);
        await expect(card(page), 'present at +4999 after visible').toHaveCount(1);
        await page.clock.runFor(1);
        await expectQuestionShown(page, m);
        await ownerRuleOk(page, 'hidden');
      });

      test('blur at +5500, focus 30 s later: resumes with the 2000 ms minimum', async ({ page }) => {
        const m = await birdie1(page, motionOn);
        await watchPromptClock(page);
        await runTo(page, 5500);
        await winEvent(page, 'blur');
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'true');
        await page.clock.runFor(30_000);
        await expectRevealHeld(page, m, 'blurred 30 s');
        await winEvent(page, 'focus');
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'false');
        await page.clock.runFor(1999);
        await expect(card(page), 'present at +1999 after focus').toHaveCount(1);
        await page.clock.runFor(1);
        await expectQuestionShown(page, m);
        await ownerRuleOk(page, 'blur');
      });

      test('hidden +1000, blur +2000, visible +3000 still paused; focus +4000 resumes (any reason holds)', async ({ page }) => {
        const m = await birdie1(page, motionOn);
        await runTo(page, 1000);
        await setHidden(page, true);
        await runTo(page, 2000);
        await winEvent(page, 'blur');
        await runTo(page, 3000);
        await setHidden(page, false);
        await expect(card(page), 'still paused while blurred').toHaveAttribute('data-dismiss-paused', 'true');
        await runTo(page, 4000);
        await expect(card(page)).toHaveCount(1);
        await winEvent(page, 'focus');
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'false');
        // 5000 ms were left at the first pause (+1000) → removal at +9000.
        await runTo(page, 8999);
        await expect(card(page), 'present at +8999').toHaveCount(1);
        await page.clock.runFor(1);
        await expectQuestionShown(page, m);
      });

      test('a landing while hidden starts paused; visible → full 6000 ms', async ({ page }) => {
        await teeOff(page, { clock: true });
        await watchPromptClock(page);
        const m = new Model();
        const { text, ans, q } = await chooseAnswer(page, 'rare');
        await watchLanding(page);
        await page.keyboard.type(text);
        if (motionOn) {
          await page.keyboard.press('Enter');
          await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
          await page.clock.runFor(400);
          await setHidden(page, true);
        } else {
          // No flight with reduced motion: the tab is hidden before the submit, so the landing render is hidden.
          await setHidden(page, true);
          await page.keyboard.press('Enter');
        }
        m.apply('rare', text, ans, q.players ?? 1000);
        await page.clock.runFor(10_000);
        expect(await landedAt(page), 'landed').not.toBeNull();
        expect(await page.evaluate(() => (window as unknown as { __pausedAtFirst: string | null }).__pausedAtFirst), 'paused from its first render').toBe('true');
        await expectRevealHeld(page, m, 'landing while hidden');
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'true');
        await setHidden(page, false);
        await page.clock.runFor(5999);
        await expect(card(page), 'present at +5999 after visible').toHaveCount(1);
        await page.clock.runFor(1);
        await expectQuestionShown(page, m);
        await ownerRuleOk(page, 'landing while hidden');
      });

      test('anti-cheat kept: a shown question times out in a hidden tab; its Time\'s up reveal is paused', async ({ page }) => {
        const m = await birdie1(page, motionOn);
        await watchPromptClock(page);
        await dismiss(page, m);
        await expect(timer(page)).toHaveAttribute('data-time-left', '20');
        await setHidden(page, true);
        await watchLanding(page);
        await page.clock.runFor(QUESTION_LIMIT_MS);
        if (motionOn) await page.clock.runFor(1000);
        m.apply('timeout', '', null);
        await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(m.strokes));
        await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'true');
        await expect(tid(page, 'reveal-title')).toHaveText("Time's up");
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'true');
        await page.clock.runFor(30_000);
        await expectRevealHeld(page, m, "Time's up while hidden");
        await setHidden(page, false);
        await page.clock.runFor(REVEAL_MS);
        await expectQuestionShown(page, m);
        await ownerRuleOk(page, 'anti-cheat');
      });
    });
  }
}

// ============================================================================================== AC89
for (const vp of VIEWPORTS) {
  for (const motion of MOTIONS) {
    test.describe(`AC89 Enter guard — ${cfgName(vp, motion)} (page.clock)`, () => {
      test.use({ viewport: vp, reducedMotion: motion });
      const motionOn = motion === 'no-preference';

      test('Enter at +0 and +150 does nothing; armed at +300, Enter dismisses', async ({ page }) => {
        const m = new Model();
        await teeOff(page, { clock: true });
        await watchPromptClock(page);
        const since = await submit(page, m, 'rare', motionOn);
        await expect(card(page)).toHaveAttribute('data-armed', 'false');
        expect(since).toBeLessThan(50);
        await page.keyboard.press('Enter');
        await runTo(page, 150);
        await page.keyboard.press('Enter');
        await expectRevealHeld(page, m, 'Enter at +0/+150');
        await expect(tid(page, 'answer-error')).toHaveCount(0);
        await runTo(page, 300);
        await expect(card(page)).toHaveAttribute('data-armed', 'true');
        await page.keyboard.press('Enter');
        await expectQuestionShown(page, m);
        await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
        await expect(tid(page, 'answer-error')).toHaveCount(0);
        await ownerRuleOk(page, 'Enter guard');
      });

      for (const trig of ['Escape', 'map click', 'Close click', 'Hit click', 'input click'] as const) {
        test(`${trig} at +100 is ignored; at +300 it dismisses`, async ({ page }) => {
          const fire = async () => {
            if (trig === 'Escape') await page.keyboard.press('Escape');
            else if (trig === 'map click') { const p = await mapPoint(page); await page.mouse.click(p.x, p.y); }
            else if (trig === 'Close click') { const b = await box(tid(page, 'reveal-dismiss')); await page.mouse.click(cx(b), cy(b)); }
            else if (trig === 'Hit click') { const b = await box(tid(page, 'answer-submit')); await page.mouse.click(cx(b), cy(b)); }
            else { const b = await box(tid(page, 'answer-input')); await page.mouse.click(b.x + 20, cy(b)); }
          };
          let m = await birdie1(page, motionOn);
          await runTo(page, 100);
          await fire();
          await expectRevealHeld(page, m, `${trig} at +100`);
          await expect(tid(page, 'answer-error')).toHaveCount(0);
          // Nothing was queued: the reveal stays past the guard (only the 6 s countdown or a later trigger removes it).
          await runTo(page, 1000);
          await expect(card(page), `${trig} at +100 queued nothing`).toHaveCount(1);
          m = await birdie1(page, motionOn);
          await runTo(page, 300);
          await fire();
          await expectQuestionShown(page, m);
          await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
          await expect(tid(page, 'answer-error')).toHaveCount(0);
        });
      }

      test('typing inside the guard: k at +100 lands at once, reveal goes at +300; insertText("Ke") the same', async ({ page }) => {
        for (const how of ['key', 'insertText'] as const) {
          const m = await birdie1(page, motionOn);
          await watchPromptClock(page);
          await runTo(page, 100);
          if (how === 'key') await page.keyboard.press('k');
          else await page.keyboard.insertText('Ke');
          const want = how === 'key' ? 'k' : 'Ke';
          await expect(tid(page, 'answer-input')).toHaveValue(want);
          await runTo(page, 299);
          await expect(card(page), `${how}: present at +299`).toHaveCount(1);
          await page.clock.runFor(1);
          await expectQuestionShown(page, m);
          await expect(tid(page, 'answer-input')).toHaveValue(want);
          await ownerRuleOk(page, `typing in the guard (${how})`);
        }
      });

      test('double Enter on submit: the second Enter (inside the guard) neither dismisses nor submits', async ({ page }) => {
        await teeOff(page, { clock: true });
        const m = new Model();
        const { text, ans, q } = await chooseAnswer(page, 'rare');
        await watchLanding(page);
        await page.keyboard.type(text);
        await page.keyboard.press('Enter');
        if (motionOn) {
          await toLanding(page, true);
        }
        await page.keyboard.press('Enter');
        m.apply('rare', text, ans, q.players ?? 1000);
        await runTo(page, 250);
        await expectRevealHeld(page, m, 'double Enter');
        await expect(tid(page, 'answer-error')).toHaveCount(0);
      });
    });
  }

  test.describe(`AC89 held Enter (reduced motion) — ${vp.width}×${vp.height} (page.clock)`, () => {
    test.use({ viewport: vp, reducedMotion: 'reduce' });
    for (const withText of [false, true]) {
      test(`held Enter: autoRepeat keydowns every 50 ms for 1000 ms never dismiss or submit${withText ? ' (keydowns carry text "\\r")' : ''}`, async ({ page }) => {
        await teeOff(page, { clock: true });
        await watchPromptClock(page);
        const cdp = await page.context().newCDPSession(page);
        const { text } = await chooseAnswer(page, 'rare');
        await page.keyboard.type(text);
        await watchLanding(page);
        await page.keyboard.down('Enter');
        await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
        await expect(card(page)).toHaveCount(1);
        for (let t = 50; t <= 1000; t += 50) {
          await page.clock.runFor(50);
          await cdp.send('Input.dispatchKeyEvent', {
            type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, autoRepeat: true, ...(withText ? { text: '\r', unmodifiedText: '\r' } : {}),
          });
        }
        await page.keyboard.up('Enter');
        await expect(card(page), 'reveal still present after a held Enter').toHaveCount(1);
        await expect(tid(page, 'stroke-count'), 'exactly one stroke').toHaveAttribute('data-strokes', '1');
        await expect(tid(page, 'answer-error')).toHaveCount(0);
        await expect(tid(page, 'question-prompt')).toHaveCount(0);
        // A fresh (non-repeat) Enter then dismisses.
        await page.keyboard.press('Enter');
        await expect(card(page)).toHaveCount(0);
        await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
        await expect(tid(page, 'answer-error')).toHaveCount(0);
        await ownerRuleOk(page, 'held Enter');
      });
    }
  });
}

// ============================================================================================== AC90
for (const motion of MOTIONS) {
  test.describe(`AC90 untimed reveal never auto-dismisses — ${motion === 'reduce' ? 'reduced motion' : 'motion on'} (page.clock)`, () => {
    test.use({ reducedMotion: motion });
    const motionOn = motion === 'no-preference';
    for (const step of ['rare', 'wrong'] as const) {
      test(`after ${step === 'rare' ? 'birdie stroke 1' : 'xyzzy at the tee'}: 120 s later still up; a panel click does not pin; Enter dismisses`, async ({ page }) => {
        await teeOff(page, { clock: true, timer: false });
        const m = new Model(false);
        await submit(page, m, step, motionOn);
        await page.clock.runFor(120_000);
        await expectRevealHeld(page, m, 'untimed 120 s');
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'false');
        const p = await panelCentre(page);
        await page.mouse.click(p.x, p.y);
        await expect(card(page)).toHaveAttribute('data-pinned', 'false');
        await expect(tid(page, 'reveal-pinned')).toHaveCount(0);
        await expect(card(page)).toHaveCount(1);
        await page.mouse.move(2, 2);
        await page.clock.runFor(60_000);
        await expect(card(page)).toHaveCount(1);
        await armed(page);
        await page.keyboard.press('Enter');
        await expectQuestionShown(page, m);
        await expect(timer(page)).toHaveCount(0);
        await expect(tid(page, 'untimed-tag')).toHaveText('Untimed');
        await expectLastShot(page, m);
      });
    }
  });
}

// ============================================================================================== AC91
for (const vp of VIEWPORTS) {
  for (const motion of MOTIONS) {
    test.describe(`AC91 pin (touch) — ${cfgName(vp, motion)} (page.clock)`, () => {
      test.use({ viewport: vp, reducedMotion: motion, hasTouch: true });
      const motionOn = motion === 'no-preference';
      test('tap on the panel pins it; 60 s later still up; second tap keeps it; tap outside dismisses', async ({ page }) => {
        const m = await birdie1(page, motionOn);
        await watchPromptClock(page);
        await runTo(page, 1000);
        // Measured after the 200 ms scale-in (motion on), so the transform does not count as a height change.
        const before = await box(card(page));
        const c = await panelCentre(page);
        await page.touchscreen.tap(c.x, c.y);
        await expect(card(page)).toHaveAttribute('data-pinned', 'true');
        await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'true');
        const pin = tid(page, 'reveal-pinned');
        await expect(pin).toBeVisible();
        await expect(pin).toHaveText('Pinned');
        const pb = await box(pin);
        const panel = await box(card(page));
        expect(pb.x >= panel.x - 0.5 && pb.y >= panel.y - 0.5 && right(pb) <= panel.x + 64 + 0.5 && bottom(pb) <= panel.y + 44 + 0.5,
          `Pinned ${JSON.stringify(pb)} inside the panel's top-left 64×44 (${JSON.stringify(panel)})`).toBe(true);
        expect(intersects(pb, await box(tid(page, 'reveal-title'))), 'Pinned vs title').toBe(false);
        expect(intersects(pb, await box(tid(page, 'reveal-dismiss'))), 'Pinned vs Close').toBe(false);
        expect(Math.abs(panel.height - before.height), 'panel height unchanged').toBeLessThanOrEqual(1);
        const style = await pin.evaluate((el) => { const cs = getComputedStyle(el); return { fs: cs.fontSize, fw: cs.fontWeight, color: cs.color }; });
        test.info().annotations.push({ type: 'AC91 Pinned', description: JSON.stringify({ pb, panel, style }) });
        if (vp.width === 390 && !motionOn) await shot(page, 'reveal-pinned');
        await page.clock.runFor(60_000);
        await expectRevealHeld(page, m, 'pinned 60 s');
        await page.touchscreen.tap(c.x, c.y + 10);
        await expect(card(page)).toHaveAttribute('data-pinned', 'true');
        await expect(card(page)).toHaveCount(1);
        await page.clock.runFor(10_000);
        await expect(card(page)).toHaveCount(1);
        const out = await mapPoint(page);
        await page.touchscreen.tap(out.x, out.y);
        await expectQuestionShown(page, m);
        await ownerRuleOk(page, 'touch pin');
      });
    });

    test.describe(`AC91 pin (mouse) — ${cfgName(vp, motion)} (page.clock)`, () => {
      test.use({ viewport: vp, reducedMotion: motion });
      const motionOn = motion === 'no-preference';
      for (const trig of ['key a', 'Escape', 'Enter', 'input click', 'Close'] as const) {
        test(`a pinned reveal is dismissed by ${trig}`, async ({ page }) => {
          const m = await birdie1(page, motionOn);
          await runTo(page, 1000);
          const c = await panelCentre(page);
          await page.mouse.click(c.x, c.y);
          await expect(card(page)).toHaveAttribute('data-pinned', 'true');
          await expect(tid(page, 'reveal-pinned')).toHaveText('Pinned');
          // Moving the mouse off a pinned panel does not resume the countdown.
          await page.mouse.move(2, 400);
          await page.clock.runFor(10_000);
          await expect(card(page), 'pinned: still up 10 s after the mouse left').toHaveCount(1);
          await expect(card(page)).toHaveAttribute('data-dismiss-paused', 'true');
          if (trig === 'key a') await page.keyboard.press('a');
          else if (trig === 'Escape') await page.keyboard.press('Escape');
          else if (trig === 'Enter') await page.keyboard.press('Enter');
          else if (trig === 'input click') { const b = await box(tid(page, 'answer-input')); await page.mouse.click(b.x + 20, cy(b)); }
          else { const b = await box(tid(page, 'reveal-dismiss')); await page.mouse.click(cx(b), cy(b)); }
          await expectQuestionShown(page, m);
          await expect(tid(page, 'answer-input')).toHaveValue(trig === 'key a' ? 'a' : '');
          await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
          await expect(tid(page, 'answer-error')).toHaveCount(0);
        });
      }
    });
  }
}

// ============================================================================================== AC92
test.describe('AC92 last-shot (reduced motion, 390×844)', () => {
  const sign440 = (page: Page) => box(page.locator('[data-testid="yard-sign"][data-yards="440"]'));

  async function lastShotLayout(page: Page, expected: string, maxH: number, maxSheet: number) {
    const ls = tid(page, 'last-shot');
    await expect(ls).toHaveText(expected);
    expect(await ls.getAttribute('role')).toBeNull();
    expect(await ls.getAttribute('aria-live')).toBeNull();
    const lb = await box(ls);
    const sheet = await box(tid(page, 'play-sheet'));
    const input = await box(tid(page, 'answer-input'));
    const sign = await sign440(page);
    const tag = await box(tid(page, 'ball-tag'));
    expect(lb.height, `last-shot height (${expected})`).toBeLessThanOrEqual(maxH);
    expect(lb.x >= sheet.x - 0.5 && lb.y >= sheet.y - 0.5 && right(lb) <= right(sheet) + 0.5 && bottom(lb) <= bottom(sheet) + 0.5, 'inside play-sheet').toBe(true);
    expect(lb.y, 'below the input row').toBeGreaterThanOrEqual(bottom(input));
    expect(sheet.height, 'play-sheet height').toBeLessThanOrEqual(maxSheet);
    expect(sheet.y, `sheet top ${sheet.y} ≥ sign 440 bottom ${bottom(sign)} + 2`).toBeGreaterThanOrEqual(bottom(sign) + 2);
    expect(intersects(tag, sheet), 'ball-tag vs play-sheet').toBe(false);
    return { lb, sheet, sign: bottom(sign), tag };
  }

  test('Offaly (fact): 2 lines, sheet ≤ 244, clears sign 440; screenshot last-shot', async ({ page }) => {
    await teeOff(page, { clock: true });
    await watchPromptClock(page);
    const offaly = questionById('m1-roi-counties').answers.find((a) => a.fact)!;
    await page.keyboard.type(offaly.text);
    await page.keyboard.press('Enter');
    await expect(tid(page, 'last-shot'), 'no last-shot while the reveal is up').toHaveCount(0);
    await armed(page);
    await page.keyboard.press('Enter');
    const r = await lastShotLayout(page, 'Last shot: “Offaly”, 0.2% of players. Offaly was known as King\'s County until 1922.', 36, 244);
    test.info().annotations.push({ type: 'AC92 Offaly', description: JSON.stringify(r) });
    await shot(page, 'last-shot');
    await ownerRuleOk(page, 'last-shot');
  });

  test('every fixture answer with a fact (Offaly, North Dakota, Omicron, Suriname, Maltese): ≤ 2 lines, sheet ≤ 244', async ({ page }) => {
    test.setTimeout(120_000);
    // Reach each question with a correct full shot (not a putt): misses (rough at the tee) keep the ball at 440.
    const out: string[] = [];
    for (const [qi, q] of VERIFIED_MAIN.entries()) {
      const a = q.answers.find((x) => x.fact);
      if (!a) continue;
      await teeOff(page);
      const m = new Model();
      for (let i = 0; i < qi; i++) await stroke(page, m, 'wrong');
      await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', q.id);
      await page.keyboard.type(a.text);
      await page.keyboard.press('Enter');
      await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(qi + 1));
      await expect(tid(page, 'shot-result')).toHaveAttribute('data-correct', 'true');
      await armed(page);
      await page.keyboard.press('Enter');
      const txt = `Last shot: “${a.text}”, ${pctText(a.count!, q.players ?? 1000)} of players. ${a.fact}`;
      const r = await lastShotLayout(page, txt, 36, 244);
      out.push(`${a.text}: ${r.lb.height}px, sheet ${r.sheet.height} top ${r.sheet.y} (sign ${r.sign})`);
    }
    expect(out.length).toBe(5);
    test.info().annotations.push({ type: 'AC92 facts', description: out.join(' | ') });
  });

  test('Rare, auto-dismissed: one line with the reveal\'s pct; error takes the slot; next submit removes it; misses/escapes/timeouts get none', async ({ page }) => {
    await teeOff(page, { clock: true });
    await watchPromptClock(page);
    const m = new Model();
    const rare: Answer = answerOfTier(questionById('m1-roi-counties'), 'rare');
    await submit(page, m, 'rare', false);
    const share = (await tid(page, 'reveal-share').textContent())!;
    const pct = share.replace(' of players gave this answer', '');
    await page.clock.runFor(REVEAL_MS);
    await expect(card(page)).toHaveCount(0);
    const r = await lastShotLayout(page, `Last shot: “${rare.text}”, ${pct} of players.`, 20, 232);
    expect(m.lastShot).toBe(`Last shot: “${rare.text}”, ${pct} of players.`);
    test.info().annotations.push({ type: 'AC92 Rare', description: JSON.stringify(r) });
    // Empty submit → error in the slot, last-shot gone, sheet ≤ 232.
    await page.keyboard.press('Enter');
    await expect(tid(page, 'answer-error')).toHaveText('Type an answer first.');
    await expect(tid(page, 'last-shot')).toHaveCount(0);
    expect((await box(tid(page, 'play-sheet'))).height).toBeLessThanOrEqual(232);
    // Next answer (Uncommon → green): last-shot absent while the next reveal is up; back after its dismissal.
    await submit(page, m, 'uncommon', false);
    await expect(tid(page, 'last-shot')).toHaveCount(0);
    await dismiss(page, m); // asserts the new last-shot text
    // A miss on the green (missed putt): no last-shot after dismissal.
    await submit(page, m, 'wrong', false);
    await expect(tid(page, 'last-shot')).toHaveCount(0);
    await dismiss(page, m);
    await expect(tid(page, 'last-shot')).toHaveCount(0);
    // A timeout: none either.
    await page.clock.runFor(QUESTION_LIMIT_MS);
    m.apply('timeout', '', null);
    await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'true');
    await dismiss(page, m);
    await expect(tid(page, 'last-shot')).toHaveCount(0);
    await ownerRuleOk(page, 'last-shot route');
  });

  test('escape and bunker miss get no last-shot', async ({ page }) => {
    await teeOff(page);
    const m = new Model();
    await stroke(page, m, 'legendary'); // dismiss() asserts the Legendary last-shot
    await stroke(page, m, 'wrong');     // bunker entry: none
    await expect(tid(page, 'last-shot')).toHaveCount(0);
    await stroke(page, m, 'escape');    // escape: none
    await expect(tid(page, 'last-shot')).toHaveCount(0);
    await play(page, m, ['popular']);
    await expect(tid(page, 'last-shot')).toHaveText(m.lastShot!);
  });

  test.describe('motion on', () => {
    test.use({ reducedMotion: 'no-preference' });
    test('last-shot is absent during the next flight and while the next reveal is up', async ({ page }) => {
      await teeOff(page, { clock: true });
      const m = new Model();
      await submit(page, m, 'rare', true);
      await armed(page);
      await page.keyboard.press('Enter');
      await expectLastShot(page, m);
      const { text } = await chooseAnswer(page, 'uncommon');
      await page.keyboard.type(text);
      await page.keyboard.press('Enter');
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
      await expect(tid(page, 'last-shot'), 'absent during the flight').toHaveCount(0);
      for (let i = 0; i < 16; i++) { // M2: shots land at 1500 ms
        await page.clock.runFor(100);
        await expect(tid(page, 'last-shot')).toHaveCount(0);
      }
      await expect(card(page)).toHaveCount(1);
      await expect(tid(page, 'last-shot'), 'absent while the next reveal is up').toHaveCount(0);
    });
  });
});
