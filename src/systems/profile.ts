import { lockedIds, UNLOCKS, type Lifetime, type UnlockDef } from '../content/unlocks';
import type { MemorialEntry } from '../core/events';
import type { Game } from '../core/game';
import type { EstateSpec, RunLegacy } from '../core/types';

/**
 * What is remembered between runs (docs/PRD.md section 5.14): the lifetime
 * tally that unlocks are checked against, the Estate Box waiting for the next
 * crawler, and the Memorial Wall.
 */
export interface Profile extends Lifetime {
  version: 1;
  last: { name: string; cause: string; depth: number } | null;
  /** How many crawlers each cause of death has claimed. */
  causes: Record<string, number>;
  /** What the last crawler left, until somebody collects it. */
  estate: EstateSpec | null;
  /** The newest first. */
  memorial: MemorialEntry[];
  /** Unlocks earned since the last backup was exported: browsers lose things. */
  sinceBackup: number;
}

export const MEMORIAL_LIMIT = 50;

export function emptyProfile(): Profile {
  return {
    version: 1,
    runs: 0,
    deaths: 0,
    completions: 0,
    bestDepth: 0,
    bosses: 0,
    floorBosses: 0,
    bestFollowers: 0,
    bestFame: 0,
    last: null,
    causes: {},
    achievements: {},
    estate: null,
    memorial: [],
    sinceBackup: 0,
  };
}

/** Read a stored profile, falling back to an empty one if it is missing or unreadable. */
export function parseProfile(text: string | undefined): Profile {
  if (!text) return emptyProfile();
  try {
    const raw = JSON.parse(text) as Partial<Profile>;
    if (raw.version !== 1) return emptyProfile();
    const p = { ...emptyProfile(), ...raw };
    if (!Array.isArray(p.memorial)) p.memorial = [];
    return p;
  } catch {
    return emptyProfile();
  }
}

/** What a new run is handed: the chosen kit, the last crawler's estate, and what is still locked. */
export function legacyFor(profile: Profile, kit: string): RunLegacy {
  return { kit, estate: profile.estate ?? undefined, locked: lockedIds(profile) };
}

export interface ProfileHooks {
  /** Called whenever the profile should be stored. */
  onChange(profile: Profile): void;
  /** Something new is on offer from the next run on. */
  onUnlock?(unlocks: UnlockDef[]): void;
  /** For the date on the Memorial Wall. */
  now?(): number;
}

/** Keep a profile up to date from game events. */
export function attachProfile(game: Game, profile: Profile, hooks: ProfileHooks): () => void {
  return game.events.onAny((e) => {
    const before = lockedIds(profile);
    switch (e.type) {
      case 'RunStarted':
        profile.runs++;
        // Collected. It is in the new crawler's hands now, not ours.
        if (e.estateFrom) profile.estate = null;
        break;
      case 'FloorEntered':
        if (e.depth <= profile.bestDepth) return;
        profile.bestDepth = e.depth;
        break;
      case 'CrawlerDied':
        profile.deaths++;
        profile.last = { name: e.name, cause: e.cause, depth: game.state.floor.depth };
        profile.causes[e.cause] = (profile.causes[e.cause] ?? 0) + 1;
        break;
      case 'RunCompleted':
        profile.completions++;
        break;
      case 'AchievementEarned':
        profile.achievements[e.id] = (profile.achievements[e.id] ?? 0) + 1;
        break;
      case 'BossKilled':
        profile.bosses++;
        if (e.tier === 'floor') profile.floorBosses++;
        break;
      case 'RunSummary':
        profile.bestFame = Math.max(profile.bestFame, e.fame);
        profile.bestFollowers = Math.max(profile.bestFollowers, e.memorial.followers);
        profile.estate = e.estate;
        profile.memorial = [{ ...e.memorial, at: hooks.now?.() }, ...profile.memorial].slice(0, MEMORIAL_LIMIT);
        break;
      default:
        return;
    }
    const after = new Set(lockedIds(profile));
    const fresh = UNLOCKS.filter((u) => before.includes(u.id) && !after.has(u.id));
    if (fresh.length > 0) profile.sinceBackup += fresh.length;
    hooks.onChange(profile);
    if (fresh.length > 0) hooks.onUnlock?.(fresh);
  });
}
