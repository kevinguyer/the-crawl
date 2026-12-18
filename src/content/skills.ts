import type { SkillId } from '../core/types';

/**
 * Skills (docs/PRD.md section 5.5). They go up by doing the thing, from 1 to
 * 15. Every level is worth a little, and levels 5 and 10 each unlock a
 * technique: a rule that changes. The rules themselves live in src/sim.
 */

export const SKILL_MAX = 15;
export const SKILL_TIER_1 = 5;
export const SKILL_TIER_2 = 10;

/** Uses needed to go from a level to the next one. */
export function skillXpToNext(level: number): number {
  return 8 + 6 * level;
}

export interface SkillTier {
  name: string;
  text: string;
}

export interface SkillDef {
  id: SkillId;
  name: string;
  group: 'Weapons' | 'Technology' | 'Magic' | 'Trade';
  /** What makes it go up. */
  trains: string;
  /** What each level is worth. */
  per: string;
  /** Unlocked at levels 5 and 10. */
  tiers: [SkillTier, SkillTier];
}

const WEAPON_PER = '+2% to hit per level. +1 damage every third level.';

export const SKILLS: SkillDef[] = [
  {
    id: 'blades', name: 'Blades', group: 'Weapons', trains: 'Attacking with anything sharp.', per: WEAPON_PER,
    tiers: [
      { name: 'Open Vein', text: 'Blade hits have a 20% chance to leave the target bleeding.' },
      { name: 'Flourish', text: 'A kill with a blade gives back 1 action point.' },
    ],
  },
  {
    id: 'bludgeons', name: 'Bludgeons', group: 'Weapons', trains: 'Attacking with anything heavy.', per: WEAPON_PER,
    tiers: [
      { name: 'Ring Their Bell', text: 'Bludgeon hits have a 15% chance to stun.' },
      { name: 'Follow Through', text: 'Bludgeon hits ignore armour.' },
    ],
  },
  {
    id: 'polearms', name: 'Polearms', group: 'Weapons', trains: 'Attacking with anything long.', per: WEAPON_PER,
    tiers: [
      { name: 'Keep Away', text: '+3 damage against anything you hit from two tiles off.' },
      { name: 'Sweep', text: 'A kill with a polearm gives you 2 free steps this turn.' },
    ],
  },
  {
    id: 'unarmed', name: 'Unarmed', group: 'Weapons', trains: 'Punching things. With your hands. Like an animal.', per: WEAPON_PER,
    tiers: [
      { name: 'One-Two', text: 'Punches cost 1 action point less.' },
      { name: 'Glass Jaw', text: 'Punches have a 20% chance to stun.' },
    ],
  },
  {
    id: 'ranged', name: 'Ranged', group: 'Weapons', trains: 'Shooting and throwing junk.', per: WEAPON_PER,
    tiers: [
      { name: 'Lead the Target', text: 'Cover takes half as much off your shots.' },
      { name: 'Double Tap', text: 'A ranged hit has a 25% chance to cost no action points.' },
    ],
  },
  {
    id: 'explosives', name: 'Explosives', group: 'Technology', trains: 'Throwing things that go off.', per: '+5% damage from things you throw, per level.',
    tiers: [
      { name: 'Shaped Charge', text: 'Your own blasts do half damage to you.' },
      { name: 'Big Finish', text: 'Things you throw reach 1 tile further from where they land.' },
    ],
  },
  {
    id: 'gadgetry', name: 'Gadgetry', group: 'Technology', trains: 'Using gadgets.', per: '+4% gadget power per level.',
    tiers: [
      { name: 'Efficient', text: 'Gadgets cost 1 Charge less, to a minimum of 1.' },
      { name: 'Regenerative Braking', text: 'A kill with a gadget gives back 1 Charge.' },
    ],
  },
  {
    id: 'pyre', name: 'Pyre', group: 'Magic', trains: 'Casting Pyre spells: fire and force.', per: '+4% Pyre spell power per level.',
    tiers: [
      { name: 'Pilot Light', text: 'Pyre spells cost 20% less Mana.' },
      { name: 'Accelerant', text: 'Burning you inflict with Pyre spells lasts 1 turn longer.' },
    ],
  },
  {
    id: 'rime', name: 'Rime', group: 'Magic', trains: 'Casting Rime spells: cold and control.', per: '+4% Rime spell power per level.',
    tiers: [
      { name: 'Cold Reading', text: 'Rime spells cost 20% less Mana.' },
      { name: 'Deep Freeze', text: 'Chills and stuns you inflict with Rime spells last 1 turn longer.' },
    ],
  },
  {
    id: 'hex', name: 'Hex', group: 'Magic', trains: 'Casting Hex spells: curses and other people\'s problems.', per: '+4% Hex spell power per level.',
    tiers: [
      { name: 'Grudge', text: 'Hex spells cost 20% less Mana.' },
      { name: 'Long Memory', text: 'Curses you inflict with Hex spells last 1 turn longer.' },
    ],
  },
  {
    id: 'bodge', name: 'Bodge', group: 'Magic', trains: 'Casting Bodge spells: utility and nonsense.', per: '+4% Bodge spell power per level.',
    tiers: [
      { name: 'Good Enough', text: 'Bodge spells cost 20% less Mana.' },
      { name: 'Further Than It Looks', text: 'Bodge spells reach 2 tiles further.' },
    ],
  },
  {
    id: 'stealth', name: 'Stealth', group: 'Trade', trains: 'Sneaking, and hitting things that have not noticed you.', per: 'Noticed from 1 tile closer every third level.',
    tiers: [
      { name: 'Sucker Punch', text: '+25% damage in the first round of a fight you started.' },
      { name: 'Clean Getaway', text: 'A kill in the first round of a fight you started gives back 2 action points.' },
    ],
  },
  {
    id: 'lockpicking', name: 'Lockpicking', group: 'Trade', trains: 'Picking locks (P, next to a locked door).', per: '+6% chance to pick a lock per level.',
    tiers: [
      { name: 'Light Touch', text: 'A failed pick costs half as much time.' },
      { name: 'Master Key', text: 'The first lock you try on each floor always opens.' },
    ],
  },
  {
    id: 'showmanship', name: 'Showmanship', group: 'Trade', trains: 'Giving the audience something to look at.', per: '+3% viewers gained per level.',
    tiers: [
      { name: 'Hold for Applause', text: 'Hype fades a quarter slower.' },
      { name: 'Headliner', text: 'Hype can build half a point higher.' },
    ],
  },
];

const BY_ID = new Map(SKILLS.map((d) => [d.id, d]));

export function skillDef(id: SkillId): SkillDef {
  return BY_ID.get(id)!;
}
