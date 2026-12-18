import { classDef } from '../content/classes';
import type { Mods } from '../content/items';
import { perkDef } from '../content/perks';
import { SKILL_TIER_1, SKILL_TIER_2 } from '../content/skills';
import { speciesDef } from '../content/species';
import { BAG_SLOTS, GUARD_MAX } from '../core/rules';
import type { Actor, AttrId, Attrs, DamageType, EquipSlot, KnownAbility, SkillId } from '../core/types';

/**
 * Questions about what a crawler is: attributes, skills, perks, species and
 * class (docs/PRD.md sections 5.5 and 5.13). Nothing in here changes anything;
 * the things that do are in sim/build.ts.
 */

export const ATTR_START = 5;

export function startingAttrs(): Attrs {
  return { might: ATTR_START, finesse: ATTR_START, wits: ATTR_START, grit: ATTR_START, swagger: ATTR_START };
}

/** The build fields of a new actor. Mobs get the same, and never use them. */
export function blankBuild(): Pick<
  Actor,
  'attrs' | 'attrPoints' | 'skills' | 'perks' | 'perkPicks' | 'perkOffer' | 'abilities' | 'species' | 'cls' | 'clsLevel' | 'fight' | 'redirectTo' | 'mimic'
> {
  return {
    attrs: startingAttrs(),
    attrPoints: 0,
    skills: {},
    perks: [],
    perkPicks: 0,
    perkOffer: null,
    abilities: [],
    species: null,
    cls: null,
    clsLevel: 0,
    fight: {},
    redirectTo: null,
    mimic: null,
  };
}

/** How far an attribute is above (or below) where everybody starts. */
export function over(a: Actor, id: AttrId): number {
  return a.attrs[id] - ATTR_START;
}

export function skillLevel(a: Actor, id: SkillId | undefined): number {
  return id ? (a.skills[id]?.level ?? 1) : 1;
}

/** Has the technique a skill unlocks at level 5 (tier 1) or 10 (tier 2). */
export function hasTechnique(a: Actor, id: SkillId | undefined, tier: 1 | 2): boolean {
  return skillLevel(a, id) >= (tier === 1 ? SKILL_TIER_1 : SKILL_TIER_2);
}

export function hasPerk(a: Actor, id: string): boolean {
  return a.perks.includes(id);
}

export function isSpecies(a: Actor, id: string): boolean {
  return a.species === id;
}

export function isClass(a: Actor, id: string): boolean {
  return a.cls === id;
}

export function knownAbility(a: Actor, id: string): KnownAbility | null {
  return a.abilities.find((k) => k.id === id) ?? null;
}

const SUMMED = ['hp', 'armor', 'dodge', 'accuracy', 'damage', 'melee', 'ranged', 'ap', 'speed', 'initiative', 'stealth', 'mana', 'charge', 'bag', 'viewers', 'xp'] as const;

export function addMods(into: Mods, from: Mods | undefined): void {
  if (!from) return;
  for (const key of SUMMED) {
    const v = from[key];
    if (v) into[key] = (into[key] ?? 0) + v;
  }
  if (from.resist) {
    into.resist ??= {};
    for (const [type, mult] of Object.entries(from.resist) as [DamageType, number][]) {
      into.resist[type] = (into.resist[type] ?? 1) * mult;
    }
  }
}

/** The plain numbers a crawler's perks, species and class add up to. */
export function buildMods(a: Actor): Mods {
  const out: Mods = {};
  for (const id of a.perks) addMods(out, perkDef(id)?.mods);
  addMods(out, speciesDef(a.species)?.mods);
  addMods(out, classDef(a.cls)?.mods);
  return out;
}

export function bagSize(a: Actor): number {
  return BAG_SLOTS + (buildMods(a).bag ?? 0);
}

/** The most that guarding can take off a hit. */
export function guardMax(a: Actor): number {
  return isClass(a, 'stunt_double') ? 0.7 : GUARD_MAX;
}

/** Equipment slots this body cannot use. */
export function blockedSlots(a: Actor): EquipSlot[] {
  return speciesDef(a.species)?.noSlots ?? [];
}

/** Percent bonus to viewers gained, from Swagger, Showmanship, perks and species. */
export function viewerBonus(a: Actor): number {
  return 4 * over(a, 'swagger') + 3 * (skillLevel(a, 'showmanship') - 1) + (buildMods(a).viewers ?? 0);
}

/** Percent chance of picking a lock, before Master Key has its say. */
export function lockChance(a: Actor): number {
  return Math.max(10, Math.min(95, 35 + 6 * (skillLevel(a, 'lockpicking') - 1) + 3 * over(a, 'finesse')));
}

/** "Kiln-born Janitor", or "Human, no class". */
export function buildTitle(a: Actor): string {
  const species = speciesDef(a.species);
  const cls = classDef(a.cls);
  if (!species && !cls) return 'Human, no class';
  return `${species?.name ?? 'Human'} ${cls?.name ?? '(no class)'}`;
}
