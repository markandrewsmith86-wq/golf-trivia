import { describe, expect, it } from 'vitest';
import { matchAnswer, normalise } from './match';
import { defaultBank } from './questions';
import { initialState, submitAnswer } from './engine';

const counties = defaultBank.main[0];
const states = defaultBank.main[1];

describe('normalisation and matching (§5)', () => {
  it('normalise folds accents, case and whitespace', () => {
    expect(normalise('  kÉrry ')).toBe('kerry');
    expect(normalise('São  Tomé\tand Príncipe')).toBe('sao tome and principe');
    expect(normalise('   ')).toBe('');
  });

  it('AC18: "  kÉrry " matches Kerry', () => {
    expect(matchAnswer(counties.answers, '  kÉrry ')?.text).toBe('Kerry');
  });

  it('AC18: "KERRY" matches Kerry', () => {
    expect(matchAnswer(counties.answers, 'KERRY')?.text).toBe('Kerry');
  });

  it('AC18: "Kerr" does not match (no fuzzy matching in M1)', () => {
    expect(matchAnswer(counties.answers, 'Kerr')).toBeNull();
  });

  it('AC18: "Co. Kerry" does not match (not an alias, no punctuation stripping)', () => {
    expect(matchAnswer(counties.answers, 'Co. Kerry')).toBeNull();
  });

  it('AC18: "new   york" matches New York', () => {
    expect(matchAnswer(states.answers, 'new   york')?.text).toBe('New York');
  });

  it("AC18: \"Derry\" matches the Londonderry answer and scores with Londonderry's count", () => {
    const match = matchAnswer(counties.answers, 'Derry');
    expect(match?.text).toBe('Londonderry');
    const londonderry = counties.answers.find((a) => a.text === 'Londonderry')!;
    // Played through the engine: the shot's recorded count is the canonical answer's.
    const s = submitAnswer(initialState(), 'Derry');
    expect(s.ok).toBe(true);
    expect(s.state.lastShot?.count).toBe(londonderry.count);
    expect(s.state.lastShot?.tier).toBe('legendary');
  });
});
