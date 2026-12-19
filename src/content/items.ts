import type { AttackDef, DamageType, EquipSlot, SkillId, StatusId, Tier } from '../core/types';
import { GADGET_ABILITIES, SCHOOL_NAMES, SPELLS } from './abilities';

/**
 * Item base types (docs/PRD.md section 5.8). An item on the map or in a bag is
 * an ItemInstance: one of these, plus a rarity, a level and some affixes.
 *
 * Everything here is original to The Crawl. Every item carries one line of
 * mechanical description (built from its numbers) and one line from BARKER.
 */

export type ItemKind = 'weapon' | 'offhand' | 'head' | 'body' | 'hands' | 'feet' | 'ring' | 'amulet' | 'pack' | 'trinket' | 'consumable';

/** Passive changes to whoever wears the item. Percentages are whole numbers. */
export interface Mods {
  hp?: number;
  armor?: number;
  dodge?: number;
  /** Percentage points on every attack. */
  accuracy?: number;
  /** Flat damage on every attack. */
  damage?: number;
  melee?: number;
  ranged?: number;
  ap?: number;
  /** Percent change to exploration speed. */
  speed?: number;
  initiative?: number;
  /** Tiles taken off the distance at which mobs notice you. */
  stealth?: number;
  /** Damage multipliers by type: under 1 resists. */
  resist?: Partial<Record<DamageType, number>>;
  // The rest only come from perks, species and classes.
  mana?: number;
  charge?: number;
  /** Extra bag slots. */
  bag?: number;
  /** Percent more viewers gained. */
  viewers?: number;
  /** Percent more experience. */
  xp?: number;
}

export type UseEffect =
  | { type: 'heal'; amount: number; cure?: StatusId[] }
  | { type: 'blast'; damage: [number, number]; damageType: DamageType; status?: { id: StatusId; turns: number } }
  | { type: 'ap'; amount: number }
  | { type: 'smoke' }
  | { type: 'clock'; ms: number }
  | { type: 'stairwell' }
  | { type: 'applause' }
  | { type: 'mana'; amount: number }
  | { type: 'charge'; amount: number }
  /** A tome: teaches a spell, by id in content/abilities.ts. */
  | { type: 'learn'; ability: string }
  /** Teaches a workbench recipe nobody in the party knows yet. */
  | { type: 'schematic' };

export interface UseDef {
  /** Action points it costs in a fight. */
  ap: number;
  /** Thrown items are aimed at a tile within `range`, and hit everything within `radius` of it. */
  target: 'self' | 'tile';
  range?: number;
  radius?: number;
  effect: UseEffect;
  /** Not used up. Works once per floor instead. */
  keeps?: boolean;
  /** What it does, for the item card. */
  text: string;
}

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  /** Weapons: the attack this replaces (the melee one or the ranged one, by its kind). */
  attack?: Omit<AttackDef, 'id' | 'sig'>;
  mods?: Mods;
  use?: UseDef;
  /** A rule-bending effect, by id in SIGNATURES. Signature items only turn up at `minTier` or better. */
  sig?: string;
  minTier?: Tier;
  /** Consumables always have the same rarity. */
  tier?: Tier;
  /** Once on, it stays on. */
  bound?: boolean;
  /** Works from the bag; has no slot. */
  carried?: boolean;
  /** A gadget: carrying it gives this ability, by id in content/abilities.ts. */
  ability?: string;
  /** How often it turns up next to its peers. Default 1. */
  weight?: number;
  /** Branded gear: only ever comes from this sponsor (content/sponsors.ts), never from ordinary loot. */
  sponsor?: string;
  /** BARKER's opinion. */
  flavour: string;
}

export const SLOT_NAMES: Record<EquipSlot, string> = {
  mainHand: 'Main hand',
  offHand: 'Off hand',
  head: 'Head',
  body: 'Body',
  hands: 'Hands',
  feet: 'Feet',
  ring1: 'Ring',
  ring2: 'Ring',
  amulet: 'Neck',
  back: 'Back',
};

export const KIND_NAMES: Record<ItemKind, string> = {
  weapon: 'Weapon',
  offhand: 'Off hand',
  head: 'Headwear',
  body: 'Body armour',
  hands: 'Gloves',
  feet: 'Footwear',
  ring: 'Ring',
  amulet: 'Neckwear',
  pack: 'Bag',
  trinket: 'Trinket',
  consumable: 'Consumable',
};

/** Map glyph for an item lying on the floor. */
export const KIND_GLYPHS: Record<ItemKind, string> = {
  weapon: ')',
  offhand: '[',
  head: '[',
  body: '[',
  hands: '[',
  feet: '[',
  ring: '=',
  amulet: '"',
  pack: '(',
  trinket: '*',
  consumable: '!',
};

export const TIER_NAMES: Record<Tier, string> = {
  scrap: 'Scrap',
  stock: 'Stock',
  select: 'Select',
  prime: 'Prime',
  marquee: 'Marquee',
  apex: 'Apex',
};

export const TIER_COLORS: Record<Tier, string> = {
  scrap: '#8a918c',
  stock: '#e6efe8',
  select: '#5fd16a',
  prime: '#5aa9ff',
  marquee: '#c58bff',
  apex: '#ffc93a',
};

/** The rule each signature effect bends, as shown on the item card. The rules themselves live in src/sim. */
export const SIGNATURES: Record<string, string> = {
  non_refundable: 'Cannot be unequipped or dropped. Ever.',
  severance: 'A kill with this refunds 2 action points.',
  exit_interview: 'Double damage against anything that has not had a turn yet in a fight you started.',
  liability_waiver: 'Telegraphed area attacks do nothing to you. Every other hit on you does 2 more.',
  the_intern: 'At the start of each of your turns: 1 in 4 you gain 2 action points, 1 in 4 you lose 1.',
  second_opinion: 'Every to-hit roll, yours and those against you, is made twice. A coin flip decides which counts.',
  understudy: 'Once: when you would die, swap places with the nearest mob. It dies. You do not. The mask is used up.',
  loud_shirt: 'Mobs notice you from 3 tiles further away, and sleepers wake at twice the distance.',
  hazard_pay: 'Your attacks do 2 more damage for each status effect you are suffering.',
  leaving_early: 'Move 30% faster while more than half the floor timer is left. Move 30% slower once it is not.',
  timeshare: 'Your first 2 steps each turn cost no action points.',
  participation: 'Whenever you miss, gain 1 action point next turn. Whenever you hit, lose 5 viewers.',
  golden_parachute: 'Once per floor, a blow that would kill you leaves you on 1 hit point instead. It costs every credit you have.',
  overtime: 'Each kill adds 5 seconds to the floor timer. Each hit you take removes 2.',
  collapse_insurance: 'If the floor collapses with you on it, you wake up on the next floor with 1 hit point and nothing else. Used up.',
  fine_print: 'Shop prices are 0 while you wear it. If you bought anything that way, the shop takes one of your items back at the next intermission. Any item. Its choice.',
  applause: 'Use, once per floor: everything within 14 tiles notices you and joins the fight. Gain viewers for each one.',
  kidney: 'At the start of each of your turns in a fight, restore 4 hit points.',
  blast_apron: 'Things you throw do you no harm.',
};

const A = (
  name: string,
  verb: string,
  kind: 'melee' | 'ranged',
  apCost: number,
  damage: [number, number],
  accuracy: number,
  extra: Partial<Omit<AttackDef, 'id'>> = {},
): Omit<AttackDef, 'id' | 'sig'> => ({
  name,
  verb,
  kind,
  range: kind === 'melee' ? 1 : 6,
  apCost,
  damage,
  accuracy,
  damageType: 'physical',
  ...extra,
});

const WEAPONS: ItemDef[] = [
  {
    id: 'chair_leg', name: 'Chair Leg', kind: 'weapon', weight: 2,
    attack: A('Chair Leg', 'whacks', 'melee', 3, [6, 9], 86),
    flavour: 'It used to be a quarter of a chair. Now it is all of your combat training.',
  },
  {
    id: 'box_cutter', name: 'Box Cutter', kind: 'weapon', weight: 2,
    attack: A('Box Cutter', 'slashes', 'melee', 2, [3, 6], 90, { status: { id: 'bleed', chance: 0.25, turns: 2 } }),
    flavour: 'Opens boxes. Opens throats. Mostly opens your own thumb.',
  },
  {
    id: 'letter_opener', name: 'Letter Opener', kind: 'weapon', weight: 2,
    attack: A('Letter Opener', 'stabs', 'melee', 2, [4, 6], 88),
    flavour: 'For when the correspondence is a spleen.',
  },
  {
    id: 'crowbar', name: 'Crowbar', kind: 'weapon', weight: 2,
    attack: A('Crowbar', 'clobbers', 'melee', 3, [7, 11], 84),
    flavour: 'The thinking crawler\'s solution to a door, a crate or a face.',
  },
  {
    id: 'skillet', name: 'Cast Iron Skillet', kind: 'weapon',
    attack: A('Cast Iron Skillet', 'pans', 'melee', 3, [6, 10], 86),
    mods: { armor: 1 },
    flavour: 'Seasoned for forty years. Mostly with skull.',
  },
  {
    id: 'rebar', name: 'Length of Rebar', kind: 'weapon',
    attack: A('Length of Rebar', 'brains', 'melee', 3, [7, 12], 80, { status: { id: 'stunned', chance: 0.12, turns: 1 } }),
    flavour: 'Structural. It is about to be structural to somebody\'s head.',
  },
  {
    id: 'mop', name: 'Industrial Mop', kind: 'weapon',
    attack: A('Industrial Mop', 'mops', 'melee', 3, [5, 9], 85, { range: 2 }),
    flavour: 'Reaches two tiles. Smells like every floor you have ever died on.',
  },
  {
    id: 'pool_cue', name: 'Pool Cue', kind: 'weapon',
    attack: A('Pool Cue', 'jabs', 'melee', 2, [3, 6], 84, { range: 2 }),
    flavour: 'Poke things from a coward\'s distance. I respect it. I do not respect you.',
  },
  {
    id: 'cattle_prod', name: 'Cattle Prod', kind: 'weapon',
    attack: A('Cattle Prod', 'zaps', 'melee', 3, [5, 8], 84, { damageType: 'shock', status: { id: 'stunned', chance: 0.18, turns: 1 } }),
    flavour: 'Persuasion, by the volt. Please do not test it on yourself. Again.',
  },
  {
    id: 'fire_extinguisher', name: 'Fire Extinguisher', kind: 'weapon',
    attack: A('Fire Extinguisher', 'frosts', 'melee', 3, [5, 9], 84, { damageType: 'cold', status: { id: 'chilled', chance: 0.35, turns: 2 } }),
    flavour: 'In case of emergency, cause a different emergency.',
  },
  {
    id: 'fire_axe', name: 'Fire Axe', kind: 'weapon',
    attack: A('Fire Axe', 'chops', 'melee', 4, [10, 16], 78),
    flavour: 'Break glass, take axe, break everything else.',
  },
  {
    id: 'sledgehammer', name: 'Sledgehammer', kind: 'weapon', weight: 0.7,
    attack: A('Sledgehammer', 'flattens', 'melee', 5, [14, 21], 72),
    flavour: 'Five action points of pure, stupid commitment. The audience adores a commitment.',
  },
  {
    id: 'slingshot', name: 'Slingshot', kind: 'weapon', weight: 2,
    attack: A('Slingshot', 'plinks', 'ranged', 2, [3, 5], 78),
    flavour: 'Confiscated from a child. The child was more dangerous with it.',
  },
  {
    id: 'pub_darts', name: 'Pub Darts', kind: 'weapon',
    attack: A('Pub Darts', 'darts', 'ranged', 2, [2, 5], 82, { range: 5, status: { id: 'poisoned', chance: 0.2, turns: 2 } }),
    flavour: 'Never washed. The poison is just what was already on them.',
  },
  {
    id: 'nail_gun', name: 'Nail Gun', kind: 'weapon', weight: 1.5,
    attack: A('Nail Gun', 'nails', 'ranged', 3, [5, 9], 74, { status: { id: 'bleed', chance: 0.15, turns: 2 } }),
    flavour: 'The safety is off. The safety was sold separately.',
  },
  {
    id: 'flare_pistol', name: 'Flare Pistol', kind: 'weapon',
    attack: A('Flare Pistol', 'flares', 'ranged', 4, [5, 8], 72, { range: 7, damageType: 'fire', status: { id: 'burning', chance: 0.45, turns: 2 } }),
    flavour: 'For signalling rescue. Nobody is coming, so signal something to death instead.',
  },
  {
    id: 'tshirt_cannon', name: 'T-Shirt Cannon', kind: 'weapon',
    attack: A('T-Shirt Cannon', 'merchandises', 'ranged', 4, [6, 10], 76, { range: 7, status: { id: 'stunned', chance: 0.15, turns: 1 } }),
    flavour: 'Official show merchandise, delivered at ninety miles an hour. One size hurts all.',
  },
  {
    id: 'tube_launcher', name: 'Pneumatic Tube Launcher', kind: 'weapon', weight: 0.7,
    attack: A('Pneumatic Tube Launcher', 'posts', 'ranged', 5, [10, 15], 70, { range: 8 }),
    flavour: 'Internal mail, externally applied. Please allow one turn for delivery.',
  },
  // --- Signature weapons ---
  {
    id: 'non_refundable_sword', name: 'Non-Refundable Sword', kind: 'weapon', sig: 'non_refundable', minTier: 'prime', bound: true,
    attack: A('Non-Refundable Sword', 'smites', 'melee', 4, [16, 24], 82),
    flavour: 'All sales final. All swings final. You read the receipt, right? Of course you did not.',
  },
  {
    id: 'severance_package', name: 'Severance Package', kind: 'weapon', sig: 'severance', minTier: 'select',
    attack: A('Severance Package', 'terminates', 'melee', 3, [7, 11], 84),
    flavour: 'A paper-cutter blade on a stick. Human Resources would like a quick word with your neck.',
  },
  {
    id: 'exit_interview', name: 'Exit Interview', kind: 'weapon', sig: 'exit_interview', minTier: 'select',
    attack: A('Exit Interview', 'debriefs', 'ranged', 3, [5, 9], 78, { range: 7 }),
    flavour: 'One question, asked from behind, at range: any last feedback?',
  },
];

const OFFHANDS: ItemDef[] = [
  { id: 'trash_can_lid', name: 'Trash Can Lid', kind: 'offhand', weight: 2, mods: { armor: 2 }, flavour: 'A shield, if you squint. Squinting is also how you will be finding the stairs.' },
  { id: 'riot_shield', name: 'Riot Shield', kind: 'offhand', mods: { armor: 3, dodge: -5 }, flavour: 'Property of a riot that went very badly for the people holding these.' },
  { id: 'clipboard', name: 'Clipboard', kind: 'offhand', mods: { accuracy: 5, armor: 1 }, flavour: 'Nobody questions a person with a clipboard. Things still bite them, though.' },
  { id: 'lucky_mug', name: 'Lucky Mug', kind: 'offhand', mods: { dodge: 5, hp: 6 }, flavour: '"World\'s Okayest Crawler." Somebody in props thinks they are fucking hilarious.' },
  {
    id: 'spork_bandolier', name: 'Bandolier of Sporks', kind: 'offhand',
    attack: A('Throw Spork', 'sporks', 'ranged', 3, [5, 8], 80, { range: 5 }),
    flavour: 'Neither spoon nor fork. Entirely weapon. Replaces throwing junk with throwing these.',
  },
  { id: 'liability_waiver', name: 'Liability Waiver', kind: 'offhand', sig: 'liability_waiver', minTier: 'select', flavour: 'Signed in triplicate. The dungeon is not responsible for area effects. It is extremely responsible for everything else.' },
  { id: 'the_intern', name: 'The Intern', kind: 'offhand', sig: 'the_intern', minTier: 'select', flavour: 'A small, unpaid drone that follows you around trying to help. Sometimes it even does.' },
];

const HEADS: ItemDef[] = [
  { id: 'hard_hat', name: 'Hard Hat', kind: 'head', weight: 2, mods: { armor: 1 }, flavour: 'Protects the one part of you that is clearly not doing any work.' },
  { id: 'ball_cap', name: 'Ball Cap', kind: 'head', weight: 1.5, mods: { accuracy: 4 }, flavour: 'Keeps the stage lights out of your eyes. You are welcome.' },
  { id: 'welding_mask', name: 'Welding Mask', kind: 'head', mods: { armor: 1, accuracy: -3, resist: { fire: 0.7 } }, flavour: 'You cannot see shit, but neither can the fire.' },
  { id: 'colander', name: 'Colander', kind: 'head', mods: { armor: 2, accuracy: -4 }, flavour: 'Drains pasta. Drains dignity. Stops a surprising amount of teeth.' },
  { id: 'shower_cap', name: 'Shower Cap', kind: 'head', mods: { dodge: 3, resist: { toxic: 0.75 } }, flavour: 'Nothing sticks to it, least of all respect.' },
  { id: 'second_opinion', name: 'Second Opinion', kind: 'head', sig: 'second_opinion', minTier: 'select', mods: { armor: 1 }, flavour: 'A helmet with a little voice in it. The voice also has no idea.' },
  { id: 'understudys_mask', name: 'Understudy\'s Mask', kind: 'head', sig: 'understudy', minTier: 'prime', flavour: 'When your big scene comes, somebody else can die in it. They do not get a credit.' },
];

const BODIES: ItemDef[] = [
  { id: 'hi_vis_vest', name: 'Hi-Vis Vest', kind: 'body', weight: 2, mods: { armor: 1, hp: 5 }, flavour: 'So the cameras can find the body.' },
  { id: 'padded_coveralls', name: 'Padded Coveralls', kind: 'body', weight: 1.5, mods: { armor: 2 }, flavour: 'Previous owner: deceased. Previous owner before that: also deceased. Good padding, though.' },
  { id: 'lab_coat', name: 'Lab Coat', kind: 'body', mods: { hp: 8, resist: { toxic: 0.7 } }, flavour: 'Makes you look like you know what you are doing. A bold fucking lie.' },
  { id: 'bathrobe', name: 'Bathrobe', kind: 'body', mods: { hp: 12, dodge: 3 }, flavour: 'Peak comfort. Zero protection. The viewers can see everything and they have complaints.' },
  { id: 'riot_vest', name: 'Riot Vest', kind: 'body', mods: { armor: 3, speed: -8 }, flavour: 'Heavy, hot, and it chafes. You will live longer and enjoy it less.' },
  { id: 'loud_shirt', name: 'Loud Shirt', kind: 'body', sig: 'loud_shirt', minTier: 'select', mods: { armor: 3, hp: 10 }, flavour: 'Tropical print over ballistic weave. Tough as hell, and visible from fucking orbit.' },
];

const HANDS: ItemDef[] = [
  { id: 'work_gloves', name: 'Work Gloves', kind: 'hands', weight: 2, mods: { melee: 1 }, flavour: 'For honest labour, which is what we are calling this.' },
  { id: 'fingerless_gloves', name: 'Fingerless Gloves', kind: 'hands', mods: { accuracy: 4 }, flavour: 'All the grip, none of the warmth. Very "I have a podcast".' },
  { id: 'rubber_gloves', name: 'Rubber Gloves', kind: 'hands', mods: { resist: { shock: 0.6 } }, flavour: 'Yellow, squeaky, non-conductive. Do not ask what they were last used for.' },
  { id: 'oven_mitts', name: 'Oven Mitts', kind: 'hands', mods: { accuracy: -3, resist: { fire: 0.6 } }, flavour: 'Punch a fire. Go on. That is what they are for.' },
  { id: 'hazard_pay_gloves', name: 'Hazard Pay Gloves', kind: 'hands', sig: 'hazard_pay', minTier: 'select', mods: { melee: 1 }, flavour: 'The worse your day is going, the harder they hit. Your day is going to go very badly.' },
];

const FEET: ItemDef[] = [
  { id: 'steel_toes', name: 'Steel Toes', kind: 'feet', weight: 2, mods: { armor: 1 }, flavour: 'Ten toes going in. Let us try for ten coming out.' },
  { id: 'sneakers', name: 'Sneakers', kind: 'feet', weight: 1.5, mods: { speed: 10, dodge: 3 }, flavour: 'Run faster. You are still running the wrong way, but faster.' },
  { id: 'slippers', name: 'Slippers', kind: 'feet', mods: { stealth: 2 }, flavour: 'Silent, fluffy, deadly. Well. Silent and fluffy.' },
  { id: 'galoshes', name: 'Galoshes', kind: 'feet', mods: { resist: { toxic: 0.75, cold: 0.75 } }, flavour: 'For wading through whatever that is. Do not look down. I said do not.' },
  { id: 'boots_of_leaving_early', name: 'Boots of Leaving Early', kind: 'feet', sig: 'leaving_early', minTier: 'select', flavour: 'Fast while there is plenty of time. Slow when there is none. I designed these personally.' },
  { id: 'timeshare_boots', name: 'Timeshare Boots', kind: 'feet', sig: 'timeshare', minTier: 'select', mods: { dodge: -6 }, flavour: 'Two free steps a turn. You never quite own them, and you can never quite leave.' },
];

const RINGS: ItemDef[] = [
  { id: 'ring_vigor', name: 'Ring of Mild Vigor', kind: 'ring', weight: 1.5, mods: { hp: 10 }, flavour: 'Mild. Vigor. Manage your fucking expectations.' },
  { id: 'mood_ring', name: 'Mood Ring', kind: 'ring', mods: { dodge: 4 }, flavour: 'It is black. It has been black since you put it on. Read into that.' },
  { id: 'signet', name: 'Somebody\'s Signet', kind: 'ring', mods: { accuracy: 3 }, flavour: 'A proud family crest. Not your family. Yours does not have one.' },
  { id: 'wedding_band', name: 'Wedding Band (Not Yours)', kind: 'ring', mods: { armor: 1 }, flavour: 'Still warm. Do not think about why. Think about the plus one armour.' },
  { id: 'the_fine_print', name: 'The Fine Print', kind: 'ring', sig: 'fine_print', minTier: 'prime', flavour: 'Everything is free. Read the back of the ring. No, the inside. Smaller. There it is.' },
];

/** Worn on the back. Each holds more the rarer it is: one slot a tier over Scrap (sim/traits.ts, packSlots). */
const PACKS: ItemDef[] = [
  { id: 'bum_bag', name: 'Bum Bag', kind: 'pack', weight: 1.5, mods: { bag: 2 }, flavour: 'Worn at the front, over the groin, like a marsupial with no self-respect. Holds two things and your dignity. One of those is a lie.' },
  { id: 'tote_for_life', name: 'Bag for Life', kind: 'pack', weight: 1.5, mods: { bag: 3 }, flavour: 'A bag for life. Whose life, and how much of it, the supermarket declined to put in writing.' },
  { id: 'school_backpack', name: 'Somebody\'s School Backpack', kind: 'pack', mods: { bag: 4, dodge: 2 }, flavour: 'There is a name inside in marker pen. There is a packed lunch inside too. Do not eat the lunch. Do not read the name.' },
  { id: 'gig_bag', name: 'Delivery Rider\'s Hot Box', kind: 'pack', mods: { bag: 5, armor: 1 }, flavour: 'Insulated, enormous, and still faintly warm. The rider did not make it. The order did. Zero stars.' },
  { id: 'body_bag', name: 'Body Bag (Unused)', kind: 'pack', weight: 0.7, mods: { bag: 7, speed: -6 }, flavour: 'Roomy. Zips all the way up. It says "unused" on the tag and I would not look any harder at that than you already have.' },
];

const AMULETS: ItemDef[] = [
  { id: 'lanyard', name: 'Staff Lanyard', kind: 'amulet', weight: 1.5, mods: { initiative: 2, hp: 5 }, flavour: 'Says "VISITOR". Everything down here still knows you do not belong.' },
  { id: 'safety_whistle', name: 'Safety Whistle', kind: 'amulet', mods: { dodge: 4, stealth: -1 }, flavour: 'Three sharp blasts means help. Help is not coming. Something else is, though.' },
  { id: 'stress_ball', name: 'Stress Ball on a String', kind: 'amulet', mods: { hp: 9 }, flavour: 'Squeeze it when you feel overwhelmed. Squeeze it constantly.' },
  { id: 'participation_trophy', name: 'Participation Trophy', kind: 'amulet', sig: 'participation', minTier: 'select', flavour: 'You showed up! That is the entire achievement. The viewers hate it when you succeed in it.' },
  { id: 'golden_parachute', name: 'Golden Parachute', kind: 'amulet', sig: 'golden_parachute', minTier: 'prime', flavour: 'Executives never really die. They just get very expensive.' },
  { id: 'overtime_watch', name: 'Overtime Watch', kind: 'amulet', sig: 'overtime', minTier: 'select', flavour: 'Time is money. Corpses are time. Do the fucking maths.' },
];

const TRINKETS: ItemDef[] = [
  { id: 'collapse_insurance', name: 'Collapse Insurance', kind: 'trinket', sig: 'collapse_insurance', minTier: 'prime', carried: true, flavour: 'A real policy from a real insurer. The deductible is everything you own.' },
  {
    id: 'applause_sign', name: 'Applause Sign', kind: 'trinket', sig: 'applause', minTier: 'select', carried: true,
    use: { ap: 2, target: 'self', keeps: true, effect: { type: 'applause' }, text: 'Use from the bag, once per floor: everything within 14 tiles notices you. Viewers for each one.' },
    flavour: 'It lights up and the crowd goes wild. So does everything with teeth in a fourteen-tile radius.',
  },
];

const CONSUMABLES: ItemDef[] = [
  {
    id: 'stim_patch', name: 'Stim Patch', kind: 'consumable', tier: 'stock', weight: 5,
    use: { ap: 2, target: 'self', effect: { type: 'heal', amount: 25 }, text: 'Restores 25 hit points.' },
    flavour: 'Slap it on anything that hurts. So: everything.',
  },
  {
    id: 'stale_donut', name: 'Stale Donut', kind: 'consumable', tier: 'scrap', weight: 4,
    use: { ap: 2, target: 'self', effect: { type: 'heal', amount: 10 }, text: 'Restores 10 hit points.' },
    flavour: 'Found on the floor. Eaten off the floor. Ten hit points of pure shame.',
  },
  {
    id: 'gauze', name: 'Gauze Roll', kind: 'consumable', tier: 'scrap', weight: 3,
    use: { ap: 2, target: 'self', effect: { type: 'heal', amount: 8, cure: ['bleed'] }, text: 'Stops bleeding and restores 8 hit points.' },
    flavour: 'Keeps the inside stuff inside. Mostly.',
  },
  {
    id: 'purge_tab', name: 'Purge Tab', kind: 'consumable', tier: 'scrap', weight: 3,
    use: { ap: 2, target: 'self', effect: { type: 'heal', amount: 4, cure: ['poisoned', 'burning', 'hexed', 'chilled'] }, text: 'Cures poison, burning, chill and hexes. Restores 4 hit points.' },
    flavour: 'Clears out everything. And I do mean everything. Find a quiet corner first.',
  },
  {
    id: 'energy_sludge', name: 'Energy Sludge', kind: 'consumable', tier: 'stock', weight: 2.5,
    use: { ap: 0, target: 'self', effect: { type: 'ap', amount: 3 }, text: 'In a fight: gain 3 action points this turn. Costs none to drink.' },
    flavour: 'Legally a beverage in four systems. Illegal in the rest. Tastes like a battery crying.',
  },
  {
    id: 'molotov_mocktail', name: 'Molotov Mocktail', kind: 'consumable', tier: 'stock', weight: 2.5,
    use: { ap: 3, target: 'tile', range: 5, radius: 1, effect: { type: 'blast', damage: [7, 11], damageType: 'fire', status: { id: 'burning', turns: 2 } }, text: 'Thrown. 7-11 fire damage and Burning to everything within 1 tile of where it lands. That includes you.' },
    flavour: 'All of the fire, none of the alcohol. Honestly the saddest thing in this dungeon.',
  },
  {
    id: 'freezer_pop', name: 'Freezer Pop', kind: 'consumable', tier: 'stock', weight: 2,
    use: { ap: 3, target: 'tile', range: 5, radius: 1, effect: { type: 'blast', damage: [3, 6], damageType: 'cold', status: { id: 'chilled', turns: 3 } }, text: 'Thrown. 3-6 cold damage and Chilled (fewer action points) to everything within 1 tile.' },
    flavour: 'Blue flavour. Not blueberry. Blue.',
  },
  {
    id: 'shock_puck', name: 'Shock Puck', kind: 'consumable', tier: 'stock', weight: 2,
    use: { ap: 3, target: 'tile', range: 5, radius: 0, effect: { type: 'blast', damage: [4, 7], damageType: 'shock', status: { id: 'stunned', turns: 1 } }, text: 'Thrown at one target. 4-7 shock damage, and it loses its next turn.' },
    flavour: 'A hockey puck with strong opinions about your nervous system.',
  },
  {
    id: 'glitter_bomb', name: 'Glitter Bomb', kind: 'consumable', tier: 'scrap', weight: 2,
    use: { ap: 3, target: 'tile', range: 5, radius: 1, effect: { type: 'blast', damage: [1, 2], damageType: 'arcane', status: { id: 'hexed', turns: 3 } }, text: 'Thrown. Everything within 1 tile is Hexed: 20% less likely to hit, for 3 turns.' },
    flavour: 'It never comes out. Not out of fur, not out of carapace, not out of your soul.',
  },
  {
    id: 'smoke_sachet', name: 'Smoke Sachet', kind: 'consumable', tier: 'select', weight: 1.5,
    use: { ap: 2, target: 'self', effect: { type: 'smoke' }, text: 'In a fight, with nothing hostile next to you: everything loses track of you and the fight ends.' },
    flavour: 'Poof. A dramatic exit for people who cannot make a dramatic entrance.',
  },
  {
    id: 'overtime_slip', name: 'Overtime Slip', kind: 'consumable', tier: 'select', weight: 1.5,
    use: { ap: 2, target: 'self', effect: { type: 'clock', ms: 45_000 }, text: 'Adds 45 seconds to the floor timer.' },
    flavour: 'Approved by management. Management is me. You are welcome, and you owe me.',
  },
  {
    id: 'pocket_stairwell', name: 'Pocket Stairwell', kind: 'consumable', tier: 'marquee', sig: 'pocket_stairwell', minTier: 'marquee',
    use: { ap: 4, target: 'self', effect: { type: 'stairwell' }, text: 'Places a stairwell where you stand. Using it voids every unopened box you hold.' },
    flavour: 'A way out, anywhere, any time. The small print is not small. It is in the next line.',
  },
];

SIGNATURES['pocket_stairwell'] = 'Places a stairwell where you stand. Every unopened box you hold is voided.';

/**
 * Sponsor merchandise (docs/PRD.md section 5.11). None of it turns up in
 * ordinary loot: it is handed over when a deal is signed, or comes in that
 * sponsor's boxes. The gear goes back if the deal ends.
 */
const SPONSOR_GEAR: ItemDef[] = [
  {
    id: 'pickle_fork', name: 'Brine & Sons Pickle Fork', kind: 'weapon', sponsor: 'brine',
    attack: A('Pickle Fork', 'forks', 'melee', 2, [4, 7], 88, { damageType: 'toxic', status: { id: 'poisoned', chance: 0.6, turns: 3 } }),
    flavour: 'Two tines, forty years in the barrel. The smell arrives a full second before the fork does.',
  },
  {
    id: 'jar_of_brine', name: 'Jar of Brine', kind: 'consumable', tier: 'select', sponsor: 'brine',
    use: { ap: 3, target: 'tile', range: 5, radius: 1, effect: { type: 'blast', damage: [2, 4], damageType: 'toxic', status: { id: 'poisoned', turns: 3 } }, text: 'Thrown. 2-4 toxic damage, and everything within 1 tile is Poisoned for 3 turns.' },
    flavour: 'Brine & Sons Original Recipe. Do not drink it. Do not ask what the original recipe was for.',
  },
  {
    id: 'the_good_word', name: 'The Good Word (Loaded)', kind: 'weapon', sponsor: 'hollowpoint',
    attack: A('The Good Word', 'preaches at', 'ranged', 3, [7, 11], 80, { range: 7 }),
    flavour: 'A very heavy book with a very short barrel. Hollowpoint Ministries invite you to spread it around.',
  },
  {
    id: 'second_hand_kidney', name: 'Second-Hand Kidney', kind: 'amulet', sponsor: 'organ', sig: 'kidney', mods: { hp: 15 },
    flavour: 'One careful owner. Worn round the neck, in a bag, for reasons the Exchange calls "regulatory".',
  },
  {
    id: 'gently_used_liver', name: 'Gently Used Liver', kind: 'consumable', tier: 'prime', sponsor: 'organ',
    use: { ap: 2, target: 'self', effect: { type: 'heal', amount: 50 }, text: 'Restores 50 hit points.' },
    flavour: 'Do not think of it as eating a liver. Think of it as a very fast transplant.',
  },
  {
    id: 'policy_binder', name: 'Mumblecore Mutual Policy Binder', kind: 'offhand', sponsor: 'mumblecore', mods: { armor: 3, dodge: 3 },
    flavour: 'Nine hundred pages of exclusions. It stops a blade, and it stops a claim even better.',
  },
  {
    id: 'yell_sneakers', name: 'YELL! Sponsor Sneakers', kind: 'feet', sponsor: 'yell', mods: { speed: 15, ap: 1 },
    flavour: 'The soles are full of the product. Every step crunches. One more action point a turn, and a faint ringing in your ears.',
  },
  {
    id: 'energy_gravel', name: 'YELL! Energy Gravel', kind: 'consumable', tier: 'select', sponsor: 'yell',
    use: { ap: 0, target: 'self', effect: { type: 'ap', amount: 4 }, text: 'In a fight: gain 4 action points this turn. Costs none to chew.' },
    flavour: 'Chew harder. Your dentist is one of our other sponsors.',
  },
  {
    id: 'foam_slippers', name: 'Memory Foam Slippers', kind: 'feet', sponsor: 'quiet', mods: { stealth: 3, dodge: 5 },
    flavour: 'They remember the shape of your feet. They remember everything. Quiet Please asks that you not think about it.',
  },
  {
    id: 'blast_apron', name: "Dermot's Blast Apron", kind: 'body', sponsor: 'dermot', sig: 'blast_apron', mods: { armor: 2, hp: 10 },
    flavour: 'Dermot made it himself, out of the last apron and most of the last customer. Mostly fine.',
  },
  {
    id: 'mostly_fine_dynamite', name: 'Mostly Fine Dynamite', kind: 'consumable', tier: 'select', sponsor: 'dermot',
    use: { ap: 3, target: 'tile', range: 5, radius: 1, effect: { type: 'blast', damage: [12, 18], damageType: 'physical' }, text: 'Thrown. 12-18 damage to everything within 1 tile of where it lands. That includes you.' },
    flavour: 'The fuse is a guess. The yield is a guess. The name is a promise Dermot cannot legally keep.',
  },
  {
    id: 'mouthguard', name: 'Complimentary Mouthguard', kind: 'head', sponsor: 'knuckle', mods: { armor: 1, melee: 3 },
    flavour: 'Knuckle & Daughters want your teeth kept safe. Everybody else\'s are a growth market.',
  },
];

/** Things only a workbench or a caster would want. They turn up in boxes and shops like any other consumable. */
const SUPPLIES: ItemDef[] = [
  {
    id: 'mana_tonic', name: 'Mana Tonic', kind: 'consumable', tier: 'stock', weight: 2,
    use: { ap: 1, target: 'self', effect: { type: 'mana', amount: 12 }, text: 'Restores 12 Mana.' },
    flavour: 'Blue, fizzy, tastes of pennies. The label says "not a medicine" three times.',
  },
  {
    id: 'battery_pack', name: 'Battery Pack', kind: 'consumable', tier: 'stock', weight: 2,
    use: { ap: 1, target: 'self', effect: { type: 'charge', amount: 3 }, text: 'Restores 3 Charge.' },
    flavour: 'Do not lick it. That is not a safety warning, I am just tired of watching you people lick them.',
  },
  {
    id: 'nail_bomb', name: 'Nail Bomb', kind: 'consumable', tier: 'select', weight: 1,
    use: { ap: 3, target: 'tile', range: 5, radius: 2, effect: { type: 'blast', damage: [6, 9], damageType: 'physical', status: { id: 'bleed', turns: 3 } }, text: 'Thrown. 6-9 damage and bleeding to everything within 2 tiles of where it lands. That includes you.' },
    flavour: 'A tin, some bang, and a hardware store\'s worth of regret.',
  },
  {
    id: 'pipe_bomb', name: 'Pipe Bomb', kind: 'consumable', tier: 'select', weight: 1,
    use: { ap: 3, target: 'tile', range: 5, radius: 1, effect: { type: 'blast', damage: [14, 20], damageType: 'fire' }, text: 'Thrown. 14-20 fire damage to everything within 1 tile of where it lands. That includes you.' },
    flavour: 'It is a pipe. It is a bomb. The craftsmanship is frankly upsetting.',
  },
  {
    id: 'schematic', name: 'Greasy Schematic', kind: 'consumable', tier: 'select', weight: 1.2,
    use: { ap: 2, target: 'self', effect: { type: 'schematic' }, text: 'Read it to learn a workbench recipe you do not know yet.' },
    flavour: 'Half of it is a diagram. The other half is a stain. Both are instructive.',
  },
];

/** One tome for every spell. Reading it teaches the spell; reading a second copy is practice. */
const TOMES: ItemDef[] = SPELLS.map((sp) => ({
  id: `tome_${sp.id}`,
  name: `Tome: ${sp.name}`,
  kind: 'consumable' as const,
  tier: sp.tier ?? 'select',
  weight: 0.25,
  use: {
    ap: 2,
    target: 'self' as const,
    effect: { type: 'learn' as const, ability: sp.id },
    text: `Read it to learn ${sp.name}, a ${SCHOOL_NAMES[sp.school!]} spell. ${sp.text} If you know it already, reading it again is practice.`,
  },
  flavour: sp.flavour,
}));

/** Gadgets (docs/PRD.md section 5.6): carry one and you can use what it does, for Charge. */
const GADGETS: ItemDef[] = GADGET_ABILITIES.map((g) => ({
  id: `gadget_${g.id}`,
  name: g.name,
  kind: 'trinket' as const,
  carried: true,
  ability: g.id,
  weight: 0.6,
  flavour: g.flavour,
}));

export const ITEMS: ItemDef[] = [
  ...WEAPONS,
  ...OFFHANDS,
  ...HEADS,
  ...BODIES,
  ...HANDS,
  ...FEET,
  ...RINGS,
  ...AMULETS,
  ...PACKS,
  ...TRINKETS,
  ...CONSUMABLES,
  ...SUPPLIES,
  ...TOMES,
  ...GADGETS,
  ...SPONSOR_GEAR,
];

// Which skill each weapon uses and trains. Anything not listed is a bludgeon if you swing it and ranged if you do not.
const WEAPON_SKILLS: Record<string, SkillId> = {
  box_cutter: 'blades',
  letter_opener: 'blades',
  fire_axe: 'blades',
  non_refundable_sword: 'blades',
  severance_package: 'blades',
  pickle_fork: 'blades',
  mop: 'polearms',
  pool_cue: 'polearms',
};
for (const def of ITEMS) {
  if (def.attack) def.attack.skill = WEAPON_SKILLS[def.id] ?? (def.attack.kind === 'melee' ? 'bludgeons' : 'ranged');
}

const BY_ID = new Map(ITEMS.map((d) => [d.id, d]));

export function itemDef(id: string): ItemDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`unknown item "${id}"`);
  return def;
}

export function findItemDef(id: string): ItemDef | undefined {
  return BY_ID.get(id);
}

/** The slots an item of this kind can go in, in the order they are tried. */
export function slotsFor(kind: ItemKind): EquipSlot[] {
  switch (kind) {
    case 'weapon':
      return ['mainHand'];
    case 'offhand':
      return ['offHand'];
    case 'head':
      return ['head'];
    case 'body':
      return ['body'];
    case 'hands':
      return ['hands'];
    case 'feet':
      return ['feet'];
    case 'ring':
      return ['ring1', 'ring2'];
    case 'amulet':
      return ['amulet'];
    case 'pack':
      return ['back'];
    default:
      return [];
  }
}
