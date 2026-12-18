import { bossDef, type BossCue, type BossDef, type BossMove } from '../content/bosses';
import { eliteDef } from '../content/elites';
import { mobDef } from '../content/mobs';
import { Rng } from '../core/rng';
import { WALKABLE } from '../core/tiles';
import { inSafeRoom, tileAt, type Actor, type GameState, type RoomInfo, type Tier, type Vec2 } from '../core/types';
import { chebyshev, createMob, isParty, livingMobs, livingParty } from './actors';
import { awardBox } from './boxes';
import { note, pullIntoCombat, type Host } from './combat';
import { addPressure, forceTide, freezeAround, lightsOn, puffSpores, streetAggro, voidTicket } from './themeRules';

/**
 * Elites and bosses (docs/PRD.md section 5.12). An elite is an ordinary mob
 * with one rule changed; a boss is a named one with a title card, moves of
 * its own and, for floor bosses, a second phase at half hit points.
 */

/** How many of the neighbours a boss can call down at once. A broken house rule still brings the whole street. */
export const BOSS_AGGRO_MAX = 3;
/** The share of its hit points The House gets back each turn the tide is in. */
export const HOUSE_MEND = 0.04;

/** The chance that any one ordinary mob on a floor is an elite. None on floor 1. */
export function eliteChance(depth: number): number {
  return depth < 2 ? 0 : Math.min(0.3, 0.08 * (depth - 1));
}

const grow = (n: number, by: number) => Math.max(1, Math.round(n * by));

/** Turn an ordinary mob into an elite. */
export function applyElite(mob: Actor, id: string): void {
  const def = eliteDef(id);
  if (!def) return;
  mob.elite = id;
  mob.name = `${def.name} ${mob.name}`;
  if (def.hp) {
    mob.hpMax = grow(mob.hpMax, def.hp);
    mob.hp = mob.hpMax;
    mob.base.hpMax = mob.hpMax;
  }
  if (def.damage) {
    for (const atk of mob.attacks) atk.damage = [grow(atk.damage[0], def.damage), grow(atk.damage[1], def.damage)];
    if (mob.slam) mob.slam.damage = [grow(mob.slam.damage[0], def.damage), grow(mob.slam.damage[1], def.damage)];
  }
  if (def.armor) mob.armor += def.armor;
  if (def.ap) {
    mob.apMax += def.ap;
    mob.ap = mob.apMax;
  }
  mob.xpValue *= 2;
  if (id === 'camera_shy') mob.hidden = true;
}

/** Mark a freshly created mob as the boss it is. */
export function makeBoss(mob: Actor, def: BossDef): void {
  mob.boss = def.boss.tier;
  mob.bossId = def.id;
  mob.phase = 1;
  // A built-in elite rule, without the name or the numbers that go with the affix.
  if (def.boss.trait) {
    mob.elite = def.boss.trait;
    const trait = eliteDef(def.boss.trait);
    if (trait?.ap) {
      mob.apMax += trait.ap;
      mob.ap = mob.apMax;
    }
    if (trait?.hp) {
      mob.hpMax = grow(mob.hpMax, trait.hp);
      mob.hp = mob.hpMax;
      mob.base.hpMax = mob.hpMax;
    }
    if (trait?.armor) mob.armor += trait.armor;
  }
}

/** The tier of the Boss Box a kill pays. */
export function bossBoxTier(tier: 'district' | 'floor', depth: number): Tier {
  if (tier === 'floor') return depth >= 5 ? 'marquee' : 'prime';
  return depth >= 3 ? 'prime' : 'select';
}

function roomAt(s: GameState, p: Vec2): RoomInfo | null {
  return s.floor.rooms.find((r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h) ?? null;
}

function cue(host: Host, mob: Actor, what: BossCue): void {
  const s = host.state;
  switch (what) {
    case 'lights': {
      const room = roomAt(s, mob.pos);
      if (room) lightsOn(s, room);
      break;
    }
    case 'ticket':
      voidTicket(s);
      break;
    case 'tide':
      forceTide(host, 4);
      break;
    case 'aggro':
      streetAggro(host, BOSS_AGGRO_MAX);
      break;
  }
}

/** The party has laid eyes on a boss for the first time: the title card goes up. */
export function revealBoss(host: Host, mob: Actor): void {
  const def = bossDef(mob.bossId);
  if (!def || !mob.boss) return;
  host.events.emit({ type: 'BossRevealed', actorId: mob.id, bossId: def.id, name: mob.name, title: def.boss.title, tier: mob.boss });
  for (const c of def.boss.onReveal ?? []) cue(host, mob, c);
}

/** Put a mob next to another one, awake and in the fight. Returns null if there is no room. */
function summon(host: Host, by: Actor, defId: string): Actor | null {
  const s = host.state;
  const def = mobDef(defId);
  if (!def) return null;
  const rng = new Rng(s.rng.ai);
  for (const radius of [1, 2]) {
    const spots: Vec2[] = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const p = { x: by.pos.x + dx, y: by.pos.y + dy };
        if (chebyshev(p, by.pos) !== radius || !WALKABLE[tileAt(s.floor, p.x, p.y)] || inSafeRoom(s.floor, p.x, p.y)) continue;
        if (Object.values(s.actors).some((o) => o.hp > 0 && o.pos.x === p.x && o.pos.y === p.y)) continue;
        spots.push(p);
      }
    }
    if (spots.length === 0) continue;
    const id = `mob-${s.nextActorId++}`;
    const mob = createMob(def, s.floor.depth, id, rng.pick(spots), 'guard', by.group);
    // Called in, not found: worth a little, and carrying nothing.
    mob.xpValue = Math.max(1, Math.round(mob.xpValue / 3));
    mob.fight['summoned'] = 1;
    mob.spotted = true;
    s.actors[id] = mob;
    pullIntoCombat(host, mob);
    return mob;
  }
  return null;
}

function doMove(host: Host, mob: Actor, move: BossMove): void {
  const s = host.state;
  const target = livingParty(s).sort((a, b) => chebyshev(a.pos, mob.pos) - chebyshev(b.pos, mob.pos))[0];
  switch (move.kind) {
    case 'summon': {
      // It can only shout for so much help at once.
      const called = livingMobs(s).filter((m) => m.fight['summoned'] && m.group === mob.group).length;
      const names: string[] = [];
      for (let n = 0; n < move.count && called + names.length < 5; n++) {
        const made = summon(host, mob, move.mob);
        if (made) names.push(made.name);
      }
      if (names.length > 0) host.events.emit({ type: 'MobSummoned', byName: mob.name, names });
      break;
    }
    case 'spores':
      if (target) {
        puffSpores(host, target.pos, move.count);
        note(host, mob, `${mob.name} breathes out. A spore cloud rolls in around ${target.name}.`, 'hurt');
      }
      break;
    case 'freeze':
      if (target) {
        freezeAround(s, target.pos, move.radius);
        note(host, mob, `${mob.name} flash-freezes the floor around ${target.name}.`, 'hurt');
      }
      break;
    case 'pressure':
      note(host, mob, `${mob.name} stokes the boilers. Every valve on the floor takes on pressure.`, 'hurt');
      addPressure(host, move.ms);
      break;
  }
}

/**
 * The start of a mob's turn, before it acts: elites that mend, and whatever
 * a boss does on its own clock.
 */
export function mobTurnStart(host: Host, mob: Actor): void {
  const s = host.state;
  if (mob.elite === 'method' && mob.hp < mob.hpMax) {
    const back = Math.min(mob.hpMax - mob.hp, Math.max(1, Math.round(mob.hpMax / 12)));
    mob.hp += back;
    host.events.emit({ type: 'Healed', actorId: mob.id, amount: back, at: { ...mob.pos } });
  }
  const def = bossDef(mob.bossId);
  if (!def) return;
  mob.fight['turns'] = (mob.fight['turns'] ?? 0) + 1;
  // The House mends while the water is up.
  if (def.id === 'the_house' && s.floor.theme.tide?.high && mob.hp < mob.hpMax) {
    const back = Math.min(mob.hpMax - mob.hp, Math.max(1, Math.round(mob.hpMax * HOUSE_MEND)));
    mob.hp += back;
    host.events.emit({ type: 'Healed', actorId: mob.id, amount: back, at: { ...mob.pos } });
    note(host, mob, `The water is up. ${mob.name} mends ${back} hit points.`, 'hurt');
  }
  const moves = (mob.phase === 2 ? def.boss.phase2?.moves : undefined) ?? def.boss.moves ?? [];
  for (const move of moves) {
    if (mob.fight['turns']! % move.every !== 0) continue;
    doMove(host, mob, move);
    if (host.state.mode === 'dead' || mob.hp <= 0) return;
  }
}

/** A floor boss that has just been hurt: at half its hit points it changes. */
export function checkPhase(host: Host, mob: Actor): void {
  const def = bossDef(mob.bossId);
  const p2 = def?.boss.phase2;
  if (!def || !p2 || mob.phase !== 1 || mob.hp <= 0 || mob.hp * 2 > mob.hpMax) return;
  mob.phase = 2;
  if (p2.heal) mob.hp = Math.min(mob.hpMax, mob.hp + Math.round(mob.hpMax * p2.heal));
  if (p2.ap) mob.apMax += p2.ap;
  if (p2.damage) {
    for (const atk of mob.attacks) atk.damage = [grow(atk.damage[0], p2.damage), grow(atk.damage[1], p2.damage)];
    if (mob.slam) mob.slam.damage = [grow(mob.slam.damage[0], p2.damage), grow(mob.slam.damage[1], p2.damage)];
  }
  // Its moves start over on the new schedule.
  mob.fight['turns'] = 0;
  host.events.emit({ type: 'BossPhase', actorId: mob.id, bossId: def.id, name: mob.name, phaseName: p2.name, text: p2.text });
  for (const c of p2.cues ?? []) cue(host, mob, c);
}

/** What a dead boss or elite pays, on top of what any mob does. */
export function payBounty(host: Host, mob: Actor, byParty: boolean): void {
  const s = host.state;
  if (!byParty) return;
  if (mob.boss) {
    const def = bossDef(mob.bossId);
    s.stats.bosses++;
    if (mob.boss === 'floor') s.stats.floorBosses++;
    const leader = livingParty(s)[0];
    host.events.emit({
      type: 'BossKilled',
      bossId: mob.bossId ?? '',
      name: mob.name,
      tier: mob.boss,
      depth: s.floor.depth,
      rounds: s.combat?.round ?? 0,
      flawless: leader ? !leader.fight['hurtByBoss'] : false,
    });
    awardBox(host, 'boss', bossBoxTier(mob.boss, s.floor.depth), `Killing ${def?.name ?? mob.name}`);
    s.party.credits += (mob.boss === 'floor' ? 60 : 25) * s.floor.depth;
    return;
  }
  if (mob.elite && !mob.fight['summoned']) {
    s.stats.elites++;
    if (mob.elite === 'sponsored') awardBox(host, 'crawler', 'select', `Killing a ${mob.name}`);
  }
}

/** Something a boss hit has landed on the party: remembered for the "flawless" bounty. */
export function noteBossHit(s: GameState, target: Actor, by: Actor | null): void {
  if (by?.boss && isParty(s, target)) target.fight['hurtByBoss'] = 1;
}

/** A line for the inspect card: what makes this mob special. */
export function specialText(mob: Actor): string | null {
  const def = bossDef(mob.bossId);
  if (def) {
    const trait = eliteDef(def.boss.trait);
    const phase = def.boss.phase2 ? (mob.phase === 2 ? ` Phase 2: ${def.boss.phase2.name}.` : ' Changes at half hit points.') : '';
    return `${mob.boss === 'floor' ? 'Floor boss' : 'District boss'}: ${def.boss.title}.${trait ? ` ${trait.text}` : ''}${phase}`;
  }
  const elite = eliteDef(mob.elite);
  return elite ? `${elite.name}: ${elite.text}` : null;
}
