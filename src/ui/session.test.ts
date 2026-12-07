import { describe, expect, it } from 'vitest';
import { isOver } from '../game/engine';
import { initialSession, reducer, timerDisplay, type Action, type UiState } from './session';

/** Run actions in order; returns the final state. */
const run = (ui: UiState, ...actions: Action[]) => actions.reduce(reducer, ui);
const start = (timed = true, now = 1000) => reducer(initialSession(), { type: 'start', timed, now });
const type = (value: string): Action => ({ type: 'input', value });
const submit = (now: number, motionOn = false): Action => ({ type: 'submit', motionOn, now });

/**
 * The owner's rule (confirmed 2026-12-07): a question's prompt is shown only while its clock runs,
 * so there is never free reading time. `promptShown` mirrors the play screen: a prompt is rendered
 * when the hole is not over, no flight is under way and no reveal is up.
 */
const promptShown = (ui: UiState) => ui.screen === 'play' && !isOver(ui.shown) && ui.phase !== 'flying' && ui.reveal === null;

describe('play session: question clock and reveal lifetime (§3.6, §7.5, §8.1)', () => {
  it('the clock starts at Tee off, stops at submit, is paused at 20 while the reveal is up, and restarts at dismissal', () => {
    let ui = start(true, 1000);
    expect(ui.clockStart).toBe(1000);
    expect(timerDisplay(ui, 1000)).toMatchObject({ secondsLeft: 20, state: 'running' });
    expect(timerDisplay(ui, 6000)).toMatchObject({ secondsLeft: 15, state: 'running' });
    ui = run(ui, type('Mayo'), submit(6000)); // reduced motion: lands at once
    expect(ui).toMatchObject({ phase: 'landed', clockStart: null });
    expect(ui.reveal).toEqual({ leftMs: 6000, runningSince: 6000 });
    expect(timerDisplay(ui, 9000)).toMatchObject({ secondsLeft: 20, state: 'paused', warning: null });
    ui = reducer(ui, { type: 'revealExpire', now: 11999 }); // early: ignored
    expect(ui.reveal).not.toBeNull();
    ui = reducer(ui, { type: 'revealExpire', now: 12000 });
    expect(ui.reveal).toBeNull();
    expect(ui.clockStart).toBe(12000);
    expect(timerDisplay(ui, 13000)).toMatchObject({ secondsLeft: 19, state: 'running' });
  });

  it('motion on: the clock is frozen during the flight (paused at the value when Enter was pressed) and the reveal starts at landing', () => {
    let ui = run(start(true, 0), type('Mayo'), submit(5000, true));
    expect(ui.phase).toBe('flying');
    expect(timerDisplay(ui, 5000)).toMatchObject({ secondsLeft: 15, state: 'paused' });
    expect(timerDisplay(ui, 6200)).toMatchObject({ secondsLeft: 15, state: 'paused' });
    expect(reducer(ui, submit(5500, true))).toBe(ui); // Enter in flight: ignored
    ui = reducer(ui, { type: 'land', flightId: ui.flightId, now: 6300 });
    expect(ui.reveal).toEqual({ leftMs: 6000, runningSince: 6300 });
    expect(timerDisplay(ui, 6300)).toMatchObject({ secondsLeft: 20, state: 'paused' });
  });

  it('boundary: a submit at 19 999 ms is an answer; at 20 000 ms the timeout wins and the typed text is discarded', () => {
    const ok = run(start(true, 0), type('Mayo'), submit(19999));
    expect(ok.game.lastShot).toMatchObject({ tier: 'rare', timeout: false });
    const late = run(start(true, 0), type('Mayo'), submit(20000));
    expect(late.game.strokes).toBe(1);
    expect(late.game.lastShot).toMatchObject({ tier: 'miss', timeout: true, answer: '' });
    expect(late.input).toBe('');
    // The timer callback: early checks are ignored, the 20 000 ms one times out.
    const s = run(start(true, 0), type('Ken'));
    expect(reducer(s, { type: 'timeout', motionOn: false, now: 19999 })).toBe(s);
    const t = reducer(s, { type: 'timeout', motionOn: true, now: 20000 });
    expect(t).toMatchObject({ phase: 'flying', input: '', stoppedLeftMs: 0 });
    expect(timerDisplay(t, 20500)).toMatchObject({ secondsLeft: 0, state: 'expired', warning: 5, announce: 'Shot 1: 5 seconds left.' });
    // A hidden tab that returns at 47 s handles the expired clock at once (wall-clock time).
    expect(reducer(s, { type: 'timeout', motionOn: false, now: 47000 }).game.lastShot!.timeout).toBe(true);
  });

  it('warnings and announcements: 10 s and 5 s left only, named after the shot; emptied when the next question is shown', () => {
    const ui = start(true, 0);
    expect(timerDisplay(ui, 9999)).toMatchObject({ state: 'running', warningText: null, announce: '' });
    expect(timerDisplay(ui, 10000)).toMatchObject({ state: 'warning', warning: 10, warningText: '10 s left', announce: 'Shot 1: 10 seconds left.' });
    expect(timerDisplay(ui, 15000)).toMatchObject({ state: 'warning', warning: 5, warningText: '5 s left', announce: 'Shot 1: 5 seconds left.' });
    const landed = run(ui, type('Mayo'), submit(16000));
    // While the reveal is up the announcement is unchanged; the warning text is gone.
    expect(timerDisplay(landed, 16000)).toMatchObject({ state: 'paused', warningText: null, announce: 'Shot 1: 5 seconds left.' });
    const next = reducer(landed, { type: 'dismiss', now: 17000, focus: true });
    expect(timerDisplay(next, 17000)).toMatchObject({ announce: '' });
    expect(timerDisplay(next, 27000)).toMatchObject({ announce: 'Shot 2: 10 seconds left.' });
  });

  it('empty submit: an error and no stroke, and the clock keeps running', () => {
    const ui = run(start(true, 0), submit(3000));
    expect(ui).toMatchObject({ emptyError: true, clockStart: 0 });
    expect(ui.game.strokes).toBe(0);
    expect(timerDisplay(ui, 3000)).toMatchObject({ secondsLeft: 17 });
    expect(timerDisplay(ui, 4000)).toMatchObject({ secondsLeft: 16 });
  });

  it('Enter or Hit while the reveal is up only dismisses: no stroke, no error; typing keeps the input', () => {
    const landed = run(start(true, 0), type('Mayo'), submit(1000));
    const after = reducer(landed, submit(2000));
    expect(after).toMatchObject({ reveal: null, emptyError: false, clockStart: 2000 });
    expect(after.game.strokes).toBe(1);
    expect(after.focusTick).toBe(landed.focusTick + 1);
    // A dismissal by a click on another control keeps that control's focus.
    expect(reducer(landed, { type: 'dismiss', now: 2000, focus: false }).focusTick).toBe(landed.focusTick);
    expect(run(landed, { type: 'dismiss', now: 2000, focus: false }, type('a')).input).toBe('a');
  });

  it('pause: hover or focus stops the 6 s count; it resumes with max(left, 2000) when both end', () => {
    let ui = run(start(true, 0), type('Mayo'), submit(1000)); // reveal from 1000, deadline 7000
    ui = reducer(ui, { type: 'revealHover', on: true, now: 2000 });
    expect(ui.reveal).toEqual({ leftMs: 5000, runningSince: null });
    ui = reducer(ui, { type: 'revealFocus', on: true, now: 3000 });
    ui = reducer(ui, { type: 'revealHover', on: false, now: 12000 });
    expect(ui.reveal!.runningSince).toBeNull(); // focus still inside
    expect(reducer(ui, { type: 'revealExpire', now: 50000 }).reveal).not.toBeNull();
    ui = reducer(ui, { type: 'revealFocus', on: false, now: 13000 });
    expect(ui.reveal).toEqual({ leftMs: 5000, runningSince: 13000 });
    expect(reducer(ui, { type: 'revealExpire', now: 17999 }).reveal).not.toBeNull();
    expect(reducer(ui, { type: 'revealExpire', now: 18000 }).reveal).toBeNull();
  });

  it('untimed round: no clock, no timer, no timeouts, ever; Play again keeps the setting', () => {
    let ui = start(false, 0);
    expect(ui.clockStart).toBeNull();
    expect(timerDisplay(ui, 120000)).toBeNull();
    expect(reducer(ui, { type: 'timeout', motionOn: false, now: 120000 })).toBe(ui);
    ui = run(ui, type('Mayo'), submit(120000), { type: 'dismiss', now: 121000, focus: true });
    expect(ui.clockStart).toBeNull();
    ui = run(ui, type('Massachusetts'), submit(122000), { type: 'dismiss', now: 123000, focus: true }, type('France'), submit(124000));
    expect(ui.shown).toMatchObject({ holed: true, timed: false, timeouts: 0 });
    expect(ui.reveal).toBeNull(); // no reveal at hole end (v4)
    const again = reducer(ui, { type: 'reset', now: 130000 });
    expect(again.game).toMatchObject({ timed: false, strokes: 0 });
    expect(again.clockStart).toBeNull();
    const timedAgain = reducer(run(start(true, 0)), { type: 'reset', now: 5000 });
    expect(timedAgain.game.timed).toBe(true);
    expect(timedAgain.clockStart).toBe(5000);
  });

  it("the owner's rule: no path shows a prompt without its clock running (Tee off, flight, reveal, auto-dismiss, Play again, timeouts)", () => {
    const check = (ui: UiState) => {
      if (promptShown(ui) && ui.shown.timed) expect(ui.clockStart, JSON.stringify(ui.shown.lastShot?.message)).not.toBeNull();
      if (!promptShown(ui)) expect(ui.clockStart).toBeNull();
    };
    for (const motionOn of [false, true]) {
      let t = 0;
      let ui = start(true, t);
      check(ui);
      // A scripted hole: answers, a timeout, misses, auto-dismissals and Enter dismissals, then Play again.
      const answers = ['Mayo', null, 'Italy', 'Alpha'];
      for (let i = 0; i < answers.length; i++) {
        t += 3000;
        ui = answers[i] === null ? reducer(ui, { type: 'timeout', motionOn, now: (t = ui.clockStart! + 20000) }) : run(ui, type(answers[i]!), submit(t, motionOn));
        check(ui);
        if (ui.phase === 'flying') {
          t += 1300;
          ui = reducer(ui, { type: 'land', flightId: ui.flightId, now: t });
          check(ui);
        }
        if (ui.reveal) {
          t += 6000;
          ui = i % 2 ? reducer(ui, submit(t, motionOn)) : reducer(ui, { type: 'revealExpire', now: t });
          check(ui);
        }
      }
      expect(ui.shown).toMatchObject({ holed: true, strokes: 5, timeouts: 1 });
      ui = reducer(ui, { type: 'reset', now: (t += 1000) });
      check(ui);
      expect(ui.clockStart).toBe(t);
    }
  });
});
