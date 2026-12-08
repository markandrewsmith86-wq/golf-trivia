/**
 * M1 v4.1 question timer (specs/M1.md §3.6, §7.1, §7.9): AC74, 75, 76, 77, 78, 83, plus the owner's rules:
 * the prompt is never visible unless its clock is running, and a hidden tab keeps the clock running.
 * Every test here installs page.clock before page.goto (support.teeOff({ clock: true }) also pauses it, so time
 * moves only with runFor). Answers are read from the fixture by tier, never hard-coded.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  Model, QUESTION_LIMIT_MS, QUESTION_READY, REVEAL_GUARD_MS, REVEAL_MS, answerOfTier, armed, box, chooseAnswer, cy, dismiss, expectPrompt, play,
  promptClockReport, questionById, right, shot, stroke, teeOff, tid, watchPromptClock, type Step,
} from './support';

const RGB = { mint: 'rgb(134, 214, 180)', lamp: 'rgb(232, 169, 58)', error: 'rgb(255, 156, 138)' };
const arcColour = (page: Page) => tid(page, 'timer-arc').evaluate((el) => getComputedStyle(el).stroke);
const timer = (page: Page) => tid(page, 'question-timer');

async function expectTimer(page: Page, state: string, left: number, warning: string | null) {
  await expect(timer(page)).toHaveAttribute('data-timer-state', state);
  await expect(timer(page)).toHaveAttribute('data-time-left', String(left));
  await expect(timer(page)).toHaveAttribute('data-time-limit', '20');
  await expect(tid(page, 'timer-label')).toHaveText(String(left));
  if (warning) await expect(timer(page)).toHaveAttribute('data-warning', warning);
  else expect(await timer(page).getAttribute('data-warning')).toBeNull();
}

/** Observe timer-announce text changes and shot-result mutations from now on. */
async function observeAnnouncer(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __ann: string[]; __sr: number };
    w.__ann = [];
    w.__sr = 0;
    const a = document.querySelector('[data-testid="timer-announce"]')!;
    new MutationObserver(() => w.__ann.push(a.textContent ?? '')).observe(a, { childList: true, characterData: true, subtree: true });
    const s = document.querySelector('[data-testid="shot-result"]')!;
    new MutationObserver(() => { w.__sr++; }).observe(s, { childList: true, characterData: true, subtree: true, attributes: true });
  });
}
const announced = (page: Page) => page.evaluate(() => (window as unknown as { __ann: string[] }).__ann.slice());
const srMutations = (page: Page) => page.evaluate(() => (window as unknown as { __sr: number }).__sr);

test('AC74: timer UI — ring between input and Hit, warnings at 10 s and 5 s, two polite announcements only', async ({ page }) => {
  await teeOff(page, { clock: true });
  const input = await box(tid(page, 'answer-input'));
  const ring = await box(timer(page));
  const hit = await box(tid(page, 'answer-submit'));
  expect(Math.abs(cy(ring) - cy(input)), 'ring and input centres').toBeLessThanOrEqual(2);
  expect(Math.abs(cy(ring) - cy(hit)), 'ring and Hit centres').toBeLessThanOrEqual(2);
  expect(ring.x, 'ring left > input right').toBeGreaterThan(right(input));
  expect(right(ring), 'ring right < Hit left').toBeLessThan(hit.x);
  expect(ring.width).toBeGreaterThanOrEqual(44);
  expect(ring.height).toBeGreaterThanOrEqual(44);
  test.info().annotations.push({ type: 'AC74 input row', description: JSON.stringify({ input, ring, hit }) });
  await expectTimer(page, 'running', 20, null);
  await expect(tid(page, 'timer-label')).toHaveAttribute('aria-hidden', 'true');
  const desc = await tid(page, 'answer-input').evaluate((el) =>
    (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? '').join(' '));
  expect(desc).toContain('20 seconds per question.');
  const ann = tid(page, 'timer-announce');
  await expect(ann).toHaveAttribute('role', 'status');
  await expect(ann).toHaveAttribute('aria-live', 'polite');
  await expect(ann).toHaveText('');
  expect(await arcColour(page)).toBe(RGB.mint);
  await shot(page, 'timer-running');
  await observeAnnouncer(page);

  await page.clock.runFor(9999);
  await expectTimer(page, 'running', 11, null);
  await expect(tid(page, 'timer-warning')).toHaveCount(0);
  await expect(ann).toHaveText('');
  expect(await arcColour(page)).toBe(RGB.mint);

  await page.clock.runFor(1);
  await expectTimer(page, 'warning', 10, '10');
  await expect(tid(page, 'timer-warning')).toHaveText('10 s left');
  await expect(ann).toHaveText('Shot 1: 10 seconds left.');
  expect(await arcColour(page), 'arc lamp at 10 s').toBe(RGB.lamp);
  expect(await tid(page, 'timer-warning').evaluate((el) => getComputedStyle(el).color)).toBe(RGB.lamp);
  await shot(page, 'timer-10');

  await page.clock.runFor(5000);
  await expectTimer(page, 'warning', 5, '5');
  await expect(tid(page, 'timer-warning')).toHaveText('5 s left');
  await expect(ann).toHaveText('Shot 1: 5 seconds left.');
  expect(await arcColour(page), 'arc error at 5 s').toBe(RGB.error);
  expect(await tid(page, 'timer-warning').evaluate((el) => getComputedStyle(el).color)).toBe(RGB.error);
  const kickerRow = tid(page, 'question-kicker').locator('..');
  expect((await box(kickerRow)).height, 'kicker row one line at 5 s').toBeLessThanOrEqual(20);
  await shot(page, 'timer-5');

  await page.clock.runFor(4999);
  await expectTimer(page, 'warning', 1, '5');
  const a = await announced(page);
  expect(a.filter((t) => t.trim() !== ''), `announcements 0–19999 ms: ${JSON.stringify(a)}`).toEqual([
    'Shot 1: 10 seconds left.', 'Shot 1: 5 seconds left.',
  ]);
  expect(await srMutations(page), 'shot-result untouched 0–19999 ms').toBe(0);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '0');
});

test('AC74: kicker row is one line in the bunker at 5 s (Bunker escape · Escape attempt 1 of 2 · 5 s left)', async ({ page }) => {
  await teeOff(page, { clock: true });
  const m = new Model();
  await play(page, m, ['legendary', 'wrong']);
  await observeAnnouncer(page);
  await page.clock.runFor(15_000);
  await expect(tid(page, 'question-kicker')).toHaveText('Bunker escape');
  await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
  await expect(tid(page, 'timer-warning')).toHaveText('5 s left');
  const row = tid(page, 'question-kicker').locator('..');
  const h = (await box(row)).height;
  expect(h, 'bunker kicker row height').toBeLessThanOrEqual(20);
  await expect(tid(page, 'timer-announce')).toHaveText('Shot 3: 5 seconds left.');
  expect((await announced(page)).filter((t) => t)).toEqual(['Shot 3: 10 seconds left.', 'Shot 3: 5 seconds left.']);
  await shot(page, 'timer-5-bunker');
});

test('AC75: timeout at the tee discards typed text; boundary 19 999 / 20 000 ms', async ({ page }) => {
  await teeOff(page, { clock: true });
  await page.keyboard.type('Dub');
  await page.clock.runFor(QUESTION_LIMIT_MS);
  const sr = tid(page, 'shot-result');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await expect(sr).toHaveAttribute('data-tier', 'miss');
  await expect(sr).toHaveAttribute('data-correct', 'false');
  await expect(sr).toHaveAttribute('data-timeout', 'true');
  await expect(sr).toHaveText("Stroke 1: Time's up. In the rough: next shot at 70%. 440 yds to pin.");
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'rough');
  await expect(tid(page, 'reveal-title')).toHaveText("Time's up");
  await expect(tid(page, 'reveal-hazard')).toHaveText('Gorse rough: next shot at 70%');
  await expect(tid(page, 'reveal-answer')).toHaveCount(0);
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-timeout', 'true');
  await expect(tid(page, 'answer-input')).toHaveValue('');
  expect(await page.evaluate(() => document.body.innerText)).not.toContain('Dub');
  expect(await page.content()).not.toContain('Dub');
  await expect(tid(page, 'timer-warning')).toHaveCount(0);
  await shot(page, 'reveal-timeout-tee');

  // Boundary (v4.1 wording): type Mayo (not submitted), runFor(19999), Enter → a rare stroke, not a timeout.
  const rare = answerOfTier(questionById('m1-roi-counties'), 'rare').text;
  expect(rare).toBe('Mayo');
  await teeOff(page, { clock: true });
  await page.keyboard.type(rare);
  await page.clock.runFor(QUESTION_LIMIT_MS - 1);
  await expectTimer(page, 'warning', 1, '5');
  await page.keyboard.press('Enter');
  await expect(sr).toHaveAttribute('data-tier', 'rare');
  await expect(sr).toHaveAttribute('data-timeout', 'false');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');

  // Type Mayo, runFor(20000): the timeout has fired (input discarded); Enter at once does nothing (guard);
  // after runFor(300), Enter only dismisses the timeout's reveal. Exactly one stroke, the timeout.
  await teeOff(page, { clock: true });
  await page.keyboard.type(rare);
  await page.clock.runFor(QUESTION_LIMIT_MS);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await expect(sr).toHaveAttribute('data-timeout', 'true');
  await expect(sr).toHaveText("Stroke 1: Time's up. In the rough: next shot at 70%. 440 yds to pin.");
  await expect(tid(page, 'answer-input')).toHaveValue('');
  expect(await page.evaluate(() => document.body.innerText)).not.toContain(rare);
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-armed', 'false');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'reveal-card'), 'Enter inside the guard does nothing').toHaveCount(1);
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-armed', 'false');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await expect(tid(page, 'answer-error')).toHaveCount(0);
  await page.clock.runFor(REVEAL_GUARD_MS);
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-armed', 'true');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await expect(tid(page, 'answer-error')).toHaveCount(0);
  await expect(sr).toHaveAttribute('data-timeout', 'true');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-us-states-mno');
  await expectTimer(page, 'running', 20, null);
});

test.describe('AC76: timeouts in every band, on the green, in the bunker, and to pickup', () => {
  const run = async (page: Page, steps: Step[]) => {
    await teeOff(page, { clock: true });
    const m = new Model();
    for (const s of steps) await stroke(page, m, s, { keep: true });
    return m;
  };

  test('rough (tee)', async ({ page }) => {
    const m = await run(page, ['timeout']);
    expect(m.message).toBe("Stroke 1: Time's up. In the rough: next shot at 70%. 440 yds to pin.");
  });

  test('water: Uncommon, dismiss, timeout', async ({ page }) => {
    await run(page, ['uncommon', 'timeout']);
    await expect(tid(page, 'shot-result')).toHaveText("Stroke 2: Time's up. In the water: 1 penalty stroke, ball dropped. 258 yds to pin.");
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '3');
    await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '1');
    await expect(tid(page, 'reveal-hazard')).toHaveText('Heron Creek: +1 penalty stroke');
  });

  test('bunker: Legendary, timeout (entry), timeout (attempt 1 → 2), timeout (dropped out)', async ({ page }) => {
    await teeOff(page, { clock: true });
    const m = new Model();
    await stroke(page, m, 'legendary');
    await stroke(page, m, 'timeout', { keep: true });
    await expect(tid(page, 'shot-result')).toHaveText("Stroke 2: Time's up. In the bunker: answer the escape question. 160 yds to pin.");
    await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
    await shot(page, 'reveal-timeout-bunker');
    await stroke(page, m, 'timeout', { keep: true });
    await expect(tid(page, 'shot-result')).toHaveText("Stroke 3: Time's up. Still in the bunker. One more escape attempt.");
    await expect(tid(page, 'shot-result')).toHaveAttribute('data-tier', 'escape');
    await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'true');
    await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 2 of 2');
    await expect(tid(page, 'reveal-hazard')).toHaveText('Still in the bunker');
    await stroke(page, m, 'timeout', { keep: true });
    await expect(tid(page, 'shot-result')).toHaveText("Stroke 4: Time's up. Ball dropped out of the bunker. 160 yds to pin, Fairway.");
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '4');
    await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', '0');
    await expect(tid(page, 'bunker-attempt')).toHaveCount(0);
    await expect(tid(page, 'reveal-hazard')).toHaveText('Dropped out of the bunker');
    await dismiss(page, m);
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', 'main');
  });

  test('green: Rare, Uncommon, timeout (missed putt), then Popular holes out → Par, 3 of 4, 1 timeout', async ({ page }) => {
    await teeOff(page, { clock: true });
    const m = new Model();
    await play(page, m, ['rare', 'uncommon']);
    await stroke(page, m, 'timeout', { keep: true });
    await expect(tid(page, 'shot-result')).toHaveText("Stroke 3: Time's up. Missed putt. 20 yds to pin.");
    await expect(tid(page, 'reveal-hazard')).toHaveText('Missed putt');
    await expect(tid(page, 'lie')).toHaveText('Green');
    await stroke(page, m, 'popular');
    await expect(tid(page, 'shot-result')).toHaveText('Stroke 4: Popular answer. Holed out in 4.');
    await expect(tid(page, 'result-label')).toHaveText('Par (E)');
    await expect(tid(page, 'answer-tally')).toHaveText('3 of 4 correct · 1 timed out');
    await expect(tid(page, 'hole-result')).toHaveAttribute('data-timeouts', '1');
  });

  test('pickup: 9 timeouts from the tee', async ({ page }) => {
    await teeOff(page, { clock: true });
    const m = new Model();
    const ids: string[] = [];
    for (let i = 0; i < 9; i++) {
      ids.push((await tid(page, 'question-prompt').getAttribute('data-question-id'))!);
      await stroke(page, m, 'timeout');
    }
    await expect(tid(page, 'hole-result')).toHaveAttribute('data-picked-up', 'true');
    await expect(tid(page, 'answer-tally')).toHaveText('0 of 9 correct · 9 timed out');
    await expect(tid(page, 'hole-result')).toHaveAttribute('data-timeouts', '9');
    await expect(tid(page, 'shot-result')).toHaveText(/ Picked up after 9 strokes\.$/);
    await expect(tid(page, 'question-timer')).toHaveCount(0);
    // At hole end the clock does not run: more time changes nothing.
    await page.clock.runFor(60_000);
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '9');
    test.info().annotations.push({ type: 'served', description: ids.join(',') });
  });

  test.describe('motion on', () => {
    test.use({ reducedMotion: 'no-preference' });
    test('water timeout with motion on: expired during the miss effect, then the Time\'s up reveal', async ({ page }) => {
      await teeOff(page, { clock: true });
      const m = new Model();
      await stroke(page, m, 'uncommon');
      await page.clock.runFor(QUESTION_LIMIT_MS);
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-anim-kind', 'miss-water');
      await expect(timer(page)).toHaveAttribute('data-timer-state', 'expired');
      await expect(timer(page)).toHaveAttribute('data-time-left', '0');
      await expect(tid(page, 'timer-warning')).toHaveCount(0);
      await page.clock.runFor(1000);
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
      await expect(tid(page, 'reveal-title')).toHaveText("Time's up");
      await expect(tid(page, 'shot-result')).toHaveText("Stroke 2: Time's up. In the water: 1 penalty stroke, ball dropped. 258 yds to pin.");
      await expect(timer(page)).toHaveAttribute('data-timer-state', 'paused');
      await expect(timer(page)).toHaveAttribute('data-time-left', '20');
    });
  });
});

for (const motion of ['no-preference', 'reduce'] as const) {
  test.describe(`AC77 ${motion === 'reduce' ? 'reduced motion' : 'motion on'}`, () => {
    test.use({ reducedMotion: motion });
    test('the clock never runs in flight or during a reveal', async ({ page }) => {
      await teeOff(page, { clock: true });
      await page.evaluate(() => {
        const w = window as unknown as { __land: number | null };
        w.__land = null;
        const hp = document.querySelector('[data-testid="hole-progress"]') as HTMLElement;
        new MutationObserver(() => { if (hp.dataset.state === 'landed' && w.__land === null) w.__land = performance.now(); })
          .observe(hp, { attributes: true, attributeFilter: ['data-state'] });
      });
      await page.clock.runFor(5000);
      await expectTimer(page, 'running', 15, null);
      await page.keyboard.type(answerOfTier(questionById('m1-roi-counties'), 'rare').text);
      await page.keyboard.press('Enter');
      const samples: string[] = [];
      if (motion === 'no-preference') {
        await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
        for (let i = 0; i < 30; i++) {
          const st = await tid(page, 'hole-progress').getAttribute('data-state');
          if (st === 'landed') break;
          samples.push(`${await timer(page).getAttribute('data-timer-state')}:${await timer(page).getAttribute('data-time-left')}`);
          await page.clock.runFor(100);
        }
        expect(samples.length, 'flight samples').toBeGreaterThanOrEqual(12);
        for (const s of samples) expect(s, `flight sample ${samples.join(' ')}`).toBe('paused:15');
      }
      await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed');
      const since = (await page.evaluate(() => performance.now())) - (await page.evaluate(() => (window as unknown as { __land: number }).__land));
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await expect(tid(page, 'question-prompt')).toHaveCount(0);
      await expect(tid(page, 'question-ready')).toHaveText(QUESTION_READY);
      await expect(tid(page, 'question-kicker')).toHaveText('Shot 2');
      await expectTimer(page, 'paused', 20, null);
      await page.clock.runFor(REVEAL_MS - 1 - since);
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await expectTimer(page, 'paused', 20, null);
      await expect(tid(page, 'question-prompt')).toHaveCount(0);
      await page.clock.runFor(1);
      await expect(tid(page, 'reveal-card')).toHaveCount(0);
      await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-us-states-mno');
      await expectTimer(page, 'running', 20, null);
      await page.clock.runFor(1000);
      await expectTimer(page, 'running', 19, null);
      test.info().annotations.push({ type: 'AC77 flight samples', description: samples.join(' ') });
    });
  });
}

test('AC78: empty submit keeps the clock running', async ({ page }) => {
  await teeOff(page, { clock: true });
  await page.clock.runFor(3000);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-error')).toHaveText('Type an answer first.');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '0');
  await expectTimer(page, 'running', 17, null);
  await page.clock.runFor(1000);
  await expectTimer(page, 'running', 16, null);
  await expect(tid(page, 'answer-error')).toHaveText('Type an answer first.');
});

test.describe('AC83: Timer setting on the start screen; an untimed round', () => {
  test('toggle On/Off; untimed play, routes, result, Play again keeps it; timed result for contrast', async ({ page }) => {
    await page.goto('/?weather=calm&debug=scene');
    const tog = tid(page, 'timer-toggle');
    await expect(tog).toHaveText('Timer: On');
    await expect(tog).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'timer-note')).toHaveText('20 seconds a question. Run out of time and it counts as a miss.');
    await tog.click();
    await expect(tog).toHaveText('Timer: Off');
    await expect(tog).toHaveAttribute('aria-pressed', 'false');
    await expect(tid(page, 'timer-note')).toHaveText('Timer off: an untimed round, not entered on the global leaderboard.');
    await shot(page, 'start-timer-off');
    await tog.click();
    await expect(tog).toHaveText('Timer: On');
    await expect(tog).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'timer-note')).toHaveText('20 seconds a question. Run out of time and it counts as a miss.');

    await teeOff(page, { clock: true, timer: false });
    await expect(tid(page, 'play-screen')).toHaveAttribute('data-timed', 'false');
    for (const id of ['question-timer', 'timer-warning', 'timer-announce', 'timer-desc', 'timer-toggle']) {
      await expect(tid(page, id), `${id} absent in an untimed round`).toHaveCount(0);
    }
    await expect(tid(page, 'untimed-tag')).toHaveText('Untimed');
    await shot(page, 'untimed-play');
    await page.clock.runFor(120_000);
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '0');
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-roi-counties');
    const m = new Model(false);
    await play(page, m, ['rare', 'uncommon', 'popular']);
    const hr = tid(page, 'hole-result');
    await expect(hr).toHaveAttribute('data-timed', 'false');
    await expect(hr).toHaveAttribute('data-timeouts', '0');
    // v4.1: result-unranked replaces the percentile and sample note; result-timed-note is gone.
    await expect(tid(page, 'result-unranked')).toHaveText('Untimed round · not ranked');
    for (const id of ['result-percentile', 'result-sample-note', 'result-timed-note']) await expect(tid(page, id), `${id} absent (untimed)`).toHaveCount(0);
    expect((await box(tid(page, 'result-unranked'))).height, 'result-unranked one line').toBeLessThanOrEqual(20);
    await expect(tid(page, 'timer-toggle')).toHaveCount(0);
    await shot(page, 'untimed-result');
    await tid(page, 'play-again').click();
    await expect(tid(page, 'play-screen')).toHaveAttribute('data-timed', 'false');
    await expect(tid(page, 'question-timer')).toHaveCount(0);
    await expect(tid(page, 'untimed-tag')).toHaveText('Untimed');
    await expect(tid(page, 'timer-toggle')).toHaveCount(0);

    // A timed round's result: data-timed true and no note.
    await teeOff(page, { clock: true });
    await play(page, new Model(), ['rare', 'uncommon', 'popular']);
    await expect(tid(page, 'hole-result')).toHaveAttribute('data-timed', 'true');
    await expect(tid(page, 'result-timed-note')).toHaveCount(0);
    await expect(tid(page, 'result-percentile')).toHaveText('Better than 94% of players');
    await expect(tid(page, 'result-unranked')).toHaveCount(0);
  });
});

for (const motion of ['reduce', 'no-preference'] as const) {
  test.describe(`owner rule: no prompt without a running clock (${motion === 'reduce' ? 'reduced motion' : 'motion on'})`, () => {
    test.use({ reducedMotion: motion });
    test('Tee off, reveal, Enter, auto-dismiss, flight, timeout, Play again', async ({ page }) => {
      await teeOff(page, { clock: true });
      await watchPromptClock(page);
      const m = new Model();
      const check = async (label: string) => {
        if ((await tid(page, 'question-prompt').count()) > 0) {
          await expect(timer(page), `${label}: prompt shown → clock running`).toHaveAttribute('data-timer-state', /^(running|warning)$/);
        }
        const r = await promptClockReport(page);
        expect(r.bad, label).toEqual([]);
      };
      await check('Tee off');
      await expectTimer(page, 'running', 20, null);
      // Stroke → reveal up (prompt hidden), then Enter.
      await stroke(page, m, 'rare', { keep: true });
      await check('reveal up');
      await dismiss(page, m);
      await check('after Enter dismiss');
      // Stroke → auto-dismiss.
      await page.keyboard.type((await chooseAnswer(page, 'wrong')).text);
      await page.keyboard.press('Enter');
      m.apply('wrong', 'xyzzy', null);
      if (motion === 'no-preference') await page.clock.runFor(1000);
      await expect(tid(page, 'reveal-card')).toHaveCount(1);
      await check('after a flight / miss effect (reveal up)');
      await page.clock.runFor(REVEAL_MS);
      await expect(tid(page, 'reveal-card')).toHaveCount(0);
      await expectPrompt(page, m);
      await check('after auto-dismiss');
      // Timeout → reveal → dismiss by typing.
      await stroke(page, m, 'timeout', { keep: true });
      await check('after a timeout');
      // v4.1: a key inside the 300 ms guard lands in the input at once; the reveal goes when the guard ends.
      await page.keyboard.press('a');
      await expect(tid(page, 'answer-input')).toHaveValue('a');
      await check('typed inside the guard (reveal still up)');
      await page.clock.runFor(REVEAL_GUARD_MS);
      await expect(tid(page, 'question-prompt')).toBeVisible();
      await expect(tid(page, 'answer-input')).toHaveValue('a');
      await check('after typing dismiss');
      await page.keyboard.press('Backspace');
      // Finish quickly and Play again.
      while (!m.over) await stroke(page, m, m.lie === 'bunker' ? 'escape' : 'legendary');
      await check('hole over');
      await page.keyboard.press('Enter');
      await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-roi-counties');
      await check('after Play again');
      await expectTimer(page, 'running', 20, null);
      const r = await promptClockReport(page);
      test.info().annotations.push({ type: 'prompt/clock monitor', description: JSON.stringify({ samples: r.samples, inFlight: r.inFlight }) });
    });
  });
}

test('a hidden tab keeps the clock running (visibility emulated: headless Chromium tabs never report hidden)', async ({ page }) => {
  await teeOff(page, { clock: true });
  const setHidden = (hidden: boolean) => page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await page.clock.runFor(2000);
  await setHidden(true);
  await page.clock.runFor(8000);
  await expectTimer(page, 'warning', 10, '10');
  await page.clock.runFor(10_000);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'true');
  await setHidden(false);
  await expect(tid(page, 'reveal-title')).toHaveText("Time's up");
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
  // Second case: timers throttled while hidden (time jumps without firing intermediate timers), then the tab returns.
  await armed(page);
  await page.keyboard.press('Enter');
  await expectTimer(page, 'running', 20, null);
  await setHidden(true);
  await page.clock.fastForward(25_000);
  await setHidden(false);
  await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'true');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '2');
});
