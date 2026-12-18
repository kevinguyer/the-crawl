export const Tile = {
  Void: 0,
  Floor: 1,
  Wall: 2,
  StairsDown: 3,
  DoorClosed: 4,
  DoorOpen: 5,
  DoorLocked: 6,
  /** Fell away during liquidation. Nothing to stand on, nothing to see. */
  Collapsed: 7,
  /** Junk on the floor. Cannot be walked through, can be seen and shot over: cover. */
  Clutter: 8,
  /** Foreclosure Row: somebody's grass. Walking on it may be against the rules. */
  Lawn: 9,
  /** The Overgrowth: undergrowth. It burns. */
  Vegetation: 10,
  /** Something is on fire here, for now. */
  Fire: 11,
  /** Coldchain: ice. Whatever steps on it keeps going. */
  Ice: 12,
  /** Coldchain: conveyor belts. They carry whatever stands on them. */
  ConveyorN: 13,
  ConveyorE: 14,
  ConveyorS: 15,
  ConveyorW: 16,
  /** Low Tide: ground the water covers and uncovers. */
  TideLow: 17,
  TideHigh: 18,
  /** The Boiler Cathedral: a steam valve. Walk into it to vent it. */
  Valve: 19,
  /** Intake & Processing: a take-a-number dispenser. Walk into it to take one. */
  Dispenser: 20,
  /** Backlot: floor under the stage lights. */
  Stage: 21,
} as const;

export type TileId = (typeof Tile)[keyof typeof Tile];

export interface TileDef {
  id: TileId;
  name: string;
  glyph: string;
  /** Can be stood on right now. Closed and locked doors are not walkable until opened. */
  walkable: boolean;
  /** Blocks line of sight. */
  opaque: boolean;
  door: boolean;
  desc: string;
}

const DEFS: TileDef[] = [
  { id: Tile.Void, name: 'Nothing', glyph: ' ', walkable: false, opaque: true, door: false, desc: 'There is nothing here.' },
  { id: Tile.Floor, name: 'Floor', glyph: '·', walkable: true, opaque: false, door: false, desc: 'Floor. You can stand on it. For now.' },
  { id: Tile.Wall, name: 'Wall', glyph: '#', walkable: false, opaque: true, door: false, desc: 'A wall. It is in your way on purpose.' },
  { id: Tile.StairsDown, name: 'Stairwell', glyph: '>', walkable: true, opaque: false, door: false, desc: 'A stairwell down. The only thing on this floor you actually need.' },
  { id: Tile.DoorClosed, name: 'Door', glyph: '+', walkable: false, opaque: true, door: true, desc: 'A closed door. Walk into it to open it.' },
  { id: Tile.DoorOpen, name: 'Open door', glyph: '/', walkable: true, opaque: false, door: true, desc: 'An open door.' },
  { id: Tile.DoorLocked, name: 'Locked door', glyph: '+', walkable: false, opaque: true, door: true, desc: 'A locked door. It wants a matching key.' },
  { id: Tile.Collapsed, name: 'Collapsed floor', glyph: ' ', walkable: false, opaque: false, door: false, desc: 'This part of the floor is gone.' },
  { id: Tile.Clutter, name: 'Clutter', glyph: '%', walkable: false, opaque: false, door: false, desc: 'A heap of junk. In the way, but good to hide behind: anything shooting across it is less likely to hit.' },
  { id: Tile.Lawn, name: 'Lawn', glyph: '"', walkable: true, opaque: false, door: false, desc: 'A lawn, trimmed to regulation height. Check the house rules before you walk on it.' },
  { id: Tile.Vegetation, name: 'Undergrowth', glyph: '"', walkable: true, opaque: false, door: false, desc: 'Undergrowth. Fire damage dealt to anything standing in it sets it alight, and the fire spreads.' },
  { id: Tile.Fire, name: 'Fire', glyph: '^', walkable: true, opaque: false, door: false, desc: 'Fire. Anything standing in it burns. It spreads through undergrowth and goes out on its own.' },
  { id: Tile.Ice, name: 'Ice', glyph: '_', walkable: true, opaque: false, door: false, desc: 'Ice. Step onto it and you keep sliding the same way until something stops you.' },
  { id: Tile.ConveyorN, name: 'Conveyor', glyph: '↑', walkable: true, opaque: false, door: false, desc: 'A conveyor belt running north. It carries whatever stands on it, in a fight or out of one.' },
  { id: Tile.ConveyorE, name: 'Conveyor', glyph: '→', walkable: true, opaque: false, door: false, desc: 'A conveyor belt running east. It carries whatever stands on it, in a fight or out of one.' },
  { id: Tile.ConveyorS, name: 'Conveyor', glyph: '↓', walkable: true, opaque: false, door: false, desc: 'A conveyor belt running south. It carries whatever stands on it, in a fight or out of one.' },
  { id: Tile.ConveyorW, name: 'Conveyor', glyph: '←', walkable: true, opaque: false, door: false, desc: 'A conveyor belt running west. It carries whatever stands on it, in a fight or out of one.' },
  { id: Tile.TideLow, name: 'Wet sand', glyph: ',', walkable: true, opaque: false, door: false, desc: 'Wet sand. The tide covers this when it comes in, and anything standing here is washed out.' },
  { id: Tile.TideHigh, name: 'Water', glyph: '~', walkable: false, opaque: false, door: false, desc: 'Water. Too deep to cross until the tide goes out again.' },
  { id: Tile.Valve, name: 'Steam valve', glyph: '▶', walkable: false, opaque: false, door: false, desc: 'A steam valve. Walk into it to vent it: steam scalds everything in a line. Left alone long enough, it bursts.' },
  { id: Tile.Dispenser, name: 'Ticket dispenser', glyph: '№', walkable: false, opaque: false, door: false, desc: 'A take-a-number dispenser. Walk into it to take a ticket: the staff ignore anyone waiting their turn.' },
  { id: Tile.Stage, name: 'Stage', glyph: '·', walkable: true, opaque: false, door: false, desc: 'Floor under the stage lights. Twice the viewers for anything done here, and nowhere to hide: sneaking does nothing.' },
];

/** Which way each conveyor tile carries things. */
export const CONVEYOR_DIR: Record<number, [number, number]> = {
  [Tile.ConveyorN]: [0, -1],
  [Tile.ConveyorE]: [1, 0],
  [Tile.ConveyorS]: [0, 1],
  [Tile.ConveyorW]: [-1, 0],
};

export const TILE_DEFS: Record<number, TileDef> = Object.fromEntries(DEFS.map((d) => [d.id, d]));

/** Lookup tables by tile id, for inner loops. */
export const WALKABLE: boolean[] = DEFS.map((d) => d.walkable);
export const OPAQUE: boolean[] = DEFS.map((d) => d.opaque);
export const DOOR: boolean[] = DEFS.map((d) => d.door);

export function tileDef(id: number): TileDef {
  return TILE_DEFS[id] ?? TILE_DEFS[Tile.Void]!;
}
