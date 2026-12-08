/**
 * M1 v4.1 reveal lifetime and placement (specs/M1.md §7.5): AC80 (auto-dismiss + pause + data-armed, page.clock),
 * AC81 (dismissal by real input events, at 390×844 and 1280×800, motion on and off — the owner's desktop bug, plus
 * the v4.1 text paths: insertText, Ctrl/Cmd+V paste from the input and from Close, CDP keydown 229 + insertText),
 * AC82 (placement away from the ball, no plate cut through).
 *
 * AC81 uses only page.keyboard / page.mouse / CDP Input.* (trusted events; never fill() or dispatchEvent) on real
 * time, and every trigger fires after `reveal-card[data-armed="true"]` (v4.1). A recorder installed with
 * addInitScript listens on window in the capture phase (so before any app listener) and, for every keydown /
 * pointerdown / beforeinput / paste, notes whether the reveal was up at that event and schedules a
 * requestAnimationFrame callback that notes whether it is still up, whether the prompt shows and the timer state.
 * "Dismissed within one frame" means: up at the event, gone in the next frame. The same text paths inside the
 * 300 ms guard are checked under page.clock in v41.spec.ts.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  Model, QUESTION_READY, REVEAL_MS, armed, box, bottom, boxes, checkRevealPlacement, chooseAnswer, cx, cy, dismiss, expectPrompt, intersects,
  shot, stroke, teeOff, tid, type Step,
} from './support';

// ------------------------------------------------------------------------------------------------- recorder
interface Rec { type: string; key: string; target: string; upAtEvent: boolean; upAfterFrame?: boolean; promptAfterFrame?: boolean; timerAfterFrame?: string; t: number }

async function installRecorder(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __rec: Rec[] };
    w.__rec = [];
    const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
    const note = (e: Event) => {
      const el = e.target as HTMLElement | null;
      const r: Rec = {
        type: e.type,
        key: (e as KeyboardEvent).key ?? '',
        target: el?.dataset?.testid ?? el?.tagName ?? '',
        upAtEvent: !!q('reveal-card'),
        t: performance.now(),
      };
      w.__rec.push(r);
      requestAnimationFrame(() => {
        r.upAfterFrame = !!q('reveal-card');
        r.promptAfterFrame = !!q('question-prompt');
        r.timerAfterFrame = (q('question-timer') as HTMLElement | null)?.dataset.timerState ?? 'none';
      });
    };
    for (const t of ['keydown', 'pointerdown', 'compositionstart', 'beforeinput', 'paste']) window.addEventListener(t, note, true);
  });
}
const recs = (page: Page) => page.evaluate(() => (window as unknown as { __rec: Rec[] }).__rec.slice());
const clearRecs = (page: Page) => page.evaluate(() => { (window as unknown as { __rec: Rec[] }).__rec.length = 0; });
const raf2 = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** The event that dismissed the reveal: up at the event, gone by the next frame; prompt + running clock then. */
async function expectDismissedBy(page: Page, label: string, match: (r: Rec) => boolean, timed: boolean) {
  await raf2(page);
  const all = await recs(page);
  const r = all.find((x) => match(x) && x.upAtEvent);
  expect(r, `${label}: a matching event with the reveal up (${JSON.stringify(all)})`).toBeTruthy();
  expect(r!.upAfterFrame, `${label}: reveal gone by the next animation frame (${JSON.stringify(r)})`).toBe(false);
  expect(r!.promptAfterFrame, `${label}: question-prompt shown in that frame`).toBe(true);
  if (timed) expect(r!.timerAfterFrame, `${label}: clock running in that frame`).toBe('running');
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(tid(page, 'question-prompt')).toBeVisible();
  if (timed) await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
}

// ------------------------------------------------------------------------------------------------- AC81
type Ctx = { m: Model; page: Page };

/** Get a fresh non-final reveal: Rare from the tee (hero), then misses (rough at 440 / water), restart before the end. */
async function freshReveal(c: Ctx) {
  const { page } = c;
  if (c.m.strokes >= 7 || c.m.over) {
    await teeOff(page);
    c.m = new Model();
  }
  if ((await tid(page, 'reveal-card').count()) > 0) await dismiss(page, c.m);
  // Clear anything typed by the previous trigger, with the keyboard.
  const v = await tid(page, 'answer-input').inputValue();
  for (let i = 0; i < v.length; i++) await page.keyboard.press('Backspace');
  await expect(tid(page, 'answer-input')).toHaveValue('');
  await expect(tid(page, 'answer-input')).toBeFocused();
  const step: Step = c.m.strokes === 0 ? 'rare' : 'wrong';
  const { text, ans, q } = await chooseAnswer(page, step);
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  c.m.apply(step, text, ans, q.players ?? 1000);
  await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 4000 });
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(c.m.strokes));
  await expect(tid(page, 'reveal-card')).toHaveCount(1);
  await expect(tid(page, 'question-prompt')).toHaveCount(0);
  await expect(tid(page, 'question-ready')).toHaveText(QUESTION_READY);
  await expect(tid(page, 'answer-input')).toBeFocused();
  // v4.1: every trigger below is fired once the 300 ms guard is over.
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-armed', 'true');
  await clearRecs(page);
}

/** A point on the map in the band, on the ball's side, ≥ 20 px from the panel. */
async function mapPointAwayFromPanel(page: Page) {
  const panel = await box(tid(page, 'reveal-card'));
  const header = await box(tid(page, 'play-header'));
  const sheet = await box(tid(page, 'play-sheet'));
  const map = await box(tid(page, 'hole-progress'));
  const anchor = await tid(page, 'reveal-card').getAttribute('data-anchor');
  const y = anchor === 'top' ? (bottom(panel) + sheet.y) / 2 : (bottom(header) + panel.y) / 2;
  const x = map.x + 30; // left scenery lane
  expect(Math.min(Math.abs(y - panel.y), Math.abs(y - bottom(panel))), 'map point ≥ 20 px from the panel').toBeGreaterThanOrEqual(20);
  return { x, y };
}

for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  for (const motion of ['reduce', 'no-preference'] as const) {
    test.describe(`AC81 ${vp.width}×${vp.height}, ${motion === 'reduce' ? 'reduced motion' : 'motion on'}`, () => {
      test.use({ viewport: vp, reducedMotion: motion, permissions: ['clipboard-read', 'clipboard-write'] });

      test('every dismissal path with real mouse, keyboard and CDP input events', async ({ page }) => {
        test.setTimeout(240_000);
        await installRecorder(page);
        await teeOff(page);
        const c: Ctx = { m: new Model(), page };
        const isKey = (k: string) => (r: Rec) => r.type === 'keydown' && r.key === k;
        const isDown = (r: Rec) => r.type === 'pointerdown';
        const results: string[] = [];
        const done = (n: string) => results.push(n);

        // 1. keyboard.press('a') → input value a, focused.
        await freshReveal(c);
        await page.keyboard.press('a');
        await expectDismissedBy(page, '1 key a', isKey('a'), true);
        await expect(tid(page, 'answer-input')).toHaveValue('a');
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('1 key');

        // 2. Click the wordmark (focus elsewhere), then press 'a' → dismissed, input focused with 'a'.
        await freshReveal(c);
        await page.mouse.click(cx(await box(tid(page, 'wordmark'))), cy(await box(tid(page, 'wordmark'))));
        await page.keyboard.press('a');
        await expectDismissedBy(page, '2 wordmark click (+a)', (r) => isDown(r) || isKey('a')(r), true);
        await expect(tid(page, 'answer-input')).toHaveValue('a');
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('2 wordmark+key');

        // 3. Escape.
        await freshReveal(c);
        await page.keyboard.press('Escape');
        await expectDismissedBy(page, '3 Escape', isKey('Escape'), true);
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('3 Escape');

        // 4. Enter → no stroke, no error.
        await freshReveal(c);
        await page.keyboard.press('Enter');
        await expectDismissedBy(page, '4 Enter', isKey('Enter'), true);
        await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(c.m.strokes));
        await expect(tid(page, 'answer-error')).toHaveCount(0);
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('4 Enter');

        // 5. Click Hit → same as Enter.
        await freshReveal(c);
        await tid(page, 'answer-submit').click();
        await expectDismissedBy(page, '5 Hit', isDown, true);
        await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(c.m.strokes));
        await expect(tid(page, 'answer-error')).toHaveCount(0);
        done('5 Hit');

        // 6. Click on the map outside the panel, then type a whole answer: every character reaches the input.
        await freshReveal(c);
        const p = await mapPointAwayFromPanel(page);
        await page.mouse.click(p.x, p.y);
        await expectDismissedBy(page, '6 map click', isDown, true);
        await expect(tid(page, 'answer-input')).toBeFocused();
        await page.keyboard.type('abc');
        await expect(tid(page, 'answer-input')).toHaveValue('abc');
        done('6 map click + type');

        // 7. Click on the input.
        await freshReveal(c);
        await tid(page, 'answer-input').click();
        await expectDismissedBy(page, '7 input click', isDown, true);
        await expect(tid(page, 'answer-input')).toBeFocused();
        await page.keyboard.type('xy');
        await expect(tid(page, 'answer-input')).toHaveValue('xy');
        done('7 input click + type');

        // 8. Shift+Tab to Close (reveal stays, paused), then Tab back into the input → dismissed.
        await freshReveal(c);
        await page.keyboard.press('Shift+Tab');
        await expect(tid(page, 'reveal-dismiss')).toBeFocused();
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-dismiss-paused', 'true');
        await clearRecs(page);
        await page.keyboard.press('Tab');
        await expectDismissedBy(page, '8 Tab into input', isKey('Tab'), true);
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('8 Shift+Tab/Tab');

        // 9. Click Close.
        await freshReveal(c);
        await tid(page, 'reveal-dismiss').click();
        await expectDismissedBy(page, '9 Close', isDown, true);
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('9 Close');

        // (AC91) A click inside the panel (away from Close) now pins it; then typing dismisses and the key goes in.
        await freshReveal(c);
        const panel = await box(tid(page, 'reveal-card'));
        await page.mouse.click(panel.x + panel.width / 2, bottom(panel) - 16);
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-pinned', 'true');
        await expect(tid(page, 'reveal-pinned')).toHaveText('Pinned');
        await page.waitForTimeout(250);
        await expect(tid(page, 'reveal-card'), 'panel click pins, does not dismiss').toHaveCount(1);
        await clearRecs(page);
        await page.keyboard.type('Ke');
        await expectDismissedBy(page, 'pinned panel then type', isKey('K'), true);
        await expect(tid(page, 'answer-input')).toHaveValue('Ke');
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('pin + type');

        // v4.1 item 10: insertText (IME commit / dictation / voice control) with focus in the input.
        await freshReveal(c);
        await page.keyboard.insertText('Kerry');
        await expectDismissedBy(page, '10 insertText', (r) => r.type === 'beforeinput', true);
        await expect(tid(page, 'answer-input')).toHaveValue('Kerry');
        await expect(tid(page, 'answer-input')).toBeFocused();
        expect((await recs(page)).filter((r) => r.type === 'keydown'), '10: insertText fires no keydown').toEqual([]);
        done('10 insertText');

        // v4.1 item 11a: Ctrl/Cmd+V paste with focus in the input.
        await freshReveal(c);
        await page.evaluate(() => navigator.clipboard.writeText('Kerry'));
        await clearRecs(page);
        await page.keyboard.press('ControlOrMeta+V');
        await expectDismissedBy(page, '11a paste in input', (r) => r.type === 'paste', true);
        await expect(tid(page, 'answer-input')).toHaveValue('Kerry');
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('11a paste (input)');

        // v4.1 item 11b: Shift+Tab to Close (focus inside, paused), then Ctrl/Cmd+V → dismissed, value Kerry, input focused.
        await freshReveal(c);
        await page.evaluate(() => navigator.clipboard.writeText('Kerry'));
        await page.keyboard.press('Shift+Tab');
        await expect(tid(page, 'reveal-dismiss')).toBeFocused();
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-dismiss-paused', 'true');
        await clearRecs(page);
        await page.keyboard.press('ControlOrMeta+V');
        await expectDismissedBy(page, '11b paste on Close', (r) => r.type === 'paste', true);
        await expect(tid(page, 'answer-input')).toHaveValue('Kerry');
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('11b paste (Close focused)');

        // v4.1 item 12: Android-style keydown (Unidentified / 229) then insertText, via CDP.
        const cdp = await page.context().newCDPSession(page);
        const android = { type: 'rawKeyDown', key: 'Unidentified', code: '', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 } as const;
        await freshReveal(c);
        await cdp.send('Input.dispatchKeyEvent', android);
        await cdp.send('Input.insertText', { text: 'k' });
        await expectDismissedBy(page, '12 keydown 229 + insertText', (r) => r.type === 'keydown' && r.key === 'Unidentified', true);
        await expect(tid(page, 'answer-input')).toHaveValue('k');
        await expect(tid(page, 'answer-input')).toBeFocused();
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Unidentified', code: '', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
        done('12 keydown 229 + insertText');

        // v4.1 item 12 (keydown alone): dismissed, value empty, input focused.
        await freshReveal(c);
        await cdp.send('Input.dispatchKeyEvent', android);
        await expectDismissedBy(page, '12b keydown 229 alone', (r) => r.type === 'keydown' && r.key === 'Unidentified', true);
        await expect(tid(page, 'answer-input')).toHaveValue('');
        await expect(tid(page, 'answer-input')).toBeFocused();
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Unidentified', code: '', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
        done('12b keydown 229 alone');

        // extra A. Shift+Tab to Close (focus inside the panel), then type → dismissed, the key goes into the input.
        await freshReveal(c);
        await page.keyboard.press('Shift+Tab');
        await expect(tid(page, 'reveal-dismiss')).toBeFocused();
        await clearRecs(page);
        await page.keyboard.type('Ma');
        await expectDismissedBy(page, 'xA focus on Close then type', isKey('M'), true);
        await expect(tid(page, 'answer-input')).toHaveValue('Ma');
        await expect(tid(page, 'answer-input')).toBeFocused();
        done('xA Close focused + type');

        // extra B. Tab from the input to Hit (not the input), then type → dismissed, the key goes into the input.
        await freshReveal(c);
        await page.keyboard.press('Tab');
        const focused = await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset?.testid ?? document.activeElement?.tagName);
        await clearRecs(page);
        await page.keyboard.type('Ne');
        await expectDismissedBy(page, `xB focus on ${focused} then type`, (r) => r.type === 'keydown' && (r.key === 'N' || r.key === 'Tab'), true);
        await expect(tid(page, 'answer-input')).toHaveValue('Ne');
        done(`xB Tab to ${focused} + type`);

        // extra C. Click on header text (non-control), then type a word → every character is in the input.
        await freshReveal(c);
        const hn = await box(tid(page, 'hole-name'));
        await page.mouse.click(hn.x + 10, cy(hn));
        await page.keyboard.type('Dublin');
        await expectDismissedBy(page, 'xC header click then type', (r) => isDown(r) || isKey('D')(r), true);
        await expect(tid(page, 'answer-input')).toHaveValue('Dublin');
        done('xC header click + type');

        // extra D. Backspace alone dismisses (§7.5 trigger 2).
        await freshReveal(c);
        await page.keyboard.press('Backspace');
        await expectDismissedBy(page, 'xD Backspace', isKey('Backspace'), true);
        done('xD Backspace');

        if (vp.width > 480) {
          // extra E. Desktop: a click on the page outside the 480 px play column (still "outside the panel").
          await freshReveal(c);
          const map = await box(tid(page, 'hole-progress'));
          await page.mouse.click(map.x / 2, 400);
          await expectDismissedBy(page, 'xE click outside the column', isDown, true);
          await expect(tid(page, 'answer-input')).toBeFocused();
          await page.keyboard.type('ab');
          await expect(tid(page, 'answer-input')).toHaveValue('ab');
          done('xE outside-column click + type');
        }

        if (motion === 'no-preference') {
          // extra F (AC81 last sentence / AC89). Typing 'a' within 50 ms after landing (motion on): kept at once, reveal gone at +300 ms.
          if (c.m.strokes >= 5) c.m.strokes = 99; // force a fresh round so the extra stroke below is not the last
          await freshReveal(c);
          await dismiss(page, c.m);
          const step: Step = 'wrong';
          const { text, ans, q } = await chooseAnswer(page, step);
          await page.evaluate(() => {
            const w = window as unknown as { __land: number | null };
            w.__land = null;
            const hp = document.querySelector('[data-testid="hole-progress"]') as HTMLElement;
            new MutationObserver(() => { if (hp.dataset.state === 'landed' && w.__land === null) w.__land = performance.now(); })
              .observe(hp, { attributes: true, attributeFilter: ['data-state'] });
          });
          await page.keyboard.type(text);
          await page.keyboard.press('Enter');
          c.m.apply(step, text, ans, q.players ?? 1000);
          await page.waitForFunction(() => (window as unknown as { __land: number | null }).__land !== null, null, { polling: 'raf', timeout: 4000 });
          await clearRecs(page);
          await page.keyboard.press('a');
          const land = await page.evaluate(() => (window as unknown as { __land: number }).__land);
          // v4.1 (AC89): the key lands at once; the reveal stays for the 300 ms guard, then goes; the key is kept.
          await expect(tid(page, 'answer-input')).toHaveValue('a');
          const key = (await recs(page)).find((r) => r.type === 'keydown' && r.key === 'a')!;
          const dt = key.t - land;
          expect(dt, 'keydown within 50 ms of the landing render').toBeLessThanOrEqual(50);
          expect(key.upAtEvent, 'reveal up at the keydown').toBe(true);
          await page.waitForFunction(() => !document.querySelector('[data-testid="reveal-card"]'), null, { polling: 'raf', timeout: 2000 });
          const gone = await page.evaluate(() => performance.now());
          const goneAfter = gone - land;
          expect(goneAfter, 'reveal gone at ≈ +300 ms after landing').toBeGreaterThanOrEqual(299);
          expect(goneAfter, 'reveal gone at ≈ +300 ms after landing (≤ 300 + 2 frames + polling)').toBeLessThanOrEqual(400);
          await expect(tid(page, 'question-prompt')).toBeVisible();
          await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
          await expect(tid(page, 'answer-input')).toHaveValue('a');
          done(`xF key ${Math.round(dt)} ms after landing, reveal gone at +${Math.round(goneAfter)} ms`);
        }
        test.info().annotations.push({ type: 'AC81 triggers passed', description: results.join(' | ') });
      });
    });
  }
}

// ------------------------------------------------------------------------------------------------- AC80
async function watchLanding(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __ev: { land: number | null; batches: { t: number; reveal: boolean; prompt: boolean; timer: string }[] } };
    w.__ev = { land: null, batches: [] };
    const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
    const hp = q('hole-progress') as HTMLElement;
    new MutationObserver(() => {
      if (hp.dataset.state === 'landed' && w.__ev.land === null) w.__ev.land = performance.now();
    }).observe(hp, { attributes: true, attributeFilter: ['data-state'] });
    new MutationObserver(() => {
      w.__ev.batches.push({
        t: performance.now(), reveal: !!q('reveal-card'), prompt: !!q('question-prompt'),
        timer: (q('question-timer') as HTMLElement | null)?.dataset.timerState ?? 'none',
      });
    }).observe(document.body, { subtree: true, childList: true });
  });
}
const ev = (page: Page) => page.evaluate(() => (window as unknown as { __ev: { land: number | null; batches: { t: number; reveal: boolean; prompt: boolean; timer: string }[] } }).__ev);
const now = (page: Page) => page.evaluate(() => performance.now());

/** Birdie stroke 1 (Rare, hero) with page.clock; returns ms elapsed since the landing render. */
async function rareStroke(page: Page, motionOn: boolean) {
  await watchLanding(page);
  const { text } = await chooseAnswer(page, 'rare');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  if (motionOn) {
    for (let i = 0; i < 40 && (await ev(page)).land === null; i++) await page.clock.runFor(50);
  }
  const e = await ev(page);
  expect(e.land, 'landed').not.toBeNull();
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-size', 'hero');
  return (await now(page)) - e.land!;
}

for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  for (const motion of ['reduce', 'no-preference'] as const) {
    test.describe(`AC80 ${vp.width}×${vp.height}, ${motion === 'reduce' ? 'reduced motion' : 'motion on'} (page.clock)`, () => {
      test.use({ viewport: vp, reducedMotion: motion });
      const motionOn = motion === 'no-preference';

      test('auto-dismiss at exactly 6000 ms; prompt and clock in the same frame', async ({ page }) => {
        await teeOff(page, { clock: true });
        const since = await rareStroke(page, motionOn);
        const msg = await tid(page, 'shot-result').textContent();
        // v4.1: data-armed false at +299 ms, true at +300 ms.
        await page.clock.runFor(299 - since);
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-armed', 'false');
        await page.clock.runFor(1);
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-armed', 'true');
        await page.clock.runFor(REVEAL_MS - 1 - 300);
        await expect(tid(page, 'reveal-card'), 'present at +5999').toHaveCount(1);
        await expect(tid(page, 'question-prompt')).toHaveCount(0);
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'paused');
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '20');
        if (motionOn && vp.width === 390) await shot(page, 'reveal-fading');
        const before = (await ev(page)).batches.length;
        await page.clock.runFor(1);
        await expect(tid(page, 'reveal-card'), 'absent at +6000').toHaveCount(0);
        await expect(tid(page, 'shot-result')).toHaveText(msg!);
        await expect(tid(page, 'answer-input')).toBeFocused();
        await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-us-states-mno');
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '20');
        // Same frame: the first DOM batch without the reveal already has the prompt and a running clock.
        const after = (await ev(page)).batches.slice(before);
        const firstGone = after.find((b) => !b.reveal);
        expect(firstGone, `batches ${JSON.stringify(after)}`).toBeTruthy();
        expect(firstGone!.prompt, 'prompt in the same render as the reveal removal').toBe(true);
        expect(firstGone!.timer).toBe('running');
        // And the clock really runs from there.
        await page.clock.runFor(1000);
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '19');
        if (!motionOn && vp.width === 390) await shot(page, 'reveal-auto-dismissed');
      });

      test('hover pauses; leaving resumes with the remaining time (≥ 2000)', async ({ page }) => {
        await teeOff(page, { clock: true });
        const since = await rareStroke(page, motionOn);
        await page.clock.runFor(1000 - since);
        const panel = await box(tid(page, 'reveal-card'));
        await page.mouse.move(cx(panel), cy(panel));
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-dismiss-paused', 'true');
        await page.clock.runFor(10_000);
        await expect(tid(page, 'reveal-card'), 'still up after 10 s of hover').toHaveCount(1);
        await expect(tid(page, 'question-prompt'), 'prompt still hidden while paused').toHaveCount(0);
        await page.mouse.move(20, 300);
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-dismiss-paused', 'false');
        await page.clock.runFor(4999);
        await expect(tid(page, 'reveal-card'), 'present at +4999 after leaving').toHaveCount(1);
        await page.clock.runFor(1);
        await expect(tid(page, 'reveal-card'), 'absent at +5000 after leaving').toHaveCount(0);
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
      });

      test('hover late resumes with the 2000 ms minimum', async ({ page }) => {
        await teeOff(page, { clock: true });
        const since = await rareStroke(page, motionOn);
        await page.clock.runFor(5000 - since);
        const panel = await box(tid(page, 'reveal-card'));
        await page.mouse.move(cx(panel), cy(panel));
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-dismiss-paused', 'true');
        await page.clock.runFor(3000);
        await page.mouse.move(20, 300);
        await page.clock.runFor(1999);
        await expect(tid(page, 'reveal-card'), 'present at +1999 (1000 left → 2000 minimum)').toHaveCount(1);
        await page.clock.runFor(1);
        await expect(tid(page, 'reveal-card')).toHaveCount(0);
      });

      test('focus inside (Shift+Tab to Close) pauses; Tab back into the input dismisses at once', async ({ page }) => {
        await teeOff(page, { clock: true });
        await rareStroke(page, motionOn);
        await page.keyboard.press('Shift+Tab');
        await expect(tid(page, 'reveal-dismiss')).toBeFocused();
        await expect(tid(page, 'reveal-card')).toHaveAttribute('data-dismiss-paused', 'true');
        await page.clock.runFor(10_000);
        await expect(tid(page, 'reveal-card'), 'still up after 10 s with focus inside').toHaveCount(1);
        await page.keyboard.press('Tab');
        await expect(tid(page, 'reveal-card')).toHaveCount(0);
        await expect(tid(page, 'answer-input')).toBeFocused();
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '20');
      });
    });
  }
}

// ------------------------------------------------------------------------------------------------- AC82
for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test.describe(`AC82 placement ${vp.width}×${vp.height}`, () => {
    test.use({ viewport: vp });

    const place = async (page: Page, label: string) => {
      await checkRevealPlacement(page, label);
      const panel = await box(tid(page, 'reveal-card'));
      const hidden = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="hazard-label"]')]
          .filter((e) => getComputedStyle(e).visibility === 'hidden').map((e) => (e as HTMLElement).dataset.band));
      // Any plate the panel (± 8 px) would cut is hidden; every visible plate is clear of the panel.
      for (const p of await boxes(page, 'hazard-label')) {
        const zone = { x: -1e4, y: panel.y - 8, width: 2e4, height: panel.height + 16 };
        const band = p.label.replace(/^hazard-label\[\d+\]/, '');
        if (intersects(p.b, zone)) expect(hidden, `${label}: plate ${band} in the panel's y-range is hidden`).toContain(band);
      }
      const anchor = await tid(page, 'reveal-card').getAttribute('data-anchor');
      const ball = await box(tid(page, 'ball-marker'));
      test.info().annotations.push({ type: `AC82 ${vp.width} ${label}`, description: JSON.stringify({ anchor, ballY: cy(ball), panel, hidden }) });
      if (vp.width === 1280 && label === 'birdie stroke 1') await shot(page, 'desktop-reveal-placement');
      await armed(page);
      await page.keyboard.press('Enter');
      await expect(tid(page, 'reveal-card')).toHaveCount(0);
      for (const l of await tid(page, 'hazard-label').all()) {
        expect(await l.evaluate((e) => getComputedStyle(e).visibility), `${label}: plates visible again after dismissal`).toBe('visible');
      }
    };
    const run = async (page: Page, steps: Step[], label: string) => {
      await teeOff(page);
      const m = new Model();
      for (let i = 0; i < steps.length; i++) {
        await stroke(page, m, steps[i], { keep: true });
        if (i < steps.length - 1) await dismiss(page, m);
      }
      await place(page, label);
      await expectPrompt(page, m);
    };

    test('birdie stroke 1 (r 202, hero)', async ({ page }) => { await run(page, ['rare'], 'birdie stroke 1'); });
    test('par stroke 1 (Dublin, r 356, card)', async ({ page }) => { await run(page, ['popular'], 'par stroke 1'); });
    test('par stroke 2 (r 118, Rare, hero)', async ({ page }) => { await run(page, ['popular', 'rare'], 'par stroke 2'); });
    test('bogey stroke 1 (Legendary, r 160, hero)', async ({ page }) => { await run(page, ['legendary'], 'bogey stroke 1'); });
    test('bogey stroke 2 (bunker miss at 160, card)', async ({ page }) => { await run(page, ['legendary', 'wrong'], 'bogey stroke 2'); });
    test('rough miss at the tee (r 440, card)', async ({ page }) => { await run(page, ['wrong'], 'rough miss'); });
  });
}
