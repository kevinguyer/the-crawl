import type { Mods } from './items';
import type { Tag } from './tags';

/**
 * Perks (docs/PRD.md section 5.5): passive rule changes, one picked from three
 * every third level. `mods` are plain numbers folded into the crawler's stats;
 * everything else a perk does is a rule in src/sim that asks `hasPerk`.
 */
export interface PerkDef {
  id: string;
  name: string;
  /** What it does, in plain words. */
  desc: string;
  /** BARKER's opinion. */
  flavour: string;
  tags: Tag[];
  mods?: Mods;
  /** An ability it adds, by id in content/abilities.ts. */
  ability?: string;
}

export const PERKS: PerkDef[] = [
  {
    id: 'rubbernecker', name: 'Rubbernecker', tags: ['showman', 'tank'],
    desc: 'Viewers gained while you are below a quarter of your hit points are tripled.',
    flavour: 'Nobody slows down for a safe driver.',
  },
  {
    id: 'loss_leader', name: 'Loss Leader', tags: ['trader'],
    desc: 'The first thing you buy in each safe room is free. The second costs double.',
    flavour: 'The first one is free. That is how they get you. That is how anybody gets anybody.',
  },
  {
    id: 'union_break', name: 'Union Break', tags: ['trader', 'stealth'], ability: 'union_break',
    desc: 'Once a floor, stop the collapse timer for 60 seconds of exploring.',
    flavour: 'Management hates this. Which is the only good thing I have to say about it.',
  },
  {
    id: 'splash_zone', name: 'Splash Zone', tags: ['explosive', 'caster'],
    desc: 'Your own blasts never hurt you. Each one also catches one more thing nearby, picked at random.',
    flavour: 'The first three rows will get wet. You are sitting in the first three rows.',
  },
  {
    id: 'cold_open', name: 'Cold Open', tags: ['melee', 'ranged', 'stealth'],
    desc: 'Your first attack in every fight cannot miss and does 50% more damage.',
    flavour: 'No titles, no theme tune. Straight in with somebody getting hurt.',
  },
  {
    id: 'second_wind', name: 'Second Wind', tags: ['tank', 'melee'],
    desc: 'Once a fight, dropping below 30% of your hit points restores 20% of them.',
    flavour: 'You were nearly dead and then, annoyingly, you were not.',
  },
  {
    id: 'haggler', name: 'Haggler', tags: ['trader'],
    desc: 'Shops pay twice as much for what you sell them.',
    flavour: 'You stand there until they give in. It is less a skill than a smell.',
  },
  {
    id: 'crowd_pleaser', name: 'Crowd Pleaser', tags: ['melee', 'showman'],
    desc: 'The first kill you make each turn gives you 1 extra action point next turn.',
    flavour: 'They cheer, you get a little hard, everybody wins.',
  },
  {
    id: 'deep_pockets', name: 'Deep Pockets', tags: ['trader'],
    desc: 'Credits you pick up off the floor are worth 25% more.',
    flavour: 'You check under the bodies. Under the furniture. Under the other bodies.',
  },
  {
    id: 'iron_liver', name: 'Iron Liver', tags: ['tank'],
    desc: 'Anything you eat, drink or stick on yourself to heal restores 40% more.',
    flavour: 'A digestive tract like a municipal sewer. Compliment intended.',
  },
  {
    id: 'all_in', name: 'All In', tags: ['melee', 'ranged', 'caster'],
    desc: 'You deal 30% more damage. You take 30% more damage.',
    flavour: 'No defence. No plan. No pension. The audience has never been happier.',
  },
  {
    id: 'trickle_charger', name: 'Trickle Charger', tags: ['tech'],
    desc: 'You get 1 Charge back at the end of every fight.',
    flavour: 'Rub your feet on the carpet. It all adds up.',
  },
  {
    id: 'blood_magic', name: 'Blood Magic', tags: ['caster', 'tank'],
    desc: 'Out of Mana? Spells take it out of you instead: 2 hit points for each point of Mana you are short.',
    flavour: 'There is always more Mana. It is just currently inside you, doing a job.',
  },
  {
    id: 'soft_shoes', name: 'Soft Shoes', tags: ['stealth'],
    desc: 'Sneaking no longer slows you down.',
    flavour: 'Quiet and quick. Like a fart in a lift, and about as welcome.',
  },
  {
    id: 'loot_goblin', name: 'Loot Goblin', tags: ['trader', 'melee'],
    desc: 'Things you kill are twice as likely to drop something.',
    flavour: 'You go through their pockets while they are still warm. Classy.',
  },
  {
    id: 'milking_it', name: 'Milking It', tags: ['showman'],
    desc: 'End your turn next to something hostile with 3 or more action points unspent, and the audience loves it.',
    flavour: 'You could finish it. You do not. You look at the camera instead. Filth.',
  },
  {
    id: 'last_word', name: 'Last Word', tags: ['caster', 'tech'],
    desc: 'Winning a fight restores 8 Mana and 1 Charge.',
    flavour: 'You say something clever over the corpse. It is never clever. It still seems to help.',
  },
  {
    id: 'clean_living', name: 'Clean Living', tags: ['tank'],
    desc: 'You cannot be poisoned, and every other status effect on you runs out a turn sooner.',
    flavour: 'No drink, no drugs, no fun. And look where it got you: here.',
  },
  {
    id: 'slow_burn', name: 'Slow Burn', tags: ['showman', 'stealth'],
    desc: 'Hype fades at half the usual rate.',
    flavour: 'You make them wait. Some of them like that. I do not ask which ones.',
  },
  {
    id: 'tipping_culture', name: 'Tipping Culture', tags: ['showman', 'trader'],
    desc: 'Every Fan Box comes with a tip: 30 credits for each floor of depth.',
    flavour: 'The screen swivels round and asks them for twenty percent. They pay. They always pay.',
  },
  {
    id: 'long_arms', name: 'Long Arms', tags: ['caster', 'explosive', 'tech'],
    desc: 'Spells, gadgets and anything you throw reach 1 tile further.',
    flavour: 'Knuckles on the floor. Evolution going backwards, and for once it helps.',
  },
  {
    id: 'momentum', name: 'Momentum', tags: ['melee'],
    desc: 'Each step you take in a turn adds 1 damage to your next melee attack that turn, up to 4.',
    flavour: 'A run-up. Revolutionary. You have invented the thing every drunk already knows.',
  },
  {
    id: 'workaholic', name: 'Workaholic', tags: ['melee', 'ranged', 'caster'], mods: { ap: 1 },
    desc: '1 more action point every turn. Resting only restores half your hit points.',
    flavour: 'You will rest when you are dead. Tuesday, by my estimate.',
  },
  {
    id: 'entrance_music', name: 'Entrance Music', tags: ['showman', 'tank'],
    desc: 'When something else starts the fight, you get 2 extra action points on your first turn.',
    flavour: 'They jump you, and a guitar kicks in from nowhere. I have a button for it.',
  },
  {
    id: 'recycler', name: 'Recycler', tags: ['tech', 'trader'],
    desc: 'Dismantling gear at a workbench gives twice the scrap.',
    flavour: 'One crawler\'s trash is the same crawler\'s slightly different trash.',
  },
  {
    id: 'static_cling', name: 'Static Cling', tags: ['tech', 'caster'],
    desc: 'Shock damage you deal has a 25% chance to stun.',
    flavour: 'You are the sock that comes out of the dryer stuck to everything.',
  },
  {
    id: 'thick_skin', name: 'Thick Skin', tags: ['tank'], mods: { armor: 2 },
    desc: '+2 armour, off every hit you take.',
    flavour: 'Insults, knives, criticism: it all bounces off. Mostly the knives.',
  },
  {
    id: 'cardio', name: 'Cardio', tags: ['stealth', 'ranged'], mods: { speed: 15 },
    desc: 'Move 15% faster, and your first step each turn in a fight is free.',
    flavour: 'You run now. Voluntarily. Something has clearly gone wrong in your life.',
  },
  {
    id: 'pack_rat', name: 'Pack Rat', tags: ['trader', 'explosive'], mods: { bag: 6 },
    desc: '6 more bag slots.',
    flavour: 'You keep everything. Receipts. Teeth. One day it will all be useful, you tell the teeth.',
  },
  {
    id: 'deep_breath', name: 'Deep Breath', tags: ['caster'], mods: { mana: 10 },
    desc: '+10 Mana, and it comes back twice as fast while exploring.',
    flavour: 'In through the nose. Out through whatever that is.',
  },
  {
    id: 'spare_battery', name: 'Spare Battery', tags: ['tech'], mods: { charge: 3 },
    desc: '+3 Charge.',
    flavour: 'You keep it somewhere warm. Nobody asks where.',
  },
  {
    id: 'quick_study', name: 'Quick Study', tags: ['caster', 'tech', 'stealth'], mods: { xp: 20 },
    desc: '20% more experience from everything.',
    flavour: 'You learn fast. You have to: you started so far behind.',
  },
];

const BY_ID = new Map(PERKS.map((d) => [d.id, d]));

export function perkDef(id: string | null | undefined): PerkDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
