import type { GameState } from './types';

/**
 * Save format. Bump SAVE_VERSION whenever GameState changes shape and add a
 * migration from the previous version, so old saves keep loading.
 *
 * v1: M0 prototype (placeholder floors).
 * v2: M1 (generated floors with fog of war, doors, keys, pickups, collapse).
 * v3: M2 (mobs, combat state, run statistics).
 * v4: M3 (items and equipment on actors, boxes, achievements, narrator memory, safe rooms).
 * v5: M4 (the show: viewers, hype, fan requests, sponsors, mutators, shops, the intermission).
 */
export const SAVE_VERSION = 7;
const SAVE_FORMAT = 'the-crawl-save';

interface SaveEnvelope {
  format: typeof SAVE_FORMAT;
  version: number;
  state: unknown;
}

/** A migration takes the state as saved at version N and returns it at N + 1. */
export type Migration = (state: any) => any;

/** Keyed by the version being migrated FROM. */
export const MIGRATIONS: Record<number, Migration> = {
  1: () => {
    // v1 only ever existed as developer saves of the placeholder floor.
    throw new Error('Saves from the M0 prototype cannot be loaded.');
  },
  2: () => {
    // v2 had nothing living on its floors, and was also only ever a developer save.
    throw new Error('Saves from before combat was added cannot be loaded.');
  },
  3: () => {
    // v3 crawlers had no gear, and the floors had no loot. Developer saves only.
    throw new Error('Saves from before items were added cannot be loaded.');
  },
  4: () => {
    // v4 had no audience, no shops and no sponsors. Developer saves only: nothing autosaved before v5.
    throw new Error('Saves from before the show was added cannot be loaded.');
  },
  5: (state) => {
    // v6 added the build: attributes, skills, perks, abilities, species and class, scrap and recipes.
    for (const a of Object.values(state.actors ?? {}) as any[]) {
      a.attrs ??= { might: 5, finesse: 5, wits: 5, grit: 5, swagger: 5 };
      a.attrPoints ??= 0;
      a.skills ??= {};
      a.perks ??= [];
      a.perkPicks ??= 0;
      a.perkOffer ??= null;
      a.abilities ??= [];
      a.species ??= null;
      a.cls ??= null;
      a.clsLevel ??= 0;
      a.fight ??= {};
      a.redirectTo ??= null;
      a.mimic ??= null;
    }
    state.party.scrap ??= 0;
    state.party.recipes ??= ['stim_patch', 'molotov_mocktail', 'battery_pack'];
    state.clock.breakMs ??= 0;
    state.telemetry ??= {};
    state.buildNotices ??= [];
    if (state.intermission) state.intermission.rebrand ??= null;
    for (const room of state.floor?.rooms ?? []) if (room.shop) room.shop.freebies ??= 0;
    return state;
  },
  6: (state) => {
    // v7 added theme rules, elites and bosses, and what a run inherits and leaves behind.
    // A floor already in play keeps going without its theme's furniture; the next one has it.
    if (state.floor) state.floor.theme ??= {};
    state.legacy ??= { kit: 'standard', estateFrom: null, locked: [] };
    state.stats.bosses ??= 0;
    state.stats.floorBosses ??= 0;
    state.stats.elites ??= 0;
    state.stats.peakFollowers ??= state.party?.followers ?? 0;
    state.stats.floors ??= Math.max(0, (state.floor?.depth ?? 1) - 1);
    return state;
  },
};

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Typed arrays are not JSON, so they are packed on the way out and unpacked on the way in.
function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Uint8Array) return { $u8: toBase64(value) };
  if (value instanceof Uint16Array) {
    return { $u16: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
  }
  return value;
}

function reviver(_key: string, value: unknown): unknown {
  if (value && typeof value === 'object') {
    const packed = value as { $u8?: unknown; $u16?: unknown };
    if (typeof packed.$u8 === 'string') return fromBase64(packed.$u8);
    if (typeof packed.$u16 === 'string') return new Uint16Array(fromBase64(packed.$u16).buffer);
  }
  return value;
}

export function serialize(state: GameState): string {
  const envelope: SaveEnvelope = { format: SAVE_FORMAT, version: SAVE_VERSION, state };
  return JSON.stringify(envelope, replacer);
}

export function deserialize(
  text: string,
  migrations: Record<number, Migration> = MIGRATIONS,
  targetVersion: number = SAVE_VERSION,
): GameState {
  let envelope: SaveEnvelope;
  try {
    envelope = JSON.parse(text, reviver) as SaveEnvelope;
  } catch {
    throw new Error('Save is not valid JSON.');
  }
  if (!envelope || envelope.format !== SAVE_FORMAT || typeof envelope.version !== 'number') {
    throw new Error('Not a save file for The Crawl.');
  }
  if (envelope.version > targetVersion) {
    throw new Error(
      `Save is from a newer version of the game (save v${envelope.version}, game v${targetVersion}).`,
    );
  }
  let state = envelope.state as any;
  for (let v = envelope.version; v < targetVersion; v++) {
    const migrate = migrations[v];
    if (!migrate) throw new Error(`No migration from save version ${v}.`);
    state = migrate(state);
  }
  state.version = targetVersion;
  return state as GameState;
}
