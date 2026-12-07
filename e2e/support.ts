/**
 * Playtester support for M1 v2 (specs/M1.md, loop 2). Written from the spec only: the tier
 * function, clubs, bands, messages, reveal text and result fields below are an independent
 * reference model of §1–§7, not an import of src/game. Answers are chosen from the question
 * fixture by tier (§10: first answer in file order with the required tier).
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
const LIE_NAME: Record<Lie, string> = { tee: 'Tee', fairway: 'Fairway', rough: 'Rough', bunker: 'Bunker', green: 'Green' };
const CLUB_MAX = { driver: 280, iron: 180, wedge: 100 } as const;
const CLUB_NAME: Record<Club, string> = { driver: 'Driver', iron: 'Iron', wedge: 'Wedge', putter: 'Putter' };

// §2 (v2 thresholds).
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

interface Reveal { title: string; answer: string; counter: string; share?: string; hazard?: string; fact?: string }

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
  distance = 0;
  nominal = 0;
  reveal: Reveal | null = null;
  served: string[] = [];

  get over() { return this.holed || this.pickedUp; }
  get club(): Club | 'none' {
    if (this.over) return 'none';
    return this.lie === 'bunker' ? 'wedge' : clubFor(this.remaining);
  }
  get clubText(): string {
    if (this.over) return '—';
    if (this.lie === 'bunker') return 'Wedge (bunker escape)';
    const c = clubFor(this.remaining);
    const base = c === 'putter' ? 'Putter' : `${CLUB_NAME[c]} (${CLUB_MAX[c]} yds)`;
    return this.lie === 'rough' ? `${base} — 70% from rough` : base;
  }
  get lieId(): string { return this.holed ? 'holed' : this.pickedUp ? 'picked-up' : this.lie; }
  get lieText(): string { return this.holed ? 'Holed' : this.pickedUp ? 'Picked up' : LIE_NAME[this.lie]; }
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
    let msg: string;
    if (this.lie === 'bunker') {
      this.bunkerIdx++;
      this.tier = 'escape';
      if (step !== 'wrong') {
        this.correct++;
        const before = this.remaining;
        this.remaining = Math.max(this.remaining - 50, 3);
        this.distance = before - this.remaining;
        this.nominal = 50;
        this.afterMove();
        this.attempt = 0;
        msg = `Out of the bunker. ${this.remaining} yds to pin, ${LIE_NAME[this.lie]}.`;
        this.reveal = { title: 'Escaped', answer: quoted(ans!.text), counter: `+${this.distance} yds` };
      } else if (this.attempt === 1) {
        this.attempt = 2;
        this.distance = 0;
        this.nominal = 0;
        msg = 'Still in the bunker. One more escape attempt.';
        this.reveal = { title: 'Not accepted', answer: quoted(typed.trim()), counter: '+0 yds', hazard: 'Still in the bunker' };
      } else {
        this.attempt = 0;
        this.lie = 'fairway';
        this.distance = 0;
        this.nominal = 0;
        msg = `Ball dropped out of the bunker. ${this.remaining} yds to pin, Fairway.`;
        this.reveal = { title: 'Not accepted', answer: quoted(typed.trim()), counter: '+0 yds', hazard: 'Dropped out of the bunker' };
      }
    } else {
      this.mainIdx++;
      if (step === 'wrong') {
        this.tier = 'miss';
        this.distance = 0;
        this.nominal = 0;
        const r = this.remaining;
        const band = bandAt(r);
        const miss = (hazard: string) => ({ title: 'Not accepted', answer: quoted(typed.trim()), counter: '+0 yds', hazard });
        if (band === 'rough') {
          this.lie = 'rough';
          msg = `Not accepted. In the rough: next shot at 70%. ${r} yds to pin.`;
          this.reveal = miss('Gorse rough: next shot at 70%');
        } else if (band === 'water') {
          this.strokes++;
          this.penalties++;
          this.lie = 'fairway';
          msg = `Not accepted. In the water: 1 penalty stroke, ball dropped. ${r} yds to pin.`;
          this.reveal = miss('Heron Creek: +1 penalty stroke');
        } else if (band === 'bunker') {
          this.lie = 'bunker';
          this.attempt = 1;
          msg = `Not accepted. In the bunker: answer the escape question. ${r} yds to pin.`;
          this.reveal = miss('Bunker: escape question next');
        } else {
          msg = `Not accepted. Missed putt. ${r} yds to pin.`;
          this.reveal = miss('Missed putt');
        }
      } else {
        this.correct++;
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
          this.reveal = { title: TIER_NAME[tier], answer: quoted(ans!.text), counter: 'Holed!', share, fact: ans!.fact };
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
          this.reveal = { title: TIER_NAME[tier], answer: quoted(ans!.text), counter: `+${this.distance} yds`, share, fact: ans!.fact };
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
    return { label, vs, vsText };
  }
}

export const tid = (page: Page, id: string): Locator => page.getByTestId(id);

export const DISPLAY_STACK = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif';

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

export async function expectReveal(page: Page, m: Model) {
  const rv = m.reveal!;
  const card = tid(page, 'reveal-card');
  await expect(card).toHaveCount(1);
  await expect(tid(page, 'reveal-title')).toHaveText(rv.title);
  await expect(tid(page, 'reveal-answer')).toHaveText(rv.answer);
  await expect(card.getByTestId('yardage-counter')).toHaveText(rv.counter);
  for (const [key, id] of [['share', 'reveal-share'], ['hazard', 'reveal-hazard'], ['fact', 'reveal-fact']] as const) {
    const v = rv[key];
    if (v) await expect(tid(page, id)).toHaveText(v);
    else await expect(tid(page, id)).toHaveCount(0);
  }
}

/** Assert every §7 hook matches the model. */
export async function expectState(page: Page, m: Model) {
  await expect(tid(page, 'hole-progress')).toHaveAttribute('data-state', m.strokes === 0 ? /^(idle|landed)$/ : 'landed');
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(m.strokes));
  await expect(tid(page, 'stroke-count')).toHaveText(`Strokes: ${m.strokes}`);
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', String(m.penalties));
  await expect(tid(page, 'penalty-count')).toHaveText(`Penalties: ${m.penalties}`);
  const yards = m.holed ? 0 : m.remaining;
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', String(yards));
  await expect(tid(page, 'distance-to-pin')).toHaveText(m.holed ? 'Holed' : `${m.remaining} yds to pin`);
  const hp = tid(page, 'hole-progress');
  await expect(hp).toHaveAttribute('role', 'progressbar');
  await expect(hp).toHaveAttribute('aria-label', 'Hole progress');
  await expect(hp).toHaveAttribute('aria-valuemax', '440');
  await expect(hp).toHaveAttribute('aria-valuemin', '0');
  await expect(hp).toHaveAttribute('aria-valuenow', String(m.holed ? 440 : 440 - m.remaining));
  await expect(hp).toHaveAttribute('aria-valuetext', m.holed ? 'Holed' : `${m.remaining} yds to pin`);
  await expect(tid(page, 'ball-marker')).toHaveAttribute('data-yards', String(yards));
  await expect(tid(page, 'ball-tag')).toHaveText(m.holed ? 'Holed' : `${m.remaining} yds`);
  await expect(tid(page, 'lie')).toHaveAttribute('data-lie', m.lieId);
  await expect(tid(page, 'lie')).toHaveText(m.lieText);
  await expect(tid(page, 'club')).toHaveAttribute('data-club', m.club);
  await expect(tid(page, 'club')).toHaveText(m.clubText);
  if (!m.over) {
    await expect(tid(page, 'question-card')).toHaveCount(1);
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', m.questionId!);
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', m.questionKind);
    await expect(tid(page, 'question-prompt')).toHaveText(questionById(m.questionId!).prompt);
    await expect(tid(page, 'answer-input')).toHaveValue('');
    await expect(tid(page, 'answer-submit')).toHaveText('Hit');
  } else {
    // §7.6 / AC43: removed, not disabled.
    await expect(tid(page, 'question-card')).toHaveCount(0);
    await expect(tid(page, 'question-prompt')).toHaveCount(0);
    await expect(tid(page, 'answer-input')).toHaveCount(0);
    await expect(tid(page, 'answer-submit')).toHaveCount(0);
    await expect(tid(page, 'answer-error')).toHaveCount(0);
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
    if (m.tier === 'escape' && m.reveal?.title === 'Not accepted') {
      // Wrong escape: the spec's data-tier list has `escape` for bunker strokes; `miss` also tolerated.
      await expect(res).toHaveAttribute('data-tier', /^(escape|miss)$/);
    } else {
      await expect(res).toHaveAttribute('data-tier', m.tier);
    }
    await expect(res).toHaveAttribute('data-distance', String(m.distance));
    await expect(res).toHaveAttribute('data-nominal', String(m.nominal));
    await expectReveal(page, m);
  }
  if (m.over) {
    const r = m.result;
    const hr = tid(page, 'hole-result');
    await expect(hr).toHaveAttribute('data-strokes', String(m.strokes));
    await expect(hr).toHaveAttribute('data-vs-par', String(r.vs));
    await expect(hr).toHaveAttribute('data-label', r.label);
    await expect(hr).toHaveAttribute('data-picked-up', String(m.pickedUp));
    await expect(tid(page, 'result-score')).toHaveText(String(m.strokes));
    await expect(tid(page, 'result-label')).toHaveText(`${r.label} (${r.vsText})`);
    await expect(tid(page, 'result-percentile')).toHaveText(`Better than ${percentileOf(m.strokes)}% of players`);
    await expect(tid(page, 'result-sample-note')).toHaveText('Sample data: 1,000 practice players (M1)');
    const tally = tid(page, 'answer-tally');
    await expect(tally).toHaveText(`${m.correct} of ${m.answered} answered correctly`);
    await expect(tally).toHaveAttribute('data-correct', String(m.correct));
    await expect(tally).toHaveAttribute('data-answered', String(m.answered));
    await expect(tid(page, 'play-again')).toBeVisible();
    await expect(tid(page, 'play-again')).toHaveText('Play again');
    await expect(tid(page, 'play-again')).toBeFocused();
    const st = await tid(page, 'result-score').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { size: parseFloat(cs.fontSize), family: cs.fontFamily };
    });
    expect(st.size).toBeGreaterThanOrEqual(64);
    expect(st.family).toBe(DISPLAY_STACK);
  } else {
    await expect(tid(page, 'hole-result')).toHaveCount(0);
    await expect(tid(page, 'play-again')).toHaveCount(0);
    await expect(tid(page, 'answer-input')).toBeFocused();
  }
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
 * update the model and assert every hook (waits for landing). Returns the typed text.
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
  return typed;
}

export async function play(page: Page, m: Model, steps: Step[]) {
  for (const s of steps) await stroke(page, m, s);
}

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: resolve(SHOTS_DIR, `${name}.png`) });
}
