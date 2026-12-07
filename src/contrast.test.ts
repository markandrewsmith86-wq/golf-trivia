/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Read from disk: Vitest does not process CSS imports by default.
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

/** Tokens and computed ratios from specs/M1.md §9.1. */
const TOKENS: Record<string, string> = {
  night: '#0F1713',
  surface: '#18251E',
  raised: '#21332A',
  cream: '#F4EAD5',
  parchment: '#CFC3A6',
  lamp: '#E8A93A',
  mint: '#86D6B4',
  sky: '#9CC8E6',
  error: '#FF9C8A',
  wood: '#5B3A1F',
  ink: '#0A0F0C',
  pine: '#24402F',
  moss: '#3F6141',
  rough: '#4E5A2C',
  water: '#2F6C82',
  sand: '#CDB57E',
  green: '#5E9E4E',
  ball: '#FFFDF5',
};

const PAIRS: [string, string, number][] = [
  ['cream', 'night', 15.25],
  ['cream', 'surface', 13.29],
  ['cream', 'raised', 11.18],
  ['parchment', 'night', 10.42],
  ['parchment', 'surface', 9.08],
  ['parchment', 'raised', 7.64],
  ['lamp', 'night', 8.82],
  ['lamp', 'surface', 7.69],
  ['lamp', 'raised', 6.47],
  ['mint', 'night', 10.67],
  ['mint', 'surface', 9.3],
  ['mint', 'raised', 7.82],
  ['sky', 'raised', 7.52],
  ['error', 'night', 9.0],
  ['error', 'surface', 7.85],
  ['error', 'raised', 6.6],
  ['night', 'lamp', 8.82],
  ['night', 'cream', 15.25],
  ['cream', 'wood', 8.49],
  ['cream', 'pine', 9.5],
];

function rootTokens(source: string): Record<string, string> {
  const root = /:root\s*\{([^}]*)\}/.exec(source)?.[1] ?? '';
  const out: Record<string, string> = {};
  for (const m of root.matchAll(/--([a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2].toUpperCase();
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('palette and contrast (§9.1)', () => {
  it('AC33: :root tokens have the §9.1 hex values and every text pair is ≥ 4.5:1 and equal to the listed ratio ±0.01', () => {
    const tokens = rootTokens(css);
    for (const [name, hex] of Object.entries(TOKENS)) expect(tokens[name], `--${name}`).toBe(hex);
    for (const [fg, bg, listed] of PAIRS) {
      const r = ratio(tokens[fg], tokens[bg]);
      expect(r, `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(Math.abs(r - listed), `${fg} on ${bg}: ${r.toFixed(3)} vs ${listed}`).toBeLessThanOrEqual(0.01);
    }
  });

  it('non-text pairs: ball vs pine 11.15:1 and ink vs sand 9.67:1 (≥ 3:1)', () => {
    expect(ratio(TOKENS.ball, TOKENS.pine)).toBeCloseTo(11.15, 1);
    expect(ratio(TOKENS.ink, TOKENS.sand)).toBeCloseTo(9.67, 1);
  });
});
