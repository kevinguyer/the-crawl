import type { StatusId, Tier } from '../core/types';
import type { ItemKind, Mods } from './items';

/**
 * Affixes: the prefix and suffix an item rolls on top of its base type
 * (docs/PRD.md section 5.8). Rarity decides how many an item gets.
 */

export interface AffixDef {
  id: string;
  /** "Serrated" goes in front of the name, "of Spite" goes after it. */
  position: 'prefix' | 'suffix';
  label: string;
  /** Which kinds of item can roll it. */
  on: 'weapon' | 'armor' | 'any';
  minTier?: Tier;
  mods?: Mods;
  /** Weapons only: a status the weapon's attack may now apply. */
  status?: { id: StatusId; chance: number; turns: number };
  /** Weapons only: change to the attack's action point cost. */
  apCost?: number;
  weight?: number;
  /** Something wrong with the item. Flaws never roll normally: they turn up on unidentified finds. */
  flaw?: boolean;
}

export const AFFIXES: AffixDef[] = [
  // Weapon prefixes
  { id: 'sharpened', position: 'prefix', label: 'Sharpened', on: 'weapon', mods: { damage: 2 }, weight: 2 },
  { id: 'balanced', position: 'prefix', label: 'Balanced', on: 'weapon', mods: { accuracy: 6 }, weight: 2 },
  { id: 'heavy', position: 'prefix', label: 'Heavy', on: 'weapon', mods: { damage: 4, accuracy: -6 } },
  { id: 'serrated', position: 'prefix', label: 'Serrated', on: 'weapon', status: { id: 'bleed', chance: 0.3, turns: 2 } },
  { id: 'scorching', position: 'prefix', label: 'Scorching', on: 'weapon', status: { id: 'burning', chance: 0.25, turns: 2 } },
  { id: 'frosted', position: 'prefix', label: 'Frosted', on: 'weapon', status: { id: 'chilled', chance: 0.25, turns: 2 } },
  { id: 'leaky', position: 'prefix', label: 'Leaky', on: 'weapon', status: { id: 'poisoned', chance: 0.3, turns: 3 } },
  { id: 'live_wire', position: 'prefix', label: 'Live-Wire', on: 'weapon', minTier: 'prime', status: { id: 'stunned', chance: 0.12, turns: 1 } },
  { id: 'cursed', position: 'prefix', label: 'Hexing', on: 'weapon', status: { id: 'hexed', chance: 0.3, turns: 2 } },
  { id: 'lightweight', position: 'prefix', label: 'Lightweight', on: 'weapon', minTier: 'prime', apCost: -1, mods: { damage: -1 }, weight: 0.6 },
  // Armour prefixes
  { id: 'padded', position: 'prefix', label: 'Padded', on: 'armor', mods: { armor: 1 }, weight: 2 },
  { id: 'reinforced', position: 'prefix', label: 'Reinforced', on: 'armor', minTier: 'prime', mods: { armor: 2 } },
  { id: 'hearty', position: 'prefix', label: 'Hearty', on: 'armor', mods: { hp: 10 }, weight: 2 },
  { id: 'lucky', position: 'prefix', label: 'Lucky', on: 'armor', mods: { dodge: 4 } },
  { id: 'quiet', position: 'prefix', label: 'Quiet', on: 'armor', mods: { stealth: 2 } },
  { id: 'fireproofed', position: 'prefix', label: 'Fireproofed', on: 'armor', mods: { resist: { fire: 0.7 } } },
  { id: 'insulated', position: 'prefix', label: 'Insulated', on: 'armor', mods: { resist: { shock: 0.7, cold: 0.7 } } },
  { id: 'sealed', position: 'prefix', label: 'Sealed', on: 'armor', mods: { resist: { toxic: 0.7 } } },
  { id: 'warded', position: 'prefix', label: 'Warded', on: 'armor', mods: { resist: { arcane: 0.7 } } },
  // Suffixes
  { id: 'of_vigor', position: 'suffix', label: 'of Vigor', on: 'any', mods: { hp: 8 }, weight: 2 },
  { id: 'of_spite', position: 'suffix', label: 'of Spite', on: 'any', mods: { damage: 1 }, weight: 2 },
  { id: 'of_accuracy', position: 'suffix', label: 'of Paying Attention', on: 'any', mods: { accuracy: 4 }, weight: 2 },
  { id: 'of_the_coward', position: 'suffix', label: 'of the Coward', on: 'any', mods: { dodge: 5 } },
  { id: 'of_deflection', position: 'suffix', label: 'of Deflection', on: 'any', mods: { armor: 1 } },
  { id: 'of_haste', position: 'suffix', label: 'of Haste', on: 'any', mods: { speed: 8 } },
  { id: 'of_the_night_shift', position: 'suffix', label: 'of the Night Shift', on: 'any', mods: { stealth: 2 } },
  { id: 'of_the_understudy', position: 'suffix', label: 'of the Eager', on: 'any', mods: { initiative: 3 } },
  { id: 'of_overtime', position: 'suffix', label: 'of Overtime', on: 'any', minTier: 'marquee', mods: { ap: 1 }, weight: 0.5 },
  // Flaws
  { id: 'bent', position: 'prefix', label: 'Bent', on: 'weapon', mods: { accuracy: -8 }, flaw: true },
  { id: 'recalled', position: 'prefix', label: 'Recalled', on: 'weapon', mods: { damage: -2 }, flaw: true },
  { id: 'dented', position: 'prefix', label: 'Dented', on: 'armor', mods: { armor: -1 }, flaw: true },
  { id: 'itchy', position: 'prefix', label: 'Itchy', on: 'armor', mods: { dodge: -4 }, flaw: true },
  { id: 'of_regret', position: 'suffix', label: 'of Regret', on: 'any', mods: { hp: -8 }, flaw: true },
  { id: 'of_the_slouch', position: 'suffix', label: 'of the Slouch', on: 'any', mods: { initiative: -3, speed: -6 }, flaw: true },
];

const BY_ID = new Map(AFFIXES.map((a) => [a.id, a]));

export function affixDef(id: string): AffixDef | undefined {
  return BY_ID.get(id);
}

/** Can an item of this kind roll this affix? */
export function affixFits(affix: AffixDef, kind: ItemKind): boolean {
  if (kind === 'consumable' || kind === 'trinket') return false;
  if (affix.on === 'any') return true;
  if (affix.on === 'weapon') return kind === 'weapon';
  return kind !== 'weapon';
}
