/**
 * `weather-icon`: an inline-SVG pixel windsock (specs/M2.md §2.8), aria-hidden. Calm: the sock hangs down.
 * Breeze: raised about 45°. Strong: straight out. Head: it points down the screen, towards the player;
 * tail: up, towards the pin. It flutters only with motion on (CSS, off under reduced motion).
 */
import type { Weather } from '../game/weather';

/**
 * Sock angle in degrees (SVG rotation of a sock drawn pointing right from the mast top). Calm hangs straight
 * down (short and folded). With wind the sock points down the screen (head) or up it (tail): straight for a
 * strong wind, 30° off for a breeze (raised about 45° from hanging).
 */
function angleFor(w: Weather): number {
  if (w.strength === 'calm' || !w.direction) return 90;
  const off = w.strength === 'breeze' ? 30 : 0;
  return w.direction === 'head' ? 90 - off : -90 + off;
}

export function WindSock({ weather, small = false }: { weather: Weather; small?: boolean }) {
  const size = small ? 18 : 40;
  const a = angleFor(weather);
  const calm = weather.strength === 'calm';
  // The sock: 4 stepped stripe segments, shorter (folded) in calm.
  const segs = calm ? 3 : 4;
  return (
    <svg
      className={`weather-icon${calm ? '' : ' flutter'}`}
      data-testid="weather-icon"
      data-wind={weather.id}
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      shapeRendering="crispEdges"
    >
      {/* Mast */}
      <rect x={9} y={2} width={2} height={17} fill="var(--ink)" />
      <rect x={9} y={2} width={1} height={17} fill="var(--parchment)" />
      <g transform={`rotate(${a} 10 3)`}>
        {Array.from({ length: segs }, (_v, i) => (
          <rect
            key={i}
            x={11 + i * 2}
            y={1}
            width={2}
            height={4 - Math.min(i, 2)}
            transform={`translate(0 ${Math.min(i, 2) / 2})`}
            fill={i % 2 ? 'var(--cream)' : 'var(--error)'}
            stroke="var(--ink)"
            strokeWidth={0.5}
          />
        ))}
      </g>
    </svg>
  );
}
