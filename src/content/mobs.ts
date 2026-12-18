import type { AttackDef, DamageType, MobRole, SlamDef, StatusId } from '../core/types';

/**
 * Mob roster: seven per theme (docs/PRD.md section 5.12). Fodder walks up and
 * hits you, a bruiser winds up area attacks, a skirmisher hits and backs off,
 * a ranged mob keeps its distance, a caster curses you and props up its
 * friends, and an ambusher looks like furniture until you are next to it.
 * Bosses are in content/bosses.ts. Stats here are for floor 1 and are scaled
 * up by depth when a mob is spawned.
 */

export interface MobDef {
  id: string;
  name: string;
  glyph: string;
  color: string;
  theme: string;
  role: MobRole;
  /** Points this mob costs out of a floor's difficulty budget. */
  cost: number;
  hp: number;
  ap: number;
  dodge: number;
  armor: number;
  initiative: number;
  /** How far it notices a crawler, in tiles. */
  perception: number;
  /** Wandering speed outside combat, tiles per second. */
  speed: number;
  xp: number;
  attack: AttackDef;
  /** A telegraphed area attack, announced one turn before it lands. */
  slam?: SlamDef;
  /** Damage multipliers by type: under 1 resists, over 1 is weak to it. */
  resist?: Partial<Record<DamageType, number>>;
  /** Casters: what it does for a friend in trouble. 'heal' patches one up, 'rally' gives one extra action points. */
  support?: { kind: 'heal' | 'rally'; name: string; verb: string };
  desc: string;
}

type Role = Exclude<MobRole, 'boss'>;

const ROLE_BASE: Record<Role, Pick<MobDef, 'cost' | 'hp' | 'ap' | 'dodge' | 'armor' | 'initiative' | 'perception' | 'speed' | 'xp'>> = {
  fodder: { cost: 1, hp: 12, ap: 6, dodge: 5, armor: 0, initiative: 4, perception: 6, speed: 3, xp: 5 },
  bruiser: { cost: 3, hp: 34, ap: 5, dodge: 0, armor: 1, initiative: 2, perception: 5, speed: 2, xp: 18 },
  skirmisher: { cost: 2, hp: 16, ap: 7, dodge: 20, armor: 0, initiative: 7, perception: 7, speed: 4, xp: 10 },
  ranged: { cost: 2, hp: 14, ap: 6, dodge: 10, armor: 0, initiative: 5, perception: 7, speed: 2.5, xp: 10 },
  caster: { cost: 3, hp: 15, ap: 6, dodge: 10, armor: 0, initiative: 5, perception: 7, speed: 2.5, xp: 14 },
  ambusher: { cost: 2, hp: 18, ap: 7, dodge: 15, armor: 0, initiative: 8, perception: 2, speed: 3, xp: 12 },
};

const ROLE_ATTACK: Record<Role, Pick<AttackDef, 'kind' | 'range' | 'apCost' | 'accuracy' | 'damage'>> = {
  fodder: { kind: 'melee', range: 1, apCost: 4, accuracy: 70, damage: [2, 4] },
  bruiser: { kind: 'melee', range: 1, apCost: 4, accuracy: 75, damage: [5, 9] },
  skirmisher: { kind: 'melee', range: 1, apCost: 3, accuracy: 80, damage: [3, 6] },
  ranged: { kind: 'ranged', range: 6, apCost: 3, accuracy: 65, damage: [3, 5] },
  caster: { kind: 'ranged', range: 5, apCost: 3, accuracy: 70, damage: [3, 6] },
  ambusher: { kind: 'melee', range: 1, apCost: 3, accuracy: 85, damage: [4, 7] },
};

interface MobSpec {
  id: string;
  name: string;
  glyph: string;
  color: string;
  role: Role;
  /** Casters: [kind, name, verb]. */
  support?: ['heal' | 'rally', string, string];
  /** Attack name and third-person verb, e.g. ['Bite', 'bites']. */
  attack: [string, string];
  damageType?: DamageType;
  status?: [StatusId, number, number];
  range?: number;
  slam?: [string, DamageType?];
  resist?: Partial<Record<DamageType, number>>;
  armor?: number;
  desc: string;
}

function build(theme: string, spec: MobSpec): MobDef {
  const attackBase = ROLE_ATTACK[spec.role];
  const damageType = spec.damageType ?? 'physical';
  const def: MobDef = {
    id: spec.id,
    name: spec.name,
    glyph: spec.glyph,
    color: spec.color,
    theme,
    role: spec.role,
    ...ROLE_BASE[spec.role],
    attack: {
      id: `${spec.id}.attack`,
      name: spec.attack[0],
      verb: spec.attack[1],
      ...attackBase,
      range: spec.range ?? attackBase.range,
      damageType,
    },
    desc: spec.desc,
  };
  if (spec.armor !== undefined) def.armor = spec.armor;
  if (spec.resist) def.resist = spec.resist;
  if (spec.status) def.attack.status = { id: spec.status[0], chance: spec.status[1], turns: spec.status[2] };
  if (spec.slam) def.slam = { name: spec.slam[0], damage: [10, 16], damageType: spec.slam[1] ?? damageType };
  if (spec.support) def.support = { kind: spec.support[0], name: spec.support[1], verb: spec.support[2] };
  return def;
}

const ROSTER: Record<string, MobSpec[]> = {
  intake: [
    { id: 'form_mite', name: 'Form Mite', glyph: 'm', color: '#d8d2b0', role: 'fodder', attack: ['Nibble', 'nibbles'], desc: 'A paperwork parasite. It has filed itself under "you".' },
    { id: 'disgruntled_clerk', name: 'Disgruntled Clerk', glyph: 'c', color: '#9fb4d9', role: 'skirmisher', attack: ['Paper Cut', 'paper-cuts'], status: ['bleed', 0.2, 2], desc: 'Fast, bitter, and three years from a pension it will never see.' },
    { id: 'stapler_drone', name: 'Stapler Drone', glyph: 'd', color: '#c9ced6', role: 'ranged', attack: ['Staple Burst', 'staples'], status: ['bleed', 0.25, 2], desc: 'Hovers at a distance and fastens things to other things. You are a thing.' },
    { id: 'queue_golem', name: 'Queue Golem', glyph: 'G', color: '#8f96a3', role: 'bruiser', attack: ['Shove', 'shoves'], slam: ['Now Serving'], desc: 'Stanchions and velvet rope, walking. It was here first.' },
    { id: 'paper_jam', name: 'Paper Jam', glyph: 'j', color: '#f0ead0', role: 'fodder', attack: ['Feed', 'feeds on'], status: ['bleed', 0.15, 2], desc: "A printer's revenge, loose on the floor and looking for fingers." },
    { id: 'notary', name: 'Notary Public', glyph: 'N', color: '#c7b8e6', role: 'caster', attack: ['Stamp of Disapproval', 'stamps'], damageType: 'arcane', status: ['hexed', 0.3, 2], support: ['heal', 'Countersign', 'countersigns the wounds of'], desc: 'Once it is stamped, it is official. You have been stamped VOID.' },
    { id: 'filing_cabinet', name: 'Filing Cabinet', glyph: 'F', color: '#7d8794', role: 'ambusher', attack: ['Drawer Slam', 'slams a drawer on'], armor: 1, desc: 'Four drawers, one of them teeth. It was a filing cabinet right up until you walked past it.' },
  ],
  overgrowth: [
    { id: 'creeper_vine', name: 'Creeper Vine', glyph: 'v', color: '#7bd15a', role: 'fodder', attack: ['Lash', 'lashes'], resist: { fire: 1.5 }, desc: 'A vine with opinions about personal space.' },
    { id: 'spore_hound', name: 'Spore Hound', glyph: 'h', color: '#c7e06a', role: 'skirmisher', attack: ['Bite', 'bites'], status: ['poisoned', 0.25, 4], resist: { fire: 1.5 }, desc: 'Mostly fungus, shaped like a dog out of habit.' },
    { id: 'pollinator', name: 'Pollinator', glyph: 'p', color: '#f2d24a', role: 'ranged', attack: ['Stinger Dart', 'darts'], damageType: 'toxic', status: ['poisoned', 0.3, 4], range: 5, desc: 'A bee the size of a terrier. It has a job and you are in the way of it.' },
    { id: 'compost_hulk', name: 'Compost Hulk', glyph: 'H', color: '#8a6b3a', role: 'bruiser', attack: ['Pummel', 'pummels'], slam: ['Mulch', 'toxic'], resist: { fire: 1.5, toxic: 0.5 }, desc: 'Everything that ever died on this deck, and it holds a grudge.' },
    { id: 'gnat_cloud', name: 'Gnat Cloud', glyph: 'g', color: '#b9c49a', role: 'fodder', attack: ['Swarm', 'swarms'], resist: { fire: 1.5 }, desc: 'Ten thousand gnats with one opinion, and the opinion is your eyes.' },
    { id: 'lapsed_mycologist', name: 'Lapsed Mycologist', glyph: 'M', color: '#d2b8e8', role: 'caster', attack: ['Spore Puff', 'puffs spores at'], damageType: 'toxic', status: ['poisoned', 0.35, 3], support: ['heal', 'Graft', 'grafts fresh growth onto'], resist: { fire: 1.5 }, desc: 'Came to study the fungus. Stayed. Is mostly fungus. Still takes notes.' },
    { id: 'snap_pod', name: 'Snap Pod', glyph: 'o', color: '#9be36a', role: 'ambusher', attack: ['Snap', 'snaps shut on'], status: ['bleed', 0.3, 2], resist: { fire: 1.5 }, desc: 'Looks like a seed pod. Is a mouth on a stalk, and patient about it.' },
  ],
  backlot: [
    { id: 'unpaid_extra', name: 'Unpaid Extra', glyph: 'e', color: '#d9c7a3', role: 'fodder', attack: ['Flail', 'flails at'], desc: 'Background talent. Wants a line. Will settle for your spleen.' },
    { id: 'stunt_double', name: 'Stunt Double', glyph: 's', color: '#e08a4f', role: 'skirmisher', attack: ['Flying Kick', 'kicks'], desc: 'Looks a bit like you from behind. Takes the hits you were supposed to.' },
    { id: 'boom_operator', name: 'Boom Operator', glyph: 'b', color: '#b9a6d9', role: 'ranged', attack: ['Boom Jab', 'jabs'], range: 4, status: ['stunned', 0.1, 1], desc: 'Twelve feet of pole and no regard for the shot.' },
    { id: 'prop_knight', name: 'Prop Knight', glyph: 'K', color: '#cfd6dd', role: 'bruiser', attack: ['Foam Sword', 'clobbers'], slam: ['Dramatic Finish'], armor: 2, desc: 'The armour is plywood. The sword is foam. The arm behind it is not.' },
    { id: 'laid_off_pyro', name: 'Laid-Off Pyrotechnician', glyph: 'y', color: '#ff9a4a', role: 'ranged', attack: ['Squib', 'sets a squib off on'], damageType: 'fire', status: ['burning', 0.25, 2], range: 5, desc: 'Let go between seasons. Kept the keys to the cage.' },
    { id: 'script_doctor', name: 'Script Doctor', glyph: 'S', color: '#e6d9a8', role: 'caster', attack: ['Rewrite', 'rewrites'], damageType: 'arcane', status: ['weakened', 0.3, 2], support: ['rally', 'Punch-Up', 'punches up the part of'], desc: 'Fixes scenes. In this draft you die in the second act.' },
    { id: 'wardrobe_mannequin', name: 'Wardrobe Mannequin', glyph: 'W', color: '#c2b6aa', role: 'ambusher', attack: ['Lunge', 'lunges at'], desc: 'It was not standing there in the last shot.' },
  ],
  coldchain: [
    { id: 'frostbitten_temp', name: 'Frostbitten Temp', glyph: 't', color: '#a8d4ec', role: 'fodder', attack: ['Cold Hands', 'grabs'], damageType: 'cold', status: ['chilled', 0.15, 2], resist: { cold: 0.5 }, desc: 'Agency staff. Nobody told it the shift ended.' },
    { id: 'rime_skitter', name: 'Rime Skitter', glyph: 'r', color: '#d6f1ff', role: 'skirmisher', attack: ['Ice Pick', 'stabs'], damageType: 'cold', status: ['chilled', 0.25, 2], resist: { cold: 0.5, fire: 1.5 }, desc: 'Lives in the frost on the pipes. Fast as a dropped glass.' },
    { id: 'sorting_drone', name: 'Sorting Drone', glyph: 'd', color: '#6fd0ff', role: 'ranged', attack: ['Label Zap', 'zaps'], damageType: 'shock', desc: 'It has scanned you and you are going in the bin marked DAMAGED.' },
    { id: 'feral_pallet_jack', name: 'Feral Pallet Jack', glyph: 'J', color: '#e7b53c', role: 'bruiser', attack: ['Ram', 'rams'], slam: ['Forklift Certified'], armor: 2, desc: 'Two tonnes of steel that learned to hate.' },
    { id: 'loose_reefer', name: 'Loose Reefer Unit', glyph: 'U', color: '#9fe0f2', role: 'bruiser', attack: ['Cold Shoulder', 'barges'], damageType: 'cold', status: ['chilled', 0.3, 2], slam: ['Flash Freeze', 'cold'], resist: { cold: 0.5, fire: 1.5 }, desc: 'A refrigeration unit, off its truck and on the warpath.' },
    { id: 'shift_lead', name: 'Shift Lead', glyph: 'L', color: '#e8e2a0', role: 'caster', attack: ['Write-Up', 'writes up'], damageType: 'arcane', status: ['hexed', 0.3, 2], support: ['rally', 'Mandatory Overtime', 'puts mandatory overtime on'], desc: 'Has a lanyard, a quota and nothing left to lose.' },
    { id: 'shrink_wrap', name: 'Shrink Wrap', glyph: 'w', color: '#dff4ff', role: 'ambusher', attack: ['Wrap', 'wraps'], status: ['stunned', 0.2, 1], resist: { fire: 1.5 }, desc: "A pallet's worth of cling film with a hunting instinct." },
  ],
  lowtide: [
    { id: 'boardwalk_gull', name: 'Boardwalk Gull', glyph: 'g', color: '#e8eef0', role: 'fodder', attack: ['Peck', 'pecks'], desc: 'It wants your chips. You have no chips. It has decided you are chips.' },
    { id: 'rust_eel', name: 'Rust Eel', glyph: 'e', color: '#d9773f', role: 'skirmisher', attack: ['Jolt', 'jolts'], damageType: 'shock', status: ['stunned', 0.1, 1], resist: { shock: 0.5 }, desc: 'Half fish, half frayed extension cord.' },
    { id: 'brine_spitter', name: 'Brine Spitter', glyph: 's', color: '#5fd6c2', role: 'ranged', attack: ['Brine Jet', 'sprays'], damageType: 'toxic', range: 5, desc: 'A water pistol game that came loose from its stall and kept the grudge.' },
    { id: 'prize_claw', name: 'Prize Claw', glyph: 'C', color: '#ff7ab0', role: 'bruiser', attack: ['Grab', 'grabs'], slam: ['Grand Prize'], desc: 'It never once held on to a plush toy. It will hold on to you.' },
    { id: 'ticket_tout', name: 'Ticket Tout', glyph: 'k', color: '#e8c15a', role: 'skirmisher', attack: ['Fleece', 'fleeces'], status: ['weakened', 0.2, 2], desc: 'Will sell you your own teeth, then knock them out to restock.' },
    { id: 'fortune_booth', name: 'Fortune Booth', glyph: 'f', color: '#c58cf0', role: 'caster', attack: ['Bad Fortune', 'foretells the end of'], damageType: 'arcane', status: ['hexed', 0.35, 2], support: ['rally', 'Lucky Numbers', 'reads lucky numbers to'], desc: 'A coin-operated oracle. Every fortune is the same one. You will not like it.' },
    { id: 'deck_chair', name: 'Deck Chair', glyph: 'h', color: '#f2e2b0', role: 'ambusher', attack: ['Fold', 'folds on'], status: ['bleed', 0.3, 2], desc: 'Nobody has ever folded one of these on purpose. This one folds itself.' },
  ],
  foreclosure: [
    { id: 'lawn_gnome', name: 'Lawn Gnome', glyph: 'n', color: '#e05a4f', role: 'fodder', attack: ['Shin Kick', 'kicks'], desc: 'Knee high, ceramic, and absolutely done with your shit.' },
    { id: 'process_server', name: 'Process Server', glyph: 'p', color: '#d9d2c0', role: 'skirmisher', attack: ['Serve Papers', 'serves'], status: ['hexed', 0.25, 2], desc: 'You have been served. Repeatedly. In the face.' },
    { id: 'sprinkler_turret', name: 'Sprinkler Turret', glyph: 'T', color: '#6fb7e8', role: 'ranged', attack: ['Pressure Wash', 'blasts'], damageType: 'cold', status: ['chilled', 0.2, 2], desc: 'Keeps the grass green and the neighbours off it.' },
    { id: 'hoa_enforcer', name: 'HOA Enforcer', glyph: 'E', color: '#c9a86a', role: 'bruiser', attack: ['Citation', 'cites'], slam: ['Final Notice'], desc: 'Clipboard. Polo shirt. Neck like a fire hydrant.' },
    { id: 'lawn_flamingo', name: 'Lawn Flamingo', glyph: 'f', color: '#ff8fc0', role: 'skirmisher', attack: ['Beak', 'spears'], status: ['bleed', 0.2, 2], desc: 'Pink, plastic, one leg, and much faster than that should allow.' },
    { id: 'watch_captain', name: 'Neighbourhood Watch Captain', glyph: 'W', color: '#b9d48a', role: 'caster', attack: ['Stern Letter', 'writes sternly to'], damageType: 'arcane', status: ['hexed', 0.3, 2], support: ['rally', 'Phone Tree', 'rings round for'], desc: 'Binoculars, a whistle and a list. You are on the list.' },
    { id: 'welcome_mat', name: 'Welcome Mat', glyph: '=', color: '#b58a5a', role: 'ambusher', attack: ['Trip', 'trips'], status: ['stunned', 0.2, 1], desc: 'It says WELCOME. It does not mean it.' },
  ],
  boiler: [
    { id: 'soot_acolyte', name: 'Soot Acolyte', glyph: 'a', color: '#a89a8c', role: 'fodder', attack: ['Scald', 'scalds'], damageType: 'fire', status: ['burning', 0.15, 2], resist: { fire: 0.5, cold: 1.5 }, desc: 'Worships the furnace. Smells like it.' },
    { id: 'cinder_rat', name: 'Cinder Rat', glyph: 'r', color: '#ff7a3c', role: 'skirmisher', attack: ['Ember Bite', 'bites'], damageType: 'fire', status: ['burning', 0.25, 2], resist: { fire: 0.5, cold: 1.5 }, desc: 'On fire and fine with it.' },
    { id: 'valve_deacon', name: 'Valve Deacon', glyph: 'D', color: '#e0c7a0', role: 'ranged', attack: ['Steam Jet', 'vents steam at'], damageType: 'fire', status: ['burning', 0.2, 2], range: 5, resist: { fire: 0.5 }, desc: 'Opens valves in the name of the Boiler. Points them at heretics.' },
    { id: 'boilerplate', name: 'Boilerplate', glyph: 'B', color: '#d9822b', role: 'bruiser', attack: ['Hammer Arm', 'hammers'], slam: ['Pressure Release', 'fire'], armor: 2, resist: { fire: 0.5, shock: 1.5 }, desc: 'A riveted tank on legs. The gauge on its chest is in the red.' },
    { id: 'collection_plate', name: 'Collection Plate', glyph: 'o', color: '#e8c36a', role: 'skirmisher', attack: ['Tithe', 'tithes'], status: ['bleed', 0.25, 2], resist: { fire: 0.5 }, desc: 'A spinning brass disc with a sharpened rim. It takes ten percent. Of you.' },
    { id: 'stoker_cantor', name: 'Stoker Cantor', glyph: 'C', color: '#f2b08a', role: 'caster', attack: ['Hymn of Heat', 'sings heat at'], damageType: 'fire', status: ['burning', 0.3, 2], support: ['heal', 'Benediction', 'sings a benediction over'], resist: { fire: 0.5, cold: 1.5 }, desc: 'Sings the pressure up. The pipes sing back.' },
    { id: 'scald', name: 'Scald', glyph: 's', color: '#f4f0e6', role: 'ambusher', attack: ['Scald', 'scalds'], damageType: 'fire', status: ['burning', 0.4, 2], resist: { fire: 0.5, cold: 1.5 }, desc: 'A gout of live steam that learned to wait behind the grilles.' },
  ],
};

export const MOBS: MobDef[] = Object.entries(ROSTER).flatMap(([theme, specs]) =>
  specs.map((spec) => build(theme, spec)),
);

const BY_ID = new Map(MOBS.map((m) => [m.id, m]));

/** Bosses are mobs too. They register themselves here so that anything that looks a mob up by id finds them. */
export function registerMob(def: MobDef): void {
  BY_ID.set(def.id, def);
}

export function mobDef(id: string): MobDef | undefined {
  return BY_ID.get(id);
}

/** The ordinary roster of a theme: no bosses. */
export function mobsForTheme(themeId: string): MobDef[] {
  return MOBS.filter((m) => m.theme === themeId);
}
