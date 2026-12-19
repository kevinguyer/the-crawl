import { computed, signal } from '@preact/signals';
import type { UnlockDef } from '../content/unlocks';
import type { MemorialEntry } from '../core/events';
import type { Box, EstateSpec, ItemInstance, Vec2 } from '../core/types';
import { emptyProfile, type Profile } from '../systems/profile';

/** UI-only state. Nothing in here affects the simulation. */

export type PanelId =
  | 'inventory'
  | 'character'
  | 'abilities'
  | 'boxes'
  | 'keyring'
  | 'achievements'
  | 'map'
  | 'feed'
  | 'services'
  | 'rival'
  | 'companion'
  | 'vote'
  | 'log'
  | 'memorial'
  | 'options'
  | 'help';

/** Bumped whenever the game emits an event, so HUD components re-read game state. */
export const gameVersion = signal(0);
export const activePanel = signal<PanelId | null>(null);
/** The other crawler the party is talking to: an id in content/rivals.ts. */
export const encounter = signal<string | null>(null);
/** The stray the party has walked into: its actor id. */
export const strayMet = signal<string | null>(null);
export const consoleOpen = signal(false);
export const hoverTile = signal<Vec2 | null>(null);
/** The pause menu is up: the clock is stopped and the map is hidden. */
export const paused = signal(false);
/**
 * An ad break: the player stopped the show with the map still up, to read or to think.
 * It ends by itself the moment they do anything (see main.tsx).
 */
export const adBreak = signal(false);
/**
 * Why nothing is moving, if nothing is. The floor clock, the audience and every mob wait while
 * the pause menu is up, while any panel is open (so loot and the log can be read), and during
 * an ad break. None of it touches the simulation: the loop simply does not tick.
 */
export const worldStopped = computed<'pause' | 'panel' | 'break' | null>(() =>
  paused.value ? 'pause' : activePanel.value ? 'panel' : adBreak.value ? 'break' : null,
);
/** Look mode: a cursor moved by the keyboard, standing in for the mouse. */
export const lookCursor = signal<Vec2 | null>(null);

export interface LogEntry {
  id: number;
  kind: 'system' | 'narrator' | 'alert' | 'combat' | 'good' | 'hurt' | 'loot' | 'trophy';
  text: string;
}

export const logEntries = signal<LogEntry[]>([]);

/** A thrown item, or an ability, waiting for the player to click a tile. */
export interface Aim {
  /** The item being thrown, or -1 for an ability. */
  uid: number;
  /** The ability being aimed, if it is one. */
  ability?: string;
  /** Abilities that only work on something hostile. */
  needsEnemy?: boolean;
  name: string;
  range: number;
  radius: number;
}
export const aiming = signal<Aim | null>(null);

/** A box that has just been opened, for the Boxes panel to show off. */
export interface BoxReveal {
  id: number;
  box: Box;
  items: ItemInstance[];
  credits: number;
  /** What BARKER had to say about it, if anything. */
  comment: string | null;
}
export const boxReveals = signal<BoxReveal[]>([]);

/** BARKER's big lines, waiting their turn to go up over the map. */
export interface Banner {
  id: number;
  text: string;
}
export const banners = signal<Banner[]>([]);

/** One thing the audience did, for The Feed. */
export interface FeedEntry {
  id: number;
  kind: 'up' | 'down' | 'fan' | 'sponsor' | 'vote' | 'rival';
  text: string;
}
export const feedEntries = signal<FeedEntry[]>([]);

/** The last change in the viewer count, shown next to it for a moment. */
export interface ViewerTick {
  id: number;
  delta: number;
  reason: string;
}
export const viewerTick = signal<ViewerTick | null>(null);

/** Lifetime record across runs. Loaded from the browser at start-up. */
export const profile = signal<Profile>(emptyProfile());

/** The title screen sits over everything else, and the game waits while it is up. */
/** 'splash' is the front door, shown on arriving with no run to pick up; PLAY NOW goes on to the title. */
export const screen = signal<'splash' | 'title' | 'game'>('game');
/** Where PLAY NOW leads: the title screen, or straight back into a run that was picked up. */
export const splashNext = signal<'title' | 'game'>('title');

/** How the run that has just ended came out, for the death screen and the title screen. */
export interface RunEnd {
  outcome: 'died' | 'finished';
  fame: number;
  parts: { label: string; value: number }[];
  estate: EstateSpec;
  memorial: MemorialEntry;
}
export const runEnd = signal<RunEnd | null>(null);

/** Whatever the run that has just ended unlocked. */
export const freshUnlocks = signal<UnlockDef[]>([]);

/** A boss walking on, or changing its mind about how the fight is going. */
export interface BossCard {
  id: number;
  name: string;
  title: string;
  tier: 'district' | 'floor';
  phase: boolean;
}
export const bossCard = signal<BossCard | null>(null);

/** Things only the app shell can do: it owns the browser's storage. */
export interface AppActions {
  startRun(kit: string, seed?: string): void;
  /** Give up on the run in progress and go back to the title screen. */
  abandon(): void;
  exportBackup(): void;
  /** Null if the text is a backup that can be imported, or what is wrong with it. */
  checkBackup(text: string): string | null;
  importBackup(text: string): Promise<void>;
}
export const appActions = signal<AppActions | null>(null);

/**
 * Which edge of the map BARKER's banner sits on. The bottom, unless that is where the crawler or
 * something it can see is standing and the top is clearer: then it gets out of the way.
 */
export const bannerEdge = signal<'bottom' | 'top'>('bottom');
