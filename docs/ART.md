# Art direction — Long Shot

Owner: game-designer. Applies from M1 loop 2 (DOM + inline SVG), revised in loop 3 (the map is the screen) and loop 4 (question timer, reveal timing and placement, one finished screen), and carries into M2 (canvas renderer). Testable rules are in `specs/M1.md` §7–§9 and AC 33–37, 43–44, 47–48, 50, 56–61, 64–67, 74, 80–86. This file is the brief behind them.

## 1. Sources and the line we don't cross

The owner pointed at two games for **direction only**:
- **A road-trip daily trivia map game** (owner's screenshots 1–3): an illustrated top-down map that *is* the screen, with the UI floating over it (wordmark over the top, a sheet over the bottom); a night mode with a dark ground, warm lights and a thick amber road; brown wooden road signs showing place, distance and %; a marker on the road with a soft halo; a big bold serif wordmark over a small spaced-caps tagline and a one-line pitch; a bottom sheet with one huge CTA; a result screen led by a huge serif number and a "further than X% of players" line.
- **Krillion** (screenshots 4 top, 5): rarer answers score more; a dark pixel/terminal look; progress pips; a depth gauge with a "YOU" marker; an input with its action button on one row at the bottom; a reveal that takes over the screen for a moment, naming the rarity, quoting the answer, showing the reward and a fun fact.

We copy **nothing**: no names, words, layouts, icons, illustrations or colours sampled from their art. Our palette, type, copy, layout (a vertical golf hole as the screen, with lanes and a question sheet) and drawings are our own. CLAUDE.md's art rule still governs: 2D painterly pixel art, chunky pixels, watercolour palette, ink outlines; no real club logos, crests or photos.

## 2. Mood: night on the links (default)

**Night is the default.** Reasons:
1. The owner showed the night map first.
2. A dark ground makes the few lit things (the ball's halo, the amber CTA, the lamp-lit signs, the reveal title) the obvious focus, which suits a game about one shot at a time.
3. Night pairs give high contrast ratios (cream on night 15.25:1) with room for glows.

A day theme (soft greens, cream, sea blue) is deferred to M2 or later as a toggle, and needs its own contrast table.

Feel: a links course after dusk. Gorse, a creek, a few lamp posts and a clubhouse window glowing. Quiet and warm, not neon. The rarity reveal is the only thing that sparkles.

## 3. Palette

Tokens live as CSS custom properties in `src/index.css` `:root` (spec §9.1 has every hex and every computed ratio).

| Role | Token | Hex | Notes |
|---|---|---|---|
| Ground | `--night` | #0F1713 | page background; the "unlit" course |
| Panels | `--surface` | #18251E | bottom sheets (start, play) |
| Raised | `--raised` | #21332A | reveal panel |
| Text | `--cream` | #F4EAD5 | main text; input background |
| Secondary text | `--parchment` | #CFC3A6 | hints, sample note, legend ranges |
| Light | `--lamp` | #E8A93A | CTA fill, focus ring, ball halo and tag, Legendary |
| Accent | `--mint` | #86D6B4 | tagline, Rare |
| Accent 2 | `--sky` | #9CC8E6 | Uncommon |
| Error | `--error` | #FF9C8A | error text, "Not accepted" |
| Signs | `--wood` | #5B3A1F | yardage sign boards (cream text 8.49:1) |
| Outline | `--ink` | #0A0F0C | 2 px outlines on every map shape |
| Map | `--pine` #24402F, `--moss` #3F6141, `--rough` #4E5A2C, `--water` #2F6C82, `--sand` #CDB57E, `--green` #5E9E4E, `--ball` #FFFDF5 | | decorative fills; never carry text except the signs |

Rules: every text/background pair ≥ 4.5:1, even large text. No greyed-out text anywhere (busy or locked controls keep their colours and change their label). Colour is never the only carrier of meaning.

**Watercolour on pixels:** each map fill is a flat base plus one "wash" layer, a 4×4 dither `<pattern>` of the base lightened about 8% at 35% opacity, clipped to the shape. Edges stay crisp (`shape-rendering="crispEdges"`), so it reads as painted pixels, not vector gradients.

## 4. Type

- **Display** (wordmark, result score, reveal title): `"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif`, bold. System fonts only, with no font CDN (M1 makes no third-party requests). If we later want one face everywhere, self-host an OFL serif (e.g. a bold old-style serif) from our own origin and update the spec.
- **Tagline:** body font, 13 px, uppercase via CSS, letter-spacing 0.18em, mint.
- **Body:** system UI sans.
- Sizes at 390 px: start wordmark ≥ 44 px; play-bar wordmark ≥ 22 px; status row 14 px; question prompt 18 px; hero reveal title ≥ 44 px, card reveal title ≥ 32 px; result score ≥ 64 px.

## 5. Name, tagline, pitch (approved by the owner, 2026-12-07)

- **Long Shot.** In golf, a long shot is a big hit. In everyday speech, a long shot is the unlikely pick, which is exactly what the rare answers are. Two words, easy to say, no relation to either reference game. Approved by the owner on 2026-12-07.
- Tagline: **A DAILY GOLF TRIVIA ROUND** (written in sentence case, shown in caps by CSS).
- Pitch: **Every right answer is a shot. The rarer it is, the further it flies.**
- Start screen line: **Today: Gorsemoor Links · Hole 1, The Creek** (M4 will fill in the real daily course).

## 6. Screens

### 6.1 Start (390×844)
Top third: wordmark, tagline, pitch, today line, centred on night. Middle: the hole illustration as a decorative preview, lit by two lamp posts. Bottom: a `--surface` sheet with rounded top corners, holding a full-width **Tee off** button (lamp fill, night text, ≥ 56 px tall, 2 px ink outline, 3 px offset ink shadow for a chunky pixel feel) and a small "How it works" disclosure.

### 6.2 Play: the hole is the screen (390×844)
The loop-2 layout (a 128 px hole beside boxed panels, a legend below and about 160 px of dead space) read as a dashboard. Now the hole is the screen, the way the road-trip game's map is.

```
y 0   ┌──────────────────────────────────┐  play-header (solid night, fades into the map)
      │ Long Shot                [Motion]│  44 px row
      │ Gorsemoor Links — Hole 1 … Par 4 · 440 yds │  13 px
      │ 440 yds to pin · Tee · Driver · Strokes 0   │  14 px plain text, 1–2 lines
y 98  ├──────────────────────────────────┤  (118 with 2 status lines; never > 124)
      │ trees  │100│  ║green⚑   │tag│ trees│  map, full bleed, behind everything
      │ Green  │   │  ║          │   │ lamp │  flag top y 124, cup y 152
      │ plate  │200│  ║ bunkers  │   │      │  lanes: scenery 0–88 · signs 90–150 ·
      │ Heron  │300│ ≈≈creek≈≈≈  │   │ lamp │         fairway 151–239 · tag 207–300 ·
      │ Creek  │   │  ║          │   │      │         scenery 304–390
      │ Gorse  │Tee│  ●  ball    │440│      │  tee y 588
y ~642├──────────────────────────────────┤  play-sheet (surface, rounded top)
      │ Stroke 1: Rare answer. Driver 238 yds…   │  shot-result, 13 px, ≤ 2 lines
      │ SHOT 2                       10 s left  │  kicker, mint caps; timer warning right
      │ Name a US state whose name begins…      │  prompt = the input's label, 18 px
      │ [ answer ______________ ](20)[ Hit ]    │  52 px row; (20) = countdown ring
y 844 └──────────────────────────────────┘  clubhouse scenery continues under the sheet
```

- The map fills the viewport. The hole is drawn between the header and the sheet, about 1 px per yard (436 px for 440 yds at 844 tall). It is three times the width of the loop-2 sidebar and no smaller in height.
- The header is solid `--night` (text never sits on scenery), with a 24 px fade below so the course seems to run under it.
- The status row is **plain text** with middle-dot separators, not chips. It is the quiet line under the hole name, not a control panel.
- The sheet is the only boxed thing. Input and Hit share one row, and the prompt is the input's label, which saves a line and keeps the question right above the input when the keyboard opens.
- The legend is gone as a block. Four small night plates sit in the left scenery lane at their band (Gorse rough / Heron Creek / Bunkers / Green, each with its yard range).
- **The countdown ring (loop 4)** sits between the input and Hit, the way the owner's Krillion reference puts a ring beside the input: a 44 px ring, 4 px arc, the seconds in cream in the middle. Mint while there is time, lamp at 10 s with the words "10 s left" on the kicker row, error-coral at 5 s with "5 s left". It drains smoothly with motion on and ticks once a second with motion off. It never flashes or shakes: the pressure comes from the number and the words, not from alarm effects. An untimed round shows no ring and a quiet "Untimed" on the kicker row.
- **While a reveal is up** the sheet shows the next "Shot k" kicker and "Next question in a moment. Press Enter to start now." in place of the prompt, with the ring full and still. The question appears, and the ring starts, when the reveal goes.
- **In flight** a parchment "Playing the shot…" line sits where the faded last-shot text was, so the sheet never shows a blank band.
- The "Rarer flies further" ladder is no longer on the play screen (it lives in How it works on the start screen). The first kicker says `Shot 1 · Rarer answers fly further` instead.

### 6.3 Result (one finished screen, loop 4)
There is no reveal over the map at hole end: the map shows the lit green, the glowing flag and the `Holed` tag right of the cup, undimmed. The sheet holds the whole moment once: "Hole complete" (with "Untimed round" at the right of that row when the timer was off), then **"3 of 3 correct"** (first, so a clean card is celebrated before the number), then the huge serif stroke number with "Birdie (-1)" beside it, the holing putt in one quiet line ("Last putt: “France”, Popular answer, 20 yds." — no "% of players", since any answer holes out on the green), "Better than 94% of players", the sample-data note, "Every answer right." when it applies, and a big **Play again**. Loop 3 said "Birdie!" over the map and "Birdie (-1)" in the sheet; saying it once is calmer and keeps the green in view.

## 7. The hole map (inline SVG in M1; same composition in M2's canvas)

Top-down, tee at the bottom, green and flag at the top. 1 SVG unit = 1 CSS px. The pin is at y 152, the tee at y 588, and 0.99 px per yard at 390×844 (spec §9.4 has the formula for other heights). Scenery sits on a 4-unit pixel grid with 2-unit ink outlines.

**Lanes are the layout rule.** Nothing that carries text or a post (signs, lamps, labels, the flag's pennant) may enter the tag lane (x 207–300). So the ball tag and the flight counter can never collide with anything, at any yardage. This replaces the loop-2 situation, where a right-hand lamp sat in the tag's path around 160–212 yds and the `Holed` tag landed on the flag.

| Yards to pin | What's drawn |
|---|---|
| 440 | Tee box: a small cream-edged rectangle on the centreline; wooden sign **Tee 440** in the sign lane |
| 341–440 | Gorse rough: olive (`--rough`) clumps with a few amber pixel flowers either side of a narrow pine fairway; "Gorse rough" plate at 390 |
| 300 | Wooden sign **300** |
| 201–340 | Heron Creek: a `--water` stream crossing the whole width diagonally around 250–290, with 2-pixel cream ripple glints and a footbridge in the left scenery; "Heron Creek" plate at 270 |
| 200, 100 | Wooden signs **200**, **100** |
| 31–200 | Fairway narrowing; three or four pixel bunkers (`--sand` with ink outline) flanking it, the last guarding the green; "Bunkers" plate at 115 |
| 0–30 | Green: a lighter round (`--green`) with a dithered fringe; the pin, with a lamp-coloured pennant flying **left**; "Green" plate at 15 |
| below the tee | under the sheet: a path to a small clubhouse with one lit window, trees |
| outer lanes | dark pixel trees (`--moss`/`--pine`) and 3–4 lamp posts with soft amber glows (radial, ≤ 30% opacity), only at x ≤ 88 or ≥ 304 and never on a label plate |

**Signs:** a `--wood` board (≤ 60 × 20) with a 2 px ink outline, a 1 px lighter top bevel, cream bold number text, a short post, and a faint lamp glow behind it so the signs read at night.

**Ball:** a 10 px `--ball` circle with an ink outline and a soft `--lamp` halo (radius 14, about 35% opacity, pulsing slowly 0.9–1.0 when idle and motion is on). A lit **tag** to its right (`--lamp` fill, 13 px bold night text) shows "202 yds". When holed, the ball is hidden and the tag reads "Holed".

**Map labels:** `--night` plates with a 2 px ink outline. The name is cream 12 px bold, the range parchment 11 px. Text never sits on bare scenery.

## 8. Motion (spec §8 has the timings)

- **Shot:** the ball rises (scale 1→1.8→1) as it travels up the hole, its ink shadow sliding apart and back together, with a 4-dot fading trail. The yardage counter rides beside the ball as a bigger lit tag (16 px bold), ticking up with an ease-out. The eye follows one thing. Meanwhile the last stroke's text and the "Shot k" kicker fade out, so nothing stale competes. A small settle bounce, then the reveal.
- **Reveal:** our own design, over the map between header and sheet, on `--raised` with a 2 px ink outline and a pixel-stepped corner. **Loop 4: it sits in the half of the band away from the ball** (top half when the ball is low, bottom half when it is high), so the ball, its tag and its lie are never covered or dimmed. Hazard plates it would cut through step out of sight while it is up. There are two sizes:
  - **Hero** (Legendary, Rare): full width, with a 70% night scrim behind it on its own half only, title ≥ 44 px in display serif with a same-colour glow. Legendary adds 6 one-frame lamp sparkles. This is the moment the game is about, so it is big, as Krillion's reveal is.
  - **Card** (Uncommon, Common, Popular, escapes, misses, time-outs): 342 px wide, title ≥ 32 px, no scrim.
  Below the title: the answer in curly quotes, "+238 yds", a framing line, "2.6% of players gave this answer", and an optional fact in parchment italic. **Loop 4 (owner):** it fades out by itself after 6 seconds, and goes at once when the player types, clicks or taps elsewhere, presses Escape or Enter, or taps Close. Resting the mouse on it (or tabbing to Close) holds it. The next question waits behind it, so it never costs clock time.
- **Time's up (loop 4):** a card titled "Time's up" in error-coral, with the hazard line ("Heron Creek: +1 penalty stroke"), after the same miss effect a wrong answer gets. No answer is quoted, because none was hit.
- **Framing (copy):** a right answer is never presented as a failure. Popular reads "Safe and correct: 30% of the club." and Common "Solid answer: 45% of the club." Rare and Legendary celebrate. A hole-out is celebrated by the finished screen itself (§6.3).
- **Misses:** no counter at all (a "+0" is a sad number and tells nothing). The hazard effect plays, then a "Not accepted" card with the hazard line:
  - rough: thud, a small hop, 3 grass-tuft pixels;
  - water: a hop into the creek, two expanding ripple rings in cream at 60% opacity, then the ball reappears at the drop point;
  - bunker: a drop, then a puff of sand pixels;
  - missed putt: a roll to the lip and back.
- **Reduced motion / Motion Off:** no movement at all. The end state appears at once. Switching Motion off mid-flight jumps to the landed state with the final yardage.

## 9. Not in M1
Canvas renderer, camera follow and zoom (M2); short-viewport layouts below about 628 px tall (M2; the critic's loop-3 fix 1); a day theme; course-specific art for other courses (M4); the share card (M5).

## 10. M2: the perspective view

From M2 the play screen is a behind-the-ball view, not the top-down map (owner-directed, 2026-12-08). The night palette, chunky pixels, ink outlines, lamp glows, wooden signs, the ball's halo and tag, and "text only on opaque plates" all carry over. The rules that change are in `specs/M2.md` §3:
- one art pixel = 3 CSS px; the canvas draws no text;
- the sky has 3 stepped night bands with seeded stars, and dunes and a strip of sea sit at the horizon;
- mowing stripes every 10 yds give the roll towards the viewer;
- gorse, a diagonal Heron Creek, pot bunkers and a lamp-lit green, all fictional;
- the pin's pennant always flies left and shows the wind's strength;
- a windsock icon and wind streaks show the day's weather.

The top-down map lives on as the start-screen preview with the hazard legend, and as a slim mini-map strip during play.
