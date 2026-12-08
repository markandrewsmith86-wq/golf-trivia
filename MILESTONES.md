# Milestones

Each milestone runs the gauntlet loop: game-designer → engineer → playtester → critic, repeated until the playtester reports every criterion PASS and the critic returns PASS (cap: 5 loops). The owner must reply "approved" before the next milestone starts.

| # | Milestone | Status |
|---|-----------|--------|
| M1 | Core loop (local, no backend) | **Approved by owner 2026-12-08** |
| M2 | Perspective view, weather, anti-cheat | **Approved by owner 2026-12-08** |
| M3 | Question modes and answer matching | Not started |
| M4 | Daily round and live rarity | Not started |
| M5 | Scorecard, share card, monetisation stub, consent | Not started |

## M1 Core loop (local, no backend)
One hard-coded hole, clubs, rarity tiers from seeded fake answer counts, hazards, putting, score vs par. From loop 2 (owner-directed): night art direction, start and result screens, and an SVG/DOM shot animation with reduced-motion skip (canvas renderer and camera zoom stay in M2).
**Exit:** Vitest covers every scoring rule; a Playwright script completes the hole three ways (birdie, par, bogey via bunker).

## M2 Perspective view, weather, anti-cheat
(Owner-directed scope, 2026-12-08.) A behind-the-ball pseudo-3D canvas view of the hole in night pixel art: the ball arcs away with a trail and shadow, a yardage counter ticks, the ground rolls towards the viewer as the camera follows, and it settles at the new lie looking at the pin. Designed daily weather (a fixture in M2): wind changes shot distance and hits common answers hardest, with no unwinnable hole. Anti-cheat: the next question is never in the DOM while the ball flies or the reveal shows. Plus the M1 carry-overs (short viewports and others). Spec: specs/M2.md.
**Exit:** screenshots at start, mid-flight and landing; 60fps on a mid-range phone profile in Playwright; reduced-motion setting skips the animation.

## M3 Question modes and answer matching
General Knowledge and Ireland modes, 60 checked prompts each, deterministic matching (case, accents, synonyms, fuzzy).
**Exit:** matching tests on 200 sample inputs at 98%+ accuracy; no draft questions reachable in play.

## M4 Daily round and live rarity
Supabase tables and Edge Function, same course/questions for everyone, rarity computed from that day's answers per mode, midnight Dublin reset.
**Exit:** a load test of 1,000 simulated players produces correct tier boundaries; no player can see others' raw answers.
**Leaderboard rule (owner decision 2026-12-07):** the global leaderboard takes **timed rounds only**; untimed rounds (Timer: Off) are stored with `timed: false` and never entered on it. Private friends/family/team leaderboards (later milestone) take both timed and untimed rounds. Rarity counts: whether untimed answers feed the day's rarity pool is an open question for M4.

## M5 Scorecard, share card, monetisation stub, consent
Emoji share card with no spoilers (an untimed round is marked as untimed on the card), one opt-in rewarded mulligan (stubbed ad), end-of-round interstitial stub, GDPR consent screen, basic analytics (day-1 and day-7 return, completion, shares).
**Exit:** playtester confirms no ad during a shot and no tracking before consent.

## Loop log
- M1 loop 1 · designer: specs/M1.md (37 criteria) · engineer: lint/typecheck green, 98 unit tests · playtester: 37/37 PASS, 25 e2e · critic: **FAIL** (spec 4, code 4, a11y 4, art 2, hard limits 5, fun/fairness 2). Top fixes: an all-correct-but-popular round scores +4 like total failure; Boreen night art direction not applied; silent repeated misses in live region, stale hole-over UI, e2e not run on vite preview.
- M1 loop 2 · designer: specs/M1.md v2 (59 criteria), docs/ART.md; 440-yd geometry, pickup 9, fixture rebalance, owner-directed art + shot animation; name "Long Shot" pending owner approval.
- M1 loop 2 · designer: spec v2 (59 criteria), docs/ART.md, owner-directed art + shot animation · engineer: 93 unit tests green · playtester: 58/59 (AC45 status row wraps to 3 lines) · critic: **FAIL** (spec 3, code 4, a11y 4, art 3, hard limits 5, fun 4). Top fixes: status row as plain text, no double "Holed"; make the hole the hero of the play screen, fix lamp/tag/flag overlaps; miss and reveal sequencing (no "+0 yds", hide stale text in flight, celebratory hole-out, bigger rare reveal).
- M1 loop 3 · designer: spec v3 (67 criteria), docs/ART.md: the map is the screen (full-bleed hole, header + question sheet, reserved tag lane), plain-text status row, hero reveal / no "+0", celebratory hole-out, positive framing copy; rules unchanged; name "Long Shot" approved.
- M1 loop 3 · designer: spec v3 (67 criteria; full-bleed hole, status line, reveal overlay) · engineer: 97 unit tests green · playtester: **67/67 PASS**, 37 e2e · critic: **PASS** (spec 4, code 4, a11y 4, art 4, hard limits 5, fun 4). Carry-overs for M2: short-viewport layout (<628 px tall: pin under header, reveal overflow; 320 px header clip); reveal placement away from the ball and plates; merge hole-out reveal into one finished screen; status separator at line wrap; flight gap in the sheet.
- M1 loop 4 · owner played the loop-3 build and asked for an auto-dismissing reveal and timed questions; then ruled that the timer can be turned off, with untimed rounds kept off the global leaderboard · designer: spec v4 (86 criteria): 20 s per question (proposal), timeout = wrong answer, Timer On/Off before Tee off, 6 s reveal with pause, reveal away from the ball, one finished screen; short viewports deferred to M2.

**M1 status: loop 5 (last allowed loop) in progress.**
- M1 loop 4 (owner feedback: timer, reveal auto-dismiss, answer-free prompts) · designer: spec v4 (87 criteria) · engineer: 122 unit tests; desktop bug root cause = focus lost to body, so keys never reached the input · playtester: **87/87 PASS**, 97 e2e · critic: **FAIL** (spec 4, code 4, a11y 3, art 4, hard limits 5, fun 3). Blockers: paste/dictation/Android IME text enters the input with the reveal still up; reveal auto-dismisses in a hidden tab, so the next question starts and times out unseen. Polish: double-Enter skips the reveal; untimed rounds and touch users need to keep the reveal open.
- M1 loop 5 (last allowed loop) · designer: spec v4.1 (92 criteria): text by insertText/paste/Android keydown dismisses the reveal and lands in the input; the reveal countdown pauses in a hidden or blurred window (question clock unchanged); 300 ms guard and no repeat-key actions; untimed reveals never auto-dismiss; tap pins a reveal; `last-shot` line keeps share % and fact; cleanups (counts, AC75, ≤ 204 px sheet, timeouts in the tally, bunkers off the tag lane, untimed rounds not ranked).
- M1 loop 5 · engineer: v4.1 implemented (text-event and Android dismiss, hidden/blur pause, 300 ms guard and `data-armed`, no repeat-key actions, untimed reveals never auto-dismiss, pin, `last-shot`, tally with timeouts, `result-unranked`, bunkers moved off the tag lane with `bunkerRects`); 133 unit tests green; the critic's three loop-4 probes reproduced and fixed (53/53 scratch checks, not in e2e/). The loop-4 e2e harness must wait for `data-armed` (playtester).
- M1 loop 5 · designer: spec v4.1 (92 criteria) · engineer: 133 unit tests · playtester: **92/92 PASS**, 193 e2e · critic: **PASS** (spec 4, code 4, a11y 4, art 4, hard limits 5, fun 4). Post-pass fix from the critic: Play again guarded for 300 ms so a double press on the final putt can't wipe the result (unit test added; full e2e re-run 193/193). Carry-overs for M2: window refocus dismisses a paused/pinned reveal; guard-window keypress then instant tab switch; screen readers not told the new prompt; touch wording for "Press Enter"; reveal half-covers the 300 sign; short viewports.
- M2 loop 1 · designer: specs/M2.md v1 (57 criteria): perspective canvas view (depth-scaled ground projection, DOM text, mini-map strip, compact layout below 720 px tall or 360 px wide), weather fixture with five days and a factor table proved fair by exhaustive search, a per-frame anti-cheat check, the M1 carry-overs. Five owner questions open (wind strength vs pickup, tailwind, default weather, units, holed-on-9 edge).
- M2 loop 1 · owner answered the five questions (fair table kept, tailwind days, strong-head demo default, wind in words only, holed-on-9 accepted) · engineer: perspective canvas renderer with camera follow and reduced-motion cut, weather fixtures and display, anti-cheat, compact layout, carry-overs C1–C6; 160 unit tests; e2e 288/288 (the M1 suite runs under calm with the §9 amendments: 181 M1 tests plus 107 new M2 tests); AC32 perf on the ×4 throttle: 100% of flight frames ≤ 20 ms, max 16.8 ms, draw p95 1.9 ms, no long tasks.

- 2026-12-08 · M2 loop 1 · critic FAIL (spec 3, code 3, a11y 4, art 3, limits 5). Owner priorities met (perspective, wind maths, anti-cheat, no real data). Must-fix: Enter-mash wipes the scorecard; words-only weather card and owner titles; windsock poses; hazard legend covered; minimap bands and dot; flaky AC15 timeout; ball visibility in flight.
- M2 loop 2 · engineer: all 8 critic must-fixes, each with tests (Play again 1000 ms guard + fresh keypress; words-only weather and owner titles; pixel windsock with head/tail chevron; in-flow hazard legend checked at 7 sizes; minimap shapes, coral pin, dot positioned in both motion modes; AC15 3.8 s; ball r ≥ 3 with outline and halo, counter clear of the flag); should-fix: art (tufts, scrub, dunes, tee box and markers, cup, holed end shot), no blank flight line, minimap colours, screenshot timing, perf profile logged. 169 unit tests green 3×; e2e 310/310 in 5 chunks. AC32 still flaky on this host (about 1 run in 3 has a single 50–83 ms stroke-1 frame).

- 2026-12-08 · M2 loop 2 · critic PASS (spec 4, code 4, a11y 4, art 4, limits 5). Required before sign-off: recalibrate AC32 into moving vs transition frames, 5/5 runs. Post-pass polish follows.
- M2 post-pass · engineer: AC32 split into moving vs transition frames (spec §3.8, harness hands-off in flight); reveal measured by ResizeObserver (no stroke-1 forced layout); Play again needs 400 ms keyboard quiet past the 1 s guard, aria-disabled until armed; no gap under the flight note; art (bunker and rough lies, pine canopies, ground mottles); short-screen start layout (map visible down to 390×500, no scroll at 320×500); minimap creek and windsock outline fixes; allocation in flight cut ~4×. 171 unit tests green 3×; e2e green in chunks. AC32 5-in-a-row NOT reached on this host (best 4/5): single-frame stalls traced to renderer-thread descheduling (empty long tasks), amplified ×4 by the throttle.
- M3 carry-overs (designer): compact `shot-result` ellipsis (M2 critic SF6); tablet layout; long-drive shadow and apex (SF7: conflicts with §3.1's 30% shadow cap and §3.6's fixed apex projection).

- 2026-12-08 · M2 post-pass · AC32 recalibrated as the critic specified. 5/5 in a row NOT reached on this host (best 4/5, final 2/5). Each failure is a single-frame host stall (CPU steal × the 4× throttle); a trace shows an empty long task. Taken to the owner: accept on evidence, or re-run on a quieter machine. Playable artifact republished as the M2 build. **M2 status:** awaiting owner "approved".

- 2026-12-08 · M2 · OWNER APPROVED M2. AC32 accepted on the host-stall evidence (owner approved the build as it stands).
