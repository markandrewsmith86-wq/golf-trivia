/**
 * Playtester support for M1 v3 (specs/M1.md, loop 3). Written from the spec only: the tier
 * function, clubs, bands, status texts, messages, reveal copy and result fields below are an
 * independent reference model of §1–§7, not an import of src/game. Answers are chosen from the
 * question fixture by tier (§10: first answer in file order with the required tier).
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Locator } from '@playwright/test';

export type TierId = 'legendary' | 'rare' | 'uncommon' | 'common' | 'popular';
export type Lie = 'tee' | 'fairway' | 'rough' | 'bunker' | 'green';
export type Club = 'driver' | 'iron' | 'wedge' | 'putter';
/** One scripted input: an answer tier, the wrong sentinel, or a (correct) bunker escape answer. */
export type Step = TierId | 'wrong' | 'escape';

export interface Answer { text: string; aliases: string[]; count?: number; fact?: string }
export interface Question { id: string; prompt: string; status: string; players?: number; answers: Answer[] }
interface Fixture { fixture: boolean; main: Question[]; bunker: Question[]; sampleScores: Record<string, number> }

export const FIXTURE: Fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), 'src/game/fixtures/m1-questions.json'), 'utf8'),
);
export const WRONG = 'xyzzy';
export const VERIFIED_MAIN = FIXTURE.main.filter((q) => q.status === 'verified');
export const DRAFT_IDS = FIXTURE.main.filter((q) => q.status !== 'verified').map((q) => q.id);
export const BUNKER = FIXTURE.bunker.filter((q) => q.status === 'verified');
export const SHOTS_DIR = resolve(process.cwd(), 'e2e/screenshots/M1');
mkdirSync(SHOTS_DIR, { recursive: true });

export const TIERS: TierId[] = ['legendary', 'rare', 'uncommon', 'common', 'popular'];

// §3.1, integer arithmetic only.
export function tierOf(c: number, n: number): TierId {
  if (100 * c < n) return 'legendary';
  if (100 * c < 5 * n) return 'rare';
  if (100 * c < 20 * n) return 'uncommon';
  if (100 * c <= 40 * n) return 'common';
  return 'popular';
}
const TIER_PCT: Record<TierId, number> = { legendary: 100, rare: 85, uncommon: 65, common: 45, popular: 30 };
export const TIER_NAME: Record<TierId, string> = {
  legendary: 'Legendary', rare: 'Rare', uncommon: 'Uncommon', common: 'Common', popular: 'Popular',
};
/** §7.5 framing lines. */
export const FRAMING: Record<TierId, string> = {
  legendary: 'Under 1% found this. Full power.',
  rare: 'A rare find: 85% of the club.',
  uncommon: 'Off the beaten track: 65% of the club.',
  common: 'Solid answer: 45% of the club.',
  popular: 'Safe and correct: 30% of the club.',
};
const LIE_NAME: Record<Lie, string> = { tee: 'Tee', fairway: 'Fairway', rough: 'Rough', bunker: 'Bunker', green: 'Green' };
const CLUB_MAX = { driver: 280, iron: 180, wedge: 100 } as const;
const CLUB_NAME: Record<Club, string> = { driver: 'Driver', iron: 'Iron', wedge: 'Wedge', putter: 'Putter' };

// §2
export function clubFor(r: number): Club {
  if (r <= 30) return 'putter';
  if (r <= 60) return 'wedge';
  if (r <= 84) return 'iron';
  return 'driver';
}
// §1.1
function bandAt(r: number): 'rough' | 'water' | 'bunker' | 'green' {
  if (r >= 341) return 'rough';
  if (r >= 201) return 'water';
  if (r >= 31) return 'bunker';
  return 'green';
}

/** §7.5 pct. */
export function pctText(count: number, players: number): string {
  const tenths = Math.floor((count * 1000 + Math.floor(players / 2)) / players);
  return `${Math.floor(tenths / 10)}.${tenths % 10}%`;
}
/** §7.6 percentile from sampleScores. */
export function percentileOf(score: number): number {
  let higher = 0;
  let total = 0;
  for (const [k, v] of Object.entries(FIXTURE.sampleScores)) {
    total += v;
    if (Number(k) > score) higher += v;
  }
  return Math.floor((100 * higher) / total);
}

export function answerOfTier(q: Question, tier: TierId): Answer {
  const a = q.answers.find((x) => tierOf(x.count!, q.players!) === tier);
  if (!a) throw new Error(`fixture: no ${tier} answer for ${q.id}`);
  return a;
}
export function questionById(id: string): Question {
  const q = [...FIXTURE.main, ...FIXTURE.bunker].find((x) => x.id === id);
  if (!q) throw new Error(`unknown question ${id}`);
  return q;
}

/** §7.5 reveal model. Absent fields must be absent from the DOM. */
export interface Reveal {
  title: string;
  answer: string;
  yards?: string;
  share?: string;
  note?: string;
  hazard?: string;
  fact?: string;
  size: 'hero' | 'card';
  holeOut: boolean;
  tier: string;
  correct: boolean;
}

/** Reference model of the hole (§1–§3, §7). */
export class Model {
  remaining = 440;
  lie: Lie = 'tee';
  strokes = 0;
  penalties = 0;
  mainIdx = 0;
  bunkerIdx = 0;
  attempt = 0;
  holed = false;
  pickedUp = false;
  answered = 0;
  correct = 0;
  message = '';
  tier = '';
  lastCorrect = false;
  distance = 0;
  nominal = 0;
  reveal: Reveal | null = null;
  served: string[] = [];

  get over() { return this.holed || this.pickedUp; }
  get club(): Club | 'none' {
    if (this.over) return 'none';
    return this.lie === 'bunker' ? 'wedge' : clubFor(this.remaining);
  }
  get lieId(): string { return this.holed ? 'holed' : this.pickedUp ? 'picked-up' : this.lie; }
  get lieText(): string { return this.holed ? 'Holed' : this.pickedUp ? 'Picked up' : LIE_NAME[this.lie]; }
  /** §7.3 visible status items, in order. */
  get statusTexts(): string[] {
    const out: string[] = [];
    if (!this.over) out.push(`${this.remaining} yds to pin`);
    out.push(this.lieText);
    if (!this.over) {
      if (this.lie === 'bunker') out.push('Wedge');
      else if (this.lie === 'rough') out.push(`${CLUB_NAME[clubFor(this.remaining)]} at 70%`);
      else out.push(CLUB_NAME[clubFor(this.remaining)]);
    }
    out.push(`Strokes ${this.strokes}`);
    if (this.penalties >= 1) out.push(this.penalties === 1 ? '1 penalty' : `${this.penalties} penalties`);
    return out;
  }
  get kicker(): string {
    if (this.lie === 'bunker') return 'Bunker escape';
    return this.strokes === 0 ? 'Shot 1 · Rarer answers fly further' : `Shot ${this.strokes + 1}`;
  }
  get questionId(): string | null {
    if (this.over) return null;
    if (this.lie === 'bunker') return BUNKER[this.bunkerIdx % BUNKER.length].id;
    return VERIFIED_MAIN[this.mainIdx].id;
  }
  get questionKind(): 'main' | 'bunker' { return this.lie === 'bunker' ? 'bunker' : 'main'; }
  private afterMove() { this.lie = this.remaining <= 30 ? 'green' : 'fairway'; }

  /** Apply one non-empty answer. `typed` is the raw input; `ans` the matched fixture answer (null if wrong). */
  apply(step: Step, typed: string, ans: Answer | null, players = 1000) {
    this.served.push(this.questionId!);
    const k = this.strokes + 1;
    this.strokes++;
    this.answered++;
    const quoted = (s: string) => `“${s}”`;
    const miss = (hazard: string, tier: string): Reveal => ({
      title: 'Not accepted', answer: quoted(typed.trim()), hazard, size: 'card', holeOut: false, tier, correct: false,
    });
    let msg: string;
    if (this.lie === 'bunker') {
      this.bunkerIdx++;
      this.tier = 'escape';
      if (step !== 'wrong') {
        this.correct++;
        this.lastCorrect = true;
        const before = this.remaining;
        this.remaining = Math.max(this.remaining - 50, 3);
        this.distance = before - this.remaining;
        this.nominal = 50;
        this.afterMove();
        this.attempt = 0;
        msg = `Out of the bunker. ${this.remaining} yds to pin, ${LIE_NAME[this.lie]}.`;
        this.reveal = {
          title: 'Escaped', answer: quoted(ans!.text), yards: `+${this.distance} yds`, note: 'Back in play.',
          size: 'card', holeOut: false, tier: 'escape', correct: true,
        };
      } else if (this.attempt === 1) {
        this.lastCorrect = false;
        this.attempt = 2;
        this.distance = 0;
        this.nominal = 0;
        msg = 'Still in the bunker. One more escape attempt.';
        this.reveal = miss('Still in the bunker', 'escape');
      } else {
        this.lastCorrect = false;
        this.attempt = 0;
        this.lie = 'fairway';
        this.distance = 0;
        this.nominal = 0;
        msg = `Ball dropped out of the bunker. ${this.remaining} yds to pin, Fairway.`;
        this.reveal = miss('Dropped out of the bunker', 'escape');
      }
    } else {
      this.mainIdx++;
      if (step === 'wrong') {
        this.lastCorrect = false;
        this.tier = 'miss';
        this.distance = 0;
        this.nominal = 0;
        const r = this.remaining;
        const band = bandAt(r);
        if (band === 'rough') {
          this.lie = 'rough';
          msg = `Not accepted. In the rough: next shot at 70%. ${r} yds to pin.`;
          this.reveal = miss('Gorse rough: next shot at 70%', 'miss');
        } else if (band === 'water') {
          this.strokes++;
          this.penalties++;
          this.lie = 'fairway';
          msg = `Not accepted. In the water: 1 penalty stroke, ball dropped. ${r} yds to pin.`;
          this.reveal = miss('Heron Creek: +1 penalty stroke', 'miss');
        } else if (band === 'bunker') {
          this.lie = 'bunker';
          this.attempt = 1;
          msg = `Not accepted. In the bunker: answer the escape question. ${r} yds to pin.`;
          this.reveal = miss('Bunker: escape question next', 'miss');
        } else {
          msg = `Not accepted. Missed putt. ${r} yds to pin.`;
          this.reveal = miss('Missed putt', 'miss');
        }
      } else {
        this.correct++;
        this.lastCorrect = true;
        const tier = step as TierId;
        this.tier = tier;
        const club = clubFor(this.remaining);
        const share = `${pctText(ans!.count!, players)} of players gave this answer`;
        if (club === 'putter') {
          this.holed = true;
          this.distance = this.remaining;
          this.nominal = this.remaining;
          this.remaining = 0;
          msg = `${TIER_NAME[tier]} answer. Holed out in ${this.strokes}.`;
          const title = this.strokes === 3 ? 'Birdie!' : this.strokes === 4 ? 'Par!' : 'Holed!';
          this.reveal = {
            title, answer: quoted(ans!.text), yards: `Putt ${this.distance} yds`, share,
            note: `${TIER_NAME[tier]} answer, holed in ${this.strokes}.`, fact: ans!.fact,
            size: 'hero', holeOut: true, tier, correct: true,
          };
        } else {
          const lf = this.lie === 'rough' ? 70 : 100;
          const nominal = Math.floor((CLUB_MAX[club] * TIER_PCT[tier] * lf + 5000) / 10000);
          const before = this.remaining;
          this.remaining = Math.max(this.remaining - nominal, 3);
          this.distance = before - this.remaining;
          this.nominal = nominal;
          this.afterMove();
          const capped = nominal > this.distance ? ', stopped pin-high' : '';
          msg = `${TIER_NAME[tier]} answer. ${CLUB_NAME[club]} ${this.distance} yds${capped}. ${this.remaining} yds to pin, ${LIE_NAME[this.lie]}.`;
          this.reveal = {
            title: TIER_NAME[tier], answer: quoted(ans!.text), yards: `+${this.distance} yds`, share, note: FRAMING[tier],
            fact: ans!.fact, size: tier === 'legendary' || tier === 'rare' ? 'hero' : 'card', holeOut: false, tier, correct: true,
          };
        }
      }
    }
    this.message = `Stroke ${k}: ${msg}`;
    if (!this.holed && this.strokes >= 9) {
      this.strokes = 9;
      this.pickedUp = true;
      this.message += ' Picked up after 9 strokes.';
    }
  }

  get result() {
    const vs = this.strokes - 4;
    const vsText = vs === 0 ? 'E' : vs > 0 ? `+${vs}` : `${vs}`;
    const labels: Record<number, string> = {
      3: 'Birdie', 4: 'Par', 5: 'Bogey', 6: 'Double Bogey', 7: 'Triple Bogey', 8: 'Quadruple Bogey', 9: 'Quintuple Bogey',
    };
    const label = this.pickedUp ? 'Picked up' : labels[this.strokes];
    const note = this.correct === this.answered && this.answered >= 1
      ? (this.strokes <= 4 ? 'Every answer right.' : 'Every answer right. Rarer picks fly further.')
      : null;
    return { label, vs, vsText, note, tally: `${this.correct} of ${this.answered} correct` };
  }
}

export const tid = (page: Page, id: string): Locator => page.getByTestId(id);

export const DISPLAY_STACK = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif';

// ---------------------------------------------------------------- geometry
export interface Box { x: number; y: number; width: number; height: number }
export const right = (b: Box) => b.x + b.width;
export const bottom = (b: Box) => b.y + b.height;
export const cy = (b: Box) => b.y + b.height / 2;
export const cx = (b: Box) => b.x + b.width / 2;
/** Strict intersection (touching edges do not count). */
export const intersects = (a: Box, b: Box) =>
  a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);

export async function box(l: Locator, label = 'element'): Promise<Box> {
  const b = await l.boundingBox();
  expect(b, `${label} has a box`).toBeTruthy();
  return b!;
}
export async function boxes(page: Page, id: string): Promise<{ b: Box; label: string }[]> {
  const out: { b: Box; label: string }[] = [];
  for (const [i, l] of (await tid(page, id).all()).entries()) {
    const b = await l.boundingBox();
    if (b) out.push({ b, label: `${id}[${i}]${(await l.getAttribute('data-yards')) ?? (await l.getAttribute('data-band')) ?? ''}` });
  }
  return out;
}

/** Choose the text to type for a step, from the question currently shown (read from the DOM). */
export async function chooseAnswer(page: Page, step: Step): Promise<{ text: string; ans: Answer | null; q: Question }> {
  const prompt = tid(page, 'question-prompt');
  const id = (await prompt.getAttribute('data-question-id'))!;
  const kind = await prompt.getAttribute('data-question-kind');
  const q = questionById(id);
  if (step === 'wrong') return { text: WRONG, ans: null, q };
  if (kind === 'bunker' || step === 'escape') {
    if (kind !== 'bunker') throw new Error(`escape step on a main question ${id}`);
    return { text: q.answers[0].text, ans: q.answers[0], q };
  }
  const a = answerOfTier(q, step);
  return { text: a.text, ans: a, q };
}

/** §7.5: the reveal's children match the model; absent fields are absent. */
export async function expectReveal(page: Page, rv: Reveal) {
  const card = tid(page, 'reveal-card');
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('data-tier', rv.tier);
  await expect(card).toHaveAttribute('data-correct', String(rv.correct));
  await expect(card).toHaveAttribute('data-size', rv.size);
  if (rv.holeOut) await expect(card).toHaveAttribute('data-hole-out', 'true');
  else expect(await card.getAttribute('data-hole-out')).toBeNull();
  await expect(tid(page, 'reveal-title')).toHaveText(rv.title);
  await expect(tid(page, 'reveal-answer')).toHaveText(rv.answer);
  await expect(tid(page, 'reveal-dismiss')).toHaveText('Close');
  for (const [key, id] of [
    ['yards', 'reveal-yards'], ['share', 'reveal-share'], ['note', 'reveal-note'], ['hazard', 'reveal-hazard'], ['fact', 'reveal-fact'],
  ] as const) {
    const v = rv[key];
    if (v) await expect(tid(page, id), id).toHaveText(v);
    else await expect(tid(page, id), `${id} absent`).toHaveCount(0);
  }
}

/** Visible status-row item texts, in order (hidden items excluded). */
export async function visibleStatus(page: Page): Promise<string[]> {
  return tid(page, 'status-row').locator('li').evaluateAll((lis) =>
    lis.filter((li) => !(li as HTMLElement).hidden && getComputedStyle(li).display !== 'none').map((li) => (li.textContent ?? '').trim()),
  );
}

/** Assert every §7 hook matches the model. */
export async function expectState(page: Page, m: Model) {
  const hp = tid(page, 'hole-progress');
  await expect(hp).toHaveAttribute('data-state', m.strokes === 0 ? /^(idle|landed)$/ : 'landed');
  await expect(hp).toHaveAttribute('role', 'progressbar');
  await expect(hp).toHaveAttribute('aria-label', 'Hole progress');
  await expect(hp).toHaveAttribute('aria-valuemax', '440');
  await expect(hp).toHaveAttribute('aria-valuemin', '0');
  await expect(hp).toHaveAttribute('aria-valuenow', String(m.holed ? 440 : 440 - m.remaining));
  await expect(hp).toHaveAttribute(
    'aria-valuetext',
    m.holed ? 'Holed' : m.pickedUp ? `Picked up, ${m.remaining} yds to pin` : `${m.remaining} yds to pin`,
  );
  // Status row (§7.3).
  const yards = m.holed ? 0 : m.remaining;
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(m.strokes));
  await expect(tid(page, 'stroke-count')).toHaveText(`Strokes ${m.strokes}`);
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', String(m.penalties));
  if (m.penalties === 0) await expect(tid(page, 'penalty-count')).toBeHidden();
  else await expect(tid(page, 'penalty-count')).toHaveText(m.penalties === 1 ? '1 penalty' : `${m.penalties} penalties`);
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', String(yards));
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', m.lieId);
  await expect(tid(page, 'lie')).toHaveText(m.lieText);
  await expect(tid(page, 'club')).toHaveAttribute('data-club', m.club);
  if (m.over) {
    await expect(tid(page, 'distance-to-pin')).toBeHidden();
    await expect(tid(page, 'club')).toBeHidden();
  } else {
    await expect(tid(page, 'distance-to-pin')).toHaveText(`${m.remaining} yds to pin`);
  }
  expect(await visibleStatus(page)).toEqual(m.statusTexts);
  // Map hooks.
  await expect(tid(page, 'ball-marker')).toHaveAttribute('data-yards', String(yards));
  await expect(tid(page, 'ball-tag')).toHaveText(m.holed ? 'Holed' : `${m.remaining} yds`);
  if (!m.over) {
    await expect(tid(page, 'question-card')).toHaveCount(1);
    await expect(tid(page, 'question-kicker')).toHaveText(m.kicker);
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', m.questionId!);
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', m.questionKind);
    await expect(tid(page, 'question-prompt')).toHaveText(questionById(m.questionId!).prompt);
    await expect(tid(page, 'answer-input')).toHaveValue('');
    await expect(tid(page, 'answer-submit')).toHaveText('Hit');
  } else {
    // §7.6 / AC47: removed, not disabled.
    for (const id of ['question-card', 'question-prompt', 'answer-input', 'answer-submit', 'answer-error']) {
      await expect(tid(page, id), `${id} removed at hole end`).toHaveCount(0);
    }
  }
  if (m.lie === 'bunker' && !m.over) {
    await expect(tid(page, 'bunker-attempt')).toHaveText(`Escape attempt ${m.attempt} of 2`);
    await expect(tid(page, 'bunker-attempt')).toHaveAttribute('data-attempt', String(m.attempt));
  } else {
    await expect(tid(page, 'bunker-attempt')).toHaveCount(0);
  }
  const res = tid(page, 'shot-result');
  await expect(res).toHaveAttribute('role', 'status');
  await expect(res).toHaveAttribute('aria-live', 'polite');
  if (m.strokes === 0) {
    await expect(res).toHaveText('');
    expect(await res.getAttribute('data-distance')).toBeNull();
    expect(await res.getAttribute('data-nominal')).toBeNull();
    await expect(tid(page, 'reveal-card')).toHaveCount(0);
  } else {
    await expect(res).toHaveText(m.message);
    await expect(res).toHaveAttribute('data-tier', m.tier);
    await expect(res).toHaveAttribute('data-correct', String(m.lastCorrect));
    await expect(res).toHaveAttribute('data-distance', String(m.distance));
    await expect(res).toHaveAttribute('data-nominal', String(m.nominal));
    await expectReveal(page, m.reveal!);
  }
  if (m.over) {
    const r = m.result;
    const hr = tid(page, 'hole-result');
    await expect(hr).toHaveAttribute('data-strokes', String(m.strokes));
    await expect(hr).toHaveAttribute('data-penalties', String(m.penalties));
    await expect(hr).toHaveAttribute('data-vs-par', String(r.vs));
    await expect(hr).toHaveAttribute('data-label', r.label);
    await expect(hr).toHaveAttribute('data-picked-up', String(m.pickedUp));
    await expect(tid(page, 'result-kicker')).toHaveText('Hole complete');
    await expect(tid(page, 'result-score')).toHaveText(String(m.strokes));
    await expect(tid(page, 'result-label')).toHaveText(`${r.label} (${r.vsText})`);
    await expect(tid(page, 'result-percentile')).toHaveText(`Better than ${percentileOf(m.strokes)}% of players`);
    await expect(tid(page, 'result-sample-note')).toHaveText('Sample data: 1,000 practice players (M1)');
    const tally = tid(page, 'answer-tally');
    await expect(tally).toHaveText(r.tally);
    await expect(tally).toHaveAttribute('data-correct', String(m.correct));
    await expect(tally).toHaveAttribute('data-answered', String(m.answered));
    if (r.note) await expect(tid(page, 'result-note')).toHaveText(r.note);
    else await expect(tid(page, 'result-note')).toHaveCount(0);
    await expect(tid(page, 'play-again')).toBeVisible();
    await expect(tid(page, 'play-again')).toHaveText('Play again');
    await expect(tid(page, 'play-again')).toBeFocused();
  } else {
    await expect(tid(page, 'hole-result')).toHaveCount(0);
    await expect(tid(page, 'play-again')).toHaveCount(0);
    await expect(tid(page, 'answer-input')).toBeFocused();
  }
}

/**
 * Checks run in every landed state the routes visit:
 *  AC43 — no "+0 yds" in the page text;
 *  AC57 — header bottom ≤ 124, sheet bottom = viewport bottom ±1, sheet height ≤ 232 (≤ 320 at hole end, §7.2);
 *  AC60 — ball-tag clear of every sign, lamp, flag and plate, and between header bottom and sheet top.
 */
export async function checkLanded(page: Page, label: string, over: boolean) {
  const text = await page.evaluate(() => document.body.innerText);
  expect(text, `${label}: "+0 yds" in page text`).not.toContain('+0 yds');
  const vp = page.viewportSize()!;
  const header = await box(tid(page, 'play-header'), 'play-header');
  const sheet = await box(tid(page, 'play-sheet'), 'play-sheet');
  expect(bottom(header), `${label}: play-header bottom`).toBeLessThanOrEqual(124);
  expect(Math.abs(bottom(sheet) - vp.height), `${label}: play-sheet bottom`).toBeLessThanOrEqual(1);
  expect(sheet.height, `${label}: play-sheet height`).toBeLessThanOrEqual(over ? 320 : 232);
  const tag = await tid(page, 'ball-tag').boundingBox();
  expect(tag, `${label}: ball-tag rendered`).toBeTruthy();
  const obstacles = [
    ...(await boxes(page, 'yard-sign')),
    ...(await boxes(page, 'map-lamp')),
    ...(await boxes(page, 'pin-flag')),
    ...(await boxes(page, 'hazard-label')),
  ];
  expect(obstacles.length, `${label}: obstacles found`).toBeGreaterThanOrEqual(4 + 1 + 4 + 1);
  for (const o of obstacles) {
    expect(intersects(tag!, o.b), `${label}: ball-tag ${JSON.stringify(tag)} overlaps ${o.label} ${JSON.stringify(o.b)}`).toBe(false);
  }
  expect(tag!.y, `${label}: ball-tag top vs header bottom`).toBeGreaterThanOrEqual(bottom(header));
  expect(bottom(tag!), `${label}: ball-tag bottom vs sheet top`).toBeLessThanOrEqual(sheet.y);
}

export async function teeOff(page: Page) {
  await page.goto('/');
  await expect(tid(page, 'start-screen')).toBeVisible();
  await expect(tid(page, 'tee-off')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'play-screen')).toBeVisible();
  await expect(tid(page, 'answer-input')).toBeFocused();
}

export async function expectStartOfPlay(page: Page) {
  await expectState(page, new Model());
  await expect(tid(page, 'hole-name')).toHaveText('Gorsemoor Links — Hole 1, The Creek');
  await expect(tid(page, 'hole-par')).toHaveText('Par 4');
  await expect(tid(page, 'hole-par')).toHaveAttribute('data-par', '4');
  await expect(tid(page, 'hole-yardage')).toHaveText('440 yds');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-roi-counties');
}

/**
 * Play one stroke: type the chosen answer and submit (Enter by default, or click Hit),
 * update the model and assert every hook plus the landed-state layout checks. Returns the typed text.
 */
export async function stroke(page: Page, m: Model, step: Step, how: 'enter' | 'click' = 'enter', typedOverride?: string): Promise<string> {
  const { text, ans, q } = await chooseAnswer(page, step);
  const typed = typedOverride ?? text;
  if (how === 'click') {
    await tid(page, 'answer-input').fill(typed);
    await tid(page, 'answer-submit').click();
  } else {
    await page.keyboard.type(typed);
    await page.keyboard.press('Enter');
  }
  m.apply(step, typed, ans, q.players ?? 1000);
  await expectState(page, m);
  await checkLanded(page, `after stroke ${m.answered} (${step})`, m.over);
  return typed;
}

export async function play(page: Page, m: Model, steps: Step[]) {
  for (const s of steps) await stroke(page, m, s);
}

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: resolve(SHOTS_DIR, `${name}.png`) });
}
