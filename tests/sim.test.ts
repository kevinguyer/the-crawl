import { describe, expect, it } from 'vitest';
import { NEVER_COLLAPSES } from '../src/core/rules';
import { computeFov } from '../src/sim/fov';
import { findPath } from '../src/sim/path';
import { floorFromArt } from './helpers';

function fovOf(rows: string[], radius = 10): { seen: (x: number, y: number) => boolean } {
  const { floor, start } = floorFromArt(rows);
  const out = new Uint8Array(floor.tiles.length);
  computeFov(floor.tiles, floor.width, floor.height, start.x, start.y, radius, out);
  return { seen: (x, y) => out[y * floor.width + x] === 1 };
}

describe('field of view', () => {
  it('sees a whole open room, walls included', () => {
    const rows = ['#########', '#.......#', '#...@...#', '#.......#', '#########'];
    const { seen } = fovOf(rows);
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[0]!.length; x++) expect(seen(x, y), `${x},${y}`).toBe(true);
    }
  });

  it('does not see through walls', () => {
    const { seen } = fovOf(['#########', '#.@.#...#', '#...#...#', '#########']);
    expect(seen(4, 1)).toBe(true); // the wall itself
    expect(seen(5, 1)).toBe(false);
    expect(seen(6, 2)).toBe(false);
  });

  it('is blocked by a closed door and not by an open one', () => {
    const closed = fovOf(['#########', '#.@.+...#', '#########']);
    expect(closed.seen(4, 1)).toBe(true);
    expect(closed.seen(5, 1)).toBe(false);
    const open = fovOf(['#########', '#.@./...#', '#########']);
    expect(open.seen(5, 1)).toBe(true);
    expect(open.seen(7, 1)).toBe(true);
  });

  it('stops at its radius', () => {
    const row = '#@' + '.'.repeat(30) + '#';
    const { seen } = fovOf(['#'.repeat(row.length), row, '#'.repeat(row.length)], 10);
    expect(seen(11, 1)).toBe(true);
    expect(seen(12, 1)).toBe(false);
  });

  it('sees along a corridor but not around its corner', () => {
    const { seen } = fovOf([
      '########',
      '#@.....#',
      '######.#',
      '######.#',
      '#......#',
      '########',
    ]);
    expect(seen(6, 1)).toBe(true);
    expect(seen(6, 4)).toBe(false);
    expect(seen(2, 4)).toBe(false);
  });
});

describe('pathfinding', () => {
  const setup = (rows: string[], explored = true) => {
    const { floor, start } = floorFromArt(rows);
    if (explored) floor.explored.fill(1);
    return { floor, start };
  };
  const all = { keyRing: [] as string[], exploredOnly: true };

  it('finds the shortest way round a wall', () => {
    const { floor, start } = setup(['#######', '#@.#..#', '#..#..#', '#.....#', '#######']);
    const path = findPath(floor, start, { x: 5, y: 1 }, all)!;
    expect(path[path.length - 1]).toEqual({ x: 5, y: 1 });
    expect(path).toHaveLength(6);
    // Each step moves to a neighbouring tile.
    let prev = start;
    for (const p of path) {
      expect(Math.max(Math.abs(p.x - prev.x), Math.abs(p.y - prev.y))).toBe(1);
      prev = p;
    }
  });

  it('never cuts a corner', () => {
    const { floor, start } = setup(['#####', '#@#.#', '#...#', '#####']);
    const path = findPath(floor, start, { x: 3, y: 1 }, all)!;
    // Down, right, right, up: the diagonal past the wall corner is not allowed.
    expect(path).toEqual([
      { x: 1, y: 2 },
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 3, y: 1 },
    ]);
  });

  it('goes through closed doors, and through locked doors only with the key', () => {
    const { floor, start } = setup(['#######', '#@.+.R>', '#######']);
    expect(findPath(floor, start, { x: 4, y: 1 }, all)).toHaveLength(3);
    expect(findPath(floor, start, { x: 6, y: 1 }, all)).toBeNull();
    expect(findPath(floor, start, { x: 6, y: 1 }, { keyRing: ['red'], exploredOnly: true })).toHaveLength(5);
    expect(findPath(floor, start, { x: 6, y: 1 }, { keyRing: ['blue'], exploredOnly: true })).toBeNull();
  });

  it('only uses explored tiles when asked to', () => {
    const { floor, start } = setup(['######', '#@...#', '######'], false);
    floor.explored[1 * 6 + 1] = 1;
    floor.explored[1 * 6 + 2] = 1;
    expect(findPath(floor, start, { x: 2, y: 1 }, all)).toHaveLength(1);
    expect(findPath(floor, start, { x: 4, y: 1 }, all)).toBeNull();
    expect(findPath(floor, start, { x: 4, y: 1 }, { keyRing: [], exploredOnly: false })).toHaveLength(3);
  });

  it('returns an empty route to where you already are, and null for walls', () => {
    const { floor, start } = setup(['#####', '#@..#', '#####']);
    expect(findPath(floor, start, start, all)).toEqual([]);
    expect(findPath(floor, start, { x: 0, y: 0 }, all)).toBeNull();
    expect(findPath(floor, start, { x: 99, y: 99 }, all)).toBeNull();
  });
});

describe('collapse field', () => {
  it('measures steps to the nearest stairwell, and walls fall with their rooms', () => {
    const { floor } = floorFromArt(['########', '#>....>#', '########', '########']);
    const d = (x: number, y: number) => floor.collapseDist[y * floor.width + x];
    expect(d(1, 1)).toBe(0);
    expect(d(3, 1)).toBe(2);
    expect(d(4, 1)).toBe(2);
    expect(floor.collapseMax).toBe(2);
    expect(d(3, 0)).toBe(1); // a wall takes the smallest distance of the open tiles it touches
    expect(d(0, 0)).toBe(0); // so the walls round a stairwell stand to the end
    expect(d(3, 3)).toBe(NEVER_COLLAPSES); // solid rock touching nothing
  });
});
