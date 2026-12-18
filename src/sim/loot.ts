import { AFFIXES, affixFits } from '../content/affixes';
import { ITEMS, type ItemDef } from '../content/items';
import { sponsorDef } from '../content/sponsors';
import type { Rng } from '../core/rng';
import { TIERS, type Box, type ItemInstance, type Tier } from '../core/types';

/**
 * Rolling loot (docs/PRD.md sections 5.8 and 5.9). Everything here is a pure
 * function of the random stream it is handed, so boxes and floors come out the
 * same for the same seed.
 */

export function tierRank(tier: Tier): number {
  return TIERS.indexOf(tier);
}

/** Chance that a piece of gear of this rarity is a rule-bending signature item. */
const SIGNATURE_CHANCE: Record<Tier, number> = { scrap: 0, stock: 0, select: 0.2, prime: 0.5, marquee: 1, apex: 1 };

// Sponsor merchandise never turns up in ordinary loot.
const LOOT = ITEMS.filter((d) => !d.sponsor);
const GEAR = LOOT.filter((d) => d.kind !== 'consumable');
const PLAIN_GEAR = GEAR.filter((d) => !d.sig);
const SIGNATURE_GEAR = GEAR.filter((d) => d.sig);
const CONSUMABLES = LOOT.filter((d) => d.kind === 'consumable');
const FLAWS = AFFIXES.filter((a) => a.flaw);

/** Chance that gear found lying about has not been looked at properly, from floor 2 on. */
const UNIDENTIFIED_CHANCE: Record<Tier, number> = { scrap: 0, stock: 0.25, select: 0.6, prime: 0.8, marquee: 0.8, apex: 0.8 };
/** Chance that an unidentified find has something wrong with it. */
const FLAW_CHANCE = 0.25;

export function makeItem(uid: number, defId: string, tier: Tier, level: number, affixes: string[] = [], qty = 1): ItemInstance {
  return { uid, defId, tier, level, affixes, qty };
}

/** Select gear gets one affix; Prime and better get a prefix and a suffix. */
export function rollAffixes(rng: Rng, def: ItemDef, tier: Tier): string[] {
  const rank = tierRank(tier);
  if (rank < tierRank('select')) return [];
  const fits = AFFIXES.filter((a) => !a.flaw && affixFits(a, def.kind) && tierRank(a.minTier ?? 'scrap') <= rank);
  const prefixes = fits.filter((a) => a.position === 'prefix');
  const suffixes = fits.filter((a) => a.position === 'suffix');
  const pick = (pool: typeof fits) => (pool.length > 0 ? rng.weighted(pool, (a) => a.weight ?? 1).id : null);
  const out: (string | null)[] = [];
  if (rank >= tierRank('prime')) out.push(pick(prefixes), pick(suffixes));
  else out.push(rng.chance(0.5) ? pick(prefixes) : pick(suffixes));
  return out.filter((id): id is string => id !== null);
}

export interface GearRoll {
  tier: Tier;
  level: number;
  /** Overrides the usual chance of a signature item for the tier. */
  signatureChance?: number;
  /** Item ids not to roll: signature items the crawler already has. */
  exclude?: Set<string>;
}

export function rollGear(rng: Rng, uid: number, roll: GearRoll): ItemInstance {
  const rank = tierRank(roll.tier);
  const chance = roll.signatureChance ?? SIGNATURE_CHANCE[roll.tier];
  let def: ItemDef | null = null;
  if (chance > 0 && rng.chance(chance)) {
    const pool = SIGNATURE_GEAR.filter((d) => tierRank(d.minTier ?? 'select') <= rank && !roll.exclude?.has(d.id));
    if (pool.length > 0) def = rng.weighted(pool, (d) => d.weight ?? 1);
  }
  def ??= rng.weighted(PLAIN_GEAR, (d) => d.weight ?? 1);
  return makeItem(uid, def.id, roll.tier, roll.level, rollAffixes(rng, def, roll.tier));
}

/** One consumable no rarer than `maxTier`. */
export function rollConsumable(rng: Rng, uid: number, maxTier: Tier, level: number): ItemInstance {
  const rank = tierRank(maxTier);
  const pool = CONSUMABLES.filter((d) => tierRank(d.tier ?? 'scrap') <= rank);
  // Rule-benders in a bottle are rare even where they are allowed.
  const def = rng.weighted(pool, (d) => (d.sig ? 0.4 : (d.weight ?? 1)));
  return makeItem(uid, def.id, def.tier ?? 'scrap', level);
}

export interface BoxContents {
  items: ItemInstance[];
  credits: number;
}

function lower(tier: Tier): Tier {
  return TIERS[Math.max(0, tierRank(tier) - 1)]!;
}

/** What is inside a box. Contents are rolled when it is opened, for the floor it was earned on. */
export function rollBox(rng: Rng, box: Box, nextUid: () => number, exclude: Set<string> = new Set()): BoxContents {
  const level = box.depth;
  const items: ItemInstance[] = [];
  const taken = new Set(exclude);
  const gear = (tier: Tier, signatureChance?: number) => {
    const item = rollGear(rng, nextUid(), { tier, level, signatureChance, exclude: taken });
    taken.add(item.defId);
    items.push(item);
  };
  const consumables = (count: number, maxTier: Tier) => {
    for (let n = 0; n < count; n++) items.push(rollConsumable(rng, nextUid(), maxTier, level));
  };
  const extras = (list: { defId: string; qty?: number }[] | undefined) => {
    for (const extra of list ?? []) {
      const def = ITEMS.find((d) => d.id === extra.defId);
      if (def) items.push(makeItem(nextUid(), def.id, def.tier ?? def.minTier ?? 'select', level, [], extra.qty ?? 1));
    }
  };
  let credits = 0;
  // Money in a box grows with the floor it came from, though not as fast as prices do.
  const deeper = (n: number) => Math.round(n * (1 + 0.35 * (Math.max(1, level) - 1)));

  if (box.source === 'fan') {
    // Fans send what they find funny: useful, odd, and now and then a prank.
    const roll = rng.float();
    if (roll < 0.15) {
      items.push(makeItem(nextUid(), 'glitter_bomb', 'scrap', level, [], 3));
      items.push(makeItem(nextUid(), 'stale_donut', 'scrap', level));
      credits = 1;
      return { items, credits };
    }
    if (roll < 0.45) gear(box.tier);
    else gear(lower(box.tier));
    consumables(rng.int(2, 3), box.tier);
    credits = rng.int(3, 10) * (tierRank(box.tier) + 1);
    return { items, credits: deeper(credits) };
  }

  if (box.source === 'estate') {
    // What they were carrying, and a little of what everybody gets.
    if (box.heirloom) {
      items.push({ ...box.heirloom, affixes: [...box.heirloom.affixes] });
      taken.add(box.heirloom.defId);
    }
    if (tierRank(box.tier) >= tierRank('prime')) gear(lower(box.tier));
    else if (!box.heirloom) gear(box.tier);
    consumables(tierRank(box.tier) >= tierRank('select') ? 2 : 1, box.tier);
    credits = rng.int(15, 30) * (tierRank(box.tier) + 1);
    return { items, credits };
  }

  if (box.source === 'sponsor') {
    // Branded, generous, and it comes with more of whatever they make.
    const sponsor = sponsorDef(box.sponsorId);
    gear(box.tier, Math.max(0.5, SIGNATURE_CHANCE[box.tier]));
    consumables(1, box.tier);
    extras(sponsor?.boxExtras);
    if ((box.nth ?? 0) === 0) extras(sponsor?.firstBoxExtras);
    credits = rng.int(20, 40) * (tierRank(box.tier) + 1);
    return { items, credits: deeper(credits) };
  }

  switch (box.tier) {
    case 'scrap':
      consumables(rng.int(1, 2), 'stock');
      credits = rng.int(2, 6);
      break;
    case 'stock':
      gear('stock');
      consumables(1, 'stock');
      credits = rng.int(5, 12);
      break;
    case 'select':
      gear('select');
      consumables(rng.int(1, 2), 'select');
      credits = rng.int(10, 20);
      break;
    case 'prime':
      gear('prime');
      gear('select');
      consumables(2, 'select');
      credits = rng.int(20, 40);
      break;
    case 'marquee':
      gear('marquee');
      gear('prime', 0.2);
      consumables(2, 'marquee');
      credits = rng.int(50, 80);
      break;
    case 'apex':
      gear('apex');
      gear('marquee');
      gear('prime', 0.2);
      consumables(3, 'marquee');
      credits = rng.int(120, 160);
      break;
  }
  return { items, credits: deeper(credits) };
}

/**
 * Gear found lying about: mostly plain, better on deeper floors and in vaults.
 * From floor 2 on, much of it is unidentified (docs/PRD.md section 5.8), and
 * some of that has something wrong with it.
 */
export function rollFloorGear(rng: Rng, uid: number, depth: number, vault: boolean): ItemInstance {
  const roll = rng.float() + (vault ? 0.25 : 0) + (depth - 1) * 0.04;
  const tier: Tier = roll > 1.05 ? 'prime' : roll > 0.7 ? 'select' : 'stock';
  const item = rollGear(rng, uid, { tier, level: depth, signatureChance: tier === 'prime' ? 0.3 : tier === 'select' ? 0.1 : 0 });
  if (depth >= 2 && rng.chance(UNIDENTIFIED_CHANCE[tier])) {
    item.unidentified = true;
    if (rng.chance(FLAW_CHANCE)) addFlaw(rng, item);
  }
  return item;
}

/** Give an item a flaw, in place of whatever affix was in that position. */
export function addFlaw(rng: Rng, item: ItemInstance): void {
  const def = ITEMS.find((d) => d.id === item.defId);
  if (!def) return;
  const fits = FLAWS.filter((a) => affixFits(a, def.kind));
  if (fits.length === 0) return;
  const flaw = rng.pick(fits);
  item.affixes = item.affixes.filter((id) => AFFIXES.find((a) => a.id === id)?.position !== flaw.position);
  item.affixes.push(flaw.id);
}

export function isFlawed(item: ItemInstance): boolean {
  return item.affixes.some((id) => FLAWS.some((a) => a.id === id));
}
