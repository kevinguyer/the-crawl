import { KEYS } from '../content/keys';
import { Rng } from '../core/rng';
import { DOOR, Tile, WALKABLE } from '../core/tiles';
import type { DistrictInfo, DistrictStyle, Pickup, RoomInfo, Vec2 } from '../core/types';
import { bfsDistances } from '../sim/grid';
import { makeItem, rollConsumable, rollFloorGear } from '../sim/loot';
import { validateFloor } from './validate';

/**
 * Floor generator (docs/PRD.md section 5.1).
 *
 * A floor is split into districts, each with its own style of rooms. Rooms are
 * joined inside a district by a spanning tree plus a few extra links, and
 * neighbouring districts are joined to each other, so there are loops and
 * rarely only one route. Doors go where corridors enter rooms. Dead-end rooms
 * become locked vaults with a key placed elsewhere.
 *
 * Every candidate is checked by validateFloor; a failing one is thrown away
 * and rebuilt from the next sub-seed.
 */

export interface GeneratedFloor {
  width: number;
  height: number;
  tiles: Uint8Array;
  entry: Vec2;
  stairs: Vec2[];
  rooms: RoomInfo[];
  districts: DistrictInfo[];
  locks: Record<number, string>;
  pickups: Pickup[];
  attempts: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_ATTEMPTS = 40;

const STYLES: Record<DistrictStyle, { wMin: number; wMax: number; hMin: number; hMax: number; areaPerRoom: number }> = {
  halls: { wMin: 9, wMax: 15, hMin: 6, hMax: 10, areaPerRoom: 260 },
  warren: { wMin: 4, wMax: 7, hMin: 3, hMax: 6, areaPerRoom: 95 },
  blocks: { wMin: 6, wMax: 10, hMin: 5, hMax: 8, areaPerRoom: 150 },
};
const STYLE_NAMES = Object.keys(STYLES) as DistrictStyle[];

/** Roughly 80x50 on floor 1 growing to about 108x70 on floor 5. */
export function floorSize(depth: number): { width: number; height: number } {
  return { width: 80 + (depth - 1) * 7, height: 50 + (depth - 1) * 5 };
}

export function districtCount(depth: number): number {
  return depth >= 4 ? 5 : depth >= 2 ? 4 : 3;
}

export function stairCount(depth: number): number {
  return depth >= 3 ? 3 : 2;
}

function center(r: Rect): Vec2 {
  return { x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) };
}

function manhattan(a: Vec2, b: Vec2): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function overlaps(a: Rect, b: Rect, margin: number): boolean {
  return (
    a.x - margin < b.x + b.w &&
    a.x + a.w + margin > b.x &&
    a.y - margin < b.y + b.h &&
    a.y + a.h + margin > b.y
  );
}

/** Do two district rectangles share a border long enough to link across? */
function adjacent(a: Rect, b: Rect): boolean {
  const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const touchX = a.x + a.w === b.x || b.x + b.w === a.x;
  const touchY = a.y + a.h === b.y || b.y + b.h === a.y;
  return (touchX && overlapY >= 4) || (touchY && overlapX >= 4);
}

/** Cut the map into districts by repeatedly halving the largest piece. */
function splitDistricts(width: number, height: number, count: number, rng: Rng): Rect[] {
  const rects: Rect[] = [{ x: 1, y: 1, w: width - 2, h: height - 2 }];
  while (rects.length < count) {
    let big = 0;
    for (let i = 1; i < rects.length; i++) {
      if (rects[i]!.w * rects[i]!.h > rects[big]!.w * rects[big]!.h) big = i;
    }
    const r = rects[big]!;
    const frac = 0.4 + rng.float() * 0.2;
    if (r.w >= r.h) {
      const w1 = Math.floor(r.w * frac);
      rects.splice(big, 1, { x: r.x, y: r.y, w: w1, h: r.h }, { x: r.x + w1, y: r.y, w: r.w - w1, h: r.h });
    } else {
      const h1 = Math.floor(r.h * frac);
      rects.splice(big, 1, { x: r.x, y: r.y, w: r.w, h: h1 }, { x: r.x, y: r.y + h1, w: r.w, h: r.h - h1 });
    }
  }
  return rects;
}

/** The wall tiles just outside a room, corners excluded: where doorways can be. */
function ringOf(room: Rect, width: number): { i: number; sideA: number; sideB: number; outward: number }[] {
  const ring: { i: number; sideA: number; sideB: number; outward: number }[] = [];
  const at = (x: number, y: number) => y * width + x;
  for (let x = room.x; x < room.x + room.w; x++) {
    const top = room.y - 1;
    const bottom = room.y + room.h;
    ring.push({ i: at(x, top), sideA: at(x - 1, top), sideB: at(x + 1, top), outward: at(x, top - 1) });
    ring.push({ i: at(x, bottom), sideA: at(x - 1, bottom), sideB: at(x + 1, bottom), outward: at(x, bottom + 1) });
  }
  for (let y = room.y; y < room.y + room.h; y++) {
    const left = room.x - 1;
    const right = room.x + room.w;
    ring.push({ i: at(left, y), sideA: at(left, y - 1), sideB: at(left, y + 1), outward: at(left - 1, y) });
    ring.push({ i: at(right, y), sideA: at(right, y - 1), sideB: at(right, y + 1), outward: at(right + 1, y) });
  }
  return ring;
}

function buildCandidate(depth: number, rng: Rng): GeneratedFloor {
  const { width, height } = floorSize(depth);
  const tiles = new Uint8Array(width * height).fill(Tile.Wall);
  const at = (x: number, y: number) => y * width + x;
  const carve = (x: number, y: number) => {
    if (tiles[at(x, y)] === Tile.Wall) tiles[at(x, y)] = Tile.Floor;
  };

  // --- Districts and rooms -------------------------------------------------
  const districts: DistrictInfo[] = splitDistricts(width, height, districtCount(depth), rng).map((r) => ({
    ...r,
    style: rng.pick(STYLE_NAMES),
  }));

  const rooms: RoomInfo[] = [];
  districts.forEach((d, di) => {
    const style = STYLES[d.style];
    const target = Math.max(2, Math.round((d.w * d.h) / style.areaPerRoom));
    let placed = 0;
    for (let attempt = 0; attempt < target * 40 && placed < target; attempt++) {
      const w = Math.min(rng.int(style.wMin, style.wMax), d.w - 4);
      const h = Math.min(rng.int(style.hMin, style.hMax), d.h - 4);
      if (w < 3 || h < 3) break;
      const room: Rect = {
        x: rng.int(d.x + 1, d.x + d.w - 1 - w),
        y: rng.int(d.y + 1, d.y + d.h - 1 - h),
        w,
        h,
      };
      if (rooms.some((other) => overlaps(room, other, 2))) continue;
      rooms.push({ id: rooms.length, ...room, district: di, kind: 'normal' });
      placed++;
    }
    if (placed === 0) {
      // A district must never be empty, or it could not be linked to its neighbours.
      const w = Math.max(3, Math.min(6, d.w - 4));
      const h = Math.max(3, Math.min(4, d.h - 4));
      rooms.push({
        id: rooms.length,
        x: d.x + Math.floor((d.w - w) / 2),
        y: d.y + Math.floor((d.h - h) / 2),
        w,
        h,
        district: di,
        kind: 'normal',
      });
    }
  });

  for (const r of rooms) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) tiles[at(x, y)] = Tile.Floor;
    }
  }

  // --- Corridors -----------------------------------------------------------
  const linked = new Set<string>();
  const link = (a: RoomInfo, b: RoomInfo): boolean => {
    if (a.id === b.id) return false;
    const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
    if (linked.has(key)) return false;
    linked.add(key);
    const from = center(a);
    const to = center(b);
    const corner: Vec2 = rng.chance(0.5) ? { x: to.x, y: from.y } : { x: from.x, y: to.y };
    const line = (p: Vec2, q: Vec2) => {
      const dx = Math.sign(q.x - p.x);
      const dy = Math.sign(q.y - p.y);
      let x = p.x;
      let y = p.y;
      carve(x, y);
      while (x !== q.x || y !== q.y) {
        x += dx;
        y += dy;
        carve(x, y);
      }
    };
    line(from, corner);
    line(corner, to);
    return true;
  };

  districts.forEach((_d, di) => {
    const local = rooms.filter((r) => r.district === di);
    // Spanning tree: every room in the district is reachable from every other.
    const inTree = [local[0]!];
    const waiting = local.slice(1);
    while (waiting.length > 0) {
      let bestA = inTree[0]!;
      let bestIndex = 0;
      let bestDist = Infinity;
      for (const a of inTree) {
        waiting.forEach((b, bi) => {
          const d = manhattan(center(a), center(b));
          if (d < bestDist) {
            bestDist = d;
            bestA = a;
            bestIndex = bi;
          }
        });
      }
      const b = waiting.splice(bestIndex, 1)[0]!;
      link(bestA, b);
      inTree.push(b);
    }
    // Extra links make loops.
    for (const a of local) {
      if (local.length < 3 || !rng.chance(0.3)) continue;
      const nearest = local
        .filter((b) => b !== a)
        .sort((p, q) => manhattan(center(a), center(p)) - manhattan(center(a), center(q)))
        .slice(0, 3);
      link(a, rng.pick(nearest));
    }
  });

  for (let i = 0; i < districts.length; i++) {
    for (let j = i + 1; j < districts.length; j++) {
      if (!adjacent(districts[i]!, districts[j]!)) continue;
      const pairs: { a: RoomInfo; b: RoomInfo; d: number }[] = [];
      for (const a of rooms) {
        if (a.district !== i) continue;
        for (const b of rooms) {
          if (b.district === j) pairs.push({ a, b, d: manhattan(center(a), center(b)) });
        }
      }
      pairs.sort((p, q) => p.d - q.d);
      const first = pairs[0]!;
      link(first.a, first.b);
      if (rng.chance(0.45)) {
        const second = pairs.find((p) => p.a !== first.a && p.b !== first.b);
        if (second) link(second.a, second.b);
      }
    }
  }

  // --- Doors ---------------------------------------------------------------
  for (const r of rooms) {
    for (const spot of ringOf(r, width)) {
      const isDoorway =
        tiles[spot.i] === Tile.Floor &&
        tiles[spot.sideA] === Tile.Wall &&
        tiles[spot.sideB] === Tile.Wall &&
        WALKABLE[tiles[spot.outward]!];
      if (isDoorway && rng.chance(0.75)) tiles[spot.i] = Tile.DoorClosed;
    }
  }
  const openingsOf = (r: RoomInfo): number[] =>
    ringOf(r, width)
      .filter((spot) => tiles[spot.i] !== Tile.Wall)
      .map((spot) => spot.i);

  // --- Entry and stairwells --------------------------------------------------
  const corner = rng.pick<Vec2>([
    { x: 0, y: 0 },
    { x: width - 1, y: 0 },
    { x: 0, y: height - 1 },
    { x: width - 1, y: height - 1 },
  ]);
  const entryRoom = rooms.reduce((best, r) =>
    manhattan(center(r), corner) < manhattan(center(best), corner) ? r : best,
  );
  entryRoom.kind = 'entry';
  const entry = center(entryRoom);

  const open = (i: number) => WALKABLE[tiles[i]!]! || DOOR[tiles[i]!]!;
  const fromEntry = bfsDistances(tiles, width, height, [at(entry.x, entry.y)], open);
  const roomDist = (r: RoomInfo) => {
    const c = center(r);
    return fromEntry[at(c.x, c.y)]!;
  };

  const byDistance = rooms.filter((r) => r !== entryRoom).sort((a, b) => roomDist(b) - roomDist(a));
  const farthest = byDistance[0]!;
  const maxDist = roomDist(farthest);
  const stairRooms: RoomInfo[] = [farthest];
  while (stairRooms.length < stairCount(depth)) {
    const free = byDistance.filter((r) => !stairRooms.includes(r));
    if (free.length === 0) break;
    const farEnough = free.filter((r) => roomDist(r) >= maxDist * 0.45);
    const usedDistricts = new Set(stairRooms.map((r) => r.district));
    const elsewhere = farEnough.filter((r) => !usedDistricts.has(r.district));
    const pool = elsewhere.length > 0 ? elsewhere : farEnough.length > 0 ? farEnough : free;
    stairRooms.push(rng.pick(pool));
  }
  const stairs: Vec2[] = [];
  for (const r of stairRooms) {
    r.kind = 'stairs';
    const c = center(r);
    tiles[at(c.x, c.y)] = Tile.StairsDown;
    stairs.push(c);
  }

  // --- Pickups, vaults and keys ----------------------------------------------
  const pickups: Pickup[] = [];
  const freeSpot = (r: RoomInfo): Vec2 | null => {
    const c = center(r);
    for (let attempt = 0; attempt < 30; attempt++) {
      const p = { x: rng.int(r.x, r.x + r.w - 1), y: rng.int(r.y, r.y + r.h - 1) };
      if (p.x === c.x && p.y === c.y) continue;
      if (tiles[at(p.x, p.y)] !== Tile.Floor) continue;
      if (pickups.some((q) => q.pos.x === p.x && q.pos.y === p.y)) continue;
      return p;
    }
    return null;
  };

  const locks: Record<number, string> = {};
  const lockRoom = (r: RoomInfo, keyId: string) => {
    const door = openingsOf(r)[0]!;
    tiles[door] = Tile.DoorLocked;
    locks[door] = keyId;
    r.lockedBy = keyId;
  };

  const deadEnds = rooms.filter((r) => r !== entryRoom && openingsOf(r).length === 1);
  const maxLocks = depth >= 4 ? 3 : depth >= 2 ? 2 : 1;
  const toLock: RoomInfo[] = [];

  // From floor 2, sometimes one of the far stairwells sits behind a lock. Never the nearest.
  if (depth >= 2 && rng.chance(0.6)) {
    const nearestStairRoom = stairRooms.reduce((a, b) => (roomDist(a) <= roomDist(b) ? a : b));
    const lockable = stairRooms.filter((r) => r !== nearestStairRoom && deadEnds.includes(r));
    if (lockable.length > 0) toLock.push(rng.pick(lockable));
  }
  const vaultCandidates = rng.shuffle(deadEnds.filter((r) => r.kind === 'normal'));
  while (toLock.length < maxLocks && vaultCandidates.length > 0) {
    const r = vaultCandidates.pop()!;
    r.kind = 'vault';
    toLock.push(r);
  }

  toLock.forEach((r, n) => lockRoom(r, KEYS[n % KEYS.length]!.id));

  const keyRooms = rooms.filter((r) => r.kind === 'normal');
  for (const r of toLock) {
    // Locked rooms are dead ends, so any ordinary room can be reached without the key.
    let spot: Vec2 | null = null;
    for (let attempt = 0; attempt < 20 && !spot && keyRooms.length > 0; attempt++) {
      spot = freeSpot(rng.pick(keyRooms));
    }
    if (spot) pickups.push({ id: pickups.length, pos: spot, kind: 'key', keyId: r.lockedBy! });
  }

  // Item ids made here are kept clear of the ones the game hands out during a run.
  let nextUid = depth * 100_000;

  // Vaults hold the good stuff: credits, and a piece of gear worth the detour for the key.
  for (const r of rooms) {
    if (r.kind === 'vault') {
      const spot = freeSpot(r);
      if (spot) pickups.push({ id: pickups.length, pos: spot, kind: 'credits', amount: rng.int(25, 50) * depth });
    } else if (r.kind === 'normal' && rng.chance(0.22)) {
      const spot = freeSpot(r);
      if (spot) pickups.push({ id: pickups.length, pos: spot, kind: 'credits', amount: rng.int(3, 8) * depth });
    }
  }

  // Things lying about: gear in every vault and the odd ordinary room, stim patches, other consumables.
  for (const r of rooms) {
    if (r.kind !== 'vault' && r.kind !== 'normal') continue;
    const vault = r.kind === 'vault';
    if (vault || rng.chance(0.07)) {
      const spot = freeSpot(r);
      if (spot) pickups.push({ id: pickups.length, pos: spot, kind: 'item', item: rollFloorGear(rng, nextUid++, depth, vault) });
    }
    if (vault || rng.chance(0.16)) {
      const spot = freeSpot(r);
      if (spot) pickups.push({ id: pickups.length, pos: spot, kind: 'item', item: makeItem(nextUid++, 'stim_patch', 'stock', depth) });
    }
    if (rng.chance(vault ? 0.6 : 0.1)) {
      const spot = freeSpot(r);
      if (spot) pickups.push({ id: pickups.length, pos: spot, kind: 'item', item: rollConsumable(rng, nextUid++, 'select', depth) });
    }
  }

  // Clutter: single heaps of junk in open floor, for cover. A heap only goes where all
  // eight tiles around it are open floor, so it can never block a door or split a room.
  for (const r of rooms) {
    if (r === entryRoom || r.w < 5 || r.h < 5) continue;
    const want = Math.min(4, Math.floor((r.w * r.h) / 18));
    for (let placed = 0, attempt = 0; placed < want && attempt < 30; attempt++) {
      const x = rng.int(r.x + 1, r.x + r.w - 2);
      const y = rng.int(r.y + 1, r.y + r.h - 2);
      let clear = !pickups.some((p) => Math.abs(p.pos.x - x) <= 1 && Math.abs(p.pos.y - y) <= 1);
      for (let dy = -1; dy <= 1 && clear; dy++) {
        for (let dx = -1; dx <= 1 && clear; dx++) {
          if (tiles[at(x + dx, y + dy)] !== Tile.Floor) clear = false;
        }
      }
      if (!clear) continue;
      tiles[at(x, y)] = Tile.Clutter;
      placed++;
    }
  }

  // Safe rooms sit at a middling distance: the clock stops inside, and boxes can be opened.
  const safeCount = depth >= 3 ? 2 : 1;
  const midway = rng.shuffle(
    rooms.filter((r) => r.kind === 'normal' && roomDist(r) >= maxDist * 0.3 && roomDist(r) <= maxDist * 0.7),
  );
  for (const r of midway.slice(0, safeCount)) r.kind = 'safe';

  return { width, height, tiles, entry, stairs, rooms, districts, locks, pickups, attempts: 1 };
}

/** Last resort if nothing validates: remove every lock so the floor is at least open. */
function stripLocks(f: GeneratedFloor): void {
  for (const key of Object.keys(f.locks)) f.tiles[Number(key)] = Tile.DoorClosed;
  f.locks = {};
  f.pickups = f.pickups.filter((p) => p.kind !== 'key');
  for (const r of f.rooms) delete r.lockedBy;
}

export function generateFloor(runSeed: string, depth: number): GeneratedFloor {
  let last: GeneratedFloor | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    // Each attempt has its own stream, so a floor looks the same however you got there.
    const candidate = buildCandidate(depth, Rng.fromSeed(runSeed, `floor:${depth}:${attempt}`));
    candidate.attempts = attempt + 1;
    if (validateFloor(candidate, depth).length === 0) return candidate;
    last = candidate;
  }
  stripLocks(last!);
  return last!;
}
