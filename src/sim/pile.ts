import { itemDef } from '../content/items';
import { vendorDef } from '../content/vendors';
import type { ActorId, Actor, GameState, ItemInstance } from '../core/types';
import { refuse, type Host } from './combat';
import { scrapValue } from './crafting';
import { addToBag, bagItem, itemName, recompute } from './gear';
import { sellPrice } from './services';

/**
 * The pile: what came out of a box and did not fit in the bag. It is held for the party, not left on
 * the floor, until each thing is taken, sold or scrapped. Whatever is still on it when the party
 * leaves the floor is sold for it. Nothing out of a box is ever simply lost.
 */
export function pileOf(s: GameState): ItemInstance[] {
  return (s.party.pile ??= []);
}

/** Put something out of a box in the bag, or on the pile if it does not fit. Returns true if it went in the bag. */
export function bagOrPile(s: GameState, a: Actor, item: ItemInstance): boolean {
  if (addToBag(a, item)) return true;
  pileOf(s).push(item);
  return false;
}

function crawler(host: Host, actorId: ActorId): Actor | null {
  const s = host.state;
  const a = s.actors[actorId];
  if (!a || !a.controllable || a.hp <= 0 || s.mode !== 'explore') return null;
  return a;
}

/** An item the box screen can act on: anything on the pile, or anything in the bag while in a safe room. */
function find(host: Host, a: Actor, uid: number): { item: ItemInstance; piled: boolean } | null {
  const s = host.state;
  const piled = pileOf(s).find((it) => it.uid === uid);
  const item = piled ?? bagItem(a, uid);
  if (!item) return null;
  if (!piled && !s.inSafeRoom) {
    refuse(host, 'That needs a safe room. Find one: the clock stops while you are inside.');
    return null;
  }
  if (itemDef(item.defId).bound) {
    refuse(host, `The ${itemName(item)} is yours for good. That was the deal.`);
    return null;
  }
  return { item, piled: !!piled };
}

function remove(s: GameState, a: Actor, item: ItemInstance, piled: boolean): void {
  if (piled) s.party.pile = pileOf(s).filter((it) => it !== item);
  else {
    a.inventory = a.inventory.filter((it) => it !== item);
    recompute(a);
  }
}

/** Move something from the pile to the bag, if there is room now. */
export function pileTake(host: Host, actorId: ActorId, uid: number): void {
  const a = crawler(host, actorId);
  if (!a) return;
  const s = host.state;
  const item = pileOf(s).find((it) => it.uid === uid);
  if (!item) return;
  if (!addToBag(a, item)) return refuse(host, 'Your bag is full. Sell or scrap something first.');
  s.party.pile = pileOf(s).filter((it) => it !== item);
  recompute(a);
  host.events.emit({ type: 'PileTaken', actorId: a.id, item });
}

/** Sell something straight from the box screen, for what a shop would pay. */
export function lootSell(host: Host, actorId: ActorId, uid: number): void {
  const a = crawler(host, actorId);
  if (!a) return;
  const at = find(host, a, uid);
  if (!at) return;
  const s = host.state;
  const price = sellPrice(at.item, a);
  remove(s, a, at.item, at.piled);
  s.party.credits += price;
  host.events.emit({ type: 'ItemSold', actorId: a.id, item: at.item, price, vendor: vendorDef(s.floor.themeId).id });
}

/** Break something down for scrap straight from the box screen. */
export function lootScrap(host: Host, actorId: ActorId, uid: number): void {
  const a = crawler(host, actorId);
  if (!a) return;
  const at = find(host, a, uid);
  if (!at) return;
  const s = host.state;
  const scrap = scrapValue(a, at.item);
  remove(s, a, at.item, at.piled);
  s.party.scrap += scrap;
  host.events.emit({ type: 'ItemDismantled', actorId: a.id, item: at.item, scrap });
}

/** Sell everything on the pile at once. Also what happens to it when the party leaves the floor. */
export function sellPile(host: Host, why: 'asked' | 'left'): void {
  const s = host.state;
  // What is bound cannot be sold, by anyone. It waits on the pile until it is taken.
  const pile = pileOf(s).filter((item) => !itemDef(item.defId).bound);
  if (pile.length === 0) return;
  const a = s.actors[s.party.leader];
  const credits = pile.reduce((n, item) => n + sellPrice(item, a), 0);
  s.party.pile = pileOf(s).filter((item) => itemDef(item.defId).bound);
  s.party.credits += credits;
  host.events.emit({ type: 'PileSold', count: pile.length, credits, why });
}
