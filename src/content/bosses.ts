import { registerProperName } from '../core/names';
import type { DamageType, StatusId } from '../core/types';
import { registerMob, type MobDef } from './mobs';

/**
 * Bosses (docs/PRD.md section 5.12). Every theme has two district bosses, one
 * of which turns up somewhere on the floor, and one floor boss, which from
 * floor 2 stands on the nearest stairwell. A floor boss has two phases and
 * leans on its theme's signature rule. Killing either kind is optional, and
 * pays a Boss Box and a crowd.
 *
 * A boss is a mob with more written on it: the numbers here are for floor 1
 * and scale with depth like any other.
 */

/** Something a boss does at the start of its turn, every so many of its turns. */
export type BossMove =
  /** Calls in help from its theme's roster. */
  | { kind: 'summon'; mob: string; count: number; every: number }
  /** The Overgrowth: breathes out spore clouds near the party. */
  | { kind: 'spores'; count: number; every: number }
  /** Coldchain: ices the floor around whoever it is fighting. */
  | { kind: 'freeze'; radius: number; every: number }
  /** The Boiler Cathedral: puts pressure into every valve on the floor. */
  | { kind: 'pressure'; ms: number; every: number };

/**
 * Something that happens once, when the boss is first seen or changes phase:
 * 'lights' floods its arena with stage lights, 'ticket' tears up the party's
 * queue ticket, 'tide' brings the water in and holds it, 'aggro' brings the
 * street.
 */
export type BossCue = 'lights' | 'ticket' | 'tide' | 'aggro';

export interface BossInfo {
  tier: 'district' | 'floor';
  /** The line under its name on the title card. */
  title: string;
  /** An elite rule it has built in (content/elites.ts). */
  trait?: string;
  moves?: BossMove[];
  onReveal?: BossCue[];
  /** Mobs placed with it: [id, how many]. */
  escorts?: [string, number];
  /** What changes at half hit points. Floor bosses only. */
  phase2?: {
    name: string;
    /** What the log says when it happens. */
    text: string;
    /** Share of its hit points it gets back. */
    heal?: number;
    ap?: number;
    /** Multiplies its damage. */
    damage?: number;
    cues?: BossCue[];
    /** Replaces its moves. */
    moves?: BossMove[];
  };
}

export interface BossDef extends MobDef {
  boss: BossInfo;
}

interface BossSpec {
  id: string;
  name: string;
  glyph: string;
  color: string;
  attack: [string, string];
  damageType?: DamageType;
  status?: [StatusId, number, number];
  /** Over 1 makes it a ranged attacker. */
  range?: number;
  slam: [string, DamageType?];
  resist?: Partial<Record<DamageType, number>>;
  armor?: number;
  desc: string;
  boss: BossInfo;
}

function build(theme: string, spec: BossSpec): BossDef {
  const floor = spec.boss.tier === 'floor';
  const damageType = spec.damageType ?? 'physical';
  const ranged = (spec.range ?? 1) > 1;
  const def: BossDef = {
    id: spec.id,
    name: spec.name,
    glyph: spec.glyph,
    color: spec.color,
    theme,
    role: 'boss',
    cost: 0,
    hp: floor ? 95 : 45,
    ap: floor ? 7 : 6,
    dodge: 5,
    armor: spec.armor ?? (floor ? 2 : 1),
    initiative: floor ? 6 : 5,
    perception: floor ? 8 : 7,
    speed: 2.5,
    xp: floor ? 150 : 60,
    attack: {
      id: `${spec.id}.attack`,
      name: spec.attack[0],
      verb: spec.attack[1],
      kind: ranged ? 'ranged' : 'melee',
      range: spec.range ?? 1,
      apCost: 3,
      accuracy: 80,
      damage: floor ? [6, 10] : [4, 7],
      damageType,
    },
    slam: { name: spec.slam[0], damage: floor ? [14, 20] : [9, 14], damageType: spec.slam[1] ?? damageType },
    desc: spec.desc,
    boss: spec.boss,
  };
  if (spec.resist) def.resist = spec.resist;
  if (spec.status) def.attack.status = { id: spec.status[0], chance: spec.status[1], turns: spec.status[2] };
  return def;
}

const ROSTER: Record<string, BossSpec[]> = {
  intake: [
    {
      id: 'deputy_pell', name: 'Deputy Under-Supervisor Pell', glyph: 'P', color: '#b8c4e0',
      attack: ['Formal Warning', 'formally warns'], status: ['weakened', 0.3, 2], slam: ['Performance Review'],
      desc: 'Middle management, in the sense that there is a great deal of management and you are in the middle of it.',
      boss: { tier: 'district', title: 'Has Not Approved This', trait: 'tenured', escorts: ['disgruntled_clerk', 2] },
    },
    {
      id: 'snack_tyrant', name: 'The Snack Tyrant', glyph: 'V', color: '#e05a6a',
      attack: ['Dispense', 'dispenses a can into'], range: 5, slam: ['Tip Over'], armor: 3,
      desc: 'A vending machine that took the money and kept the snack once too often, and liked it.',
      boss: { tier: 'district', title: 'Exact Change Only', trait: 'shielded', escorts: ['form_mite', 3] },
    },
    {
      id: 'the_registrar', name: 'The Registrar', glyph: 'R', color: '#e6dcc0',
      attack: ['Strike From The Record', 'strikes'], damageType: 'arcane', status: ['hexed', 0.3, 2], slam: ['Closing Time', 'arcane'],
      desc: 'Every crawler who came through Intake is in its ledger. It is looking forward to closing your file.',
      boss: {
        tier: 'floor', title: 'Your Number Is Up', escorts: ['notary', 1],
        moves: [{ kind: 'summon', mob: 'form_mite', count: 2, every: 3 }],
        phase2: {
          name: 'Closing Time', text: 'The Registrar slams the ledger shut. Every ticket on the floor is void, and the queue is coming.',
          ap: 2, cues: ['ticket'], moves: [{ kind: 'summon', mob: 'disgruntled_clerk', count: 1, every: 2 }],
        },
      },
    },
  ],
  overgrowth: [
    {
      id: 'head_gardener', name: 'The Head Gardener', glyph: 'G', color: '#a8d86a',
      attack: ['Prune', 'prunes'], status: ['bleed', 0.4, 3], slam: ['Hard Cut Back'], resist: { fire: 1.5 },
      desc: 'Shears the length of a canoe. Everything on this deck is growing how it was told to. You are not.',
      boss: { tier: 'district', title: 'Pruning Season', trait: 'method', escorts: ['creeper_vine', 3] },
    },
    {
      id: 'her_majesty', name: 'Her Majesty the Pollinator', glyph: 'Q', color: '#ffd84a',
      attack: ['Royal Sting', 'stings'], damageType: 'toxic', status: ['poisoned', 0.5, 4], range: 5, slam: ['Swarm Decree', 'toxic'],
      desc: 'A bee the size of a sofa. The hive has one opinion and she is having it.',
      boss: { tier: 'district', title: 'Long May She Sting', trait: 'overtime', escorts: ['pollinator', 2] },
    },
    {
      id: 'mother_culture', name: 'Mother Culture', glyph: 'M', color: '#d6a8ff',
      attack: ['Tendril', 'lashes'], damageType: 'toxic', status: ['poisoned', 0.4, 3], slam: ['Bloom', 'toxic'], resist: { fire: 1.6, toxic: 0.25 },
      desc: 'The fungus that won. It fills the room, it has filled the walls, and it would like to fill you.',
      boss: {
        tier: 'floor', title: 'Everything Here Is Her', escorts: ['spore_hound', 2],
        moves: [{ kind: 'spores', count: 1, every: 2 }],
        phase2: {
          name: 'Fruiting', text: 'Mother Culture splits open and fruits. The air goes green.',
          heal: 0.2, moves: [{ kind: 'spores', count: 2, every: 1 }],
        },
      },
    },
  ],
  backlot: [
    {
      id: 'leading_man', name: 'A Leading Man (Recast)', glyph: 'A', color: '#f2d6a0',
      attack: ['Stage Punch', 'punches'], slam: ['Big Third-Act Moment'],
      desc: 'The third man to play the part. The jaw is original. He does his own stunts and all of yours.',
      boss: { tier: 'district', title: 'Does His Own Stunts', trait: 'understudy', escorts: ['stunt_double', 1] },
    },
    {
      id: 'uncle_chuckles', name: 'Uncle Chuckles', glyph: 'U', color: '#ff8ad0',
      attack: ['Hug', 'hugs'], status: ['stunned', 0.15, 1], slam: ['Sing-Along'], armor: 2, resist: { shock: 1.5 },
      desc: "The animatronic host of a children's programme cancelled for reasons nobody will put in writing.",
      boss: { tier: 'district', title: 'Fully Animatronic, Mostly Functional', trait: 'volatile', escorts: ['unpaid_extra', 3] },
    },
    {
      id: 'the_showrunner', name: 'The Showrunner', glyph: 'S', color: '#ffe08a',
      attack: ['Notes', 'gives notes to'], damageType: 'arcane', status: ['weakened', 0.3, 2], range: 5, slam: ['Cut To Black', 'arcane'],
      desc: 'Has never yelled cut. Has no intention of starting with you.',
      boss: {
        tier: 'floor', title: 'Still Rolling', onReveal: ['lights'], escorts: ['boom_operator', 1],
        moves: [{ kind: 'summon', mob: 'unpaid_extra', count: 2, every: 3 }],
        phase2: {
          name: 'Reshoots', text: 'The Showrunner calls for reshoots. The scene resets, and the Showrunner with it.',
          heal: 0.25, damage: 1.25, moves: [{ kind: 'summon', mob: 'stunt_double', count: 1, every: 2 }],
        },
      },
    },
  ],
  coldchain: [
    {
      id: 'night_manager', name: 'Night Manager Oswin', glyph: 'O', color: '#bfe3f5',
      attack: ['Clipboard', 'clips'], damageType: 'cold', status: ['chilled', 0.35, 2], slam: ['All Hands Meeting', 'cold'],
      desc: 'It is always the night shift. He has been on it since before the ice.',
      boss: { tier: 'district', title: 'It Is Always Night Shift', trait: 'overtime', escorts: ['frostbitten_temp', 3] },
    },
    {
      id: 'the_cold_store', name: 'The Cold Store', glyph: 'C', color: '#e8f8ff',
      attack: ['Door Slam', 'slams a door on'], damageType: 'cold', status: ['chilled', 0.4, 2], slam: ['Deep Freeze', 'cold'], armor: 3, resist: { cold: 0.25, fire: 1.5 },
      desc: 'A walk-in freezer that walked out.',
      boss: { tier: 'district', title: 'Keep Frozen', trait: 'tenured', escorts: ['rime_skitter', 2] },
    },
    {
      id: 'the_dispatcher', name: 'The Dispatcher', glyph: 'D', color: '#74d8ff',
      attack: ['Routing Error', 'reroutes'], damageType: 'shock', status: ['stunned', 0.12, 1], range: 6, slam: ['Express Delivery', 'cold'], resist: { cold: 0.5 },
      desc: 'A crane, a console and nine thousand parcels that will never arrive. You have been scanned and you are late.',
      boss: {
        tier: 'floor', title: 'Out For Delivery', escorts: ['sorting_drone', 2],
        moves: [{ kind: 'freeze', radius: 1, every: 2 }],
        phase2: {
          name: 'Peak Season', text: 'The Dispatcher goes to peak season. Everything speeds up, and the floor freezes over.',
          ap: 2, moves: [{ kind: 'freeze', radius: 2, every: 1 }],
        },
      },
    },
  ],
  lowtide: [
    {
      id: 'the_harbourmaster', name: 'The Harbourmaster', glyph: 'H', color: '#8ad0c8',
      attack: ['Boathook', 'hooks'], status: ['bleed', 0.35, 3], slam: ['No Mooring'],
      desc: 'Oilskins, a boathook and a ledger of everything the sea owes him. You are down as flotsam.',
      boss: { tier: 'district', title: 'No Mooring', trait: 'tenured', escorts: ['boardwalk_gull', 3] },
    },
    {
      id: 'salty', name: 'Salty the Sea Lion', glyph: 'Y', color: '#ffd0a0',
      attack: ['Flipper', 'slaps'], slam: ['Have A Whale Of A Time'],
      desc: 'A mascot suit. Nobody has seen who is in it. It has been in the sun a long time.',
      boss: { tier: 'district', title: 'Fun For All The Family', trait: 'method', escorts: ['ticket_tout', 2] },
    },
    {
      id: 'the_house', name: 'The House', glyph: 'H', color: '#ff9ad8',
      attack: ['Payout', 'pays out on'], damageType: 'shock', range: 5, slam: ['Jackpot', 'shock'], resist: { shock: 0.5 },
      desc: 'Every machine in the arcade, grown together around something that came in on the tide. It always wins.',
      boss: {
        // Tuned in M7: it shot twice a turn, stunned, mended and bred gulls, and killed a quarter of everybody who met it.
        // The stun went (the eel still has one), one eel went, the gulls come slower and the mending is 4% a turn, not 6%.
        tier: 'floor', title: 'Always Wins', escorts: ['rust_eel', 1],
        moves: [{ kind: 'summon', mob: 'boardwalk_gull', count: 2, every: 4 }],
        phase2: {
          name: 'High Water', text: 'The House calls the tide in and holds it there. It mends while the water is up.',
          cues: ['tide'], damage: 1.2,
        },
      },
    },
  ],
  foreclosure: [
    {
      id: 'bailiff_morrow', name: 'Bailiff Morrow', glyph: 'B', color: '#d0b890',
      attack: ['Repossess', 'repossesses part of'], status: ['weakened', 0.35, 2], slam: ['Nine Tenths Of The Law'],
      desc: 'Here for the furniture. You are, legally, furniture.',
      boss: { tier: 'district', title: 'Possession Is Nine Tenths', trait: 'shielded', escorts: ['process_server', 2] },
    },
    {
      id: 'top_agent', name: 'Top-Selling Agent, Three Years Running', glyph: 'A', color: '#ffb0a0',
      attack: ['Hard Sell', 'closes on'], damageType: 'arcane', status: ['hexed', 0.35, 2], range: 4, slam: ['Open House', 'arcane'],
      desc: 'The teeth are real and there are too many of them. This property will not last.',
      boss: { tier: 'district', title: 'Motivated Seller', trait: 'sponsored', escorts: ['lawn_gnome', 3] },
    },
    {
      id: 'the_chairwoman', name: 'The Chairwoman', glyph: 'C', color: '#f0d8a8',
      attack: ['Motion Carried', 'carries a motion against'], damageType: 'arcane', status: ['hexed', 0.3, 2], range: 5, slam: ['Point Of Order', 'arcane'],
      desc: 'Chair of the Residents Association since before the houses. Every rule on the street is hers, and she can make more.',
      boss: {
        tier: 'floor', title: 'All In Favour', escorts: ['hoa_enforcer', 1],
        moves: [{ kind: 'summon', mob: 'lawn_gnome', count: 2, every: 3 }],
        phase2: {
          name: 'Emergency Meeting', text: 'The Chairwoman calls an emergency meeting. The whole street is on its way.',
          // Tuned in M7: the motion brings the three nearest neighbours, not the whole street (which on floor 5 was a dozen).
          ap: 1, cues: ['aggro'], moves: [{ kind: 'summon', mob: 'process_server', count: 1, every: 3 }],
        },
      },
    },
  ],
  boiler: [
    {
      id: 'the_bellringer', name: 'The Bellringer', glyph: 'R', color: '#e8c890',
      attack: ['Clapper', 'tolls'], status: ['stunned', 0.2, 1], slam: ['Vespers'], resist: { fire: 0.5 },
      desc: 'Swings a bell clapper the size of a man. The bell went into the furnace years ago. He did not notice.',
      boss: { tier: 'district', title: 'Vespers', trait: 'overtime', escorts: ['soot_acolyte', 3] },
    },
    {
      id: 'saint_clinker', name: 'Saint Clinker', glyph: 'K', color: '#ff9a5a',
      attack: ['Ash Blessing', 'blesses'], damageType: 'fire', status: ['burning', 0.45, 3], range: 4, slam: ['Martyrdom', 'fire'], resist: { fire: 0.25, cold: 1.5 },
      desc: 'Patron of burst pipes. What is left of him glows, and wishes you the same.',
      boss: { tier: 'district', title: 'Patron Of Burst Pipes', trait: 'volatile', escorts: ['cinder_rat', 2] },
    },
    {
      id: 'stoker_pontiff', name: 'The Stoker Pontiff', glyph: 'P', color: '#ffb84a',
      attack: ['Crozier', 'brands'], damageType: 'fire', status: ['burning', 0.35, 2], slam: ['Full Head Of Steam', 'fire'], armor: 6, resist: { fire: 0.5, cold: 1.3 },
      desc: 'Head of the church of the Boiler, in vestments of riveted plate. Nothing gets through that plate except steam.',
      boss: {
        tier: 'floor', title: 'The Pressure Is A Sacrament', escorts: ['valve_deacon', 2],
        moves: [{ kind: 'pressure', ms: 15_000, every: 2 }],
        phase2: {
          name: 'Full Head Of Steam', text: 'The Stoker Pontiff opens every stopcock in the cathedral. The valves start to scream.',
          ap: 2, moves: [{ kind: 'pressure', ms: 25_000, every: 1 }],
        },
      },
    },
  ],
};

export const BOSSES: BossDef[] = Object.entries(ROSTER).flatMap(([theme, specs]) => specs.map((spec) => build(theme, spec)));

for (const def of BOSSES) {
  registerMob(def);
  registerProperName(def.name);
}

const BY_ID = new Map(BOSSES.map((b) => [b.id, b]));

export function bossDef(id: string | null | undefined): BossDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}

export function districtBosses(themeId: string): BossDef[] {
  return BOSSES.filter((b) => b.theme === themeId && b.boss.tier === 'district');
}

export function floorBoss(themeId: string): BossDef | undefined {
  return BOSSES.find((b) => b.theme === themeId && b.boss.tier === 'floor');
}
