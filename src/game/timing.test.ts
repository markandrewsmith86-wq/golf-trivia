import { describe, expect, it } from 'vitest';
import {
  PLAY_AGAIN_GUARD_MS,
  PLAY_AGAIN_QUIET_MS,
  playAgainAllows,
  playAgainArmAt,
  QUESTION_LIMIT_MS,
  REVEAL_MS,
  REVEAL_GUARD_MS,
  REVEAL_MIN_RESUME_MS,
  announceText,
  nextTickAt,
  questionLimitMs,
  revealDeadline,
  revealPause,
  revealResume,
  revealStart,
  revealTimer,
  timerAnnouncements,
  timerView,
} from './timing';

describe('question timer helper (§3.6, §7.9, §8.3)', () => {
  it('AC70: timerView(20000, e) at the listed elapsed times; timerAnnouncements; QUESTION_LIMIT_MS and REVEAL_MS', () => {
    const cases: [number, number, string, number | null][] = [
      [0, 20, 'running', null],
      [9999, 11, 'running', null],
      [10000, 10, 'warning', 10],
      [14999, 6, 'warning', 10],
      [15000, 5, 'warning', 5],
      [19999, 1, 'warning', 5],
      [20000, 0, 'expired', 5],
      [25000, 0, 'expired', 5],
    ];
    for (const [e, secondsLeft, state, warning] of cases) {
      expect(timerView(20000, e), String(e)).toEqual({ secondsLeft, state, warning });
    }
    expect(timerAnnouncements(20000)).toEqual([10000, 15000]);
    expect(QUESTION_LIMIT_MS).toBe(20000);
    expect(REVEAL_MS).toBe(6000);
    // The one helper that decides the limit (owner-confirmed: 20 s everywhere, escapes included).
    expect(questionLimitMs()).toBe(20000);
    expect(questionLimitMs({ lie: 'bunker', kind: 'bunker' })).toBe(20000);
    expect(questionLimitMs({ lie: 'green' })).toBe(20000);
  });

  it('every whole-second change and the warnings are scheduled: nextTickAt hits 1000, 2000 … 20000 exactly', () => {
    const ticks: number[] = [];
    for (let e = 0; e < 20000; e = nextTickAt(20000, e)) ticks.push(nextTickAt(20000, e));
    expect(ticks).toEqual(Array.from({ length: 20 }, (_, i) => (i + 1) * 1000));
    expect(nextTickAt(20000, 9999)).toBe(10000);
    expect(nextTickAt(20000, 25000)).toBe(20000);
    // The displayed number changes only at those ticks.
    for (let e = 0; e < 20000; e += 250) expect(timerView(20000, e).secondsLeft).toBe(timerView(20000, Math.floor(e / 1000) * 1000 + (e % 1000 ? 1 : 0)).secondsLeft);
  });

  it('announcement text names the shot: "Shot 3: 10 seconds left." / "Shot 3: 5 seconds left."; none above 10 s', () => {
    expect(announceText(3, 10)).toBe('Shot 3: 10 seconds left.');
    expect(announceText(3, 5)).toBe('Shot 3: 5 seconds left.');
    expect(announceText(3, null)).toBe('');
  });
});

describe('reveal timer helper (§7.5, §8.3)', () => {
  it('AC71: revealTimer: none → 6000; 2000–5000 → 9000; 1000–5500 → 10500; 5000–7000 → 9000 (2000 ms minimum); 1000–2000 and 3000–4000 → 8000; v4.1 hidden 1000–60000 → 65000, 5500–30000 → 32000, pin → null, untimed → null, REVEAL_GUARD_MS 300', () => {
    const p = (at: number) => ({ type: 'pause' as const, at });
    const r = (at: number) => ({ type: 'resume' as const, at });
    expect(revealTimer([])).toBe(6000);
    expect(revealTimer([p(2000), r(5000)])).toBe(9000);
    expect(revealTimer([p(1000), r(5500)])).toBe(10500);
    expect(revealTimer([p(5000), r(7000)])).toBe(9000);
    expect(revealTimer([p(1000), r(2000), p(3000), r(4000)])).toBe(8000);
    // v4.1: a hidden tab (or blurred window) is one more pause reason in the same merged stream.
    expect(revealTimer([p(1000), r(60000)])).toBe(65000);
    expect(revealTimer([p(5500), r(30000)])).toBe(32000); // the 2000 ms minimum
    // v4.1: a pin stops the countdown for good; an untimed round's reveal never goes by itself.
    const pin = (at: number) => ({ type: 'pin' as const, at });
    expect(revealTimer([pin(1000)])).toBeNull();
    expect(revealTimer([p(1000), pin(3000)])).toBeNull();
    expect(revealTimer([pin(1000), r(2000)])).toBeNull();
    expect(revealTimer([], { timed: false })).toBeNull();
    expect(revealTimer([], { timed: true })).toBe(6000);
    expect(REVEAL_GUARD_MS).toBe(300);
    // Still paused at the end: it never goes.
    expect(revealTimer([p(1000)])).toBe(Infinity);
    // An event at or after the removal changes nothing: it is gone by then.
    expect(revealTimer([p(6000), r(9000)])).toBe(6000);
  });

  it('the stateful steps behind it: start, pause, resume with max(left, 2000), deadline null while paused', () => {
    const c0 = revealStart(100);
    expect(revealDeadline(c0)).toBe(6100);
    const c1 = revealPause(c0, 5600); // 500 ms left
    expect(c1).toEqual({ leftMs: 500, runningSince: null });
    expect(revealDeadline(c1)).toBeNull();
    expect(revealPause(c1, 9000)).toBe(c1); // already paused
    const c2 = revealResume(c1, 9000);
    expect(c2).toEqual({ leftMs: REVEAL_MIN_RESUME_MS, runningSince: 9000 });
    expect(revealResume(c2, 9500)).toBe(c2); // already running
    expect(revealDeadline(c2)).toBe(11000);
  });
});

describe('Play again guard (M2 loop 2, critic must-fix 1)', () => {
  it('ignores everything for 1000 ms after the result appears', () => {
    expect(PLAY_AGAIN_GUARD_MS).toBe(1000);
    for (const t of [0, 100, 200, 350, 999]) {
      expect(playAgainAllows({ resultAt: 5000, now: 5000 + t, keyboard: false, key: null, prevKeyDownAt: null })).toBe(false);
      expect(playAgainAllows({ resultAt: 5000, now: 5000 + t, keyboard: true, key: { at: 5000 + t, repeat: false }, prevKeyDownAt: null })).toBe(false);
    }
  });
  it('after the guard: a pointer counts; a key counts only if it went down fresh after the guard', () => {
    expect(playAgainAllows({ resultAt: 5000, now: 6000, keyboard: false, key: null, prevKeyDownAt: null })).toBe(true);
    // Deliberate Enter at 1100 ms (the last key before it was the final putt, long before).
    expect(playAgainAllows({ resultAt: 5000, now: 6100, keyboard: true, key: { at: 6100, repeat: false }, prevKeyDownAt: 4000 })).toBe(true);
    expect(playAgainAllows({ resultAt: 5000, now: 6100, keyboard: true, key: { at: 6100, repeat: false }, prevKeyDownAt: null })).toBe(true);
    // A key that went down during the guard and now auto-repeats: ignored.
    expect(playAgainAllows({ resultAt: 5000, now: 6100, keyboard: true, key: { at: 6100, repeat: true }, prevKeyDownAt: 6070 })).toBe(false);
    expect(playAgainAllows({ resultAt: 5000, now: 6100, keyboard: true, key: null, prevKeyDownAt: null })).toBe(false);
  });
  it('should-fix 2: a key counts only after PLAY_AGAIN_QUIET_MS of keyboard quiet past the guard', () => {
    expect(PLAY_AGAIN_QUIET_MS).toBe(400);
    expect(playAgainArmAt(5000, null)).toBe(6000);
    expect(playAgainArmAt(5000, 5500)).toBe(6000);
    expect(playAgainArmAt(5000, 5800)).toBe(6200);
    expect(playAgainArmAt(5000, 7000)).toBe(7400);
    // Mashed every 100 ms for 3 s: no press ever counts.
    let prev: number | null = null;
    for (let t = 5000; t <= 8000; t += 100) {
      expect(playAgainAllows({ resultAt: 5000, now: t, keyboard: true, key: { at: t, repeat: false }, prevKeyDownAt: prev }), `mash at ${t}`).toBe(false);
      prev = t;
    }
    // Mashed every 350 ms: still never 400 ms of quiet.
    prev = null;
    for (let t = 5000; t <= 8000; t += 350) {
      expect(playAgainAllows({ resultAt: 5000, now: t, keyboard: true, key: { at: t, repeat: false }, prevKeyDownAt: prev }), `mash at ${t}`).toBe(false);
      prev = t;
    }
    // One Enter after 500 ms of quiet: counts. After 399 ms: not; after exactly 400 ms: counts.
    expect(playAgainAllows({ resultAt: 5000, now: 8500, keyboard: true, key: { at: 8500, repeat: false }, prevKeyDownAt: 8000 })).toBe(true);
    expect(playAgainAllows({ resultAt: 5000, now: 8399, keyboard: true, key: { at: 8399, repeat: false }, prevKeyDownAt: 8000 })).toBe(false);
    expect(playAgainAllows({ resultAt: 5000, now: 8400, keyboard: true, key: { at: 8400, repeat: false }, prevKeyDownAt: 8000 })).toBe(true);
    // Quiet that ends inside the guard is not enough: the press itself must be past the guard.
    expect(playAgainAllows({ resultAt: 5000, now: 5900, keyboard: true, key: { at: 5900, repeat: false }, prevKeyDownAt: 5000 })).toBe(false);
    // A pointer is held off while keys are still going.
    expect(playAgainAllows({ resultAt: 5000, now: 7100, keyboard: false, key: { at: 7000, repeat: true }, prevKeyDownAt: 6950 })).toBe(false);
    expect(playAgainAllows({ resultAt: 5000, now: 7400, keyboard: false, key: { at: 7000, repeat: true }, prevKeyDownAt: 6950 })).toBe(true);
  });
});
