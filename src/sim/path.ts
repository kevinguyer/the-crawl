import { Tile, WALKABLE } from '../core/tiles';
import type { FloorState, Vec2 } from '../core/types';
import { stepsFrom } from './grid';

export interface PathOptions {
  /** Keys held; locked doors with a matching key count as passable. */
  keyRing: string[];
  /** Only route through tiles the party has seen. */
  exploredOnly: boolean;
  /** Extra tiles to treat as impassable, e.g. ones other actors are standing on. */
  blocked?: (index: number) => boolean;
}

/**
 * The route a crawler is walked along when the player clicks somewhere.
 * Whoever steps on ice slides, which throws an ordinary route out. So: round
 * the ice if there is a way round; failing that, a route that knows how ice
 * works; and only if the target is somewhere nobody can stop, the plain one.
 */
export function travelPath(floor: FloorState, from: Vec2, to: Vec2, opts: PathOptions): Vec2[] | null {
  const { tiles, width } = floor;
  if (!tiles.includes(Tile.Ice)) return findPath(floor, from, to, opts);
  const goal = to.y * width + to.x;
  const dry = findPath(floor, from, to, { ...opts, blocked: (i) => (i !== goal && tiles[i] === Tile.Ice) || (opts.blocked?.(i) ?? false) });
  return dry ?? slidePath(floor, from, to, opts) ?? findPath(floor, from, to, opts);
}

/**
 * A route across ice. A step onto ice carries on the same way until it leaves
 * the ice or something stops it, so the search goes from one place a crawler
 * can stand to the next, and the route it returns lists every tile passed over.
 */
export function slidePath(floor: FloorState, from: Vec2, to: Vec2, opts: PathOptions): Vec2[] | null {
  const { tiles, width, height } = floor;
  if (to.x < 0 || to.y < 0 || to.x >= width || to.y >= height) return null;
  const start = from.y * width + from.x;
  const goal = to.y * width + to.x;
  const passable = (i: number): boolean => {
    if (opts.exploredOnly && !floor.explored[i]) return false;
    if (opts.blocked && opts.blocked(i)) return false;
    const t = tiles[i]!;
    if (WALKABLE[t] || t === Tile.DoorClosed) return true;
    return t === Tile.DoorLocked && opts.keyRing.includes(floor.locks[i] ?? '');
  };
  // A slide only carries on over open floor: a door stops it.
  const open = (i: number) => WALKABLE[tiles[i]!]! && passable(i);
  if (!passable(goal)) return null;
  if (start === goal) return [];

  const prev = new Int32Array(tiles.length).fill(-1);
  const trails = new Map<number, number[]>();
  const queue = [start];
  prev[start] = start;
  const next: number[] = [];
  for (let head = 0; head < queue.length && prev[goal] === -1; head++) {
    const i = queue[head]!;
    const x = i % width;
    const y = (i - x) / width;
    const n = stepsFrom(tiles, width, height, i, passable, next);
    for (let k = 0; k < n; k++) {
      const first = next[k]!;
      const trail = [first];
      let rest = first;
      if (tiles[first] === Tile.Ice) {
        const dx = (first % width) - x;
        const dy = Math.floor(first / width) - y;
        for (;;) {
          const rx = rest % width;
          const ry = (rest - rx) / width;
          const nx = rx + dx;
          const ny = ry + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) break;
          const ni = ny * width + nx;
          if (!open(ni)) break;
          if (dx !== 0 && dy !== 0 && (!open(ry * width + nx) || !open(ny * width + rx))) break;
          rest = ni;
          trail.push(ni);
          if (tiles[ni] !== Tile.Ice) break;
        }
      }
      if (prev[rest] !== -1) continue;
      prev[rest] = i;
      trails.set(rest, trail);
      queue.push(rest);
    }
  }
  if (prev[goal] === -1) return null;

  const legs: number[][] = [];
  for (let i = goal; i !== start; i = prev[i]!) legs.push(trails.get(i)!);
  return legs
    .reverse()
    .flat()
    .map((i) => ({ x: i % width, y: Math.floor(i / width) }));
}

/**
 * Shortest route from one tile to another, as the list of tiles to step onto
 * (excluding the start). Returns null if there is no known way there, and an
 * empty list if already standing on the target. Closed doors are passable:
 * walking into one opens it.
 */
export function findPath(floor: FloorState, from: Vec2, to: Vec2, opts: PathOptions): Vec2[] | null {
  const { tiles, width, height } = floor;
  if (to.x < 0 || to.y < 0 || to.x >= width || to.y >= height) return null;
  const start = from.y * width + from.x;
  const goal = to.y * width + to.x;

  const passable = (i: number): boolean => {
    if (opts.exploredOnly && !floor.explored[i]) return false;
    if (opts.blocked && opts.blocked(i)) return false;
    const t = tiles[i]!;
    if (WALKABLE[t]) return true;
    if (t === Tile.DoorClosed) return true;
    if (t === Tile.DoorLocked) return opts.keyRing.includes(floor.locks[i] ?? '');
    return false;
  };
  if (!passable(goal)) return null;
  if (start === goal) return [];

  const prev = new Int32Array(tiles.length).fill(-1);
  const queue = new Int32Array(tiles.length);
  let head = 0;
  let tail = 0;
  prev[start] = start;
  queue[tail++] = start;
  const next: number[] = [];
  while (head < tail) {
    const i = queue[head++]!;
    if (i === goal) break;
    const n = stepsFrom(tiles, width, height, i, passable, next);
    for (let k = 0; k < n; k++) {
      const ni = next[k]!;
      if (prev[ni] !== -1) continue;
      prev[ni] = i;
      queue[tail++] = ni;
    }
  }
  if (prev[goal] === -1) return null;

  const path: Vec2[] = [];
  for (let i = goal; i !== start; i = prev[i]!) {
    path.push({ x: i % width, y: Math.floor(i / width) });
  }
  return path.reverse();
}
