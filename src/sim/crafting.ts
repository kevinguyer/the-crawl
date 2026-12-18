import { itemDef } from '../content/items';
import { EXPERIMENT_CHANCE, EXPERIMENT_SCRAP, RECIPES, recipeDef } from '../content/recipes';
import { Rng } from '../core/rng';
import { safeRoomAt, type Actor, type ActorId, type GameState, type ItemInstance } from '../core/types';
import { refuse, type Host } from './combat';
import { bagItem, itemName, recompute } from './gear';
import { makeItem } from './loot';
import { itemValue } from './services';
import { tele } from './telemetry';
import { hasPerk, isClass } from './traits';

/**
 * The workbench's other half (docs/PRD.md section 5.6): take gear apart for
 * scrap, build things from recipes, find new recipes by experimenting, and
 * top up Charge.
 */

function bench(host: Host, actorId: ActorId): Actor | null {
  const s = host.state;
  const a = s.actors[actorId];
  if (!a || !a.controllable || a.hp <= 0 || s.mode !== 'explore') return null;
  if (!s.inSafeRoom || !safeRoomAt(s.floor, a.pos.x, a.pos.y)) {
    refuse(host, 'That needs a workbench. There is one in every safe room.');
    return null;
  }
  return a;
}

/** Scrap an item comes apart into. */
export function scrapValue(a: Actor, item: ItemInstance): number {
  const base = Math.max(1, Math.round(itemValue(item) / 8)) * item.qty;
  return base * (hasPerk(a, 'recycler') ? 2 : 1);
}

/** What a recipe costs this crawler to build. */
export function buildCost(a: Actor, recipeId: string): number {
  const recipe = recipeDef(recipeId);
  if (!recipe) return 0;
  return Math.max(1, Math.round(recipe.scrap * (isClass(a, 'prop_master') ? 0.75 : 1)));
}

/** How many come out of one build. */
export function buildYield(a: Actor, recipeId: string): number {
  return isClass(a, 'prop_master') && itemDef(recipeId).kind === 'consumable' ? 2 : 1;
}

export function dismantleItem(host: Host, actorId: ActorId, uid: number): void {
  const a = bench(host, actorId);
  if (!a) return;
  const item = bagItem(a, uid);
  if (!item) return;
  if (itemDef(item.defId).bound) return refuse(host, `The ${itemName(item)} will not come apart. It will not do anything you want.`);
  const s = host.state;
  const scrap = scrapValue(a, item);
  a.inventory = a.inventory.filter((it) => it !== item);
  s.party.scrap += scrap;
  recompute(a);
  host.events.emit({ type: 'ItemDismantled', actorId: a.id, item, scrap });
}

export function craftItem(host: Host, actorId: ActorId, recipeId: string): void {
  const a = bench(host, actorId);
  if (!a) return;
  const s = host.state;
  const recipe = recipeDef(recipeId);
  if (!recipe || !s.party.recipes.includes(recipeId)) return refuse(host, 'You do not know how to build that.');
  const cost = buildCost(a, recipeId);
  if (s.party.scrap < cost) return refuse(host, `That takes ${cost} scrap. You have ${s.party.scrap}.`);
  const def = itemDef(recipeId);
  const tier = def.tier ?? (def.kind === 'consumable' ? 'stock' : 'select');
  const item = makeItem(s.nextItemUid++, def.id, tier, s.floor.depth, [], buildYield(a, recipeId));
  s.party.scrap -= cost;
  host.giveItem(a, item);
  tele(s, 'crafted');
  host.events.emit({ type: 'ItemCrafted', actorId: a.id, item, scrap: cost });
}

/** Recipes the party has not worked out yet. */
export function unknownRecipes(s: GameState): string[] {
  return RECIPES.filter((r) => !s.party.recipes.includes(r.id)).map((r) => r.id);
}

/** Teach the party one recipe it does not know. Returns its id, or null if it knows them all. */
export function learnRecipe(host: Host, rng: Rng, source: 'schematic' | 'experiment'): string | null {
  const s = host.state;
  const pool = unknownRecipes(s);
  if (pool.length === 0) return null;
  const id = rng.pick(pool);
  s.party.recipes.push(id);
  host.events.emit({ type: 'RecipeLearned', id, name: itemDef(id).name, source });
  return id;
}

/** Put some scrap together and see what happens. Sometimes it is a recipe. Sometimes it is a small fire. */
export function experiment(host: Host, actorId: ActorId): void {
  const a = bench(host, actorId);
  if (!a) return;
  const s = host.state;
  if (unknownRecipes(s).length === 0) return refuse(host, 'There is nothing left to find out. You know every recipe.');
  if (s.party.scrap < EXPERIMENT_SCRAP) return refuse(host, `An experiment burns ${EXPERIMENT_SCRAP} scrap. You have ${s.party.scrap}.`);
  s.party.scrap -= EXPERIMENT_SCRAP;
  const rng = new Rng(s.rng.loot);
  if (rng.chance(EXPERIMENT_CHANCE)) {
    const id = learnRecipe(host, rng, 'experiment');
    host.events.emit({ type: 'ExperimentDone', actorId: a.id, success: true, name: id ? itemDef(id).name : null, hurt: 0 });
    return;
  }
  // It does not kill you. It is a workbench, not a boss.
  const hurt = rng.chance(0.4) ? Math.min(a.hp - 1, 5) : 0;
  a.hp -= hurt;
  host.events.emit({ type: 'ExperimentDone', actorId: a.id, success: false, name: null, hurt });
}

/** Credits to put one point of Charge back at a bench. */
export function rechargePrice(s: GameState): number {
  return 4 * s.floor.depth;
}

export function recharge(host: Host, actorId: ActorId): void {
  const a = bench(host, actorId);
  if (!a) return;
  const s = host.state;
  const missing = a.chargeMax - a.charge;
  if (missing <= 0) return refuse(host, 'You are fully charged.');
  const each = rechargePrice(s);
  const amount = Math.min(missing, Math.floor(s.party.credits / each));
  if (amount <= 0) return refuse(host, `Charge costs ${each} credits a point here. You have ${s.party.credits}.`);
  s.party.credits -= amount * each;
  a.charge += amount;
  host.events.emit({ type: 'Recharged', actorId: a.id, amount, cost: amount * each });
}
