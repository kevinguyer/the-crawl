import type { AttrId, SkillId, Tier } from '../core/types';

/**
 * Starting kits (docs/PRD.md section 5.14): one is picked at the start of a
 * run. Three are there from the first run; the rest are lifetime unlocks
 * (content/unlocks.ts). A kit is a small head start in one direction, never a
 * build by itself.
 */
export interface KitDef {
  id: string;
  name: string;
  /** What is in it, in plain words. */
  blurb: string;
  /** BARKER's opinion of it. */
  barker: string;
  /** Gear in here is put on straight away. */
  items: { defId: string; qty?: number; tier?: Tier }[];
  credits?: number;
  scrap?: number;
  viewers?: number;
  attrs?: Partial<Record<AttrId, number>>;
  /** Skill levels to start at. */
  skills?: Partial<Record<SkillId, number>>;
  /** Abilities known from the start. */
  abilities?: string[];
}

export const DEFAULT_KIT = 'standard';

export const KITS: KitDef[] = [
  {
    id: 'standard', name: 'Standard Issue',
    blurb: 'Two Stim Patches and a firm handshake.',
    barker: 'What everybody gets. Legal made us give you something. Legal did not say it had to be any fucking use.',
    items: [{ defId: 'stim_patch', qty: 2 }],
  },
  {
    id: 'brawler', name: 'Bar Fight Starter',
    blurb: 'A Chair Leg, a Trash Can Lid, one Stim Patch, +1 Might.',
    barker: 'A chair leg and a bin lid. You look like you lost a fight with a pub and came back for your teeth.',
    items: [{ defId: 'chair_leg' }, { defId: 'trash_can_lid' }, { defId: 'stim_patch' }],
    attrs: { might: 1 },
  },
  {
    id: 'scrounger', name: 'Lost Property',
    blurb: 'Sneakers, two Gauze Rolls, 60 credits and 10 scrap.',
    barker: 'None of this is yours. All of it is now. The sneakers are still warm. Do not think about why.',
    items: [{ defId: 'sneakers' }, { defId: 'gauze', qty: 2 }],
    credits: 60,
    scrap: 10,
  },
  {
    id: 'night_school', name: 'Night School',
    blurb: 'You already know the spell Flick. Two Mana Tonics, +1 Wits.',
    barker: 'One term of evening classes and it thinks it is a wizard. It can light a fart from across the room. That is the whole syllabus.',
    items: [{ defId: 'mana_tonic', qty: 2 }],
    attrs: { wits: 1 },
    abilities: ['flick'],
  },
  {
    id: 'toolbox', name: 'Borrowed Toolbox',
    blurb: 'A Shock Baton gadget, two Battery Packs and 15 scrap.',
    barker: 'Borrowed. From a man who will not be needing it back, or his hands.',
    items: [{ defId: 'gadget_shock_baton' }, { defId: 'battery_pack', qty: 2 }],
    scrap: 15,
  },
  {
    id: 'influencer', name: 'Influencer Starter Pack',
    blurb: 'A Loud Shirt, two Glitter Bombs, +2 Swagger and 150 extra viewers from the first minute.',
    barker: 'It has a ring light. God help us all, it has a ring light, no shame, and its own arse on a banner.',
    items: [{ defId: 'loud_shirt', tier: 'select' }, { defId: 'glitter_bomb', qty: 2 }],
    attrs: { swagger: 2 },
    viewers: 150,
  },
  {
    id: 'hazard_pay', name: 'Hazard Pay',
    blurb: 'A Hard Hat, two Molotov Mocktails, two Shock Pucks, +1 Grit.',
    barker: 'For the crawler who has died enough times to start bringing their own fire. Kinky. Approved.',
    items: [{ defId: 'hard_hat' }, { defId: 'molotov_mocktail', qty: 2 }, { defId: 'shock_puck', qty: 2 }],
    attrs: { grit: 1 },
  },
  {
    id: 'light_fingers', name: 'Light Fingers',
    blurb: 'Slippers, two Smoke Sachets, and Stealth and Lockpicking at level 3.',
    barker: 'Count your teeth after it leaves the room. Then check your pants. It is thorough.',
    items: [{ defId: 'slippers' }, { defId: 'smoke_sachet', qty: 2 }],
    skills: { stealth: 3, lockpicking: 3 },
  },
  {
    id: 'old_money', name: 'Old Money',
    blurb: 'A Ring of Mild Vigor and 250 credits.',
    barker: 'Born with a silver spoon up it and never once thought to take it out. It has done this before and it will tell you so.',
    items: [{ defId: 'ring_vigor', tier: 'select' }],
    credits: 250,
  },
];

const BY_ID = new Map(KITS.map((k) => [k.id, k]));

export function kitDef(id: string | null | undefined): KitDef {
  return BY_ID.get(id ?? DEFAULT_KIT) ?? BY_ID.get(DEFAULT_KIT)!;
}
