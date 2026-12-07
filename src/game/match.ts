/**
 * Deterministic answer matching for M1 (specs/M1.md §5): normalise, then exact match.
 * No fuzzy matching and no punctuation stripping (that is M3).
 */
import type { Answer } from './types';

/** NFD -> strip combining marks -> lowercase -> trim -> collapse whitespace runs. */
export function normalise(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** Normalised forms of an answer's text and every alias. */
export function formsOf(answer: Answer): string[] {
  return [answer.text, ...answer.aliases].map(normalise);
}

/**
 * The canonical answer the input matches, or null. An alias match returns its canonical
 * answer, so it scores with the canonical answer's count.
 */
export function matchAnswer(answers: readonly Answer[], input: string): Answer | null {
  const n = normalise(input);
  if (n === '') return null;
  return answers.find((a) => formsOf(a).includes(n)) ?? null;
}
