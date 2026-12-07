# Art direction — Long Shot (working name, pending owner approval)

Owner: game-designer. Applies from M1 loop 2 (DOM + inline SVG) and carries into M2 (canvas renderer). Testable rules are in `specs/M1.md` §8–§9 and AC 33–34, 51–53, 56–59. This file is the brief behind them.

## 1. Sources and the line we don't cross

The owner pointed at two games for **direction only**:
- **A road-trip daily trivia map game** (owner's screenshots 1–3): an illustrated top-down map; a night mode with a dark ground, warm lights and a thick amber road; brown wooden road signs showing place, distance and %; a marker on the road with a soft halo; a big bold serif wordmark over a small spaced-caps tagline and a one-line pitch; a bottom sheet with one huge CTA; a result screen led by a huge serif number and a "further than X% of players" line.
- **Krillion** (screenshots 4 top, 5): rarer answers score more; a dark pixel/terminal look; progress pips; a depth gauge with a "YOU" marker; a centred reveal card naming the rarity, quoting the answer, showing the reward and a fun fact.

We copy **nothing**: no names, words, layouts, icons, illustrations or colours sampled from their art. Our palette, type, copy, layout (two columns with a vertical hole) and drawings are our own. CLAUDE.md's art rule still governs: 2D painterly pixel art, chunky pixels, watercolour palette, ink outlines; no real club logos, crests or photos.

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
| Panels | `--surface` | #18251E | question card, bottom sheet |
| Raised | `--raised` | #21332A | reveal card, result panel |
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
- Sizes at 390 px: start wordmark ≥ 44 px; play-bar wordmark ≥ 22 px; question prompt 18 px; reveal title ≥ 28 px; result score ≥ 64 px.

## 5. Name, tagline, pitch (pending owner approval)

- **Long Shot.** In golf, a long shot is a big hit. In everyday speech, a long shot is the unlikely pick, which is exactly what the rare answers are. Two words, easy to say, no relation to either reference game.
- Tagline: **A DAILY GOLF TRIVIA ROUND** (written in sentence case, shown in caps by CSS).
- Pitch: **Every right answer is a shot. The rarer it is, the further it flies.**
- Start screen line: **Today: Gorsemoor Links · Hole 1, The Creek** (M4 will fill in the real daily course).

## 6. Screens

### 6.1 Start (390×844)
Top third: wordmark, tagline, pitch, today line, centred on night. Middle: the hole illustration as a decorative preview, lit by two lamp posts. Bottom: a `--surface` sheet with rounded top corners, holding a full-width **Tee off** button (lamp fill, night text, ≥ 56 px tall, 2 px ink outline, 3 px offset ink shadow for a chunky pixel feel) and a small "How it works" disclosure.

### 6.2 Play
- Top bar: small wordmark left, Motion toggle right.
- One hole line, then the status chips (one wrapped row, each chip a single readable phrase).
- Left column: question card (prompt in 18 px cream on surface; input on cream; Hit in lamp), then the reveal card, then the live message in parchment.
- Right column: the **vertical hole**, 128 × 488 px. The question card is near the top so it stays visible with the phone keyboard open. The hole sits beside it, the way a gauge sits beside a dial.

### 6.3 Result
The question card is replaced by the result panel: a huge serif stroke number (e.g. "3"), the label ("Birdie (-1)"), "Better than 94% of players", the small sample-data note, "3 of 3 answered correctly", and a big **Play again** CTA. The hole stays on the right with the ball in the cup and the flag lit.

## 7. The hole map (inline SVG in M1; same composition in M2's canvas)

Top-down, tee at the bottom, green and flag at the top. `viewBox 0 0 128 488`, 4-unit pixel grid, 2-unit ink outlines, y = 24 + yards to pin.

| Yards to pin | What's drawn |
|---|---|
| 440 | Tee box: a small cream-edged rectangle; wooden sign **Tee 440** at left |
| 341–440 | Gorse rough: olive (`--rough`) clumps with a few amber pixel flowers either side of a narrow pine fairway |
| 300 | Wooden sign **300** on a post |
| 201–340 | Heron Creek: a `--water` stream crossing the fairway diagonally around 250–290, with 2-pixel cream ripple glints and a tiny footbridge at the edge |
| 200, 100 | Wooden signs **200**, **100** |
| 31–200 | Fairway narrowing; three pixel bunkers (`--sand` with ink outline) flanking it, the last guarding the green |
| 0–30 | Green: a lighter round (`--green`) with a dithered fringe; the pin and a lamp-coloured flag with a pixel pennant |
| edges | Dark pixel trees (`--moss`/`--pine`) and two lamp posts with soft amber glows (radial, ≤ 30% opacity) |

**Signs** (our take on wayside signs): a `--wood` board with a 2 px ink outline, a 1 px lighter top bevel, cream bold number text, and a short post. Each sign has a faint lamp glow behind it so the signs read at night.

**Ball:** an 8 px `--ball` circle with an ink outline and a soft `--lamp` halo (radius 14, about 35% opacity, pulsing slowly 0.9–1.0 when idle and motion is on). A lit **tag** to its right, `--lamp` fill with night text, shows "202 yds". Everything stays inside the map box: signs on the left, tag on the right, flag inside the top pad.

**Legend** (below the grid): swatch plus text for each band with yard ranges, so nothing depends on colour.

## 8. Motion (spec §8 has the timings)

- **Shot:** the ball rises (scale 1→1.8→1) as it travels up the hole, its ink shadow sliding apart and back together, with a 4-dot fading trail. The counter in the reveal slot ticks up with an ease-out. A small settle bounce, then the reveal.
- **Reveal card:** our own design, centred text on `--raised` with a 2 px ink outline and a pixel-stepped corner. The tier title is in display serif, in its tier colour, with a soft same-colour text-shadow glow; Legendary also gets 6 one-frame lamp-coloured pixel sparkles. Below: the answer in curly quotes, `+238 yds`, "2.6% of players gave this answer", and an optional fact in parchment italic.
- **Misses:**
  - rough: thud, a small hop, 3 grass-tuft pixels;
  - water: a hop into the creek, two expanding ripple rings in cream at 60% opacity, then the ball reappears at the drop point;
  - bunker: a drop, then a puff of sand pixels;
  - missed putt: a roll to the lip and back.
- **Reduced motion / Motion Off:** no movement at all. The end state appears at once.

## 9. Not in M1
Canvas renderer, camera follow and zoom (M2); a day theme; course-specific art for other courses (M4); the share card (M5).
