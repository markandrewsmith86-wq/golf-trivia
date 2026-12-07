import { HOLE } from '../game/rules';
import type { Lie } from '../game/types';

/** Hazard bands laid out tee (left) to pin (right), as shares of the 400 yds (spec §1.1). */
const BANDS = [
  { id: 'rough', label: 'Gorse rough', range: '400–301', from: 400, to: 301 },
  { id: 'water', label: 'Heron Creek', range: '300–181', from: 300, to: 181 },
  { id: 'bunker', label: 'Bunkers', range: '180–31', from: 180, to: 31 },
  { id: 'green', label: 'Green', range: '30–0', from: 30, to: 0 },
] as const;

const pct = (yardsFromTee: number) => `${(yardsFromTee / HOLE.yardage) * 100}%`;

interface Props {
  remaining: number;
  lie: Lie;
  holed: boolean;
}

/** Simple horizontal hole map. Decorative art; the progressbar values carry the data. */
export function HoleStrip({ remaining, lie, holed }: Props) {
  const progress = holed ? HOLE.yardage : HOLE.yardage - remaining;
  return (
    <figure className="strip">
      <div
        className="strip-track"
        data-testid="hole-progress"
        role="progressbar"
        aria-label="Hole progress"
        aria-valuemin={0}
        aria-valuemax={HOLE.yardage}
        aria-valuenow={progress}
        aria-valuetext={holed ? 'Holed' : `${remaining} yds to pin`}
      >
        {BANDS.map((b) => (
          <div
            key={b.id}
            className={`band band-${b.id}`}
            style={{ left: pct(HOLE.yardage - b.from), width: pct(b.from - b.to) }}
          />
        ))}
        <div className="flag" style={{ left: pct(HOLE.yardage) }} />
        {!holed && <div className={`ball ball-${lie}`} style={{ left: pct(progress) }} />}
      </div>
      <figcaption>
        <ul className="legend">
          {BANDS.map((b) => (
            <li key={b.id}>
              <span className={`swatch band-${b.id}`} aria-hidden="true" />
              {b.label} <span className="legend-range">{b.range} yds</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
