/**
 * `weather-icon`: an inline-SVG pixel windsock (specs/M2.md §2.8), aria-hidden. It flutters only with motion on
 * (CSS, off under reduced motion).
 *
 * Loop-2 critic must-fix 4. The sock is drawn from explicit pixels on a 20 × 20 grid (no rotation), so nothing can
 * fall outside the viewBox:
 * - strength sets the pose: calm hangs short down the mast; a breeze raises it about 45°; a strong wind holds it
 *   horizontal;
 * - direction is a chevron under the sock, not up/down: head points down the screen (the wind comes at you),
 *   tail points up it (towards the pin). Calm has no chevron.
 */
import type { Weather } from '../game/weather';
import { SOCK_GRID, sockPixels, type SockFill } from './sockArt';

const FILL: Record<SockFill, string> = {
  ink: 'var(--ink)',
  mast: 'var(--parchment)',
  red: 'var(--error)',
  white: 'var(--cream)',
  chevron: 'var(--mint)',
};

export function WindSock({ weather, small = false }: { weather: Weather; small?: boolean }) {
  const size = small ? 18 : 40;
  const calm = weather.strength === 'calm';
  return (
    <svg
      className={`weather-icon${calm ? '' : ' flutter'}`}
      data-testid="weather-icon"
      data-wind={weather.id}
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox={`0 0 ${SOCK_GRID} ${SOCK_GRID}`}
      shapeRendering="crispEdges"
      overflow="hidden"
    >
      {sockPixels(weather).map((p, i) => (
        <rect key={i} className={p.fill === 'red' || p.fill === 'white' ? 'sock' : undefined} x={p.x} y={p.y} width={p.w} height={p.h} fill={FILL[p.fill]} />
      ))}
    </svg>
  );
}
