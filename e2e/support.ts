/**
 * Playtester support for M1 v4.1 (specs/M1.md, loop 5; updated from the loop-4 v4 suite). Written from the spec only: the tier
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
/** One scripted input: an answer tier, the wrong sentinel, a (correct) bunker escape answer, or a timeout (needs page.clock). */
export type Step = TierId | 'wrong' | 'escape' | 'timeout';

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
// M2 §9 (M1 AC67 replaced by M2 AC56): the committed M1 screenshots stay untouched, so the M1 regression run
// writes its screenshots to the ignored results folder. M2 review screenshots go to e2e/screenshots/M2/.
export const SHOTS_DIR = resolve(process.cwd(), 'e2e/.results/M1-regression-shots');
export const M2_SHOTS_DIR = resolve(process.cwd(), 'e2e/screenshots/M2');
mkdirSync(M2_SHOTS_DIR, { recursive: true });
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

export const QUESTION_LIMIT_MS = 20_000;
export const REVEAL_MS = 6_000;
/** §7.5 v4.1: for the first 300 ms of a reveal every dismiss trigger is ignored (`data-armed="false"`). */
export const REVEAL_GUARD_MS = 300;
/** M2 loop 2 (critic must-fix 1): Play again ignores activations for 1000 ms after the result appears. */
export const PLAY_AGAIN_GUARD_MS = 1000;
export const QUESTION_READY = 'Next question in a moment. Press Enter to start now.';

/** §7.5 reveal model. Absent fields must be absent from the DOM. */
export interface Reveal {
  title: string;
  answer?: string;
  yards?: string;
  share?: string;
  note?: string;
  hazard?: string;
  fact?: string;
  size: 'hero' | 'card';
  tier: string;
  correct: boolean;
  timeout: boolean;
}

/** Reference model of the hole (§1–§3, §3.6, §7). */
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
  timeouts = 0;
  message = '';
  tier = '';
  lastCorrect = false;
  lastTimeout = false;
  distance = 0;
  nominal = 0;
  reveal: Reveal | null = null;
  lastPutt: string | null = null;
  /** §7.5 v4.1 `last-shot` text for the latest stroke (correct full shots only), shown once its reveal is dismissed. */
  lastShot: string | null = null;
  served: string[] = [];
  constructor(public timed = true) {}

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

  /** Apply one non-empty answer or a timeout. `typed` is the raw input; `ans` the matched fixture answer (null if wrong). */
  apply(step: Step, typed: string, ans: Answer | null, players = 1000) {
    this.served.push(this.questionId!);
    const k = this.strokes + 1;
    const timeout = step === 'timeout';
    const wrong = step === 'wrong' || timeout;
    this.strokes++;
    this.answered++;
    this.lastTimeout = timeout;
    if (timeout) this.timeouts++;
    const quoted = (s: string) => `“${s}”`;
    const miss = (hazard: string, tier: string): Reveal => (timeout
      ? { title: "Time's up", hazard, size: 'card', tier, correct: false, timeout: true }
      : { title: 'Not accepted', answer: quoted(typed.trim()), hazard, size: 'card', tier, correct: false, timeout: false });
    const NA = timeout ? "Time's up. " : 'Not accepted. ';
    const TU = timeout ? "Time's up. " : '';
    let msg: string;
    this.reveal = null;
    this.lastShot = null;
    if (this.lie === 'bunker') {
      this.bunkerIdx++;
      this.tier = 'escape';
      if (!wrong) {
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
          size: 'card', tier: 'escape', correct: true, timeout: false,
        };
      } else if (this.attempt === 1) {
        this.lastCorrect = false;
        this.attempt = 2;
        this.distance = 0;
        this.nominal = 0;
        msg = `${TU}Still in the bunker. One more escape attempt.`;
        this.reveal = miss('Still in the bunker', 'escape');
      } else {
        this.lastCorrect = false;
        this.attempt = 0;
        this.lie = 'fairway';
        this.distance = 0;
        this.nominal = 0;
        msg = `${TU}Ball dropped out of the bunker. ${this.remaining} yds to pin, Fairway.`;
        this.reveal = miss('Dropped out of the bunker', 'escape');
      }
    } else {
      this.mainIdx++;
      if (wrong) {
        this.lastCorrect = false;
        this.tier = 'miss';
        this.distance = 0;
        this.nominal = 0;
        const r = this.remaining;
        const band = bandAt(r);
        if (band === 'rough') {
          this.lie = 'rough';
          msg = `${NA}In the rough: next shot at 70%. ${r} yds to pin.`;
          this.reveal = miss('Gorse rough: next shot at 70%', 'miss');
        } else if (band === 'water') {
          this.strokes++;
          this.penalties++;
          this.lie = 'fairway';
          msg = `${NA}In the water: 1 penalty stroke, ball dropped. ${r} yds to pin.`;
          this.reveal = miss('Heron Creek: +1 penalty stroke', 'miss');
        } else if (band === 'bunker') {
          this.lie = 'bunker';
          this.attempt = 1;
          msg = `${NA}In the bunker: answer the escape question. ${r} yds to pin.`;
          this.reveal = miss('Bunker: escape question next', 'miss');
        } else {
          msg = `${NA}Missed putt. ${r} yds to pin.`;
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
          // §7.6 v4: no reveal at hole end; the last putt lives in result-last.
          this.lastPutt = `Last putt: ${quoted(ans!.text)}, ${TIER_NAME[tier]} answer, ${this.distance} yds.`;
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
          this.lastShot = `Last shot: ${quoted(ans!.text)}, ${pctText(ans!.count!, players)} of players.${ans!.fact ? ` ${ans!.fact}` : ''}`;
          this.reveal = {
            title: TIER_NAME[tier], answer: quoted(ans!.text), yards: `+${this.distance} yds`, share, note: FRAMING[tier],
            fact: ans!.fact, size: tier === 'legendary' || tier === 'rare' ? 'hero' : 'card', tier, correct: true, timeout: false,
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
    if (this.over) this.reveal = null;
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
    // §7.6 v4.1: ` · {T} timed out` appended when T ≥ 1.
    const tally = `${this.correct} of ${this.answered} correct${this.timeouts >= 1 ? ` · ${this.timeouts} timed out` : ''}`;
    return { label, vs, vsText, note, tally };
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
/** Gap between two boxes (0 if they touch or overlap). */
export const gapBetween = (a: Box, b: Box) => {
  const dx = Math.max(0, b.x - right(a), a.x - right(b));
  const dy = Math.max(0, b.y - bottom(a), a.y - bottom(b));
  return Math.hypot(dx, dy);
};

export async function box(l: Locator, label = 'element'): Promise<Box> {
  const b = await l.boundingBox();
  expect(b, `${label} has a box`).toBeTruthy();
  return b!;
}
export async function boxes(page: Page, id: string, onlyVisible = false): Promise<{ b: Box; label: string }[]> {
  const out: { b: Box; label: string }[] = [];
  for (const [i, l] of (await tid(page, id).all()).entries()) {
    if (onlyVisible && (await l.evaluate((el) => getComputedStyle(el).visibility === 'hidden'))) continue;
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
  if (step === 'timeout') return { text: '', ans: null, q };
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
  await expect(card).toHaveAttribute('data-timeout', String(rv.timeout));
  await expect(card).toHaveAttribute('data-size', rv.size);
  await expect(card).toHaveAttribute('data-anchor', /^(top|bottom)$/);
  await expect(card).toHaveAttribute('data-armed', /^(true|false)$/);
  await expect(card).toHaveAttribute('data-pinned', 'false');
  await expect(tid(page, 'reveal-pinned')).toHaveCount(0);
  await expect(tid(page, 'reveal-title')).toHaveText(rv.title);
  await expect(tid(page, 'reveal-dismiss')).toHaveText('Close');
  for (const [key, id] of [
    ['answer', 'reveal-answer'], ['yards', 'reveal-yards'], ['share', 'reveal-share'], ['note', 'reveal-note'], ['hazard', 'reveal-hazard'], ['fact', 'reveal-fact'],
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

/** The question of the model is shown with its clock running (after Tee off, Play again, or a dismissal). */
export async function expectPrompt(page: Page, m: Model) {
  await expect(tid(page, 'reveal-card')).toHaveCount(0);
  await expect(tid(page, 'question-ready')).toHaveCount(0);
  const p = tid(page, 'question-prompt');
  await expect(p).toHaveAttribute('data-question-id', m.questionId!);
  await expect(p).toHaveAttribute('data-question-kind', m.questionKind);
  await expect(p).toHaveText(questionById(m.questionId!).prompt);
  await expect(tid(page, 'question-kicker')).toHaveText(m.kicker);
  await expect(tid(page, 'answer-input')).toBeFocused();
  if (m.timed) {
    await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', /^(running|warning)$/);
    await expect(tid(page, 'timer-warning')).toHaveCount(0);
  } else {
    await expect(tid(page, 'question-timer')).toHaveCount(0);
  }
}

/** Assert every §7 hook matches the model. In a non-final landed state the reveal is up and the prompt hidden. */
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
  await expect(tid(page, 'play-screen')).toHaveAttribute('data-timed', String(m.timed));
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
    await expect(tid(page, 'answer-input')).toHaveValue('');
    await expect(tid(page, 'answer-submit')).toHaveText('Hit');
    await expect(tid(page, 'answer-input')).toBeFocused();
    if (m.strokes === 0) {
      await expectPrompt(page, m);
      if (m.timed) {
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '20');
      }
    } else {
      // §7.2 / §7.5 v4: while the reveal is up the next prompt is not rendered and its clock has not started.
      await expect(tid(page, 'question-prompt'), 'prompt hidden while the reveal is up').toHaveCount(0);
      await expect(tid(page, 'last-shot'), 'no last-shot while a reveal is up').toHaveCount(0);
      await expect(tid(page, 'question-ready')).toHaveText(QUESTION_READY);
      if (m.timed) {
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'paused');
        await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '20');
      }
    }
  } else {
    // §7.6 / AC47: removed, not disabled.
    for (const id of ['question-card', 'question-prompt', 'question-ready', 'answer-input', 'answer-submit', 'answer-error', 'question-timer', 'timer-warning']) {
      await expect(tid(page, id), `${id} removed at hole end`).toHaveCount(0);
    }
  }
  if (m.lie === 'bunker' && !m.over) {
    await expect(tid(page, 'bunker-attempt')).toHaveText(`Escape attempt ${m.attempt} of 2`);
    await expect(tid(page, 'bunker-attempt')).toHaveAttribute('data-attempt', String(m.attempt));
  } else {
    await expect(tid(page, 'bunker-attempt')).toHaveCount(0);
  }
  if (m.timed) await expect(tid(page, 'untimed-tag')).toHaveCount(0);
  else if (!m.over) await expect(tid(page, 'untimed-tag')).toHaveText('Untimed');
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
    await expect(res).toHaveAttribute('data-timeout', String(m.lastTimeout));
    await expect(res).toHaveAttribute('data-distance', String(m.distance));
    await expect(res).toHaveAttribute('data-nominal', String(m.nominal));
    if (m.reveal) await expectReveal(page, m.reveal);
    else await expect(tid(page, 'reveal-card'), 'no reveal at hole end').toHaveCount(0);
  }
  if (m.over) {
    const r = m.result;
    const hr = tid(page, 'hole-result');
    await expect(hr).toHaveAttribute('data-strokes', String(m.strokes));
    await expect(hr).toHaveAttribute('data-penalties', String(m.penalties));
    await expect(hr).toHaveAttribute('data-vs-par', String(r.vs));
    await expect(hr).toHaveAttribute('data-label', r.label);
    await expect(hr).toHaveAttribute('data-picked-up', String(m.pickedUp));
    await expect(hr).toHaveAttribute('data-timeouts', String(m.timeouts));
    await expect(hr).toHaveAttribute('data-timed', String(m.timed));
    await expect(tid(page, 'result-kicker')).toHaveText('Hole complete');
    // v4.1: result-timed-note is removed; an untimed round shows result-unranked in place of the percentile.
    await expect(tid(page, 'result-timed-note')).toHaveCount(0);
    await expect(tid(page, 'result-score')).toHaveText(String(m.strokes));
    await expect(tid(page, 'result-label')).toHaveText(`${r.label} (${r.vsText})`);
    if (m.timed) {
      await expect(tid(page, 'result-percentile')).toHaveText(`Better than ${percentileOf(m.strokes)}% of players`);
      await expect(tid(page, 'result-sample-note')).toHaveText('Sample data: 1,000 practice players (M1)');
      await expect(tid(page, 'result-unranked')).toHaveCount(0);
    } else {
      await expect(tid(page, 'result-unranked')).toHaveText('Untimed round · not ranked');
      await expect(tid(page, 'result-percentile')).toHaveCount(0);
      await expect(tid(page, 'result-sample-note')).toHaveCount(0);
    }
    await expect(tid(page, 'last-shot')).toHaveCount(0);
    const tally = tid(page, 'answer-tally');
    await expect(tally).toHaveText(r.tally);
    await expect(tally).toHaveAttribute('data-correct', String(m.correct));
    await expect(tally).toHaveAttribute('data-answered', String(m.answered));
    if (r.note) await expect(tid(page, 'result-note')).toHaveText(r.note);
    else await expect(tid(page, 'result-note')).toHaveCount(0);
    if (m.holed) await expect(tid(page, 'result-last')).toHaveText(m.lastPutt!);
    else await expect(tid(page, 'result-last')).toHaveCount(0);
    await expect(tid(page, 'play-again')).toBeVisible();
    await expect(tid(page, 'play-again')).toHaveText('Play again');
    await expect(tid(page, 'play-again')).toBeFocused();
    // Post-M1 fix (M2 loop 2: 1000 ms): Play again is guarded for PLAY_AGAIN_GUARD_MS after the result appears.
    if (CLOCKED.has(page) && (await tid(page, 'play-again').getAttribute('data-armed')) === 'false') await page.clock.runFor(PLAY_AGAIN_GUARD_MS);
    await expect(tid(page, 'play-again')).toHaveAttribute('data-armed', 'true');
  } else {
    await expect(tid(page, 'hole-result')).toHaveCount(0);
    await expect(tid(page, 'play-again')).toHaveCount(0);
  }
}

/**
 * AC60/AC82 placement checks for a reveal that is up: panel inside the band, ≥ 8 px from the ball and its tag,
 * anchored away from the ball, ≤ 208 px (≤ 232 with a fact), no visible hazard plate cut through,
 * and elementFromPoint at the ball and tag centres hits them (nothing over them).
 */
export async function checkRevealPlacement(page: Page, label: string) {
  const card = tid(page, 'reveal-card');
  const panel = await box(card, 'reveal-card');
  const header = await box(tid(page, 'play-header'));
  const sheet = await box(tid(page, 'play-sheet'));
  const ball = await box(tid(page, 'ball-marker'), 'ball-marker');
  const tag = await box(tid(page, 'ball-tag'), 'ball-tag');
  const hasFact = (await tid(page, 'reveal-fact').count()) > 0;
  expect(panel.y, `${label}: panel top ${panel.y} ≥ header bottom ${bottom(header)}`).toBeGreaterThanOrEqual(bottom(header) - 0.5);
  expect(bottom(panel), `${label}: panel bottom ${bottom(panel)} ≤ sheet top ${sheet.y}`).toBeLessThanOrEqual(sheet.y + 0.5);
  expect(panel.height, `${label}: panel height`).toBeLessThanOrEqual(hasFact ? 232 : 208);
  expect(gapBetween(panel, ball), `${label}: panel ${JSON.stringify(panel)} vs ball ${JSON.stringify(ball)}`).toBeGreaterThanOrEqual(8);
  expect(gapBetween(panel, tag), `${label}: panel ${JSON.stringify(panel)} vs ball-tag ${JSON.stringify(tag)}`).toBeGreaterThanOrEqual(8);
  // M2 §3.10 (M1 AC82 replaced by M2 AC45/AC51): always top-anchored; a visible sign is ≥ 8 px from the panel.
  await expect(card, `${label}: anchor`).toHaveAttribute('data-anchor', 'top');
  for (const p of await boxes(page, 'yard-sign', true)) {
    expect(gapBetween(p.b, panel), `${label}: visible ${p.label} within 8 px of the reveal`).toBeGreaterThanOrEqual(8);
  }
  const hits = await page.evaluate(() => {
    const out: Record<string, boolean> = {};
    for (const id of ['ball-tag', 'ball-marker']) {
      const el = document.querySelector(`[data-testid="${id}"]`)!;
      const r = el.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      // M2: ball-marker is a pointer-events:none box over the canvas ball, so the canvas is what is hit there.
      const view = document.querySelector('[data-testid="hole-view"]');
      out[id] = !!at && (at === el || el.contains(at) || (id === 'ball-marker' && at === view));
    }
    return out;
  });
  expect(hits['ball-tag'], `${label}: elementFromPoint at ball-tag centre`).toBe(true);
  expect(hits['ball-marker'], `${label}: elementFromPoint at ball-marker centre`).toBe(true);
}

/**
 * Checks run in every landed state the routes visit:
 *  AC43 — no "+0 yds" in the page text;
 *  AC57 — header bottom ≤ 124, sheet bottom = viewport bottom ±1, sheet height ≤ 232 (≤ 320 at hole end, §7.2);
 *  AC60 — ball-tag clear of every sign, lamp, flag and plate, and between header bottom and sheet top;
 *  AC60/AC82 — the reveal (if up) is placed away from the ball.
 */
export async function checkLanded(page: Page, label: string, m: Model) {
  const text = await page.evaluate(() => document.body.innerText);
  expect(text, `${label}: "+0 yds" in page text`).not.toContain('+0 yds');
  const vp = page.viewportSize()!;
  const header = await box(tid(page, 'play-header'), 'play-header');
  const sheet = await box(tid(page, 'play-sheet'), 'play-sheet');
  expect(bottom(header), `${label}: play-header bottom`).toBeLessThanOrEqual(124);
  expect(Math.abs(bottom(sheet) - vp.height), `${label}: play-sheet bottom`).toBeLessThanOrEqual(1);
  expect(sheet.height, `${label}: play-sheet height`).toBeLessThanOrEqual(m.over ? 320 : 232);
  const tag = await tid(page, 'ball-tag').boundingBox();
  expect(tag, `${label}: ball-tag rendered`).toBeTruthy();
  // M2 AC25 (M1 AC60 replaced): lamps, pin and hazard plates are canvas art; the tag must clear every visible
  // text-carrying overlay (yard signs, weather plate, minimap).
  const obstacles = [
    ...(await boxes(page, 'yard-sign', true)),
    ...(await boxes(page, 'weather-plate', true)),
    ...(await boxes(page, 'minimap', true)),
  ];
  for (const o of obstacles) {
    expect(intersects(tag!, o.b), `${label}: ball-tag ${JSON.stringify(tag)} overlaps ${o.label} ${JSON.stringify(o.b)}`).toBe(false);
  }
  expect(tag!.y, `${label}: ball-tag top vs header bottom`).toBeGreaterThanOrEqual(bottom(header));
  // M1's SVG sand-pixel check under the tag is replaced by the canvas checks of M2 AC25 (liePatch) and AC20.
  if (m.pickedUp) expect(intersects(tag!, sheet), `${label}: ball-tag vs sheet (pickup)`).toBe(false);
  else expect(bottom(tag!), `${label}: ball-tag bottom vs sheet top`).toBeLessThanOrEqual(sheet.y);
  if ((await tid(page, 'reveal-card').count()) > 0) await checkRevealPlacement(page, label);
}

/** `weather` (M2, default calm) and `query` (extra URL parameters, e.g. `&perf=1`) choose the URL. */
export interface TeeOffOpts { timer?: boolean; clock?: boolean; goto?: boolean; weather?: string; query?: string }

/** Load, optionally turn the timer off, and press Enter on Tee off. With `clock`, page.clock is installed first (§12). */
const CLOCKED = new WeakSet<Page>();
export const isClocked = (page: Page) => CLOCKED.has(page);
export async function teeOff(page: Page, opts: TeeOffOpts = {}) {
  if (opts.clock && !CLOCKED.has(page)) {
    await page.clock.install();
    CLOCKED.add(page);
  }
  await page.goto(`/?weather=${opts.weather ?? 'calm'}&debug=scene${opts.query ?? ''}`);
  await expect(tid(page, 'start-screen')).toBeVisible();
  if (CLOCKED.has(page)) {
    // After install the fake clock still flows with real time; pause it so only runFor moves time (§12).
    const t = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(t + 1000);
  }
  if (opts.timer === false) {
    await tid(page, 'timer-toggle').click();
    await expect(tid(page, 'timer-toggle')).toHaveText('Timer: Off');
    await tid(page, 'tee-off').focus();
  }
  await expect(tid(page, 'tee-off')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tid(page, 'play-screen')).toBeVisible();
  await expect(tid(page, 'answer-input')).toBeFocused();
}

export async function expectStartOfPlay(page: Page, m = new Model()) {
  await expectState(page, m);
  await expect(tid(page, 'hole-name')).toHaveText('Gorsemoor Links — Hole 1, The Creek');
  await expect(tid(page, 'hole-par')).toHaveText('Par 4');
  await expect(tid(page, 'hole-par')).toHaveAttribute('data-par', '4');
  await expect(tid(page, 'hole-yardage')).toHaveText('440 yds');
  await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', 'm1-roi-counties');
  if (m.timed) {
    await expect(tid(page, 'question-timer')).toHaveAttribute('data-timer-state', 'running');
    await expect(tid(page, 'question-timer')).toHaveAttribute('data-time-left', '20');
  }
}

/**
 * §10 v4.1: wait for the reveal's 300 ms guard to end (`reveal-card[data-armed="true"]`). On real time this waits;
 * under a paused page.clock it runs the clock up to the guard (300 ms is far inside the 6 s countdown).
 */
export async function armed(page: Page) {
  const card = tid(page, 'reveal-card');
  if ((await card.count()) === 0) return;
  if (CLOCKED.has(page) && (await card.getAttribute('data-armed')) === 'false') await page.clock.runFor(REVEAL_GUARD_MS);
  await expect(card).toHaveAttribute('data-armed', 'true');
}

/** §10 v4.1: once armed, Enter on a landing with the reveal up only dismisses it; the prompt, its clock and `last-shot` appear. */
export async function dismiss(page: Page, m: Model) {
  const strokes = await tid(page, 'stroke-count').getAttribute('data-strokes');
  if ((await tid(page, 'reveal-card').count()) > 0) {
    await armed(page);
    await page.keyboard.press('Enter');
  }
  await expectPrompt(page, m);
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', strokes!);
  await expect(tid(page, 'answer-error')).toHaveCount(0);
  await expectLastShot(page, m);
}

/** §7.5 v4.1 AC92: after a dismissal, `last-shot` shows exactly for a correct full shot (plain text, no live region). */
export async function expectLastShot(page: Page, m: Model) {
  const ls = tid(page, 'last-shot');
  if (m.lastShot && m.strokes > 0) {
    await expect(ls).toHaveText(m.lastShot);
    expect(await ls.getAttribute('role')).toBeNull();
    expect(await ls.getAttribute('aria-live')).toBeNull();
  } else {
    await expect(ls).toHaveCount(0);
  }
}

export interface StrokeOpts { how?: 'enter' | 'click'; typed?: string; keep?: boolean }

/**
 * Play one stroke: dismiss any reveal (Enter), type the chosen answer and submit (Enter by default, or click Hit),
 * or let the clock run out (`timeout`, needs page.clock). Update the model and assert every hook plus the landed
 * checks with the reveal up; then (unless `keep`) press Enter to dismiss and assert the prompt and running clock.
 */
export async function stroke(page: Page, m: Model, step: Step, opts: StrokeOpts = {}): Promise<string> {
  if (!m.over && m.strokes > 0 && (await tid(page, 'reveal-card').count()) > 0) await dismiss(page, m);
  const { text, ans, q } = await chooseAnswer(page, step);
  const typed = opts.typed ?? text;
  const motionOn = (await tid(page, 'motion-toggle').getAttribute('aria-pressed')) === 'true';
  if (step === 'timeout') {
    await page.clock.runFor(QUESTION_LIMIT_MS);
  } else if (opts.how === 'click') {
    await page.keyboard.type(typed);
    await tid(page, 'answer-submit').click();
  } else {
    await page.keyboard.type(typed);
    await page.keyboard.press('Enter');
  }
  // With page.clock installed and motion on, the flight (M2: 1500 ms) or miss effect (1000 ms) runs on the fake clock.
  if (CLOCKED.has(page) && motionOn) await page.clock.runFor(1600);
  m.apply(step, typed, ans, q.players ?? 1000);
  await expectState(page, m);
  await checkLanded(page, `after stroke ${m.answered} (${step})`, m);
  if (!opts.keep && !m.over) await dismiss(page, m);
  return typed;
}

export async function play(page: Page, m: Model, steps: Step[], opts: StrokeOpts = {}) {
  for (const s of steps) await stroke(page, m, s, opts);
}

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: resolve(SHOTS_DIR, `${name}.png`) });
}

/** Wait for the next animation frame in the page (real time). */
export const nextFrame = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

/**
 * Invariant monitor (owner rule): a prompt for an unanswered question is never visible unless its clock is running.
 * Samples on every DOM mutation and every animation frame. A violation is recorded when `question-prompt` is in the
 * DOM, `question-timer` exists, and its state is not running/warning — except during a flight/miss effect, when the
 * prompt on screen is the question just answered (the record notes that case separately as `inFlight`).
 */
export async function watchPromptClock(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __pc: { bad: string[]; inFlight: number; samples: number } };
    w.__pc = { bad: [], inFlight: 0, samples: 0 };
    const check = (src: string) => {
      w.__pc.samples++;
      const p = document.querySelector('[data-testid="question-prompt"]') as HTMLElement | null;
      const t = document.querySelector('[data-testid="question-timer"]') as HTMLElement | null;
      const hp = document.querySelector('[data-testid="hole-progress"]') as HTMLElement | null;
      if (!p || !t) return;
      const st = t.dataset.timerState;
      if (st === 'running' || st === 'warning') return;
      if (hp?.dataset.state === 'flying') { w.__pc.inFlight++; return; }
      w.__pc.bad.push(`${src}: prompt ${p.dataset.questionId} shown with timer ${st}:${t.dataset.timeLeft} (map ${hp?.dataset.state})`);
    };
    new MutationObserver(() => check('mutation')).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const loop = () => { check('frame'); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
}
export const promptClockReport = (page: Page) =>
  page.evaluate(() => (window as unknown as { __pc: { bad: string[]; inFlight: number; samples: number } }).__pc);

/** M2 §3.12 scene hook (needs `?debug=scene`): a snapshot of the last rendered frame. */
export interface SceneRect { x: number; y: number; w: number; h: number }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Scene = any;
export const scene = (page: Page): Promise<Scene> =>
  page.evaluate(() => (window as unknown as { __longShotScene: () => unknown }).__longShotScene());

/** M2 AC52 / M1 AC48 amended: the flag's scene rect (viewport px). */
export async function flagRect(page: Page): Promise<SceneRect> {
  const s = await scene(page);
  expect(s, 'scene hook present (?debug=scene)').toBeTruthy();
  return s.flag.rect as SceneRect;
}
