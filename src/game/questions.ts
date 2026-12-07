/** Question bank for M1: the fixture, filtered to verified questions in file order (§6). */
import fixtureJson from './fixtures/m1-questions.json';
import { tierFor } from './rules';
import type { Answer, MainQuestion, QuestionBank, QuestionFixture, TierId } from './types';

export const fixture = fixtureJson as QuestionFixture;

/** Only `status: "verified"` questions are ever served (CLAUDE.md draft rule). */
export function bankFrom(f: QuestionFixture): QuestionBank {
  return {
    main: f.main.filter((q) => q.status === 'verified'),
    bunker: f.bunker.filter((q) => q.status === 'verified'),
  };
}

export const defaultBank: QuestionBank = bankFrom(fixture);

/** Tier of an accepted main-question answer. */
export function answerTier(question: MainQuestion, answer: Answer): TierId {
  return tierFor(answer.count ?? 0, question.players);
}

/** Accepted answers of a question that fall in the given tier (used by tests and scripts). */
export function answersOfTier(question: MainQuestion, tier: TierId): Answer[] {
  return question.answers.filter((a) => answerTier(question, a) === tier);
}
