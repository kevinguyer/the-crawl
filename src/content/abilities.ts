import type { DamageType, StatusId, Tier } from '../core/types';

/**
 * Everything a crawler can do besides hit things and use items: spells
 * (docs/PRD.md section 5.7), gadget functions (5.6) and class abilities (5.13).
 * They all run on the same small set of effects, in src/sim/abilities.ts.
 *
 * Numbers here are base values. Power grows with Wits, skill, spell level and
 * so on; see `abilityPower`.
 */

export type School = 'pyre' | 'rime' | 'hex' | 'bodge';
export type AbilityKind = 'spell' | 'gadget' | 'class' | 'perk';

export interface StatusRider {
  id: StatusId;
  turns: number;
  /** Chance from 0 to 1. Left out means always. */
  chance?: number;
}

export type Effect =
  | {
      type: 'damage';
      damage: [number, number];
      damageType: DamageType;
      status?: StatusRider;
      /** Share of the damage done that heals the user. */
      drain?: number;
      /** Extra damage for each status effect already on the target. */
      perStatus?: number;
      /** Multiplied against a target suffering this status. */
      vs?: { status: StatusId; mult: number };
      /** A target below this share of its hit points simply dies. */
      execute?: number;
      /** Jumps to this many more enemies near the first. */
      chain?: number;
    }
  | { type: 'status'; id: StatusId; turns: number; chance?: number; self?: boolean }
  | { type: 'heal'; amount?: number; pct?: number; cure?: StatusId[] | 'all' }
  /** Move the user to the target tile. */
  | { type: 'blink' }
  /** Swap places with the target. */
  | { type: 'swap' }
  /** Knock the target away (or, with negative tiles, drag it closer). Hitting something on the way hurts. */
  | { type: 'push'; tiles: number; slam: [number, number] }
  | { type: 'unlock' }
  /** The target attacks whatever of its own side is nearest. */
  | { type: 'turncoat' }
  | { type: 'luckyDip' }
  | { type: 'mana'; amount: number }
  | { type: 'charge'; amount: number }
  | { type: 'ap'; amount: number; full?: boolean }
  | { type: 'scan'; radius: number }
  | { type: 'clockBreak'; ms: number }
  /** The next hit on the user lands on the target instead. */
  | { type: 'redirect' }
  /** Leave the fight, if nothing hostile is adjacent. */
  | { type: 'escape' }
  /** The user's next attack this turn cannot miss and does double damage. */
  | { type: 'sureHit' }
  | { type: 'hype'; amount: number };

export interface AbilityDef {
  id: string;
  name: string;
  kind: AbilityKind;
  school?: School;
  /** Spells: how rare the tome is. */
  tier?: Tier;
  /** Action points in a fight. */
  ap: number;
  mana?: number;
  charge?: number;
  scrap?: number;
  /** Share of current viewers it costs. */
  viewers?: number;
  /** Turns before it can be used again. */
  cooldown?: number;
  perFight?: boolean;
  perFloor?: boolean;
  combatOnly?: boolean;
  target: 'self' | 'enemy' | 'tile' | 'door';
  /** Tiles. 1 means it has to be adjacent. */
  range?: number;
  /** Everything hostile within this many tiles of the target is caught too. */
  radius?: number;
  /** The user is caught in its own area. */
  friendlyFire?: boolean;
  effects: Effect[];
  /** What it does, in plain words, at base power. */
  text: string;
  /** BARKER's opinion. */
  flavour: string;
  /** Spells: what changes at spell level 3. */
  upgrade?: { text: string; range?: number; radius?: number; mana?: number; ap?: number; turns?: number; power?: number };
}

export const SCHOOL_NAMES: Record<School, string> = { pyre: 'Pyre', rime: 'Rime', hex: 'Hex', bodge: 'Bodge' };
export const SCHOOL_COLORS: Record<School, string> = { pyre: '#ff8a2b', rime: '#74b8de', hex: '#b47aff', bodge: '#e6d36b' };

/** Spells level with use: this many casts takes a spell from a level to the next. Level 5 is the top. */
export const SPELL_LEVEL_MAX = 5;
export function castsToNext(level: number): number {
  return 4 * level;
}
/** Share of extra power per spell level past the first. */
export const SPELL_LEVEL_POWER = 0.12;

const burn = (turns: number, chance?: number): StatusRider => ({ id: 'burning', turns, chance });
const chill = (turns: number, chance?: number): StatusRider => ({ id: 'chilled', turns, chance });
const stun = (turns: number, chance?: number): StatusRider => ({ id: 'stunned', turns, chance });

export const SPELLS: AbilityDef[] = [
  // ------------------------------------------------------------ Pyre: fire and force
  {
    id: 'flick', name: 'Flick', kind: 'spell', school: 'pyre', tier: 'select', ap: 2, mana: 3, target: 'enemy', range: 6,
    effects: [{ type: 'damage', damage: [6, 10], damageType: 'fire', status: burn(2, 0.25) }],
    text: '6-10 fire damage to one target. 25% to set it burning.',
    flavour: 'A little fire, from the finger. Every wizard starts by flipping somebody off.',
    upgrade: { text: 'Costs 1 Mana less.', mana: -1 },
  },
  {
    id: 'hot_take', name: 'Hot Take', kind: 'spell', school: 'pyre', tier: 'select', ap: 3, mana: 6, target: 'tile', range: 6, radius: 1, friendlyFire: true,
    effects: [{ type: 'damage', damage: [8, 13], damageType: 'fire', status: burn(2, 0.5) }],
    text: '8-13 fire damage to everything within 1 tile of where it lands, you included. 50% to set each on fire.',
    flavour: 'Loud, badly aimed and it burns everyone nearby. So: an opinion.',
    upgrade: { text: '25% more damage.', power: 0.25 },
  },
  {
    id: 'back_off', name: 'Back Off', kind: 'spell', school: 'pyre', tier: 'select', ap: 2, mana: 4, target: 'enemy', range: 4,
    effects: [{ type: 'damage', damage: [3, 6], damageType: 'physical' }, { type: 'push', tiles: 3, slam: [5, 9] }],
    text: '3-6 damage and the target is thrown 3 tiles. If it hits a wall or a friend, 5-9 more to whatever it hit and to it.',
    flavour: 'Personal space, enforced at about forty miles an hour.',
    upgrade: { text: '30% more damage.', power: 0.3 },
  },
  {
    id: 'burn_notice', name: 'Burn Notice', kind: 'spell', school: 'pyre', tier: 'select', ap: 3, mana: 7, target: 'tile', range: 6, radius: 2,
    effects: [{ type: 'damage', damage: [2, 4], damageType: 'fire', status: burn(4) }],
    text: 'Sets everything hostile within 2 tiles of where it lands on fire for 4 turns. 2-4 fire damage up front.',
    flavour: 'You are all fired. Then you are all on fire. HR will be in touch with the ashes.',
    upgrade: { text: 'Burning lasts 1 turn longer.', turns: 1 },
  },
  {
    id: 'backdraft', name: 'Backdraft', kind: 'spell', school: 'pyre', tier: 'select', ap: 3, mana: 6, target: 'self', radius: 2,
    effects: [{ type: 'damage', damage: [8, 12], damageType: 'fire' }],
    text: '8-12 fire damage to everything hostile within 2 tiles of you.',
    flavour: 'For when you are surrounded, which with your footwork is always.',
    upgrade: { text: 'Reaches 1 tile further.', radius: 1 },
  },
  {
    id: 'final_notice', name: 'Final Notice', kind: 'spell', school: 'pyre', tier: 'prime', ap: 4, mana: 11, target: 'enemy', range: 7,
    effects: [{ type: 'damage', damage: [20, 30], damageType: 'fire', status: burn(3) }],
    text: '20-30 fire damage to one target, and it burns for 3 turns.',
    flavour: 'One target. All of the fire. We have had complaints about the smell and we do not care.',
    upgrade: { text: 'Costs 3 Mana less.', mana: -3 },
  },
  // ------------------------------------------------------------ Rime: cold and control
  {
    id: 'cold_shoulder', name: 'Cold Shoulder', kind: 'spell', school: 'rime', tier: 'select', ap: 2, mana: 3, target: 'enemy', range: 6,
    effects: [{ type: 'damage', damage: [4, 7], damageType: 'cold', status: chill(2) }],
    text: '4-7 cold damage, and the target is chilled for 2 turns (2 fewer action points).',
    flavour: 'You ignore it so hard its joints seize. My ex could do this without magic.',
    upgrade: { text: 'The chill lasts 1 turn longer.', turns: 1 },
  },
  {
    id: 'brain_freeze', name: 'Brain Freeze', kind: 'spell', school: 'rime', tier: 'select', ap: 2, mana: 5, target: 'enemy', range: 5,
    effects: [{ type: 'damage', damage: [2, 4], damageType: 'cold', status: stun(1, 0.75) }],
    text: '2-4 cold damage. 75% to stun the target: it loses its next turn.',
    flavour: 'Works on anything with a brain. So you, personally, are immune.',
    upgrade: { text: 'Reaches 2 tiles further.', range: 2 },
  },
  {
    id: 'cold_snap', name: 'Cold Snap', kind: 'spell', school: 'rime', tier: 'select', ap: 3, mana: 7, target: 'tile', range: 6, radius: 2,
    effects: [{ type: 'damage', damage: [4, 6], damageType: 'cold', status: chill(3) }],
    text: '4-6 cold damage to everything hostile within 2 tiles of where it lands, and all of it is chilled for 3 turns.',
    flavour: 'The whole room slows down. Finally, a fight at your speed.',
    upgrade: { text: 'Reaches 1 tile further.', radius: 1 },
  },
  {
    id: 'frostbite', name: 'Frostbite', kind: 'spell', school: 'rime', tier: 'select', ap: 3, mana: 6, target: 'enemy', range: 6,
    effects: [{ type: 'damage', damage: [9, 14], damageType: 'cold', vs: { status: 'chilled', mult: 2 } }],
    text: '9-14 cold damage. Double against anything already chilled.',
    flavour: 'First the fingers go, then the hope. The fingers snap off quite cleanly.',
    upgrade: { text: '25% more damage.', power: 0.25 },
  },
  {
    id: 'on_ice', name: 'On Ice', kind: 'spell', school: 'rime', tier: 'select', ap: 2, mana: 5, target: 'self',
    effects: [{ type: 'status', id: 'warded', turns: 3, self: true }, { type: 'heal', amount: 0, cure: ['burning'] }],
    text: 'A shell of ice: you take 40% less damage for 3 turns. Puts you out if you are on fire.',
    flavour: 'You, but refrigerated. Keeps longer. Still goes off eventually.',
    upgrade: { text: 'Lasts 1 turn longer.', turns: 1 },
  },
  {
    id: 'permafrost', name: 'Permafrost', kind: 'spell', school: 'rime', tier: 'prime', ap: 4, mana: 11, target: 'enemy', range: 5, radius: 1,
    effects: [{ type: 'damage', damage: [5, 8], damageType: 'cold', status: stun(1) }],
    text: '5-8 cold damage to the target and everything hostile next to it. All of them are stunned.',
    flavour: 'Everybody freeze. No, literally. That one was not a figure of speech.',
    upgrade: { text: 'Costs 3 Mana less.', mana: -3 },
  },
  // ------------------------------------------------------------ Hex: curses and other people's problems
  {
    id: 'evil_eye', name: 'Evil Eye', kind: 'spell', school: 'hex', tier: 'select', ap: 2, mana: 3, target: 'enemy', range: 7,
    effects: [{ type: 'damage', damage: [3, 5], damageType: 'arcane', status: { id: 'hexed', turns: 3 } }],
    text: '3-5 arcane damage, and the target is hexed for 3 turns (20% less likely to hit).',
    flavour: 'You look at it funny. It works because your face is a medical event.',
    upgrade: { text: 'The hex lasts 1 turn longer.', turns: 1 },
  },
  {
    id: 'service_charge', name: 'Service Charge', kind: 'spell', school: 'hex', tier: 'select', ap: 3, mana: 5, target: 'enemy', range: 5,
    effects: [{ type: 'damage', damage: [6, 10], damageType: 'arcane', drain: 1 }],
    text: '6-10 arcane damage. You are healed by what it does.',
    flavour: 'You take a little off the top. The top is where they keep the blood.',
    upgrade: { text: '25% more damage.', power: 0.25 },
  },
  {
    id: 'stage_fright', name: 'Stage Fright', kind: 'spell', school: 'hex', tier: 'select', ap: 2, mana: 5, target: 'enemy', range: 6,
    effects: [{ type: 'status', id: 'feared', turns: 2 }],
    text: 'The target is terrified for 2 turns: it backs away and will not attack.',
    flavour: 'It remembers it is on camera and pisses itself. We get the close-up.',
    upgrade: { text: 'Catches everything hostile next to the target too.', radius: 1 },
  },
  {
    id: 'bad_review', name: 'Bad Review', kind: 'spell', school: 'hex', tier: 'select', ap: 2, mana: 4, target: 'enemy', range: 7,
    effects: [{ type: 'status', id: 'marked', turns: 3 }],
    text: 'The target is marked for 3 turns: it takes 30% more damage from everything.',
    flavour: 'One star. "Would kill again." The algorithm does the rest.',
    upgrade: { text: 'The mark lasts 1 turn longer.', turns: 1 },
  },
  {
    id: 'small_claims', name: 'Small Claims', kind: 'spell', school: 'hex', tier: 'select', ap: 3, mana: 6, target: 'tile', range: 6, radius: 1,
    effects: [{ type: 'status', id: 'weakened', turns: 3 }],
    text: 'Everything hostile within 1 tile of where it lands is weakened for 3 turns: it does 40% less damage.',
    flavour: 'Tie them up in paperwork until their arms get tired.',
    upgrade: { text: 'Reaches 1 tile further.', radius: 1 },
  },
  {
    id: 'compound_interest', name: 'Compound Interest', kind: 'spell', school: 'hex', tier: 'prime', ap: 3, mana: 10, target: 'enemy', range: 6,
    effects: [{ type: 'damage', damage: [8, 12], damageType: 'arcane', perStatus: 6 }],
    text: '8-12 arcane damage, plus 6 for every status effect on the target.',
    flavour: 'Everything wrong with it gets worse at once. Like turning forty.',
    upgrade: { text: 'Costs 3 Mana less.', mana: -3 },
  },
  // ------------------------------------------------------------ Bodge: utility and nonsense
  {
    id: 'skip_ahead', name: 'Skip Ahead', kind: 'spell', school: 'bodge', tier: 'select', ap: 1, mana: 4, target: 'tile', range: 6,
    effects: [{ type: 'blink' }],
    text: 'You are on an empty tile you can see, up to 6 away. No walking involved.',
    flavour: 'We cut the boring bit where you walk. If only we could do it for your whole life.',
    upgrade: { text: 'Reaches 2 tiles further.', range: 2 },
  },
  {
    id: 'trading_places', name: 'Trading Places', kind: 'spell', school: 'bodge', tier: 'select', ap: 1, mana: 4, target: 'enemy', range: 7,
    effects: [{ type: 'swap' }],
    text: 'You and the target swap places.',
    flavour: 'It stands where you stood. Whatever was about to happen to you is its problem now.',
    upgrade: { text: 'Costs 2 Mana less.', mana: -2 },
  },
  {
    id: 'jiggle_the_handle', name: 'Jiggle the Handle', kind: 'spell', school: 'bodge', tier: 'select', ap: 2, mana: 6, target: 'door', range: 1,
    effects: [{ type: 'unlock' }],
    text: 'A locked door next to you opens. No key needed.',
    flavour: 'Not so much a spell as a firm word with the lock. It works on doors and nothing else, do not ask.',
    upgrade: { text: 'Costs 2 Mana less.', mana: -2 },
  },
  {
    id: 'office_politics', name: 'Office Politics', kind: 'spell', school: 'bodge', tier: 'select', ap: 2, mana: 5, target: 'enemy', range: 6,
    effects: [{ type: 'turncoat' }],
    text: 'The target at once attacks whichever of its friends is nearest to it.',
    flavour: 'You whisper what Gary said about it. Gary is the one standing next to it.',
    upgrade: { text: 'Costs 2 Mana less.', mana: -2 },
  },
  {
    id: 'lucky_dip', name: 'Lucky Dip', kind: 'spell', school: 'bodge', tier: 'select', ap: 2, mana: 4, target: 'enemy', range: 6,
    effects: [{ type: 'luckyDip' }],
    text: 'One of: 12-20 arcane damage to the target; the target stunned for 2 turns; you healed 20; or it goes off in your hand for 8.',
    flavour: 'Even I do not know what it does. The writers are on strike and frankly it shows.',
    upgrade: { text: '25% stronger, whatever it turns out to be.', power: 0.25 },
  },
  {
    id: 'shrinkage', name: 'Shrinkage', kind: 'spell', school: 'bodge', tier: 'prime', ap: 3, mana: 9, target: 'enemy', range: 6, radius: 1,
    effects: [{ type: 'status', id: 'weakened', turns: 3 }, { type: 'status', id: 'chilled', turns: 2 }],
    text: 'The target and everything hostile next to it get smaller: weakened for 3 turns and chilled for 2.',
    flavour: 'It was cold in here. That is what they all say.',
    upgrade: { text: 'Both last 1 turn longer.', turns: 1 },
  },
];

export const GADGET_ABILITIES: AbilityDef[] = [
  {
    id: 'shock_baton', name: 'Shock Baton', kind: 'gadget', ap: 2, charge: 1, target: 'enemy', range: 1,
    effects: [{ type: 'damage', damage: [8, 12], damageType: 'shock', status: stun(1, 0.6) }],
    text: '8-12 shock damage to something next to you. 60% to stun it.',
    flavour: 'Crowd control, in the sense that the crowd fucking loves it.',
  },
  {
    id: 'rivet_driver', name: 'Rivet Driver', kind: 'gadget', ap: 2, charge: 1, target: 'enemy', range: 7,
    effects: [{ type: 'damage', damage: [10, 15], damageType: 'physical', status: { id: 'bleed', turns: 3, chance: 0.6 } }],
    text: '10-15 damage at up to 7 tiles. 60% to leave it bleeding.',
    flavour: 'Fastens steel to steel. Also fastens whatever is standing in between.',
  },
  {
    id: 'arc_welder', name: 'Arc Welder', kind: 'gadget', ap: 3, charge: 2, target: 'enemy', range: 5,
    effects: [{ type: 'damage', damage: [6, 9], damageType: 'shock', chain: 2 }],
    text: '6-9 shock damage, and it jumps to 2 more hostile things near the first.',
    flavour: 'Joins things together. Things, in this case, being three strangers and a lot of current.',
  },
  {
    id: 'grapnel', name: 'Grapnel', kind: 'gadget', ap: 1, charge: 1, target: 'tile', range: 7,
    effects: [{ type: 'blink' }],
    text: 'Pulls you to an empty tile you can see, up to 7 away.',
    flavour: 'Fire the hook, hold on, scream. The scream is optional but nobody has ever skipped it.',
  },
  {
    id: 'tow_hook', name: 'Tow Hook', kind: 'gadget', ap: 2, charge: 1, target: 'enemy', range: 6,
    effects: [{ type: 'push', tiles: -4, slam: [3, 5] }, { type: 'status', id: 'weakened', turns: 2 }],
    text: 'Drags the target up to 4 tiles toward you and leaves it weakened for 2 turns.',
    flavour: 'For when the thing you want to stab is all the way over there, being smug.',
  },
  {
    id: 'scanner_pulse', name: 'Scanner Pulse', kind: 'gadget', ap: 1, charge: 2, target: 'self',
    effects: [{ type: 'scan', radius: 16 }],
    text: 'Maps everything within 16 tiles and shows you what is living in it.',
    flavour: 'Ping. Now you know where everything that wants to eat you is. You are welcome, and sorry.',
  },
  {
    id: 'flashbulb_drone', name: 'Flashbulb Drone', kind: 'gadget', ap: 2, charge: 1, target: 'tile', range: 6, radius: 2,
    effects: [{ type: 'status', id: 'hexed', turns: 3 }],
    text: 'Everything hostile within 2 tiles of where it goes off is dazzled for 3 turns (20% less likely to hit).',
    flavour: 'It takes one photograph, of everything, at the brightness of a small sun. Great for the scrapbook.',
  },
  {
    id: 'defibrillator', name: 'Defibrillator', kind: 'gadget', ap: 2, charge: 2, target: 'self',
    effects: [{ type: 'heal', amount: 22, cure: ['stunned', 'chilled'] }],
    text: 'Restores 22 hit points and shakes off a chill.',
    flavour: 'Clear! You are not supposed to do it to yourself. You are not supposed to do most of what you do.',
  },
  {
    id: 'riot_screen', name: 'Riot Screen', kind: 'gadget', ap: 1, charge: 1, target: 'self',
    effects: [{ type: 'status', id: 'warded', turns: 2, self: true }],
    text: 'A screen of hard light: you take 40% less damage for 2 turns.',
    flavour: 'Hard light. Like regular light, but with the confidence to stop a boot.',
  },
];

export const CLASS_ABILITIES: AbilityDef[] = [
  // Stunt Coordinator
  {
    id: 'hit_your_mark', name: 'Hit Your Mark', kind: 'class', ap: 2, cooldown: 2, target: 'enemy', range: 1,
    effects: [{ type: 'damage', damage: [5, 8], damageType: 'physical' }, { type: 'push', tiles: 3, slam: [8, 12] }],
    text: '5-8 damage to something next to you, and it is thrown 3 tiles. If it hits a wall or a friend, 8-12 more to both.',
    flavour: 'Everybody has a mark. Theirs is that wall, at speed.',
  },
  {
    id: 'pyro_cue', name: 'Pyro Cue', kind: 'class', ap: 3, cooldown: 4, target: 'tile', range: 5, radius: 1,
    effects: [{ type: 'damage', damage: [10, 14], damageType: 'fire', status: burn(2, 0.5) }],
    text: '10-14 fire damage to everything hostile within 1 tile of where you point. It was rigged in advance, so it misses you.',
    flavour: 'Somebody packed that floor with charges this morning. Somebody is very proud of themselves.',
  },
  {
    id: 'take_two', name: 'Take Two', kind: 'class', ap: 0, perFight: true, combatOnly: true, target: 'self',
    effects: [{ type: 'ap', amount: 0, full: true }],
    text: 'Once a fight: all of your action points back.',
    flavour: 'That one was shit. Reset. Go again. From the top, and try to look like you mean it.',
  },
  // Debt Collector
  {
    id: 'final_demand', name: 'Final Demand', kind: 'class', ap: 1, cooldown: 3, target: 'enemy', range: 6,
    effects: [{ type: 'status', id: 'marked', turns: 4 }],
    text: 'Mark a target for 4 turns: it takes 30% more damage, and a third of what you do to it heals you. If the mark runs out with it still alive, you take 6.',
    flavour: 'A letter arrives. Red ink. It owes, and you are the one they sent.',
  },
  {
    id: 'repossess', name: 'Repossess', kind: 'class', ap: 3, cooldown: 3, target: 'enemy', range: 1,
    effects: [{ type: 'damage', damage: [10, 14], damageType: 'physical', drain: 0.5 }],
    text: '10-14 damage to something next to you. Half of it comes back to you as hit points.',
    flavour: 'You take back what it owes. It owes blood. It always owes blood.',
  },
  {
    id: 'foreclosure', name: 'Foreclosure', kind: 'class', ap: 3, cooldown: 5, target: 'enemy', range: 6,
    effects: [{ type: 'damage', damage: [8, 12], damageType: 'arcane', vs: { status: 'marked', mult: 2 }, status: { id: 'bleed', turns: 3 } }],
    text: '8-12 arcane damage and bleeding for 3 turns. Double damage against anything marked.',
    flavour: 'The house is gone. The car is gone. Now we are down to organs.',
  },
  // Prop Master
  {
    id: 'improvise', name: 'Improvise', kind: 'class', ap: 2, cooldown: 2, target: 'enemy', range: 5,
    effects: [{ type: 'damage', damage: [8, 12], damageType: 'physical' }],
    text: '8-12 damage at up to 5 tiles, with whatever was lying nearest.',
    flavour: 'Is that a stapler? A shoe? A smaller monster? It does not matter. It is airborne.',
  },
  {
    id: 'breakaway_chair', name: 'Breakaway Chair', kind: 'class', ap: 2, cooldown: 3, target: 'enemy', range: 1,
    effects: [{ type: 'damage', damage: [9, 13], damageType: 'physical', status: stun(1, 0.6) }],
    text: '9-13 damage to something next to you. 60% to stun it.',
    flavour: 'Made to shatter on impact without hurting anyone. You got the other kind.',
  },
  {
    id: 'prop_cannon', name: 'Prop Cannon', kind: 'class', ap: 3, scrap: 5, target: 'tile', range: 6, radius: 1,
    effects: [{ type: 'damage', damage: [14, 20], damageType: 'physical' }],
    text: 'Costs 5 scrap. 14-20 damage to everything hostile within 1 tile of where it lands.',
    flavour: 'Five pounds of junk, one tube, a great deal of pressure. The same recipe as you.',
  },
  // Hype Priest
  {
    id: 'tithe', name: 'Tithe', kind: 'class', ap: 1, cooldown: 2, viewers: 0.05, target: 'self',
    effects: [{ type: 'mana', amount: 10 }],
    text: 'Costs 5% of your viewers. Restores 10 Mana.',
    flavour: 'Pass the plate. They give a little attention, you get a little power. It is basically a streaming service.',
  },
  {
    id: 'sermon', name: 'Sermon', kind: 'class', ap: 3, cooldown: 5, target: 'self', radius: 3,
    effects: [{ type: 'status', id: 'feared', turns: 1 }, { type: 'hype', amount: 0.5 }],
    text: 'Everything hostile within 3 tiles is terrified for a turn, and your hype goes up by half a point.',
    flavour: 'You tell them what is coming. In detail. With gestures. The front row moves back.',
  },
  {
    id: 'miracle', name: 'Miracle', kind: 'class', ap: 2, perFight: true, combatOnly: true, viewers: 0.1, target: 'self',
    effects: [{ type: 'heal', pct: 0.4, cure: 'all' }],
    text: 'Once a fight. Costs 10% of your viewers. Restores 40% of your hit points and clears every status effect.',
    flavour: 'It is a miracle. It is also a billing event. Read your terms.',
  },
  // Claims Adjuster
  {
    id: 'liability_transfer', name: 'Transfer of Liability', kind: 'class', ap: 1, cooldown: 3, target: 'enemy', range: 6,
    effects: [{ type: 'redirect' }],
    text: 'The next hit you take before your next turn lands on the target instead.',
    flavour: 'Sign here, here and here. Congratulations: that punch in the face now belongs to somebody else.',
  },
  {
    id: 'assessment', name: 'Assessment', kind: 'class', ap: 2, cooldown: 3, target: 'enemy', range: 6,
    effects: [{ type: 'status', id: 'hexed', turns: 3 }, { type: 'status', id: 'marked', turns: 3 }],
    text: 'The target is hexed and marked for 3 turns: 20% less likely to hit, and it takes 30% more damage.',
    flavour: 'You look it over with a clipboard. Nothing has ever made anything feel smaller.',
  },
  {
    id: 'write_off', name: 'Write-Off', kind: 'class', ap: 3, cooldown: 4, target: 'enemy', range: 5,
    effects: [{ type: 'damage', damage: [6, 9], damageType: 'arcane', execute: 0.3 }],
    text: '6-9 arcane damage. Anything already below 30% of its hit points is simply written off.',
    flavour: 'Not worth repairing. You stamp the form. It stops existing. I love paperwork.',
  },
  // Janitor
  {
    id: 'wet_floor', name: 'Wet Floor', kind: 'class', ap: 2, cooldown: 3, target: 'tile', range: 5, radius: 1,
    effects: [{ type: 'status', id: 'chilled', turns: 2 }, { type: 'status', id: 'stunned', turns: 1, chance: 0.3 }],
    text: 'Everything hostile within 1 tile of where it lands is slowed for 2 turns. 30% that it goes over and loses a turn.',
    flavour: 'There was a sign. Nobody ever reads the sign.',
  },
  {
    id: 'clean_up', name: 'Clean Up', kind: 'class', ap: 1, cooldown: 4, combatOnly: true, target: 'self',
    effects: [{ type: 'heal', amount: 12, cure: 'all' }],
    text: 'Clears every status effect on you and restores 12 hit points.',
    flavour: 'Blood, fire, poison, hex. You have got a spray for all of it and none of them are labelled.',
  },
  {
    id: 'industrial_strength', name: 'Industrial Strength', kind: 'class', ap: 3, cooldown: 5, target: 'self', radius: 2,
    effects: [{ type: 'damage', damage: [10, 15], damageType: 'toxic', status: { id: 'poisoned', turns: 3 } }],
    text: '10-15 toxic damage to everything hostile within 2 tiles of you, and it is all poisoned.',
    flavour: 'Do not mix the blue one with the yellow one. You have mixed the blue one with the yellow one.',
  },
  // Effects Supervisor
  {
    id: 'squib', name: 'Squib', kind: 'class', ap: 2, target: 'enemy', range: 6,
    effects: [{ type: 'damage', damage: [6, 9], damageType: 'fire' }],
    text: '6-9 fire damage at up to 6 tiles. Costs nothing but the action points.',
    flavour: 'A small bang taped to the target. On a real set it is fake blood. Here we save on the fake.',
  },
  {
    id: 'smoke_machine', name: 'Smoke Machine', kind: 'class', ap: 2, cooldown: 4, target: 'self', radius: 2,
    effects: [{ type: 'status', id: 'hexed', turns: 2 }],
    text: 'Everything hostile within 2 tiles of you is blinded for 2 turns (20% less likely to hit).',
    flavour: 'Atmosphere. Also nobody can see a damn thing, which for your face is a mercy.',
  },
  {
    id: 'grand_finale', name: 'Grand Finale', kind: 'class', ap: 4, perFight: true, target: 'tile', range: 6, radius: 2,
    effects: [{ type: 'damage', damage: [16, 24], damageType: 'fire', status: burn(2) }],
    text: 'Once a fight: 16-24 fire damage to everything hostile within 2 tiles of where you point, and all of it burns.',
    flavour: 'Every charge we have left, all at once. The insurance people have stopped taking my calls.',
  },
  // Gaffer
  {
    id: 'jump_start', name: 'Jump Start', kind: 'class', ap: 1, perFight: true, combatOnly: true, target: 'self',
    effects: [{ type: 'charge', amount: 2 }],
    text: 'Once a fight: 2 Charge back.',
    flavour: 'Lick the terminals. No, really. Trust me, I am a voice in the ceiling.',
  },
  {
    id: 'overload', name: 'Overload', kind: 'class', ap: 2, charge: 1, target: 'enemy', range: 5,
    effects: [{ type: 'damage', damage: [9, 13], damageType: 'shock', status: stun(1, 0.5) }],
    text: 'Costs 1 Charge. 9-13 shock damage at up to 5 tiles. 50% to stun.',
    flavour: 'Every fuse in the building, through one unlucky bastard.',
  },
  {
    id: 'rig_the_lights', name: 'Rig the Lights', kind: 'class', ap: 2, cooldown: 5, target: 'self', radius: 8,
    effects: [{ type: 'status', id: 'hexed', turns: 2 }],
    text: 'Everything hostile within 8 tiles is dazzled for 2 turns (20% less likely to hit).',
    flavour: 'Full beam, right in the eyes, the whole room. Lighting is a weapon. Ask any actor over fifty.',
  },
  // Scene Stealer
  {
    id: 'cheap_shot', name: 'Cheap Shot', kind: 'class', ap: 2, cooldown: 3, target: 'enemy', range: 1,
    effects: [{ type: 'damage', damage: [8, 12], damageType: 'physical', status: stun(1, 0.7) }],
    text: '8-12 damage to something next to you, somewhere soft. 70% to stun it.',
    flavour: 'Right in the plot. Everything has one. Some things have three.',
  },
  {
    id: 'quiet_on_set', name: 'Quiet on Set', kind: 'class', ap: 1, cooldown: 4, combatOnly: true, target: 'self',
    effects: [{ type: 'sureHit' }],
    text: 'Your next attack this turn cannot miss and does double damage.',
    flavour: 'Everybody shuts up. You line it up. For one second you look like you know what you are doing.',
  },
  {
    id: 'exit_stage_left', name: 'Exit, Stage Left', kind: 'class', ap: 2, perFloor: true, combatOnly: true, target: 'self',
    effects: [{ type: 'escape' }],
    text: 'Once a floor: leave the fight, as long as nothing hostile is right next to you.',
    flavour: 'You were never here. The audience saw you leave. The monsters did not. That is showbusiness.',
  },
  // Stunt Double
  {
    id: 'take_the_fall', name: 'Take the Fall', kind: 'class', ap: 1, cooldown: 4, target: 'self',
    effects: [{ type: 'status', id: 'warded', turns: 2, self: true }],
    text: 'Brace: you take 40% less damage for 2 turns.',
    flavour: 'Tuck, roll, and try to land on something that is not your neck. That is the entire job.',
  },
  {
    id: 'walk_it_off', name: 'Walk It Off', kind: 'class', ap: 2, cooldown: 5, combatOnly: true, target: 'self',
    effects: [{ type: 'heal', amount: 15, cure: ['bleed', 'poisoned', 'burning'] }],
    text: 'Restores 15 hit points and stops you bleeding, burning or being poisoned.',
    flavour: 'It is only a rib. You have loads. Get up.',
  },
  {
    id: 'crash_mat', name: 'Crash Mat', kind: 'class', ap: 3, cooldown: 4, target: 'self', radius: 1,
    effects: [{ type: 'damage', damage: [8, 12], damageType: 'physical' }, { type: 'push', tiles: 2, slam: [4, 6] }],
    text: '8-12 damage to everything hostile next to you, and all of it is thrown back 2 tiles.',
    flavour: 'You are the crash mat. You have decided that today, for once, it is somebody else.',
  },
];

export const PERK_ABILITIES: AbilityDef[] = [
  {
    id: 'union_break', name: 'Union Break', kind: 'perk', ap: 0, perFloor: true, target: 'self',
    effects: [{ type: 'clockBreak', ms: 60_000 }],
    text: 'Once a floor: the collapse timer stops for 60 seconds of exploring.',
    flavour: 'Fifteen minutes every four hours, it is in the contract. We rounded it down. A lot.',
  },
];

export const ABILITIES: AbilityDef[] = [...SPELLS, ...GADGET_ABILITIES, ...CLASS_ABILITIES, ...PERK_ABILITIES];

const BY_ID = new Map(ABILITIES.map((d) => [d.id, d]));

export function abilityDef(id: string | null | undefined): AbilityDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/** What an ability costs to use, in words. */
export function abilityCostText(def: AbilityDef, mana = def.mana, charge = def.charge): string {
  const parts: string[] = [`${def.ap} AP`];
  if (mana) parts.push(`${mana} Mana`);
  if (charge) parts.push(`${charge} Charge`);
  if (def.scrap) parts.push(`${def.scrap} scrap`);
  if (def.viewers) parts.push(`${Math.round(def.viewers * 100)}% of viewers`);
  if (def.cooldown) parts.push(`${def.cooldown}-turn cooldown`);
  if (def.perFight) parts.push('once a fight');
  if (def.perFloor) parts.push('once a floor');
  return parts.join(' · ');
}
