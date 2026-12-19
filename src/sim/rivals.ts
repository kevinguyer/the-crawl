import { mobsForTheme, type MobDef } from '../content/mobs';
import { RIVAL_DEATHS, RIVAL_NEWS, rivalDef, RIVALS, type RivalDef, type RivalKind } from '../content/rivals';
import { Rng, seedState } from '../core/rng';
import { Tile, WALKABLE } from '../core/tiles';
import { actorAt, inSafeRoom, leaderOf, tileAt, type Actor, type GameState, type RivalState, type RoomInfo, type Vec2 } from '../core/types';
import { chebyshev, createMob } from './actors';
import { refuse, startCombat, turnHostile, type Host } from './combat';
import { addToBag, recompute } from './gear';
import { hasLineOfSight } from './los';
import { rollConsumable, rollFloorGear } from './loot';
import { findPath } from './path';
import { itemValue } from './services';
import { gainViewers, liquidationMs } from './show';

/**
 * The other crawlers (docs/PRD.md section 5.16). Six are cast for a run. On each floor up to three of
 * the living ones are on the map with the party, as bystanders: nothing attacks them and they attack
 * nothing, until one of them (or the party) decides otherwise, at which point it fights like anything
 * else in the dungeon. The rest are somewhere else on the floor, where the feed keeps up with them.
 */

/** How many are cast, and how many of the living share the party's floor. */
export const RIVALS_CAST = 6;
export const RIVALS_PRESENT = 3;
/** Predators leave a new crawler alone on the first floor. */
export const PREDATOR_FROM_DEPTH = 2;
/** How long a predator looks before it comes, and from how far. */
export const STALK_MS = 4000;
export const STALK_RANGE = 7;
/** What a racer will bet, a predator charges to look away, and a kill pays, per floor of depth. */
export const BET_PER_FLOOR = 30;
export const BRIBE_PER_FLOOR = 25;
export const BOUNTY_PER_FLOOR = 20;
/** Share of a dead rival's followers who switch to whoever killed it. */
export const FOLLOWER_STEAL = 0.25;
const NEWS_MS: [number, number] = [35_000, 65_000];

function rng(s: GameState): Rng {
  s.rivalRng ??= seedState(s.runSeed, 'rivals');
  return new Rng(s.rivalRng);
}

export function rivalsOf(s: GameState): RivalState[] {
  return (s.rivals ??= []);
}

export function rivalState(s: GameState, id: string | undefined | null): RivalState | undefined {
  return id ? rivalsOf(s).find((r) => r.id === id) : undefined;
}

/** Pick the season's cast: two of each kind, so every floor can have one of each. */
export function castRivals(s: GameState): void {
  const dice = rng(s);
  const cast: RivalState[] = [];
  for (const kind of ['trader', 'racer', 'predator'] as RivalKind[]) {
    const pool = RIVALS.filter((r) => r.kind === kind);
    for (let n = 0; n < RIVALS_CAST / 3 && pool.length > 0; n++) {
      const def = pool.splice(dice.int(0, pool.length - 1), 1)[0]!;
      cast.push({
        id: def.id, alive: true, followers: dice.int(40, 160), kills: 0, actorId: null, met: false, hostile: false, wronged: false,
        paid: false, bet: 0, left: false, leaveAt: 1, tipped: false, stock: null, watchMs: 0, waitMs: 0,
      });
    }
  }
  s.rivals = cast;
}

const STYLE: Record<RivalDef['style'], Pick<MobDef, 'role' | 'hp' | 'ap' | 'dodge' | 'armor' | 'initiative'> & { range: number; apCost: number; accuracy: number; damage: [number, number] }> = {
  brawler: { role: 'bruiser', hp: 62, ap: 6, dodge: 6, armor: 1, initiative: 4, range: 1, apCost: 4, accuracy: 78, damage: [7, 11] },
  duelist: { role: 'skirmisher', hp: 48, ap: 7, dodge: 18, armor: 0, initiative: 8, range: 1, apCost: 3, accuracy: 82, damage: [5, 8] },
  shooter: { role: 'ranged', hp: 42, ap: 6, dodge: 12, armor: 0, initiative: 6, range: 6, apCost: 3, accuracy: 74, damage: [5, 8] },
};

/** Stand a rival on the map, as a bystander. Built like a mob so that, if it comes to a fight, it fights like one. */
function printRival(s: GameState, def: RivalDef, pos: Vec2): Actor {
  const style = STYLE[def.style];
  const mob: MobDef = {
    id: `rival:${def.id}`, name: def.name, glyph: '@', color: def.color, theme: '', role: style.role, cost: 0,
    hp: style.hp, ap: style.ap, dodge: style.dodge, armor: style.armor, initiative: style.initiative,
    perception: 7, speed: def.kind === 'racer' ? 3.6 : 2.8, xp: 30,
    attack: {
      id: `rival:${def.id}`, name: def.weapon, verb: def.verb, kind: style.range > 1 ? 'ranged' : 'melee', range: style.range,
      apCost: style.apCost, damage: style.damage, accuracy: style.accuracy, damageType: 'physical',
    },
    desc: def.blurb,
  };
  const a = createMob(mob, s.floor.depth, `rival-${s.nextActorId++}`, pos, 'none', -1);
  a.faction = 'neutral';
  a.defId = null;
  a.rival = def.id;
  a.spotted = false;
  return a;
}

function free(s: GameState, x: number, y: number): boolean {
  return WALKABLE[tileAt(s.floor, x, y)] === true && tileAt(s.floor, x, y) !== Tile.StairsDown && actorAt(s, x, y) === null;
}

/** Rooms a rival will stand about in: not a safe room, not the boss's, not behind a lock. */
function haunts(s: GameState): RoomInfo[] {
  return s.floor.rooms.filter((r) => r.kind !== 'safe' && !r.arena && !r.lockedBy);
}

function spotIn(s: GameState, room: RoomInfo, dice: Rng): Vec2 | null {
  for (let n = 0; n < 30; n++) {
    const p = { x: room.x + dice.int(0, room.w - 1), y: room.y + dice.int(0, room.h - 1) };
    if (free(s, p.x, p.y)) return p;
  }
  return null;
}

/** A new floor: put up to three of the living on it, one of each kind where there is one, well away from the way in. */
export function placeRivals(s: GameState): void {
  if (!s.rivals) castRivals(s);
  const dice = Rng.fromSeed(s.runSeed, `rivals:${s.floor.depth}`);
  for (const r of rivalsOf(s)) {
    Object.assign(r, { actorId: null, met: false, hostile: false, wronged: false, paid: false, bet: 0, left: false, tipped: false, stock: null, watchMs: 0, waitMs: 0 });
    r.leaveAt = 0.5 + dice.float() * 0.3;
  }
  const rooms = haunts(s).filter((room) => chebyshev({ x: room.x + (room.w >> 1), y: room.y + (room.h >> 1) }, s.floor.entry) >= 14);
  if (rooms.length === 0) return;
  const living = rivalsOf(s).filter((r) => r.alive);
  const present: RivalState[] = [];
  for (const kind of ['trader', 'racer', 'predator'] as RivalKind[]) {
    const pool = living.filter((r) => rivalDef(r.id)?.kind === kind);
    if (pool.length > 0) present.push(pool[dice.int(0, pool.length - 1)]!);
  }
  for (const r of present.slice(0, RIVALS_PRESENT)) {
    const def = rivalDef(r.id);
    const pos = spotIn(s, rooms[dice.int(0, rooms.length - 1)]!, dice);
    if (!def || !pos) continue;
    const a = printRival(s, def, pos);
    s.actors[a.id] = a;
    r.actorId = a.id;
  }
}

function actorOf(s: GameState, r: RivalState): Actor | null {
  const a = r.actorId ? s.actors[r.actorId] : undefined;
  return a && a.hp > 0 ? a : null;
}

/** The nearest way down from here. */
function stairsFrom(s: GameState, p: Vec2): Vec2 | null {
  return [...s.floor.stairs].sort((m, n) => chebyshev(m, p) - chebyshev(n, p))[0] ?? null;
}

function seen(s: GameState, p: Vec2): boolean {
  return s.floor.visible[p.y * s.floor.width + p.x] === 1;
}

/** Something that lives on this floor, for a headline. */
function localMob(s: GameState, dice: Rng): string {
  const pool = mobsForTheme(s.floor.themeId);
  const def = pool.length > 0 ? pool[dice.int(0, pool.length - 1)]! : null;
  const name = def?.name ?? 'something';
  return /^[aeiou]/i.test(name) ? `an ${name}` : `a ${name}`;
}

// ---------------------------------------------------------------- walking about

/** Walk one step along the rival's route, opening doors on the way. */
function walk(host: Host, a: Actor, dtMs: number): void {
  const s = host.state;
  a.moveCooldownMs = Math.max(0, a.moveCooldownMs - dtMs);
  if (a.moveCooldownMs > 0 || !a.path) return;
  const next = a.path[0];
  if (!next || chebyshev(next, a.pos) !== 1) {
    a.path = null;
    return;
  }
  const tile = tileAt(s.floor, next.x, next.y);
  a.moveCooldownMs = 1000 / a.speed;
  if (tile === Tile.DoorClosed) {
    host.openDoor(a, next.x, next.y);
    return;
  }
  if (actorAt(s, next.x, next.y) !== null || !WALKABLE[tile]) {
    // Somebody is in the way. Think again in a moment.
    a.path = null;
    return;
  }
  a.path.shift();
  host.moveActor(a, next.x, next.y);
  if (a.path && a.path.length === 0) a.path = null;
}

function routeTo(s: GameState, a: Actor, to: Vec2): boolean {
  const f = s.floor;
  const path = findPath(f, a.pos, to, {
    keyRing: [],
    exploredOnly: false,
    // Rivals keep out of safe rooms (the shop is not theirs) and go round the hazards a crawler would.
    blocked: (i) => inSafeRoom(f, i % f.width, Math.floor(i / f.width)) || f.tiles[i] === Tile.Collapsed,
  });
  a.path = path && path.length > 0 ? path : null;
  return a.path !== null;
}

function wander(s: GameState, r: RivalState, a: Actor, dice: Rng): void {
  const rooms = haunts(s);
  if (rooms.length === 0) return;
  const near = rooms.filter((room) => chebyshev({ x: room.x, y: room.y }, a.pos) <= 30);
  const room = (near.length > 0 ? near : rooms)[dice.int(0, (near.length > 0 ? near : rooms).length - 1)]!;
  const to = spotIn(s, room, dice);
  if (to) routeTo(s, a, to);
  r.waitMs = dice.int(4000, 14000);
}

/** Share of the floor's clock that has gone by. */
function elapsed(s: GameState): number {
  return s.clock.totalMs > 0 ? 1 - s.clock.remainingMs / s.clock.totalMs : 0;
}

/** A rival goes down the stairs. If it was racing the party for money, the party has lost it. */
function descend(host: Host, r: RivalState, a: Actor): void {
  const s = host.state;
  delete s.actors[a.id];
  r.actorId = null;
  r.left = true;
  const first = !rivalsOf(s).some((v) => v !== r && v.left);
  const bet = r.bet;
  r.bet = 0;
  r.followers += 40 * s.floor.depth;
  host.events.emit({ type: 'RivalDescended', rivalId: r.id, name: a.name, first, bet });
}

/**
 * What the other crawlers do while nobody is fighting. Called once a tick in exploration.
 */
export function stepRivals(host: Host, dtMs: number): void {
  const s = host.state;
  if (!s.rivals) return;
  const dice = rng(s);
  const leader = leaderOf(s);
  const late = s.clock.remainingMs <= liquidationMs(s);

  for (const r of s.rivals) {
    if (s.mode !== 'explore') return;
    const a = actorOf(s, r);
    if (!a || a.faction !== 'neutral') continue;
    const def = rivalDef(r.id);
    if (!def) continue;
    const inSight = seen(s, a.pos);

    if (inSight && !r.met) {
      r.met = true;
      a.spotted = true;
      // Stop walking blindly at somebody who may not be friendly.
      for (const id of s.party.members) s.actors[id]!.path = null;
      host.events.emit({ type: 'RivalSpotted', rivalId: r.id, name: a.name, kind: def.kind });
    }

    // Nobody sensible is still here when the floor starts coming down.
    if (late && !inSight) {
      descend(host, r, a);
      continue;
    }

    if (def.kind === 'racer') {
      const t = elapsed(s);
      const stairs = stairsFrom(s, a.pos);
      const onStairs = !stairs || chebyshev(a.pos, stairs) <= 1;
      if (t >= r.leaveAt && (onStairs || !inSight)) {
        descend(host, r, a);
        continue;
      }
      if (t >= r.leaveAt - 0.12 && !onStairs) {
        if (!a.path && stairs) routeTo(s, a, stairs);
        walk(host, a, dtMs);
        continue;
      }
    }

    if (def.kind === 'predator' && !r.paid && s.floor.depth >= PREDATOR_FROM_DEPTH && leader.hp > 0) {
      const d = chebyshev(a.pos, leader.pos);
      const watching = d <= STALK_RANGE && !inSafeRoom(s.floor, leader.pos.x, leader.pos.y) && hasLineOfSight(s.floor, a.pos, leader.pos);
      if (watching) {
        if (r.watchMs === 0) host.events.emit({ type: 'RivalStalking', rivalId: r.id, name: a.name });
        r.watchMs += dtMs;
        a.path = null;
        if (r.watchMs >= STALK_MS) {
          turnHostile(host, a, 'them');
          startCombat(host, a, false);
          continue;
        }
      } else {
        r.watchMs = Math.max(0, r.watchMs - dtMs / 2);
        // It keeps the party in the corner of its eye.
        if (!a.path && d <= 26 && r.waitMs <= 0) {
          routeTo(s, a, leader.pos);
          const route = a.path as Vec2[] | null;
          if (route && route.length > 4) a.path = route.slice(0, route.length - 4);
          r.waitMs = dice.int(2500, 6000);
        }
      }
    }

    r.waitMs -= dtMs;
    if (!a.path && r.waitMs <= 0) wander(s, r, a, dice);
    walk(host, a, dtMs);
  }

  stepNews(host, dtMs, dice);
}

/** Now and then the feed cuts to somebody else. */
function stepNews(host: Host, dtMs: number, dice: Rng): void {
  const s = host.state;
  const show = s.show as GameState['show'] & { rivalNewsMs?: number };
  show.rivalNewsMs = (show.rivalNewsMs ?? dice.int(NEWS_MS[0], NEWS_MS[1])) - dtMs;
  if (show.rivalNewsMs > 0) return;
  show.rivalNewsMs = dice.int(NEWS_MS[0], NEWS_MS[1]);
  const living = rivalsOf(s).filter((r) => r.alive && !r.hostile && !r.left);
  if (living.length === 0) return;
  const r = living[dice.int(0, living.length - 1)]!;
  const def = rivalDef(r.id);
  if (!def) return;
  const item = RIVAL_NEWS[dice.int(0, RIVAL_NEWS.length - 1)]!;
  const gained = dice.int(item.followers[0], item.followers[1]) * s.floor.depth;
  r.followers += gained;
  if (item.kill) r.kills++;
  const text = item.text.replace('{name}', def.name).replace('{mob}', localMob(s, dice)).replace('{n}', gained.toLocaleString('en-US'));
  host.events.emit({ type: 'RivalNews', rivalId: r.id, text });
}

// ---------------------------------------------------------------- the party and a rival

/** The rival the leader is standing next to, if it can be dealt with right now. */
function beside(host: Host, rivalId: string): { r: RivalState; a: Actor; def: RivalDef; me: Actor } | null {
  const s = host.state;
  if (s.mode !== 'explore') return null;
  const r = rivalState(s, rivalId);
  const def = rivalDef(rivalId);
  const a = r ? actorOf(s, r) : null;
  const me = leaderOf(s);
  if (!r || !def || !a || a.faction !== 'neutral' || me.hp <= 0) return null;
  if (chebyshev(a.pos, me.pos) > 1) {
    refuse(host, `${def.handle} has wandered off. Walk up to them again.`);
    return null;
  }
  return { r, a, def, me };
}

/** What a trader asks for one of something. Cheaper than a shop, dearer if the party has blood on its hands. */
export function rivalPrice(s: GameState, value: number): number {
  return Math.max(1, Math.round(value * 0.8 * (1 + 0.5 * (s.party.heel ?? 0))));
}

/** Fill a trader's pockets: two bits of gear and a couple of consumables, for this floor. */
export function rivalStock(s: GameState, r: RivalState): NonNullable<RivalState['stock']> {
  if (r.stock) return r.stock;
  const dice = rng(s);
  const depth = s.floor.depth;
  const items = [
    rollFloorGear(dice, s.nextItemUid++, depth, true),
    rollFloorGear(dice, s.nextItemUid++, depth, false),
    rollConsumable(dice, s.nextItemUid++, 'select', depth),
    rollConsumable(dice, s.nextItemUid++, 'stock', depth),
  ];
  r.stock = items.map((item) => ({ item, price: itemValue(item) }));
  return r.stock;
}

export function rivalBuy(host: Host, rivalId: string, uid: number): void {
  const at = beside(host, rivalId);
  if (!at || at.def.kind !== 'trader') return;
  const s = host.state;
  const stock = rivalStock(s, at.r);
  const entry = stock.find((e) => e.item.uid === uid);
  if (!entry) return;
  const price = rivalPrice(s, entry.price);
  if (s.party.credits < price) return refuse(host, `${at.def.handle} wants ${price} credits for that. You have ${s.party.credits}.`);
  const bought = { ...entry.item, qty: 1 };
  if (!addToBag(at.me, bought)) return refuse(host, 'Your bag is full. Sell or drop something first.');
  s.party.credits -= price;
  entry.item.qty -= 1;
  if (entry.item.qty <= 0) at.r.stock = stock.filter((e) => e !== entry);
  else entry.item = { ...entry.item, uid: s.nextItemUid++ };
  recompute(at.me);
  host.events.emit({ type: 'RivalDeal', rivalId, name: at.a.name, deal: 'buy', text: `Bought from ${at.def.handle} for ${price} credits.` });
}

/** Mark a room as known, so it shows on the map. */
function revealRoom(s: GameState, room: RoomInfo): void {
  const f = s.floor;
  for (let y = room.y - 1; y <= room.y + room.h; y++) {
    for (let x = room.x - 1; x <= room.x + room.w; x++) {
      if (x >= 0 && y >= 0 && x < f.width && y < f.height) f.explored[y * f.width + x] = 1;
    }
  }
}

/** Ask what it knows. A racer knows where the stairs are; a trader knows where the nearest safe room is. Once each a floor. */
export function rivalTip(host: Host, rivalId: string): void {
  const at = beside(host, rivalId);
  if (!at || at.def.kind === 'predator') return;
  const s = host.state;
  if (at.r.tipped) return refuse(host, `${at.def.handle} has told you all they are going to.`);
  at.r.tipped = true;
  const f = s.floor;
  let text: string;
  if (at.def.kind === 'racer') {
    for (const st of f.stairs) {
      const room = f.rooms.find((room) => st.x >= room.x && st.x < room.x + room.w && st.y >= room.y && st.y < room.y + room.h);
      if (room) revealRoom(s, room);
      f.explored[st.y * f.width + st.x] = 1;
    }
    text = `${at.def.handle} points, without slowing down. The stairwell is on your map.`;
  } else {
    const safe = f.rooms
      .filter((room) => room.kind === 'safe')
      .sort((m, n) => chebyshev({ x: m.x, y: m.y }, at.me.pos) - chebyshev({ x: n.x, y: n.y }, at.me.pos))[0];
    if (safe) revealRoom(s, safe);
    text = safe ? `${at.def.handle} draws you a map on the back of a receipt. The nearest safe room is on your map.` : `${at.def.handle} shrugs. No safe room they know of.`;
  }
  host.events.emit({ type: 'RivalDeal', rivalId, name: at.a.name, deal: 'tip', text });
}

export function betStake(s: GameState): number {
  return Math.min(s.party.credits, BET_PER_FLOOR * s.floor.depth);
}

/** Put money on reaching the stairwell before a racer does. It pays double, or nothing. */
export function rivalBet(host: Host, rivalId: string): void {
  const at = beside(host, rivalId);
  if (!at || at.def.kind !== 'racer') return;
  const s = host.state;
  if (at.r.bet > 0) return refuse(host, `You already have ${at.r.bet} credits riding on this one.`);
  const stake = betStake(s);
  if (stake <= 0) return refuse(host, `${at.def.handle} does not race for free. You have no credits.`);
  s.party.credits -= stake;
  at.r.bet = stake;
  // A racer with money on it goes now.
  at.r.leaveAt = Math.min(at.r.leaveAt, elapsed(s) + 0.12);
  host.events.emit({ type: 'RivalDeal', rivalId, name: at.a.name, deal: 'bet', text: `${stake} credits says you reach the stairwell before ${at.def.handle}. Double or nothing. They have already started running.` });
}

export function bribeCost(s: GameState): number {
  return BRIBE_PER_FLOOR * s.floor.depth;
}

/** Pay a predator to find somebody else this floor. */
export function rivalPay(host: Host, rivalId: string): void {
  const at = beside(host, rivalId);
  if (!at || at.def.kind !== 'predator') return;
  const s = host.state;
  if (at.r.paid) return refuse(host, `${at.def.handle} has been paid. Do not push it.`);
  const cost = bribeCost(s);
  if (s.party.credits < cost) return refuse(host, `${at.def.handle} wants ${cost} credits to look the other way. You have ${s.party.credits}.`);
  s.party.credits -= cost;
  at.r.paid = true;
  at.r.watchMs = 0;
  host.events.emit({ type: 'RivalDeal', rivalId, name: at.a.name, deal: 'pay', text: `${cost} credits to ${at.def.handle}. You are somebody else's problem until the next floor.` });
}

/** Start it. */
export function rivalFight(host: Host, rivalId: string): void {
  const at = beside(host, rivalId);
  if (!at) return;
  if (host.state.inSafeRoom) return refuse(host, 'Not from inside a safe room. Management frowns on it.');
  startCombat(host, at.a, false);
}

/** Change places with a rival who is standing in the way. */
export function rivalSwap(host: Host, rivalId: string): void {
  const at = beside(host, rivalId);
  if (!at) return;
  swapPlaces(host, at.me, at.a);
}

export function swapPlaces(host: Host, me: Actor, other: Actor): void {
  const to = { ...other.pos };
  other.pos = { ...me.pos };
  other.path = null;
  host.moveActor(me, to.x, to.y);
}

// ---------------------------------------------------------------- endings

/** A rival has died on the party's floor. Called from the Game, after the kill is recorded. */
export function onRivalKilled(host: Host, a: Actor, killer: Actor | null): void {
  const s = host.state;
  const r = rivalState(s, a.rival);
  if (!r) return;
  r.alive = false;
  r.actorId = null;
  r.diedOn = s.floor.depth;
  const byParty = killer !== null && s.party.members.includes(killer.id);
  r.byParty = byParty || (s.combat !== null && r.hostile);
  if (!r.byParty) {
    r.cause = 'died on your floor, and not by your hand';
    host.events.emit({ type: 'RivalDied', rivalId: r.id, name: a.name, text: `${a.name} is dead. You were there. You did not do it.` });
    return;
  }
  r.cause = `killed by ${leaderOf(s).name}`;
  const stolen = Math.round(r.followers * FOLLOWER_STEAL);
  s.party.followers += stolen;
  s.stats.peakFollowers = Math.max(s.stats.peakFollowers, s.party.followers);
  // Whatever it was carrying, and whatever was riding on the race.
  const credits = BOUNTY_PER_FLOOR * s.floor.depth + r.bet * 2;
  r.bet = 0;
  s.party.credits += credits;
  const dice = rng(s);
  const f = s.floor;
  const drops = [rollFloorGear(dice, s.nextItemUid++, f.depth, true), ...(r.stock ?? []).slice(0, 2).map((e) => e.item)];
  for (const item of drops) {
    const id = f.pickups.reduce((max, p) => Math.max(max, p.id), 0) + 1;
    f.pickups.push({ id, pos: { ...a.pos }, kind: 'item', item });
  }
  if (r.wronged) s.party.heel = (s.party.heel ?? 0) + 1;
  gainViewers(s, r.wronged ? 90 : 60, r.wronged ? 'murdering a bystander' : 'killing a rival');
  host.events.emit({ type: 'RivalKilled', rivalId: r.id, name: a.name, followers: stolen, credits, wronged: r.wronged });
}

/**
 * The party has reached the stairwell: settle any race, and find out what the floor did to everybody
 * else. Returns the lines for the intermission screen.
 */
export function settleRivals(host: Host): string[] {
  const s = host.state;
  if (!s.rivals) return [];
  const dice = rng(s);
  const depth = s.floor.depth;
  const out: string[] = [];
  for (const r of s.rivals) {
    const def = rivalDef(r.id);
    if (!def || !r.alive) continue;
    if (r.bet > 0 && !r.left) {
      const winnings = r.bet * 2;
      s.party.credits += winnings;
      r.bet = 0;
      out.push(`You beat ${def.handle} to the stairwell: ${winnings} credits.`);
      host.events.emit({ type: 'RaceWon', rivalId: r.id, name: def.name, winnings });
    }
    const present = r.actorId !== null || r.left;
    // Being hunted by the party's enemy is its own kind of safety: a rival still fighting the party lives to the next floor.
    const risk = r.hostile ? 0 : present ? 0.05 : 0.12 + 0.02 * depth;
    if (dice.chance(risk)) {
      r.alive = false;
      r.diedOn = depth;
      r.cause = RIVAL_DEATHS[dice.int(0, RIVAL_DEATHS.length - 1)]!.replace('{mob}', localMob(s, dice));
      out.push(`${def.name} ${r.cause}. ${def.obit}`);
      host.events.emit({ type: 'RivalDied', rivalId: r.id, name: def.name, text: `${def.name} ${r.cause}.` });
      continue;
    }
    r.followers = Math.round(r.followers * (1.25 + dice.float() * 0.5) + dice.int(60, 160) * depth);
    r.kills += dice.int(2, 6);
  }
  return out;
}

export interface Standing {
  id: string;
  name: string;
  followers: number;
  alive: boolean;
  you: boolean;
  note: string;
}

/** Everybody in the season, most followed first. The dead keep their place: the audience does not forget. */
export function standings(s: GameState): Standing[] {
  const me = leaderOf(s);
  const rows: Standing[] = [{ id: 'you', name: me.name, followers: s.party.followers, alive: me.hp > 0, you: true, note: '' }];
  for (const r of rivalsOf(s)) {
    const def = rivalDef(r.id);
    if (!def) continue;
    rows.push({
      id: r.id, name: def.name, followers: r.followers, alive: r.alive, you: false,
      note: r.alive ? (r.actorId || r.left ? 'on your floor' : '') : `floor ${r.diedOn ?? '?'}: ${r.cause ?? 'dead'}`,
    });
  }
  return rows.sort((a, b) => Number(b.alive) - Number(a.alive) || b.followers - a.followers);
}
