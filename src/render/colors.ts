export const VOID_COLOR = '#06080a';
export const STAIRS_FG = '#ffd84a';
export const STAIRS_BG = '#3b3300';
export const DOOR_FG = '#d9a441';
export const CREDITS_FG = '#ffd84a';
export const SAFE_TINT = 'rgba(70, 230, 140, 0.13)';
export const SAFE_FG = '#46e68c';
export const CLUTTER_FG = '#8d8168';
export const MOB_FG = '#ff5a48';

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Blend a #rrggbb colour toward another by t (0 = unchanged, 1 = the other colour). */
export function mix(hex: string, toward: string, t: number): string {
  const a = channels(hex);
  const b = channels(toward);
  const c = a.map((v, i) => Math.round(v + (b[i]! - v) * t));
  return `#${((1 << 24) | (c[0]! << 16) | (c[1]! << 8) | c[2]!).toString(16).slice(1)}`;
}

const dimCache = new Map<string, string>();

/** The colour of something remembered but not currently in view. */
export function dim(hex: string): string {
  let out = dimCache.get(hex);
  if (!out) {
    out = mix(hex, VOID_COLOR, 0.6);
    dimCache.set(hex, out);
  }
  return out;
}

/**
 * How the themes' own tiles are drawn (docs/PRD.md section 5.1). No `bg` means
 * the theme's ordinary floor colour shows through.
 */
export const THEME_TILES: Record<number, { glyph: string; fg: string; bg?: string }> = {
  9: { glyph: '"', fg: '#58b848', bg: '#10260f' },
  10: { glyph: '"', fg: '#7bd15a', bg: '#132c0e' },
  11: { glyph: '^', fg: '#ffb040', bg: '#4a1404' },
  12: { glyph: '·', fg: '#d6f3ff', bg: '#16394a' },
  13: { glyph: '↑', fg: '#e7b53c', bg: '#1d1d24' },
  14: { glyph: '→', fg: '#e7b53c', bg: '#1d1d24' },
  15: { glyph: '↓', fg: '#e7b53c', bg: '#1d1d24' },
  16: { glyph: '←', fg: '#e7b53c', bg: '#1d1d24' },
  17: { glyph: ',', fg: '#b3a465', bg: '#2a2718' },
  18: { glyph: '~', fg: '#6cbcff', bg: '#0c2e4e' },
  19: { glyph: '▶', fg: '#cfd6dd' },
  20: { glyph: '№', fg: '#ffd84a' },
  21: { glyph: '·', fg: '#e6d79a', bg: '#2e2a17' },
};
export const CLOUD_TINT = 'rgba(150, 225, 90, 0.24)';
export const VALVE_GLYPHS: Record<string, string> = { '0,-1': '▲', '1,0': '▶', '0,1': '▼', '-1,0': '◀' };
export const VALVE_COLORS = ['#cfd6dd', '#ffd84a', '#ff5a3c'];
