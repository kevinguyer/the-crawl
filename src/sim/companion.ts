import { companionDef, COMPANIONS, PET_FAN_STEP, PET_FAN_THRESHOLDS, type CompanionDef } from '../content/companions';
import { itemDef } from '../content/items';
import type { MobDef } from '../content/mobs';
import { Rng } from '../core/rng';
import { Tile, WALKABLE } from '../core/tiles';
import { actorAt, inBounds, inSafeRoom, leaderOf, tileAt, type Actor, type ActorId, type CompanionState, type GameState, type Vec2 } from '../core/types';
import { chebyshev, createMob } from './actors';
import { awardBox } from './boxes';
import { refuse, type Host } from './combat';
import { addToBag, bagItem, itemMods, itemName, recompute } from './gear';
import { findPath } from './path';
import { requestTier } from './show';

/**
 * The companion (docs/PRD.md section 5.17). It is a member of the party that takes no orders: it
 * follows the leader about, picks its own targets in a fight, and can be knocked out but not lost.
 * The party hooks have been there since M0; this is the first thing to hang off them.
 */

/** Strays turn up from this floor on, until one has been taken on. */
export const STRAY_FROM_DEPTH = 2;
/** How far it lets the leader get before it comes after them, and before it gives up walking and just turns up. */
const HEEL = 2;
const LOST = 12;
/** What each box from its fans does for it. */
export const BOND_HP = 0.1;
export const BOND_DAMAGE = 1;
/** Fans for a kill of its own, and for standing next to one of the leader's, per floor of depth. */
const FANS_KILL = 16;
const FANS_ASSIST = 4;

export function companionOf(s: GameState): CompanionState | null {
  return s.party.companion ?? null;
}

/** The companion's actor, if it is up and about. */
export function companionActor(s: GameState): Actor | null {
  const c = companionOf(s);
  const a = c?.actorId ? s.actors[c.actorId] : undefined;
  return a && a.hp > 0 ? a : null;
}

function asMob(def: CompanionDef, name: string): MobDef {
  return {
    id: `companion:${def.id}`, name, glyph: def.glyph, color: def.color, theme: '', role: def.role, cost: 0,
    hp: def.hp, ap: def.ap, dodge: def.dodge, armor: def.armor, initiative: def.initiative, perception: 0, speed: def.speed, xp: 0,
    attack: { id: `companion:${def.id}`, kind: def.attack.range > 1 ? 'ranged' : 'melee', ...def.attack, status: def.attack.status ? { ...def.attack.status } : undefined },
    desc: def.blurb,
  };
}

/** Build the companion's actor for the floor the party is on: its kind, scaled by depth, its bond and what it wears. */
function build(s: GameState, c: CompanionState, id: ActorId, pos: Vec2): Actor {
  const def = companionDef(c.defId)!;
  const a = createMob(asMob(def, c.name), s.floor.depth, id, pos, 'none', -2);
  const mods = c.collar ? itemMods(c.collar) : {};
  a.faction = 'party';
  a.defId = null;
  a.companion = def.id;
  a.aware = true;
  a.spotted = true;
  a.inView = true;
  a.hpMax = Math.max(1, Math.round(a.hpMax * (1 + BOND_HP * c.bond)) + (mods.hp ?? 0));
  a.hp = a.hpMax;
  a.armor = Math.max(0, a.armor + (mods.armor ?? 0));
  a.dodge += mods.dodge ?? 0;
  a.initiative += mods.initiative ?? 0;
  a.apMax += mods.ap ?? 0;
  a.ap = a.apMax;
  const attack = a.attacks[0]!;
  const more = BOND_DAMAGE * c.bond + (mods.damage ?? 0) + ((attack.kind === 'melee' ? mods.melee : mods.ranged) ?? 0);
  attack.damage = [attack.damage[0] + more, attack.damage[1] + more];
  attack.accuracy += mods.accuracy ?? 0;
  a.base = { ...a.base, hpMax: a.hpMax, apMax: a.apMax, dodge: a.dodge, armor: a.armor, initiative: a.initiative };
  return a;
}

function standable(s: GameState, p: Vec2): boolean {
  return inBounds(s.floor, p.x, p.y) && WALKABLE[tileAt(s.floor, p.x, p.y)] === true && tileAt(s.floor, p.x, p.y) !== Tile.Collapsed && actorAt(s, p.x, p.y) === null;
}

/** The nearest free tile to somewhere, the tile itself last. */
export function nearFree(s: GameState, at: Vec2, reach = 3): Vec2 | null {
  for (let r = 1; r <= reach; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const p = { x: at.x + dx, y: at.y + dy };
        if (standable(s, p)) return p;
      }
    }
  }
  return null;
}

/** Rebuild the companion's numbers where it stands, keeping the share of its hit points it had. */
function restat(s: GameState): void {
  const c = companionOf(s);
  const old = companionActor(s);
  if (!c || !old) return;
  const fresh = build(s, c, old.id, old.pos);
  fresh.hp = Math.max(1, Math.round(fresh.hpMax * (old.hp / old.hpMax)));
  fresh.statuses = old.statuses;
  fresh.ap = Math.min(old.ap, fresh.apMax);
  fresh.fight = old.fight;
  s.actors[old.id] = fresh;
}

/** Stand the companion up next to the leader, whole. Used on a new floor and when it comes round. */
function standUp(s: GameState): Actor | null {
  const c = companionOf(s);
  if (!c) return null;
  const leader = leaderOf(s);
  const pos = nearFree(s, leader.pos);
  if (!pos) return null;
  if (c.actorId) {
    delete s.actors[c.actorId];
    s.party.members = s.party.members.filter((id) => id !== c.actorId);
  }
  const id = `companion-${s.nextActorId++}`;
  s.actors[id] = build(s, c, id, pos);
  s.party.members.push(id);
  c.actorId = id;
  c.down = false;
  return s.actors[id]!;
}

/**
 * A new floor. The party's companion comes down with it, on its feet again whatever happened
 * upstairs. If there is no companion yet, a stray is somewhere not far from the way in.
 */
export function companionFloor(s: GameState): { back: boolean } {
  const c = companionOf(s);
  if (c) {
    const was = c.down;
    standUp(s);
    return { back: was };
  }
  if (s.floor.depth < STRAY_FROM_DEPTH) return { back: false };
  const dice = Rng.fromSeed(s.runSeed, `stray:${s.floor.depth}`);
  const def = COMPANIONS[dice.int(0, COMPANIONS.length - 1)]!;
  const rooms = s.floor.rooms
    .filter((r) => r.kind !== 'safe' && !r.arena && !r.lockedBy)
    .map((r) => ({ r, d: chebyshev({ x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) }, s.floor.entry) }))
    .filter((v) => v.d >= 6)
    .sort((m, n) => m.d - n.d)
    .slice(0, 4);
  if (rooms.length === 0) return { back: false };
  const room = rooms[dice.int(0, rooms.length - 1)]!.r;
  for (let n = 0; n < 30; n++) {
    const pos = { x: room.x + dice.int(0, room.w - 1), y: room.y + dice.int(0, room.h - 1) };
    if (!standable(s, pos) || tileAt(s.floor, pos.x, pos.y) === Tile.StairsDown) continue;
    const a = createMob(asMob(def, def.kind), s.floor.depth, `stray-${s.nextActorId++}`, pos, 'none', -2);
    a.faction = 'neutral';
    a.defId = null;
    a.companion = def.id;
    a.spotted = false;
    s.actors[a.id] = a;
    break;
  }
  return { back: false };
}

/** Take on the stray the leader is standing next to. */
export function adoptStray(host: Host, actorId: ActorId): void {
  const s = host.state;
  const a = s.actors[actorId];
  const me = leaderOf(s);
  const def = companionDef(a?.companion);
  if (!a || !def || a.faction !== 'neutral' || s.mode !== 'explore' || me.hp <= 0) return;
  if (companionOf(s)) return refuse(host, 'You have one already. It is looking at you.');
  if (chebyshev(a.pos, me.pos) > 1) return refuse(host, 'It has wandered off. Walk up to it again.');
  const dice = Rng.fromSeed(s.runSeed, `stray-name:${s.floor.depth}`);
  const name = def.names[dice.int(0, def.names.length - 1)]!;
  const pos = { ...a.pos };
  delete s.actors[a.id];
  const c: CompanionState = { defId: def.id, name, actorId: null, down: false, fans: 0, boxes: 0, bond: 0, kills: 0, collar: null };
  s.party.companion = c;
  const id = `companion-${s.nextActorId++}`;
  s.actors[id] = build(s, c, id, pos);
  s.party.members.push(id);
  c.actorId = id;
  host.events.emit({ type: 'CompanionAdopted', actorId: id, name, kind: def.kind });
}

/** Strays are noticed like anybody else; nothing is said about one twice. */
function noteStrays(host: Host): void {
  const s = host.state;
  if (companionOf(s)) return;
  for (const a of Object.values(s.actors)) {
    if (!a.companion || a.faction !== 'neutral' || a.spotted) continue;
    if (s.floor.visible[a.pos.y * s.floor.width + a.pos.x] !== 1) continue;
    a.spotted = true;
    for (const id of s.party.members) s.actors[id]!.path = null;
    host.events.emit({ type: 'StraySpotted', actorId: a.id, kind: companionDef(a.companion)?.kind ?? a.name });
  }
}

/** Outside a fight the companion keeps to heel: it walks after the leader, and turns up beside them if it loses them. */
export function stepCompanion(host: Host, dtMs: number): void {
  const s = host.state;
  noteStrays(host);
  const a = companionActor(s);
  if (!a) return;
  const leader = leaderOf(s);
  const d = chebyshev(a.pos, leader.pos);
  const mustJoin = d > LOST || (s.inSafeRoom && !inSafeRoom(s.floor, a.pos.x, a.pos.y) && d > HEEL);
  if (mustJoin) {
    const pos = nearFree(s, leader.pos);
    if (pos) host.moveActor(a, pos.x, pos.y);
    a.path = null;
    return;
  }
  a.moveCooldownMs = Math.max(0, a.moveCooldownMs - dtMs);
  if (d <= HEEL || a.moveCooldownMs > 0) return;
  const f = s.floor;
  const path = findPath(f, a.pos, leader.pos, { keyRing: s.party.keyRing, exploredOnly: false, blocked: (i) => f.tiles[i] === Tile.Collapsed });
  const next = path?.[0];
  if (!next) return;
  a.moveCooldownMs = 1000 / a.speed;
  if (tileAt(f, next.x, next.y) === Tile.DoorClosed) {
    host.openDoor(a, next.x, next.y);
    return;
  }
  if (!standable(s, next)) return;
  host.moveActor(a, next.x, next.y);
}

/** The companion has gone down. It is out of the fight and off the map until something brings it round. */
export function companionDown(host: Host, a: Actor, cause: string): void {
  const s = host.state;
  const c = companionOf(s);
  if (!c) return;
  delete s.actors[a.id];
  s.party.members = s.party.members.filter((id) => id !== a.id);
  c.actorId = null;
  c.down = true;
  // The fans do not enjoy this part.
  c.fans = Math.max(0, Math.round(c.fans * 0.9));
  host.events.emit({ type: 'CompanionDown', name: c.name, cause });
}

/** A rest in a safe room: it is back on its feet, or back to full. */
export function companionRest(host: Host): void {
  const s = host.state;
  const c = companionOf(s);
  if (!c) return;
  const up = companionActor(s);
  if (up) {
    up.hp = up.hpMax;
    up.statuses = [];
    return;
  }
  if (standUp(s)) host.events.emit({ type: 'CompanionBack', name: c.name, why: 'rest' });
}

export function nextPetBox(boxes: number): number {
  if (boxes < PET_FAN_THRESHOLDS.length) return PET_FAN_THRESHOLDS[boxes]!;
  return PET_FAN_THRESHOLDS[PET_FAN_THRESHOLDS.length - 1]! + (boxes - PET_FAN_THRESHOLDS.length + 1) * PET_FAN_STEP;
}

/** Something has died to the party. The companion's fans care who did it. */
export function companionKill(host: Host, killer: Actor | null): void {
  const s = host.state;
  const c = companionOf(s);
  const a = companionActor(s);
  if (!c || !a) return;
  const own = killer?.id === a.id;
  if (own) c.kills++;
  c.fans += (own ? FANS_KILL : FANS_ASSIST) * s.floor.depth;
  for (let guard = 0; guard < 5 && c.fans >= nextPetBox(c.boxes); guard++) {
    c.boxes++;
    c.bond++;
    awardBox(host, 'fan', requestTier(s.floor.depth), `${c.name}'s fan club`);
    restat(s);
    host.events.emit({ type: 'CompanionFans', name: c.name, fans: c.fans, bond: c.bond });
  }
}

/** Put a necklace from the leader's bag on the companion, or (uid null) take off the one it has. */
export function companionCollar(host: Host, uid: number | null): void {
  const s = host.state;
  const c = companionOf(s);
  const me = leaderOf(s);
  if (!c || s.mode !== 'explore') return;
  if (c.down) return refuse(host, `${c.name} is out cold. Rest in a safe room first.`);
  if (uid === null) {
    if (!c.collar) return;
    if (!addToBag(me, c.collar)) return refuse(host, 'Your bag is full. Drop something first.');
    c.collar = null;
  } else {
    const item = bagItem(me, uid);
    if (!item) return;
    const def = itemDef(item.defId);
    if (def.kind !== 'amulet') return refuse(host, `${c.name} only wears things that go round a neck.`);
    if (def.bound || def.sig) return refuse(host, `The ${itemName(item)} is not for pets. It says so, somewhere.`);
    me.inventory = me.inventory.filter((it) => it !== item);
    if (c.collar) me.inventory.push(c.collar);
    c.collar = item;
  }
  recompute(me);
  restat(s);
  host.events.emit({ type: 'CompanionCollar', name: c.name, item: c.collar });
}
