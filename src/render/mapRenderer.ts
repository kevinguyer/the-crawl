import { eliteDef } from '../content/elites';
import { itemDef, KIND_GLYPHS, TIER_COLORS } from '../content/items';
import { keyDef } from '../content/keys';
import { themeById } from '../content/themes';
import { NEVER_COLLAPSES } from '../core/rules';
import { OPAQUE, Tile } from '../core/tiles';
import { actorAt, leaderOf, type GameState, type Vec2 } from '../core/types';
import { chebyshev } from '../sim/actors';
import { moveBudget, reach, routeTo, type ReachNode } from '../sim/combat';
import { hasLineOfSight } from '../sim/los';
import { VALVE_MAX_MS } from '../sim/themeRules';
import { CLOUD_TINT, CLUTTER_FG, CREDITS_FG, dim, DOOR_FG, mix, SAFE_FG, SAFE_TINT, STAIRS_BG, STAIRS_FG, THEME_TILES, VALVE_COLORS, VALVE_GLYPHS, VOID_COLOR } from './colors';
import { GlyphAtlas } from './glyphAtlas';

const HOVER_COLOR = 'rgba(160, 255, 190, 0.75)';
const PATH_COLOR = 'rgba(109, 255, 160, 0.13)';
const RANGE_COLOR = 'rgba(90, 170, 255, 0.17)';
const ROUTE_COLOR = 'rgba(120, 200, 255, 0.3)';
const TARGET_COLOR = 'rgba(255, 90, 72, 0.95)';
const FLOATER_MS = 900;
/** However quiet things are, the map is redrawn at least this often. */
const IDLE_REDRAW_MS = 250;

/** How the player has asked for the map to be shown (ui/settings.ts). */
export interface RenderOptions {
  /** Danger in orange and safety in blue, for anybody who cannot tell red from green. */
  colorBlind: boolean;
  /** No flashing, pulsing or drifting. */
  calm: boolean;
}

/** The colours that carry meaning, in both palettes. */
const SIGNALS = {
  standard: {
    aware: '#ff2a2a',
    safeTint: SAFE_TINT,
    safeLine: SAFE_FG,
    hover: HOVER_COLOR,
    target: TARGET_COLOR,
    path: PATH_COLOR,
    hp: ['#5fd16a', '#e7c93f', '#e0483b'],
    collapse: '230, 50, 30',
    telegraph: '255, 120, 30',
    warn: '200, 40, 25',
  },
  colorBlind: {
    aware: '#ff8a00',
    safeTint: 'rgba(86, 180, 233, 0.2)',
    safeLine: '#56b4e9',
    hover: 'rgba(150, 205, 255, 0.85)',
    target: 'rgba(255, 150, 20, 0.98)',
    path: 'rgba(110, 190, 255, 0.16)',
    hp: ['#56b4e9', '#f0e442', '#d55e00'],
    collapse: '240, 130, 0',
    telegraph: '240, 228, 66',
    warn: '213, 94, 0',
  },
} as const;

/** A thrown item being aimed: how far it goes and how wide it lands. */
export interface AimOverlay {
  range: number;
  radius: number;
}

interface Floater {
  x: number;
  y: number;
  text: string;
  color: string;
  born: number;
}
/** How many steps ahead of the fall line tiles start to flash. */
const COLLAPSE_WARNING_STEPS = 6;

/**
 * Draws the tile map and the actors on it. Reads game state, never changes it.
 * Works in device pixels throughout so glyphs stay crisp on high-DPI screens.
 *
 * Fog of war: unexplored tiles are not drawn, remembered tiles are dimmed,
 * tiles in view are drawn at full colour.
 */
export class MapRenderer {
  private ctx: CanvasRenderingContext2D;
  private atlas: GlyphAtlas | null = null;
  private cellCss = 20;
  private cell = 20;
  private dpr = 1;
  private viewW = 0;
  private viewH = 0;
  private originX = 0;
  private originY = 0;
  private floaters: Floater[] = [];
  private opts: RenderOptions = { colorBlind: false, calm: false };
  /** What the last frame was drawn from, so a frame with nothing new in it can be skipped. */
  private last = { version: -1, state: null as GameState | null, hx: -1, hy: -1, aim: null as AimOverlay | null, at: 0 };
  private dirty = true;
  private animating = false;
  /** Where the active crawler can walk this turn: worked out once per change, not once per frame. */
  private rangeCache: { version: number; key: string; map: Map<number, ReachNode> } | null = null;
  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  /** Call when the host element changes size. Sizes are CSS pixels. */
  resize(cssWidth: number, cssHeight: number, shownWidth = cssWidth, shownHeight = cssHeight): void {
    // `shown` is the size on the screen, which differs from the layout size when the interface is scaled.
    this.dpr = window.devicePixelRatio || 1;
    this.dirty = true;
    this.viewW = Math.max(1, Math.round(shownWidth * this.dpr));
    this.viewH = Math.max(1, Math.round(shownHeight * this.dpr));
    this.canvas.width = this.viewW;
    this.canvas.height = this.viewH;
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    this.rebuildAtlas();
  }

  setCellSize(cssPx: number): void {
    this.cellCss = Math.max(8, Math.min(48, Math.round(cssPx)));
    this.rebuildAtlas();
    this.dirty = true;
  }
  setOptions(opts: RenderOptions): void {
    this.opts = { ...opts };
    this.dirty = true;
  }

  getCellSize(): number {
    return this.cellCss;
  }

  /** A short-lived number or word that drifts up from a tile: damage, misses, healing. */
  addFloater(at: Vec2, text: string, color: string): void {
    const now = performance.now();
    // Several things landing on one tile at once are staggered so they can all be read.
    const stacked = this.floaters.filter((f) => f.x === at.x && f.y === at.y && now - f.born < 250).length;
    this.floaters.push({ x: at.x, y: at.y, text, color, born: now + stacked * 180 });
    this.dirty = true;
    if (this.floaters.length > 40) this.floaters.shift();
  }

  private rebuildAtlas(): void {
    const cell = Math.max(4, Math.round(this.cellCss * this.dpr));
    if (!this.atlas || this.atlas.cell !== cell) {
      this.cell = cell;
      this.atlas = new GlyphAtlas(cell);
    }
  }

  /** Centre the view on the leader, without showing past the map edge. */
  private updateCamera(state: GameState): void {
    const { width, height } = state.floor;
    const cell = this.cell;
    const leader = leaderOf(state);
    const place = (view: number, mapCells: number, focus: number): number => {
      const mapPx = mapCells * cell;
      if (mapPx <= view) return Math.floor((view - mapPx) / 2);
      const centred = Math.round(view / 2 - (focus + 0.5) * cell);
      return Math.max(view - mapPx, Math.min(0, centred));
    };
    this.originX = place(this.viewW, width, leader.pos.x);
    this.originY = place(this.viewH, height, leader.pos.y);
  }

  /**
   * Draw a frame. `version` goes up whenever the game says something has
   * happened; a frame with the same version, cursor and aim as the last one,
   * and nothing on it that moves by itself, is skipped. Returns whether it drew.
   */
  draw(state: GameState, hover: Vec2 | null, aim: AimOverlay | null = null, version = -1): boolean {
    const atlas = this.atlas;
    if (!atlas) return false;
    const now = performance.now();
    const was = this.last;
    const same =
      version >= 0 && version === was.version && state === was.state && (hover?.x ?? -1) === was.hx && (hover?.y ?? -1) === was.hy && aim === was.aim;
    if (same && !this.dirty && !this.animating && now - was.at < IDLE_REDRAW_MS) return false;
    this.last = { version, state, hx: hover?.x ?? -1, hy: hover?.y ?? -1, aim, at: now };
    this.dirty = false;
    const calm = this.opts.calm;
    const sig = this.opts.colorBlind ? SIGNALS.colorBlind : SIGNALS.standard;
    // Anything drawn below that changes with the clock rather than with the game sets this.
    let animating = this.floaters.length > 0;
    const ctx = this.ctx;
    const cell = this.cell;
    const f = state.floor;
    const { tiles, width, height, visible, explored } = f;
    const palette = themeById(f.themeId).palette;
    this.updateCamera(state);

    ctx.fillStyle = VOID_COLOR;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const x0 = Math.max(0, Math.floor(-this.originX / cell));
    const y0 = Math.max(0, Math.floor(-this.originY / cell));
    const x1 = Math.min(width - 1, Math.floor((this.viewW - this.originX) / cell));
    const y1 = Math.min(height - 1, Math.floor((this.viewH - this.originY) / cell));
    const inView = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

    const cellAt = (x: number, y: number, bg: string, glyph: string, fg: string) => {
      const px = this.originX + x * cell;
      const py = this.originY + y * cell;
      ctx.fillStyle = bg;
      ctx.fillRect(px, py, cell, cell);
      const { sx, sy } = atlas.get(glyph, fg);
      ctx.drawImage(atlas.canvas, sx, sy, cell, cell, px, py, cell, cell);
    };

    const collapsing = f.collapseLimit !== NEVER_COLLAPSES;
    const valves = new Map((f.theme.valves ?? []).map((v) => [v.i, v]));
    const flicker = calm ? 0.5 : 0.5 + 0.5 * Math.sin(now / 90);
    const line = Math.max(1, Math.round(this.dpr));
    /** A stroke from corner to corner: the mark for "this tile is about to be bad", whatever the colours are doing. */
    const slash = (x: number, y: number, color: string, both: boolean) => {
      const px = this.originX + x * cell;
      const py = this.originY + y * cell;
      ctx.strokeStyle = color;
      ctx.lineWidth = line;
      ctx.beginPath();
      ctx.moveTo(px + 2, py + cell - 2);
      ctx.lineTo(px + cell - 2, py + 2);
      if (both) {
        ctx.moveTo(px + 2, py + 2);
        ctx.lineTo(px + cell - 2, py + cell - 2);
      }
      ctx.stroke();
    };
    if (valves.size > 0 || (f.theme.clouds?.length ?? 0) > 0 || (f.scanUntilMs ?? 0) > state.timeMs) animating = true;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * width + x;
        if (!explored[i]) continue;
        const t = tiles[i]!;
        let bg: string;
        let fg: string;
        let glyph: string;
        switch (t) {
          case Tile.Wall:
            bg = palette.wallBg;
            fg = palette.wallFg;
            glyph = '#';
            break;
          case Tile.Floor:
            bg = palette.floorBg;
            fg = palette.floorFg;
            glyph = '·';
            break;
          case Tile.StairsDown:
            bg = STAIRS_BG;
            fg = STAIRS_FG;
            glyph = '>';
            break;
          case Tile.DoorClosed:
            bg = palette.wallBg;
            fg = DOOR_FG;
            glyph = '+';
            break;
          case Tile.DoorOpen:
            bg = palette.floorBg;
            fg = DOOR_FG;
            glyph = '/';
            break;
          case Tile.Clutter:
            bg = palette.floorBg;
            fg = CLUTTER_FG;
            glyph = '%';
            break;
          case Tile.DoorLocked: {
            // Locked doors show their key's shape on a block of its colour.
            const key = keyDef(f.locks[i]);
            bg = mix(key.color, '#000000', 0.5);
            fg = '#ffffff';
            glyph = key.glyph;
            break;
          }
          case Tile.Valve: {
            // The arrow is the way the steam goes; the colour is how soon it bursts.
            const valve = valves.get(i);
            const share = valve ? valve.pressure / VALVE_MAX_MS : 0;
            bg = palette.floorBg;
            glyph = valve ? (VALVE_GLYPHS[`${valve.dx},${valve.dy}`] ?? '▶') : '▶';
            fg = VALVE_COLORS[share >= 0.8 ? 2 : share >= 0.5 ? 1 : 0]!;
            if (share >= 0.8 && flicker > 0.5) fg = VALVE_COLORS[1]!;
            break;
          }
          default: {
            const look = THEME_TILES[t];
            if (!look) continue;
            bg = look.bg ?? palette.floorBg;
            fg = look.fg;
            glyph = look.glyph;
            if (t === Tile.Fire) {
              if (flicker > 0.5) fg = '#ff6a2a';
              if (!calm && visible[i]) animating = true;
            }
          }
        }
        if (!visible[i]) {
          bg = dim(bg);
          fg = dim(fg);
        }
        cellAt(x, y, bg, glyph, fg);

        // Tiles about to fall flash red.
        if (collapsing) {
          const d = f.collapseDist[i]!;
          if (d !== NEVER_COLLAPSES && d > f.collapseLimit - COLLAPSE_WARNING_STEPS) {
            ctx.fillStyle = `rgba(${sig.collapse}, ${0.16 + 0.24 * flicker})`;
            ctx.fillRect(this.originX + x * cell, this.originY + y * cell, cell, cell);
            slash(x, y, `rgba(${sig.collapse}, 0.75)`, false);
            if (!calm) animating = true;
          }
        }
      }
    }

    // Safe rooms: a wash over the floor and a line round the edge, so they read at a glance in any palette.
    for (const r of f.rooms) {
      if (r.kind !== 'safe') continue;
      for (let y = Math.max(y0, r.y); y <= Math.min(y1, r.y + r.h - 1); y++) {
        for (let x = Math.max(x0, r.x); x <= Math.min(x1, r.x + r.w - 1); x++) {
          const i = y * width + x;
          if (!explored[i] || tiles[i] === Tile.Collapsed) continue;
          const px = this.originX + x * cell;
          const py = this.originY + y * cell;
          ctx.fillStyle = sig.safeTint;
          ctx.fillRect(px, py, cell, cell);
          ctx.fillStyle = sig.safeLine;
          if (x === r.x) ctx.fillRect(px, py, line, cell);
          if (x === r.x + r.w - 1) ctx.fillRect(px + cell - line, py, line, cell);
          if (y === r.y) ctx.fillRect(px, py, cell, line);
          if (y === r.y + r.h - 1) ctx.fillRect(px, py + cell - line, cell, line);
        }
      }
    }

    for (const p of f.pickups) {
      const i = p.pos.y * width + p.pos.x;
      if (!explored[i] || !inView(p.pos.x, p.pos.y)) continue;
      let fg = CREDITS_FG;
      let glyph = '$';
      if (p.kind === 'key') {
        const key = keyDef(p.keyId);
        fg = key.color;
        glyph = key.glyph;
      } else if (p.kind === 'item') {
        // Shape says what kind of thing it is, colour says how rare.
        fg = p.item.unidentified ? '#9fb0a6' : TIER_COLORS[p.item.tier];
        glyph = KIND_GLYPHS[itemDef(p.item.defId).kind];
      }
      const lit = visible[i] === 1;
      cellAt(p.pos.x, p.pos.y, lit ? palette.floorBg : dim(palette.floorBg), glyph, lit ? fg : dim(fg));
    }

    // Spore clouds: a green haze over the tile each one is on and the ones round it.
    ctx.fillStyle = CLOUD_TINT;
    for (const c of f.theme.clouds ?? []) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = c.x + dx;
          const y = c.y + dy;
          if (!inView(x, y) || !visible[y * width + x] || OPAQUE[tiles[y * width + x]!]) continue;
          ctx.fillRect(this.originX + x * cell, this.originY + y * cell, cell, cell);
        }
      }
    }

    const leader = leaderOf(state);
    if (leader.path) {
      ctx.fillStyle = sig.path;
      for (const step of leader.path) {
        if (inView(step.x, step.y)) {
          ctx.fillRect(this.originX + step.x * cell, this.originY + step.y * cell, cell, cell);
        }
      }
    }

    const tint = (x: number, y: number, color: string) => {
      if (!inView(x, y)) return;
      ctx.fillStyle = color;
      ctx.fillRect(this.originX + x * cell, this.originY + y * cell, cell, cell);
    };
    const outline = (x: number, y: number, color: string) => {
      if (!inView(x, y)) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, Math.round(this.dpr));
      const inset = ctx.lineWidth / 2;
      ctx.strokeRect(
        this.originX + x * cell + inset,
        this.originY + y * cell + inset,
        cell - ctx.lineWidth,
        cell - ctx.lineWidth,
      );
    };

    // In a fight, on the party's turn: where it can still walk to, and the route to the hovered tile.
    const combat = state.combat;
    const active = combat ? state.actors[combat.active] : undefined;
    const partyTurn = !!combat && !!active && state.party.members.includes(active.id);
    let range: Map<number, ReachNode> | null = null;
    if (combat && active && partyTurn) {
      if (combat.path) {
        for (const step of combat.path) tint(step.x, step.y, ROUTE_COLOR);
      } else {
        if (aim) range = new Map();
        else {
          const key = `${active.id}:${active.pos.x},${active.pos.y}:${moveBudget(active)}`;
          const cached = this.rangeCache;
          if (cached && version >= 0 && cached.version === version && cached.key === key) range = cached.map;
          else {
            range = reach(state, active.pos, moveBudget(active));
            this.rangeCache = { version, key, map: range };
          }
        }
        for (const [i, node] of range) {
          if (node.cost > 0) tint(i % width, Math.floor(i / width), RANGE_COLOR);
        }
        if (hover) {
          const hi = hover.y * width + hover.x;
          if (range.has(hi)) for (const step of routeTo(range, hi, width)) tint(step.x, step.y, ROUTE_COLOR);
        }
      }
    }

    // Area attacks that have been announced: get out of these tiles.
    for (const id in state.actors) {
      const a = state.actors[id]!;
      if (!a.telegraph || a.hp <= 0) continue;
      for (const p of a.telegraph.tiles) {
        if (!visible[p.y * width + p.x] || !inView(p.x, p.y)) continue;
        tint(p.x, p.y, `rgba(${sig.telegraph}, ${0.22 + 0.2 * flicker})`);
        slash(p.x, p.y, `rgba(${sig.telegraph}, 0.85)`, true);
        if (!calm) animating = true;
      }
    }

    const scanning = (f.scanUntilMs ?? 0) > state.timeMs;
    const barH = Math.max(2, Math.round(cell * 0.12));
    const marks: { x: number; y: number; text: string; color: string }[] = [];
    for (const id in state.actors) {
      const a = state.actors[id]!;
      if (!inView(a.pos.x, a.pos.y)) continue;
      const i = a.pos.y * width + a.pos.x;
      const mine = state.party.members.includes(a.id);
      // Party members are always shown; anything else only while in sight, or while a scan is still showing it.
      const scanned = !mine && !visible[i] && scanning && a.spotted && a.hp > 0;
      if (!mine && !visible[i] && !scanned) continue;
      // Whatever is lying in wait is not there, as far as anybody can see.
      if (a.hidden && !scanning) continue;
      const under = tiles[i];
      let bg = under === Tile.StairsDown ? STAIRS_BG : under === Tile.Collapsed ? VOID_COLOR : (THEME_TILES[under ?? 0]?.bg ?? palette.floorBg);
      if (a.boss) bg = mix(bg, '#b040ff', 0.3);
      let fg = a.hp > 0 ? a.color : '#7a2a2a';
      if (!mine && a.aware) bg = mix(bg, sig.aware, 0.26);
      // The same thing said without colour: ! is coming for you, z is asleep.
      if (!mine && a.hp > 0 && !scanned) {
        if (a.aware) marks.push({ x: a.pos.x, y: a.pos.y, text: '!', color: '#ffffff' });
        else if (a.behavior === 'asleep') marks.push({ x: a.pos.x, y: a.pos.y, text: 'z', color: '#c9d4cc' });
      }
      if (!mine && a.behavior === 'asleep') fg = mix(fg, bg, 0.45);
      if (scanned) {
        bg = mix(VOID_COLOR, '#6fd3c7', 0.18);
        fg = mix(fg, '#6fd3c7', 0.5);
      }
      if (mine && a.sneaking && a.hp > 0) fg = mix(fg, '#4a6a8a', 0.55);
      cellAt(a.pos.x, a.pos.y, bg, a.glyph, fg);
      // Elites wear a ring in their affix's colour; bosses wear gold.
      if (a.hp > 0 && a.boss) outline(a.pos.x, a.pos.y, '#ffd84a');
      else if (a.hp > 0 && a.elite) outline(a.pos.x, a.pos.y, eliteDef(a.elite)?.color ?? '#ffffff');

      // A thin health bar under anything hurt, and under everyone in a fight.
      if (a.hp > 0 && (a.hp < a.hpMax || (combat && (mine || a.aware)))) {
        const px = this.originX + a.pos.x * cell;
        const py = this.originY + (a.pos.y + 1) * cell - barH;
        const share = Math.max(0, Math.min(1, a.hp / a.hpMax));
        ctx.fillStyle = '#1a0d0c';
        ctx.fillRect(px, py, cell, barH);
        ctx.fillStyle = sig.hp[share > 0.5 ? 0 : share > 0.25 ? 1 : 2]!;
        ctx.fillRect(px, py, Math.max(1, Math.round(cell * share)), barH);
      }
    }

    if (marks.length > 0) {
      ctx.font = `bold ${Math.max(8, Math.round(cell * 0.5))}px Consolas, Menlo, monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(2, Math.round(this.dpr * 2));
      ctx.strokeStyle = '#000000';
      for (const m of marks) {
        const px = this.originX + (m.x + 1) * cell - 1;
        const py = this.originY + m.y * cell - Math.round(cell * 0.12);
        ctx.strokeText(m.text, px, py);
        ctx.fillStyle = m.color;
        ctx.fillText(m.text, px, py);
      }
    }
    if (combat && active && active.hp > 0) {
      const ai = active.pos.y * width + active.pos.x;
      if (partyTurn || visible[ai]) outline(active.pos.x, active.pos.y, partyTurn ? '#ffffff' : sig.target);
    }

    if (aim && hover) {
      // Where a thrown item would land, and everything it would catch.
      const ok =
        chebyshev(leader.pos, hover) <= aim.range && visible[hover.y * width + hover.x] === 1 && hasLineOfSight(f, leader.pos, hover);
      for (let y = hover.y - aim.radius; y <= hover.y + aim.radius; y++) {
        for (let x = hover.x - aim.radius; x <= hover.x + aim.radius; x++) {
          if (x < 0 || y < 0 || x >= width || y >= height || !explored[y * width + x]) continue;
          tint(x, y, ok ? 'rgba(255, 150, 40, 0.34)' : 'rgba(140, 140, 140, 0.22)');
        }
      }
      outline(hover.x, hover.y, ok ? '#ffb347' : '#8a918c');
    } else if (hover && inView(hover.x, hover.y)) {
      const target = actorAt(state, hover.x, hover.y);
      const hostile = !!target && !state.party.members.includes(target.id) && visible[hover.y * width + hover.x] === 1;
      outline(hover.x, hover.y, hostile ? sig.target : sig.hover);
    }
    this.drawFloaters(calm);

    // The whole view reddens as the floor runs out of time.
    const stage = state.clock.stage;
    if (stage !== 'normal') {
      const strength = stage === 'warning' ? 0.05 : 0.1;
      const pulse = stage === 'warning' || calm ? 0 : 0.04 * (0.5 + 0.5 * Math.sin(now / 180));
      if (stage !== 'warning' && !calm) animating = true;
      ctx.fillStyle = `rgba(${sig.warn}, ${strength + pulse})`;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
    this.animating = animating || this.floaters.length > 0;
    return true;
  }

  private drawFloaters(calm: boolean): void {
    if (this.floaters.length === 0) return;
    const ctx = this.ctx;
    const cell = this.cell;
    const now = performance.now();
    this.floaters = this.floaters.filter((f) => now - f.born < FLOATER_MS);
    ctx.font = `bold ${Math.max(10, Math.round(cell * 0.62))}px Consolas, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2, Math.round(this.dpr * 2));
    for (const f of this.floaters) {
      const age = (now - f.born) / FLOATER_MS;
      if (age < 0) continue;
      const px = this.originX + (f.x + 0.5) * cell;
      const py = this.originY + (f.y + 0.2 - (calm ? 0.45 : age * 0.9)) * cell;
      ctx.globalAlpha = age < 0.6 ? 1 : 1 - (age - 0.6) / 0.4;
      ctx.strokeStyle = '#000000';
      ctx.strokeText(f.text, px, py);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, px, py);
    }
    ctx.globalAlpha = 1;
  }

  /** How far across the view the leader was drawn last frame: 0 is the left edge, 1 the right. */
  focusX(state: GameState): number {
    return (this.originX + (leaderOf(state).pos.x + 0.5) * this.cell) / Math.max(1, this.viewW);
  }
  /**
   * How many of the things worth watching (the party, and whatever living thing is in sight) are drawn
   * in a horizontal band of the view. `from` and `to` are fractions of its height; only the middle
   * `across` of its width counts. Whatever is laid over the map uses this to keep off the action.
   */
  crowd(state: GameState, from: number, to: number, across = 0.9): number {
    const { width, visible } = state.floor;
    const half = this.cell / 2;
    const side = ((1 - across) / 2) * this.viewW;
    let n = 0;
    for (const id in state.actors) {
      const a = state.actors[id]!;
      if (a.hp <= 0) continue;
      if (!state.party.members.includes(a.id) && !visible[a.pos.y * width + a.pos.x]) continue;
      const cx = this.originX + a.pos.x * this.cell + half;
      const cy = this.originY + a.pos.y * this.cell + half;
      // A tile counts if any of it is in the band, not just its middle.
      if (cx + half < side || cx - half > this.viewW - side) continue;
      if (cy + half >= from * this.viewH && cy - half <= to * this.viewH) n++;
    }
    return n;
  }
  /** Map tile under a mouse position (client coordinates), or null if off the map. */
  screenToTile(clientX: number, clientY: number, state: GameState): Vec2 | null {
    const rect = this.canvas.getBoundingClientRect();
    // Measured against the size on screen, so it holds when the interface is scaled.
    const px = (clientX - rect.left) * (this.canvas.width / Math.max(1, rect.width));
    const py = (clientY - rect.top) * (this.canvas.height / Math.max(1, rect.height));
    const x = Math.floor((px - this.originX) / this.cell);
    const y = Math.floor((py - this.originY) / this.cell);
    if (x < 0 || y < 0 || x >= state.floor.width || y >= state.floor.height) return null;
    return { x, y };
  }
}
