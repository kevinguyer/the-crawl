import { describe, expect, it } from 'vitest';
import { Tile } from '../src/core/tiles';
import { districtCount, floorSize, generateFloor, stairCount } from '../src/gen/floorGen';
import { MIN_STAIR_STEPS, validateFloor } from '../src/gen/validate';
import { floorFromArt } from './helpers';

describe('floor generator', () => {
  it('is deterministic for a seed and depth', () => {
    const a = generateFloor('abc', 2);
    const b = generateFloor('abc', 2);
    expect(Array.from(a.tiles)).toEqual(Array.from(b.tiles));
    expect(a.entry).toEqual(b.entry);
    expect(a.stairs).toEqual(b.stairs);
    expect(a.pickups).toEqual(b.pickups);
    expect(a.locks).toEqual(b.locks);
    expect(Array.from(generateFloor('abd', 2).tiles)).not.toEqual(Array.from(a.tiles));
  });

  it('grows with depth', () => {
    expect(floorSize(1)).toEqual({ width: 80, height: 50 });
    expect(floorSize(5)).toEqual({ width: 108, height: 70 });
    expect(districtCount(1)).toBe(3);
    expect(districtCount(5)).toBe(5);
  });

  it('always produces a floor that passes validation', { timeout: 60_000 }, () => {
    let worstAttempts = 0;
    let locks = 0;
    let lockedStairs = 0;
    let floors = 0;
    for (let seed = 0; seed < 60; seed++) {
      for (let depth = 1; depth <= 5; depth++) {
        const f = generateFloor(`s${seed}`, depth);
        const label = `seed s${seed} depth ${depth}`;
        floors++;
        worstAttempts = Math.max(worstAttempts, f.attempts);

        expect(validateFloor(f, depth), label).toEqual([]);
        expect(f.tiles.length, label).toBe(f.width * f.height);
        expect(f.districts.length, label).toBe(districtCount(depth));
        expect(f.stairs.length, label).toBe(stairCount(depth));
        expect(f.rooms.filter((r) => r.kind === 'entry'), label).toHaveLength(1);
        // Every district has at least one room.
        for (let d = 0; d < f.districts.length; d++) {
          expect(f.rooms.some((r) => r.district === d), label).toBe(true);
        }
        // Every lock has exactly one matching key on the floor, and floor 1 has no locked stairwell.
        for (const keyId of Object.values(f.locks)) {
          expect(f.pickups.filter((p) => p.kind === 'key' && p.keyId === keyId), label).toHaveLength(1);
        }
        const stairsLocked = f.rooms.filter((r) => r.kind === 'stairs' && r.lockedBy).length;
        expect(stairsLocked, label).toBeLessThanOrEqual(depth >= 2 ? 1 : 0);
        locks += Object.keys(f.locks).length;
        lockedStairs += stairsLocked;
      }
    }
    // Retries should be rare: the builder is meant to get it right first time.
    expect(worstAttempts).toBeLessThanOrEqual(3);
    // Locks and locked stairwells do actually turn up.
    expect(locks / floors).toBeGreaterThan(1);
    expect(lockedStairs).toBeGreaterThan(0);
  });
});

describe('floor validation', () => {
  const base = (rows: string[]) => {
    const { floor, start } = floorFromArt(rows);
    return {
      width: floor.width,
      height: floor.height,
      tiles: floor.tiles,
      entry: start,
      stairs: floor.stairs,
      rooms: [],
      districts: [],
      locks: floor.locks,
      pickups: floor.pickups,
      attempts: 1,
    };
  };
  const corridor = (middle: string) => [
    '#'.repeat(middle.length + 2),
    `#${middle}#`,
    '#'.repeat(middle.length + 2),
  ];
  const long = '.'.repeat(MIN_STAIR_STEPS);

  it('accepts a simple valid floor', () => {
    expect(validateFloor(base(corridor(`@${long}>.>`)), 1)).toEqual([]);
  });

  it('rejects a stairwell that is too close', () => {
    const problems = validateFloor(base(corridor(`@..>${long}>`)), 1);
    expect(problems.join()).toMatch(/only 3 steps away/);
  });

  it('rejects a lock with no key, and a key locked behind its own door', () => {
    expect(validateFloor(base(corridor(`@${long}>R>`)), 1).join()).toMatch(/no red key/);
    expect(validateFloor(base(corridor(`@${long}>Rr>`)), 1).join()).toMatch(/cannot be reached/);
  });

  it('accepts a key chain that can be solved in order', () => {
    // Red key in the open; blue key behind the red door; a stairwell behind the blue door.
    expect(validateFloor(base(corridor(`r@${long}>RbB>`)), 1)).toEqual([]);
  });

  it('rejects a floor where every stairwell is locked', () => {
    expect(validateFloor(base(corridor(`r@${long}R>.>`)), 1).join()).toMatch(/behind a lock/);
  });

  it('rejects sealed-off areas and an open map edge', () => {
    expect(validateFloor(base(corridor(`@${long}>.>#..`)), 1).join()).toMatch(/sealed off/);
    const open = base(corridor(`@${long}>.>`));
    open.tiles[0] = Tile.Floor;
    expect(validateFloor(open, 1).join()).toMatch(/edge is not solid/);
  });
});
