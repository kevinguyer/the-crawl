import { districtBosses, floorBoss } from '../content/bosses';
import { ELITES } from '../content/elites';
import { mobDef, mobsForTheme, type MobDef } from '../content/mobs';
import type { Rng } from '../core/rng';
import { DOOR, Tile, WALKABLE } from '../core/tiles';
import type { Behavior, MobRole, RoomInfo, Vec2 } from '../core/types';
import { bfsDistances } from '../sim/grid';
import { eliteChance } from '../sim/bosses';
import type { GeneratedFloor } from './floorGen';

/**
 * Decide which mobs go where (docs/PRD.md section 5.12). Each floor has a
 * points budget that grows with depth; it is spent on groups of mobs from the
 * floor's theme. Nothing spawns close to the entry, and every stairwell room
 * gets a guard. From floor 2 the nearest stairwell's guard is the floor boss,
 * and somewhere on every floor there is a district boss. From floor 2 the odd
 * ordinary mob is an elite.
 */

export interface SpawnPlan {
  defId: string;
  pos: Vec2;
  behavior: Behavior;
  group: number;
  /** Elite affix (content/elites.ts). */
  elite?: string;
  /** This one is a boss (content/bosses.ts): defId is the boss's id. */
  boss?: boolean;
}

/** An elite costs this much more of the floor's budget than the mob it is. */
export const ELITE_COST = 2;

/** No room within this many steps of the entry gets mobs, and no mob starts within the second number. */
export const MIN_SPAWN_STEPS = 14;
export const MIN_SPAWN_TILE_STEPS = 10;

const ROLE_WEIGHT: Record<MobRole, number> = { fodder: 4, skirmisher: 2, ranged: 2, bruiser: 1.5, caster: 1.2, ambusher: 1.3, boss: 0 };

export function spawnBudget(depth: number): number {
  // 13, 20, 29, 40, 53: the floors get busier faster than they get deeper.
  return 8 + depth * 4 + depth * depth;
}

/** `budgetScale` is the floor's mutator having its say: more mobs, or fewer. */
export function planSpawns(gen: GeneratedFloor, depth: number, themeId: string, rng: Rng, budgetScale = 1): SpawnPlan[] {
  const roster = mobsForTheme(themeId);
  if (roster.length === 0) return [];

  const { tiles, width, height } = gen;
  const at = (x: number, y: number) => y * width + x;
  const open = (i: number) => WALKABLE[tiles[i]!]! || DOOR[tiles[i]!]!;
  const fromEntry = bfsDistances(tiles, width, height, [at(gen.entry.x, gen.entry.y)], open);
  const roomDist = (r: RoomInfo) => fromEntry[at(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2))]!;

  const eligible = gen.rooms.filter(
    (r) => r.kind !== 'entry' && r.kind !== 'safe' && roomDist(r) >= MIN_SPAWN_STEPS,
  );

  const plan: SpawnPlan[] = [];
  const taken = new Set<number>();
  let budget = Math.round(spawnBudget(depth) * budgetScale);
  let group = 0;

  const eliteOdds = eliteChance(depth);
  const place = (room: RoomInfo, defs: MobDef[], behavior: Behavior, special = false) => {
    group++;
    for (const def of defs) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const x = rng.int(room.x, room.x + room.w - 1);
        const y = rng.int(room.y, room.y + room.h - 1);
        const i = at(x, y);
        if (tiles[i] !== Tile.Floor || taken.has(i) || fromEntry[i]! < MIN_SPAWN_TILE_STEPS) continue;
        taken.add(i);
        const spawn: SpawnPlan = { defId: def.id, pos: { x, y }, behavior: def.role === 'ambusher' ? 'lurk' : behavior, group };
        if (def.role === 'boss') spawn.boss = true;
        else if (!special && eliteOdds > 0 && rng.chance(eliteOdds)) {
          spawn.elite = rng.pick(ELITES).id;
          budget -= ELITE_COST;
        }
        plan.push(spawn);
        // A boss and its escort come on top of the floor's budget, not out of it.
        if (!special) budget -= def.cost;
        break;
      }
    }
  };
  // Floor 1 is the one that teaches: nothing on it brings more than one friend.
  const withEscorts = (boss: MobDef & { boss: { escorts?: [string, number] } }): MobDef[] => {
    const escort = boss.boss.escorts ? mobDef(boss.boss.escorts[0]) : undefined;
    const count = escort ? Math.min(boss.boss.escorts![1], depth === 1 ? 1 : 9) : 0;
    return [boss, ...(escort ? Array.from({ length: count }, () => escort) : [])];
  };

  // Every stairwell has something standing between it and you.
  const bruisers = roster.filter((d) => d.role === 'bruiser');
  const fodder = roster.filter((d) => d.role === 'fodder');
  const stairRooms = eligible.filter((r) => r.kind === 'stairs');
  // From floor 2 the nearest stairwell that needs no key is the floor boss's.
  const big = depth >= 2 ? floorBoss(themeId) : undefined;
  const arena = big ? [...stairRooms].filter((r) => !r.lockedBy).sort((a, b) => roomDist(a) - roomDist(b))[0] : undefined;
  for (const room of stairRooms) {
    if (big && room === arena) {
      room.arena = true;
      place(room, withEscorts(big), 'guard', true);
    } else if (bruisers.length > 0 && (depth >= 2 || rng.chance(0.5))) place(room, [rng.pick(bruisers)], 'guard');
    else if (fodder.length > 0) place(room, [rng.pick(fodder), rng.pick(fodder)], 'guard');
  }

  const rooms = rng.shuffle(eligible.filter((r) => r.kind !== 'stairs'));
  // One district boss, in the biggest ordinary room that is a proper walk from the entry.
  const districts = districtBosses(themeId);
  const lair = [...rooms].filter((r) => r.kind === 'normal' && roomDist(r) >= MIN_SPAWN_STEPS + 6).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (districts.length > 0 && lair) place(lair, withEscorts(rng.pick(districts)), 'guard', true);

  for (let n = 0; budget > 0 && rooms.length > 0 && n < 200; n++) {
    const room = rooms[n % rooms.length]!;
    const size = rng.int(1, 3);
    const defs: MobDef[] = [];
    let remaining = budget;
    for (let k = 0; k < size; k++) {
      const affordable = roster.filter((d) => d.cost <= remaining);
      if (affordable.length === 0) break;
      const def = rng.weighted(affordable, (d) => ROLE_WEIGHT[d.role]);
      defs.push(def);
      remaining -= def.cost;
    }
    if (defs.length === 0) break;
    const roll = rng.float();
    place(room, defs, roll < 0.25 ? 'asleep' : roll < 0.65 ? 'guard' : 'wander');
  }

  return plan;
}
