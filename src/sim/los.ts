import { OPAQUE } from '../core/tiles';
import type { FloorState, Vec2 } from '../core/types';

/** Walk a straight line from a to b; true if nothing opaque lies strictly between them. */
function clearLine(floor: FloorState, a: Vec2, b: Vec2): boolean {
  let x = a.x;
  let y = a.y;
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1;
  const sy = a.y < b.y ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
    if (x === b.x && y === b.y) return true;
    if (x < 0 || y < 0 || x >= floor.width || y >= floor.height) return false;
    if (OPAQUE[floor.tiles[y * floor.width + x]!]) return false;
  }
}

/** The tiles strictly between two points, in order from a to b. */
export function lineBetween(a: Vec2, b: Vec2): Vec2[] {
  const out: Vec2[] = [];
  let x = a.x;
  let y = a.y;
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1;
  const sy = a.y < b.y ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; guard < 512; guard++) {
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
    if (x === b.x && y === b.y) break;
    out.push({ x, y });
  }
  return out;
}

/**
 * Can two tiles see each other? Checked in both directions so the answer is
 * the same whoever asks: if it can see you, you can see it.
 */
export function hasLineOfSight(floor: FloorState, a: Vec2, b: Vec2): boolean {
  if (a.x === b.x && a.y === b.y) return true;
  return clearLine(floor, a, b) || clearLine(floor, b, a);
}
