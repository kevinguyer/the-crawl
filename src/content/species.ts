import type { Attrs, EquipSlot } from '../core/types';
import type { Mods } from './items';
import type { Tag } from './tags';

/**
 * Species (docs/PRD.md section 5.13). Picked once, at the Rebrand, from four
 * on offer. Each shifts attributes and comes with two traits and a drawback.
 * `mods` are plain numbers; the rest are rules in src/sim that ask `isSpecies`.
 *
 * All of these are original to The Crawl.
 */
export interface SpeciesDef {
  id: string;
  name: string;
  /** What you now are, in a line. */
  blurb: string;
  color: string;
  attrs: Partial<Attrs>;
  mods?: Mods;
  traits: [{ name: string; text: string }, { name: string; text: string }];
  drawback: { name: string; text: string };
  /** Slots this body cannot use. */
  noSlots?: EquipSlot[];
  tags: Tag[];
  /** A joke with real upside: a favourite for the wildcard slot. */
  joke?: boolean;
  /** BARKER, once it is done. */
  flavour: string;
}

export const SPECIES: SpeciesDef[] = [
  {
    id: 'kiln_born', name: 'Kiln-born', color: '#d9a066', tags: ['tank', 'melee'],
    blurb: 'A body of fired clay. Hard to hurt, impossible to light, and one cold snap away from being a mosaic.',
    attrs: { grit: 2, finesse: -1 }, mods: { armor: 3 },
    traits: [
      { name: 'Glazed', text: '+3 armour, off every hit you take.' },
      { name: 'Already Fired', text: 'You cannot be set burning.' },
    ],
    drawback: { name: 'Thermal Shock', text: 'While chilled, you take 50% more damage from everything.' },
    flavour: 'Congratulations, you are a pot. A violent pot. Do not let anybody put a plant in you.',
  },
  {
    id: 'loanshark', name: 'Loanshark', color: '#7fa6c9', tags: ['melee', 'trader'],
    blurb: 'A literal shark and a figurative lender. Legs were extra. You paid.',
    attrs: { might: 2, swagger: 1, wits: -1 },
    traits: [
      { name: 'Bite', text: 'With nothing in your hands you bite: 8-13 damage, and a 30% chance to leave it bleeding.' },
      { name: 'Blood in the Water', text: '+25% damage against anything bleeding or below half its hit points.' },
    ],
    drawback: { name: 'No Fingers', text: 'You cannot wear rings. Fins.' },
    noSlots: ['ring1', 'ring2'],
    flavour: 'Rows of teeth and a variable rate. You have never looked more like your accountant.',
  },
  {
    id: 'committee', name: 'Committee', color: '#c9c27f', tags: ['melee', 'showman'],
    blurb: 'Not one creature but several hundred small ones in a trench coat, voting.',
    attrs: { wits: 1, finesse: 1 },
    traits: [
      { name: 'Any Other Business', text: 'Your melee attacks also hit one other hostile thing next to you, for half damage.' },
      { name: 'Quorum', text: 'You cannot be stunned. Somebody in there is always awake.' },
    ],
    drawback: { name: 'Minutes of the Meeting', text: 'Blasts and area attacks do double damage to you, and no body armour fits.' },
    noSlots: ['body'],
    flavour: 'All in favour? Motion carried. You are now a great many small, angry things, and one coat.',
  },
  {
    id: 'understudy', name: 'Understudy', color: '#b7bdb9', tags: ['stealth', 'ranged'],
    blurb: 'Bland by design. Whoever you kill, you can do their job.',
    attrs: { might: -1, finesse: -1, wits: -1, grit: -1, swagger: -1 }, mods: { stealth: 2 },
    traits: [
      { name: 'Learned the Part', text: 'Your attacks take on the damage type and the status effect of the last thing you killed.' },
      { name: 'Forgettable', text: 'Things notice you from 2 tiles closer.' },
    ],
    drawback: { name: 'No Presence', text: '-1 to every attribute.' },
    flavour: 'A face like a waiting room. Even I keep forgetting you are here, and I am contractually obliged to watch.',
  },
  {
    id: 'live_wire', name: 'Live Wire', color: '#ffe36b', tags: ['tech'],
    blurb: 'Mostly voltage, in a rubber suit, with opinions.',
    attrs: { wits: 2 }, mods: { charge: 3, resist: { shock: 0.25 } },
    traits: [
      { name: 'Capacitor', text: '+3 Charge, and you start every fight with 1 more.' },
      { name: 'Grounded', text: 'Shock damage barely touches you.' },
    ],
    drawback: { name: 'Not Much to Patch', text: 'Anything you eat, drink or stick on yourself to heal restores 30% less.' },
    flavour: 'You hum. Constantly. It is the most interesting thing about you and it is a sixty-cycle whine.',
  },
  {
    id: 'mouthpiece', name: 'Mouthpiece', color: '#ff7ab8', tags: ['showman'],
    blurb: 'Teeth, lungs and a microphone where the modesty should be.',
    attrs: { swagger: 3 }, mods: { viewers: 25 },
    traits: [
      { name: 'Projection', text: 'You gain 25% more viewers from everything.' },
      { name: 'Catchphrase', text: 'Your first kill in every fight is worth double the viewers.' },
    ],
    drawback: { name: 'No Inside Voice', text: 'You cannot sneak.' },
    flavour: 'Finally, a face for television and a volume for stadiums. You will never surprise anything again.',
  },
  {
    id: 'lampmoth', name: 'Lampmoth', color: '#cfe2ff', tags: ['caster'],
    blurb: 'Dusty wings, enormous eyes and a troubling relationship with anything that glows.',
    attrs: { wits: 2, finesse: 1 }, mods: { mana: 8, hp: -15, resist: { fire: 1.25 } },
    traits: [
      { name: 'Wingspan', text: 'Your spells reach 1 tile further.' },
      { name: 'Night Feeder', text: '+8 Mana, and it comes back twice as fast while exploring.' },
    ],
    drawback: { name: 'Powdery', text: '15 fewer hit points, and fire does 25% more damage to you.' },
    flavour: 'You are a moth now. You will be drawn to the light. The light is on fire. I look forward to it.',
  },
  {
    id: 'carry_on', name: 'Carry-on', color: '#9fd18a', tags: ['trader', 'tank'], joke: true,
    blurb: 'A suitcase with legs. Hard shell, soft lining, enormous capacity, no shoes.',
    attrs: { grit: 1, might: 1 }, mods: { bag: 8, armor: 2, speed: -10 },
    traits: [
      { name: 'Expandable', text: '8 more bag slots.' },
      { name: 'Hard Shell', text: '+2 armour, off every hit you take.' },
    ],
    drawback: { name: 'Little Legs', text: 'You move 10% slower, and nothing made for feet will go on yours.' },
    noSlots: ['feet'],
    flavour: 'You are luggage. You may contain liquids over one hundred millilitres. Please keep yourself with you at all times.',
  },
];

const BY_ID = new Map(SPECIES.map((d) => [d.id, d]));

export function speciesDef(id: string | null | undefined): SpeciesDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
