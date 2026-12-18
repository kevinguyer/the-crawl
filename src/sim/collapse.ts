import { NEVER_COLLAPSES } from '../core/rules';
import { DOOR, WALKABLE } from '../core/tiles';
import type { Vec2 } from '../core/types';
import { bfsDistances } from './grid';

/**
 * How far every tile is from the nearest stairwell, in steps. Liquidation
 * removes tiles in order of this distance, farthest first, so the floor
 * collapses inward toward the stairwells (docs/PRD.md section 5.2).
 *
 * Walls take the smallest distance of the open tiles they touch, so they fall
 * with the rooms they enclose. Solid rock that touches nothing never collapses.
 */
export function computeCollapseField(
  tiles: Uint8Array,
  width: number,
  height: number,
  stairs: Vec2[],
): { dist: Uint16Array; max: number } {
  const open = (i: number) => WALKABLE[tiles[i]!]! || DOOR[tiles[i]!]!;
  const steps = bfsDistances(
    tiles,
    width,
    height,
    stairs.map((s) => s.y * width + s.x),
    open,
  );

  const dist = new Uint16Array(tiles.length).fill(NEVER_COLLAPSES);
  let max = 0;
  for (let i = 0; i < tiles.length; i++) {
    const d = steps[i]!;
    if (d < 0) continue;
    dist[i] = Math.min(d, NEVER_COLLAPSES - 1);
    if (dist[i]! > max) max = dist[i]!;
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (steps[i]! >= 0) continue;
      let best = NEVER_COLLAPSES;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const d = steps[ny * width + nx]!;
          if (d >= 0 && d < best) best = d;
        }
      }
      dist[i] = best;
    }
  }
  return { dist, max };
}
