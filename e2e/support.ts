/**
 * Playtester support for M1 (specs/M1.md). Written from the spec only: the tier function,
 * distances, messages and state transitions below are an independent reference model of
 * §1–§7, not an import of src/game. Answers are chosen from the question fixture by tier.
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Locator } from '@playwright/test';

export type TierId = 'legendary' | 'rare' | 'uncommon' | 'common' | 'popular';
export type Lie = 'tee' | 'fairway' | 'rough' | 'bunker' | 'green';
export type Club = 'driver' | 'iron' | 'wedge' | 'putter';
/** One scripted input: an answer tier, any correct answer, the wrong sentinel, or a bunker escape answer. */
export type Step = TierId | 'any' | 'wrong' | 'escape';

interface Answer { text: string; aliases: string[]; count?: number }
interface Question { id: string; prompt: string; status: string; players?: number; answers: Answer[] }
interface Fixture { fixture: boolean; main: Question[]; bunker: Question[] }

export const FIXTURE: Fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), 'src/game/fixtures/m1-questions.json'), 'utf8'),
);
export const WRONG = 'xyzzy';
export const VERIFIED_MAIN = FIXTURE.main.filter((q) => q.status === 'verified');
export const BUNKER = FIXTURE.bunker.filter((q) => q.status === 'verified');
export const SHOTS_DIR = resolve(process.cwd(), 'e2e/screenshots/M1');
mkdirSync(SHOTS_DIR, { recursive: true });

// §3.1, integer arithmetic only.
export function tierOf(c: number, n: number): TierId {
  if (100 * c < n) return 'legendary';
  if (100 * c < 5 * n) return 'rare';
  if (100 * c < 20 * n) return 'uncommon';
  if (100 * c <= 40 * n) return 'common';
  return 'popular';
}
const TIER_PCT: Record<TierId, number> = { legendary: 100, rare: 85, uncommon: 65, common: 45, popular: 30 };
const TIER_NAME: Record<TierId, string> = {
  legendary: 'Legendary', rare: 'Rare', uncommon: 'Uncommon', common: 'Common', popular: 'Popular',
};
const LIE_NAME: Record<Lie, string> = { tee: 'Tee', fairway: 'Fairway', rough: 'Rough', bunker: 'Bunker', green: 'Green' };
const CLUB_MAX = { driver: 280, iron: 180, wedge: 100 } as const;
const CLUB_NAME: Record<Club, string> = { driver: 'Driver', iron: 'Iron', wedge: 'Wedge', putter: 'Putter' };

export function clubFor(r: number): Club {
  if (r <= 30) return 'putter';
  if (r <= 100) return 'wedge';
  if (r <= 180) return 'iron';
  return 'driver';
}

/** Find a fixture answer text of the given tier for a main question (first one in file order). */
export function answerOfTier(q: Question, tier: TierId): string {
  const a = q.answers.find((x) => tierOf(x.count!, q.players!) === tier);
  if (!a) throw new Error(`fixture: no ${tier} answer for ${q.id}`);
  return a.text;
}

export function questionById(id: string): Question {
  const q = [...FIXTURE.main, ...FIXTURE.bunker].find((x) => x.id === id);
  if (!q) throw new Error(`unknown question ${id}`);
  return q;
}

/** Reference model of the hole (§1–§3, §7.1). */
export class Model {
  remaining = 400;
  lie: Lie = 'tee';
  strokes = 0;
  penalties = 0;
  mainIdx = 0;
  bunkerIdx = 0;
  attempt = 0;
  holed = false;
  pickedUp = false;
  message = '';
  tier = '';
  distance = 0;

  get over() { return this.holed || this.pickedUp; }
  get club(): Club { return this.lie === 'bunker' ? 'wedge' : clubFor(this.remaining); }
  get clubText(): string {
    if (this.lie === 'bunker') return 'Wedge (bunker escape)';
    const c = clubFor(this.remaining);
    const base = c === 'putter' ? 'Putter' : `${CLUB_NAME[c]} (${CLUB_MAX[c]} yds)`;
    return this.lie === 'rough' ? `${base} — 70% from rough` : base;
  }
  get questionId(): string | null {
    if (this.over) return null;
    if (this.lie === 'bunker') return BUNKER[this.bunkerIdx % BUNKER.length].id;
    return VERIFIED_MAIN[this.mainIdx].id;
  }
  get questionKind(): 'main' | 'bunker' { return this.lie === 'bunker' ? 'bunker' : 'main'; }
  private afterMove() { this.lie = this.remaining <= 30 ? 'green' : 'fairway'; }

  /** Apply a judged outcome. For main questions pass the tier or 'wrong'; for bunker pass 'escape' or 'wrong'. */
  apply(step: TierId | 'wrong' | 'escape') {
    this.strokes++;
    if (this.lie === 'bunker') {
      this.bunkerIdx++;
      this.tier = 'escape';
      if (step !== 'wrong') {
        this.remaining = Math.max(this.remaining - 50, 3);
        this.distance = 50;
        this.afterMove();
        this.attempt = 0;
        this.message = `Out of the bunker. ${this.remaining} yds to pin, ${LIE_NAME[this.lie]}.`;
      } else if (this.attempt === 1) {
        this.attempt = 2;
        this.distance = 0;
        this.message = 'Still in the bunker. One more escape attempt.';
      } else {
        this.attempt = 0;
        this.lie = 'fairway';
        this.distance = 0;
        this.message = `Ball dropped out of the bunker. ${this.remaining} yds to pin, Fairway.`;
      }
    } else {
      this.mainIdx++;
      if (step === 'wrong') {
        this.tier = 'miss';
        this.distance = 0;
        const r = this.remaining;
        if (r >= 301) {
          this.lie = 'rough';
          this.message = `Not accepted. In the rough: next shot at 70%. ${r} yds to pin.`;
        } else if (r >= 181) {
          this.strokes++;
          this.penalties++;
          this.lie = 'fairway';
          this.message = `Not accepted. In the water: 1 penalty stroke, ball dropped. ${r} yds to pin.`;
        } else if (r >= 31) {
          this.lie = 'bunker';
          this.attempt = 1;
          this.message = `Not accepted. In the bunker: answer the escape question. ${r} yds to pin.`;
        } else {
          this.message = `Not accepted. Missed putt. ${r} yds to pin.`;
        }
      } else {
        const tier = step as TierId;
        this.tier = tier;
        const club = clubFor(this.remaining);
        if (club === 'putter') {
          this.holed = true;
          this.distance = this.remaining;
          this.remaining = 0;
          this.message = `${TIER_NAME[tier]} answer. Holed out in ${this.strokes}.`;
        } else {
          const lf = this.lie === 'rough' ? 70 : 100;
          const d = Math.floor((CLUB_MAX[club] * TIER_PCT[tier] * lf + 5000) / 10000);
          this.distance = d;
          this.remaining = Math.max(this.remaining - d, 3);
          this.afterMove();
          this.message = `${TIER_NAME[tier]} answer. ${CLUB_NAME[club]} ${d} yds. ${this.remaining} yds to pin, ${LIE_NAME[this.lie]}.`;
        }
      }
    }
    if (!this.holed && this.strokes >= 8) {
      this.strokes = 8; // §3.5: score is 8 even if a water penalty would make it 9
      this.pickedUp = true;
      this.message += ` Picked up after 8 strokes.`;
    }
  }

  get label(): { label: string; vs: number; vsText: string } {
    const vs = this.strokes - 4;
    const vsText = vs === 0 ? 'E' : vs > 0 ? `+${vs}` : `${vs}`;
    if (this.pickedUp) return { label: 'Picked up', vs, vsText };
    const labels: Record<number, string> = {
      3: 'Birdie', 4: 'Par', 5: 'Bogey', 6: 'Double Bogey', 7: 'Triple Bogey', 8: 'Quadruple Bogey',
    };
    return { label: labels[this.strokes], vs, vsText };
  }
}

export const tid = (page: Page, id: string): Locator => page.getByTestId(id);

/** Choose the text to type for a step, from the question currently shown (read from the DOM). */
export async function chooseAnswer(page: Page, step: Step): Promise<{ text: string; judged: TierId | 'wrong' | 'escape' }> {
  if (step === 'wrong') return { text: WRONG, judged: 'wrong' };
  const prompt = tid(page, 'question-prompt');
  const id = (await prompt.getAttribute('data-question-id'))!;
  const kind = await prompt.getAttribute('data-question-kind');
  const q = questionById(id);
  if (kind === 'bunker' || step === 'escape') return { text: q.answers[0].text, judged: 'escape' };
  if (step === 'any') {
    const a = q.answers[0];
    return { text: a.text, judged: tierOf(a.count!, q.players!) };
  }
  return { text: answerOfTier(q, step), judged: step };
}

/** Assert every §7 hook matches the model. */
export async function expectState(page: Page, m: Model) {
  await expect(tid(page, 'stroke-count')).toHaveAttribute('data-strokes', String(m.strokes));
  await expect(tid(page, 'stroke-count')).toHaveText(`Strokes: ${m.strokes}`);
  await expect(tid(page, 'penalty-count')).toHaveAttribute('data-penalties', String(m.penalties));
  await expect(tid(page, 'penalty-count')).toHaveText(`Penalties: ${m.penalties}`);
  const yards = m.holed ? 0 : m.remaining;
  await expect(tid(page, 'distance-to-pin')).toHaveAttribute('data-yards', String(yards));
  await expect(tid(page, 'distance-to-pin')).toHaveText(m.holed ? 'Holed' : `${m.remaining} yds to pin`);
  await expect(tid(page, 'hole-progress')).toHaveAttribute('aria-valuenow', String(m.holed ? 400 : 400 - m.remaining));
  if (!m.holed) {
    await expect(tid(page, 'lie')).toHaveAttribute('data-lie', m.lie);
    await expect(tid(page, 'lie')).toHaveText(LIE_NAME[m.lie]);
  }
  if (!m.over) {
    await expect(tid(page, 'club')).toHaveAttribute('data-club', m.club);
    await expect(tid(page, 'club')).toHaveText(m.clubText);
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-id', m.questionId!);
    await expect(tid(page, 'question-prompt')).toHaveAttribute('data-question-kind', m.questionKind);
  } else {
    await expect(tid(page, 'question-prompt')).toHaveCount(0);
    await expect(tid(page, 'answer-input')).toBeDisabled();
    await expect(tid(page, 'answer-submit')).toBeDisabled();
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
  } else {
    await expect(res).toHaveText(m.message);
    await expect(res).toHaveAttribute('data-tier', m.tier);
    // data-distance = yds moved. Not asserted for holing putts (spec does not define a putt's distance).
    if (!m.holed) await expect(res).toHaveAttribute('data-distance', String(m.distance));
  }
  if (m.over) {
    const s = m.label;
    const hr = tid(page, 'hole-result');
    await expect(hr).toHaveText(`Hole complete: ${m.strokes} strokes. ${s.label} (${s.vsText})`);
    await expect(hr).toHaveAttribute('data-strokes', String(m.strokes));
    await expect(hr).toHaveAttribute('data-vs-par', String(s.vs));
    await expect(hr).toHaveAttribute('data-label', s.label);
    await expect(hr).toHaveAttribute('data-picked-up', String(m.pickedUp));
    await expect(tid(page, 'play-again')).toBeVisible();
  } else {
    await expect(tid(page, 'hole-result')).toHaveCount(0);
    await expect(tid(page, 'play-again')).toHaveCount(0);
  }
}

export async function expectStartState(page: Page) {
  await expectState(page, new Model());
  await expect(tid(page, 'hole-name')).toHaveText('Gorsemoor Links — Hole 1, The Creek');
  await expect(tid(page, 'hole-par')).toHaveText('Par 4');
  await expect(tid(page, 'hole-par')).toHaveAttribute('data-par', '4');
  await expect(tid(page, 'hole-yardage')).toHaveText('400 yds');
  await expect(tid(page, 'club')).toHaveText('Driver (280 yds)');
  await expect(tid(page, 'lie')).toHaveText('Tee');
}

/**
 * Play one stroke: type the chosen answer and submit (Enter by default, or click Hit),
 * update the model and assert every hook. Returns the typed text.
 */
export async function stroke(page: Page, m: Model, step: Step, how: 'enter' | 'click' = 'enter'): Promise<string> {
  const { text, judged } = await chooseAnswer(page, step);
  const input = tid(page, 'answer-input');
  if (how === 'click') {
    await input.fill(text);
    await tid(page, 'answer-submit').click();
  } else {
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  }
  m.apply(judged);
  await expectState(page, m);
  return text;
}

export async function shot(page: Page, name: string) {
  await page.waitForTimeout(700); // let the 600 ms ball-marker transition settle
  await page.screenshot({ path: resolve(SHOTS_DIR, `${name}.png`) });
}
