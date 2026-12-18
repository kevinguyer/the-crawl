import { TheName, theName } from '../core/names';
import { abilityDef, SPELL_LEVEL_POWER, type AbilityDef, type Effect, type StatusRider } from '../content/abilities';
import { itemDef } from '../content/items';
import { STATUSES } from '../content/statuses';
import { Rng } from '../core/rng';
import { HYPE_MAX, ITEM_LEVEL_SCALING } from '../core/rules';
import { Tile, WALKABLE } from '../core/tiles';
import { actorAt, inBounds, inSafeRoom, type Actor, type ActorId, type GameState, type KnownAbility, type StatusId, type Vec2 } from '../core/types';
import { chebyshev, isParty, livingMobs } from './actors';
import { practise, trainSkill } from './build';
import {
  activeMember,
  afterPartyAction,
  applyStatus,
  creditKill,
  dealtScale,
  endCombat,
  hurt,
  note,
  performAttack,
  pullIntoCombat,
  refuse,
  startCombat,
  type Host,
} from './combat';
import { hasLineOfSight } from './los';
import { tele } from './telemetry';
import { hasPerk, hasTechnique, isClass, isSpecies, knownAbility, over, skillLevel } from './traits';

/**
 * Using abilities: spells, gadgets and class abilities (docs/PRD.md sections
 * 5.6, 5.7 and 5.13). What each one is lives in content/abilities.ts; this is
 * the one engine that runs them all.
 */

/** How long a Scanner Pulse keeps showing what it found. */
const SCAN_MS = 20_000;

/** What an ability comes to for one crawler right now: its real costs, reach and strength. */
export interface AbilityView {
  def: AbilityDef;
  known: KnownAbility;
  ap: number;
  mana: number;
  charge: number;
  range: number;
  radius: number;
  /** Multiplies its damage and healing. */
  power: number;
  /** Turns added to every status it inflicts. */
  extraTurns: number;
  /** Why it cannot be used right now, or null if it can. Says nothing about the target. */
  blocked: string | null;
}

/** The level of the best copy of a gadget being carried. */
function gadgetLevel(a: Actor, abilityId: string): number {
  let best = 1;
  for (const item of a.inventory) if (itemDef(item.defId).ability === abilityId) best = Math.max(best, item.level);
  return best;
}

export function abilityPower(s: GameState, a: Actor, def: AbilityDef, known: KnownAbility): number {
  const wits = 0.06 * over(a, 'wits');
  switch (def.kind) {
    case 'spell': {
      const upgraded = known.level >= 3 ? (def.upgrade?.power ?? 0) : 0;
      let power = 1 + wits + 0.04 * (skillLevel(a, def.school) - 1) + SPELL_LEVEL_POWER * (known.level - 1) + upgraded;
      // Congregation: a Hype Priest is as strong as the room is loud.
      if (isClass(a, 'hype_priest')) power *= 0.5 + 0.3 * s.show.hype;
      return power;
    }
    case 'gadget':
      return 1 + wits + 0.04 * (skillLevel(a, 'gadgetry') - 1) + ITEM_LEVEL_SCALING * (gadgetLevel(a, def.id) - 1);
    case 'class':
      // Class abilities grow with the crawler.
      return 1 + 0.07 * (a.level - 1);
    default:
      return 1;
  }
}

function describeBlock(s: GameState, a: Actor, def: AbilityDef, known: KnownAbility, mana: number, charge: number): string | null {
  const inFight = s.mode === 'combat';
  if (s.mode !== 'explore' && !inFight) return 'Not now.';
  if (def.combatOnly && !inFight) return 'Only in a fight.';
  if (known.cooldown > 0) {
    const turns = Math.ceil(known.cooldown);
    return `Ready in ${turns} turn${turns === 1 ? '' : 's'}.`;
  }
  if (def.perFight && known.usedFight) return 'Once a fight. Used.';
  if (def.perFloor && known.usedOnFloor === s.floor.depth) return 'Once a floor. Used.';
  if (mana > a.mana) {
    const short = mana - a.mana;
    if (!hasPerk(a, 'blood_magic')) return `Needs ${mana} Mana. You have ${a.mana}.`;
    if (a.hp <= short * 2) return `Needs ${mana} Mana, or ${short * 2} hit points you cannot spare.`;
  }
  if (charge > a.charge) return `Needs ${charge} Charge. You have ${a.charge}.`;
  if (def.scrap && def.scrap > s.party.scrap) return `Needs ${def.scrap} scrap. You have ${s.party.scrap}.`;
  return null;
}

/** Everything the Abilities panel and the hotkeys need to know about one ability. Null if the crawler does not have it. */
export function abilityView(s: GameState, a: Actor, id: string): AbilityView | null {
  const def = abilityDef(id);
  const known = knownAbility(a, id);
  if (!def || !known) return null;
  const up = def.kind === 'spell' && known.level >= 3 ? def.upgrade : undefined;

  let mana = def.mana ?? 0;
  if (mana > 0) {
    mana += up?.mana ?? 0;
    if (def.school && hasTechnique(a, def.school, 1)) mana = Math.round(mana * 0.8);
    mana = Math.max(1, mana);
  }
  let charge = def.charge ?? 0;
  if (charge > 0 && def.kind === 'gadget' && hasTechnique(a, 'gadgetry', 1)) charge = Math.max(1, charge - 1);

  let range = def.range ?? 0;
  if (range > 1) {
    range += up?.range ?? 0;
    if (hasPerk(a, 'long_arms')) range += 1;
    if (def.kind === 'spell' && isSpecies(a, 'lampmoth')) range += 1;
    if (def.school === 'bodge' && hasTechnique(a, 'bodge', 2)) range += 2;
  }

  return {
    def,
    known,
    ap: Math.max(0, def.ap + (up?.ap ?? 0)),
    mana,
    charge,
    range,
    radius: (def.radius ?? 0) + (up?.radius ?? 0),
    power: abilityPower(s, a, def, known),
    extraTurns: up?.turns ?? 0,
    blocked: describeBlock(s, a, def, known, mana, charge),
  };
}

function standable(s: GameState, x: number, y: number): boolean {
  return inBounds(s.floor, x, y) && WALKABLE[s.floor.tiles[y * s.floor.width + x]!]!;
}

/** Does this ability do anything to enemies? */
function offensive(def: AbilityDef): boolean {
  return def.effects.some((e) => {
    if (e.type === 'status') return !e.self;
    return e.type === 'damage' || e.type === 'push' || e.type === 'swap' || e.type === 'turncoat' || e.type === 'luckyDip' || e.type === 'redirect';
  });
}

/** Hostile things within `radius` of a tile that the tile has a clear line to. */
function hostilesNear(s: GameState, at: Vec2, radius: number): Actor[] {
  return livingMobs(s).filter((m) => chebyshev(m.pos, at) <= radius && (radius === 0 || hasLineOfSight(s.floor, at, m.pos)));
}

/** Who an ability would catch, used from where the crawler stands at this target. */
export function abilityVictims(s: GameState, a: Actor, view: AbilityView, target: Vec2 | null): Actor[] {
  const centre = view.def.target === 'self' ? a.pos : target;
  if (!centre) return [];
  return hostilesNear(s, centre, view.radius);
}

/** Extra turns on a status this crawler inflicts with this ability: spell upgrades, techniques and class. */
function statusTurns(a: Actor, view: AbilityView, id: StatusId, turns: number): number {
  let out = turns + view.extraTurns;
  const school = view.def.school;
  if (school === 'pyre' && id === 'burning' && hasTechnique(a, 'pyre', 2)) out += 1;
  if (school === 'rime' && (id === 'chilled' || id === 'stunned') && hasTechnique(a, 'rime', 2)) out += 1;
  if (school === 'hex' && (id === 'hexed' || id === 'marked' || id === 'feared' || id === 'weakened') && hasTechnique(a, 'hex', 2)) out += 1;
  if (id === 'burning' && isClass(a, 'effects_supervisor')) out += 1;
  return out;
}

export function useAbility(host: Host, actorId: ActorId, id: string, target: Vec2 | null): void {
  const s = host.state;
  const a = s.actors[actorId];
  if (!a || !a.controllable || a.hp <= 0) return;
  const view = abilityView(s, a, id);
  if (!view) return;
  const { def, known } = view;
  if (s.mode === 'combat' && !activeMember(host, actorId)) return refuse(host, 'Not until it is your turn.');
  if (view.blocked) return refuse(host, `${def.name}: ${view.blocked}`);

  const attacking = offensive(def);
  if (attacking && inSafeRoom(s.floor, a.pos.x, a.pos.y)) return refuse(host, 'Not from inside a safe room. Management frowns on it.');

  // ---- the target
  let primary: Actor | null = null;
  let centre: Vec2 = { ...a.pos };
  if (def.target !== 'self') {
    if (!target || !inBounds(s.floor, target.x, target.y)) return refuse(host, `Pick a target for ${def.name}.`);
    const i = target.y * s.floor.width + target.x;
    const dist = chebyshev(a.pos, target);
    centre = { ...target };
    if (def.target === 'door') {
      if (s.floor.tiles[i] !== Tile.DoorLocked) return refuse(host, `${def.name} wants a locked door.`);
      if (dist > Math.max(1, view.range)) return refuse(host, 'Stand next to the door.');
    } else {
      if (dist > view.range) return refuse(host, view.range <= 1 ? `${def.name} needs something right next to you.` : `Out of range. ${def.name} reaches ${view.range} tiles.`);
      if (!s.floor.visible[i] || (dist > 1 && !hasLineOfSight(s.floor, a.pos, target))) return refuse(host, 'No line of sight.');
      if (def.target === 'enemy') {
        const there = actorAt(s, target.x, target.y);
        if (!there || isParty(s, there)) return refuse(host, `${def.name} needs something hostile to point at.`);
        primary = there;
      } else if (def.effects.some((e) => e.type === 'blink')) {
        if (!standable(s, target.x, target.y) || actorAt(s, target.x, target.y)) return refuse(host, 'That tile is not free to stand on.');
      }
    }
  }
  let victims = hostilesNear(s, centre, view.radius);
  if (primary && !victims.includes(primary)) victims.unshift(primary);
  if (attacking && victims.length === 0) return refuse(host, 'Nothing hostile there. Save it.');
  if (def.effects.some((e) => e.type === 'escape') && livingMobs(s).some((m) => m.aware && chebyshev(m.pos, a.pos) <= 1)) {
    return refuse(host, 'Something hostile is right next to you. You are not sneaking past that.');
  }

  // ---- using it on things that have not noticed you is one way to say hello
  if (attacking && s.mode !== 'combat') {
    startCombat(host, primary ?? victims[0]!, true);
    if (host.state.mode !== 'combat' || !activeMember(host, actorId)) return refuse(host, 'You cannot start a fight from here.');
  }
  const inFight = s.mode === 'combat';
  if (inFight && a.ap < view.ap) return refuse(host, `${def.name} takes ${view.ap} action point${view.ap === 1 ? '' : 's'}. You have ${a.ap}.`);

  // ---- pay for it
  if (inFight) a.ap -= view.ap;
  if (view.mana > 0) {
    const short = Math.max(0, view.mana - a.mana);
    a.mana = Math.max(0, a.mana - view.mana);
    if (short > 0) {
      // Blood Magic.
      a.hp -= short * 2;
      note(host, a, `Blood Magic: ${short * 2} hit points instead of ${short} Mana.`, 'hurt');
    }
  }
  a.charge -= view.charge;
  if (def.scrap) s.party.scrap -= def.scrap;
  if (def.viewers) s.party.viewers = Math.max(0, s.party.viewers - Math.floor(s.party.viewers * def.viewers));
  if (def.cooldown) known.cooldown = def.cooldown;
  if (def.perFight && inFight) known.usedFight = true;
  if (def.perFloor) known.usedOnFloor = s.floor.depth;
  if (attacking && s.combat) {
    s.combat.noisy = true;
    for (const v of victims) pullIntoCombat(host, v);
  }

  const killsBefore = s.stats.kills;
  host.events.emit({
    type: 'AbilityUsed',
    actorId: a.id,
    id: def.id,
    name: def.name,
    kind: def.kind,
    school: def.school ?? null,
    at: def.target === 'self' ? null : { ...centre },
    hits: victims.length,
  });

  // Splash Zone: one more thing nearby gets caught, whoever it is.
  if (view.radius > 0 && attacking && hasPerk(a, 'splash_zone')) {
    const extra = livingMobs(s).filter((m) => !victims.includes(m) && chebyshev(m.pos, centre) <= view.radius + 2);
    if (extra.length > 0) victims = [...victims, new Rng(s.rng.combat).pick(extra)];
  }
  const caught = !!def.friendlyFire && !hasPerk(a, 'splash_zone') && chebyshev(a.pos, centre) <= view.radius;

  const ctx: Ctx = { host, a, view, centre, primary, victims, caught };
  for (const effect of def.effects) {
    if (a.hp <= 0 || host.state.mode === 'dead') break;
    runEffect(ctx, effect);
  }

  // ---- afterwards
  const kills = s.stats.kills - killsBefore;
  if (def.kind === 'spell') {
    tele(s, 'casts');
    trainSkill(s, a, def.school, 3 + kills);
    practise(host, a, def.id);
  } else if (def.kind === 'gadget') {
    tele(s, 'gadgets');
    trainSkill(s, a, 'gadgetry', 3 + kills);
    // Regenerative Braking.
    if (kills > 0 && hasTechnique(a, 'gadgetry', 2) && a.charge < a.chargeMax) a.charge++;
  }
  if (kills > 0 && a.hp > 0) creditKill(host, a);
  if (a.hp <= 0 && host.state.mode !== 'dead') host.kill(a, `their own ${def.name}`, null, def.id);
  if (a.hp > 0) afterPartyAction(host, a);
}

interface Ctx {
  host: Host;
  a: Actor;
  view: AbilityView;
  centre: Vec2;
  primary: Actor | null;
  victims: Actor[];
  /** The user is standing in their own blast. */
  caught: boolean;
}

function rider(ctx: Ctx, v: Actor, st: StatusRider | undefined, rng: Rng): void {
  if (!st || v.hp <= 0) return;
  if (st.chance !== undefined && !rng.chance(st.chance)) return;
  applyStatus(ctx.host, v, st.id, statusTurns(ctx.a, ctx.view, st.id, st.turns));
}

/** Damage from an ability, with everything about the user worked in. Returns what it actually took off. */
function strike(ctx: Ctx, v: Actor, raw: number, effect: Extract<Effect, { type: 'damage' }>, rng: Rng): number {
  const { host, a, view } = ctx;
  const s = host.state;
  const def = view.def;
  if (v.hp <= 0) return 0;
  const before = v.hp;
  if (effect.execute && v !== a && v.hp < v.hpMax * effect.execute) {
    // Not worth repairing.
    v.hp = 0;
    host.events.emit({ type: 'ActorDamaged', actorId: v.id, name: v.name, amount: before, damageType: effect.damageType, source: def.name, kind: 'ability', byId: a.id, targetIsParty: false, at: { ...v.pos } });
    s.stats.damageDealt += before;
    host.kill(v, `a ${def.name}`, a, def.id);
    return before;
  }
  let amount = raw * view.power * dealtScale(s, a, v, effect.damageType);
  amount += (effect.perStatus ?? 0) * v.statuses.length;
  if (effect.vs && v.statuses.some((st) => st.id === effect.vs!.status)) amount *= effect.vs.mult;
  hurt(host, v, Math.max(1, Math.round(amount)), effect.damageType, def.name, v === a ? `their own ${def.name}` : `a ${def.name}`, a, 'ability', def.id);
  const dealt = before - Math.max(0, v.hp);
  if (v !== a) {
    tele(s, def.kind === 'gadget' ? 'dmg:gadget' : def.kind === 'spell' ? 'dmg:spell' : 'dmg:melee', dealt);
    if (v.hp > 0 && effect.damageType === 'shock' && hasPerk(a, 'static_cling') && rng.chance(0.25)) applyStatus(host, v, 'stunned', 1);
    rider(ctx, v, effect.status, rng);
  }
  return dealt;
}

function heal(host: Host, a: Actor, amount: number): void {
  const got = Math.min(a.hpMax - a.hp, Math.max(0, Math.round(amount)));
  if (got <= 0) return;
  a.hp += got;
  host.events.emit({ type: 'Healed', actorId: a.id, amount: got, at: { ...a.pos } });
}

/** Throw something away from a point (or, with negative tiles, toward it). Hitting anything on the way hurts both. */
function shove(ctx: Ctx, v: Actor, tiles: number, slam: [number, number], rng: Rng): void {
  const { host, a, view } = ctx;
  const s = host.state;
  if (v.hp <= 0 || v === a) return;
  const pull = tiles < 0;
  const dx = Math.sign(v.pos.x - a.pos.x) * (pull ? -1 : 1);
  const dy = Math.sign(v.pos.y - a.pos.y) * (pull ? -1 : 1);
  if (dx === 0 && dy === 0) return;
  for (let n = 0; n < Math.abs(tiles); n++) {
    const x = v.pos.x + dx;
    const y = v.pos.y + dy;
    const other = actorAt(s, x, y);
    if (pull && other === a) return;
    if (other || !standable(s, x, y) || inSafeRoom(s.floor, x, y)) {
      // Practical Effects: a Stunt Coordinator makes it look worse than it is. It is also worse than it is.
      const scale = view.power * (isClass(a, 'stunt_coordinator') ? 1.5 : 1);
      const roll = () => Math.max(1, Math.round(rng.int(slam[0], slam[1]) * scale));
      const what = other ? theName(other.name) : 'the scenery';
      hurt(host, v, roll(), 'physical', `hitting ${what}`, 'being thrown into the scenery', a, 'ability', view.def.id);
      if (other && other !== a && other.hp > 0) {
        hurt(host, other, roll(), 'physical', `the ${v.name} arriving`, `a flying ${v.name}`, a, 'ability', view.def.id);
      }
      return;
    }
    host.moveActor(v, x, y);
  }
}

function runEffect(ctx: Ctx, effect: Effect): void {
  const { host, a, view, centre, primary, victims } = ctx;
  const s = host.state;
  const def = view.def;
  const rng = new Rng(s.rng.combat);
  switch (effect.type) {
    case 'damage': {
      for (const v of victims) {
        const dealt = strike(ctx, v, rng.int(effect.damage[0], effect.damage[1]), effect, rng);
        if (effect.drain && dealt > 0 && a.hp > 0) heal(host, a, dealt * effect.drain);
      }
      if (effect.chain && primary) {
        const more = livingMobs(s)
          .filter((m) => !victims.includes(m) && chebyshev(m.pos, primary.pos) <= 3)
          .sort((m, n) => chebyshev(m.pos, primary.pos) - chebyshev(n.pos, primary.pos))
          .slice(0, effect.chain);
        for (const v of more) {
          pullIntoCombat(host, v);
          strike(ctx, v, rng.int(effect.damage[0], effect.damage[1]), effect, rng);
        }
      }
      if (ctx.caught && a.hp > 0) strike(ctx, a, rng.int(effect.damage[0], effect.damage[1]), effect, rng);
      break;
    }
    case 'status': {
      if (effect.self) {
        applyStatus(host, a, effect.id, statusTurns(a, view, effect.id, effect.turns));
        break;
      }
      for (const v of victims) rider(ctx, v, effect, rng);
      break;
    }
    case 'heal': {
      if (effect.cure) {
        const cure = effect.cure;
        a.statuses = a.statuses.filter((st) => STATUSES[st.id].good || (cure !== 'all' && !cure.includes(st.id)));
      }
      heal(host, a, (effect.amount ?? 0) * view.power + (effect.pct ?? 0) * a.hpMax);
      break;
    }
    case 'blink':
      host.moveActor(a, centre.x, centre.y);
      break;
    case 'swap': {
      if (!primary || primary.hp <= 0) break;
      const mine = { ...a.pos };
      const theirs = { ...primary.pos };
      primary.pos = mine;
      host.events.emit({ type: 'ActorMoved', actorId: primary.id, from: theirs, to: mine });
      host.moveActor(a, theirs.x, theirs.y);
      break;
    }
    case 'push':
      // Farthest first, so they do not trip over each other on the way out.
      for (const v of [...victims].sort((m, n) => (chebyshev(n.pos, a.pos) - chebyshev(m.pos, a.pos)) * Math.sign(effect.tiles))) {
        shove(ctx, v, effect.tiles, effect.slam, rng);
      }
      break;
    case 'unlock':
      host.openDoor(a, centre.x, centre.y);
      break;
    case 'turncoat': {
      if (!primary || primary.hp <= 0) break;
      const attack = primary.attacks[0];
      const friend = livingMobs(s)
        .filter((m) => m !== primary && chebyshev(m.pos, primary.pos) <= 8)
        .sort((m, n) => chebyshev(m.pos, primary.pos) - chebyshev(n.pos, primary.pos))[0];
      if (!attack) break;
      if (!friend) {
        // Nobody to blame but itself.
        note(host, a, `${TheName(primary.name)} has no friends in reach, and takes it out on itself.`, 'good');
        hurt(host, primary, rng.int(attack.damage[0], attack.damage[1]), attack.damageType, def.name, `a ${def.name}`, a, 'ability', def.id);
        break;
      }
      pullIntoCombat(host, friend);
      performAttack(host, primary, friend, attack);
      break;
    }
    case 'luckyDip': {
      if (!primary) break;
      const roll = rng.float();
      if (roll < 0.4) {
        note(host, a, 'Lucky Dip: a face full of raw magic.', 'good');
        strike(ctx, primary, rng.int(12, 20), { type: 'damage', damage: [12, 20], damageType: 'arcane' }, rng);
      } else if (roll < 0.65) {
        note(host, a, `Lucky Dip: ${theName(primary.name)} forgets what it was doing.`, 'good');
        applyStatus(host, primary, 'stunned', 2);
      } else if (roll < 0.85) {
        note(host, a, 'Lucky Dip: it heals you. Nobody is more surprised than me.', 'good');
        heal(host, a, 20 * view.power);
      } else {
        note(host, a, 'Lucky Dip: it goes off in your hand.', 'hurt');
        hurt(host, a, 8, 'arcane', def.name, `their own ${def.name}`, a, 'ability', def.id);
      }
      break;
    }
    case 'mana':
      a.mana = Math.min(a.manaMax, a.mana + effect.amount);
      break;
    case 'charge':
      a.charge = Math.min(a.chargeMax, a.charge + effect.amount);
      break;
    case 'ap':
      if (s.mode === 'combat') a.ap = effect.full ? Math.max(a.ap, a.apMax) : a.ap + effect.amount;
      break;
    case 'scan': {
      const f = s.floor;
      for (let y = a.pos.y - effect.radius; y <= a.pos.y + effect.radius; y++) {
        for (let x = a.pos.x - effect.radius; x <= a.pos.x + effect.radius; x++) {
          if (inBounds(f, x, y) && f.tiles[y * f.width + x] !== Tile.Void) f.explored[y * f.width + x] = 1;
        }
      }
      f.scanUntilMs = s.timeMs + SCAN_MS;
      const found = livingMobs(s).filter((m) => chebyshev(m.pos, a.pos) <= effect.radius);
      for (const m of found) m.spotted = true;
      note(host, a, found.length === 0 ? 'Scanner Pulse: nothing alive within reach.' : `Scanner Pulse: ${found.length} hostile thing${found.length === 1 ? '' : 's'} nearby. They show through walls for a few seconds.`, 'system');
      break;
    }
    case 'clockBreak':
      s.clock.breakMs = effect.ms;
      host.events.emit({ type: 'ClockBreak', ms: effect.ms });
      break;
    case 'redirect':
      if (primary) a.redirectTo = primary.id;
      break;
    case 'escape':
      endCombat(host, 'fled');
      break;
    case 'sureHit':
      a.fight['turn:sureHit'] = 1;
      break;
    case 'hype':
      s.show.hype = Math.min(HYPE_MAX + (hasTechnique(a, 'showmanship', 2) ? 0.5 : 0), s.show.hype + effect.amount);
      break;
  }
}
