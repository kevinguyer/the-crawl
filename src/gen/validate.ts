import { BASE_SPEED, floorTimerMs } from '../core/rules';
import { DOOR, Tile, WALKABLE } from '../core/tiles';
import { bfsDistances } from '../sim/grid';
import type { GeneratedFloor } from './floorGen';

/** The nearest stairwell must be at least this many steps away, or the floor is no challenge. */
export const MIN_STAIR_STEPS = 25;
/** ...and no more than this share of the floor timer at walking speed (docs/PRD.md 5.1). */
export const MAX_STAIR_TIMER_SHARE = 0.35;

/**
 * Check a generated floor against the rules every floor must meet.
 * Returns a list of problems; an empty list means the floor is good.
 */
export function validateFloor(f: GeneratedFloor, depth: number): string[] {
  const problems: string[] = [];
  const { tiles, width, height } = f;
  const at = (x: number, y: number) => y * width + x;

  // The outer edge is solid, so nothing can walk off the map.
  for (let x = 0; x < width; x++) {
    if (tiles[at(x, 0)] !== Tile.Wall || tiles[at(x, height - 1)] !== Tile.Wall) {
      problems.push('map edge is not solid');
      break;
    }
  }
  for (let y = 0; y < height; y++) {
    if (tiles[at(0, y)] !== Tile.Wall || tiles[at(width - 1, y)] !== Tile.Wall) {
      problems.push('map edge is not solid');
      break;
    }
  }

  const entryIndex = at(f.entry.x, f.entry.y);
  if (tiles[entryIndex] !== Tile.Floor) problems.push('entry is not on open floor');
  if (f.stairs.length < 2) problems.push('fewer than two stairwells');
  for (const s of f.stairs) {
    if (tiles[at(s.x, s.y)] !== Tile.StairsDown) problems.push('a stairwell is not on a stairwell tile');
  }

  // Every lock needs a key somewhere on the floor.
  const keysOnFloor = new Set(f.pickups.flatMap((p) => (p.kind === 'key' ? [p.keyId] : [])));
  for (const [index, keyId] of Object.entries(f.locks)) {
    if (tiles[Number(index)] !== Tile.DoorLocked) problems.push('a lock is not on a locked door');
    if (!keysOnFloor.has(keyId)) problems.push(`no ${keyId} key for a ${keyId} lock`);
  }

  // Walk the floor the way a crawler would: explore, pick up keys, open what they fit, repeat.
  const held = new Set<string>();
  const passable = (i: number): boolean => {
    const t = tiles[i]!;
    if (t === Tile.DoorLocked) return held.has(f.locks[i] ?? '');
    return WALKABLE[t]! || DOOR[t]!;
  };
  let reach = bfsDistances(tiles, width, height, [entryIndex], passable);
  for (;;) {
    let found = false;
    for (const p of f.pickups) {
      if (p.kind === 'key' && !held.has(p.keyId) && reach[at(p.pos.x, p.pos.y)]! >= 0) {
        held.add(p.keyId);
        found = true;
      }
    }
    if (!found) break;
    reach = bfsDistances(tiles, width, height, [entryIndex], passable);
  }

  for (const s of f.stairs) {
    if (reach[at(s.x, s.y)]! < 0) problems.push('a stairwell cannot be reached');
  }
  for (const p of f.pickups) {
    if (reach[at(p.pos.x, p.pos.y)]! < 0) problems.push(`a ${p.kind} pickup cannot be reached`);
  }
  let sealed = 0;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i]!;
    if ((WALKABLE[t] || DOOR[t]) && reach[i]! < 0) sealed++;
  }
  if (sealed > 0) problems.push(`${sealed} open tiles are sealed off`);

  // At least one stairwell needs no key, and it is neither too close nor too far.
  const noKeys = bfsDistances(tiles, width, height, [entryIndex], (i) => {
    const t = tiles[i]!;
    return t !== Tile.DoorLocked && (WALKABLE[t]! || DOOR[t]!);
  });
  let nearest = Infinity;
  for (const s of f.stairs) {
    const d = noKeys[at(s.x, s.y)]!;
    if (d >= 0 && d < nearest) nearest = d;
  }
  const maxSteps = Math.floor((MAX_STAIR_TIMER_SHARE * floorTimerMs(depth) * BASE_SPEED) / 1000);
  if (nearest === Infinity) problems.push('every stairwell is behind a lock');
  else if (nearest < MIN_STAIR_STEPS) problems.push(`nearest stairwell is only ${nearest} steps away`);
  else if (nearest > maxSteps) problems.push(`nearest stairwell is ${nearest} steps away, over the timer budget`);

  return problems;
}
