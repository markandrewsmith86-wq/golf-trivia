# Real-course data sources: research (2026-12-08)

Status: research only. The owner has not chosen a source. No real-course data is in the game.

Caveat: the network proxy blocked OpenStreetMap/Overpass hosts, so claims rest on search-result summaries and must be checked on the live pages. OSM coverage for Irish courses is NOT yet measured.

| Source | Data | Access / price | Licence for a game | Coverage |
|---|---|---|---|---|
| OpenStreetMap | Each hole is a tee-to-pin line (`golf=hole`, with ref/par/handicap/dist), plus tee/fairway/green/bunker/water areas | Free via the Overpass API; fetch once offline | ODbL: credit "© OpenStreetMap contributors"; the pixel art is a Produced Work; any hole data we ship stays ODbL | Volunteer-mapped and uneven; not yet measured for Ireland |
| Golfbert | Hole polygons, tees, scorecard, slope/rating | API key; price not seen | Terms unverified | Mainly US/Canada |
| iGolf (L1) | GPS mapping, 40k+ courses | B2B licence | Negotiated | Worldwide |
| GolfLogix | 40k+ mapped courses, par/hcp/slope | Map Server API, contact bizdev | Negotiated | Worldwide |
| Golf Intelligence (Stracka) | GPS + 3D greens | API | Own terms (not read) | Unclear |
| mScorecard | Scorecards only (user-added) | No public API | Would need a deal | Worldwide |
| Club-supplied | Most reliable par/yardage/stroke index | Ask each club | Written permission for guide art and name/branding | One club at a time |

Legal notes: single scorecard facts are not copyrightable. The EU/UK database right bars systematic extraction from aggregators. Scorecard layouts and hole diagrams are copyright works.

## Recommendation (pending owner choice)
1. Geometry from OSM, fetched once at build time, redrawn by hand as pixel art, with attribution.
2. Par, yardage and stroke index typed in by hand from each club's own published scorecard.
3. Human verification for every course; reject a course with incomplete mapping and never invent the missing parts.
4. Use a commercial provider only if OSM coverage is too thin, and only with written terms that allow game display.

## Needed from the owner
- Launch course list
- Tee set (championship or medal)
- Metres or yards
- Whether clubs are named or branded (needs permission)
- Data budget, if any
- Who verifies each course
- Approval to allow overpass-api.de so OSM coverage can be measured
