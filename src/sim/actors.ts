import { theName } from '../core/names';
import type { MobDef } from '../content/mobs';
import { AP_MAX, BASE_SPEED, DEPTH_CURVE, DEPTH_SCALING, MOB_ACCURACY_PER_FLOOR, XP_DEPTH_SCALING } from '../core/rules';
import type { Actor, ActorId, Behavior, GameState, Vec2 } from '../core/types';
import { recompute } from './gear';
import { blankBuild } from './traits';

export function chebyshev(a: Vec2, b: Vec2): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/** How an actor is named mid-sentence: crawlers by name, mobs as "the Spore Hound". */
export function describe(a: Actor): string {
  return a.kind === 'crawler' ? a.name : theName(a.name);
}

/** Would these two attack each other? Somebody neutral is nobody's enemy until it is provoked. */
export function hostile(a: Actor, b: Actor): boolean {
  return a.faction !== b.faction && a.faction !== 'neutral' && b.faction !== 'neutral';
}

export function isParty(state: GameState, a: Actor): boolean {
  return state.party.members.includes(a.id);
}

/** Living mobs on the floor. */
export function livingMobs(state: GameState): Actor[] {
  const out: Actor[] = [];
  for (const id in state.actors) {
    const a = state.actors[id]!;
    if (a.faction === 'dungeon' && a.hp > 0) out.push(a);
  }
  return out;
}

export function livingParty(state: GameState): Actor[] {
  return state.party.members.map((id) => state.actors[id]!).filter((a) => a && a.hp > 0);
}

/** A fresh, classless human. Species, class and gear change these numbers later. */
export function createCrawler(id: ActorId, name: string): Actor {
  const crawler: Actor = {
    id,
    kind: 'crawler',
    name,
    glyph: '@',
    color: '#f2f5f0',
    pos: { x: 0, y: 0 },
    controllable: true,
    faction: 'party',
    defId: null,
    role: null,
    group: 0,
    level: 1,
    xp: 0,
    hp: 80,
    hpMax: 80,
    mana: 20,
    manaMax: 20,
    charge: 5,
    chargeMax: 5,
    speed: BASE_SPEED,
    moveIntent: null,
    queuedStep: null,
    path: null,
    moveCooldownMs: 0,
    blockedNotified: false,
    sneaking: false,
    apMax: AP_MAX,
    ap: AP_MAX,
    initiative: 5,
    dodge: 10,
    armor: 0,
    // Filled in by recompute: bare hands and thrown junk until something better is equipped.
    attacks: [],
    slam: null,
    resist: {},
    statuses: [],
    guard: 0,
    telegraph: null,
    xpValue: 0,
    behavior: 'none',
    aware: true,
    perception: 0,
    noticeCooldownMs: 0,
    wanderWaitMs: 0,
    home: { x: 0, y: 0 },
    spotted: true,
    inView: true,
    base: { hpMax: 80, apMax: AP_MAX, dodge: 10, armor: 0, initiative: 5, speed: BASE_SPEED, damage: 0 },
    inventory: [],
    equipment: {},
    stealth: 0,
    sigs: [],
    bonusAp: 0,
    freeSteps: 0,
    ...blankBuild(),
  };
  recompute(crawler);
  return crawler;
}

export function depthScale(depth: number): number {
  const d = Math.max(0, depth - 1);
  return 1 + DEPTH_SCALING * d + DEPTH_CURVE * d * d;
}

export function createMob(
  def: MobDef,
  depth: number,
  id: ActorId,
  pos: Vec2,
  behavior: Behavior,
  group: number,
): Actor {
  const scale = depthScale(depth);
  const grow = (n: number) => Math.max(1, Math.round(n * scale));
  const hp = grow(def.hp);
  return {
    id,
    kind: 'mob',
    name: def.name,
    glyph: def.glyph,
    color: def.color,
    pos: { ...pos },
    controllable: false,
    faction: 'dungeon',
    defId: def.id,
    role: def.role,
    group,
    level: depth,
    xp: 0,
    hp,
    hpMax: hp,
    mana: 0,
    manaMax: 0,
    charge: 0,
    chargeMax: 0,
    speed: def.speed,
    moveIntent: null,
    queuedStep: null,
    path: null,
    moveCooldownMs: 0,
    blockedNotified: false,
    sneaking: false,
    apMax: def.ap,
    ap: def.ap,
    initiative: def.initiative,
    dodge: def.dodge,
    armor: def.armor,
    attacks: [{ ...def.attack, accuracy: def.attack.accuracy + MOB_ACCURACY_PER_FLOOR * Math.max(0, depth - 1), damage: [grow(def.attack.damage[0]), grow(def.attack.damage[1])] }],
    slam: def.slam ? { ...def.slam, damage: [grow(def.slam.damage[0]), grow(def.slam.damage[1])] } : null,
    resist: { ...def.resist },
    statuses: [],
    guard: 0,
    telegraph: null,
    xpValue: Math.max(1, Math.round(def.xp * (1 + XP_DEPTH_SCALING * Math.max(0, depth - 1)))),
    behavior,
    aware: false,
    perception: def.perception,
    noticeCooldownMs: 0,
    wanderWaitMs: 0,
    home: { ...pos },
    spotted: false,
    inView: false,
    base: { hpMax: hp, apMax: def.ap, dodge: def.dodge, armor: def.armor, initiative: def.initiative, speed: def.speed, damage: 0 },
    inventory: [],
    equipment: {},
    stealth: 0,
    sigs: [],
    bonusAp: 0,
    freeSteps: 0,
    ...blankBuild(),
  };
}
