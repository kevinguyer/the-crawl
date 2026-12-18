import { OPAQUE } from '../core/tiles';

// Octant transforms for recursive shadowcasting.
const XX = [1, 0, 0, -1, -1, 0, 0, 1];
const XY = [0, 1, -1, 0, 0, -1, 1, 0];
const YX = [0, 1, 1, 0, 0, -1, -1, 0];
const YY = [1, 0, 0, 1, -1, 0, 0, -1];

/**
 * Field of view by recursive shadowcasting. Sets out[i] = 1 for every tile
 * visible from (ox, oy) within the radius, and 0 elsewhere. Walls and closed
 * doors are lit when seen but stop sight beyond them.
 */
export function computeFov(
  tiles: Uint8Array,
  width: number,
  height: number,
  ox: number,
  oy: number,
  radius: number,
  out: Uint8Array,
): void {
  out.fill(0);
  if (ox < 0 || oy < 0 || ox >= width || oy >= height) return;
  out[oy * width + ox] = 1;
  // A half-tile of slack makes the lit area round, not diamond-tipped.
  const r2 = (radius + 0.5) * (radius + 0.5);

  const cast = (row: number, start: number, end: number, oct: number): void => {
    if (start < end) return;
    let newStart = 0;
    for (let j = row; j <= radius; j++) {
      let blocked = false;
      const dy = -j;
      for (let dx = -j; dx <= 0; dx++) {
        const x = ox + dx * XX[oct]! + dy * XY[oct]!;
        const y = oy + dx * YX[oct]! + dy * YY[oct]!;
        const leftSlope = (dx - 0.5) / (dy + 0.5);
        const rightSlope = (dx + 0.5) / (dy - 0.5);
        if (start < rightSlope) continue;
        if (end > leftSlope) break;

        const inside = x >= 0 && y >= 0 && x < width && y < height;
        if (inside && dx * dx + dy * dy <= r2) out[y * width + x] = 1;
        const opaque = !inside || OPAQUE[tiles[y * width + x]!]!;

        if (blocked) {
          if (opaque) {
            newStart = rightSlope;
          } else {
            blocked = false;
            start = newStart;
          }
        } else if (opaque && j < radius) {
          blocked = true;
          cast(j + 1, start, leftSlope, oct);
          newStart = rightSlope;
        }
      }
      if (blocked) break;
    }
  };

  for (let oct = 0; oct < 8; oct++) cast(1, 1.0, 0.0, oct);
}
