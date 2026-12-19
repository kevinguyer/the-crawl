import { abilityDef } from '../content/abilities';
import { itemDef, slotsFor, type UseDef } from '../content/items';
import { speciesDef } from '../content/species';
import { Rng } from '../core/rng';
import { EQUIP_AP } from '../core/rules';
import { Tile } from '../core/tiles';
import { inBounds, inSafeRoom, type Actor, type ActorId, type EquipSlot, type GameState, type Vec2 } from '../core/types';
import { chebyshev, isParty, livingMobs } from './actors';
import { computeCollapseField } from './collapse';
import {
  activeMember,
  afterPartyAction,
  applyStatus,
  endCombat,
  hurt,
  pullIntoCombat,
  refuse,
  startCombat,
  type Host,
} from './combat';
import { learnAbility, practise, trainSkill } from './build';
import { creditKill, note } from './combat';
import { learnRecipe, unknownRecipes } from './crafting';
import { bagItem, consumeOne, hasSig, itemName, recompute, slotFor } from './gear';
import { hasLineOfSight } from './los';
import { reveal } from './services';
import { mutator } from './show';
import { tele } from './telemetry';
import { bagSize, hasPerk, packSlots, hasTechnique, isSpecies, knownAbility, skillLevel } from './traits';

/** How far the Applause Sign carries. */
export const APPLAUSE_RADIUS = 14;

/** How far this crawler can throw something. */
export function throwRange(a: Actor, use: UseDef): number {
  return (use.range ?? 5) + (hasPerk(a, 'long_arms') ? 1 : 0);
}

/** How far from where it lands a thrown thing reaches. Big Finish adds a tile to anything that had a blast to begin with. */
export function throwRadius(a: Actor, use: UseDef): number {
  const radius = use.radius ?? 0;
  return radius > 0 && hasTechnique(a, 'explosives', 2) ? radius + 1 : radius;
}

/**
 * Things a crawler does with items: put them on, take them off, drop them,
 * use them (docs/PRD.md section 5.8). In a fight these happen on the crawler's
 * own turn and cost action points.
 */

/** The actor, if it may act with its gear right now. Says why not, if not. */
function actor(host: Host, actorId: ActorId): Actor | null {
  const s = host.state;
  const a = s.actors[actorId];
  if (!a || !a.controllable || a.hp <= 0) return null;
  if (s.mode === 'explore') return a;
  if (s.mode !== 'combat') return null;
  if (!activeMember(host, actorId)) {
    refuse(host, 'Not until it is your turn.');
    return null;
  }
  return a;
}

/** Spend action points if there is a fight on. Returns false, with a reason, if there are not enough. */
function spend(host: Host, a: Actor, ap: number, what: string): boolean {
  if (host.state.mode !== 'combat' || ap <= 0) return true;
  if (a.ap < ap) {
    refuse(host, `${what} takes ${ap} action point${ap === 1 ? '' : 's'}. You have ${a.ap}.`);
    return false;
  }
  a.ap -= ap;
  return true;
}

export function equipItem(host: Host, actorId: ActorId, uid: number): void {
  const a = actor(host, actorId);
  if (!a) return;
  const item = bagItem(a, uid);
  if (!item) return;
  const slot = slotFor(a, item);
  if (!slot) {
    // Either it is not that sort of thing, or this body has nowhere to put it.
    const species = speciesDef(a.species);
    if (species && slotsFor(itemDef(item.defId).kind).length > 0) return refuse(host, `Nothing like that fits a ${species.name}. ${species.drawback.name}.`);
    return refuse(host, `${itemName(item)} is not something you can wear or wield.`);
  }
  const current = a.equipment[slot];
  if (current && itemDef(current.defId).bound) {
    return refuse(host, `The ${itemName(current)} is not coming off. Ever. That was the deal.`);
  }
  // Swapping a bag for a smaller one: what is in the bag still has to fit.
  const smaller = current ? packSlots(current) - packSlots(item) : 0;
  if (smaller > 0 && a.inventory.length > bagSize(a) - smaller) {
    const over = a.inventory.length - (bagSize(a) - smaller);
    return refuse(host, `The ${itemName(item)} holds less than the ${itemName(current!)}. Drop ${over} thing${over === 1 ? '' : 's'} first.`);
  }
  if (!spend(host, a, EQUIP_AP, 'Changing gear')) return;
  a.inventory = a.inventory.filter((it) => it !== item);
  if (current) a.inventory.push(current);
  a.equipment[slot] = item;
  recompute(a);
  // Putting it on is one way to find out what it is.
  reveal(host, a, item, 'worn');
  host.events.emit({ type: 'ItemEquipped', actorId: a.id, item, slot });
  afterPartyAction(host, a);
}

export function unequipItem(host: Host, actorId: ActorId, slot: EquipSlot): void {
  const a = actor(host, actorId);
  if (!a) return;
  const item = a.equipment[slot];
  if (!item) return;
  if (itemDef(item.defId).bound) return refuse(host, `The ${itemName(item)} is not coming off. Ever. That was the deal.`);
  // Taking a bag off takes its room with it, and the bag itself then needs somewhere to go.
  const room = bagSize(a) - packSlots(item) - a.inventory.length;
  if (room < 1) {
    if (packSlots(item) <= 0) return refuse(host, 'Your bag is full. Drop something first.');
    return refuse(host, `Your bag is full. Without the ${itemName(item)} you would be carrying ${1 - room} thing${1 - room === 1 ? '' : 's'} too many. Drop something first.`);
  }
  if (!spend(host, a, EQUIP_AP, 'Changing gear')) return;
  delete a.equipment[slot];
  a.inventory.push(item);
  recompute(a);
  host.events.emit({ type: 'ItemUnequipped', actorId: a.id, item, slot });
  afterPartyAction(host, a);
}

export function dropItem(host: Host, actorId: ActorId, uid: number): void {
  const a = actor(host, actorId);
  if (!a) return;
  const item = bagItem(a, uid);
  if (!item) return;
  if (itemDef(item.defId).bound) return refuse(host, `The ${itemName(item)} will not leave your hand. Or your bag. Non-refundable means non-refundable.`);
  const s = host.state;
  a.inventory = a.inventory.filter((it) => it !== item);
  const id = s.floor.pickups.reduce((max, p) => Math.max(max, p.id), 0) + 1;
  s.floor.pickups.push({ id, pos: { ...a.pos }, kind: 'item', item });
  recompute(a);
  host.events.emit({ type: 'ItemDropped', actorId: a.id, item });
}

/** Everyone a thrown item would catch if it landed on a tile. */
export function blastVictims(s: GameState, at: Vec2, radius: number): Actor[] {
  const out: Actor[] = [];
  for (const id in s.actors) {
    const v = s.actors[id]!;
    if (v.hp <= 0 || chebyshev(v.pos, at) > radius) continue;
    if (radius > 0 && !hasLineOfSight(s.floor, at, v.pos)) continue;
    out.push(v);
  }
  return out;
}

export function useItem(host: Host, actorId: ActorId, uid: number, target: Vec2 | null): void {
  const a = actor(host, actorId);
  if (!a) return;
  const item = bagItem(a, uid);
  if (!item) return;
  const def = itemDef(item.defId);
  const use = def.use;
  if (!use) return refuse(host, `${itemName(item)} is not something you use. Try equipping it.`);
  const s = host.state;
  const name = itemName(item);
  const inFight = s.mode === 'combat';
  const effect = use.effect;

  if (use.keeps && item.usedOnFloor === s.floor.depth) return refuse(host, `The ${name} only works once a floor.`);

  // Everything that can refuse is checked before anything is spent.
  let victims: Actor[] = [];
  let crowd: Actor[] = [];
  switch (effect.type) {
    case 'applause':
      if (inSafeRoom(s.floor, a.pos.x, a.pos.y)) return refuse(host, 'Not from inside a safe room. Management frowns on it.');
      crowd = livingMobs(s).filter((m) => chebyshev(m.pos, a.pos) <= APPLAUSE_RADIUS);
      if (crowd.length === 0) return refuse(host, 'Nothing is close enough to hear it. Save it for a crowd.');
      break;
    case 'ap':
      if (!inFight) return refuse(host, `${name} only does anything in a fight.`);
      break;
    case 'smoke':
      if (!inFight) return refuse(host, `${name} only does anything in a fight.`);
      if (livingMobs(s).some((m) => m.aware && chebyshev(m.pos, a.pos) <= 1)) {
        return refuse(host, 'Something hostile is right next to you. Smoke will not fool it.');
      }
      break;
    case 'clock':
      if (effect.ms > 0 && s.clock.remainingMs >= s.clock.totalMs) return refuse(host, 'The clock is already full. Save it for when it is not.');
      break;
    case 'stairwell':
      if (s.floor.tiles[a.pos.y * s.floor.width + a.pos.x] !== Tile.Floor) {
        return refuse(host, 'A stairwell needs plain open floor under it.');
      }
      break;
    case 'mana':
      if (a.mana >= a.manaMax) return refuse(host, 'Your Mana is full. Save it.');
      break;
    case 'charge':
      if (a.charge >= a.chargeMax) return refuse(host, 'You are fully charged. Save it.');
      break;
    case 'learn':
      if (!abilityDef(effect.ability)) return;
      break;
    case 'schematic':
      if (unknownRecipes(s).length === 0) return refuse(host, 'It is a recipe you already know. They all are, now.');
      break;
    case 'blast': {
      if (!target || !inBounds(s.floor, target.x, target.y)) return refuse(host, `Pick a tile to throw the ${name} at.`);
      if (inSafeRoom(s.floor, a.pos.x, a.pos.y)) return refuse(host, 'Not from inside a safe room. Management frowns on it.');
      if (chebyshev(a.pos, target) > throwRange(a, use)) return refuse(host, `Out of range. The ${name} can be thrown ${throwRange(a, use)} tiles.`);
      if (!s.floor.visible[target.y * s.floor.width + target.x] || !hasLineOfSight(s.floor, a.pos, target)) {
        return refuse(host, 'No line of sight.');
      }
      victims = blastVictims(s, target, throwRadius(a, use));
      if (!victims.some((v) => !isParty(s, v))) return refuse(host, 'Nothing hostile there. Save it.');
      break;
    }
    default:
      break;
  }

  // Throwing something at mobs that have not noticed you is one way to introduce yourself.
  if (effect.type === 'blast' && !inFight) {
    const first = victims.find((v) => !isParty(s, v))!;
    startCombat(host, first, true);
    if (host.state.mode !== 'combat') return refuse(host, 'You cannot start a fight from here.');
  }
  if (effect.type === 'applause' && !inFight) {
    const nearest = [...crowd].sort((m, n) => chebyshev(m.pos, a.pos) - chebyshev(n.pos, a.pos))[0]!;
    startCombat(host, nearest, false);
    if (host.state.mode !== 'combat') return refuse(host, 'You cannot start a fight from here.');
  }
  if (!spend(host, a, use.ap, `Using the ${name}`)) return;

  if (use.keeps) item.usedOnFloor = s.floor.depth;
  else consumeOne(a, item);
  s.stats.itemsUsed++;
  host.events.emit({ type: 'ItemUsed', actorId: a.id, item: { ...item, qty: 1 }, at: target });

  switch (effect.type) {
    case 'applause': {
      for (const m of crowd) if (m.hp > 0) pullIntoCombat(host, m);
      const watching = livingMobs(s).filter((m) => m.aware).length;
      host.events.emit({
        type: 'SignatureTriggered',
        actorId: a.id,
        sig: 'applause',
        text: `The Applause Sign lights up. ${watching} hostile thing${watching === 1 ? '' : 's'} now know exactly where ${a.name} is.`,
        count: watching,
      });
      break;
    }
    case 'mana':
      a.mana = Math.min(a.manaMax, a.mana + effect.amount);
      break;
    case 'charge':
      a.charge = Math.min(a.chargeMax, a.charge + effect.amount);
      break;
    case 'learn': {
      const spell = abilityDef(effect.ability)!;
      if (knownAbility(a, spell.id)) {
        // A second copy is practice.
        note(host, a, `${a.name} reads ${spell.name} again. Some of it goes in this time.`, 'system');
        practise(host, a, spell.id, 3);
      } else {
        learnAbility(host, a, spell.id, 'tome');
      }
      break;
    }
    case 'schematic':
      learnRecipe(host, new Rng(s.rng.loot), 'schematic');
      break;
    case 'heal': {
      // Happy Hour: two for one. Iron Liver gets more out of it; a Live Wire has less to patch.
      const scale = (mutator(s)?.healing ?? 1) * (hasPerk(a, 'iron_liver') ? 1.4 : 1) * (isSpecies(a, 'live_wire') ? 0.7 : 1);
      const amount = Math.min(Math.round(effect.amount * scale), a.hpMax - a.hp);
      a.hp += amount;
      if (effect.cure) a.statuses = a.statuses.filter((st) => !effect.cure!.includes(st.id));
      host.events.emit({ type: 'Healed', actorId: a.id, amount, at: { ...a.pos } });
      break;
    }
    case 'ap':
      a.ap += effect.amount;
      break;
    case 'smoke':
      endCombat(host, 'fled');
      break;
    case 'clock':
      host.adjustClock(effect.ms, name);
      break;
    case 'stairwell':
      placeStairwell(host, a);
      break;
    case 'blast': {
      if (s.combat) s.combat.noisy = true;
      const rng = new Rng(s.rng.combat);
      tele(s, 'thrown');
      const killsBefore = s.stats.kills;
      // Explosives: every level of practice makes a bigger bang.
      const power = 1 + 0.05 * (skillLevel(a, 'explosives') - 1);
      const splash = hasPerk(a, 'splash_zone');
      if (splash) {
        // Splash Zone: one more thing nearby gets caught, whoever it is.
        const extra = livingMobs(s).filter((m) => !victims.includes(m) && chebyshev(m.pos, target!) <= throwRadius(a, use) + 2);
        if (extra.length > 0) victims = [...victims, rng.pick(extra)];
      }
      for (const v of victims) {
        if (v.hp <= 0) continue;
        if (!isParty(s, v)) pullIntoCombat(host, v);
        const own = v === a;
        // Dermot's Blast Apron: the thrower walks away from their own bang.
        if (own && (hasSig(a, 'blast_apron') || splash)) continue;
        // Shaped Charge: your own blast is mostly pointed the other way.
        const scale = own ? (hasTechnique(a, 'explosives', 1) ? 0.5 : 1) : power;
        const before = v.hp;
        hurt(host, v, Math.max(1, Math.round(rng.int(effect.damage[0], effect.damage[1]) * scale)), effect.damageType, name, own ? `their own ${name}` : `a ${name}`, a, 'item');
        if (!own) tele(s, 'dmg:thrown', before - Math.max(0, v.hp));
        if (v.hp > 0 && effect.status) applyStatus(host, v, effect.status.id, effect.status.turns);
      }
      const kills = s.stats.kills - killsBefore;
      trainSkill(s, a, 'explosives', 3 + 2 * kills);
      if (kills > 0 && a.hp > 0) creditKill(host, a);
      break;
    }
  }
  recompute(a);
  afterPartyAction(host, a);
}

/** Pocket Stairwell: a way down, right here. The price is every unopened box. */
function placeStairwell(host: Host, a: Actor): void {
  const s = host.state;
  const f = s.floor;
  f.tiles[a.pos.y * f.width + a.pos.x] = Tile.StairsDown;
  f.stairs.push({ ...a.pos });
  // The floor now falls toward this stairwell too.
  const field = computeCollapseField(f.tiles, f.width, f.height, f.stairs);
  f.collapseDist = field.dist;
  f.collapseMax = field.max;
  host.events.emit({ type: 'StairwellPlaced', at: { ...a.pos } });
  const count = s.party.boxes.length;
  if (count > 0) {
    s.party.boxes = [];
    host.events.emit({ type: 'BoxesVoided', count, reason: 'Pocket Stairwell' });
  }
  host.events.emit({ type: 'StairsReached', actorId: a.id });
}
