import { affixDef } from '../content/affixes';
import { itemDef, KIND_NAMES, SIGNATURES, slotsFor, type ItemDef, type Mods } from '../content/items';
import { STATUSES } from '../content/statuses';
import { abilityCostText, abilityDef } from '../content/abilities';
import { HOTBAR_SLOTS, ITEM_LEVEL_SCALING, STACK_MAX } from '../core/rules';
import { EQUIP_SLOTS, type Actor, type AttackDef, type EquipSlot, type ItemInstance } from '../core/types';
import { addMods, bagSize, blockedSlots, buildMods, hasTechnique, isClass, isSpecies, over, packSlots, skillLevel } from './traits';

/**
 * What gear is and what it adds up to. No side effects beyond the actor or
 * item passed in: the actions (equip, use, drop) are in sim/items.ts.
 */

/** What a crawler hits with when its hands are empty. */
export const PUNCH: AttackDef = {
  id: 'punch', name: 'Punch', verb: 'punches', kind: 'melee', range: 1, apCost: 3, damage: [5, 9], accuracy: 85, damageType: 'physical', skill: 'unarmed',
};
/** What a Loanshark does instead. */
export const BITE: AttackDef = {
  id: 'bite', name: 'Bite', verb: 'bites', kind: 'melee', range: 1, apCost: 3, damage: [8, 13], accuracy: 86, damageType: 'physical', skill: 'unarmed',
  status: { id: 'bleed', chance: 0.3, turns: 2 },
};
export const THROW_JUNK: AttackDef = {
  id: 'throw_junk', name: 'Throw Junk', verb: 'throws junk at', kind: 'ranged', range: 5, apCost: 4, damage: [4, 7], accuracy: 75, damageType: 'physical', skill: 'ranged',
};

function levelScale(level: number): number {
  return 1 + ITEM_LEVEL_SCALING * (Math.max(1, level) - 1);
}

/** "Serrated Box Cutter of Spite". Unidentified items only admit to what sort of thing they are. */
export function itemName(item: ItemInstance): string {
  if (item.unidentified) return `Unidentified ${KIND_NAMES[itemDef(item.defId).kind].toLowerCase()}`;
  return trueName(item);
}

/** What an item is really called, identified or not. */
export function trueName(item: ItemInstance): string {
  const def = itemDef(item.defId);
  let prefix = '';
  let suffix = '';
  for (const id of item.affixes) {
    const affix = affixDef(id);
    if (!affix) continue;
    if (affix.position === 'prefix') prefix = `${affix.label} `;
    else suffix = ` ${affix.label}`;
  }
  return `${prefix}${def.name}${suffix}`;
}

/**
 * Everything an item adds to its wearer. Damage and accuracy from a weapon's
 * own prefix stay with that weapon's attack (see itemAttack) and are left out here.
 */
export function itemMods(item: ItemInstance): Mods {
  const def = itemDef(item.defId);
  const out: Mods = {};
  if (def.mods) {
    const base: Mods = { ...def.mods, resist: def.mods.resist ? { ...def.mods.resist } : undefined };
    // Better made on deeper floors: more hit points, and a bit more plate.
    if (base.hp && base.hp > 0) base.hp = Math.round(base.hp * levelScale(item.level));
    if (base.armor && base.armor > 0) base.armor += Math.floor((item.level - 1) / 2);
    // A better bag is a bigger bag.
    if (base.bag) base.bag = packSlots(item);
    addMods(out, base);
  }
  for (const id of item.affixes) {
    const affix = affixDef(id);
    if (!affix?.mods) continue;
    if (affix.on === 'weapon' && def.attack) {
      const { damage: _d, accuracy: _a, ...rest } = affix.mods;
      addMods(out, rest);
    } else {
      addMods(out, affix.mods);
    }
  }
  return out;
}

/** The attack a weapon gives, with its level and its own affixes worked in. */
export function itemAttack(item: ItemInstance): AttackDef | null {
  const def = itemDef(item.defId);
  if (!def.attack) return null;
  const scale = levelScale(item.level);
  const attack: AttackDef = {
    ...def.attack,
    id: def.id,
    damage: [Math.round(def.attack.damage[0] * scale), Math.round(def.attack.damage[1] * scale)],
  };
  if (def.sig) attack.sig = def.sig;
  for (const id of item.affixes) {
    const affix = affixDef(id);
    if (!affix || affix.on !== 'weapon') continue;
    if (affix.mods?.damage) {
      attack.damage = [Math.max(1, attack.damage[0] + affix.mods.damage), Math.max(1, attack.damage[1] + affix.mods.damage)];
    }
    if (affix.mods?.accuracy) attack.accuracy += affix.mods.accuracy;
    if (affix.apCost) attack.apCost = Math.max(1, attack.apCost + affix.apCost);
    // A weapon's own status stays; an affix only adds one where there was none.
    if (affix.status && !attack.status) attack.status = { ...affix.status };
  }
  return attack;
}

/** Signature effect of an item, if it has one. */
export function itemSig(item: ItemInstance): string | null {
  return itemDef(item.defId).sig ?? null;
}

export function hasSig(a: Actor, sig: string): boolean {
  return a.sigs.includes(sig);
}

/** The item that gives an actor a signature effect: worn, or carried if it works from the bag. */
export function sigItem(a: Actor, sig: string): ItemInstance | null {
  for (const slot of EQUIP_SLOTS) {
    const item = a.equipment[slot];
    if (item && itemDef(item.defId).sig === sig) return item;
  }
  for (const item of a.inventory) {
    const def = itemDef(item.defId);
    if (def.carried && def.sig === sig) return item;
  }
  return null;
}

/**
 * Work out a crawler's numbers from its base stats and what it is wearing.
 * Call after anything changes gear, level or base stats.
 */
export function recompute(a: Actor): void {
  if (a.kind !== 'crawler') return;
  const mods: Mods = {};
  const sigs: string[] = [];
  let melee: AttackDef | null = null;
  let ranged: AttackDef | null = null;

  for (const slot of EQUIP_SLOTS) {
    const item = a.equipment[slot];
    if (!item) continue;
    addMods(mods, itemMods(item));
    const def = itemDef(item.defId);
    if (def.sig && !sigs.includes(def.sig)) sigs.push(def.sig);
    const attack = itemAttack(item);
    // The main hand is looked at first, so it wins if both hands offer the same kind of attack.
    if (attack?.kind === 'melee' && !melee) melee = attack;
    if (attack?.kind === 'ranged' && !ranged) ranged = attack;
  }
  for (const item of a.inventory) {
    const def = itemDef(item.defId);
    if (def.carried && def.sig && !sigs.includes(def.sig)) sigs.push(def.sig);
  }

  // Perks, species and class: the part of them that is plain numbers.
  addMods(mods, buildMods(a));

  // Gadgets work from the bag: carrying one is knowing how to use it.
  const gadgets: string[] = [];
  for (const item of a.inventory) {
    const ability = itemDef(item.defId).ability;
    if (ability && !item.unidentified && !gadgets.includes(ability)) gadgets.push(ability);
  }
  a.abilities = a.abilities.filter((k) => !k.gadget || gadgets.includes(k.id));
  for (const id of gadgets) {
    if (!a.abilities.some((k) => k.id === id)) a.abilities.push({ id, level: 1, uses: 0, cooldown: 0, gadget: true, fresh: true });
  }

  const b = a.base;
  // Attributes (docs/PRD.md section 5.5), counted from the 5 everybody starts on.
  const might = over(a, 'might');
  const finesse = over(a, 'finesse');
  a.hpMax = Math.max(1, b.hpMax + (mods.hp ?? 0) + GRIT_HP * over(a, 'grit'));
  a.hp = Math.min(a.hp, a.hpMax);
  a.manaMax = Math.max(0, 10 + 2 * a.attrs.wits + (mods.mana ?? 0));
  a.mana = Math.min(a.mana, a.manaMax);
  a.chargeMax = Math.max(0, 3 + Math.floor(a.attrs.wits / 2) + (mods.charge ?? 0));
  a.charge = Math.min(a.charge, a.chargeMax);
  a.apMax = Math.max(1, b.apMax + (mods.ap ?? 0));
  a.dodge = b.dodge + (mods.dodge ?? 0) + 2 * finesse;
  a.armor = Math.max(0, b.armor + (mods.armor ?? 0));
  a.initiative = b.initiative + (mods.initiative ?? 0) + Math.floor(finesse / 2);
  a.speed = Math.max(1, b.speed * (1 + (mods.speed ?? 0) / 100));
  a.stealth = (mods.stealth ?? 0) + Math.floor((skillLevel(a, 'stealth') - 1) / 3);
  a.resist = mods.resist ?? {};
  a.sigs = sigs;

  const finish = (attack: AttackDef): AttackDef => {
    const level = skillLevel(a, attack.skill);
    // A Janitor and a mop: nobody can explain it.
    const mop = attack.id === 'mop' && isClass(a, 'janitor');
    const bonus =
      b.damage +
      (mods.damage ?? 0) +
      ((attack.kind === 'melee' ? mods.melee : mods.ranged) ?? 0) +
      (attack.kind === 'melee' ? might : 0) +
      Math.floor((level - 1) / 3) +
      (mop ? 4 : 0);
    const out: AttackDef = {
      ...attack,
      damage: [Math.max(1, attack.damage[0] + bonus), Math.max(1, attack.damage[1] + bonus)],
      accuracy: attack.accuracy + (mods.accuracy ?? 0) + 2 * finesse + 2 * (level - 1) + (mop ? 10 : 0),
    };
    // One-Two: punches (and bites) come quicker.
    if (attack.skill === 'unarmed' && hasTechnique(a, 'unarmed', 1)) out.apCost = Math.max(1, out.apCost - 1);
    return out;
  };
  a.attacks = [finish(melee ?? (isSpecies(a, 'loanshark') ? BITE : PUNCH)), finish(ranged ?? THROW_JUNK)];
}

/** Hit points per point of Grit. */
export const GRIT_HP = 5;

// ---------------------------------------------------------------- the bag

/** Put an item in the bag, topping up stacks first. Returns false, changing nothing, if it does not all fit. */
export function addToBag(a: Actor, item: ItemInstance): boolean {
  const def = itemDef(item.defId);
  if (def.kind !== 'consumable') {
    if (a.inventory.length >= bagSize(a)) return false;
    a.inventory.push(item);
    return true;
  }
  const stacks = a.inventory.filter((it) => it.defId === item.defId && it.qty < STACK_MAX);
  const room = stacks.reduce((n, it) => n + (STACK_MAX - it.qty), 0);
  const freeSlots = bagSize(a) - a.inventory.length;
  if (item.qty > room + freeSlots * STACK_MAX) return false;
  let left = item.qty;
  for (const stack of stacks) {
    const take = Math.min(left, STACK_MAX - stack.qty);
    stack.qty += take;
    left -= take;
  }
  if (left > 0) a.inventory.push({ ...item, qty: left });
  return true;
}

export function bagItem(a: Actor, uid: number): ItemInstance | null {
  return a.inventory.find((it) => it.uid === uid) ?? null;
}

/** Take one off a stack, or the item out of the bag. */
export function consumeOne(a: Actor, item: ItemInstance): void {
  item.qty -= 1;
  if (item.qty <= 0) a.inventory = a.inventory.filter((it) => it !== item);
}

/** What is on keys 1 to 6: the first usable things in the bag, in bag order. */
export function hotbar(a: Actor): ItemInstance[] {
  return a.inventory.filter((it) => itemDef(it.defId).use).slice(0, HOTBAR_SLOTS);
}

/** An item the actor has, in the bag or on. */
export function ownedItem(a: Actor, uid: number): ItemInstance | null {
  for (const slot of EQUIP_SLOTS) {
    const item = a.equipment[slot];
    if (item?.uid === uid) return item;
  }
  return bagItem(a, uid);
}

/** Where an item from the bag would go if equipped now, or null if it is not that sort of item. */
export function slotFor(a: Actor, item: ItemInstance): EquipSlot | null {
  const blocked = blockedSlots(a);
  const slots = slotsFor(itemDef(item.defId).kind).filter((slot) => !blocked.includes(slot));
  if (slots.length === 0) return null;
  return slots.find((s) => !a.equipment[s]) ?? slots[0]!;
}

export function equippedCount(a: Actor): number {
  return EQUIP_SLOTS.filter((s) => a.equipment[s]).length;
}

// ---------------------------------------------------------------- describing things

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

function modLines(mods: Mods): string[] {
  const out: string[] = [];
  if (mods.armor) out.push(`${signed(mods.armor)} armour (off every hit you take)`);
  if (mods.hp) out.push(`${signed(mods.hp)} hit points`);
  if (mods.dodge) out.push(`${signed(mods.dodge)}% dodge`);
  if (mods.accuracy) out.push(`${signed(mods.accuracy)}% to hit`);
  if (mods.damage) out.push(`${signed(mods.damage)} damage on every attack`);
  if (mods.melee) out.push(`${signed(mods.melee)} melee damage`);
  if (mods.ranged) out.push(`${signed(mods.ranged)} ranged damage`);
  if (mods.ap) out.push(`${signed(mods.ap)} action point${Math.abs(mods.ap) === 1 ? '' : 's'} a turn`);
  if (mods.speed) out.push(`${signed(mods.speed)}% movement speed`);
  if (mods.initiative) out.push(`${signed(mods.initiative)} initiative`);
  if (mods.mana) out.push(`${signed(mods.mana)} Mana`);
  if (mods.charge) out.push(`${signed(mods.charge)} Charge`);
  if (mods.bag) out.push(`${signed(mods.bag)} bag slots`);
  if (mods.stealth) out.push(mods.stealth > 0 ? `Noticed from ${mods.stealth} tile${mods.stealth === 1 ? '' : 's'} closer` : `Noticed from ${-mods.stealth} tile${mods.stealth === -1 ? '' : 's'} further`);
  for (const [type, mult] of Object.entries(mods.resist ?? {})) {
    const pct = Math.round((1 - mult) * 100);
    out.push(pct >= 0 ? `${pct}% less ${type} damage taken` : `${-pct}% more ${type} damage taken`);
  }
  return out;
}

export function attackLine(attack: AttackDef): string {
  const reach = attack.kind === 'ranged' ? `, reach ${attack.range}` : attack.range > 1 ? `, reach ${attack.range}` : '';
  const type = attack.damageType === 'physical' ? '' : ` ${attack.damageType}`;
  let line = `${attack.damage[0]}-${attack.damage[1]}${type} damage, ${attack.accuracy}% to hit, ${attack.apCost} AP${reach}`;
  if (attack.status) {
    line += `. ${Math.round(attack.status.chance * 100)}% to leave it ${STATUSES[attack.status.id].name.toLowerCase()}`;
  }
  return `${line}.`;
}

export interface ItemCard {
  name: string;
  def: ItemDef;
  /** Plain mechanical lines: what it does. */
  lines: string[];
  /** The rule it bends, if it is a signature item. */
  signature: string | null;
  flavour: string;
}

/** Everything the inventory shows about an item. */
export function itemCard(item: ItemInstance): ItemCard {
  const def = itemDef(item.defId);
  if (item.unidentified) {
    return {
      name: itemName(item),
      def,
      lines: ['Nobody has looked at this properly. Put it on to find out what it is the hard way, or identify it for nothing at a safe-room workbench.'],
      signature: null,
      flavour: 'Could be treasure. Could be a product recall. There is one way to find out, and it is the stupid way.',
    };
  }
  const lines: string[] = [];
  const attack = itemAttack(item);
  if (attack) lines.push(`${attack.kind === 'melee' ? 'Melee' : 'Ranged'}: ${attackLine(attack)}`);
  if (def.use) lines.push(`${def.use.text} ${def.use.ap > 0 ? `${def.use.ap} AP in a fight.` : ''}`.trim());
  lines.push(...modLines(itemMods(item)).map((l) => `${l}.`));
  const ability = abilityDef(def.ability);
  if (ability) lines.push(`Gadget (${abilityCostText(ability)}): ${ability.text}`, 'Use it from Abilities (K), or with Shift and its number.');
  if (def.carried) lines.push('Works from your bag. It does not need a slot.');
  return {
    name: itemName(item),
    def,
    lines,
    signature: def.sig ? (SIGNATURES[def.sig] ?? null) : null,
    flavour: def.flavour,
  };
}
