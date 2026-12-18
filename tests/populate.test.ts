import { describe, expect, it } from 'vitest';
import { MOBS, mobDef, mobsForTheme } from '../src/content/mobs';
import { THEMES } from '../src/content/themes';
import { Game, MAX_DEPTH } from '../src/core/game';
import { DOOR, Tile, WALKABLE } from '../src/core/tiles';
import { leaderOf } from '../src/core/types';
import { generateFloor } from '../src/gen/floorGen';
import { ELITE_COST, MIN_SPAWN_TILE_STEPS, spawnBudget } from '../src/gen/populate';
import { validateFloor } from '../src/gen/validate';
import { depthScale, livingMobs } from '../src/sim/actors';
import { perceives } from '../src/sim/combat';
import { bfsDistances, DIRS8 } from '../src/sim/grid';

const SEEDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];

describe('the mob roster', () => {
  it('has seven mobs for every theme, with every role among them and no bosses', () => {
    for (const theme of THEMES) {
      const roles = mobsForTheme(theme.id).map((m) => m.role);
      expect(roles, theme.id).toHaveLength(7);
      expect([...new Set(roles)].sort(), theme.id).toEqual(['ambusher', 'bruiser', 'caster', 'fodder', 'ranged', 'skirmisher']);
    }
  });

  it('has unique ids, and a glyph, attack and description for everything', () => {
    expect(new Set(MOBS.map((m) => m.id)).size).toBe(MOBS.length);
    for (const m of MOBS) {
      expect(m.glyph, m.id).toHaveLength(1);
      expect(m.desc.length, m.id).toBeGreaterThan(10);
      expect(m.attack.damage[0], m.id).toBeLessThanOrEqual(m.attack.damage[1]);
      expect(m.attack.apCost, m.id).toBeLessThanOrEqual(m.ap);
      if (m.role === 'bruiser') expect(m.slam, m.id).toBeDefined();
    }
  });
});

describe('populating a floor', () => {
  it('spends the floor budget on mobs from the floor theme, away from the entry', { timeout: 60_000 }, () => {
    for (const seed of SEEDS) {
      const game = Game.newRun(seed);
      for (let depth = 1; depth <= MAX_DEPTH; depth++) {
        if (depth > 1) game.dispatch({ type: 'DevGotoFloor', depth });
        const s = game.state;
        const f = s.floor;
        const where = `${seed} floor ${depth}`;
        const mobs = livingMobs(s);
        const open = (i: number) => WALKABLE[f.tiles[i]!]! || DOOR[f.tiles[i]!]!;
        const fromEntry = bfsDistances(f.tiles, f.width, f.height, [f.entry.y * f.width + f.entry.x], open);

        let cost = 0;
        const taken = new Set<number>();
        // A boss and its escort are extra: they do not come out of the floor's budget.
        const retinues = new Set(mobs.filter((m) => m.boss).map((m) => m.group));
        expect(mobs.filter((m) => m.boss === 'district'), where).toHaveLength(1);
        expect(mobs.filter((m) => m.boss === 'floor'), where).toHaveLength(depth >= 2 ? 1 : 0);
        for (const m of mobs) {
          const def = mobDef(m.defId!)!;
          const i = m.pos.y * f.width + m.pos.x;
          if (!retinues.has(m.group)) cost += def.cost + (m.elite ? ELITE_COST : 0);
          expect(def.theme, where).toBe(f.themeId);
          expect(WALKABLE[f.tiles[i]!], where).toBe(true);
          if (depth === 1) expect(m.elite && !m.boss, where).toBeFalsy();
          expect(taken.has(i), where).toBe(false);
          taken.add(i);
          expect(fromEntry[i], where).toBeGreaterThanOrEqual(MIN_SPAWN_TILE_STEPS);
          expect(m.aware, where).toBe(false);
          if (!m.elite) expect(m.hpMax, where).toBe(Math.max(1, Math.round(def.hp * depthScale(depth))));
          // Nobody is already looking at the crawler as they arrive.
          expect(perceives(s, m, leaderOf(s)), where).toBe(false);
        }
        // The last group placed can run over by what its elites cost.
        expect(cost, where).toBeLessThanOrEqual(spawnBudget(depth) + 3 * ELITE_COST);
        expect(cost, where).toBeGreaterThanOrEqual(spawnBudget(depth) * 0.7);
        expect(s.mode, where).toBe('explore');

        // The farthest stairwell always has something standing in its room.
        const far = f.rooms.find((r) => r.kind === 'stairs' && f.stairs[0]!.x >= r.x && f.stairs[0]!.x < r.x + r.w && f.stairs[0]!.y >= r.y && f.stairs[0]!.y < r.y + r.h)!;
        const guards = mobs.filter((m) => m.pos.x >= far.x && m.pos.x < far.x + far.w && m.pos.y >= far.y && m.pos.y < far.y + far.h);
        expect(guards.length, where).toBeGreaterThan(0);
      }
    }
  });

  it('puts the same mobs in the same places for the same seed', () => {
    const list = (seed: string) =>
      livingMobs(Game.newRun(seed).state).map((m) => `${m.defId}@${m.pos.x},${m.pos.y}:${m.behavior}:${m.group}`);
    expect(list('repeat')).toEqual(list('repeat'));
    expect(list('repeat')).not.toEqual(list('different'));
  });

  it('clears out the old floor when the party goes down', () => {
    const game = Game.newRun('descend');
    const before = livingMobs(game.state).map((m) => m.id);
    game.dispatch({ type: 'DevGotoFloor', depth: 2 });
    const after = livingMobs(game.state).map((m) => m.id);
    expect(after.length).toBeGreaterThan(0);
    for (const id of before) expect(after).not.toContain(id);
  });
});

describe('clutter', () => {
  it('only ever sits in open floor, and leaves every floor valid', { timeout: 60_000 }, () => {
    let heaps = 0;
    for (const seed of SEEDS) {
      for (let depth = 1; depth <= MAX_DEPTH; depth++) {
        const f = generateFloor(seed, depth);
        expect(validateFloor(f, depth), `${seed} floor ${depth}`).toEqual([]);
        for (let i = 0; i < f.tiles.length; i++) {
          if (f.tiles[i] !== Tile.Clutter) continue;
          heaps++;
          const x = i % f.width;
          const y = Math.floor(i / f.width);
          for (const [dx, dy] of DIRS8) {
            expect(WALKABLE[f.tiles[(y + dy) * f.width + x + dx]!], `${seed} floor ${depth} at ${x},${y}`).toBe(true);
          }
          expect(f.pickups.some((p) => p.pos.x === x && p.pos.y === y)).toBe(false);
        }
      }
    }
    expect(heaps).toBeGreaterThan(SEEDS.length * MAX_DEPTH);
  });
});
