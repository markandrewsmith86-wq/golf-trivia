/**
 * M1 v4 start screen, status row, a11y and layout: AC37, 50, 55, 56, 57, 58, 61, 84 (+ screenshots for AC67).
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { DISPLAY_STACK, Model, answerOfTier, armed, bottom, box, cy, dismiss, play, questionById, right, shot, stroke, teeOff, tid, visibleStatus } from './support';

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).analyze();
  const summary = r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
  const ran = [...r.passes, ...r.incomplete, ...r.violations].some((x) => x.id === 'color-contrast');
  expect(ran, `color-contrast evaluated on ${label}`).toBe(true);
  return r;
}

async function scrollDims(page: Page) {
  return page.evaluate(() => ({
    w: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    h: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
  }));
}

test('AC37: start screen wordmark, tagline, pitch, today, Tee off focus and size', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Long Shot — Gorsemoor Links');
  const wm = tid(page, 'wordmark');
  await expect(wm).toHaveText('Long Shot');
  expect(await wm.evaluate((el) => el.tagName)).toBe('H1');
  const wst = await wm.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { family: cs.fontFamily, weight: Number(cs.fontWeight), size: parseFloat(cs.fontSize) };
  });
  expect(wst.family).toBe(DISPLAY_STACK);
  expect(wst.weight).toBeGreaterThanOrEqual(700);
  expect(wst.size).toBeGreaterThanOrEqual(44);
  const tg = tid(page, 'tagline');
  await expect(tg).toHaveText('A daily golf trivia round');
  const tst = await tg.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { tt: cs.textTransform, ls: parseFloat(cs.letterSpacing), fs: parseFloat(cs.fontSize) };
  });
  expect(tst.tt).toBe('uppercase');
  expect(tst.ls / tst.fs).toBeGreaterThanOrEqual(0.1);
  await expect(tid(page, 'pitch')).toHaveText('Every right answer is a shot. The rarer it is, the further it flies.');
  await expect(tid(page, 'today')).toHaveText('Today: Gorsemoor Links · Hole 1, The Creek');
  await expect(tid(page, 'start-preview')).toHaveAttribute('aria-hidden', 'true');
  const tee = tid(page, 'tee-off');
  await expect(tee).toHaveText('Tee off');
  await expect(tee).toBeFocused();
  expect((await box(tee)).height).toBeGreaterThanOrEqual(56);
  const how = tid(page, 'how-it-works');
  expect(await how.evaluate((el) => el.tagName)).toBe('DETAILS');
  // v4 timer setting.
  const tog = tid(page, 'timer-toggle');
  await expect(tog).toHaveText('Timer: On');
  await expect(tog).toHaveAttribute('aria-pressed', 'true');
  await expect(tid(page, 'timer-note')).toHaveText('20 seconds a question. Run out of time and it counts as a miss.');
  const describedBy = await tog.getAttribute('aria-describedby');
  expect(describedBy, 'timer-toggle aria-describedby').toBeTruthy();
  expect(await page.evaluate((id) => document.getElementById(id!)?.dataset.testid, describedBy)).toBe('timer-note');
  // Start-screen order: timer-toggle, tee-off, How it works (Shift+Tab from Tee off reaches the toggle).
  await page.keyboard.press('Shift+Tab');
  await expect(tog).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(tee).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="how-it-works"]') !== null)).toBe(true);
  await tee.focus();
  await shot(page, 'start');
  await how.locator('summary').click();
  await expect(how).toContainText('Your caddie hands you the shortest club that gets even a Popular answer onto the green. If no club can, you get the Driver.');
  await expect(how).toContainText('Each question has 20 seconds; running out counts as a wrong answer.');
  await shot(page, 'start-how-it-works');
  await how.locator('summary').click();
  await tee.focus();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'play-screen')).toBeVisible();
  await expect(tid(page, 'answer-input')).toBeFocused();
  await expect(tid(page, 'play-screen')).toHaveAttribute('data-timed', 'true');
  await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
  const small = await tid(page, 'wordmark').evaluate((el) => ({ tag: el.tagName, size: parseFloat(getComputedStyle(el).fontSize) }));
  expect(small.tag).toBe('H1');
  expect(small.size).toBeGreaterThanOrEqual(22);
});

test('AC50: status row in the 7 named states', async ({ page }) => {
  const heights: Record<string, number> = {};
  const check = async (label: string, expected: string[], maxH: number) => {
    const row = tid(page, 'status-row');
    expect(await row.evaluate((el) => el.tagName)).toBe('UL');
    await expect(row).toHaveAttribute('aria-label', 'Hole status');
    await expect(page.locator('[data-testid="status-row"]')).toHaveCount(1);
    expect(await visibleStatus(page), `${label}: visible items`).toEqual(expected);
    const text = (await row.textContent())!;
    expect(text, `${label}: no · in textContent`).not.toContain('·');
    expect(text.match(/Strokes/g)?.length, `${label}: Strokes once`).toBe(1);
    expect(text.match(/penalt(y|ies)/g)?.length ?? 0, `${label}: penalty at most once`).toBeLessThanOrEqual(1);
    const styles = await row.locator('li').evaluateAll((lis) => lis.map((li) => {
      const cs = getComputedStyle(li);
      return {
        border: ['Top', 'Right', 'Bottom', 'Left'].map((s) => parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`))),
        bg: cs.backgroundColor, shadow: cs.boxShadow, nodes: li.childNodes.length, nodeType: li.firstChild?.nodeType,
      };
    }));
    for (const s of styles) {
      expect(s.border.every((w) => w === 0), `${label}: li border ${s.border}`).toBe(true);
      expect(s.bg, `${label}: li background`).toBe('rgba(0, 0, 0, 0)');
      expect(s.shadow, `${label}: li box-shadow`).toBe('none');
      expect(s.nodes, `${label}: li single text node`).toBe(1);
      expect(s.nodeType).toBe(3);
    }
    const h = (await box(row)).height;
    heights[label] = h;
    expect(h, `${label}: status-row height`).toBeLessThanOrEqual(maxH);
    expect(await page.locator('dt, dd').count()).toBe(0);
  };
  await teeOff(page);
  await check('start', ['440 yds to pin', 'Tee', 'Driver', 'Strokes 0'], 24);
  await play(page, new Model(), ['wrong']);
  await check('rough', ['440 yds to pin', 'Rough', 'Driver at 70%', 'Strokes 1'], 24);
  await teeOff(page);
  await play(page, new Model(), ['uncommon', 'wrong']);
  await check('water', ['258 yds to pin', 'Fairway', 'Driver', 'Strokes 3', '1 penalty'], 44);
  await teeOff(page);
  await play(page, new Model(), ['legendary', 'wrong']);
  await check('bunker', ['160 yds to pin', 'Bunker', 'Wedge', 'Strokes 2'], 24);
  await teeOff(page);
  const b = new Model();
  await play(page, b, ['rare', 'uncommon']);
  await check('green', ['20 yds to pin', 'Green', 'Putter', 'Strokes 2'], 24);
  await play(page, b, ['popular']);
  await check('holed', ['Holed', 'Strokes 3'], 24);
  await teeOff(page);
  await play(page, new Model(), Array(9).fill('wrong'));
  await check('picked up', ['Picked up', 'Strokes 9'], 24);
  test.info().annotations.push({ type: 'status-row heights', description: JSON.stringify(heights) });
});

test('AC55: touch targets ≥ 44×44 (incl. reveal Close)', async ({ page }) => {
  const sz = async (id: string, minH = 44) => {
    const b = await box(tid(page, id), id);
    expect(b.width, id).toBeGreaterThanOrEqual(44);
    expect(b.height, id).toBeGreaterThanOrEqual(minH);
  };
  await page.goto('/');
  await sz('tee-off', 56);
  await sz('timer-toggle');
  await page.keyboard.press('Enter');
  for (const id of ['answer-input', 'answer-submit', 'motion-toggle', 'question-timer']) await sz(id);
  const m = new Model();
  await stroke(page, m, 'rare', { keep: true });
  await sz('reveal-dismiss'); // hero
  await stroke(page, m, 'uncommon');
  await stroke(page, m, 'popular');
  await sz('play-again', 56);
  await teeOff(page);
  await stroke(page, new Model(), 'popular', { keep: true });
  await sz('reveal-dismiss'); // card
});

test('AC56: axe — zero violations on start (On/Off), play start, hero + question-ready, card, bunker + reveal, 10 s and 5 s warnings, Time\'s up, finished, pickup, untimed', async ({ page }) => {
  // Real time here: axe-core schedules its own setTimeouts, so it cannot run under a paused page.clock.
  test.setTimeout(240_000);
  await page.goto('/');
  await axe(page, 'start (timer On)');
  await page.locator('summary').click();
  await axe(page, 'start (how it works open)');
  await tid(page, 'timer-toggle').click();
  await expect(tid(page, 'timer-toggle')).toHaveText('Timer: Off');
  await axe(page, 'start (timer Off)');
  await tid(page, 'timer-toggle').click();

  await teeOff(page);
  await axe(page, 'play start (timer running)');
  await page.keyboard.press('Enter');
  await axe(page, 'empty-submit error');
  await expect(tid(page, 'timer-warning')).toHaveText('10 s left', { timeout: 15_000 });
  await axe(page, 'timer warning at 10 s');
  await expect(tid(page, 'timer-warning')).toHaveText('5 s left', { timeout: 10_000 });
  await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'warning');
  await axe(page, 'timer warning at 5 s');
  await expect(tid(page, 'reveal-title')).toHaveText("Time's up", { timeout: 10_000 });
  await axe(page, "Time's up reveal");

  await teeOff(page);
  const m = new Model();
  await stroke(page, m, 'rare', { keep: true });
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-size', 'hero');
  await expect(tid(page, 'question-ready')).toBeVisible();
  await axe(page, 'hero reveal (birdie stroke 1) with question-ready');
  await stroke(page, m, 'uncommon', { keep: true });
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-size', 'card');
  await axe(page, 'card reveal (uncommon)');
  await stroke(page, m, 'popular');
  await axe(page, 'finished hole (birdie)');

  await teeOff(page);
  const bg = new Model();
  await stroke(page, bg, 'legendary', { keep: true });
  await axe(page, 'hero reveal (legendary)');
  await stroke(page, bg, 'wrong', { keep: true });
  await expect(tid(page, 'reveal-hazard')).toHaveText('Bunker: escape question next');
  await axe(page, 'bunker with reveal');
  await dismiss(page, bg);
  await expect(tid(page, 'timer-warning')).toHaveText('5 s left', { timeout: 20_000 });
  await axe(page, 'bunker, timer warning at 5 s');
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-timeout', 'true', { timeout: 10_000 });
  await axe(page, "Time's up reveal in the bunker");

  await teeOff(page);
  await play(page, new Model(), Array(9).fill('wrong'));
  await axe(page, 'finished hole (pickup)');

  // v4.1: a pinned reveal, and the question after a dismissed Offaly reveal (with last-shot).
  await teeOff(page);
  await page.keyboard.type(questionById('m1-roi-counties').answers.find((x) => x.fact)!.text);
  await page.keyboard.press('Enter');
  const pb = await box(tid(page, 'reveal-card'));
  await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await expect(tid(page, 'reveal-card')).toHaveAttribute('data-pinned', 'true');
  await expect(tid(page, 'reveal-pinned')).toHaveText('Pinned');
  await axe(page, 'pinned reveal (Offaly)');
  await page.keyboard.press('Escape');
  await expect(tid(page, 'last-shot')).toHaveText(/^Last shot: “Offaly”, 0\.2% of players\. /);
  await axe(page, 'question after a dismissed Offaly reveal (last-shot)');

  await teeOff(page, { timer: false });
  await axe(page, 'untimed play');
  const u = new Model(false);
  await play(page, u, ['rare', 'uncommon', 'popular']);
  await expect(tid(page, 'result-unranked')).toHaveText('Untimed round · not ranked');
  await axe(page, 'untimed finished (result-unranked)');
});

test.describe('motion on', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('AC56: axe — zero violations mid-flight (flight note) and on the landed Legendary hero (sparkles, motion on)', async ({ page }) => {
    await teeOff(page);
    await page.keyboard.type('Offaly');
    await page.keyboard.press('Enter');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'flying');
    await page.waitForTimeout(250);
    await expect(tid(page, 'flight-note')).toBeVisible();
    await axe(page, 'flying');
    await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', 'landed', { timeout: 3000 });
    await page.waitForTimeout(400);
    await axe(page, 'landed legendary hero (motion on)');
    await shot(page, 'reveal-legendary-motion');
  });
});

test.describe('desktop 1280×800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('AC56 (extra): axe — zero violations on desktop play, reveal and finished screens', async ({ page }) => {
    await teeOff(page);
    await axe(page, 'desktop play start');
    const m = new Model();
    await stroke(page, m, 'rare', { keep: true });
    await axe(page, 'desktop hero reveal');
    await play(page, m, ['uncommon', 'popular']);
    await axe(page, 'desktop finished');
  });
});

test('AC57: layout at 390×844 — full-bleed map, header, sheet, flag and tee sign clearances', async ({ page }) => {
  await page.goto('/');
  expect((await scrollDims(page)).w).toBeLessThanOrEqual(390);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'play-screen')).toBeVisible();
  const d = await scrollDims(page);
  expect(d.w).toBeLessThanOrEqual(390);
  expect(d.h).toBeLessThanOrEqual(844);
  const map = await box(tid(page, 'hole-progress'));
  expect(Math.abs(map.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(map.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(right(map) - 390)).toBeLessThanOrEqual(1);
  expect(Math.abs(bottom(map) - 844)).toBeLessThanOrEqual(1);
  const header = await box(tid(page, 'play-header'));
  const sheet = await box(tid(page, 'play-sheet'));
  expect(bottom(header)).toBeLessThanOrEqual(124);
  expect(Math.abs(bottom(sheet) - 844)).toBeLessThanOrEqual(1);
  expect(sheet.height).toBeLessThanOrEqual(232);
  const ins = async (id: string) => {
    const b = await box(tid(page, id), id);
    expect(b.x >= sheet.x - 0.5 && b.y >= sheet.y - 0.5 && right(b) <= right(sheet) + 0.5 && bottom(b) <= bottom(sheet) + 0.5, `${id} inside play-sheet`).toBe(true);
    return b;
  };
  await ins('question-prompt');
  const input = await ins('answer-input');
  const hit = await ins('answer-submit');
  expect(Math.abs(cy(input) - cy(hit)), 'input and Hit on one row').toBeLessThanOrEqual(2);
  const flag = await box(tid(page, 'pin-flag'));
  const tee = await box(page.locator('[data-testid="yard-sign"][data-yards="440"]'));
  expect(flag.y, `flag top ${flag.y} ≥ header bottom ${bottom(header)} + 4`).toBeGreaterThanOrEqual(bottom(header) + 4);
  expect(bottom(tee), `sign 440 bottom ${bottom(tee)} ≤ sheet top ${sheet.y} − 4`).toBeLessThanOrEqual(sheet.y - 4);
  expect(bottom(tee) - flag.y, 'flag top to sign 440 bottom').toBeGreaterThanOrEqual(450);
  // Finished screens: no scroll either way.
  await play(page, new Model(), ['rare', 'uncommon', 'popular']);
  const f = await scrollDims(page);
  expect(f.w).toBeLessThanOrEqual(390);
  expect(f.h).toBeLessThanOrEqual(844);
  await teeOff(page);
  await play(page, new Model(), Array(9).fill('wrong'));
  const p = await scrollDims(page);
  expect(p.w).toBeLessThanOrEqual(390);
  expect(p.h).toBeLessThanOrEqual(844);
});

test('AC58: keyboard-open check at 390×500 — prompt, input and Hit fully visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  const visible = async (label: string) => {
    for (const id of ['question-prompt', 'answer-input', 'answer-submit']) {
      const b = await box(tid(page, id), id);
      expect(b.y >= 0 && bottom(b) <= 500 && b.x >= 0 && right(b) <= 390, `${label}: ${id} ${JSON.stringify(b)} within 390×500`).toBe(true);
    }
  };
  await page.goto('/');
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-input')).toBeFocused();
  await visible('after Tee off');
  await shot(page, 'keyboard-open-start');
  await page.keyboard.type(answerOfTier(questionById('m1-roi-counties'), 'rare').text);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'shot-result')).toHaveText('Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.');
  const lines = await tid(page, 'shot-result').evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
  test.info().annotations.push({ type: 'shot-result lines at 390×500', description: String(lines) });
  await shot(page, 'keyboard-open-reveal');
  await armed(page);
  await page.keyboard.press('Enter');
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-us-states-mno');
  await visible('after birdie stroke 1 + Enter (reveal gone, prompt shown)');
  await shot(page, 'keyboard-open');
});

test('AC61: no uncovered horizontal band taller than 48 px (start, play start, finished)', async ({ page }) => {
  const maxGap = async (ids: string[]) => {
    const spans: [number, number][] = [];
    for (const id of ids) {
      const b = await box(tid(page, id).first(), id);
      spans.push([Math.max(0, b.y), Math.min(844, bottom(b))]);
    }
    spans.sort((a, b) => a[0] - b[0]);
    let covered = 0;
    let gap = 0;
    for (const [a, z] of spans) {
      gap = Math.max(gap, a - covered);
      covered = Math.max(covered, z);
    }
    gap = Math.max(gap, 844 - covered);
    return { gap, spans };
  };
  await page.goto('/');
  const start = await maxGap(['wordmark', 'tagline', 'pitch', 'today', 'start-preview', 'start-sheet']);
  expect(start.gap, `start spans ${JSON.stringify(start.spans)}`).toBeLessThanOrEqual(48);
  await page.keyboard.press('Enter');
  const ps = await maxGap(['hole-progress']);
  expect(ps.gap, `play spans ${JSON.stringify(ps.spans)}`).toBeLessThanOrEqual(48);
  await play(page, new Model(), ['rare', 'uncommon', 'popular']);
  const fin = await maxGap(['hole-progress']);
  expect(fin.gap, `finished spans ${JSON.stringify(fin.spans)}`).toBeLessThanOrEqual(48);
});

test('AC84: no status-row separator at the start of a line (water state; 3-penalty state)', async ({ page }) => {
  const lines = async (label: string) => {
    const r = await tid(page, 'status-row').evaluate((ul) => {
      const cs = getComputedStyle(ul);
      const ub = ul.getBoundingClientRect();
      const left = ub.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
      const rightEdge = ub.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
      const items = [...ul.querySelectorAll('li')].filter((li) => !(li as HTMLElement).hidden && getComputedStyle(li).display !== 'none').map((li) => {
        const range = document.createRange();
        range.selectNodeContents(li.firstChild!);
        const tr = range.getBoundingClientRect();
        return { text: li.textContent, l: tr.left, r: tr.right, top: Math.round(tr.top) };
      });
      const byLine: Record<number, typeof items> = {};
      for (const it of items) (byLine[it.top] ??= []).push(it);
      return { left, right: rightEdge, lines: Object.keys(byLine).map(Number).sort((a, b) => a - b).map((k) => byLine[k]) };
    });
    expect(r.lines.length, `${label}: two lines`).toBe(2);
    for (const [i, line] of r.lines.entries()) {
      const first = line.reduce((a, b) => (a.l < b.l ? a : b));
      const last = line.reduce((a, b) => (a.r > b.r ? a : b));
      expect(Math.abs(first.l - r.left), `${label}: line ${i + 1} starts with "${first.text}" at ${first.l} vs content left ${r.left}`).toBeLessThanOrEqual(1);
      expect(last.r, `${label}: line ${i + 1} ends with "${last.text}" at ${last.r} ≤ content right ${r.right}`).toBeLessThanOrEqual(r.right + 0.01);
    }
    test.info().annotations.push({ type: `AC84 ${label}`, description: JSON.stringify(r) });
  };
  await teeOff(page);
  const m = new Model();
  await play(page, m, ['uncommon', 'wrong']);
  expect(await visibleStatus(page)).toEqual(['258 yds to pin', 'Fairway', 'Driver', 'Strokes 3', '1 penalty']);
  await lines('water');
  await play(page, m, ['wrong', 'wrong']);
  expect(await visibleStatus(page)).toEqual(['258 yds to pin', 'Fairway', 'Driver', 'Strokes 7', '3 penalties']);
  await lines('3 penalties');
  await shot(page, 'status-row-3-penalties');
});
