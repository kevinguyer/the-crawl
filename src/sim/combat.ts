import { aName, theName } from '../core/names';
import { mobDef } from '../content/mobs';
import { companionDef } from '../content/companions';
import type { MobDef } from '../content/mobs';
import { rivalDef } from '../content/rivals';
import { mutatorDef } from '../content/mutators';
import { STATUSES } from '../content/statuses';
import type { EventBus } from '../core/events';
import { Rng } from '../core/rng';
import {
  ASLEEP_NOTICE_RADIUS,
  COVER_FULL,
  COVER_HALF,
  FLEE_DISTANCE,
  FLEE_ROUNDS,
  FOV_RADIUS,
  GROUP_RADIUS,
  ARMOR_MAX_SHARE,
  GUARD_PER_AP,
  HEARING_RADIUS,
  HEARING_RADIUS_ASLEEP,
  LOST_TRACK_MS,
  MOB_ACTION_DELAY_MS,
  PARTY_STEP_DELAY_MS,
  SLAM_AP,
  SNEAK_PERCEPTION,
} from '../core/rules';
import { OPAQUE, Tile, WALKABLE } from '../core/tiles';
import {
  actorAt,
  inBounds,
  inSafeRoom,
  tileAt,
  type Actor,
  type ActorId,
  type AttackDef,
  type DamageType,
  type GameState,
  type ItemInstance,
  type StatusId,
  type Vec2,
} from '../core/types';
import { chebyshev, hostile, isParty, livingMobs, livingParty } from './actors';
import { checkPhase, mobTurnStart, noteBossHit } from './bosses';
import { trainSkill } from './build';
import { hasSig, itemName, sigItem } from './gear';
import { tele } from './telemetry';
import { guardMax, hasPerk, hasTechnique, isClass, isSpecies, over } from './traits';
import { DIRS8 } from './grid';
import { hasLineOfSight, lineBetween } from './los';
import { advanceTheme, bumpFeature, carry, isFeature, isLit, ROUND_MS, ticketHides } from './themeRules';

/**
 * Turn-based combat (docs/PRD.md section 5.4). It is played on the same map as
 * exploration: a fight starts, the floor clock stops, and everyone involved
 * takes turns spending action points until one side is dead or has got away.
 *
 * These functions hold the rules. The Game owns the state and does the things
 * that are shared with exploration (moving, opening doors, dying).
 */
export interface Host {
  state: GameState;
  readonly events: EventBus;
  moveActor(a: Actor, x: number, y: number): unknown;
  openDoor(a: Actor, x: number, y: number): unknown;
  /**
   * The actor is already at 0 HP; announce it and clean up. `via` says what did
   * it: an attack id, a status id, 'area' or 'item'.
   */
  kill(a: Actor, cause: string, killer: Actor | null, via?: string): void;
  /** Add time to the floor clock, or take it away. */
  adjustClock(deltaMs: number, reason: string): void;
  /** Put an item in a crawler's bag, or at its feet if the bag is full. */
  giveItem(a: Actor, item: ItemInstance): boolean;
  /** Drop one of the floor's own onto a free tile, dressed for the floor. It needs a moment before it notices anyone. */
  spawnMob(def: MobDef, pos: Vec2, group: number): Actor | null;
  /** Work out again what the party can see. */
  refreshView(): void;
}

export const COMBAT_PAUSE_REASON = 'combat';
/** Action points it costs to work a valve in a fight. */
export const FEATURE_AP = 2;

// ---------------------------------------------------------------- geometry

function standable(s: GameState, x: number, y: number): boolean {
  return inBounds(s.floor, x, y) && WALKABLE[s.floor.tiles[y * s.floor.width + x]!]!;
}

/** Can someone step from one tile to a neighbouring one? Diagonals never cut a corner. */
export function canStep(s: GameState, from: Vec2, to: Vec2): boolean {
  if (!standable(s, to.x, to.y) || actorAt(s, to.x, to.y)) return false;
  if (from.x !== to.x && from.y !== to.y) {
    if (!standable(s, to.x, from.y) || !standable(s, from.x, to.y)) return false;
  }
  return true;
}

export interface ReachNode {
  cost: number;
  /** Tile index this one was reached from, or -1 for the start. */
  prev: number;
}

export interface ReachOptions {
  /** Count closed doors as passable (mobs open them on the way). */
  doors?: boolean;
  /** Path as if nobody else were standing on the map. */
  ignoreActors?: boolean;
  /** Keep out of safe rooms (mobs are not allowed in). */
  noSafe?: boolean;
  /** Stay off ice: whoever steps on it ends up somewhere the route did not plan for. */
  noIce?: boolean;
}

/**
 * Every tile within `maxCost` steps of `start`, nearest first, with how to get
 * there. Used for the movement range shown on the map, click-to-move and mob routes.
 */
export function reach(s: GameState, start: Vec2, maxCost: number, opts: ReachOptions = {}): Map<number, ReachNode> {
  const { width, tiles } = s.floor;
  const occupied = new Set<number>();
  if (!opts.ignoreActors) {
    for (const id in s.actors) {
      const a = s.actors[id]!;
      if (a.hp > 0) occupied.add(a.pos.y * width + a.pos.x);
    }
  }
  const out = new Map<number, ReachNode>();
  const startI = start.y * width + start.x;
  out.set(startI, { cost: 0, prev: -1 });
  const queue = [startI];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const cost = out.get(i)!.cost;
    if (cost >= maxCost) continue;
    const x = i % width;
    const y = (i - x) / width;
    for (const [dx, dy] of DIRS8) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(s.floor, nx, ny)) continue;
      const ni = ny * width + nx;
      if (out.has(ni)) continue;
      const t = tiles[ni]!;
      const diagonal = dx !== 0 && dy !== 0;
      if (t === Tile.DoorClosed) {
        if (!opts.doors || diagonal) continue;
      } else if (!WALKABLE[t]) continue;
      if (diagonal && (!standable(s, nx, y) || !standable(s, x, ny))) continue;
      if (occupied.has(ni)) continue;
      if (opts.noSafe && inSafeRoom(s.floor, nx, ny)) continue;
      if (opts.noIce && t === Tile.Ice) continue;
      out.set(ni, { cost: cost + 1, prev: i });
      queue.push(ni);
    }
  }
  return out;
}

/** The steps from the start of a reach map to one of its tiles, first step first. */
export function routeTo(map: Map<number, ReachNode>, goal: number, width: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = goal; i >= 0; ) {
    const node = map.get(i);
    if (!node || node.prev < 0) break;
    out.push({ x: i % width, y: Math.floor(i / width) });
    i = node.prev;
  }
  return out.reverse();
}

// ---------------------------------------------------------------- to-hit and damage

export type CoverLevel = 0 | 1 | 2;

/**
 * How well a target is covered from a shooter. Cover is anything solid in the
 * tile beside the target on the shooter's side (a wall corner, a heap of
 * clutter), or somebody standing in the line of fire. One of those is half
 * cover; two is full.
 */
export function coverLevel(s: GameState, from: Vec2, target: Vec2): CoverLevel {
  const { floor } = s;
  const dx = from.x - target.x;
  const dy = from.y - target.y;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax <= 1 && ay <= 1) return 0;
  const solid = (x: number, y: number) => {
    if (!inBounds(floor, x, y)) return true;
    const t = floor.tiles[y * floor.width + x]!;
    return t === Tile.Clutter || t === Tile.Valve || t === Tile.Dispenser || OPAQUE[t]!;
  };
  let level = 0;
  if (dx !== 0 && ax * 2 >= ay && solid(target.x + Math.sign(dx), target.y)) level++;
  if (dy !== 0 && ay * 2 >= ax && solid(target.x, target.y + Math.sign(dy))) level++;
  if (lineBetween(from, target).some((p) => actorAt(s, p.x, p.y))) level++;
  return Math.min(2, level) as CoverLevel;
}

/** Chance to hit, in whole percent. Always shown to the player before they commit. */
export function hitChance(s: GameState, attacker: Actor, target: Actor, attack: AttackDef): number {
  if (cannotMiss(attacker)) return 100;
  let chance = attack.accuracy - target.dodge;
  if (attack.kind === 'ranged') {
    const cover = coverLevel(s, attacker.pos, target.pos);
    // Lead the Target: cover is worth half as much against a practised shot.
    chance -= (cover === 2 ? COVER_FULL : cover === 1 ? COVER_HALF : 0) * (hasTechnique(attacker, 'ranged', 1) ? 0.5 : 1);
  }
  for (const st of attacker.statuses) chance -= STATUSES[st.id].accuracyPenalty ?? 0;
  // Camera-Shy: hard to pick out from any distance.
  if (target.elite === 'camera_shy' && chebyshev(attacker.pos, target.pos) > 2) chance -= 25;
  return Math.max(5, Math.min(95, Math.round(chance)));
}

/** Cold Open (the first attack of a fight) and Quiet on Set: this attack lands, whatever the dice say. */
function cannotMiss(attacker: Actor): boolean {
  if ((attacker.fight['turn:sureHit'] ?? 0) > 0) return true;
  return hasPerk(attacker, 'cold_open') && (attacker.fight.attacks ?? 0) === 0;
}

/** Is this the first round of a fight the party started? */
function openingRound(s: GameState): boolean {
  // Outside a fight, whatever is hit next will be the opening of one.
  return s.combat ? s.combat.ambush && s.combat.round === 1 : s.mode === 'explore';
}

/** Everything about an attacker that multiplies the damage it deals: perks, statuses, class and species. */
export function dealtScale(s: GameState, attacker: Actor, target: Actor | null, type: DamageType, attackRoll = false): number {
  let scale = 1;
  for (const st of attacker.statuses) scale *= STATUSES[st.id].damageDealt ?? 1;
  // An ambusher that got the drop on you makes its first hit count.
  if (attackRoll && attacker.fight['pounce']) scale *= 1.5;
  if (attacker.kind !== 'crawler') return scale;
  if (hasPerk(attacker, 'all_in')) scale *= 1.3;
  if (type === 'fire' && isClass(attacker, 'effects_supervisor')) scale *= 1.25;
  if (target && isSpecies(attacker, 'loanshark') && (target.hp * 2 < target.hpMax || target.statuses.some((st) => st.id === 'bleed'))) scale *= 1.25;
  if (openingRound(s) && target && !isParty(s, target)) {
    if (hasTechnique(attacker, 'stealth', 1)) scale *= 1.25;
    if (isClass(attacker, 'scene_stealer')) scale *= 1.5;
  }
  if (attackRoll) {
    if ((attacker.fight['turn:sureHit'] ?? 0) > 0) scale *= 2;
    else if (hasPerk(attacker, 'cold_open') && (attacker.fight.attacks ?? 0) === 0) scale *= 1.5;
  }
  return scale;
}

/** Everything about a target that multiplies the damage it takes, before armour. */
function takenScale(target: Actor): number {
  let scale = 1;
  for (const st of target.statuses) scale *= STATUSES[st.id].damageTaken ?? 1;
  if (hasPerk(target, 'all_in')) scale *= 1.3;
  // Thermal Shock: cold clay cracks.
  if (isSpecies(target, 'kiln_born') && target.statuses.some((st) => st.id === 'chilled')) scale *= 1.5;
  return scale;
}

/** What a raw damage roll comes to once resistance, armour and guarding are taken off. `pierce` is armour ignored. */
export function mitigate(target: Actor, raw: number, type: DamageType, pierce = 0): number {
  let d = raw * (target.resist[type] ?? 1) * takenScale(target);
  d -= Math.min(Math.max(0, target.armor - pierce), d * ARMOR_MAX_SHARE);
  d *= 1 - target.guard;
  return Math.max(1, Math.round(d));
}

/** How much of the target's armour this attack ignores. Follow Through: a practised bludgeon ignores all of it. */
function armorPierce(attacker: Actor, attack: AttackDef): number {
  return attack.skill === 'bludgeons' && hasTechnique(attacker, 'bludgeons', 2) ? 1000 : 0;
}

/** Understudy: the attack as it really is, in the damage type and with the status of the last thing it killed. */
function effective(attacker: Actor, attack: AttackDef): AttackDef {
  if (!attacker.mimic || !isSpecies(attacker, 'understudy')) return attack;
  return { ...attack, damageType: attacker.mimic.damageType, status: attacker.mimic.status ?? attack.status };
}

/**
 * The damage an attack rolls between, before the target's defences, once
 * rule-bending gear on either side has had its say.
 */
export function rawDamage(s: GameState, attacker: Actor, target: Actor, attack: AttackDef): [number, number] {
  let [min, max] = attack.damage;
  let bonus = 0;
  if (hasSig(attacker, 'hazard_pay')) bonus += 2 * attacker.statuses.length;
  if (hasSig(target, 'liability_waiver')) bonus += 2;
  if (attack.kind === 'melee') {
    // Keep Away: a polearm used at its full length.
    if (attack.skill === 'polearms' && hasTechnique(attacker, 'polearms', 1) && chebyshev(attacker.pos, target.pos) === 2) bonus += 3;
    // Momentum: a run-up.
    if (hasPerk(attacker, 'momentum')) bonus += Math.min(4, attacker.fight['turn:steps'] ?? 0);
  }
  min += bonus;
  max += bonus;
  // Exit Interview: double against anything still surprised.
  if (attack.sig === 'exit_interview' && s.combat?.ambush && s.combat.round === 1 && !isParty(s, target)) {
    min *= 2;
    max *= 2;
  }
  // Glass Cannons: everybody hits harder.
  const scale = (mutatorDef(s.show.mutator)?.damage ?? 1) * dealtScale(s, attacker, target, attack.damageType, true);
  return [Math.round(min * scale), Math.round(max * scale)];
}

export type AttackOption =
  | { ok: true; attack: AttackDef; chance: number; min: number; max: number; cover: CoverLevel; affordable: boolean }
  | { ok: false; reason: string };

/** Which attack an actor would use on a target from where it stands, and how it would go. */
export function attackOption(s: GameState, attacker: Actor, target: Actor): AttackOption {
  const dist = chebyshev(attacker.pos, target.pos);
  const melee = attacker.attacks.find((a) => a.kind === 'melee');
  let attack: AttackDef | undefined;
  // Melee if it reaches. Long weapons reach two tiles, but not round a corner.
  if (melee && (dist <= 1 || (dist <= melee.range && hasLineOfSight(s.floor, attacker.pos, target.pos)))) attack = melee;
  else if (dist <= 1) attack = attacker.attacks[0];
  else {
    const ranged = attacker.attacks.filter((a) => a.kind === 'ranged');
    if (ranged.length === 0) return { ok: false, reason: 'Too far away. Get next to it.' };
    attack = ranged.find((a) => a.range >= dist);
    if (!attack) return { ok: false, reason: `Out of range (${ranged[0]!.name} reaches ${ranged[0]!.range} tiles).` };
    if (!hasLineOfSight(s.floor, attacker.pos, target.pos)) return { ok: false, reason: 'No line of sight.' };
  }
  if (!attack) return { ok: false, reason: 'Nothing to attack with.' };
  attack = effective(attacker, attack);
  const [min, max] = rawDamage(s, attacker, target, attack);
  const pierce = armorPierce(attacker, attack);
  return {
    ok: true,
    attack,
    chance: hitChance(s, attacker, target, attack),
    min: mitigate(target, min, attack.damageType, pierce),
    max: mitigate(target, max, attack.damageType, pierce),
    cover: attack.kind === 'ranged' ? coverLevel(s, attacker.pos, target.pos) : 0,
    affordable: attacker.ap >= attack.apCost,
  };
}

function article(name: string): string {
  return aName(name);
}

function sigEvent(host: Host, a: Actor, sig: string, text: string): void {
  host.events.emit({ type: 'SignatureTriggered', actorId: a.id, sig, text });
}

/** Take hit points off. Returns true if that was the last of them. */
function wound(host: Host, target: Actor, amount: number, by: Actor | null): boolean {
  const s = host.state;
  const mine = isParty(s, target);
  // Another crawler caught in it does not take that lying down.
  if (target.rival && target.faction === 'neutral' && amount > 0 && by && isParty(s, by)) turnHostile(host, target, 'party');
  if (target.redirectTo) {
    // Transfer of Liability: somebody else signed for this one.
    const other = s.actors[target.redirectTo];
    target.redirectTo = null;
    if (other && other.hp > 0 && other !== target) {
      note(host, target, `Transfer of Liability: ${theName(other.name)} takes ${amount} that was meant for ${target.name}.`, 'good');
      if (wound(host, other, amount, target)) host.kill(other, 'a transferred liability', target, 'liability_transfer');
      return false;
    }
  }
  if (target.elite === 'shielded' && amount > 0 && !target.fight['turn:shield']) {
    // The first thing to land on it each round lands on the shield.
    target.fight['turn:shield'] = 1;
    note(host, target, `${target.name}'s shield takes the hit and drops. The next one gets through.`, 'system');
    return false;
  }
  let left = target.hp - amount;
  if (left <= 0 && hasSig(target, 'golden_parachute')) {
    // Once a floor, the parachute opens. It is not cheap.
    const chute = sigItem(target, 'golden_parachute');
    if (chute && chute.usedOnFloor !== s.floor.depth) {
      chute.usedOnFloor = s.floor.depth;
      const cost = s.party.credits;
      s.party.credits = 0;
      left = 1;
      sigEvent(host, target, 'golden_parachute', `The ${itemName(chute)} opens. ${target.name} is left on 1 hit point. It cost ${cost} credits.`);
    }
  }
  const taken = target.hp - Math.max(0, left);
  target.hp = Math.max(0, left);
  if (mine) {
    s.stats.damageTaken += taken;
    tele(s, 'damageTaken', taken);
    if (taken > 0) noteBossHit(s, target, by);
  }
  if (target.boss === 'floor' && target.hp > 0) checkPhase(host, target);
  if (target.elite === 'understudy' && target.hp > 0 && by && isParty(s, by) && !target.fight['learned']) {
    // It has seen how you do it, and now it does it too.
    const theirs = by.attacks[0];
    const own = target.attacks[0];
    if (theirs && own) {
      target.fight['learned'] = 1;
      target.attacks[0] = {
        ...own,
        name: `Borrowed ${theirs.name}`,
        damageType: theirs.damageType,
        damage: [Math.max(own.damage[0], theirs.damage[0]), Math.max(own.damage[1], theirs.damage[1])],
        status: theirs.status ? { ...theirs.status } : own.status,
      };
      note(host, target, `${target.name} has learned the part. It will hit back with ${by.name}'s ${theirs.name}.`, 'hurt');
    }
  }
  if (by && isParty(s, by)) {
    s.stats.damageDealt += taken;
    // Collections: a third of what a marked target loses comes back.
    if (taken > 0 && by.hp > 0 && by.hp < by.hpMax && isClass(by, 'debt_collector') && target.statuses.some((st) => st.id === 'marked')) {
      const back = Math.min(by.hpMax - by.hp, Math.max(1, Math.round(taken / 3)));
      by.hp += back;
      host.events.emit({ type: 'Healed', actorId: by.id, amount: back, at: { ...by.pos } });
    }
  }
  if (mine && taken > 0 && hasSig(target, 'overtime')) host.adjustClock(-2000, 'Overtime Watch');
  if (mine && taken > 0 && target.hp > 0) {
    if (hasPerk(target, 'second_wind') && s.combat && !target.fight.secondWind && target.hp < target.hpMax * 0.3) {
      target.fight.secondWind = 1;
      const back = Math.round(target.hpMax * 0.2);
      target.hp = Math.min(target.hpMax, target.hp + back);
      host.events.emit({ type: 'Healed', actorId: target.id, amount: back, at: { ...target.pos } });
      note(host, target, `Second Wind: ${target.name} gets ${back} hit points back.`, 'good');
    }
    if (isClass(target, 'claims_adjuster') && !target.fight.excess) {
      // Excess: somebody hexed or marked pays half of it again.
      const liable = livingMobs(s)
        .filter((m) => m.aware && m.statuses.some((st) => st.id === 'hexed' || st.id === 'marked'))
        .sort((m, n) => chebyshev(m.pos, target.pos) - chebyshev(n.pos, target.pos))[0];
      if (liable) {
        target.fight.excess = 1;
        hurt(host, liable, Math.ceil(taken / 2), 'arcane', 'the excess', 'somebody else\'s excess', target, 'ability', 'excess');
        target.fight.excess = 0;
      }
    }
  }
  return target.hp <= 0;
}

/** A perk, trait or technique did something: put a line in the log. */
export function note(host: Host, a: Actor, text: string, tone: 'good' | 'hurt' | 'system' = 'system'): void {
  host.events.emit({ type: 'BuildNote', actorId: a.id, text, tone });
}

export function applyStatus(host: Host, target: Actor, id: StatusId, turns: number): void {
  if (target.kind === 'crawler' && !STATUSES[id].good) {
    const immune =
      (id === 'burning' && isSpecies(target, 'kiln_born')) ||
      (id === 'stunned' && isSpecies(target, 'committee')) ||
      (id === 'poisoned' && hasPerk(target, 'clean_living'));
    if (immune) return note(host, target, `${target.name} cannot be ${STATUSES[id].name.toLowerCase()}.`, 'good');
    // Grit shrugs things off sooner, and so does Clean Living.
    turns = Math.max(1, turns - Math.max(0, Math.floor(over(target, 'grit') / 3)) - (hasPerk(target, 'clean_living') ? 1 : 0));
  }
  const existing = target.statuses.find((st) => st.id === id);
  if (existing) existing.turns = Math.max(existing.turns, turns);
  else target.statuses.push({ id, turns });
  host.events.emit({ type: 'StatusApplied', actorId: target.id, name: target.name, statusId: id, turns });
}

/** Roll an attack. The attacker has already been checked for range and action points. */
export function performAttack(host: Host, attacker: Actor, target: Actor, attack: AttackDef): void {
  const s = host.state;
  attack = effective(attacker, attack);
  attacker.ap = Math.max(0, attacker.ap - attack.apCost);
  if (s.combat) s.combat.noisy = true;
  // Being attacked gets anybody's attention: a bystander that is hit at, hit or miss, is in the fight from now on.
  if (s.combat && isParty(s, attacker) && !isParty(s, target)) pullIntoCombat(host, target);
  const rng = new Rng(s.rng.combat);
  const chance = hitChance(s, attacker, target, attack);
  const mine = isParty(s, attacker);
  const opening = openingRound(s);
  /** Whatever happens, this attack has now been made. */
  const spent = () => {
    attacker.fight.attacks = (attacker.fight.attacks ?? 0) + 1;
    delete attacker.fight['pounce'];
    delete attacker.fight['turn:sureHit'];
    if (attack.kind === 'melee') delete attacker.fight['turn:steps'];
  };
  const at = { ...target.pos };
  const targetIsParty = isParty(s, target);
  let roll = rng.float() * 100;
  for (const wearer of [attacker, target]) {
    if (!hasSig(wearer, 'second_opinion')) continue;
    // Rolled twice, and a coin decides. The helmet is very pleased with itself.
    const second = rng.float() * 100;
    const useSecond = rng.chance(0.5);
    sigEvent(host, wearer, 'second_opinion', `Second Opinion: rolled ${Math.floor(roll) + 1} and ${Math.floor(second) + 1}. The coin says ${Math.floor(useSecond ? second : roll) + 1}.`);
    if (useSecond) roll = second;
    break;
  }
  if (roll >= chance) {
    host.events.emit({
      type: 'AttackMissed',
      attackerId: attacker.id,
      targetId: target.id,
      attackerName: attacker.name,
      targetName: target.name,
      attackName: attack.name,
      attackId: attack.id,
      chance,
      targetIsParty,
      at,
    });
    if (hasSig(attacker, 'participation')) {
      attacker.bonusAp += 1;
      sigEvent(host, attacker, 'participation', 'Participation Trophy: you missed, so here is 1 extra action point next turn.');
    }
    spent();
    if (mine) trainSkill(s, attacker, attack.skill, 1);
    return;
  }
  const [min, max] = rawDamage(s, attacker, target, attack);
  const before = target.hp;
  const killed = wound(host, target, mitigate(target, rng.int(min, max), attack.damageType, armorPierce(attacker, attack)), attacker);
  const damage = before - target.hp;
  spent();
  if (mine) {
    trainSkill(s, attacker, attack.skill, killed ? 4 : 2);
    tele(s, attack.kind === 'melee' ? 'dmg:melee' : 'dmg:ranged', damage);
  }
  host.events.emit({
    type: 'AttackHit',
    attackerId: attacker.id,
    targetId: target.id,
    attackerName: attacker.name,
    targetName: target.name,
    attackName: attack.name,
    attackId: attack.id,
    chance,
    verb: attack.verb,
    damage,
    damageType: attack.damageType,
    targetIsParty,
    at,
    killed,
  });
  if (hasSig(attacker, 'participation') && s.party.viewers > 0) {
    s.party.viewers = Math.max(0, s.party.viewers - 5);
  }
  if (killed) {
    if (attack.sig === 'severance' && attacker.hp > 0) {
      attacker.ap += 2;
      sigEvent(host, attacker, 'severance', 'Severance Package: 2 action points back.');
    }
    if (mine && attacker.hp > 0) onPartyKill(host, attacker, target, attack, opening);
    host.kill(target, `${article(attacker.name)}'s ${attack.name}`, attacker, attack.id);
  } else if (attack.status && rng.chance(attack.status.chance)) {
    applyStatus(host, target, attack.status.id, attack.status.turns);
  } else if (mine) {
    // Techniques: what a practised hand adds to a hit that did not come with a status of its own.
    if (attack.skill === 'blades' && hasTechnique(attacker, 'blades', 1) && rng.chance(0.2)) applyStatus(host, target, 'bleed', 3);
    else if (attack.skill === 'bludgeons' && hasTechnique(attacker, 'bludgeons', 1) && rng.chance(0.15)) applyStatus(host, target, 'stunned', 1);
    else if (attack.skill === 'unarmed' && hasTechnique(attacker, 'unarmed', 2) && rng.chance(0.2)) applyStatus(host, target, 'stunned', 1);
    else if (attack.damageType === 'shock' && hasPerk(attacker, 'static_cling') && rng.chance(0.25)) applyStatus(host, target, 'stunned', 1);
  }
  if (!mine || attacker.hp <= 0 || host.state.combat === null) return;
  // Double Tap: now and then a shot is free.
  if (attack.kind === 'ranged' && hasTechnique(attacker, 'ranged', 2) && rng.chance(0.25)) {
    attacker.ap += attack.apCost;
    note(host, attacker, `Double Tap: that one cost nothing. ${attack.apCost} action points back.`, 'good');
  }
  // Committee: any other business.
  if (attack.kind === 'melee' && isSpecies(attacker, 'committee') && damage > 0) {
    const other = livingMobs(s).find((m) => m !== target && m.aware && chebyshev(m.pos, attacker.pos) <= 1);
    if (other) hurt(host, other, Math.max(1, Math.round(damage / 2)), attack.damageType, 'Any Other Business', `${article(attacker.name)}'s ${attack.name}`, attacker, 'ability', attack.id);
  }
}

/** What a crawler gets for killing something with an attack: techniques, perks, and an Understudy's new part. */
function onPartyKill(host: Host, attacker: Actor, target: Actor, attack: AttackDef, opening: boolean): void {
  const s = host.state;
  if (attack.skill === 'blades' && hasTechnique(attacker, 'blades', 2)) {
    attacker.ap += 1;
    note(host, attacker, 'Flourish: 1 action point back.', 'good');
  }
  if (attack.skill === 'polearms' && hasTechnique(attacker, 'polearms', 2)) {
    attacker.freeSteps += 2;
    note(host, attacker, 'Sweep: 2 free steps.', 'good');
  }
  if (opening) {
    tele(s, 'ambushKills');
    if (hasTechnique(attacker, 'stealth', 2)) {
      attacker.ap += 2;
      note(host, attacker, 'Clean Getaway: 2 action points back.', 'good');
    }
  }
  if (isSpecies(attacker, 'understudy') && target.attacks[0]) {
    const theirs = target.attacks[0];
    attacker.mimic = { damageType: theirs.damageType, status: theirs.status ? { ...theirs.status } : undefined };
  }
}

/** Crowd Pleaser: the first kill of a turn is worth an action point on the next. Called for any kill a crawler makes. */
export function creditKill(host: Host, killer: Actor): void {
  if (!hasPerk(killer, 'crowd_pleaser') || killer.fight['turn:pleased'] || !host.state.combat) return;
  killer.fight['turn:pleased'] = 1;
  killer.bonusAp += 1;
  note(host, killer, 'Crowd Pleaser: 1 extra action point next turn.', 'good');
}

/**
 * Damage that is not an attack roll: statuses ('status', with `via` the status
 * id), telegraphed area attacks ('area') and thrown items ('item').
 */
export function hurt(
  host: Host,
  target: Actor,
  raw: number,
  type: DamageType,
  source: string,
  cause: string,
  by: Actor | null,
  kind: 'status' | 'area' | 'item' | 'burst' | 'ability' | 'hazard',
  via: string = kind,
): void {
  const s = host.state;
  if (kind !== 'status') raw = Math.round(raw * (mutatorDef(s.show.mutator)?.damage ?? 1));
  // Minutes of the Meeting: a swarm takes a blast everywhere at once.
  if ((kind === 'area' || kind === 'item' || kind === 'burst') && isSpecies(target, 'committee')) raw *= 2;
  if (kind === 'area' && hasSig(target, 'liability_waiver')) {
    sigEvent(host, target, 'liability_waiver', `Liability Waiver: ${source} does nothing to ${target.name}.`);
    return;
  }
  const before = target.hp;
  const killed = wound(host, target, mitigate(target, raw, type), by);
  host.events.emit({
    type: 'ActorDamaged',
    actorId: target.id,
    name: target.name,
    amount: before - target.hp,
    damageType: type,
    source,
    kind,
    byId: by?.id ?? null,
    targetIsParty: isParty(s, target),
    at: { ...target.pos },
  });
  if (killed) host.kill(target, cause, by, via);
}

// ---------------------------------------------------------------- starting and ending

/** Would this mob notice this crawler right now? */
export function perceives(s: GameState, mob: Actor, crawler: Actor): boolean {
  // Nothing sees into a safe room.
  if (inSafeRoom(s.floor, crawler.pos.x, crawler.pos.y)) return false;
  // Take a Number: nobody ordinary looks up at somebody waiting their turn.
  if (ticketHides(s, mob)) return false;
  // Stage Lights: under them there is no such thing as quiet.
  const lit = isLit(s, crawler.pos);
  const sneaking = crawler.sneaking && !lit;
  const loud = hasSig(crawler, 'loud_shirt');
  let range = mob.perception + (loud ? 3 : 0);
  if (mob.behavior === 'asleep') {
    if (sneaking) return false;
    range = ASLEEP_NOTICE_RADIUS * (loud ? 2 : 1);
  } else {
    if (sneaking) range = Math.floor(range * SNEAK_PERCEPTION);
    // Quiet gear takes tiles off; it never makes you invisible to something next to you.
    range = Math.max(1, range - (lit ? 0 : crawler.stealth));
  }
  if (chebyshev(mob.pos, crawler.pos) > range) return false;
  return hasLineOfSight(s.floor, mob.pos, crawler.pos);
}

/**
 * Begin a fight. `trigger` is the mob that noticed the party, or the mob the
 * party jumped. An ambush costs the other side the whole first round.
 */
export function startCombat(host: Host, trigger: Actor, ambush: boolean): void {
  const s = host.state;
  if (s.mode !== 'explore') return;
  const party = livingParty(s);
  if (party.length === 0 || trigger.hp <= 0) return;
  // No fights start with the party in a safe room, from either side.
  if (party.every((p) => inSafeRoom(s.floor, p.pos.x, p.pos.y))) return;
  // Jumping another crawler makes an enemy of it.
  if (trigger.faction === 'neutral') {
    // A stray is nobody's enemy and nobody's fight.
    if (!trigger.rival) return;
    turnHostile(host, trigger, 'party');
  }

  const foes: Actor[] = [trigger];
  for (const m of livingMobs(s)) {
    if (m === trigger) continue;
    const sameGroup = m.group === trigger.group && chebyshev(m.pos, trigger.pos) <= GROUP_RADIUS;
    const watching =
      m.behavior !== 'asleep' &&
      party.some((p) => chebyshev(m.pos, p.pos) <= m.perception + 2 && hasLineOfSight(s.floor, m.pos, p.pos));
    if (sameGroup || watching) foes.push(m);
  }
  for (const m of foes) wake(m);
  for (const p of party) {
    p.moveIntent = null;
    p.queuedStep = null;
    p.path = null;
    p.moveCooldownMs = 0;
    p.ap = p.apMax;
    p.guard = 0;
    p.bonusAp = 0;
    p.freeSteps = 0;
    p.fight = {};
    p.redirectTo = null;
    for (const k of p.abilities) k.usedFight = false;
    // Entrance Music: jumped, and ready for it.
    if (!ambush && hasPerk(p, 'entrance_music')) p.bonusAp = 2;
    if ((isSpecies(p, 'live_wire') || isClass(p, 'gaffer')) && p.charge < p.chargeMax) p.charge++;
    if (ambush) trainSkill(s, p, 'stealth', p.sneaking ? 6 : 3);
  }
  if (ambush) tele(s, 'ambushes');

  const rng = new Rng(s.rng.combat);
  const rolls = new Map<ActorId, number>();
  for (const a of [...party, ...foes]) {
    const mine = isParty(s, a);
    // Something that sprang out of the furniture goes before anybody has turned round.
    rolls.set(a.id, a.initiative + rng.int(0, 4) + (mine ? 0.5 : 0) + (mine && ambush ? 100 : 0) + (a.fight['pounce'] ? 50 : 0));
  }
  const order = [...rolls.keys()].sort((a, b) => rolls.get(b)! - rolls.get(a)! || (a < b ? -1 : 1));

  s.combat = {
    round: 1,
    order,
    turn: -1,
    active: '',
    ambush,
    actionDelayMs: 0,
    path: null,
    fleeRounds: 0,
    noisy: false,
    memo: { attacks: 0, retreats: 0, actions: 0 },
  };
  s.mode = 'combat';
  s.stats.fights++;
  if (!s.clock.pausedBy.includes(COMBAT_PAUSE_REASON)) {
    s.clock.pausedBy.push(COMBAT_PAUSE_REASON);
    host.events.emit({ type: 'ClockPauseChanged', pausedBy: [...s.clock.pausedBy] });
  }
  host.events.emit({ type: 'CombatStarted', ambush, enemies: foes.map((m) => ({ id: m.id, name: m.name })) });
  advance(host);
}

function wake(m: Actor): void {
  m.aware = true;
  m.hidden = false;
  if (m.behavior === 'asleep' || m.behavior === 'lurk') m.behavior = 'guard';
  m.moveIntent = null;
  m.telegraph = null;
}

/**
 * Another crawler stops being a bystander: it is on the dungeon's side of every fight from here on.
 * `by` is who started it. The party starting it on somebody who had not is remembered if it ends in a death.
 */
export function turnHostile(host: Host, a: Actor, by: 'them' | 'party'): void {
  if (a.faction !== 'neutral' || a.hp <= 0) return;
  const s = host.state;
  a.faction = 'dungeon';
  a.path = null;
  a.behavior = 'guard';
  a.home = { ...a.pos };
  const r = s.rivals?.find((v) => v.id === a.rival);
  if (r) {
    r.hostile = true;
    r.wronged = by === 'party';
  }
  const def = rivalDef(a.rival);
  host.events.emit({ type: 'RivalTurned', rivalId: a.rival ?? '', name: a.name, by, taunt: def?.taunt ?? '' });
  if (s.combat) pullIntoCombat(host, a);
}

/** Bring a mob that was minding its own business into the fight in progress. */
export function pullIntoCombat(host: Host, mob: Actor): void {
  const c = host.state.combat;
  if (!c || mob.hp <= 0 || mob.aware) return;
  wake(mob);
  if (!c.order.includes(mob.id)) c.order.push(mob.id);
}

export function endCombat(host: Host, outcome: 'victory' | 'fled' | 'left' | 'safe'): void {
  const s = host.state;
  const c = s.combat;
  if (!c) return;
  for (const m of livingMobs(s)) {
    if (!m.aware) continue;
    m.aware = false;
    m.telegraph = null;
    m.statuses = [];
    m.guard = 0;
    m.ap = m.apMax;
    m.noticeCooldownMs = LOST_TRACK_MS;
    // It stays where the chase left it.
    m.home = { ...m.pos };
  }
  for (const p of livingParty(s)) {
    p.ap = p.apMax;
    p.guard = 0;
    p.statuses = [];
    p.bonusAp = 0;
    p.freeSteps = 0;
    p.fight = {};
    p.redirectTo = null;
    for (const k of p.abilities) {
      k.usedFight = false;
      k.cooldown = 0;
    }
    // A companion licks its wounds once a fight is won: three tenths of its hit points back.
    if (p.companion && outcome === 'victory') p.hp = Math.min(p.hpMax, p.hp + Math.round(p.hpMax * 0.3));
    if (hasPerk(p, 'trickle_charger')) p.charge = Math.min(p.chargeMax, p.charge + 1);
    if (outcome === 'victory' && hasPerk(p, 'last_word')) {
      p.mana = Math.min(p.manaMax, p.mana + 8);
      p.charge = Math.min(p.chargeMax, p.charge + 1);
    }
  }
  s.combat = null;
  if (s.mode === 'combat') s.mode = 'explore';
  if (s.clock.pausedBy.includes(COMBAT_PAUSE_REASON)) {
    s.clock.pausedBy = s.clock.pausedBy.filter((r) => r !== COMBAT_PAUSE_REASON);
    host.events.emit({ type: 'ClockPauseChanged', pausedBy: [...s.clock.pausedBy] });
  }
  host.events.emit({ type: 'CombatEnded', outcome, rounds: c.round });
}

/** Called by the Game whenever anything dies, so the turn order stays true. */
export function onActorKilled(host: Host, a: Actor): void {
  const s = host.state;
  const c = s.combat;
  if (!c) return;
  const idx = c.order.indexOf(a.id);
  if (idx >= 0) {
    c.order.splice(idx, 1);
    if (idx <= c.turn) c.turn--;
  }
  if (livingParty(s).length === 0) return;
  if (!livingMobs(s).some((m) => m.aware)) endCombat(host, 'victory');
}

// ---------------------------------------------------------------- turns

/** Hand the turn to the next actor who is able to take one. */
function advance(host: Host): void {
  for (let guard = 0; guard < 500; guard++) {
    const s = host.state;
    const c = s.combat;
    if (!c || s.mode !== 'combat') return;
    c.turn++;
    if (c.turn >= c.order.length) {
      if (!endRound(host)) return;
      c.turn = 0;
    }
    const a = s.actors[c.order[c.turn]!];
    if (!a || a.hp <= 0) continue;
    if (beginTurn(host, a)) return;
  }
}

/** Start an actor's turn. Returns false if it does not get to act after all. */
function beginTurn(host: Host, a: Actor): boolean {
  const s = host.state;
  const c = s.combat!;
  const mine = isParty(s, a);
  const over = () => host.state.combat !== c || a.hp <= 0;
  c.active = a.id;
  c.path = null;
  c.memo = { attacks: 0, retreats: 0, actions: 0 };
  a.guard = 0;
  a.ap = a.apMax + a.bonusAp;
  a.bonusAp = 0;
  a.freeSteps = (hasSig(a, 'timeshare') ? 2 : 0) + (hasPerk(a, 'cardio') ? 1 : 0);
  for (const key of Object.keys(a.fight)) if (key.startsWith('turn:')) delete a.fight[key];
  a.redirectTo = null;
  for (const k of a.abilities) if (k.cooldown > 0) k.cooldown = Math.max(0, Math.ceil(k.cooldown) - 1);

  if (!mine && c.ambush && c.round === 1) {
    a.ap = 0;
    host.events.emit({ type: 'TurnStarted', actorId: a.id, name: a.name, round: c.round, party: false, skipped: 'surprised' });
    return false;
  }

  if (a.telegraph) {
    resolveTelegraph(host, a);
    if (over()) return false;
    a.ap = Math.max(0, a.ap - SLAM_AP);
  }

  // Tidy: a Janitor wipes off the oldest thing wrong with them before it can do anything.
  if (mine && isClass(a, 'janitor')) {
    const dirt = a.statuses.find((st) => !STATUSES[st.id].good);
    if (dirt) {
      a.statuses = a.statuses.filter((st) => st !== dirt);
      note(host, a, `Tidy: ${a.name} wipes off the ${STATUSES[dirt.id].name.toLowerCase()}.`, 'good');
    }
  }

  let stunned = false;
  for (const st of [...a.statuses]) {
    const def = STATUSES[st.id];
    st.turns--;
    if (st.id === 'marked' && st.turns <= 0 && !mine) {
      // A Final Demand that was never paid costs the collector.
      const collector = livingParty(s).find((p) => isClass(p, 'debt_collector'));
      if (collector) {
        hurt(host, collector, 6, 'arcane', 'an unpaid mark', 'an unpaid debt', null, 'status', 'marked');
        if (host.state.combat !== c) return false;
      }
    }
    if (def.damagePerTurn) {
      hurt(host, a, def.damagePerTurn, def.damageType ?? 'physical', def.name, def.cause ?? def.name.toLowerCase(), null, 'status', st.id);
      if (over()) return false;
    }
    if (def.apPenalty) a.ap = Math.max(0, a.ap - def.apPenalty);
    if (def.skipTurn) stunned = true;
  }
  a.statuses = a.statuses.filter((st) => st.turns > 0);

  if (stunned) {
    a.ap = 0;
    host.events.emit({ type: 'TurnStarted', actorId: a.id, name: a.name, round: c.round, party: mine && a.controllable, skipped: 'stunned' });
    return false;
  }
  if (hasSig(a, 'kidney') && a.hp < a.hpMax) {
    const amount = Math.min(4, a.hpMax - a.hp);
    a.hp += amount;
    host.events.emit({ type: 'Healed', actorId: a.id, amount, at: { ...a.pos } });
  }
  if (hasSig(a, 'the_intern')) {
    const roll = new Rng(s.rng.combat).float();
    if (roll < 0.25) {
      a.ap += 2;
      sigEvent(host, a, 'the_intern', 'The Intern fetches coffee: 2 extra action points this turn.');
    } else if (roll < 0.5) {
      a.ap = Math.max(0, a.ap - 1);
      sigEvent(host, a, 'the_intern', 'The Intern gets underfoot: 1 action point lost this turn.');
    }
  }
  if (!mine) {
    mobTurnStart(host, a);
    if (over()) return false;
  }
  // A companion that mends does it first thing, for whoever in the party is worst off.
  const mend = mine ? (companionDef(a.companion)?.mend ?? 0) * s.floor.depth : 0;
  if (mend > 0) {
    const hurtOne = livingParty(s).filter((p) => p.hp < p.hpMax).sort((p, q) => p.hp / p.hpMax - q.hp / q.hpMax)[0];
    if (hurtOne) {
      const amount = Math.min(mend, hurtOne.hpMax - hurtOne.hp);
      hurtOne.hp += amount;
      host.events.emit({ type: 'Healed', actorId: hurtOne.id, amount, at: { ...hurtOne.pos } });
      note(host, a, `${a.name} looks after ${hurtOne === a ? 'itself' : hurtOne.name}: ${amount} hit points back.`, 'good');
    }
  }
  host.events.emit({ type: 'TurnStarted', actorId: a.id, name: a.name, round: c.round, party: mine && a.controllable });
  c.actionDelayMs = mine && a.controllable ? 0 : MOB_ACTION_DELAY_MS;
  return true;
}

function finishTurn(host: Host, a: Actor): void {
  const s = host.state;
  const c = s.combat;
  if (!c || c.active !== a.id) return;
  c.path = null;
  // Whatever a crawler did not spend goes into bracing for what is coming.
  a.guard = isParty(s, a) ? Math.min(guardMax(a), a.ap * GUARD_PER_AP) : 0;
  host.events.emit({ type: 'TurnEnded', actorId: a.id, guard: a.guard });
  // In Transit: a belt carries whatever ended its turn on it.
  for (let n = 0; n < 2 && a.hp > 0 && host.state.combat === c; n++) if (!carry(host, a)) break;
  if (host.state.combat !== c) return;
  advance(host);
}

/** End of a round: the noise brings company, and a party out of reach gets away. */
/** Rounds with nothing in sight and nobody hurt before a fight is called off. */
export const STALEMATE_ROUNDS = 6;
/** How far a mob will walk to join or keep up a fight it cannot see. */
const ROUTE_STEPS = 40;

/**
 * Can this mob do anything about the party: see it, or walk to it? Something
 * shut in a vault or across the water can hear a fight without being part of it.
 */
function canComeFor(s: GameState, mob: Actor, party: Actor[]): boolean {
  if (party.some((p) => chebyshev(mob.pos, p.pos) <= FOV_RADIUS + 2 && hasLineOfSight(s.floor, mob.pos, p.pos))) return true;
  const map = reach(s, mob.pos, ROUTE_STEPS, { doors: true, ignoreActors: true, noSafe: true });
  const w = s.floor.width;
  for (const p of party) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx !== 0 || dy !== 0) && map.has((p.pos.y + dy) * w + p.pos.x + dx)) return true;
      }
    }
  }
  return false;
}

function endRound(host: Host): boolean {
  const s = host.state;
  const c = s.combat!;
  const party = livingParty(s);

  if (c.noisy) {
    const names: string[] = [];
    for (const m of livingMobs(s)) {
      if (m.aware) continue;
      const radius = m.behavior === 'asleep' ? HEARING_RADIUS_ASLEEP : HEARING_RADIUS;
      if (!party.some((p) => chebyshev(m.pos, p.pos) <= radius)) continue;
      // Heard it, and cannot get there: it stays where it is.
      if (!canComeFor(s, m, party)) continue;
      wake(m);
      c.order.push(m.id);
      names.push(m.name);
    }
    if (names.length > 0) host.events.emit({ type: 'ReinforcementsArrived', names });
  }
  c.noisy = false;

  const foes = livingMobs(s).filter((m) => m.aware);
  if (foes.length === 0) {
    endCombat(host, 'victory');
    return false;
  }
  // Something close by only keeps the fight going if it can see the party or walk to it.
  const contact = foes.some((m) => {
    const near = party.some((p) => chebyshev(m.pos, p.pos) <= FLEE_DISTANCE);
    const sees = party.some((p) => chebyshev(m.pos, p.pos) <= FOV_RADIUS + 2 && hasLineOfSight(s.floor, m.pos, p.pos));
    return sees || (near && canComeFor(s, m, party));
  });
  c.fleeRounds = contact ? 0 : c.fleeRounds + 1;
  if (c.fleeRounds >= FLEE_ROUNDS) {
    endCombat(host, 'fled');
    return false;
  }
  // A fight in which nobody can see anybody and nobody has been hurt for a while is not a fight.
  const tally = [...foes, ...party].reduce((sum, a) => sum + a.hp, 0);
  c.quietRounds = tally === c.tally ? (c.quietRounds ?? 0) + 1 : 0;
  c.tally = tally;
  const inSight = foes.some((m) => !m.hidden && s.floor.visible[m.pos.y * s.floor.width + m.pos.x] === 1);
  if (c.quietRounds >= STALEMATE_ROUNDS && !inSight) {
    endCombat(host, 'fled');
    return false;
  }
  c.round++;
  // The floor has its own clock, and a round of a fight is worth a few seconds of it.
  advanceTheme(host, ROUND_MS, true);
  return host.state.combat === c;
}

// ---------------------------------------------------------------- telegraphed area attacks

function declareTelegraph(host: Host, mob: Actor): void {
  const s = host.state;
  const slam = mob.slam!;
  const tiles: Vec2[] = [];
  for (const [dx, dy] of DIRS8) {
    const x = mob.pos.x + dx;
    const y = mob.pos.y + dy;
    if (standable(s, x, y)) tiles.push({ x, y });
  }
  mob.telegraph = { ...slam, tiles };
  mob.ap = 0;
  host.events.emit({ type: 'TelegraphStarted', actorId: mob.id, name: mob.name, attackName: slam.name, tiles });
}

function resolveTelegraph(host: Host, mob: Actor): void {
  const s = host.state;
  const t = mob.telegraph!;
  mob.telegraph = null;
  if (s.combat) s.combat.noisy = true;
  const rng = new Rng(s.rng.combat);
  // It hits whoever is standing there, friend or not.
  const victims = t.tiles.map((p) => actorAt(s, p.x, p.y)).filter((v): v is Actor => v !== null && v !== mob);
  host.events.emit({ type: 'TelegraphResolved', actorId: mob.id, name: mob.name, attackName: t.name, hits: victims.length });
  for (const v of victims) {
    if (v.hp <= 0) continue;
    hurt(host, v, rng.int(t.damage[0], t.damage[1]), t.damageType, t.name, `${article(mob.name)}'s ${t.name}`, mob, 'area');
    if (host.state.combat === null) return;
  }
}

// ---------------------------------------------------------------- the party's actions

export function refuse(host: Host, reason: string): void {
  host.events.emit({ type: 'ActionRefused', reason });
}

/** How far a crawler can still walk this turn: action points, plus any steps that are free. */
export function moveBudget(a: Actor): number {
  return a.ap + a.freeSteps;
}

/** Pay for one step. Free steps are used first. */
function payStep(a: Actor): void {
  if (a.freeSteps > 0) a.freeSteps -= 1;
  else a.ap -= 1;
  a.fight['turn:steps'] = (a.fight['turn:steps'] ?? 0) + 1;
}

/** The actor, if it is a party member and it is its turn. */
export function activeMember(host: Host, actorId: ActorId): Actor | null {
  const s = host.state;
  const c = s.combat;
  if (!c || s.mode !== 'combat' || c.active !== actorId) return null;
  const a = s.actors[actorId];
  return a && a.controllable && a.hp > 0 ? a : null;
}

/** A crawler with nothing left to spend ends its turn by itself, unless it is standing on a way out. */
export function afterPartyAction(host: Host, a: Actor): void {
  const s = host.state;
  const c = s.combat;
  if (!c || c.active !== a.id || a.hp <= 0) return;
  if (moveBudget(a) > 0 || c.path) return;
  if (s.floor.tiles[a.pos.y * s.floor.width + a.pos.x] === Tile.StairsDown) return;
  finishTurn(host, a);
}

function attackTarget(host: Host, a: Actor, target: Actor): void {
  const option = attackOption(host.state, a, target);
  if (!option.ok) return refuse(host, option.reason);
  if (!option.affordable) {
    return refuse(host, `${option.attack.name} takes ${option.attack.apCost} action points. You have ${a.ap}.`);
  }
  performAttack(host, a, target, option.attack);
  afterPartyAction(host, a);
}

/** Open a door next to a crawler. Returns true if the command was about a door at all. */
function tryDoor(host: Host, a: Actor, x: number, y: number): boolean {
  const s = host.state;
  if (!inBounds(s.floor, x, y)) return false;
  const i = y * s.floor.width + x;
  const t = s.floor.tiles[i]!;
  if (t !== Tile.DoorClosed && t !== Tile.DoorLocked) return false;
  if (x !== a.pos.x && y !== a.pos.y) return true;
  if (t === Tile.DoorLocked) {
    const keyId = s.floor.locks[i] ?? 'unknown';
    if (!s.party.keyRing.includes(keyId)) {
      host.events.emit({ type: 'DoorLockedBump', actorId: a.id, at: { x, y }, keyId });
      return true;
    }
  }
  if (a.ap < 1) {
    refuse(host, 'No action points left. Space ends your turn.');
    return true;
  }
  a.ap -= 1;
  host.openDoor(a, x, y);
  afterPartyAction(host, a);
  return true;
}

export function combatStep(host: Host, actorId: ActorId, dx: number, dy: number): void {
  const a = activeMember(host, actorId);
  if (!a) return;
  const s = host.state;
  s.combat!.path = null;
  const x = a.pos.x + Math.sign(dx);
  const y = a.pos.y + Math.sign(dy);
  if (x === a.pos.x && y === a.pos.y) return;
  const other = actorAt(s, x, y);
  if (other && hostile(a, other)) return attackTarget(host, a, other);
  if (other && isParty(s, other) && !other.controllable) {
    // The companion is in the way: change places with it, for the price of a step.
    if (moveBudget(a) < 1) return refuse(host, 'No action points left. Space ends your turn.');
    payStep(a);
    other.pos = { ...a.pos };
    host.moveActor(a, x, y);
    afterPartyAction(host, a);
    return;
  }
  if (other) return;
  if (tryDoor(host, a, x, y)) return;
  if (isFeature(s, x, y) && (dx === 0 || dy === 0)) {
    if (tileAt(s.floor, x, y) === Tile.Dispenser) return refuse(host, 'Nobody is handing out tickets in the middle of a fight.');
    if (a.ap < FEATURE_AP) return refuse(host, `Opening a valve takes ${FEATURE_AP} action points.`);
    a.ap -= FEATURE_AP;
    bumpFeature(host, a, x, y);
    if (host.state.combat) afterPartyAction(host, a);
    return;
  }
  if (!canStep(s, a.pos, { x, y })) return;
  if (moveBudget(a) < 1) return refuse(host, 'No action points left. Space ends your turn.');
  payStep(a);
  host.moveActor(a, x, y);
  afterPartyAction(host, a);
}

export function combatClick(host: Host, actorId: ActorId, x: number, y: number): void {
  const a = activeMember(host, actorId);
  if (!a) return;
  const s = host.state;
  const c = s.combat!;
  c.path = null;
  if (!inBounds(s.floor, x, y) || (x === a.pos.x && y === a.pos.y)) return;
  const i = y * s.floor.width + x;
  const other = actorAt(s, x, y);
  if (other && hostile(a, other) && s.floor.visible[i]) return attackTarget(host, a, other);
  if (chebyshev(a.pos, { x, y }) === 1 && tryDoor(host, a, x, y)) return;
  if (!s.floor.explored[i]) return;
  const map = reach(s, a.pos, moveBudget(a));
  const node = map.get(i);
  if (!node || node.cost === 0) return refuse(host, moveBudget(a) < 1 ? 'No action points left. Space ends your turn.' : 'Too far to reach this turn.');
  c.path = routeTo(map, i, s.floor.width);
  c.actionDelayMs = 0;
}

export function endTurn(host: Host, actorId: ActorId): void {
  const a = activeMember(host, actorId);
  if (a) finishTurn(host, a);
}

// ---------------------------------------------------------------- mob turns

function nearestTarget(s: GameState, mob: Actor): Actor | null {
  let best: Actor | null = null;
  // Something fighting on the party's side goes for whatever in the fight is nearest.
  const foes = isParty(s, mob) ? livingMobs(s).filter((m) => m.aware && !m.hidden) : livingParty(s);
  for (const p of foes) {
    if (!best || chebyshev(mob.pos, p.pos) < chebyshev(mob.pos, best.pos)) best = p;
  }
  return best;
}

/** Take one step along the shortest route to any tile the mob would like to be on. */
function approach(host: Host, mob: Actor, wanted: (p: Vec2) => boolean): boolean {
  const s = host.state;
  const { width } = s.floor;
  if (mob.ap < 1) return false;
  const find = (map: Map<number, ReachNode>): number => {
    for (const [i, node] of map) {
      if (node.cost > 0 && wanted({ x: i % width, y: Math.floor(i / width) })) return i;
    }
    return -1;
  };
  // Round the ice if there is a way round: a route across it is a route to wherever the slide ends.
  const icy = s.floor.themeId === 'coldchain';
  let map = reach(s, mob.pos, 60, { doors: true, noSafe: true, noIce: icy });
  let goal = find(map);
  if (goal < 0 && icy) {
    map = reach(s, mob.pos, 60, { doors: true, noSafe: true });
    goal = find(map);
  }
  if (goal < 0) {
    // The way is full of other mobs: shuffle up behind them.
    map = reach(s, mob.pos, 60, { doors: true, ignoreActors: true, noSafe: true });
    goal = find(map);
    if (goal < 0) return false;
  }
  const step = routeTo(map, goal, width)[0];
  if (!step) return false;
  if (s.floor.tiles[step.y * width + step.x] === Tile.DoorClosed) {
    mob.ap -= 1;
    host.openDoor(mob, step.x, step.y);
    return true;
  }
  if (!canStep(s, mob.pos, step)) return false;
  mob.ap -= 1;
  host.moveActor(mob, step.x, step.y);
  return true;
}

/** Step to whichever neighbouring tile is farthest from the target. */
function retreat(host: Host, mob: Actor, target: Actor): boolean {
  const s = host.state;
  if (mob.ap < 1) return false;
  const far = (p: Vec2) => chebyshev(p, target.pos) * 1000 + (p.x - target.pos.x) ** 2 + (p.y - target.pos.y) ** 2;
  let best: Vec2 | null = null;
  for (const [dx, dy] of DIRS8) {
    const p = { x: mob.pos.x + dx, y: mob.pos.y + dy };
    if (!canStep(s, mob.pos, p) || inSafeRoom(s.floor, p.x, p.y) || far(p) <= far(mob.pos)) continue;
    if (!best || far(p) > far(best)) best = p;
  }
  if (!best) return false;
  mob.ap -= 1;
  host.moveActor(mob, best.x, best.y);
  s.combat!.memo.retreats++;
  return true;
}

const SUPPORT_AP = 3;

/** A caster patches up or eggs on a friend who needs it. Returns true if it did. */
function support(host: Host, mob: Actor): boolean {
  const s = host.state;
  const def = mob.defId ? mobDef(mob.defId)?.support : undefined;
  if (!def) return false;
  const friends = livingMobs(s).filter((m) => m !== mob && m.aware && chebyshev(m.pos, mob.pos) <= 6);
  const friend =
    def.kind === 'heal'
      ? friends.filter((m) => m.hp * 10 < m.hpMax * 6).sort((a, b) => a.hp / a.hpMax - b.hp / b.hpMax)[0]
      : friends.filter((m) => m.bonusAp === 0 && m.role !== 'caster').sort((a, b) => b.hpMax - a.hpMax)[0];
  if (!friend) return false;
  mob.ap -= SUPPORT_AP;
  mob.fight['turn:support'] = 1;
  if (def.kind === 'heal') {
    const back = Math.min(friend.hpMax - friend.hp, Math.max(2, Math.round(friend.hpMax * 0.25)));
    friend.hp += back;
    host.events.emit({ type: 'Healed', actorId: friend.id, amount: back, at: { ...friend.pos } });
    note(host, mob, `${mob.name} ${def.verb} ${friend.name}: ${back} hit points back.`, 'hurt');
  } else {
    friend.bonusAp += 2;
    note(host, mob, `${mob.name} ${def.verb} ${friend.name}: 2 more action points on its next turn.`, 'hurt');
  }
  return true;
}

/**
 * One thing a mob does on its turn. Returns false when it is finished.
 * Roles (docs/PRD.md section 5.12): fodder walks up and hits you; a bruiser does
 * the same and winds up area attacks; a skirmisher hits and backs off; a ranged
 * mob keeps its distance and shoots.
 */
function mobAct(host: Host, mob: Actor): boolean {
  const s = host.state;
  const c = s.combat!;
  if (++c.memo.actions > 16 || mob.ap <= 0 || mob.telegraph) return false;
  const target = nearestTarget(s, mob);
  const attack = mob.attacks[0];
  if (!target || !attack) return false;
  const dist = chebyshev(mob.pos, target.pos);

  // Terrified: it backs away, and it does not attack.
  if (mob.statuses.some((st) => STATUSES[st.id].flee)) return c.memo.retreats < 3 && retreat(host, mob, target);

  // A caster looks after its friends before it looks after you.
  if (mob.role === 'caster' && !mob.fight['turn:support'] && mob.ap >= SUPPORT_AP && support(host, mob)) return true;
  // A boss that shoots still stamps on anything standing next to it.
  if (mob.boss && attack.kind !== 'melee' && dist <= 1 && mob.slam && c.memo.attacks === 0 && mob.ap >= 3 && new Rng(s.rng.ai).chance(0.5)) {
    declareTelegraph(host, mob);
    return false;
  }

  if (attack.kind === 'melee') {
    if (dist > 1) return approach(host, mob, (p) => chebyshev(p, target.pos) === 1);
    if (mob.slam && c.memo.attacks === 0 && mob.ap >= 3 && new Rng(s.rng.ai).chance(0.4)) {
      declareTelegraph(host, mob);
      return false;
    }
    if (mob.ap >= attack.apCost) {
      performAttack(host, mob, target, attack);
      c.memo.attacks++;
      return true;
    }
    if (mob.role === 'skirmisher' && c.memo.attacks > 0 && c.memo.retreats < 2) return retreat(host, mob, target);
    return false;
  }

  // Ranged: back away from anything close, then shoot if there is a shot. Bosses stand their ground.
  if (!mob.boss && dist <= 2 && c.memo.attacks === 0 && c.memo.retreats < 2 && retreat(host, mob, target)) return true;
  if (dist <= attack.range && hasLineOfSight(s.floor, mob.pos, target.pos)) {
    if (mob.ap < attack.apCost) return false;
    performAttack(host, mob, target, attack);
    c.memo.attacks++;
    return true;
  }
  return approach(
    host,
    mob,
    (p) => chebyshev(p, target.pos) <= attack.range && hasLineOfSight(s.floor, p, target.pos),
  );
}

/** Walk the active crawler one tile along its queued route. */
function stepRoute(host: Host, a: Actor): void {
  const s = host.state;
  const c = s.combat!;
  const next = c.path?.shift();
  if (!next || moveBudget(a) < 1 || !canStep(s, a.pos, next)) {
    c.path = null;
    return;
  }
  payStep(a);
  host.moveActor(a, next.x, next.y);
  if (host.state.combat !== c) return;
  if (c.path && c.path.length === 0) c.path = null;
  c.actionDelayMs = PARTY_STEP_DELAY_MS;
  afterPartyAction(host, a);
}

/**
 * Advance a fight by one tick. Mob turns and queued movement are paced so they
 * can be followed by eye; anything the party cannot see happens at once.
 */
export function stepCombat(host: Host, dtMs: number): void {
  for (let n = 0; n < 60; n++) {
    const s = host.state;
    const c = s.combat;
    if (!c || s.mode !== 'combat') return;
    if (n === 0) c.actionDelayMs -= dtMs;
    if (c.actionDelayMs > 0) return;

    const a = s.actors[c.active];
    if (!a || a.hp <= 0) {
      advance(host);
      continue;
    }
    if (isParty(s, a) && a.controllable) {
      if (c.path) stepRoute(host, a);
      return;
    }

    const seen = (p: Vec2) => s.floor.visible[p.y * s.floor.width + p.x] === 1;
    const watched = seen(a.pos);
    const more = mobAct(host, a);
    if (host.state.combat !== c) return;
    const stillWatched = watched || (a.hp > 0 && seen(a.pos));
    if (!more) finishTurn(host, a);
    if (host.state.combat !== c) return;
    if (stillWatched) {
      c.actionDelayMs = MOB_ACTION_DELAY_MS;
      return;
    }
    c.actionDelayMs = 0;
  }
}
