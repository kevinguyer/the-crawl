import { isLocked } from '../content/unlocks';
import { classDef, CLASSES } from '../content/classes';
import { findItemDef } from '../content/items';
import { SPECIES, speciesDef } from '../content/species';
import { TAG_PITCHES, WILDCARD_PITCHES, type Tag } from '../content/tags';
import { Rng } from '../core/rng';
import { ATTR_IDS, EQUIP_SLOTS, leaderOf, type Actor, type GameState, type RebrandOffer, type RebrandState } from '../core/types';
import { grantClassAbilities, learnAbility } from './build';
import { refuse, type Host } from './combat';
import { recompute } from './gear';
import { makeItem } from './loot';
import { styleShares } from './telemetry';
import { blockedSlots } from './traits';

/**
 * The Rebrand (docs/PRD.md section 5.13). At the intermission after floor 3,
 * marketing offers four species and four classes, weighted toward how the
 * crawler has actually been playing, with one wildcard in each list.
 */

interface Option {
  id: string;
  tags: Tag[];
  joke?: boolean;
}

const NO_DATA_PITCHES = [
  'Honestly? You have not done enough of anything for us to tell. We guessed.',
  'Nothing in your numbers says yes to this. Nothing says no, either. That is the nicest thing in your file.',
  'The data team shrugged at this one. All of them, at once. It was quite a sight.',
  'We ran out of things you are good at and there were still slots on the slide.',
];

/** Three that suit the numbers, and one that does not. */
function draw(rng: Rng, pool: Option[], shares: Record<Tag, number>): RebrandOffer[] {
  const fit = (o: Option) => o.tags.reduce((sum, tag) => sum + shares[tag], 0);
  const left = [...pool];
  const picks: RebrandOffer[] = [];
  while (picks.length < 3 && left.length > 0) {
    const pick = rng.weighted(left, (o) => 0.15 + fit(o));
    left.splice(left.indexOf(pick), 1);
    // Say why, by whichever of its tags the crawler leans on most.
    const tag = [...pick.tags].sort((x, y) => shares[y] - shares[x])[0]!;
    // Nothing in the numbers points at this one: say so, a different way each time.
    const shrug = NO_DATA_PITCHES.filter((line) => !picks.some((p) => p.why === line));
    const why = shares[tag] > 0 ? rng.pick(TAG_PITCHES[tag]).replace('{n}', String(Math.max(1, Math.round(shares[tag] * 100)))) : rng.pick(shrug);
    picks.push({ id: pick.id, wildcard: false, why });
  }
  if (left.length > 0) {
    // The wildcard: a joke if there is one left, otherwise whatever fits worst.
    const jokes = left.filter((o) => o.joke);
    const wild = jokes.length > 0 && rng.chance(0.6) ? rng.pick(jokes) : [...left].sort((x, y) => fit(x) - fit(y))[0]!;
    picks.push({ id: wild.id, wildcard: true, why: rng.pick(WILDCARD_PITCHES) });
  }
  return picks;
}

export function buildRebrand(s: GameState): RebrandState {
  const rng = new Rng(s.rng.show);
  const shares = styleShares(s);
  return {
    // What this player has not unlocked yet is not on the table (content/unlocks.ts).
    species: draw(rng, SPECIES.filter((d) => !isLocked(s.legacy.locked, 'species', d.id)), shares),
    classes: draw(rng, CLASSES.filter((d) => !isLocked(s.legacy.locked, 'class', d.id)), shares),
    pickedSpecies: null,
    pickedClass: null,
  };
}

/** Become something else. Attributes shift, and anything that no longer fits comes off. */
export function applySpecies(host: Host, a: Actor, id: string, wildcard = false): void {
  const def = speciesDef(id);
  if (!def) return;
  const s = host.state;
  a.species = def.id;
  a.color = def.color;
  for (const attr of ATTR_IDS) a.attrs[attr] = Math.max(1, a.attrs[attr] + (def.attrs[attr] ?? 0));
  if (def.id === 'mouthpiece') a.sneaking = false;
  const blocked = blockedSlots(a);
  for (const slot of EQUIP_SLOTS) {
    const item = a.equipment[slot];
    if (!item || !blocked.includes(slot)) continue;
    delete a.equipment[slot];
    host.giveItem(a, item);
  }
  const before = a.hpMax;
  recompute(a);
  if (a.hpMax > before) a.hp += a.hpMax - before;
  a.hp = Math.max(1, Math.min(a.hp, a.hpMax));
  a.mana = a.manaMax;
  a.charge = a.chargeMax;
  host.events.emit({ type: 'SpeciesChosen', actorId: a.id, id: def.id, name: def.name, wildcard });
  void s;
}

/** Take a job. The first ability comes with it, along with whatever the class hands out. */
export function applyClass(host: Host, a: Actor, id: string, wildcard = false): void {
  const def = classDef(id);
  if (!def) return;
  const s = host.state;
  a.cls = def.id;
  a.clsLevel = a.level;
  const before = a.hpMax;
  recompute(a);
  if (a.hpMax > before) a.hp += a.hpMax - before;
  a.mana = a.manaMax;
  a.charge = a.chargeMax;
  host.events.emit({ type: 'ClassChosen', actorId: a.id, id: def.id, name: def.name, wildcard });
  grantClassAbilities(host, a);
  for (const spell of def.grants?.spells ?? []) learnAbility(host, a, spell, 'class');
  for (const gift of def.grants?.items ?? []) {
    const item = findItemDef(gift.defId);
    if (item) host.giveItem(a, makeItem(s.nextItemUid++, item.id, gift.tier ?? item.tier ?? 'stock', s.floor.depth + 1, [], gift.qty ?? 1));
  }
  if (def.grants?.scrap) {
    s.party.scrap += def.grants.scrap;
    host.events.emit({ type: 'ScrapGained', amount: def.grants.scrap, reason: def.name });
  }
  recompute(a);
}

export function chooseSpecies(host: Host, id: string): void {
  const s = host.state;
  const rb = s.intermission?.rebrand;
  if (s.mode !== 'intermission' || !rb) return;
  if (rb.pickedSpecies) return refuse(host, 'You have already been rebuilt once today. Marketing does not do refunds.');
  const offer = rb.species.find((o) => o.id === id);
  if (!offer) return;
  rb.pickedSpecies = id;
  applySpecies(host, leaderOf(s), id, offer.wildcard);
}

export function chooseClass(host: Host, id: string): void {
  const s = host.state;
  const rb = s.intermission?.rebrand;
  if (s.mode !== 'intermission' || !rb) return;
  if (!rb.pickedSpecies) return refuse(host, 'Species first. Then the job.');
  if (rb.pickedClass) return refuse(host, 'You have a job. You may not have two. Nobody here gets a side hustle.');
  const offer = rb.classes.find((o) => o.id === id);
  if (!offer) return;
  rb.pickedClass = id;
  applyClass(host, leaderOf(s), id, offer.wildcard);
}

/** Is there a Rebrand still to finish before the party can go down? */
export function rebrandPending(s: GameState): boolean {
  const rb = s.intermission?.rebrand;
  return !!rb && (!rb.pickedSpecies || !rb.pickedClass);
}
