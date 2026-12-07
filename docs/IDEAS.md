# Ideas backlog

Owner ideas not yet scheduled into a milestone. Each needs a designer spec and owner approval before it is built.

## Real-world courses with a pro-golfer comparison (owner, 2026-12-07)

**Idea:** build the game out across real golf courses, each hole drawn in the game's pixel style. When you finish a course you get a "real world" Easter egg: a professional golfer who completed that course (or hole) in the same number of shots as you.

**Fit:** after M5, as a new milestone (proposed M6 "Real courses"). M4 already serves one course per day, so real courses would plug into the daily round.

**Constraints to respect (CLAUDE.md hard limits):**
- Course data stays limited to public facts: name, location, par, yardage. No club logos, crests or photos.
- Hole art must be our own pixel drawings made from public facts (par, yardage, hazard types). Do not trace satellite imagery, course maps or official hole guides; those are usually copyrighted.
- Pro-golfer matches: use only the player's name and a verifiable public score (tournament, year, round), with a source recorded, like the question fact-checking rule. No portraits, likenesses, signatures or wording that suggests the player or a tour endorses the game.
- Get a legal check on naming real courses and players in a commercial game before launch (trademark, publicity rights, and any club or tour licensing).

**Owner answers (2026-12-07):**
- One course per day.
- Several game modes on that course: **Blitz** (3 holes), **Front 9**, and the **Full course** (18). Today's product rule is a 3-hole daily round, so this changes CLAUDE.md when it is scheduled (proposed for M4, where the daily round is built). Each mode would need its own leaderboard.
- Pro scores are a background database, not a daily feed. At the end of a round, a random card pulls from any stored pro score that matches the player's score, showing only basic information.
- Source: research needed; Wikipedia or similar public sources suggested.

**Notes on the data source (for the research task):**
- Scores are facts and are fine to store. Wikipedia text is CC BY-SA, so copy only the facts (player, event, year, round, score) and keep a source URL on each record.
- Wikipedia usually gives round totals (e.g. "a 66 in round 2"), rarely hole-by-hole scores. That suits the Full course mode. Matching Blitz or Front 9 needs per-hole scorecards, which mostly come from tour scoring systems that need a licence. Fallback for short modes: match the score relative to par on a famous single hole when it is documented, or show the cards for full rounds only.
- Every record is fact-checked and marked `status: draft` until verified, like the questions.

## Time limit varies by the ball's lie (owner, 2026-12-07)

Default stays 20 s per question for now. Later, the limit could depend on the lie (e.g. shorter on the green, longer in a bunker or the rough). Not scheduled; the timer is a pure helper (spec §3.6), so the per-lie value can be added there.

## Open question: untimed rounds and the rarity pool (owner, 2026-12-07)

Owner unsure whether untimed rounds' answers should count towards the day's rarity percentages. Decide in M4 when live rarity is built.

## M4 anti-cheat notes from the M1 loop-4 critic (2026-12-07)

- One attempt per mode per day, held on the server, so a reload or Play again can't preview the day's questions.
- Timed or untimed is fixed for the day per player, closing the "play untimed, look answers up, then play timed" loophole.
- Serve questions just-in-time from the server, not in the client bundle.
- Don't show a global percentile on untimed rounds.
