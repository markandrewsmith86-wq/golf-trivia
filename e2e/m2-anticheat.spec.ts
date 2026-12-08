/**
 * M2 §4 / §8 E: anti-cheat (AC40–AC42). From the submit until the render that shows it, the next question is not
 * in the page, the DOM, the title or the accessibility tree; it appears in one render with its clock at 20.
 */
import { test, expect, type Page } from '@playwright/test';
import { questionById, tid, type Step } from './support';
import { BIRDIE, BOGEY, PAR, ROUTE_72, SIZES, dismissReveal, land, open, start, submit } from './m2-support';

const norm = (s: string) => ` ${s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** The questions a route shows, in order (discovered by playing it once with reduced motion). */
async function discover(page: Page, weather: string, steps: Step[]): Promise<string[]> {
  await start(page, { weather });
  const ids: string[] = [];
  for (const s of steps) {
    await dismissReveal(page);
    if ((await tid(page, 'hole-result').count()) > 0) break;
    ids.push((await tid(page, 'question-prompt').getAttribute('data-question-id'))!);
    await submit(page, s);
    await land(page);
  }
  return ids;
}

/** Install the per-frame + per-mutation checker for the next question. */
async function arm(page: Page, nextId: string) {
  const q = questionById(nextId);
  const terms = [q.prompt, q.id, ...q.answers.flatMap((a) => [a.text, ...a.aliases])];
  await page.evaluate(({ terms, nextId, prompt }) => {
    const norm = (s: string) => ` ${s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
    const snap = () => norm(document.documentElement.outerHTML + ' ' + document.title);
    const before = snap();
    // Exempt: a string already legitimately in the DOM before the submit (§4). The id and prompt never are.
    const watch = terms.map(norm).filter((t, i) => i < 2 || !before.includes(t));
    const st = { bad: [] as string[], samples: 0, done: false, firstFrame: null as null | { reveal: boolean; timer: string | null; left: string | null } };
    (window as unknown as { __ac: typeof st }).__ac = st;
    const check = (src: string) => {
      if (st.done) return;
      const p = document.querySelector(`[data-testid="question-prompt"][data-question-id="${nextId}"]`);
      if (p) {
        st.done = true;
        const t = document.querySelector('[data-testid="question-timer"]') as HTMLElement | null;
        st.firstFrame = { reveal: !!document.querySelector('[data-testid="reveal-card"]'), timer: t?.dataset.timerState ?? null, left: t?.dataset.timeLeft ?? null };
        return;
      }
      st.samples++;
      const s = snap();
      for (const w of watch) if (s.includes(w)) st.bad.push(`${src}: "${w.trim()}"`);
      if (document.body.innerText.includes(prompt)) st.bad.push(`${src}: prompt visible`);
    };
    new MutationObserver(() => check('mutation')).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    const loop = () => { if (!st.done) { check('frame'); requestAnimationFrame(loop); } };
    requestAnimationFrame(loop);
  }, { terms, nextId, prompt: q.prompt });
}
const acState = (page: Page) =>
  page.evaluate(() => (window as unknown as { __ac: { bad: string[]; samples: number; done: boolean; firstFrame: { reveal: boolean; timer: string | null; left: string | null } | null } }).__ac);

/** Every 100 ms (page.clock): the accessibility tree and question-announce never hold the next prompt. */
async function ariaChecks(page: Page, nextPrompt: string, prevAnnounce: string, ms: number) {
  for (let t = 0; t < ms; t += 100) {
    await page.clock.runFor(100);
    const snap = await page.locator('body').ariaSnapshot();
    expect(snap.includes(nextPrompt), `a11y tree holds the next prompt at +${t + 100}`).toBe(false);
    const ann = (await tid(page, 'question-announce').textContent()) ?? '';
    expect(ann === '' || ann === prevAnnounce, `question-announce "${ann}" at +${t + 100}`).toBe(true);
  }
}

const ROUTES: [string, string, Step[]][] = [
  ['birdie', 'calm', BIRDIE],
  ['par', 'calm', PAR],
  ['bogey', 'calm', BOGEY],
  ['§7.2', 'strong-head', ROUTE_72],
];

for (const [vpName, vp] of [['390×844', SIZES.regular], ['375×548', SIZES.compact]] as const) {
  for (const motion of ['reduce', 'no-preference'] as const) {
    test.describe(`AC40 ${vpName}, ${motion === 'reduce' ? 'reduced motion' : 'motion on'}`, () => {
      test.use({ viewport: vp, reducedMotion: motion });
      for (const [name, weather, steps] of ROUTES) {
        test(`${name} route: the next question is nowhere until its render`, async ({ page }) => {
          test.setTimeout(120_000);
          const ids = await discover(page, weather, steps);
          await start(page, { weather, clock: true });
          let total = 0;
          for (let k = 0; k < steps.length; k++) {
            await dismissReveal(page);
            if ((await tid(page, 'hole-result').count()) > 0) break;
            const next = ids[k + 1];
            const prevAnnounce = (await tid(page, 'question-announce').textContent()) ?? '';
            if (next) await arm(page, next);
            await submit(page, steps[k]);
            if (!next) { await land(page); break; }
            await ariaChecks(page, questionById(next).prompt, prevAnnounce, 1600);
            await land(page);
            await dismissReveal(page);
            await page.clock.runFor(20);
            const st = await acState(page);
            expect(st.bad, `stroke ${k + 1} → ${next}: violations`).toEqual([]);
            expect(st.done, `stroke ${k + 1}: ${next} appeared`).toBe(true);
            expect(st.samples, `stroke ${k + 1}: samples taken`).toBeGreaterThan(2);
            // AC41: it appears in the render that removes the reveal, with its clock running at 20.
            expect(st.firstFrame).toEqual({ reveal: false, timer: 'running', left: '20' });
            total += st.samples;
          }
          test.info().annotations.push({ type: `AC40 ${name} samples`, description: String(total) });
        });
      }
    });
  }
}

// ------------------------------------------------------------------------------------------------ AC41
test.describe('AC41 the question appears in one render and its clock starts there', () => {
  const firstFrame = async (page: Page, dismissBy: (p: Page) => Promise<void>) => {
    await start(page, { clock: true });
    await arm(page, 'm1-us-states-mno');
    await submit(page, 'rare');
    await land(page);
    await dismissBy(page);
    await page.clock.runFor(20);
    const st = await acState(page);
    expect(st.bad).toEqual([]);
    expect(st.firstFrame).toEqual({ reveal: false, timer: 'running', left: '20' });
    // No submit: present at +19999 with no timeout; at +20000 a timeout stroke.
    await page.clock.runFor(19_999 - 20);
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-us-states-mno');
    await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', '1');
    await page.clock.runFor(1);
    await expect(tid(page, 'shot-result')).toHaveAttribute('data-timeout', 'true');
  };
  test('dismissal by Enter', async ({ page }) => {
    await firstFrame(page, async (p) => { await p.clock.runFor(300); await p.keyboard.press('Enter'); });
  });
  test('auto-dismiss at 6 s', async ({ page }) => {
    await firstFrame(page, async (p) => { await p.clock.runFor(6000); });
  });
  test('Close', async ({ page }) => {
    await firstFrame(page, async (p) => { await p.clock.runFor(300); await tid(p, 'reveal-dismiss').click(); });
  });
  test('deferred guard dismissal (C3: key in the guard, hidden, then visible)', async ({ page }) => {
    await firstFrame(page, async (p) => {
      await p.clock.runFor(100);
      await p.keyboard.press('k');
      await p.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await p.clock.runFor(400);
      await expect(tid(p, 'reveal-card')).toHaveCount(1);
      await p.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    });
  });
});

// ------------------------------------------------------------------------------------------------ AC42
test('AC42: nothing is pre-loaded — over the §7.2 route, ids appear one per shown question, in serve order', async ({ page }) => {
  const ids = await discover(page, 'strong-head', ROUTE_72);
  await page.addInitScript(() => {
    const w = window as unknown as { __seen: string[] };
    w.__seen = [];
    const scan = () => {
      for (const e of document.querySelectorAll('[data-question-id]')) {
        const id = (e as HTMLElement).dataset.questionId!;
        if (!w.__seen.includes(id)) w.__seen.push(id);
      }
    };
    new MutationObserver(scan).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-question-id'] });
  });
  await open(page, { weather: 'strong-head' });
  await tid(page, 'tee-off').focus();
  await page.keyboard.press('Enter');
  const seen = () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen.slice());
  for (let k = 0; k < ROUTE_72.length; k++) {
    await dismissReveal(page);
    expect(await seen(), `before stroke ${k + 1}`).toEqual(ids.slice(0, k + 1));
    await submit(page, ROUTE_72[k]);
    await land(page);
    expect(await seen(), `after stroke ${k + 1}`).toEqual(ids.slice(0, k + 1));
  }
  expect(ids).toHaveLength(7);
});
