import { GADGET_ABILITIES, SPELLS } from '../content/abilities';
import { affixFits, AFFIXES } from '../content/affixes';
import { itemDef } from '../content/items';
import { vendorDef } from '../content/vendors';
import { Rng } from '../core/rng';
import { BAG_UPGRADE_PRICE, BAG_UPGRADE_SLOTS, SELL_SHARE } from '../core/rules';
import { leaderOf, safeRoomAt, type Actor, type ActorId, type GameState, type ItemInstance, type RoomInfo, type ShopEntry, type ShopState, type Tier } from '../core/types';
import { refuse, type Host } from './combat';
import { companionRest } from './companion';
import { segmentPrices } from './segments';
import { addToBag, bagItem, hasSig, itemName, ownedItem, recompute } from './gear';
import { isFlawed, makeItem, rollAffixes, rollConsumable, rollGear, tierRank } from './loot';
import { mutator } from './show';
import { bagSize, hasPerk, over } from './traits';

/**
 * What a safe room offers besides safety (docs/PRD.md section 5.15): one
 * rest, a shop whose stock never refreshes, and a workbench.
 */

/** The safe room the party's leader is standing in, if it may use it right now. Says why not, if not. */
function room(host: Host, actorId: ActorId): { a: Actor; room: RoomInfo } | null {
  const s = host.state;
  const a = s.actors[actorId];
  if (!a || !a.controllable || a.hp <= 0 || s.mode !== 'explore') return null;
  const here = s.inSafeRoom ? safeRoomAt(s.floor, a.pos.x, a.pos.y) : null;
  if (!here) {
    refuse(host, 'That needs a safe room. Find one: the clock stops while you are inside.');
    return null;
  }
  return { a, room: here };
}

// ---------------------------------------------------------------- rest

export function rest(host: Host, actorId: ActorId): void {
  const at = room(host, actorId);
  if (!at) return;
  const { a } = at;
  if (at.room.rested) return refuse(host, 'You have already rested in this safe room. One rest each.');
  at.room.rested = true;
  // A Workaholic does not really know how.
  const amount = Math.ceil((a.hpMax - a.hp) * (hasPerk(a, 'workaholic') ? 0.5 : 1));
  a.hp += amount;
  a.mana = a.manaMax;
  a.charge = a.chargeMax;
  a.statuses = [];
  host.events.emit({ type: 'Rested', actorId: a.id, amount });
  companionRest(host);
}

// ---------------------------------------------------------------- prices

const SHOP_SPELLS = SPELLS.filter((sp) => sp.tier !== 'prime');

const TIER_VALUE: Record<Tier, number> = { scrap: 6, stock: 16, select: 45, prime: 110, marquee: 260, apex: 600 };

/** What one of an item is worth, in credits, before anybody's margin. */
export function itemValue(item: ItemInstance): number {
  const def = itemDef(item.defId);
  let value = TIER_VALUE[def.kind === 'consumable' ? (def.tier ?? item.tier) : item.tier];
  if (def.kind === 'consumable') value *= 0.6;
  if (def.sig) value *= 1.5;
  value += 8 * item.affixes.length;
  value *= 1 + 0.2 * (Math.max(1, item.level) - 1);
  return Math.max(1, Math.round(value));
}

/** What the shop asks for one of a stock line, right now. */
export function buyPrice(s: GameState, a: Actor, entry: ShopEntry, shop?: ShopState): number {
  if (hasSig(a, 'fine_print')) return 0;
  // Swagger talks the price down: 2% a point, to a quarter off at most.
  const charm = 1 - Math.min(0.25, Math.max(-0.1, 0.02 * over(a, 'swagger')));
  let price = Math.max(1, Math.round(entry.price * (mutator(s)?.prices ?? 1) * segmentPrices(s) * charm));
  if (shop && hasPerk(a, 'loss_leader')) {
    // Loss Leader: the first one is free. That is how they get you.
    if (shop.freebies === 0) price = 0;
    else if (shop.freebies === 1) price *= 2;
  }
  return price;
}

/** What the shop pays for a whole stack. It will not pay much for something nobody has identified. */
export function sellPrice(item: ItemInstance, a?: Actor): number {
  if (item.unidentified) return 4 * Math.max(1, item.level);
  const share = SELL_SHARE * (a && hasPerk(a, 'haggler') ? 2 : 1);
  return Math.max(1, Math.floor(itemValue(item) * share)) * item.qty;
}

// ---------------------------------------------------------------- shop

/** Fill a safe room's shelves. The same room on the same run always stocks the same things. */
export function stockShop(s: GameState, r: RoomInfo): ShopState {
  const depth = s.floor.depth;
  const rng = Rng.fromSeed(s.runSeed, `shop:${depth}:${r.id}`);
  const stock: ShopEntry[] = [];
  const put = (item: ItemInstance) => {
    const same = stock.find((e) => e.item.defId === item.defId && itemDef(item.defId).kind === 'consumable');
    if (same) same.item.qty += item.qty;
    else stock.push({ item, price: itemValue(item) });
  };
  put(makeItem(s.nextItemUid++, 'stim_patch', 'stock', depth, [], 3));
  for (let n = 0; n < 3; n++) {
    const c = rollConsumable(rng, s.nextItemUid++, 'select', depth);
    c.qty = rng.int(1, 2);
    put(c);
  }
  const tiers: Tier[] = ['stock', rng.chance(0.5) ? 'select' : 'stock', rng.chance(0.25 + 0.1 * depth) ? 'prime' : 'select'];
  const taken = new Set<string>();
  for (const tier of tiers) {
    const g = rollGear(rng, s.nextItemUid++, { tier, level: depth, exclude: taken });
    taken.add(g.defId);
    put(g);
  }
  // Now and then, something that bends a rule, at a price to match.
  if (rng.chance(0.3)) put(rollGear(rng, s.nextItemUid++, { tier: 'prime', level: depth, signatureChance: 1, exclude: taken }));
  // Every shop keeps a spell book behind the counter, and most have a gadget somebody pawned.
  put(makeItem(s.nextItemUid++, `tome_${rng.pick(SHOP_SPELLS).id}`, 'select', depth));
  if (rng.chance(0.6)) put(makeItem(s.nextItemUid++, `gadget_${rng.pick(GADGET_ABILITIES).id}`, rng.chance(0.3) ? 'select' : 'stock', depth));
  return { vendor: vendorDef(s.floor.themeId).id, stock, browsed: false, bought: 0, freebies: 0 };
}

function shop(host: Host, actorId: ActorId): { a: Actor; shop: ShopState } | null {
  const at = room(host, actorId);
  if (!at) return null;
  const s = host.state;
  if (mutator(s)?.shopsClosed) {
    refuse(host, 'The shop is shut. Inventory Day: the audience voted for it.');
    return null;
  }
  at.room.shop ??= stockShop(s, at.room);
  return { a: at.a, shop: at.room.shop };
}

/** Look at the shelves. The shopkeeper says hello, in their way. */
export function visitShop(host: Host, actorId: ActorId): void {
  const at = shop(host, actorId);
  if (!at) return;
  const first = !at.shop.browsed;
  at.shop.browsed = true;
  if (first) host.events.emit({ type: 'ShopVisited', vendor: at.shop.vendor, first, items: at.shop.stock.length });
}

export function buyItem(host: Host, actorId: ActorId, uid: number): void {
  const at = shop(host, actorId);
  if (!at) return;
  const s = host.state;
  const { a } = at;
  at.shop.browsed = true;
  const entry = at.shop.stock.find((e) => e.item.uid === uid);
  if (!entry) return;
  const price = buyPrice(s, a, entry, at.shop);
  if (s.party.credits < price) return refuse(host, `That costs ${price} credits. You have ${s.party.credits}.`);
  const bought: ItemInstance = { ...entry.item, uid: s.nextItemUid++, qty: 1, affixes: [...entry.item.affixes] };
  if (!addToBag(a, bought)) return refuse(host, 'Your bag is full. Sell or drop something first.');
  s.party.credits -= price;
  // Only The Fine Print's kind of free has to be paid back.
  if (price === 0 && entry.price > 0 && hasSig(a, 'fine_print')) s.show.finePrintOwed = true;
  at.shop.freebies++;
  entry.item.qty -= 1;
  if (entry.item.qty <= 0) at.shop.stock = at.shop.stock.filter((e) => e !== entry);
  at.shop.bought++;
  recompute(a);
  host.events.emit({ type: 'ItemBought', actorId: a.id, item: bought, price, vendor: at.shop.vendor });
}

export function sellItem(host: Host, actorId: ActorId, uid: number): void {
  const at = shop(host, actorId);
  if (!at) return;
  const s = host.state;
  const { a } = at;
  const item = bagItem(a, uid);
  if (!item) return refuse(host, 'Take it off first. The shop only buys what is in your bag.');
  if (itemDef(item.defId).bound) return refuse(host, `The ${itemName(item)} cannot be sold. Non-refundable means non-refundable.`);
  const price = sellPrice(item, a);
  a.inventory = a.inventory.filter((it) => it !== item);
  s.party.credits += price;
  recompute(a);
  host.events.emit({ type: 'ItemSold', actorId: a.id, item, price, vendor: at.shop.vendor });
}

/** The party has walked out of a safe room: note whether it browsed and bought nothing. */
export function leaveShop(r: RoomInfo): boolean {
  const sh = r.shop;
  if (!sh) return false;
  const windowShopped = sh.browsed && sh.bought === 0;
  sh.browsed = false;
  sh.bought = 0;
  return windowShopped;
}

// ---------------------------------------------------------------- workbench

/** What bringing an item up to the standard of this floor costs, or 0 if there is nothing to do. */
export function refitCost(s: GameState, item: ItemInstance): number {
  const def = itemDef(item.defId);
  const levels = s.floor.depth - item.level;
  if (def.kind === 'consumable' || levels <= 0) return 0;
  return 15 * (tierRank(item.tier) + 1) * levels;
}

/** Can this item's affixes be rolled again? */
export function canTinker(item: ItemInstance): boolean {
  const def = itemDef(item.defId);
  return tierRank(item.tier) >= tierRank('select') && AFFIXES.some((a) => !a.flaw && affixFits(a, def.kind));
}

export function tinkerCost(s: GameState, item: ItemInstance): number {
  return 20 * (tierRank(item.tier) + 1) * Math.max(1, s.floor.depth);
}

/** What having the bag let out costs this time. It goes up every time, all run. */
export function bagUpgradeCost(s: GameState): number {
  return BAG_UPGRADE_PRICE * ((s.party.bagUpgrades ?? 0) + 1);
}

/** Pay a workbench to add slots to the bag, for good. */
export function expandBag(host: Host, actorId: ActorId): void {
  const at = room(host, actorId);
  if (!at) return;
  const s = host.state;
  const cost = bagUpgradeCost(s);
  if (s.party.credits < cost) return refuse(host, `Letting the bag out costs ${cost} credits. You have ${s.party.credits}.`);
  s.party.credits -= cost;
  s.party.bagUpgrades = (s.party.bagUpgrades ?? 0) + 1;
  at.a.bagExtra = (at.a.bagExtra ?? 0) + BAG_UPGRADE_SLOTS;
  host.events.emit({ type: 'BagGrew', actorId: at.a.id, slots: BAG_UPGRADE_SLOTS, size: bagSize(at.a), why: 'bought', cost });
}

function bench(host: Host, actorId: ActorId, uid: number): { a: Actor; item: ItemInstance } | null {
  const at = room(host, actorId);
  if (!at) return null;
  const item = ownedItem(at.a, uid);
  return item ? { a: at.a, item } : null;
}

/** Find out what an item is. Free at a workbench; putting it on also does it, less safely. */
export function reveal(host: Host, a: Actor, item: ItemInstance, how: 'workbench' | 'worn'): void {
  if (!item.unidentified) return;
  delete item.unidentified;
  // A gadget nobody had looked at starts working once somebody has.
  recompute(a);
  host.events.emit({ type: 'ItemIdentified', actorId: a.id, item, how, flawed: isFlawed(item) });
}

export function identifyItem(host: Host, actorId: ActorId, uid: number): void {
  const at = bench(host, actorId, uid);
  if (!at) return;
  if (!at.item.unidentified) return refuse(host, `You already know what the ${itemName(at.item)} is.`);
  reveal(host, at.a, at.item, 'workbench');
}

export function refitItem(host: Host, actorId: ActorId, uid: number): void {
  const at = bench(host, actorId, uid);
  if (!at) return;
  const s = host.state;
  const { a, item } = at;
  if (item.unidentified) return refuse(host, 'Identify it first. You cannot fix what you cannot name.');
  const cost = refitCost(s, item);
  if (cost <= 0) return refuse(host, `The ${itemName(item)} is already as good as this floor makes them.`);
  if (s.party.credits < cost) return refuse(host, `Refitting that costs ${cost} credits. You have ${s.party.credits}.`);
  s.party.credits -= cost;
  item.level = s.floor.depth;
  recompute(a);
  host.events.emit({ type: 'ItemRefitted', actorId: a.id, item, cost });
}

export function tinkerItem(host: Host, actorId: ActorId, uid: number): void {
  const at = bench(host, actorId, uid);
  if (!at) return;
  const s = host.state;
  const { a, item } = at;
  if (item.unidentified) return refuse(host, 'Identify it first. You cannot fix what you cannot name.');
  if (!canTinker(item)) return refuse(host, `The ${itemName(item)} has nothing to tinker with. Only Select gear and better takes affixes.`);
  const cost = tinkerCost(s, item);
  if (s.party.credits < cost) return refuse(host, `Tinkering with that costs ${cost} credits. You have ${s.party.credits}.`);
  s.party.credits -= cost;
  item.affixes = rollAffixes(new Rng(s.rng.loot), itemDef(item.defId), item.tier);
  recompute(a);
  host.events.emit({ type: 'ItemTinkered', actorId: a.id, item, cost });
}

/** The shop of the safe room the leader is in, if it has been stocked. For the UI. */
export function currentShop(s: GameState): ShopState | null {
  if (!s.inSafeRoom) return null;
  const a = leaderOf(s);
  return safeRoomAt(s.floor, a.pos.x, a.pos.y)?.shop ?? null;
}
