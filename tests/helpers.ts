import type { GameEvent } from '../src/core/events';
import { refreshFov, type Game } from '../src/core/game';
import { NEVER_COLLAPSES, TICK_MS } from '../src/core/rules';
import { Tile } from '../src/core/tiles';
import { leaderOf, type Actor, type Behavior, type FloorState, type ItemInstance, type Tier, type Vec2 } from '../src/core/types';
import { computeCollapseField } from '../src/sim/collapse';
import { makeItem } from '../src/sim/loot';

export function run(game: Game, ms: number): void {
  for (let t = 0; t < ms; t += TICK_MS) game.tick(TICK_MS);
}

export function record(game: Game): GameEvent[] {
  const events: GameEvent[] = [];
  game.events.onAny((e) => events.push(e));
  return events;
}

/**
 * Build a floor from a picture. Legend:
 *   # wall   . floor   > stairwell   + closed door   / open door
 *   @ the leader (on floor)   R G B Y locked door needing that colour of key
 *   r g b y a key of that colour (on floor)   $ credits (on floor)
 *   % clutter   ! stim patch (on floor)   S floor of a safe room
 */
export function floorFromArt(rows: string[], depth = 1): { floor: FloorState; start: Vec2 } {
  const height = rows.length;
  const width = rows[0]!.length;
  const tiles = new Uint8Array(width * height);
  const floor: FloorState = {
    depth,
    themeId: 'intake',
    themeName: 'Test Floor',
    width,
    height,
    tiles,
    visible: new Uint8Array(width * height),
    explored: new Uint8Array(width * height),
    entry: { x: 0, y: 0 },
    stairs: [],
    rooms: [],
    districts: [],
    locks: {},
    pickups: [],
    collapseDist: new Uint16Array(width * height),
    collapseMax: 0,
    collapseLimit: NEVER_COLLAPSES,
    genAttempts: 1,
    theme: {},
  };
  const keyNames: Record<string, string> = { r: 'red', g: 'green', b: 'blue', y: 'yellow' };
  let start: Vec2 = { x: 1, y: 1 };
  const safe: Vec2[] = [];
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error(`row ${y} has the wrong length`);
    [...row].forEach((ch, x) => {
      const i = y * width + x;
      const pos = { x, y };
      if (ch === '#') tiles[i] = Tile.Wall;
      else if (ch === '.') tiles[i] = Tile.Floor;
      else if (ch === '>') {
        tiles[i] = Tile.StairsDown;
        floor.stairs.push(pos);
      } else if (ch === '+') tiles[i] = Tile.DoorClosed;
      else if (ch === '/') tiles[i] = Tile.DoorOpen;
      else if (ch === '@') {
        tiles[i] = Tile.Floor;
        start = pos;
      } else if (ch === '%') tiles[i] = Tile.Clutter;
      else if (ch === 'S') {
        tiles[i] = Tile.Floor;
        safe.push(pos);
      }
      else if (ch === '!') {
        tiles[i] = Tile.Floor;
        floor.pickups.push({ id: floor.pickups.length, pos, kind: 'item', item: makeItem(900_000 + i, 'stim_patch', 'stock', depth) });
      } else if (ch === '$') {
        tiles[i] = Tile.Floor;
        floor.pickups.push({ id: floor.pickups.length, pos, kind: 'credits', amount: 10 });
      } else if (keyNames[ch]) {
        tiles[i] = Tile.Floor;
        floor.pickups.push({ id: floor.pickups.length, pos, kind: 'key', keyId: keyNames[ch]! });
      } else if (keyNames[ch.toLowerCase()]) {
        tiles[i] = Tile.DoorLocked;
        floor.locks[i] = keyNames[ch.toLowerCase()]!;
      } else throw new Error(`unknown map character "${ch}"`);
    });
  });
  floor.entry = start;
  if (safe.length > 0) {
    // The S tiles are taken to be one rectangular room.
    const xs = safe.map((p) => p.x);
    const ys = safe.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    floor.rooms.push({ id: 0, x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1, kind: 'safe', district: 0 });
  }
  const field = computeCollapseField(tiles, width, height, floor.stairs);
  floor.collapseDist = field.dist;
  floor.collapseMax = field.max;
  return { floor, start };
}

/** Swap the game's floor for a hand-drawn one and put the leader on its @. */
export function useArt(game: Game, rows: string[]): void {
  const { floor, start } = floorFromArt(rows, game.state.floor.depth);
  const s = game.state;
  s.floor = floor;
  s.party.keyRing = [];
  // The generated floor's residents do not come along.
  for (const id of Object.keys(s.actors)) {
    if (!s.party.members.includes(id)) delete s.actors[id];
  }
  s.combat = null;
  s.mode = 'explore';
  s.clock.pausedBy = [];
  s.inSafeRoom = false;
  const a = leaderOf(s);
  a.pos = { ...start };
  a.path = null;
  a.moveIntent = null;
  a.queuedStep = null;
  refreshFov(s);
}

/** Take the stairwell the leader is standing on, and go straight through the intermission to the next floor. */
export function descend(game: Game): void {
  game.dispatch({ type: 'Descend', actorId: game.state.party.leader });
  finishRebrand(game);
  if (game.state.mode === 'intermission') game.dispatch({ type: 'Continue' });
}

/** If the intermission is the Rebrand, take the first species and the first class on offer. */
export function finishRebrand(game: Game): void {
  const rb = game.state.intermission?.rebrand;
  if (!rb) return;
  if (!rb.pickedSpecies) game.dispatch({ type: 'ChooseSpecies', speciesId: rb.species[0]!.id });
  if (!rb.pickedClass) game.dispatch({ type: 'ChooseClass', classId: rb.classes[0]!.id });
}

/** Put an item straight into the leader's bag and return it. */
export function give(game: Game, defId: string, tier?: Tier, affixes: string[] = []): ItemInstance {
  const before = new Set(leaderOf(game.state).inventory.map((it) => it.uid));
  const had = leaderOf(game.state).inventory.find((it) => it.defId === defId);
  game.dispatch({ type: 'DevGiveItem', defId, tier, affixes });
  const bag = leaderOf(game.state).inventory;
  const item = bag.find((it) => !before.has(it.uid)) ?? (had && bag.includes(had) ? had : undefined);
  if (!item) throw new Error(`could not give ${defId}`);
  return item;
}

/** Give an item and put it on. */
export function wear(game: Game, defId: string, tier?: Tier, affixes: string[] = []): ItemInstance {
  const item = give(game, defId, tier, affixes);
  game.dispatch({ type: 'EquipItem', actorId: game.state.party.leader, uid: item.uid });
  return item;
}

/** Put a mob on the current floor and return it. */
export function spawn(game: Game, defId: string, x: number, y: number, behavior: Behavior = 'guard'): Actor {
  const before = new Set(Object.keys(game.state.actors));
  game.dispatch({ type: 'DevSpawnMob', defId, x, y, behavior });
  const id = Object.keys(game.state.actors).find((k) => !before.has(k));
  if (!id) throw new Error(`could not spawn ${defId} at ${x},${y}`);
  return game.state.actors[id]!;
}

/** Tick until it is the leader's turn in a fight, or the fight is over. */
export function untilPartyTurn(game: Game, maxMs = 60_000): void {
  for (let t = 0; t < maxMs; t += TICK_MS) {
    const s = game.state;
    if (s.mode !== 'combat' || !s.combat) return;
    if (s.combat.active === s.party.leader && !s.combat.path) return;
    game.tick(TICK_MS);
  }
  throw new Error('the party never got its turn');
}

/** End the leader's turn and let everyone else take theirs. */
export function passTurn(game: Game): void {
  game.dispatch({ type: 'EndTurn', actorId: game.state.party.leader });
  untilPartyTurn(game);
}

/** One big open room, for measuring movement exactly. */
export function openArena(game: Game, width = 60, height = 20): void {
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    if (y === 0 || y === height - 1) rows.push('#'.repeat(width));
    else rows.push('#' + '.'.repeat(width - 2) + '#');
  }
  const row = [...rows[2]!];
  row[2] = '@';
  rows[2] = row.join('');
  useArt(game, rows);
}
