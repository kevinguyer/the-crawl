import { classDef } from '../content/classes';
import { itemDef } from '../content/items';
import { kitDef, type KitDef } from '../content/kits';
import { speciesDef } from '../content/species';
import type { MemorialEntry } from '../core/events';
import { Rng } from '../core/rng';
import { EQUIP_SLOTS, leaderOf, TIERS, type Actor, type EstateSpec, type GameState, type ItemInstance, type RunLegacy, type Tier } from '../core/types';
import { addToBag, recompute, slotFor } from './gear';
import { makeItem } from './loot';
import { itemValue } from './services';

/**
 * What a run leaves behind (docs/PRD.md section 5.14): a fame score, an
 * Estate Box for the next crawler, and a line on the Memorial Wall. And what
 * a run starts with: a kit, and whatever the last one left.
 *
 * Nothing here touches the browser. The app keeps the profile; this works out
 * what goes into it.
 */

export interface Fame {
  total: number;
  parts: { label: string; value: number }[];
}

export function fameScore(s: GameState, finished: boolean): Fame {
  const st = s.stats;
  const parts = [
    { label: `${st.floors} floor${st.floors === 1 ? '' : 's'} cleared`, value: st.floors * 100 },
    { label: `${st.peakFollowers.toLocaleString('en-US')} followers at the peak`, value: Math.floor(st.peakFollowers / 10) },
    { label: `${s.achievements.earned.length} achievement${s.achievements.earned.length === 1 ? '' : 's'}`, value: s.achievements.earned.length * 15 },
    { label: `${st.bosses} boss${st.bosses === 1 ? '' : 'es'} killed`, value: st.bosses * 120 + st.floorBosses * 180 },
    { label: `${st.elites} elite${st.elites === 1 ? '' : 's'} killed`, value: st.elites * 25 },
    { label: `${st.kills} kill${st.kills === 1 ? '' : 's'}`, value: st.kills * 3 },
  ];
  if (finished) parts.push({ label: 'Walked out of floor 5', value: 500 });
  const kept = parts.filter((p) => p.value > 0);
  return { total: kept.reduce((sum, p) => sum + p.value, 0), parts: kept };
}

/** Fame needed for each tier of Estate Box. A finished run always leaves the best. */
export const ESTATE_TIERS: [number, Tier][] = [
  [1500, 'marquee'],
  [700, 'prime'],
  [250, 'select'],
  [0, 'stock'],
];

export function estateTier(fame: number, finished: boolean): Tier {
  if (finished) return 'marquee';
  return ESTATE_TIERS.find(([need]) => fame >= need)![1];
}

/** Things the dead crawler owned that could be handed on. */
function heirlooms(a: Actor): ItemInstance[] {
  const owned = [...EQUIP_SLOTS.map((slot) => a.equipment[slot]), ...a.inventory].filter((it): it is ItemInstance => !!it);
  return owned.filter((it) => {
    const def = itemDef(it.defId);
    return def.kind !== 'consumable' && !def.bound && !def.sponsor;
  });
}

/** Work out what this crawler leaves for the next one. */
export function buildEstate(s: GameState, fame: number, finished: boolean): EstateSpec {
  const a = leaderOf(s);
  const rng = new Rng(s.rng.loot);
  const pool = heirlooms(a);
  let heirloom: ItemInstance | null = null;
  let damaged = false;
  if (pool.length > 0) {
    const picked = rng.weighted(pool, (it) => Math.max(1, itemValue(it)));
    heirloom = { ...picked, affixes: [...picked.affixes], qty: 1 };
    delete heirloom.unidentified;
    delete heirloom.usedOnFloor;
    // It is a head start, not the run: what was made for the deep floors comes back made for the shallow ones.
    heirloom.level = Math.max(1, Math.ceil(heirloom.level / 2));
    if (rng.chance(0.4)) {
      // It has been through a lot.
      if (heirloom.affixes.length > 0) {
        heirloom.affixes.pop();
        damaged = true;
      } else if (TIERS.indexOf(heirloom.tier) > TIERS.indexOf('stock') && !itemDef(heirloom.defId).sig) {
        heirloom.tier = TIERS[TIERS.indexOf(heirloom.tier) - 1]!;
        damaged = true;
      }
    }
  }
  return { tier: estateTier(fame, finished), from: a.name, fame, heirloom, damaged };
}

export function crawlerTitle(a: Actor): string {
  const species = speciesDef(a.species);
  const cls = classDef(a.cls);
  if (!species && !cls) return 'Human, no class';
  return `${species?.name ?? 'Human'} ${cls?.name ?? '(no class)'}`;
}

const OBITUARIES: Record<'collapse' | 'self' | 'hazard' | 'mob' | 'finished', string[]> = {
  collapse: [
    'Had {time} to find a staircase. Found the floor instead, briefly, with their face.',
    'Punctual to the last. The floor fucked off without them anyway.',
    'Survived everything on floor {depth} except floor {depth}.',
  ],
  self: [
    'Nobody else laid a finger on them. Nobody else needed to. A real self-starter.',
    'Read none of the instructions. Is now a warning in them, with a diagram.',
    'Cause of death: {cause}. We checked twice. It is still fucking funny.',
  ],
  hazard: [
    'Fought everything that moved, and got their arse handed to them by something that did not.',
    'The floor did it. {theme} has been killing people longer than anything living on it.',
    'Was told about {cause}. Was told twice. Died looking genuinely surprised, the dozy sod.',
  ],
  mob: [
    'Killed by {cause}, which is going on a lunchbox.',
    'Had {followers} followers. Every one of them watched {cause} happen, and most of them clapped.',
    'Got as far as floor {depth}, and then met {cause}, and then met the mop.',
    'Fought {kills} things and beat all but one of them. It only takes the one, sweetheart.',
  ],
  finished: [
    'Walked out of floor 5 on their own legs. We are looking into how, and who to sack.',
    'Five floors, {kills} kills, {followers} followers, and not one decent death. Shameful. Selfish, really.',
    'Finished the season alive. The audience came to watch somebody get fucked up and has asked for its money back.',
  ],
};

const HAZARD_CAUSES = ['brush fire', 'spore cloud', 'steam valve', 'tide'];

function obituary(s: GameState, finished: boolean, cause: string): string {
  const kind = finished
    ? 'finished'
    : /collapse|went down with the floor/.test(cause)
      ? 'collapse'
      : cause.startsWith('their own')
        ? 'self'
        : HAZARD_CAUSES.some((h) => cause.includes(h))
          ? 'hazard'
          : 'mob';
  const line = new Rng(s.rng.misc).pick(OBITUARIES[kind]);
  const minutes = Math.round(s.clock.totalMs / 60000);
  const subs: Record<string, string> = {
    cause,
    depth: String(s.floor.depth),
    theme: s.floor.themeName,
    kills: String(s.stats.kills),
    followers: s.stats.peakFollowers.toLocaleString('en-US'),
    time: `${minutes} minutes`,
  };
  const text = line.replace(/\{(\w+)\}/g, (_, key: string) => subs[key] ?? '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function memorialEntry(s: GameState, finished: boolean, fame: number): MemorialEntry {
  const a = leaderOf(s);
  const cause = finished ? 'walked out' : (s.stats.causeOfDeath ?? 'unknown causes');
  return {
    name: a.name,
    title: crawlerTitle(a),
    level: a.level,
    depth: s.floor.depth,
    theme: s.floor.themeName,
    outcome: finished ? 'finished' : 'died',
    cause,
    obituary: obituary(s, finished, cause),
    fame,
    followers: s.stats.peakFollowers,
    kills: s.stats.kills,
    bosses: s.stats.bosses,
    seed: s.runSeed,
  };
}

// ---------------------------------------------------------------- starting a run

const NO_KIT: KitDef = { id: 'none', name: 'Nothing', blurb: '', barker: '', items: [] };

/** Hand a new crawler its kit and whatever the last one left. Called once, before the first floor is announced. */
export function applyLegacy(s: GameState, legacy: RunLegacy): void {
  const a = leaderOf(s);
  // A run started with no legacy at all (a test, a bare seed) gets no kit either.
  const kit = legacy.kit ? kitDef(legacy.kit) : NO_KIT;
  s.legacy = { kit: kit.id, estateFrom: null, locked: [...(legacy.locked ?? [])] };

  for (const entry of kit.items) {
    const def = itemDef(entry.defId);
    const item = makeItem(s.nextItemUid++, def.id, entry.tier ?? def.tier ?? def.minTier ?? 'stock', 1, [], entry.qty ?? 1);
    if (!addToBag(a, item)) continue;
    const slot = slotFor(a, item);
    if (slot && !a.equipment[slot]) {
      a.inventory = a.inventory.filter((it) => it !== item);
      a.equipment[slot] = item;
    }
  }
  for (const [attr, by] of Object.entries(kit.attrs ?? {})) a.attrs[attr as keyof Actor['attrs']] += by ?? 0;
  for (const [skill, level] of Object.entries(kit.skills ?? {})) a.skills[skill as keyof Actor['skills']] = { level: level ?? 1, xp: 0 };
  for (const id of kit.abilities ?? []) if (!a.abilities.some((k) => k.id === id)) a.abilities.push({ id, level: 1, uses: 0, cooldown: 0 });
  s.party.credits += kit.credits ?? 0;
  s.party.scrap += kit.scrap ?? 0;
  s.party.viewers += kit.viewers ?? 0;
  recompute(a);
  a.hp = a.hpMax;
  a.mana = a.manaMax;
  a.charge = a.chargeMax;

  const estate = legacy.estate;
  if (estate) {
    s.legacy.estateFrom = estate.from;
    s.party.boxes.push({
      id: s.nextBoxId++,
      source: 'estate',
      tier: estate.tier,
      reason: `From the estate of ${estate.from}${estate.damaged ? '. Something in it has seen better days' : ''}`,
      depth: 1,
      from: estate.from,
      heirloom: estate.heirloom ? { ...estate.heirloom, uid: s.nextItemUid++ } : undefined,
    });
  }
}
