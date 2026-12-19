import { abilityDef, castsToNext, SPELL_LEVEL_MAX } from '../content/abilities';
import { classDef, CLASS_UNLOCKS } from '../content/classes';
import { PERKS, perkDef } from '../content/perks';
import { SKILL_MAX, SKILL_TIER_1, SKILL_TIER_2, skillDef, skillXpToNext } from '../content/skills';
import { Rng } from '../core/rng';
import { ATTR_POINTS_PER_LEVEL, LEVEL_HEAL, LEVEL_HP, PERK_EVERY, xpToNextLevel } from '../core/rules';
import type { Actor, ActorId, AttrId, GameState, SkillId } from '../core/types';
import { livingParty } from './actors';
import type { Host } from './combat';
import { recompute } from './gear';
import { styleShares } from './telemetry';
import { buildMods, hasPerk, isSpecies, knownAbility } from './traits';

/**
 * Growing a crawler (docs/PRD.md section 5.5): experience and levels,
 * attribute points, skills that improve with use, and perk picks.
 */

// ---------------------------------------------------------------- skills

/**
 * A skill was used. This only changes state, so it can be called from
 * anywhere; a level gained is queued and announced once the step has finished.
 */
export function trainSkill(s: GameState, a: Actor, id: SkillId | undefined, xp: number): void {
  if (!id || a.kind !== 'crawler' || xp <= 0) return;
  const skill = (a.skills[id] ??= { level: 1, xp: 0 });
  if (skill.level >= SKILL_MAX) return;
  // The three skills a class leans on come half again as fast.
  if (classDef(a.cls)?.affinities.includes(id)) xp *= 1.5;
  skill.xp += xp;
  let gained = false;
  while (skill.level < SKILL_MAX && skill.xp >= skillXpToNext(skill.level)) {
    skill.xp -= skillXpToNext(skill.level);
    skill.level++;
    gained = true;
    s.buildNotices.push({ type: 'skillUp', actorId: a.id, skill: id, level: skill.level });
  }
  if (gained) recompute(a);
}

// ---------------------------------------------------------------- levels

/** Everybody in the party who is still standing gets it. */
export function awardXp(host: Host, amount: number): void {
  if (amount <= 0) return;
  const s = host.state;
  for (const a of livingParty(s)) {
    // Companions get better by being loved, not by experience (sim/companion.ts).
    if (a.kind !== 'crawler') continue;
    a.xp += Math.round(amount * (1 + (buildMods(a).xp ?? 0) / 100));
    while (a.xp >= xpToNextLevel(a.level)) {
      a.xp -= xpToNextLevel(a.level);
      a.level++;
      a.base.hpMax += LEVEL_HP;
      a.base.damage += 1;
      a.attrPoints += ATTR_POINTS_PER_LEVEL;
      const perk = a.level % PERK_EVERY === 0;
      if (perk) a.perkPicks++;
      recompute(a);
      a.hp = Math.min(a.hpMax, a.hp + LEVEL_HEAL);
      host.events.emit({ type: 'LevelUp', actorId: a.id, name: a.name, level: a.level, points: ATTR_POINTS_PER_LEVEL, perk });
      grantClassAbilities(host, a);
    }
    offerPerks(host, a);
  }
}

export function raiseAttr(host: Host, actorId: ActorId, attr: AttrId): void {
  const a = host.state.actors[actorId];
  if (!a || a.kind !== 'crawler' || a.hp <= 0) return;
  if (a.attrPoints <= 0) return void host.events.emit({ type: 'ActionRefused', reason: 'No attribute points to spend. You get 2 every level.' });
  a.attrPoints--;
  a.attrs[attr]++;
  const before = a.hpMax;
  recompute(a);
  // More hit points arrive full, not empty.
  if (a.hpMax > before) a.hp += a.hpMax - before;
  host.events.emit({ type: 'AttrRaised', actorId: a.id, attr, value: a.attrs[attr] });
}

// ---------------------------------------------------------------- perks

/** Put three perks in front of a crawler who is owed a pick. They lean toward how it has been playing. */
export function offerPerks(host: Host, a: Actor): void {
  const s = host.state;
  if (a.perkPicks <= 0 || a.perkOffer) return;
  const shares = styleShares(s);
  const cls = classDef(a.cls);
  const pool = PERKS.filter((p) => !hasPerk(a, p.id) && !(p.id === 'soft_shoes' && isSpecies(a, 'mouthpiece')));
  if (pool.length === 0) {
    a.perkPicks = 0;
    return;
  }
  const rng = new Rng(s.rng.misc);
  const weight = (tags: readonly string[]) => {
    let w = 1;
    for (const tag of tags) {
      w += 4 * (shares[tag as keyof typeof shares] ?? 0);
      if (cls?.tags.includes(tag as (typeof cls.tags)[number])) w += 1;
    }
    return w;
  };
  const offer: string[] = [];
  const left = [...pool];
  while (offer.length < 3 && left.length > 0) {
    const pick = rng.weighted(left, (p) => weight(p.tags));
    offer.push(pick.id);
    left.splice(left.indexOf(pick), 1);
  }
  a.perkOffer = offer;
  host.events.emit({ type: 'PerkOffered', actorId: a.id, options: offer });
}

export function choosePerk(host: Host, actorId: ActorId, perkId: string): void {
  const a = host.state.actors[actorId];
  const def = perkDef(perkId);
  if (!a || !def || a.hp <= 0 || !a.perkOffer?.includes(perkId)) return;
  a.perkOffer = null;
  a.perkPicks = Math.max(0, a.perkPicks - 1);
  gainPerk(host, a, perkId);
  offerPerks(host, a);
}

export function gainPerk(host: Host, a: Actor, perkId: string): void {
  const def = perkDef(perkId);
  if (!def || hasPerk(a, perkId)) return;
  a.perks.push(perkId);
  const before = a.hpMax;
  recompute(a);
  if (a.hpMax > before) a.hp += a.hpMax - before;
  host.events.emit({ type: 'PerkChosen', actorId: a.id, id: def.id, name: def.name, desc: def.desc });
  if (def.ability) learnAbility(host, a, def.ability, 'perk');
}

// ---------------------------------------------------------------- abilities

/** Teach an ability. Returns false if it was known already. */
export function learnAbility(host: Host, a: Actor, id: string, source: 'tome' | 'class' | 'perk' | 'dev'): boolean {
  const def = abilityDef(id);
  if (!def || knownAbility(a, id)) return false;
  a.abilities.push({ id, level: 1, uses: 0, cooldown: 0 });
  host.events.emit({ type: 'AbilityLearned', actorId: a.id, id, name: def.name, kind: def.kind, school: def.school ?? null, source });
  return true;
}

/** A spell was cast (or read about again): it may have got better. */
export function practise(host: Host, a: Actor, id: string, uses = 1): void {
  const known = knownAbility(a, id);
  const def = abilityDef(id);
  if (!known || !def) return;
  known.uses += uses;
  if (def.kind !== 'spell') return;
  while (known.level < SPELL_LEVEL_MAX && known.uses >= castsToNext(known.level)) {
    known.uses -= castsToNext(known.level);
    known.level++;
    host.events.emit({
      type: 'AbilityLevelUp',
      actorId: a.id,
      id,
      name: def.name,
      level: known.level,
      upgrade: known.level === 3 ? (def.upgrade?.text ?? null) : null,
    });
  }
}

/** Hand over whichever of a class's abilities the crawler's level has now reached. */
export function grantClassAbilities(host: Host, a: Actor): void {
  const def = classDef(a.cls);
  if (!def) return;
  def.abilities.forEach((id, n) => {
    if (a.level >= a.clsLevel + CLASS_UNLOCKS[n]!) learnAbility(host, a, id, 'class');
  });
}

// ---------------------------------------------------------------- upkeep

/** Mana comes back by itself while exploring: one point every this long. */
export const MANA_REGEN_MS = 5000;
/** Outside a fight a "turn" of cooldown takes this long. */
export const COOLDOWN_TURN_MS = 2000;

/** Exploration upkeep for the party: Mana trickles back and cooldowns run down. */
export function stepBuild(s: GameState, dtMs: number): void {
  for (const a of livingParty(s)) {
    let period = MANA_REGEN_MS;
    if (hasPerk(a, 'deep_breath')) period /= 2;
    if (isSpecies(a, 'lampmoth')) period /= 2;
    if (a.mana < a.manaMax && Math.floor(s.timeMs / period) > Math.floor((s.timeMs - dtMs) / period)) a.mana++;
    for (const k of a.abilities) if (k.cooldown > 0) k.cooldown = Math.max(0, k.cooldown - dtMs / COOLDOWN_TURN_MS);
  }
}

/** Announce what trainSkill queued. Returns true if anything went out. */
export function flushBuild(host: Host): boolean {
  const s = host.state;
  let did = false;
  // A gadget that has just landed in the bag: recompute noticed it, and this is where it gets said.
  for (const a of livingParty(s)) {
    for (const k of a.abilities) {
      if (!k.fresh) continue;
      delete k.fresh;
      const def = abilityDef(k.id);
      if (!def) continue;
      did = true;
      host.events.emit({ type: 'AbilityLearned', actorId: a.id, id: k.id, name: def.name, kind: def.kind, school: def.school ?? null, source: 'gadget' });
    }
  }
  if (s.buildNotices.length === 0) return did;
  const notices = s.buildNotices;
  s.buildNotices = [];
  for (const n of notices) {
    const def = skillDef(n.skill);
    const technique = n.level === SKILL_TIER_1 ? def.tiers[0] : n.level === SKILL_TIER_2 ? def.tiers[1] : null;
    host.events.emit({
      type: 'SkillUp',
      actorId: n.actorId,
      skill: n.skill,
      name: def.name,
      level: n.level,
      technique: technique?.name ?? null,
      text: technique?.text ?? null,
    });
  }
  return true;
}
