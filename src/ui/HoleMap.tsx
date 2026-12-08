/**
 * The M1 top-down hole map (specs/M1.md §9.4). In M2 it is the start screen's `start-preview`, with its four
 * `hazard-label` plates (M2 §3.9); the play view is the perspective canvas (PlayView.tsx).
 */
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BALL_PIXELS, PAL, buildScenery, lampPost, type Px } from './art';
import { mapLayout, yAt, type Band, type MapLayout } from './layout';

const rects = (px: Px[], keyPrefix: string) =>
  px.map((p, i) => (
    <rect key={`${keyPrefix}${i}`} x={p.x} y={p.y} width={p.w} height={p.h} fill={p.fill} opacity={p.o} className={p.cls} />
  ));

function Defs({ id, L }: { id: string; L: MapLayout }) {
  return (
    <defs>
      {/* Watercolour wash on pixels: a sparse 2-unit dither of lighter and darker paint (docs/ART.md §3). */}
      <pattern id={`${id}-wash`} width="8" height="8" patternUnits="userSpaceOnUse">
        <rect x="0" y="0" width="2" height="2" fill="#FFFFFF" opacity="0.06" />
        <rect x="4" y="4" width="2" height="2" fill="#FFFFFF" opacity="0.06" />
        <rect x="6" y="0" width="2" height="2" fill="#000000" opacity="0.08" />
        <rect x="2" y="6" width="2" height="2" fill="#000000" opacity="0.08" />
      </pattern>
      <pattern id={`${id}-ground`} width="12" height="12" patternUnits="userSpaceOnUse">
        <rect x="0" y="0" width="2" height="2" fill={PAL.pineDeep} />
        <rect x="6" y="6" width="2" height="2" fill={PAL.pineDeep} />
        <rect x="8" y="2" width="2" height="2" fill={PAL.pineMid} />
        <rect x="2" y="8" width="2" height="2" fill={PAL.pineMid} />
      </pattern>
      <radialGradient id={`${id}-glow`}>
        <stop offset="0%" stopColor={PAL.lamp} stopOpacity="0.3" />
        <stop offset="55%" stopColor={PAL.lamp} stopOpacity="0.1" />
        <stop offset="100%" stopColor={PAL.lamp} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}-halo`}>
        <stop offset="0%" stopColor={PAL.lamp} stopOpacity="0.75" />
        <stop offset="60%" stopColor={PAL.lamp} stopOpacity="0.4" />
        <stop offset="100%" stopColor={PAL.lamp} stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-vignette`} x1="0" x2="1" y1="0" y2="0">
        <stop offset="0%" stopColor={PAL.night} stopOpacity="0.5" />
        <stop offset="14%" stopColor={PAL.night} stopOpacity="0" />
        <stop offset="86%" stopColor={PAL.night} stopOpacity="0" />
        <stop offset="100%" stopColor={PAL.night} stopOpacity="0.5" />
      </linearGradient>
      <linearGradient id={`${id}-moon`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stopColor="#9CC8E6" stopOpacity="0.07" />
        <stop offset="45%" stopColor="#9CC8E6" stopOpacity="0" />
        <stop offset="100%" stopColor={PAL.night} stopOpacity="0.25" />
      </linearGradient>
      <clipPath id={`${id}-clip`}>
        <rect x={0} y={0} width={L.W} height={L.H} />
      </clipPath>
    </defs>
  );
}

/** Static scenery for one layout (memoised: it only changes with the viewport size). */
const Scenery = memo(function Scenery({ id, L, testIds }: { id: string; L: MapLayout; testIds: boolean }) {
  const sc = useMemo(() => buildScenery(L), [L]);
  const tid = (v: string) => (testIds ? v : undefined);
  const full = { x: 0, y: 0, width: L.W, height: L.H };
  return (
    <g clipPath={`url(#${id}-clip)`}>
      <rect {...full} fill={PAL.pine} />
      <rect {...full} fill={`url(#${id}-ground)`} />
      {rects(sc.ground, 'gd')}
      {rects(sc.path, 'pa')}
      {rects(sc.fairway, 'fw')}
      {rects(sc.green, 'gr')}
      {rects(sc.tee, 'te')}
      <rect {...full} fill={`url(#${id}-wash)`} />
      {rects(sc.gorse, 'go')}
      {rects(sc.creek, 'cr')}
      <g className="glints">{rects(sc.glints, 'gl')}</g>
      {rects(sc.bunkers, 'bu')}
      {rects(sc.bridge, 'br')}
      {rects(sc.walls, 'wa')}
      {rects(sc.shrubs, 'sh')}
      {rects(sc.sheep, 'sp')}
      {rects(sc.clubhouse, 'ch')}
      <g className="smoke-puffs">{rects(sc.smoke, 'sm')}</g>
      {rects(sc.trees, 'tr')}
      {sc.windows.map((w, i) => (
        <circle key={`wg${i}`} cx={w.x} cy={w.y} r={20} fill={`url(#${id}-glow)`} />
      ))}
      <rect {...full} fill={`url(#${id}-moon)`} pointerEvents="none" />
      <rect {...full} fill={`url(#${id}-vignette)`} pointerEvents="none" />

      {L.lamps.map((l, i) => (
        <g key={`lamp${i}`}>
          <circle cx={l.x} cy={l.y - 24} r={40} fill={`url(#${id}-glow)`} />
          <g data-testid={tid('map-lamp')}>{rects(lampPost(l.x, l.y), `lp${i}-`)}</g>
        </g>
      ))}

      {L.signs.map((s) => {
        const b = s.rect;
        return (
          <g key={s.yards}>
            <circle cx={b.x + b.w / 2} cy={b.y + b.h / 2} r={30} fill={`url(#${id}-glow)`} opacity={0.6} />
            {/* posts (outside the sign's box) */}
            <rect x={b.x + 10} y={b.y + b.h} width={4} height={6} fill={PAL.ink} />
            <rect x={b.x + b.w - 14} y={b.y + b.h} width={4} height={6} fill={PAL.ink} />
            <rect x={b.x + 11} y={b.y + b.h} width={2} height={5} fill={PAL.woodDark} />
            <rect x={b.x + b.w - 13} y={b.y + b.h} width={2} height={5} fill={PAL.woodDark} />
            <g data-testid={tid('yard-sign')} data-yards={testIds ? s.yards : undefined}>
              <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={PAL.ink} />
              <rect x={b.x + 2} y={b.y + 2} width={b.w - 4} height={b.h - 4} fill={PAL.wood} />
              <rect x={b.x + 2} y={b.y + 2} width={b.w - 4} height={1} fill={PAL.woodLight} />
              <rect x={b.x + 4} y={b.y + b.h - 4} width={b.w - 8} height={1} fill={PAL.woodDark} />
              <rect x={b.x + 2} y={b.y + 2} width={2} height={2} fill={PAL.woodDark} />
              <rect x={b.x + b.w - 4} y={b.y + 2} width={2} height={2} fill={PAL.woodDark} />
              <text x={b.x + b.w / 2} y={b.y + b.h / 2 + 4.5} textAnchor="middle" className="sign-text" fill={PAL.cream}>
                {s.label}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
});

/** Flag: pole at cx..cx+2 (its foot is the cup) with a lamp pennant flying left (§9.4). */
function Flag({ id, L, lit, testIds }: { id: string; L: MapLayout; lit: boolean; testIds: boolean }) {
  const { pole: p, pennant: f } = L;
  return (
    <g>
      <circle cx={f.x + 8} cy={f.y + 6} r={lit ? 30 : 20} fill={`url(#${id}-glow)`} opacity={lit ? 1 : 0.8} />
      <g data-testid={testIds ? 'pin-flag' : undefined}>
        <rect x={p.x} y={p.y} width={2} height={p.h} fill={PAL.cream} />
        <rect x={p.x + 2} y={p.y} width={1} height={p.h} fill={PAL.ink} />
        <rect x={f.x} y={f.y} width={f.w} height={f.h} fill={PAL.ink} />
        <rect x={f.x + 2} y={f.y + 2} width={f.w - 2} height={f.h - 4} fill={PAL.lamp} />
        <rect x={f.x + 2} y={f.y + 2} width={f.w - 2} height={2} fill={PAL.lampHi} />
        {/* swallow-tail notch on the flying (left) end */}
        <rect x={f.x} y={f.y + 4} width={4} height={4} fill={PAL.ink} />
      </g>
    </g>
  );
}

/**
 * The four hazard plates over the map, in the left lane (§7.3, §9.4). A sibling of `hole-progress`.
 * `hidden` lists the plates a reveal panel would cut through; they step out of sight while it is up.
 */
export function HazardLegend({ L, hidden = [] }: { L: MapLayout; hidden?: readonly Band[] }) {
  return (
    <ul className="hazard-legend" data-testid="hazard-legend" aria-label="Hazards">
      {L.labels.map((l) => (
        <li
          key={l.band}
          className="hazard-label"
          data-testid="hazard-label"
          data-band={l.band}
          style={{
            left: l.rect.x,
            top: l.rect.y,
            width: l.rect.w,
            height: l.rect.h,
            // Hidden while a reveal panel would cut through it (§7.5).
            visibility: hidden.includes(l.band) ? 'hidden' : undefined,
          }}
        >
          <span className="hl-name">{l.name}</span> <span className="hl-range">{l.range}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The start screen's preview (M2 §3.9): the M1 top-down hole (aria-hidden art, M1 §9.4 geometry) with its
 * hazard legend, a real list, so the hazard names and ranges are shown before the first shot.
 */
export function HolePreview() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 390, h: 440 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w > 0 && h > 0) setBox((b) => (b.w === w && b.h === h ? b : { w, h }));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  // A layout whose hole (flag top to the tee) fills the box; the view starts 44 px above the pin.
  const L = useMemo(() => mapLayout(box.w, Math.max(box.h, 260) + 244), [box.w, box.h]);
  const top = Math.round(L.pinY) - 44;
  return (
    <div className="start-preview" data-testid="start-preview" ref={ref}>
      <svg
        aria-hidden="true"
        viewBox={`0 ${top} ${L.W} ${box.h}`}
        width="100%"
        height="100%"
        shapeRendering="crispEdges"
        focusable="false"
        preserveAspectRatio="xMidYMin slice"
      >
        <Defs id="pv" L={L} />
        <Scenery id="pv" L={L} testIds={false} />
        <Flag id="pv" L={L} lit={false} testIds={false} />
        <g transform={`translate(${L.cx} ${yAt(L, 440)})`}>
          <circle r={22} fill="url(#pv-glow)" />
          <circle r={11} fill="url(#pv-halo)" className="halo" />
          {rects(BALL_PIXELS, 'pb')}
        </g>
      </svg>
      <div className="preview-legend" style={{ transform: `translateY(${-top}px)` }}>
        <HazardLegend L={L} />
      </div>
    </div>
  );
}
