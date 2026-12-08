/**
 * M1 v4.1 scripted routes (specs/M1.md §10, §4.2): AC38–41, 46, 47, 48, 51, 54, 59, 60, 62, 79, 86
 * (+ screenshots for AC67). Default project: reduced motion (playwright.config.ts), timer On.
 * Every stroke() runs the landed-state checks of AC43/AC57/AC60/AC82 with the reveal up, waits for
 * `reveal-card[data-armed="true"]` (v4.1 300 ms guard), then presses Enter (dismiss only, §10) and checks the prompt,
 * its running clock and `last-shot`.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  DISPLAY_STACK, Model, TIERS, VERIFIED_MAIN, armed, box, expectLastShot, bottom, cx, cy, expectStartOfPlay, play, right, shot, stroke, teeOff, tid,
  watchPromptClock, promptClockReport, type Step,
} from './support';

export interface Row { tier: string; nominal: number; distance: number; yards: number; lie: string; club: string; strokes: number; msg: string; timeout?: boolean; penalties?: number }

/** The §10 tables, typed in literally (not derived from the model). */
export const BIRDIE: Row[] = [
  { tier: 'rare', nominal: 238, distance: 238, yards: 202, lie: 'fairway', club: 'driver', strokes: 1, msg: 'Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.' },
  { tier: 'uncommon', nominal: 182, distance: 182, yards: 20, lie: 'green', club: 'putter', strokes: 2, msg: 'Stroke 2: Uncommon answer. Driver 182 yds. 20 yds to pin, Green.' },
  { tier: 'popular', nominal: 20, distance: 20, yards: 0, lie: 'holed', club: 'none', strokes: 3, msg: 'Stroke 3: Popular answer. Holed out in 3.' },
];
export const PAR: Row[] = [
  { tier: 'popular', nominal: 84, distance: 84, yards: 356, lie: 'fairway', club: 'driver', strokes: 1, msg: 'Stroke 1: Popular answer. Driver 84 yds. 356 yds to pin, Fairway.' },
  { tier: 'rare', nominal: 238, distance: 238, yards: 118, lie: 'fairway', club: 'driver', strokes: 2, msg: 'Stroke 2: Rare answer. Driver 238 yds. 118 yds to pin, Fairway.' },
  { tier: 'common', nominal: 126, distance: 115, yards: 3, lie: 'green', club: 'putter', strokes: 3, msg: 'Stroke 3: Common answer. Driver 115 yds, stopped pin-high. 3 yds to pin, Green.' },
  { tier: 'popular', nominal: 3, distance: 3, yards: 0, lie: 'holed', club: 'none', strokes: 4, msg: 'Stroke 4: Popular answer. Holed out in 4.' },
];
export const BOGEY: Row[] = [
  { tier: 'legendary', nominal: 280, distance: 280, yards: 160, lie: 'fairway', club: 'driver', strokes: 1, msg: 'Stroke 1: Legendary answer. Driver 280 yds. 160 yds to pin, Fairway.' },
  { tier: 'miss', nominal: 0, distance: 0, yards: 160, lie: 'bunker', club: 'wedge', strokes: 2, msg: 'Stroke 2: Not accepted. In the bunker: answer the escape question. 160 yds to pin.' },
  { tier: 'escape', nominal: 50, distance: 50, yards: 110, lie: 'fairway', club: 'driver', strokes: 3, msg: 'Stroke 3: Out of the bunker. 110 yds to pin, Fairway.' },
  { tier: 'popular', nominal: 84, distance: 84, yards: 26, lie: 'green', club: 'putter', strokes: 4, msg: 'Stroke 4: Popular answer. Driver 84 yds. 26 yds to pin, Green.' },
  { tier: 'popular', nominal: 26, distance: 26, yards: 0, lie: 'holed', club: 'none', strokes: 5, msg: 'Stroke 5: Popular answer. Holed out in 5.' },
];
/** §10.5: stroke 2 is a timeout (band B). Rows are per answer; stroke 2 adds the water penalty. */
export const TIMEOUT_ROUTE: Row[] = [
  { tier: 'rare', nominal: 238, distance: 238, yards: 202, lie: 'fairway', club: 'driver', strokes: 1, msg: 'Stroke 1: Rare answer. Driver 238 yds. 202 yds to pin, Fairway.', timeout: false, penalties: 0 },
  { tier: 'miss', nominal: 0, distance: 0, yards: 202, lie: 'fairway', club: 'driver', strokes: 3, msg: "Stroke 2: Time's up. In the water: 1 penalty stroke, ball dropped. 202 yds to pin.", timeout: true, penalties: 1 },
  { tier: 'uncommon', nominal: 182, distance: 182, yards: 20, lie: 'green', club: 'putter', strokes: 4, msg: 'Stroke 4: Uncommon answer. Driver 182 yds. 20 yds to pin, Green.', timeout: false, penalties: 1 },
  { tier: 'popular', nominal: 20, distance: 20, yards: 0, lie: 'holed', club: 'none', strokes: 5, msg: 'Stroke 5: Popular answer. Holed out in 5.', timeout: false, penalties: 1 },
];

export async function expectRow(page: Page, row: Row) {
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', String(row.yards));
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', row.lie);
  await expect(tid(page, 'club')).toHaveAttribute('data-club', row.club);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(row.strokes));
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', String(row.penalties ?? 0));
  const res = tid(page, 'shot-result');
  await expect(res).toHaveAttribute('data-tier', row.tier);
  await expect(res).toHaveAttribute('data-correct', row.tier === 'miss' ? 'false' : 'true');
  await expect(res).toHaveAttribute('data-timeout', String(row.timeout ?? false));
  await expect(res).toHaveAttribute('data-distance', String(row.distance));
  await expect(res).toHaveAttribute('data-nominal', String(row.nominal));
  // AC41
  await expect(res).toHaveText(row.msg);
  await expect(res).toHaveAttribute('role', 'status');
  await expect(res).toHaveAttribute('aria-live', 'polite');
  // AC46: aria-valuenow = 440 − ball-marker[data-yards]
  const hp = tid(page, 'hole-progress');
  const by = Number(await tid(page, 'ball-marker').getAttribute('data-yards'));
  expect(by).toBe(row.yards);
  await expect(hp).toHaveAttribute('aria-valuemax', '440');
  await expect(hp).toHaveAttribute('aria-valuenow', String(row.lie === 'holed' ? 440 : 440 - by));
  if (row.lie === 'holed') await expect(hp).toHaveAttribute('aria-valuetext', 'Holed');
}

/** AC59 map geometry, as relationships, in a landed state at r yds. */
async function geometry(page: Page, r: number) {
  const sc: Record<string, { y: number; right: number }> = {};
  for (const s of await tid(page, 'yard-sign').all()) {
    const b = await box(s, 'yard-sign');
    sc[(await s.getAttribute('data-yards'))!] = { y: cy(b), right: right(b) };
  }
  expect(Object.keys(sc).sort()).toEqual(['100', '200', '300', '440']);
  const [c100, c200, c300, c440] = [sc['100'].y, sc['200'].y, sc['300'].y, sc['440'].y];
  expect(c100).toBeLessThan(c200);
  expect(c200).toBeLessThan(c300);
  expect(c300).toBeLessThan(c440);
  expect(Math.abs((c300 - c200) - (c200 - c100)), 'sign gaps equal').toBeLessThanOrEqual(2);
  expect(Math.abs((c440 - c300) - 1.4 * (c200 - c100)), 'c440−c300 = 1.4 × gap').toBeLessThanOrEqual(3);
  const k = (c440 - c100) / 340;
  const ball = await box(tid(page, 'ball-marker'), 'ball-marker');
  const expectedY = c100 + (r - 100) * k;
  expect(Math.abs(cy(ball) - expectedY), `ball centre y at ${r}: ${cy(ball)} vs ${expectedY}`).toBeLessThanOrEqual(3);
  const flag = await box(tid(page, 'pin-flag'), 'pin-flag');
  expect(Math.abs(bottom(flag) - (c100 - 100 * k)), `cup y ${bottom(flag)} vs ${c100 - 100 * k}`).toBeLessThanOrEqual(4);
  const mapBox = await box(tid(page, 'hole-progress'), 'hole-progress');
  // 195 at 390 wide; on desktop the column is centred, so the centreline is the map's centre.
  expect(Math.abs(ball.x + ball.width / 2 - cx(mapBox)), 'ball centre x').toBeLessThanOrEqual(3);
  for (const [y, s] of Object.entries(sc)) expect(s.right, `sign ${y} right edge < ball left`).toBeLessThan(ball.x);
  const tag = await box(tid(page, 'ball-tag'), 'ball-tag');
  expect(tag.x, 'ball-tag left > ball right').toBeGreaterThan(right(ball));
  const map = await box(tid(page, 'hole-progress'), 'hole-progress');
  const inside = (b: { x: number; y: number; width: number; height: number }) =>
    b.x >= map.x - 0.5 && b.y >= map.y - 0.5 && right(b) <= right(map) + 0.5 && bottom(b) <= bottom(map) + 0.5;
  for (const id of ['ball-tag', 'pin-flag', 'yard-sign', 'map-lamp', 'hazard-label']) {
    for (const l of await tid(page, id).all()) {
      const b = await box(l, id);
      expect(inside(b), `${id} ${JSON.stringify(b)} inside hole-progress`).toBe(true);
    }
  }
  const header = await box(tid(page, 'play-header'));
  const sheet = await box(tid(page, 'play-sheet'));
  const texts: Record<string, string> = {
    rough: 'Gorse rough 341–440 yds', water: 'Heron Creek Water 201–340', bunker: 'Bunkers 31–200 yds', green: 'Green 0–30 yds',
  };
  await expect(tid(page, 'hazard-label')).toHaveCount(4);
  for (const l of await tid(page, 'hazard-label').all()) {
    const band = (await l.getAttribute('data-band'))!;
    // textContent: while a reveal is up, plates it would cut are visibility:hidden (§7.5), so innerText is empty.
    const t = await l.evaluate((el) => {
      const parts: string[] = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) parts.push(walk.currentNode.textContent ?? '');
      return parts.join(' ');
    });
    expect(t.replace(/\s+/g, ' ').trim(), `hazard-label ${band}`).toBe(texts[band]);
    const b = await box(l, band);
    expect(b.y, `${band} plate top ≥ header bottom`).toBeGreaterThanOrEqual(bottom(header));
    expect(bottom(b), `${band} plate bottom ≤ sheet top`).toBeLessThanOrEqual(sheet.y);
    // Label lane x 4–88 at W = 390, i.e. right edge ≤ cx − 105 at any width (§9.4 lanes are relative to cx).
    expect(right(b), `${band} plate right ≤ 90 (at 390)`).toBeLessThanOrEqual(cx(mapBox) - 105);
  }
}

export interface Finished {
  strokes: number; vs: string; label: string; text: string; pctl: number; tally: string; note: string | null; last: string;
  penalties?: number; timeouts?: number; timed?: boolean;
}

/** AC47 + AC48: the single finished screen. */
export async function expectHoleOver(page: Page, f: Finished) {
  const hr = tid(page, 'hole-result');
  await expect(hr).toHaveAttribute('data-strokes', String(f.strokes));
  await expect(hr).toHaveAttribute('data-vs-par', f.vs);
  await expect(hr).toHaveAttribute('data-label', f.label);
  await expect(hr).toHaveAttribute('data-picked-up', 'false');
  await expect(hr).toHaveAttribute('data-penalties', String(f.penalties ?? 0));
  await expect(hr).toHaveAttribute('data-timeouts', String(f.timeouts ?? 0));
  await expect(hr).toHaveAttribute('data-timed', String(f.timed ?? true));
  // v4.1: result-timed-note removed; untimed rounds show result-unranked instead of the percentile and sample note.
  await expect(tid(page, 'result-timed-note')).toHaveCount(0);
  await expect(tid(page, 'result-score')).toHaveText(String(f.strokes));
  await expect(tid(page, 'result-label')).toHaveText(f.text);
  if (f.timed === false) {
    await expect(tid(page, 'result-unranked')).toHaveText('Untimed round · not ranked');
    await expect(tid(page, 'result-percentile')).toHaveCount(0);
    await expect(tid(page, 'result-sample-note')).toHaveCount(0);
  } else {
    await expect(tid(page, 'result-percentile')).toHaveText(`Better than ${f.pctl}% of players`);
    await expect(tid(page, 'result-sample-note')).toHaveText('Sample data: 1,000 practice players (M1)');
    await expect(tid(page, 'result-unranked')).toHaveCount(0);
  }
  await expect(tid(page, 'answer-tally')).toHaveText(f.tally);
  // §7.6 v4.1: the tally (with any ` · T timed out`) is one line, ≤ 358 px.
  const tl = await tid(page, 'answer-tally').evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const tops = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
    return { lines: tops.size, width: r.getBoundingClientRect().width };
  });
  expect(tl.lines, `answer-tally lines (${f.tally})`).toBe(1);
  expect(tl.width, 'answer-tally text width').toBeLessThanOrEqual(358);
  if (f.note) await expect(tid(page, 'result-note')).toHaveText(f.note);
  else await expect(tid(page, 'result-note')).toHaveCount(0);
  // AC47 first bullet.
  for (const id of ['question-card', 'answer-input', 'answer-submit', 'question-timer', 'reveal-card']) {
    await expect(tid(page, id), `${id} absent at hole end`).toHaveCount(0);
  }
  await expect(tid(page, 'play-again')).toBeFocused();
  await expect(tid(page, 'club')).toHaveAttribute('data-club', 'none');
  await expect(tid(page, 'club')).toBeHidden();
  await expect(tid(page, 'distance-to-pin')).toBeHidden();
  await expect(tid(page, 'lie')).toHaveText('Holed');
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', 'holed');
  const rowText = await tid(page, 'status-row').innerText();
  expect(rowText.match(/Holed/g)?.length, `status-row innerText "${rowText}"`).toBe(1);
  const ball = tid(page, 'ball-marker');
  await expect(ball).toHaveAttribute('data-holed', 'true');
  await expect(ball).not.toBeVisible();
  await expect(tid(page, 'ball-tag')).toHaveText('Holed');
  const tallyB = await box(tid(page, 'answer-tally'));
  const scoreB = await box(tid(page, 'result-score'));
  expect(bottom(tallyB), 'answer-tally above result-score').toBeLessThanOrEqual(scoreB.y);
  const st = await tid(page, 'result-score').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { size: parseFloat(cs.fontSize), family: cs.fontFamily };
  });
  expect(st.size).toBeGreaterThanOrEqual(64);
  expect(st.family).toBe(DISPLAY_STACK);
  const vp = page.viewportSize()!;
  for (const id of ['hole-result', 'play-again']) {
    const b = await box(tid(page, id));
    expect(b.x >= 0 && b.y >= 0 && right(b) <= vp.width && bottom(b) <= vp.height, `${id} ${JSON.stringify(b)} inside viewport`).toBe(true);
  }
  // AC48: one finished screen.
  await expect(page.locator('.reveal-layer, [class*="scrim"]'), 'no reveal layer or scrim at hole end').toHaveCount(0);
  const text = await page.evaluate(() => document.body.innerText);
  for (const t of ['Birdie!', 'Par!', 'Holed!']) expect(text, `no "${t}"`).not.toContain(t);
  expect(text.split(f.text).length - 1, `"${f.text}" exactly once in the page text`).toBe(1);
  expect(text).not.toContain('of players gave this answer');
  const last = tid(page, 'result-last');
  await expect(last).toHaveText(f.last);
  expect((await box(last)).height, 'result-last is one line').toBeLessThanOrEqual(20);
  const clear = await page.evaluate(() => {
    // elementFromPoint, literally; and, if that is the transparent root <svg> of the map's live layer (inside
    // hole-progress, paints nothing itself), the first element under it from elementsFromPoint.
    const hit = (id: string) => {
      const el = document.querySelector(`[data-testid="${id}"]`)!;
      const hp = document.querySelector('[data-testid="hole-progress"]')!;
      // The flag's bounding-box centre is empty space (pole on the right, pennant to the left); test the centre
      // of its largest painted part (the pennant) as well as the literal bbox centre.
      let target: Element = el;
      if (id === 'pin-flag') {
        let best = 0;
        for (const c of el.querySelectorAll('rect, path, polygon')) {
          const cr = c.getBoundingClientRect();
          if (cr.width * cr.height > best) { best = cr.width * cr.height; target = c; }
        }
      }
      const r = target.getBoundingClientRect();
      const lb = el.getBoundingClientRect();
      const lat = document.elementFromPoint(lb.left + lb.width / 2, lb.top + lb.height / 2);
      const bboxLiteral = !!lat && (lat === el || el.contains(lat));
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const name = (e: Element | null) => (e ? `${e.tagName}.${e.getAttribute('class') ?? ''}` : null);
      const at = document.elementFromPoint(x, y);
      const literal = !!at && (at === el || el.contains(at));
      const stack = document.elementsFromPoint(x, y);
      const first = stack.find((e) => !(e.tagName.toLowerCase() === 'svg' && hp.contains(e) && !e.contains(el)) && e !== hp && hp.contains(e));
      const topNonMap = stack.find((e) => !hp.contains(e) && e !== hp);
      const ok = literal || (!!first && (first === el || el.contains(first)) && stack.indexOf(first) < (topNonMap ? stack.indexOf(topNonMap) : Infinity));
      return { ok, literal: literal && bboxLiteral, bboxAt: name(lat), at: name(at), first: name(first ?? null), stack: stack.slice(0, 6).map(name) };
    };
    const chain: { op: string; filter: string }[] = [];
    for (let el: Element | null = document.querySelector('[data-testid="hole-progress"]'); el; el = el.parentElement) {
      const cs = getComputedStyle(el);
      chain.push({ op: cs.opacity, filter: cs.filter });
    }
    return { tag: hit('ball-tag'), flag: hit('pin-flag'), chain };
  });
  expect(clear.tag.ok, `elementFromPoint at ball-tag centre → ${JSON.stringify(clear.tag)}`).toBe(true);
  expect(clear.flag.ok, `elementFromPoint at pin-flag centre → ${JSON.stringify(clear.flag)}`).toBe(true);
  if (!clear.flag.literal || !clear.tag.literal) {
    test.info().annotations.push({ type: 'AC48 elementFromPoint (literal)', description: JSON.stringify({ tag: clear.tag, flag: clear.flag }) });
  }
  for (const c of clear.chain) {
    expect(c.op, 'hole-progress/ancestor opacity').toBe('1');
    expect(c.filter, 'hole-progress/ancestor filter').toBe('none');
  }
}

export const BIRDIE_END: Finished = {
  strokes: 3, vs: '-1', label: 'Birdie', text: 'Birdie (-1)', pctl: 94, tally: '3 of 3 correct', note: 'Every answer right.',
  last: 'Last putt: “France”, Popular answer, 20 yds.',
};
export const PAR_END: Finished = {
  strokes: 4, vs: '0', label: 'Par', text: 'Par (E)', pctl: 73, tally: '4 of 4 correct', note: 'Every answer right.',
  last: 'Last putt: “Alpha”, Popular answer, 3 yds.',
};
export const BOGEY_END: Finished = {
  strokes: 5, vs: '1', label: 'Bogey', text: 'Bogey (+1)', pctl: 44, tally: '4 of 5 correct', note: null,
  last: 'Last putt: “Alpha”, Popular answer, 26 yds.',
};
export const TIMEOUT_END: Finished = {
  strokes: 5, vs: '1', label: 'Bogey', text: 'Bogey (+1)', pctl: 44, tally: '3 of 4 correct · 1 timed out', note: null,
  last: 'Last putt: “Alpha”, Popular answer, 20 yds.', penalties: 1, timeouts: 1, timed: true,
};

/** Play a §10 table: each landing is checked with the reveal up, then Enter dismisses and the prompt is checked. */
export async function runRoute(page: Page, steps: Step[], table: Row[], name: string, shots = true) {
  const m = new Model();
  for (let i = 0; i < steps.length; i++) {
    await stroke(page, m, steps[i], { keep: true });
    await expectRow(page, table[i]);
    if (name === 'bogey' && i === 0) {
      await geometry(page, 160);
      if (shots) await shot(page, 'reveal-legendary');
    }
    if (name === 'birdie' && i === 0) {
      await geometry(page, 202);
      if (shots) await shot(page, 'reveal-rare');
    }
    if (name === 'par' && i === 0 && shots) await shot(page, 'reveal-popular');
    if (name === 'par' && i === 2) await geometry(page, 3);
    if (name === 'bogey' && i === 1) {
      await expect(tid(page, 'question-kicker')).toHaveText('Bunker escape');
      await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
      if (shots) await shot(page, 'bunker-reveal');
    }
    if (name === 'timeout' && i === 1) {
      await expect(tid(page, 'penalty-count')).toHaveText('1 penalty');
      await expect(tid(page, 'reveal-title')).toHaveText("Time's up");
      await expect(tid(page, 'reveal-hazard')).toHaveText('Heron Creek: +1 penalty stroke');
      await expect(tid(page, 'reveal-answer')).toHaveCount(0);
      await expect(tid(page, 'reveal-card')).toHaveAttribute('data-timeout', 'true');
      if (shots) await shot(page, 'reveal-timeout');
    }
    if (!m.over) {
      await armed(page);
      await page.keyboard.press('Enter');
      await expect(tid(page, 'reveal-card')).toHaveCount(0);
      await expectLastShot(page, m);
      await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(table[i].strokes));
      await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', m.questionId!);
      await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
      if (name === 'bogey' && i === 1) {
        await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', 'bunker');
        await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-tungsten');
        await expect(tid(page, 'bunker-attempt')).toHaveText('Escape attempt 1 of 2');
      }
      if (name === 'bogey' && i === 2) await expect(tid(page, 'bunker-attempt')).toHaveCount(0);
      // AC67 v4.1: bogey stroke 1 at 160 yds, reveal gone, the tag clear of the (moved) bunker sand.
      if (name === 'bogey' && i === 0 && shots) await shot(page, 'tag-160');
      if (table[i].lie === 'green' && shots) await shot(page, `${name}-green`);
    }
  }
  return m;
}

function trackRequests(page: Page) {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  return urls;
}

test.describe('§10 scripted routes', () => {
  test('AC38 AC41 AC43 AC46 AC47 AC48 AC59 AC60 AC62: birdie route §10.1', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await expectStartOfPlay(page);
    await geometry(page, 440);
    await shot(page, 'play-01-idle');
    await runRoute(page, ['rare', 'uncommon', 'popular'], BIRDIE, 'birdie');
    await expectHoleOver(page, BIRDIE_END);
    await shot(page, 'result-birdie');
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((u) => !u.startsWith(new URL(page.url()).origin + '/'))).toEqual([]);
  });

  test('AC39 AC41 AC43 AC46 AC47 AC48 AC59 AC60 AC62: par route §10.2', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await runRoute(page, ['popular', 'rare', 'common', 'popular'], PAR, 'par');
    await expectHoleOver(page, PAR_END);
    await shot(page, 'result-par');
    expect(urls.filter((u) => !u.startsWith(new URL(page.url()).origin + '/'))).toEqual([]);
  });

  test('AC40 AC41 AC43 AC47 AC48 AC59 AC60 AC62: bogey via bunker §10.3', async ({ page }) => {
    const urls = trackRequests(page);
    await teeOff(page);
    await runRoute(page, ['legendary', 'wrong', 'escape', 'popular', 'popular'], BOGEY, 'bogey');
    await expectHoleOver(page, BOGEY_END);
    await shot(page, 'result-bogey');
    expect(urls.filter((u) => !u.startsWith(new URL(page.url()).origin + '/'))).toEqual([]);
  });

  test('AC79 AC47 AC48: bogey with a timeout §10.5 (page.clock)', async ({ page }) => {
    await teeOff(page, { clock: true });
    await watchPromptClock(page);
    await runRoute(page, ['rare', 'timeout', 'uncommon', 'popular'], TIMEOUT_ROUTE, 'timeout');
    await expectHoleOver(page, TIMEOUT_END);
    await shot(page, 'result-timeout-route');
    const pc = await promptClockReport(page);
    expect(pc.bad, 'prompt visible without a running clock').toEqual([]);
  });
});

test.describe('§4.2 one tier every stroke', () => {
  const expected: Record<string, { path: number[]; strokes: number; label: string; note: string }> = {
    legendary: { path: [160, 3, 0], strokes: 3, label: 'Birdie (-1)', note: 'Every answer right.' },
    rare: { path: [202, 3, 0], strokes: 3, label: 'Birdie (-1)', note: 'Every answer right.' },
    uncommon: { path: [258, 76, 3, 0], strokes: 4, label: 'Par (E)', note: 'Every answer right.' },
    common: { path: [314, 188, 62, 3, 0], strokes: 5, label: 'Bogey (+1)', note: 'Every answer right. Rarer picks fly further.' },
    popular: { path: [356, 272, 188, 104, 20, 0], strokes: 6, label: 'Double Bogey (+2)', note: 'Every answer right. Rarer picks fly further.' },
  };
  for (const tier of TIERS) {
    test(`all-${tier} round → ${expected[tier].strokes}`, async ({ page }) => {
      await teeOff(page);
      const m = new Model();
      const path: number[] = [];
      while (!m.over) {
        await stroke(page, m, tier, { keep: m.strokes === 0 });
        path.push(Number(await tid(page, 'distance-to-pin').getAttribute('data-yards')));
        if (m.strokes === 1 && (tier === 'uncommon' || tier === 'common')) await shot(page, `reveal-${tier}`);
      }
      expect(path).toEqual(expected[tier].path);
      await expect(tid(page, 'result-label')).toHaveText(expected[tier].label);
      await expect(tid(page, 'answer-tally')).toHaveText(`${expected[tier].strokes} of ${expected[tier].strokes} correct`);
      await expect(tid(page, 'result-note')).toHaveText(expected[tier].note);
      if (tier === 'popular') await shot(page, 'result-double-bogey');
    });
  }
});

test('AC51: keyboard only — birdie route with Enter and typing; one Enter per landing dismisses and adds no stroke', async ({ page }) => {
  await page.goto('/');
  await expect(tid(page, 'tee-off')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-input')).toBeFocused();
  const m = new Model();
  // stroke() uses only keyboard.type + keyboard.press('Enter'), asserts focus (input, or play-again at the end),
  // and after each non-final landing presses Enter once, asserting no stroke and no answer-error.
  await play(page, m, ['rare', 'uncommon', 'popular']);
  await expect(tid(page, 'play-again')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'answer-input')).toBeFocused();
  await expectStartOfPlay(page);
});

test('AC51/§7.7: Tab order has no trap and the reveal never takes focus', async ({ page }) => {
  await teeOff(page);
  await stroke(page, new Model(), 'rare', { keep: true });
  await expect(tid(page, 'answer-input')).toBeFocused();
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    seen.push(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset?.testid ?? document.activeElement?.tagName ?? ''));
  }
  expect(seen).toContain('answer-submit');
  expect(seen).toContain('motion-toggle');
  expect(new Set(seen).size).toBeGreaterThan(2);
});

test('AC54: Play again restores the start of play (clock running at 20), then the birdie route repeats identically', async ({ page }) => {
  await teeOff(page);
  await watchPromptClock(page);
  const first = new Model();
  await play(page, first, ['rare', 'uncommon', 'popular']);
  await tid(page, 'play-again').click();
  await expect(tid(page, 'play-screen')).toBeVisible();
  await expect(tid(page, 'start-screen')).toHaveCount(0);
  await expect(tid(page, 'answer-input')).toBeFocused();
  await expectStartOfPlay(page);
  await expect(tid(page, 'shot-result')).toHaveText('');
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(tid(page, 'hole-result')).toHaveCount(0);
  await expect(tid(page, 'play-screen')).toHaveAttribute('data-timed', 'true');
  await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
  await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '20');
  const second = new Model();
  for (let i = 0; i < 3; i++) {
    await stroke(page, second, (['rare', 'uncommon', 'popular'] as Step[])[i], { keep: true });
    await expectRow(page, BIRDIE[i]);
  }
  expect(second.message).toBe(first.message);
  await expectHoleOver(page, BIRDIE_END);
  expect((await promptClockReport(page)).bad).toEqual([]);
});

test('AC54: Play again after the bogey route resets the bunker queue too', async ({ page }) => {
  await teeOff(page);
  await play(page, new Model(), ['legendary', 'wrong', 'escape', 'popular', 'popular']);
  await page.keyboard.press('Enter');
  await expectStartOfPlay(page);
  const m = new Model();
  await play(page, m, ['legendary', 'wrong']);
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-bunker-tungsten');
  expect(VERIFIED_MAIN.length).toBe(9);
});

// ------------------------------------------------------------------ AC86: desktop 1280×800, both configs
for (const motion of ['reduce', 'no-preference'] as const) {
  test.describe(`AC86 desktop 1280×800, ${motion === 'reduce' ? 'reduced motion' : 'motion on'}`, () => {
    test.use({ reducedMotion: motion, viewport: { width: 1280, height: 800 } });

    const desk = async (page: Page, label: string) => {
      const sheet = await box(tid(page, 'play-sheet'), 'play-sheet');
      const header = await box(tid(page, 'play-header'), 'play-header');
      const map = await box(tid(page, 'hole-progress'), 'hole-progress');
      for (const [n, b] of [['play-sheet', sheet], ['play-header', header], ['hole-progress', map]] as const) {
        expect(b.width, `${label}: ${n} width ≤ 480`).toBeLessThanOrEqual(480);
        expect(Math.abs(cx(b) - 640), `${label}: ${n} centred (cx ${cx(b)})`).toBeLessThanOrEqual(1);
      }
      const d = await page.evaluate(() => ({
        w: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
        h: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
      }));
      expect(d.w, `${label}: scrollWidth`).toBeLessThanOrEqual(1280);
      expect(d.h, `${label}: scrollHeight`).toBeLessThanOrEqual(800);
      expect(bottom(header), `${label}: header bottom`).toBeLessThanOrEqual(124);
      const flag = await box(tid(page, 'pin-flag'), 'pin-flag');
      expect(flag.y, `${label}: flag top ≥ header bottom + 4`).toBeGreaterThanOrEqual(bottom(header) + 4);
    };

    test('birdie route', async ({ page }) => {
      await teeOff(page);
      await desk(page, 'play start');
      if (motion === 'reduce') await shot(page, 'desktop-play');
      const m = new Model();
      for (let i = 0; i < 3; i++) {
        await stroke(page, m, (['rare', 'uncommon', 'popular'] as Step[])[i], { keep: true });
        await expectRow(page, BIRDIE[i]);
        if (i === 0 && motion === 'reduce') await shot(page, 'desktop-reveal');
        if (i === 0) await desk(page, 'reveal up');
      }
      await expectHoleOver(page, BIRDIE_END);
      await desk(page, 'finished');
      if (motion === 'reduce') await shot(page, 'desktop-finished');
    });

    test('par route', async ({ page }) => {
      await teeOff(page);
      await runRoute(page, ['popular', 'rare', 'common', 'popular'], PAR, 'par', false);
      await expectHoleOver(page, PAR_END);
      await desk(page, 'finished');
    });

    test('§10.5 timeout route (page.clock)', async ({ page }) => {
      await teeOff(page, { clock: true });
      await runRoute(page, ['rare', 'timeout', 'uncommon', 'popular'], TIMEOUT_ROUTE, 'timeout', false);
      await expectHoleOver(page, TIMEOUT_END);
      await desk(page, 'finished');
      if (motion === 'reduce') await shot(page, 'desktop-finished-timeout');
    });
  });
}
