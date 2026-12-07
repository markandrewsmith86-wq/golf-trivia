import { memo, type ReactNode } from 'react';
import { FLIGHT_MS, type AnimKind } from '../game/anim';
import {
  BALL_PIXELS,
  CENTRE_X,
  LAMPS,
  MAP_H,
  MAP_W,
  PAL,
  PIN_Y,
  SIGNS,
  bunkers,
  creek,
  creekY,
  fairway,
  gorse,
  green,
  lampPost,
  signBoard,
  teeBox,
  trees,
  tufts,
  yOf,
  type Px,
} from './art';

const rects = (px: Px[], keyPrefix: string) =>
  px.map((p, i) => (
    <rect key={`${keyPrefix}${i}`} x={p.x} y={p.y} width={p.w} height={p.h} fill={p.fill} opacity={p.o} className={p.cls} />
  ));

function Defs({ id }: { id: string }) {
  return (
    <defs>
      {/* Watercolour wash on pixels: a sparse 2-unit dither of lighter paint (docs/ART.md §3). */}
      <pattern id={`${id}-wash`} width="8" height="8" patternUnits="userSpaceOnUse">
        <rect x="0" y="0" width="2" height="2" fill="#FFFFFF" opacity="0.07" />
        <rect x="4" y="4" width="2" height="2" fill="#FFFFFF" opacity="0.07" />
        <rect x="6" y="0" width="2" height="2" fill="#000000" opacity="0.08" />
        <rect x="2" y="6" width="2" height="2" fill="#000000" opacity="0.08" />
      </pattern>
      <pattern id={`${id}-ground`} width="12" height="12" patternUnits="userSpaceOnUse">
        <rect x="0" y="0" width="2" height="2" fill={PAL.pineDeep} />
        <rect x="6" y="6" width="2" height="2" fill={PAL.pineDeep} />
        <rect x="8" y="2" width="2" height="2" fill="#2A4A36" />
        <rect x="2" y="8" width="2" height="2" fill="#2A4A36" />
      </pattern>
      <radialGradient id={`${id}-glow`}>
        <stop offset="0%" stopColor={PAL.lamp} stopOpacity="0.3" />
        <stop offset="60%" stopColor={PAL.lamp} stopOpacity="0.1" />
        <stop offset="100%" stopColor={PAL.lamp} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}-halo`}>
        <stop offset="0%" stopColor={PAL.lamp} stopOpacity="0.7" />
        <stop offset="55%" stopColor={PAL.lamp} stopOpacity="0.38" />
        <stop offset="100%" stopColor={PAL.lamp} stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-vignette`} x1="0" x2="1" y1="0" y2="0">
        <stop offset="0%" stopColor={PAL.night} stopOpacity="0.55" />
        <stop offset="18%" stopColor={PAL.night} stopOpacity="0" />
        <stop offset="82%" stopColor={PAL.night} stopOpacity="0" />
        <stop offset="100%" stopColor={PAL.night} stopOpacity="0.55" />
      </linearGradient>
    </defs>
  );
}

/** Static scenery. `wide` draws the preview's extra margin. */
const Scenery = memo(function Scenery({ id, testIds, lit }: { id: string; testIds: boolean; lit: boolean }) {
  const water = creek();
  const tid = (v: string) => (testIds ? v : undefined);
  return (
    <g>
      <rect x={-64} y={0} width={256} height={MAP_H} fill={PAL.pine} />
      <rect x={-64} y={0} width={256} height={MAP_H} fill={`url(#${id}-ground)`} />
      {rects(tufts(), 't')}
      {rects(fairway(), 'f')}
      <rect x={-64} y={0} width={256} height={MAP_H} fill={`url(#${id}-wash)`} />
      {rects(gorse(), 'g')}
      {rects(green(), 'gr')}
      {rects(teeBox(), 'tb')}
      {rects(water.body, 'w')}
      <g className="glints">{rects(water.glints, 'wg')}</g>
      {rects(bunkers(), 'b')}
      {rects(trees(), 'tr')}
      {LAMPS.map((l, i) => (
        <g key={`lamp${i}`}>
          <circle cx={l.x + 1} cy={l.y - 24} r={30} fill={`url(#${id}-glow)`} />
          {rects(lampPost(l), `lp${i}-`)}
        </g>
      ))}
      <rect x={-64} y={0} width={256} height={MAP_H} fill={`url(#${id}-vignette)`} pointerEvents="none" />

      {/* Flag: pole, lamp pennant with a pixel notch, and a glow (brighter once the ball is holed). */}
      <circle cx={70} cy={12} r={lit ? 22 : 16} fill={`url(#${id}-glow)`} opacity={lit ? 1 : 0.8} />
      <g data-testid={tid('pin-flag')}>
        <rect x={62} y={2} width={4} height={23} fill={PAL.ink} />
        <rect x={63} y={3} width={2} height={21} fill={PAL.cream} />
        <rect x={65} y={2} width={16} height={12} fill={PAL.ink} />
        <rect x={65} y={4} width={14} height={8} fill={PAL.lamp} />
        <rect x={75} y={6} width={4} height={4} fill={PAL.ink} />
        <rect x={65} y={4} width={14} height={2} fill="#F3C56A" />
      </g>

      {SIGNS.map((s) => {
        const b = signBoard(s.yards);
        return (
          <g key={s.yards}>
            <circle cx={b.x + b.w / 2} cy={b.y + b.h / 2} r={20} fill={`url(#${id}-glow)`} opacity={0.7} />
            <g data-testid={tid('yard-sign')} data-yards={testIds ? s.yards : undefined}>
              <rect x={b.x + b.w / 2 - 2} y={b.y + b.h} width={4} height={4} fill={PAL.ink} />
              <rect x={b.x - 2} y={b.y - 2} width={b.w + 4} height={b.h + 4} fill={PAL.ink} />
              <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={PAL.wood} />
              <rect x={b.x} y={b.y} width={b.w} height={2} fill={PAL.woodLight} />
              <rect x={b.x + 2} y={b.y + b.h - 2} width={b.w - 4} height={1} fill={PAL.ink} opacity={0.35} />
              <text
                x={b.x + b.w / 2}
                y={b.y + b.h / 2 + 3.5}
                textAnchor="middle"
                className="sign-text"
                fill={PAL.cream}
              >
                {s.label}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
});

/** Decorative wide preview for the start screen (aria-hidden, no test ids). */
export function HolePreview() {
  return (
    <svg
      className="hole-preview"
      viewBox={`-64 0 256 ${MAP_H}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="xMidYMid meet"
    >
      <Defs id="pv" />
      <Scenery id="pv" testIds={false} lit={false} />
      <g transform={`translate(${CENTRE_X} ${yOf(440)})`}>
        <circle r={14} fill="url(#pv-halo)" className="halo" />
        {rects(BALL_PIXELS, 'pb')}
      </g>
    </svg>
  );
}

export interface Flight {
  kind: AnimKind;
  /** Yards to pin before and after (after = 0 when holed). */
  from: number;
  to: number;
  /** Milliseconds since the stroke was played. */
  t: number;
}

interface Pose {
  y: number;
  lift: number;
  scale: number;
  visible: boolean;
  trail: { y: number; lift: number }[];
  effects: ReactNode;
}

const ease3 = (p: number) => 1 - (1 - p) ** 3;
const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

function sandPuff(cx: number, cy: number, q: number, key: string): ReactNode {
  if (q <= 0 || q >= 1) return null;
  const parts = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const d = 4 + q * (8 + (i % 3) * 3);
    parts.push(
      <rect
        key={`${key}${i}`}
        x={Math.round(cx + Math.cos(a) * d * 1.3) - 1}
        y={Math.round(cy + Math.sin(a) * d - q * 4) - 1}
        width={i % 2 ? 2 : 3}
        height={i % 2 ? 2 : 3}
        fill={i % 3 ? PAL.sand : PAL.sandLight}
        opacity={1 - q}
      />,
    );
  }
  return parts;
}

function pose(f: Flight): Pose {
  const yFrom = yOf(f.from);
  const yTo = yOf(f.to);
  const p = clamp01(f.t / FLIGHT_MS);
  const none: Pose = { y: yFrom, lift: 0, scale: 1, visible: true, trail: [], effects: null };
  const travel = (pp: number, height: number) => ({ y: yFrom + (yTo - yFrom) * ease3(pp), lift: height * Math.sin(Math.PI * pp) });

  switch (f.kind) {
    case 'shot':
    case 'escape': {
      const height = f.kind === 'shot' ? 10 : 6;
      const now = travel(p, height);
      const settle = f.t > FLIGHT_MS ? 2.5 * Math.sin(Math.PI * clamp01((f.t - FLIGHT_MS) / 200)) : 0;
      const trail = p < 1 ? [1, 2, 3, 4].map((i) => travel(clamp01(p - i * 0.045), height)) : [];
      const scale = f.kind === 'shot' ? 1 + 0.8 * Math.sin(Math.PI * p) : 1 + 0.4 * Math.sin(Math.PI * p);
      return {
        y: now.y,
        lift: now.lift + settle,
        scale,
        visible: true,
        trail,
        effects: f.kind === 'escape' ? sandPuff(CENTRE_X, yFrom, f.t / 450, 'ep') : null,
      };
    }
    case 'putt': {
      // A roll (no arc) into the cup; the ball drops out of sight at the end.
      const y = yFrom + (PIN_Y - yFrom) * (1 - (1 - p) ** 2);
      const visible = f.t < FLIGHT_MS;
      return { ...none, y, scale: visible ? 1 - 0.3 * clamp01((p - 0.85) / 0.15) : 0, visible };
    }
    case 'miss-rough': {
      const q = clamp01(f.t / 800);
      const hop = 5 * Math.abs(Math.sin(Math.PI * 2 * q)) * (1 - q);
      const tuftsFx = [-6, 0, 6].map((dx, i) => (
        <rect
          key={`tf${i}`}
          x={CENTRE_X + dx - 1}
          y={Math.round(yFrom - 4 - q * (6 + i * 2))}
          width={2}
          height={4}
          fill={i === 1 ? PAL.roughLight : PAL.rough}
          opacity={1 - q}
        />
      ));
      return { ...none, lift: hop, effects: tuftsFx };
    }
    case 'miss-water': {
      const yCreek = creekY(CENTRE_X);
      const q = clamp01(f.t / 300);
      if (f.t < 300) {
        return { ...none, y: yFrom + (yCreek - yFrom) * q, lift: 8 * Math.sin(Math.PI * q), scale: 1 + 0.3 * Math.sin(Math.PI * q) };
      }
      const rq = clamp01((f.t - 300) / 500);
      const rings = [0, 0.35].map((delay, i) => {
        const k = clamp01((rq - delay) / (1 - delay));
        return k > 0 && k < 1 ? (
          <ellipse
            key={`rp${i}`}
            cx={CENTRE_X}
            cy={yCreek}
            rx={3 + k * 14}
            ry={2 + k * 7}
            fill="none"
            stroke={PAL.cream}
            strokeWidth={2}
            opacity={0.6 * (1 - k)}
          />
        ) : null;
      });
      // The ball is redrawn at the drop point once the ripples fade.
      return { ...none, visible: f.t >= 800, effects: rings };
    }
    case 'miss-bunker': {
      const q = clamp01(f.t / 300);
      return {
        ...none,
        lift: 6 * (1 - q),
        scale: 1 + 0.3 * (1 - q),
        effects: sandPuff(CENTRE_X, yFrom, (f.t - 250) / 550, 'bp'),
      };
    }
    case 'miss-putt': {
      // Rolls to the lip of the cup and back.
      const q = clamp01(f.t / 800);
      const lip = PIN_Y + 5;
      const y = yFrom + (lip - yFrom) * Math.sin(Math.PI * q);
      return { ...none, y };
    }
    case 'escape-miss':
      return { ...none, lift: 2 * Math.sin(Math.PI * clamp01(f.t / 300)), effects: sandPuff(CENTRE_X, yFrom, f.t / 600, 'xp') };
  }
}

/** A small patch of the lie under the resting ball, so the map shows a bunker or rough lie too. */
function LiePatch({ lie, y }: { lie: string; y: number }) {
  if (lie === 'bunker') {
    return (
      <g>
        <rect x={50} y={y - 6} width={28} height={14} fill={PAL.ink} />
        <rect x={52} y={y - 8} width={24} height={18} fill={PAL.ink} />
        <rect x={52} y={y - 4} width={24} height={10} fill={PAL.sand} />
        <rect x={54} y={y - 6} width={20} height={14} fill={PAL.sand} />
        <rect x={54} y={y - 6} width={20} height={2} fill={PAL.sandDark} />
        <rect x={56} y={y + 4} width={2} height={2} fill={PAL.sandLight} />
        <rect x={70} y={y + 2} width={2} height={2} fill={PAL.sandLight} />
      </g>
    );
  }
  if (lie === 'rough') {
    return (
      <g>
        {[-12, -8, 6, 10, -4, 2].map((dx, i) => (
          <rect key={i} x={CENTRE_X + dx} y={y - 2 + (i % 3) * 2} width={2} height={6} fill={i % 2 ? PAL.roughLight : PAL.rough} />
        ))}
      </g>
    );
  }
  return null;
}

interface MapProps {
  /** Lie id at rest (tee, fairway, rough, bunker, green, holed, picked-up). */
  lie: string;
  /** Yards to pin shown at rest (the landed state), 0 when holed. */
  remaining: number;
  holed: boolean;
  /** Present while the ball is flying (motion on). */
  flight: Flight | null;
  state: 'idle' | 'flying' | 'landed';
  animKind?: AnimKind;
  motionOn: boolean;
}

/** The vertical hole map with the ball: `hole-progress` (spec §7.3, §9.4). */
export function HoleMap({ lie, remaining, holed, flight, state, animKind, motionOn }: MapProps) {
  const progress = holed ? 440 : 440 - remaining;
  const restY = yOf(holed ? 0 : remaining);
  const p = flight ? pose(flight) : null;
  const ballY = p ? p.y : restY;
  const lift = p ? p.lift : 0;
  const scale = p ? p.scale : holed ? 0.75 : 1;
  const ballVisible = p ? p.visible : true;
  const tagText = holed ? 'Holed' : `${remaining} yds`;

  return (
    <div
      className={`hole-progress${motionOn ? ' motion-on' : ''}`}
      data-testid="hole-progress"
      role="progressbar"
      aria-label="Hole progress"
      aria-valuemin={0}
      aria-valuemax={440}
      aria-valuenow={progress}
      aria-valuetext={holed ? 'Holed' : `${remaining} yds to pin`}
      data-state={state}
      data-anim-kind={animKind}
    >
      <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} width={MAP_W} height={MAP_H} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
        <Defs id="hm" />
        <Scenery id="hm" testIds lit={holed} />

        <LiePatch lie={lie} y={yOf(holed ? 0 : remaining)} />

        {/* Shadow stays on the ground while the ball rises (top-down arc). */}
        {ballVisible && !holed && (
          <ellipse cx={CENTRE_X + lift * 0.5} cy={ballY + 3} rx={5} ry={2.5} fill={PAL.ink} opacity={0.5} />
        )}
        {p?.trail.map((d, i) => (
          <rect
            key={`trail${i}`}
            x={CENTRE_X - 2 + (i % 2)}
            y={Math.round(d.y - d.lift) - 2}
            width={4 - Math.floor(i / 2)}
            height={4 - Math.floor(i / 2)}
            fill={i === 0 ? PAL.ball : PAL.lamp}
            opacity={0.85 - i * 0.18}
          />
        ))}
        {p?.effects}

        <g
          data-testid="ball-marker"
          data-yards={holed ? 0 : remaining}
          transform={`translate(${CENTRE_X} ${Math.round(ballY - lift)})`}
          opacity={ballVisible ? 1 : 0}
        >
          <circle r={14} fill="url(#hm-halo)" className={state !== 'flying' && motionOn ? 'halo pulse' : 'halo'} />
          <g transform={`scale(${scale})`}>{rects(BALL_PIXELS, 'ball')}</g>
        </g>

        {state !== 'flying' && (
          <g data-testid="ball-tag" transform={`translate(0 ${restY})`}>
            <rect x={72} y={-1} width={4} height={2} fill={PAL.ink} />
            <rect x={74} y={-9} width={50} height={18} fill={PAL.ink} />
            <rect x={76} y={-7} width={46} height={14} fill={PAL.lamp} />
            <rect x={76} y={-7} width={46} height={2} fill="#F3C56A" />
            <text x={99} y={3.5} textAnchor="middle" className="tag-text" fill={PAL.night}>
              {tagText}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
