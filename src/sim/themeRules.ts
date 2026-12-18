import { HOUSE_RULES, houseRule } from '../content/themes';
import type { GameEvent, ThemeEventKind } from '../core/events';
import { Rng } from '../core/rng';
import { CONVEYOR_DIR, DOOR, OPAQUE, Tile, WALKABLE } from '../core/tiles';
import { inBounds, inSafeRoom, leaderOf, tileAt, type Actor, type GameState, type RoomInfo, type ValveState, type Vec2 } from '../core/types';
import { chebyshev, isParty, livingMobs, livingParty } from './actors';
import { applyStatus, canStep, hurt, pullIntoCombat, startCombat, type Host } from './combat';
import { bfsDistances } from './grid';

/**
 * The signature rule of each theme (docs/PRD.md section 5.1): what the floor
 * itself does. Dressing puts the theme's tiles on a generated floor; the rest
 * is what those tiles do, in real time while exploring and round by round in
 * a fight.
 */

/** How long a queue ticket lasts (Intake & Processing). */
export const TICKET_MS = 40_000;
/** Low Tide: how long the water stays out, stays in, and how much warning the turn gets. */
export const TIDE_LOW_MS = 40_000;
export const TIDE_HIGH_MS = 22_000;
export const TIDE_WARN_MS = 6_000;
/** The Boiler Cathedral: a valve left alone this long bursts. */
export const VALVE_MAX_MS = 70_000;
export const VALVE_REACH = 7;
/** How long a fire burns on one tile. */
export const FIRE_MS = 6_000;
const SLOW_TICK_MS = 1_000;
const BELT_MS = 500;
/** How much of the theme's time goes by in one round of a fight. */
export const ROUND_MS = 5_000;
/** Foreclosure Row: how far the street hears, and how long before it can be roused again. */
export const STREET_RADIUS = 18;
export const BREACH_COOLDOWN_MS = 45_000;

const CARDINALS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

function say(s: GameState, what: ThemeEventKind, text: string, tone: 'good' | 'hurt' | 'system' = 'system', count?: number): void {
  (s.floor.theme.notes ??= []).push({ what, text, tone, count });
}

/** Announce what the floor has been up to. Returns true if there was anything. */
export function flushTheme(host: Host): boolean {
  const s = host.state;
  const th = s.floor.theme;
  let any = false;
  const notes = th.notes ?? [];
  if (notes.length > 0) {
    th.notes = [];
    any = true;
    for (const n of notes) host.events.emit({ type: 'ThemeEvent', what: n.what as ThemeEventKind, text: n.text, tone: n.tone, count: n.count });
  }
  if (th.breachPending) {
    const why = th.breachPending;
    th.breachPending = undefined;
    any = breach(host, why) || any;
  }
  return any;
}

// ---------------------------------------------------------------- dressing a floor

/** Put the theme's furniture on a freshly generated floor. `arena` is the floor boss's room, if there is one. */
export function dressFloor(s: GameState, rng: Rng, arena: RoomInfo | null): void {
  const f = s.floor;
  const { tiles, width } = f;
  const depth = f.depth;
  const th = f.theme;
  const entry = f.entry.y * width + f.entry.x;
  const occupied = new Set<number>([entry]);
  for (const a of Object.values(s.actors)) occupied.add(a.pos.y * width + a.pos.x);
  for (const p of f.pickups) occupied.add(p.pos.y * width + p.pos.x);

  const free = (i: number) => tiles[i] === Tile.Floor && !occupied.has(i);
  const bare = (i: number) => tiles[i] === Tile.Floor && i !== entry;
  const cells = (r: RoomInfo): number[] => {
    const out: number[] = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push(y * width + x);
    return out;
  };
  /** Nothing next to it is solid, so making it solid cannot cut anything off. */
  const interior = (i: number) => {
    const x = i % width;
    const y = Math.floor(i / width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!WALKABLE[tileAt(f, x + dx, y + dy)]) return false;
    return true;
  };
  /** A connected patch of a room: about `share` of the tiles that pass `ok`. */
  const patch = (r: RoomInfo, share: number, ok: (i: number) => boolean): number[] => {
    const pool = cells(r).filter(ok);
    if (pool.length === 0) return [];
    const want = Math.max(1, Math.round(pool.length * share));
    const allowed = new Set(pool);
    const start = rng.pick(pool);
    const got = new Set<number>([start]);
    const edge = [start];
    while (got.size < want && edge.length > 0) {
      const i = edge.splice(rng.int(0, edge.length - 1), 1)[0]!;
      for (const [dx, dy] of CARDINALS) {
        const j = i + dx + dy * width;
        if (!allowed.has(j) || got.has(j)) continue;
        got.add(j);
        edge.push(j);
        if (got.size >= want) break;
      }
    }
    return [...got];
  };
  const paint = (list: number[], tile: number) => {
    for (const i of list) tiles[i] = tile;
  };
  const plain = rng.shuffle(f.rooms.filter((r) => r.kind === 'normal' && !r.arena));
  /** At least one, and about this share of the ordinary rooms. */
  const some = (share: number) => plain.slice(0, Math.max(1, Math.round(plain.length * share)));
  const solidSpot = (r: RoomInfo): number | null => {
    const pool = cells(r).filter((i) => free(i) && interior(i));
    return pool.length > 0 ? rng.pick(pool) : null;
  };
  const addValve = (r: RoomInfo): void => {
    const i = solidSpot(r);
    if (i === null) return;
    // Point it down the longest clear run.
    let best: [number, number] = [1, 0];
    let bestRun = -1;
    for (const [dx, dy] of rng.shuffle([...CARDINALS])) {
      let run = 0;
      for (let k = 1; k <= VALVE_REACH; k++) {
        if (!WALKABLE[tileAt(f, (i % width) + dx * k, Math.floor(i / width) + dy * k)]) break;
        run++;
      }
      if (run > bestRun) {
        bestRun = run;
        best = [dx, dy];
      }
    }
    tiles[i] = Tile.Valve;
    occupied.add(i);
    (th.valves ??= []).push({ i, dx: best[0], dy: best[1], pressure: rng.int(0, 30) * 1000 });
  };

  switch (f.themeId) {
    case 'intake':
      for (const r of some(0.25).slice(0, 2 + Math.floor(depth / 3))) {
        const i = solidSpot(r);
        if (i === null) continue;
        tiles[i] = Tile.Dispenser;
        occupied.add(i);
      }
      break;
    case 'overgrowth': {
      for (const r of some(0.55)) paint(patch(r, rng.int(35, 70) / 100, bare), Tile.Vegetation);
      if (arena) paint(patch(arena, 0.7, bare), Tile.Vegetation);
      th.clouds = [];
      th.fires = {};
      const far = plain.filter((r) => chebyshev({ x: r.x, y: r.y }, f.entry) >= 12);
      for (let n = 0; n < 2 + depth && far.length > 0; n++) {
        const r = rng.pick(far);
        th.clouds.push({ x: rng.int(r.x, r.x + r.w - 1), y: rng.int(r.y, r.y + r.h - 1) });
      }
      break;
    }
    case 'backlot':
      for (const r of some(0.4)) paint(cells(r).filter(bare), Tile.Stage);
      break;
    case 'coldchain': {
      // Ice never touches a wall, a door or a heap of junk: there is always dry floor round the edge of
      // a room to walk on, so nothing can only be reached by stopping where nobody can stop.
      const icy = (i: number) => bare(i) && interior(i);
      some(0.6).forEach((r, n) => {
        if (n % 2 === 0) {
          paint(patch(r, rng.int(55, 85) / 100, icy), Tile.Ice);
          return;
        }
        // A belt straight across the room, the long way.
        const along = r.w >= r.h;
        const forward = rng.chance(0.5);
        const line = along ? rng.int(r.y, r.y + r.h - 1) : rng.int(r.x, r.x + r.w - 1);
        const tile = along ? (forward ? Tile.ConveyorE : Tile.ConveyorW) : forward ? Tile.ConveyorS : Tile.ConveyorN;
        for (const i of cells(r)) {
          const on = along ? Math.floor(i / width) === line : i % width === line;
          if (on && bare(i)) tiles[i] = tile;
        }
      });
      if (arena) paint(patch(arena, 0.55, icy), Tile.Ice);
      break;
    }
    case 'lowtide': {
      const pools: number[] = [];
      const coins: number[] = [];
      const rooms = some(0.45).filter((r) => r.w * r.h >= 20);
      if (arena) rooms.push(arena);
      for (const r of rooms) {
        const pool = patch(r, rng.int(25, 50) / 100, (i) => free(i) && interior(i));
        if (pool.length === 0) continue;
        paint(pool, Tile.TideLow);
        pools.push(...pool);
        // Something the last tide left behind, for whoever gets there while it is out.
        const at = rng.pick(pool);
        const id = f.pickups.reduce((m, p) => Math.max(m, p.id), 0) + 1;
        coins.push(id);
        f.pickups.push({ id, pos: { x: at % width, y: Math.floor(at / width) }, kind: 'credits', amount: rng.int(15, 40) * depth });
      }
      // With the water in, everything that was reachable still has to be.
      const open = (i: number) => WALKABLE[tiles[i]!]! || DOOR[tiles[i]!]!;
      const dry = bfsDistances(tiles, width, f.height, [entry], open);
      const wet = bfsDistances(tiles, width, f.height, [entry], (i) => open(i) && tiles[i] !== Tile.TideLow);
      let cut = false;
      for (let i = 0; i < tiles.length && !cut; i++) if (tiles[i] !== Tile.TideLow && dry[i]! >= 0 && wet[i]! < 0) cut = true;
      if (cut) {
        paint(pools, Tile.Floor);
        f.pickups = f.pickups.filter((p) => !coins.includes(p.id));
      }
      th.tide = { tiles: cut ? [] : pools, high: false, ms: TIDE_LOW_MS, warned: false };
      break;
    }
    case 'foreclosure':
      for (const r of some(0.5)) paint(patch(r, rng.int(40, 75) / 100, bare), Tile.Lawn);
      if (arena) paint(patch(arena, 0.5, bare), Tile.Lawn);
      th.houseRule = rng.pick(HOUSE_RULES).id;
      th.breaches = 0;
      break;
    case 'boiler':
      th.valves = [];
      for (const r of some(0.5).slice(0, 3 + depth)) addValve(r);
      if (arena) {
        addValve(arena);
        addValve(arena);
      }
      break;
  }
}

// ---------------------------------------------------------------- what the rules ask

/** Intake: with a ticket in hand, nothing ordinary looks up. Bosses do not queue. */
export function ticketHides(s: GameState, mob: Actor): boolean {
  return (s.floor.theme.ticketMs ?? 0) > 0 && !mob.boss;
}

/** Backlot: is this tile under the stage lights? */
export function isLit(s: GameState, pos: Vec2): boolean {
  return tileAt(s.floor, pos.x, pos.y) === Tile.Stage;
}

/** The valve on a tile, if there is a working one. */
export function valveAt(s: GameState, x: number, y: number): ValveState | null {
  if (tileAt(s.floor, x, y) !== Tile.Valve) return null;
  const i = y * s.floor.width + x;
  return s.floor.theme.valves?.find((v) => v.i === i) ?? null;
}

// ---------------------------------------------------------------- moving about

/**
 * Something has just stepped one tile. Ice keeps it going; a lawn may be
 * against the rules. Jumps of more than a tile (blinks, swaps) are not steps.
 */
export function afterStep(host: Host, a: Actor, from: Vec2): void {
  const s = host.state;
  const f = s.floor;
  const dx = a.pos.x - from.x;
  const dy = a.pos.y - from.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) !== 1 || a.hp <= 0) return;
  const mine = isParty(s, a);
  const t = tileAt(f, a.pos.x, a.pos.y);
  if (t === Tile.Lawn && mine && f.theme.houseRule === 'grass') f.theme.breachPending = 'walked on the grass';
  if (t !== Tile.Ice) return;
  const next = { x: a.pos.x + dx, y: a.pos.y + dy };
  if (!canStep(s, a.pos, next)) return;
  if (!mine && inSafeRoom(f, next.x, next.y)) return;
  // moveActor comes back through here, so this carries on for as long as there is ice.
  host.moveActor(a, next.x, next.y);
}

/** Move whatever is standing on a conveyor one tile along it. Returns true if it went anywhere. */
export function carry(host: Host, a: Actor): boolean {
  const s = host.state;
  const dir = CONVEYOR_DIR[tileAt(s.floor, a.pos.x, a.pos.y)];
  if (!dir || a.hp <= 0) return false;
  const next = { x: a.pos.x + dir[0], y: a.pos.y + dir[1] };
  if (!canStep(s, a.pos, next)) return false;
  if (!isParty(s, a) && inSafeRoom(s.floor, next.x, next.y)) return false;
  a.path = null;
  host.moveActor(a, next.x, next.y);
  return true;
}

/**
 * An actor has walked into something solid. If it is a valve or a ticket
 * dispenser, use it. Returns true if anything was done.
 */
export function bumpFeature(host: Host, a: Actor, x: number, y: number): boolean {
  const s = host.state;
  const f = s.floor;
  const t = tileAt(f, x, y);
  if (t === Tile.Dispenser) {
    if (s.mode !== 'explore') return false;
    f.tiles[y * f.width + x] = Tile.Clutter;
    f.theme.ticketMs = TICKET_MS;
    say(s, 'ticketTaken', `${a.name} takes a number. For the next ${TICKET_MS / 1000} seconds nobody ordinary on this floor will look up. Hit anything and the ticket is void.`, 'good');
    return true;
  }
  const valve = valveAt(s, x, y);
  if (valve) {
    ventValve(host, a, valve);
    return true;
  }
  return false;
}

/** Is there something on this tile that walking into it would use? */
export function isFeature(s: GameState, x: number, y: number): boolean {
  const t = tileAt(s.floor, x, y);
  return t === Tile.Dispenser || t === Tile.Valve;
}

// ---------------------------------------------------------------- valves

function ventValve(host: Host, a: Actor, valve: ValveState): void {
  const s = host.state;
  const f = s.floor;
  const share = Math.min(1, valve.pressure / VALVE_MAX_MS);
  const damage = Math.round((5 + 3 * f.depth) * (0.4 + 1.2 * share));
  valve.pressure = 0;
  valve.warned = false;
  const victims: Actor[] = [];
  let x = valve.i % f.width;
  let y = Math.floor(valve.i / f.width);
  for (let k = 0; k < VALVE_REACH; k++) {
    x += valve.dx;
    y += valve.dy;
    if (!inBounds(f, x, y) || OPAQUE[tileAt(f, x, y)]) break;
    const v = Object.values(s.actors).find((o) => o.hp > 0 && o.pos.x === x && o.pos.y === y);
    if (v) victims.push(v);
  }
  say(s, 'valveVented', `${a.name} opens the valve. Steam goes ${compass(valve.dx, valve.dy)}${victims.length === 0 ? ' and scalds nobody' : ''}.`, 'system', victims.length);
  let jumped: Actor | null = null;
  for (const v of victims) {
    if (v.hp <= 0) continue;
    const pontiff = v.bossId === 'stoker_pontiff';
    if (pontiff && v.armor > 0) {
      // Plate keeps most things out. Steam goes round it.
      v.armor = Math.max(0, v.armor - 2);
      say(s, 'valveVented', `The steam gets under the plate. ${v.name}'s armour is down to ${v.armor}.`, 'good');
    }
    hurt(host, v, damage * (pontiff ? 2 : 1), 'fire', 'the steam', 'a vented steam valve', a, 'hazard', 'steam');
    if (host.state.mode === 'dead') return;
    if (v.hp > 0) {
      if (host.state.combat) applyStatus(host, v, 'burning', 2);
      if (!isParty(s, v) && !v.aware && !jumped) jumped = v;
    }
  }
  // Scalding something that had not noticed you is one way to open a fight.
  if (jumped && s.mode === 'explore' && isParty(s, a)) startCombat(host, jumped, true);
  else if (s.combat) for (const v of victims) if (v.hp > 0 && !v.aware && !isParty(s, v)) pullIntoCombat(host, v);
}

function burstValve(host: Host, valve: ValveState): void {
  const s = host.state;
  const f = s.floor;
  const at = { x: valve.i % f.width, y: Math.floor(valve.i / f.width) };
  f.tiles[valve.i] = Tile.Clutter;
  f.theme.valves = (f.theme.valves ?? []).filter((v) => v !== valve);
  const near = Object.values(s.actors).filter((v) => v.hp > 0 && chebyshev(v.pos, at) <= 2);
  const seen = f.visible[valve.i] === 1;
  say(s, 'valveBurst', seen ? 'A valve bursts. Everything within two tiles of it is scalded.' : 'Somewhere on the floor, a valve bursts.', near.some((v) => isParty(s, v)) ? 'hurt' : 'system', near.length);
  for (const v of near) {
    if (v.hp <= 0 || host.state.mode === 'dead') continue;
    hurt(host, v, 8 + 4 * f.depth, 'fire', 'a bursting valve', 'a burst steam valve', null, 'hazard', 'steam');
  }
}

/** Put pressure into every valve on the floor (the Stoker Pontiff does this). */
export function addPressure(host: Host, ms: number): void {
  stepValves(host, ms);
}

function stepValves(host: Host, ms: number): void {
  const s = host.state;
  const f = s.floor;
  for (const v of [...(f.theme.valves ?? [])]) {
    if (f.tiles[v.i] !== Tile.Valve) {
      f.theme.valves = f.theme.valves!.filter((o) => o !== v);
      continue;
    }
    v.pressure += ms;
    if (!v.warned && v.pressure >= VALVE_MAX_MS * 0.8) {
      v.warned = true;
      if (f.visible[v.i] === 1) say(s, 'valveWarning', 'A valve near you is screaming. Vent it or get away from it.', 'hurt');
    }
    if (v.pressure >= VALVE_MAX_MS) {
      burstValve(host, v);
      if (host.state.mode === 'dead') return;
    }
  }
}

export function compass(dx: number, dy: number): string {
  return dy < 0 ? 'north' : dy > 0 ? 'south' : dx > 0 ? 'east' : 'west';
}

// ---------------------------------------------------------------- the tide

function turnTide(host: Host, high: boolean, held = 0): void {
  const s = host.state;
  const f = s.floor;
  const tide = f.theme.tide;
  if (!tide) return;
  tide.high = high;
  tide.ms = high ? TIDE_HIGH_MS : TIDE_LOW_MS;
  tide.warned = false;
  tide.heldRounds = held > 0 ? held : undefined;
  for (const i of tide.tiles) {
    if (f.tiles[i] === Tile.TideLow || f.tiles[i] === Tile.TideHigh) f.tiles[i] = high ? Tile.TideHigh : Tile.TideLow;
  }
  say(s, high ? 'tideIn' : 'tideOut', high ? 'The tide is in. The wet sand is under water until it goes out again.' : 'The tide is out. The sand is clear, and so is whatever the water left on it.');
  if (!high) return;
  let washed = 0;
  for (const a of Object.values(s.actors)) {
    if (a.hp <= 0 || tileAt(f, a.pos.x, a.pos.y) !== Tile.TideHigh) continue;
    // Washed out to the nearest dry ground, and not gently.
    const to = nearestDry(s, a.pos);
    if (!to) continue;
    a.path = null;
    host.moveActor(a, to.x, to.y);
    if (isParty(s, a)) say(s, 'sweptAway', `The tide takes ${a.name} off their feet and dumps them on dry ground.`, 'hurt');
    else washed++;
    hurt(host, a, 4 + 2 * f.depth, 'cold', 'the tide', 'the tide coming in', null, 'hazard', 'tide');
    if (host.state.mode === 'dead') return;
  }
  if (washed > 0) say(s, 'sweptAway', washed === 1 ? 'The tide catches something on the sand and throws it back up the beach, hurt.' : `The tide catches ${washed} things on the sand and throws them back up the beach, hurt.`, 'good', washed);
  if (s.combat) s.combat.path = null;
}

function nearestDry(s: GameState, from: Vec2): Vec2 | null {
  const f = s.floor;
  for (let r = 1; r <= 8; r++) {
    let best: Vec2 | null = null;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const p = { x: from.x + dx, y: from.y + dy };
        if (!inBounds(f, p.x, p.y) || !WALKABLE[tileAt(f, p.x, p.y)]) continue;
        if (Object.values(s.actors).some((o) => o.hp > 0 && o.pos.x === p.x && o.pos.y === p.y)) continue;
        if (!best || Math.abs(dx) + Math.abs(dy) < Math.abs(best.x - from.x) + Math.abs(best.y - from.y)) best = p;
      }
    }
    if (best) return best;
  }
  return null;
}

/** Bring the water in now and keep it in for a number of rounds (The House does this). */
export function forceTide(host: Host, rounds: number): void {
  const tide = host.state.floor.theme.tide;
  if (!tide || tide.tiles.length === 0) return;
  turnTide(host, true, rounds);
}

function stepTide(host: Host, ms: number, round: boolean): void {
  const s = host.state;
  const tide = s.floor.theme.tide;
  if (!tide || tide.tiles.length === 0) return;
  if (tide.heldRounds) {
    // Something is holding the water where it is.
    if (round && --tide.heldRounds <= 0) tide.heldRounds = undefined;
    return;
  }
  tide.ms -= ms;
  if (!tide.warned && tide.ms <= TIDE_WARN_MS) {
    tide.warned = true;
    say(s, 'tideWarning', tide.high ? 'The water is starting to drain.' : 'The tide is about to turn. Get off the wet sand.', tide.high ? 'system' : 'hurt');
  }
  if (tide.ms <= 0) turnTide(host, !tide.high);
}

// ---------------------------------------------------------------- fire and spores

/** Set a tile of undergrowth alight. Returns false if there was nothing there to burn. */
export function ignite(s: GameState, i: number): boolean {
  const f = s.floor;
  if (f.tiles[i] !== Tile.Vegetation) return false;
  f.tiles[i] = Tile.Fire;
  (f.theme.fires ??= {})[i] = FIRE_MS;
  return true;
}

/** Breathe out spore clouds near somebody (Mother Culture does this). */
export function puffSpores(host: Host, near: Vec2, count: number): void {
  const s = host.state;
  const f = s.floor;
  const rng = new Rng(s.rng.ai);
  const clouds = (f.theme.clouds ??= []);
  for (let n = 0; n < count; n++) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const p = { x: near.x + rng.int(-2, 2), y: near.y + rng.int(-2, 2) };
      if (!inBounds(f, p.x, p.y) || !WALKABLE[tileAt(f, p.x, p.y)]) continue;
      clouds.push(p);
      break;
    }
  }
}

function slowTick(host: Host): void {
  const s = host.state;
  const f = s.floor;
  const th = f.theme;
  const rng = new Rng(s.rng.misc);

  const fires = th.fires;
  if (fires && Object.keys(fires).length > 0) {
    const catching: number[] = [];
    for (const key of Object.keys(fires)) {
      const i = Number(key);
      if (f.tiles[i] !== Tile.Fire) {
        delete fires[i];
        continue;
      }
      for (const [dx, dy] of CARDINALS) {
        const j = i + dx + dy * f.width;
        if (f.tiles[j] === Tile.Vegetation && rng.chance(0.3)) catching.push(j);
      }
      fires[i]! -= SLOW_TICK_MS;
      if (fires[i]! <= 0) {
        f.tiles[i] = Tile.Floor;
        delete fires[i];
      }
    }
    for (const j of catching) ignite(s, j);
    for (const a of Object.values(s.actors)) {
      if (a.hp <= 0 || tileAt(f, a.pos.x, a.pos.y) !== Tile.Fire) continue;
      hurt(host, a, 2 + f.depth, 'fire', 'the fire', 'a brush fire', null, 'hazard', 'fire');
      if (host.state.mode === 'dead') return;
      if (a.hp > 0 && host.state.combat) applyStatus(host, a, 'burning', 2);
    }
    if (Object.keys(fires).length === 0) say(s, 'fireOut', 'The fire has burned itself out.');
  }

  if (th.clouds && th.clouds.length > 0) {
    th.clouds = th.clouds.filter((c) => tileAt(f, c.x, c.y) !== Tile.Fire && WALKABLE[tileAt(f, c.x, c.y)]);
    for (const c of th.clouds) {
      if (!rng.chance(0.6)) continue;
      const [dx, dy] = rng.pick(CARDINALS);
      const p = { x: c.x + dx, y: c.y + dy };
      if (!inBounds(f, p.x, p.y) || !WALKABLE[tileAt(f, p.x, p.y)] || inSafeRoom(f, p.x, p.y)) continue;
      c.x = p.x;
      c.y = p.y;
    }
    for (const p of livingParty(s)) {
      if (!th.clouds.some((c) => chebyshev(c, p.pos) <= 1)) {
        delete p.fight['spored'];
        continue;
      }
      if (!p.fight['spored']) say(s, 'spores', `${p.name} is in a spore cloud. It hurts for as long as they stand in it.`, 'hurt');
      p.fight['spored'] = 1;
      hurt(host, p, 1 + f.depth, 'toxic', 'a spore cloud', 'a spore cloud', null, 'hazard', 'spores');
      if (host.state.mode === 'dead') return;
      if (p.hp > 0 && host.state.combat) applyStatus(host, p, 'poisoned', 3);
    }
  }
}

// ---------------------------------------------------------------- house rules

/** Everything within earshot that has not noticed the party yet. */
function street(s: GameState): Actor[] {
  const me = leaderOf(s);
  return livingMobs(s)
    .filter((m) => !m.aware && chebyshev(m.pos, me.pos) <= STREET_RADIUS)
    .sort((m, n) => chebyshev(m.pos, me.pos) - chebyshev(n.pos, me.pos));
}

/** Bring the street down on the party: all of it, or the nearest `limit`. Returns how many came. */
export function streetAggro(host: Host, limit = Infinity): number {
  const s = host.state;
  if (s.mode !== 'explore' && s.mode !== 'combat') return 0;
  if (livingParty(s).every((p) => inSafeRoom(s.floor, p.pos.x, p.pos.y))) return 0;
  const crowd = street(s).slice(0, limit);
  if (crowd.length === 0) return 0;
  for (const m of crowd) m.hidden = false;
  if (s.mode === 'explore') startCombat(host, crowd[0]!, false);
  if (host.state.combat) for (const m of crowd) pullIntoCombat(host, m);
  return crowd.length;
}

function breach(host: Host, why: string): boolean {
  const s = host.state;
  const th = s.floor.theme;
  const rule = houseRule(th.houseRule);
  if (!rule || (s.mode !== 'explore' && s.mode !== 'combat')) return false;
  if (th.breachAtMs !== undefined && s.timeMs - th.breachAtMs < BREACH_COOLDOWN_MS) return false;
  th.breachAtMs = s.timeMs;
  th.breaches = (th.breaches ?? 0) + 1;
  const count = streetAggro(host);
  host.events.emit({
    type: 'ThemeEvent',
    what: 'ruleBroken',
    text: `${rule.sign}. ${leaderOf(s).name} ${why}. ${count === 0 ? 'Nobody was near enough to care.' : count === 1 ? 'One of the neighbours saw, and is coming.' : `${count} of the neighbours saw, and all of them are coming.`}`,
    tone: count > 0 ? 'hurt' : 'system',
    count,
  });
  return true;
}

// ---------------------------------------------------------------- watching what happens

/** The floor reacts to what goes on. Only state changes here; anything worth saying is queued. */
export function trackTheme(s: GameState, e: GameEvent): void {
  const f = s.floor;
  if (!f || !f.theme) return;
  const th = f.theme;
  switch (e.type) {
    case 'ActorDamaged':
      // Fire damage to anything standing in undergrowth sets the undergrowth off.
      if (e.damageType === 'fire' && e.kind !== 'hazard' && ignite(s, e.at.y * f.width + e.at.x)) {
        say(s, 'fireStarted', 'The undergrowth catches. Fire spreads through anything green next to it.', 'hurt');
      }
      if ((th.ticketMs ?? 0) > 0 && !e.targetIsParty && e.byId !== null && s.party.members.includes(e.byId)) voidTicket(s);
      break;
    case 'CombatStarted':
      if ((th.ticketMs ?? 0) > 0) voidTicket(s);
      break;
    case 'ItemUsed':
      if (th.houseRule === 'ballgames' && e.at && s.party.members.includes(e.actorId)) th.breachPending = 'threw something';
      break;
    case 'AbilityUsed':
      if (th.houseRule === 'performances' && s.party.members.includes(e.actorId)) th.breachPending = 'put on a show';
      break;
    case 'TurnStarted':
      if (th.houseRule === 'quiet' && e.party && e.round === 4) th.breachPending = 'was still fighting in round four';
      break;
  }
}

/** Tear up the party's queue ticket. */
export function voidTicket(s: GameState): void {
  const th = s.floor.theme;
  if (!th.ticketMs) return;
  th.ticketMs = 0;
  say(s, 'ticketVoid', 'Your ticket is void. You have left the queue, and the queue has noticed.', 'hurt');
}

/** Backlot: every tile of a room goes under the lights. */
export function lightsOn(s: GameState, room: RoomInfo): void {
  const f = s.floor;
  for (let y = room.y; y < room.y + room.h; y++) {
    for (let x = room.x; x < room.x + room.w; x++) {
      const i = y * f.width + x;
      if (f.tiles[i] === Tile.Floor) f.tiles[i] = Tile.Stage;
    }
  }
  say(s, 'lights', 'Every light on the set comes up. Twice the viewers, and nowhere to hide.');
}

/** Coldchain: the floor around a point freezes over. */
export function freezeAround(s: GameState, at: Vec2, radius: number): void {
  const f = s.floor;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = at.x + dx;
      const y = at.y + dy;
      if (!inBounds(f, x, y) || f.tiles[y * f.width + x] !== Tile.Floor) continue;
      // Never right in front of a door: a doorway has to be somewhere a crawler can stop.
      if (CARDINALS.some(([cx, cy]) => DOOR[tileAt(f, x + cx, y + cy)])) continue;
      f.tiles[y * f.width + x] = Tile.Ice;
    }
  }
}

// ---------------------------------------------------------------- time

/**
 * Let the floor's own time go by: `ms` of it. Exploring, that is real time;
 * in a fight it is ROUND_MS at the end of each round.
 */
export function advanceTheme(host: Host, ms: number, round = false): void {
  const s = host.state;
  const th = s.floor.theme;
  const alive = () => host.state.mode !== 'dead' && host.state.floor.theme === th;

  if ((th.ticketMs ?? 0) > 0) {
    th.ticketMs = Math.max(0, th.ticketMs! - ms);
    if (th.ticketMs === 0) say(s, 'ticketCalled', 'Now serving: you. Your number has been called, and everybody is looking at you again.', 'hurt');
  }
  stepTide(host, ms, round);
  if (!alive()) return;
  if (th.valves && th.valves.length > 0) stepValves(host, ms);
  if (!alive()) return;

  th.tickMs = (th.tickMs ?? 0) + ms;
  while (th.tickMs >= SLOW_TICK_MS) {
    th.tickMs -= SLOW_TICK_MS;
    slowTick(host);
    if (!alive()) return;
  }

  if (round) return;
  // Conveyors shunt everything on them along, a tile at a time.
  th.beltMs = (th.beltMs ?? 0) + ms;
  while (th.beltMs >= BELT_MS) {
    th.beltMs -= BELT_MS;
    for (const a of Object.values(s.actors)) {
      if (CONVEYOR_DIR[tileAt(s.floor, a.pos.x, a.pos.y)]) carry(host, a);
      if (!alive() || host.state.mode !== 'explore') return;
    }
  }
}
