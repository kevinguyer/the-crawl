import type { SkillId, Tier } from '../core/types';
import type { Mods } from './items';
import type { Tag } from './tags';

/**
 * Classes (docs/PRD.md section 5.13). Picked once, at the Rebrand, from four
 * on offer. A class is a passive rule, three abilities (one now, one two
 * levels later, one two after that) and three skills that train half again as
 * fast. The abilities are in content/abilities.ts.
 *
 * All of these are original to The Crawl.
 */
export interface ClassDef {
  id: string;
  name: string;
  blurb: string;
  passive: { name: string; text: string };
  abilities: [string, string, string];
  affinities: [SkillId, SkillId, SkillId];
  tags: Tag[];
  mods?: Mods;
  /** Handed over when the class is taken. */
  grants?: { spells?: string[]; items?: { defId: string; tier?: Tier; qty?: number }[]; scrap?: number };
  joke?: boolean;
  /** BARKER, once it is done. */
  flavour: string;
}

/** Levels after taking the class at which its second and third abilities arrive. */
export const CLASS_UNLOCKS = [0, 2, 4];

export const CLASSES: ClassDef[] = [
  {
    id: 'stunt_coordinator', name: 'Stunt Coordinator', tags: ['melee', 'explosive', 'showman'],
    blurb: 'Throws things into other things for a living. Mostly bodies. Mostly into walls.',
    passive: { name: 'Practical Effects', text: 'Things you throw into walls or each other take 50% more from the impact, and kills made with thrown items or abilities bring half again as many viewers.' },
    abilities: ['hit_your_mark', 'pyro_cue', 'take_two'],
    affinities: ['explosives', 'bludgeons', 'showmanship'],
    grants: { items: [{ defId: 'molotov_mocktail', qty: 2 }] },
    flavour: 'You plan accidents. Professionally. Everybody else here just has them.',
  },
  {
    id: 'debt_collector', name: 'Debt Collector', tags: ['melee', 'caster'],
    blurb: 'Marks a target and takes what it owes, with interest, in blood.',
    passive: { name: 'Collections', text: 'A third of the damage you do to anything marked comes back to you as hit points.' },
    abilities: ['final_demand', 'repossess', 'foreclosure'],
    affinities: ['blades', 'bludgeons', 'hex'],
    flavour: 'Nobody is ever pleased to see you. So, no change, but now it is a career.',
  },
  {
    id: 'prop_master', name: 'Prop Master', tags: ['tech', 'explosive', 'trader'],
    blurb: 'Builds it out of junk, throws it, builds another one.',
    passive: { name: 'Workshop', text: 'Everything you build at a workbench costs a quarter less scrap, and consumables come out two at a time.' },
    abilities: ['improvise', 'breakaway_chair', 'prop_cannon'],
    affinities: ['gadgetry', 'explosives', 'bludgeons'],
    grants: { scrap: 20 },
    flavour: 'Hot glue, gaffer tape and no regard for safety. You will go far. In several directions.',
  },
  {
    id: 'hype_priest', name: 'Hype Priest', tags: ['caster', 'showman'],
    blurb: 'Turns attention into power. Mighty when the ratings are up. A man shouting in a car park when they are not.',
    passive: { name: 'Congregation', text: 'Your spells are stronger the higher your hype: 20% weaker than normal at hype 1.0, 40% stronger at 3.0.' },
    abilities: ['tithe', 'sermon', 'miracle'],
    affinities: ['hex', 'bodge', 'showmanship'],
    grants: { spells: ['evil_eye', 'service_charge'] },
    flavour: 'Let us pray. To the numbers. The numbers are the only god in this building and they are watching.',
  },
  {
    id: 'claims_adjuster', name: 'Claims Adjuster', tags: ['caster', 'tech', 'ranged'],
    blurb: 'Decides whose fault it was. It was never yours.',
    passive: { name: 'Excess', text: 'Whenever you are hurt, the nearest hexed or marked enemy takes half as much again.' },
    abilities: ['liability_transfer', 'assessment', 'write_off'],
    affinities: ['hex', 'gadgetry', 'ranged'],
    grants: { spells: ['bad_review'] },
    flavour: 'You have denied more claims than I have had hot dinners, and I am a ceiling.',
  },
  {
    id: 'janitor', name: 'Janitor', tags: ['tank', 'melee'], joke: true,
    blurb: 'Cleans up. Floors, spills, curses, monsters. Inexplicably excellent with a mop.',
    passive: { name: 'Tidy', text: 'At the start of each of your turns the oldest status effect on you is wiped off before it can do anything. A mop in your hands does 4 more damage and is 10% more likely to hit.' },
    abilities: ['wet_floor', 'clean_up', 'industrial_strength'],
    affinities: ['polearms', 'lockpicking', 'bodge'],
    grants: { items: [{ defId: 'mop', tier: 'select' }] },
    flavour: 'Somebody has to clean this place. It was always going to be you. Here is your mop. Do not lose the mop.',
  },
  {
    id: 'effects_supervisor', name: 'Effects Supervisor', tags: ['caster', 'explosive'],
    blurb: 'In charge of fire, smoke and bangs. Has most of their eyebrows.',
    passive: { name: 'Pyrotechnics', text: 'All fire damage you deal is 25% higher, and burning you inflict lasts 1 turn longer.' },
    abilities: ['squib', 'smoke_machine', 'grand_finale'],
    affinities: ['pyre', 'explosives', 'rime'],
    grants: { spells: ['hot_take'] },
    flavour: 'If it is on fire and it should not be, that is you. If it is on fire and it should be: also you.',
  },
  {
    id: 'gaffer', name: 'Gaffer', tags: ['tech', 'ranged'],
    blurb: 'Runs the power. All of it. Through whatever is nearest.',
    passive: { name: 'Mains Power', text: '+2 Charge, and you get 1 Charge back at the start of every fight.' },
    abilities: ['jump_start', 'overload', 'rig_the_lights'],
    affinities: ['gadgetry', 'ranged', 'lockpicking'],
    mods: { charge: 2 },
    grants: { items: [{ defId: 'gadget_shock_baton', tier: 'select' }] },
    flavour: 'You have got cable ties, a voltage tester and a deep contempt for the talent. Welcome to the crew.',
  },
  {
    id: 'scene_stealer', name: 'Scene Stealer', tags: ['stealth', 'ranged', 'melee'],
    blurb: 'Arrives unannounced, takes the best moment in the fight, and leaves.',
    passive: { name: 'Upstaging', text: '+50% damage in the first round of any fight you started, and kills in that round bring double the viewers.' },
    abilities: ['cheap_shot', 'quiet_on_set', 'exit_stage_left'],
    affinities: ['stealth', 'blades', 'ranged'],
    mods: { stealth: 1 },
    flavour: 'Nobody saw you come in. Everybody saw what you did. That is the whole trick and you do it beautifully.',
  },
  {
    id: 'stunt_double', name: 'Stunt Double', tags: ['tank', 'melee'],
    blurb: 'Takes the hits so somebody prettier does not have to. There is nobody prettier here. Takes them anyway.',
    passive: { name: 'Padding', text: '+20 hit points, and guarding can block up to 70% of a hit instead of 50%.' },
    abilities: ['take_the_fall', 'walk_it_off', 'crash_mat'],
    affinities: ['unarmed', 'bludgeons', 'polearms'],
    mods: { hp: 20 },
    flavour: 'You fall down stairs for money. Here there are no stairs up and the money is imaginary. Still: good form.',
  },
];

const BY_ID = new Map(CLASSES.map((d) => [d.id, d]));

export function classDef(id: string | null | undefined): ClassDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
