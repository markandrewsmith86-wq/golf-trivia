import { describe, expect, it } from 'vitest';
import { matchAnswer, normalise } from './match';
import { answerTier, fixture } from './questions';

const q1 = fixture.main.find((q) => q.id === 'm1-roi-counties')!;
const states = fixture.main.find((q) => q.id === 'm1-us-states-mno')!;

describe('normalisation and matching (§5)', () => {
  it('normalise folds accents, case and whitespace', () => {
    expect(normalise('  kÉrry ')).toBe('kerry');
    expect(normalise('new   york')).toBe('new york');
    expect(normalise('Éire')).toBe('eire');
  });

  it('AC23: "  kÉrry " and "KERRY" match Kerry; "Kerr" and "Co. Kerry" do not; "new   york" matches New York', () => {
    expect(matchAnswer(q1.answers, '  kÉrry ')?.text).toBe('Kerry');
    expect(matchAnswer(q1.answers, 'KERRY')?.text).toBe('Kerry');
    expect(matchAnswer(q1.answers, 'Kerr')).toBeNull();
    expect(matchAnswer(q1.answers, 'Co. Kerry')).toBeNull();
    expect(matchAnswer(states.answers, 'new   york')?.text).toBe('New York');
  });

  it('AC23: "Laoighis" matches Laois and scores with Laois\'s count (legendary)', () => {
    const m = matchAnswer(q1.answers, 'Laoighis');
    expect(m?.text).toBe('Laois');
    expect(m?.count).toBe(3);
    expect(answerTier(q1, m!)).toBe('legendary');
  });

  it('empty input matches nothing', () => {
    expect(matchAnswer(q1.answers, '   ')).toBeNull();
  });
});
