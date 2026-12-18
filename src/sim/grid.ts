import { DOOR } from '../core/tiles';

/** Orthogonal steps first, so equally short routes prefer straight lines. */
export const DIRS8: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export type Passable = (index: number) => boolean;

/**
 * Fill `out` with the tile indices one step away from `i` and return how many.
 * Diagonal steps never cut a corner and never start, end or brush past a door,
 * so every route found this way is one the movement rules will accept.
 */
export function stepsFrom(
  tiles: Uint8Array,
  width: number,
  height: number,
  i: number,
  passable: Passable,
  out: number[],
): number {
  const x = i % width;
  const y = (i - x) / width;
  const hereIsDoor = DOOR[tiles[i]!];
  let n = 0;
  for (let d = 0; d < 8; d++) {
    const dx = DIRS8[d]![0];
    const dy = DIRS8[d]![1];
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    const ni = ny * width + nx;
    if (!passable(ni)) continue;
    if (dx !== 0 && dy !== 0) {
      if (hereIsDoor || DOOR[tiles[ni]!]) continue;
      const sideX = y * width + nx;
      const sideY = ny * width + x;
      if (!passable(sideX) || !passable(sideY)) continue;
      if (DOOR[tiles[sideX]!] || DOOR[tiles[sideY]!]) continue;
    }
    out[n++] = ni;
  }
  return n;
}

/** Step counts from the nearest source to every tile. -1 means unreachable. */
export function bfsDistances(
  tiles: Uint8Array,
  width: number,
  height: number,
  sources: number[],
  passable: Passable,
): Int32Array {
  const dist = new Int32Array(tiles.length).fill(-1);
  const queue = new Int32Array(tiles.length);
  let head = 0;
  let tail = 0;
  for (const s of sources) {
    if (dist[s] === -1) {
      dist[s] = 0;
      queue[tail++] = s;
    }
  }
  const next: number[] = [];
  while (head < tail) {
    const i = queue[head++]!;
    const n = stepsFrom(tiles, width, height, i, passable, next);
    for (let k = 0; k < n; k++) {
      const ni = next[k]!;
      if (dist[ni] !== -1) continue;
      dist[ni] = dist[i]! + 1;
      queue[tail++] = ni;
    }
  }
  return dist;
}
