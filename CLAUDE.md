# Golf Trivia Game

A daily trivia game played on golf courses. Every correct answer is a shot; the rarer the answer among that day's players, the further the ball flies. Lowest score against par wins. Reference game: Krillion (krillion.io).

## Product rules (do not change without the owner's approval)
- Daily round: 3 holes from one course, same course and questions for everyone, resets at midnight Europe/Dublin.
- Question modes: General Knowledge, and Country (Ireland, UK, USA at launch). Each mode has its own daily round, rarity pool and leaderboard.
- Shot distance = club max × rarity multiplier × weather factor. Weather is designed per day with the day's course (same for everyone, no external feed). Wind hits common answers harder: rare answers punch through and lose little, common answers lose the most (owner decision 2026-12-08). The day's weather is shown before the first shot, and a hole is never made unwinnable by weather. Clubs: Driver 280 yds, Iron 180, Wedge 100, Putter (within 30 yds of the pin; any right answer holes out).
- Rarity tiers (share of that day's players giving the same correct answer): under 1% = 100%, 1–5% = 85%, 5–20% = 65%, 20–40% = 45%, over 40% = 30%. Wrong answer = 0% and the hole's hazard.
- Hazards: bunker = one hard single-answer question to escape; water = one penalty stroke; rough = next shot at 70% distance.
- Timed questions (owner-directed 2026-12-07): every question runs against a visible countdown to add pressure; running out of time counts as a wrong answer. The clock never runs during ball flight or reveals. Exact seconds are set in the spec. Players may turn the timer off (accessibility); an untimed round never enters the global leaderboard, only private friends/family/team leaderboards (owner decision 2026-12-07).
- Art: 2D painterly pixel art (chunky pixels, watercolour palette, ink outlines). After each answer the ball flies its arc, a yardage counter ticks up, and the camera follows the ball and zooms in on its lie.

## Hard limits (never do these)
- Never change difficulty, questions or outcomes based on a player's ad value, device, country, spend or ad history. Difficulty adapts only to how the player is playing.
- Never create an unwinnable shot or question.
- Never show an ad during a shot. Rewarded ads are opt-in only (one mulligan per round); one interstitial at most, after the scorecard.
- No ad profiling of under-18s. Gate all ad and analytics tracking behind a GDPR consent screen.
- No real club logos, crests or photos. Course data limited to public facts (name, location, par, yardage).
- A question's prompt must never contain any of its own accepted answers or aliases (whole word, ignoring case and accents), including in examples or brackets (owner rule, 2026-12-07). Enforced by a test over all question content.
- Every question's accepted answers must be factually checked; mark unverified questions `status: draft` and keep them out of play.

## Stack
- Frontend: Vite + React + TypeScript, HTML canvas for hole art and ball flight.
- Backend: Supabase (Postgres for answers and rarity counts, Edge Functions for scoring). Hosting: Cloudflare Pages.
- Answer matching and scoring are deterministic code (normalisation, synonym lists, fuzzy match), never an LLM call at runtime.
- Tests: Vitest for logic, Playwright for scripted playthroughs.

## Working rules
- Work milestone by milestone (see MILESTONES.md). Never start the next milestone without the owner's "approved".
- Keep `MILESTONES.md` and `DECISIONS.md` up to date; log every design decision with its reason.
- Commit at the end of each passing loop with a message naming the milestone and loop number.
