/**
 * Lifetime unlocks (docs/PRD.md section 5.14): starting kits, species, classes
 * and sponsors that are not on offer until a player has done something across
 * all their runs. An unlock widens what can come up; it never makes a run
 * stronger by itself.
 *
 * An unlock's id is "<kind>:<id of the thing>". A run is told which ones are
 * still locked when it starts; with no list, nothing is.
 */

/** What is remembered across runs that an unlock can ask about. */
export interface Lifetime {
  runs: number;
  deaths: number;
  completions: number;
  bestDepth: number;
  /** Bosses of either kind, and floor bosses, killed across all runs. */
  bosses: number;
  floorBosses: number;
  /** The most followers and the most fame any one run has had. */
  bestFollowers: number;
  bestFame: number;
  /** How many runs each achievement has been earned in. */
  achievements: Record<string, number>;
}

export type UnlockKind = 'kit' | 'species' | 'class' | 'sponsor';

export interface UnlockDef {
  id: string;
  kind: UnlockKind;
  /** The id of the kit, species, class or sponsor. */
  target: string;
  /** What has to be done, as the player is told it. */
  how: string;
  test(p: Lifetime): boolean;
}

function unlock(kind: UnlockKind, target: string, how: string, test: (p: Lifetime) => boolean): UnlockDef {
  return { id: `${kind}:${target}`, kind, target, how, test };
}

export const UNLOCKS: UnlockDef[] = [
  unlock('kit', 'night_school', 'Reach floor 3.', (p) => p.bestDepth >= 3),
  unlock('kit', 'toolbox', 'Kill a boss.', (p) => p.bosses >= 1),
  unlock('kit', 'influencer', 'Have 1,000 followers in one run.', (p) => p.bestFollowers >= 1000),
  unlock('kit', 'hazard_pay', 'Die three times.', (p) => p.deaths >= 3),
  unlock('kit', 'light_fingers', 'Reach floor 5.', (p) => p.bestDepth >= 5),
  unlock('kit', 'old_money', 'Finish a run.', (p) => p.completions >= 1),
  unlock('species', 'lampmoth', 'Reach floor 4.', (p) => p.bestDepth >= 4),
  unlock('species', 'understudy', 'Kill a floor boss.', (p) => p.floorBosses >= 1),
  unlock('species', 'committee', 'Die five times.', (p) => p.deaths >= 5),
  unlock('class', 'stunt_double', 'Kill three bosses, over any number of runs.', (p) => p.bosses >= 3),
  unlock('class', 'hype_priest', 'Have 2,000 followers in one run.', (p) => p.bestFollowers >= 2000),
  unlock('class', 'scene_stealer', 'Score 1,500 fame in one run.', (p) => p.bestFame >= 1500),
  unlock('sponsor', 'organ', 'Leave two bodies behind.', (p) => p.deaths >= 2),
  unlock('sponsor', 'dermot', 'Earn 25 different achievements, over any number of runs.', (p) => Object.keys(p.achievements).length >= 25),
];

const BY_ID = new Map(UNLOCKS.map((u) => [u.id, u]));

export function unlockDef(id: string): UnlockDef | undefined {
  return BY_ID.get(id);
}

/** The ids of everything this player has not unlocked yet. */
export function lockedIds(p: Lifetime): string[] {
  return UNLOCKS.filter((u) => !u.test(p)).map((u) => u.id);
}

export function isLocked(locked: readonly string[], kind: UnlockKind, target: string): boolean {
  return locked.includes(`${kind}:${target}`);
}
