import { registerProperName } from '../core/names';
import type { DamageType, MobRole, StatusId } from '../core/types';

/**
 * Companions (docs/PRD.md section 5.17): something that follows a crawler about and fights beside
 * it. A stray turns up from floor 2; walk into it to take it on. It acts by itself in a fight, the
 * audience likes it more than they like the crawler, and its fans send boxes of their own.
 *
 * Stats are for floor 1 and scale with depth like a mob's. Everything here is original to The Crawl.
 */
export interface CompanionDef {
  id: string;
  /** What kind of thing it is. */
  kind: string;
  /** What the crawler ends up calling it. One is picked when it is adopted. */
  names: string[];
  glyph: string;
  color: string;
  role: Exclude<MobRole, 'boss'>;
  hp: number;
  ap: number;
  dodge: number;
  armor: number;
  initiative: number;
  speed: number;
  attack: { name: string; verb: string; range: number; apCost: number; accuracy: number; damage: [number, number]; damageType: DamageType; status?: { id: StatusId; chance: number; turns: number } };
  /** Hit points it gives the leader back at the start of each of its turns, per floor of depth. */
  mend?: number;
  blurb: string;
  /** What it is good for, in a line. */
  trick: string;
}

export const COMPANIONS: CompanionDef[] = [
  {
    id: 'lost_dog', kind: 'Lost Property Dog', names: ['Biscuit', 'Unclaimed', 'Deposit'], glyph: 'd', color: '#e3b27a', role: 'bruiser',
    hp: 46, ap: 6, dodge: 8, armor: 1, initiative: 6, speed: 4.4,
    attack: { name: 'Bite', verb: 'bites', range: 1, apCost: 3, accuracy: 80, damage: [4, 7], damageType: 'physical' },
    blurb: 'Handed in to lost property eleven floors ago. Nobody came. It has three legs, one ear and no doubts.',
    trick: 'Tough and close-up. Gets between you and whatever is coming.',
  },
  {
    id: 'vend_drone', kind: 'Decommissioned Vending Drone', names: ['Exact Change', 'B4', 'Sold Out'], glyph: 'v', color: '#8fd0ff', role: 'ranged',
    hp: 30, ap: 6, dodge: 14, armor: 0, initiative: 5, speed: 4.2,
    attack: { name: 'Dispensed Can', verb: 'dispenses a can at', range: 5, apCost: 3, accuracy: 74, damage: [4, 6], damageType: 'physical', status: { id: 'stunned', chance: 0.1, turns: 1 } },
    blurb: 'It still takes coins. It no longer gives anything back, except at speed, and at whatever you point at.',
    trick: 'Shoots from five tiles and keeps its distance. Now and then a can to the head stuns.',
  },
  {
    id: 'mail_ferret', kind: 'Mailroom Ferret', names: ['Second Class', 'Franking', 'Return to Sender'], glyph: 'f', color: '#d9c7f0', role: 'skirmisher',
    hp: 28, ap: 8, dodge: 26, armor: 0, initiative: 9, speed: 5,
    attack: { name: 'Paper Cut', verb: 'slices', range: 1, apCost: 3, accuracy: 84, damage: [3, 5], damageType: 'physical', status: { id: 'bleed', chance: 0.45, turns: 3 } },
    blurb: 'Lived in the internal mail for years. Knows every pipe in the building and has opinions about your ankles.',
    trick: 'Quick, hard to hit, in and out. What it cuts keeps bleeding.',
  },
  {
    id: 'support_fern', kind: 'Emotional Support Fern', names: ['Gerald', 'Moist', 'HR'], glyph: 'p', color: '#8fe08a', role: 'caster',
    hp: 34, ap: 5, dodge: 4, armor: 1, initiative: 3, speed: 4,
    attack: { name: 'Spore Puff', verb: 'puffs spores at', range: 4, apCost: 3, accuracy: 72, damage: [2, 4], damageType: 'toxic', status: { id: 'poisoned', chance: 0.35, turns: 3 } },
    mend: 3,
    blurb: 'A pot plant that walks. It was somebody\'s desk fern. It believes in you, which is more than can be said for anyone else here.',
    trick: 'Patches you up a little every turn of a fight, and poisons what it puffs at.',
  },
];

for (const c of COMPANIONS) for (const name of c.names) registerProperName(name);

const BY_ID = new Map(COMPANIONS.map((c) => [c.id, c]));

export function companionDef(id: string | undefined | null): CompanionDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/** Fans it needs for each box its fans send. Past the end: one more every FAN_STEP. */
export const PET_FAN_THRESHOLDS = [60, 160, 320, 540, 820];
export const PET_FAN_STEP = 340;
