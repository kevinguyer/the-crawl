/**
 * Floor mutators (docs/PRD.md section 5.11, "Audience votes"). At each
 * intermission the audience votes one extra rule onto the next floor. A
 * mutator is a bundle of numbers that the rest of the game reads; none of
 * them has code of its own.
 *
 * All names and text are original to The Crawl.
 */
export interface MutatorDef {
  id: string;
  name: string;
  /** The rule, plainly. */
  desc: string;
  /** How it was pitched to the audience. */
  pitch: string;
  /** Multiplier on the floor timer. */
  timer?: number;
  /** Liquidation starts with this much time left, not the usual 1:30. */
  liquidationMs?: number;
  /** Multiplier on the points spent on mobs. */
  mobs?: number;
  mobHp?: number;
  mobDamage?: number;
  /** Multiplier on experience from kills. */
  xp?: number;
  /** Nothing on the floor is asleep. */
  noSleep?: boolean;
  /** Tiles added to how far mobs notice a crawler. */
  perception?: number;
  /** How far a crawler sees, in tiles. */
  fov?: number;
  /** Multiplier on viewers gained. */
  viewers?: number;
  /** Multiplier on credits picked up off the floor. */
  credits?: number;
  /** Multiplier on shop prices. */
  prices?: number;
  shopsClosed?: boolean;
  /** Multiplier on healing from items. */
  healing?: number;
  /** Multiplier on damage from every attack, slam and thrown item, whoever makes it. */
  damage?: number;
  /** Multiplier on the chance that a dead mob leaves something behind. */
  drops?: number;
  /** Every box awarded on the floor is one tier better. */
  boxTierUp?: boolean;
  /** Every achievement pays two boxes. */
  doubleBoxes?: boolean;
  /** Mobs explode when they die. */
  explode?: boolean;
}

export const MUTATORS: MutatorDef[] = [
  {
    id: 'short_episode', name: 'Short Episode',
    desc: 'The floor timer is 40% shorter. Every achievement earned on this floor pays two boxes.',
    pitch: 'Less time, more prizes. We have ads to run.',
    timer: 0.6, doubleBoxes: true,
  },
  {
    id: 'volatile_cast', name: 'Volatile Cast',
    desc: 'Everything on this floor explodes when it dies, hurting whatever is next to it. That includes you, and each other.',
    pitch: 'Every death comes with a free explosion.',
    explode: true,
  },
  {
    id: 'inventory_day', name: 'Inventory Day',
    desc: 'The shops on this floor are closed. Viewers arrive 50% faster.',
    pitch: 'No shopping. Nobody tunes in to watch a crawler compare prices.',
    shopsClosed: true, viewers: 1.5,
  },
  {
    id: 'ratings_grab', name: 'Ratings Grab',
    desc: 'Viewers arrive twice as fast. Everything on the floor has 25% more hit points.',
    pitch: 'Double the ratings, and tougher monsters to earn them on.',
    viewers: 2, mobHp: 1.25,
  },
  {
    id: 'skeleton_crew', name: 'Skeleton Crew',
    desc: 'About a third fewer mobs on the floor. Each kill is worth 50% more experience. Viewers arrive 25% slower.',
    pitch: 'Half the cast called in sick. Cheaper for us.',
    mobs: 0.65, xp: 1.5, viewers: 0.75,
  },
  {
    id: 'overbooked', name: 'Overbooked',
    desc: 'About 40% more mobs on the floor. They are twice as likely to drop something.',
    pitch: 'We sold too many tickets to the monsters.',
    mobs: 1.4, drops: 2,
  },
  {
    id: 'budget_cuts', name: 'Budget Cuts',
    desc: 'The lighting budget is gone: you see 6 tiles, not 10. Mobs notice you from 2 tiles closer.',
    pitch: 'Lights off. See how they like it.',
    fov: 6, perception: -2,
  },
  {
    id: 'double_espresso', name: 'Double Espresso',
    desc: 'Nothing on this floor is asleep. Kills are worth 25% more experience.',
    pitch: 'Wake everything up. Everything.',
    noSleep: true, xp: 1.25,
  },
  {
    id: 'cash_prizes', name: 'Cash Prizes',
    desc: 'Credits lying on the floor are worth three times as much. Shop prices are 50% higher.',
    pitch: 'Money everywhere, and somewhere worse to spend it.',
    credits: 3, prices: 1.5,
  },
  {
    id: 'happy_hour', name: 'Happy Hour',
    desc: 'Healing items heal twice as much. Mobs hit 20% harder.',
    pitch: 'Two-for-one on bandages. You are going to want them.',
    healing: 2, mobDamage: 1.2,
  },
  {
    id: 'early_demolition', name: 'Early Demolition',
    desc: 'The floor starts collapsing with 3:00 left, not 1:30. Every box awarded on this floor is one tier better.',
    pitch: 'Knock it down early. Pay them extra to stand in it.',
    liquidationMs: 180_000, boxTierUp: true,
  },
  {
    id: 'glass_cannons', name: 'Glass Cannons',
    desc: 'Every attack, slam and thrown item does 50% more damage. Yours too.',
    pitch: 'Everybody hits harder. Everybody.',
    damage: 1.5,
  },
];

const BY_ID = new Map(MUTATORS.map((m) => [m.id, m]));

export function mutatorDef(id: string | null | undefined): MutatorDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
