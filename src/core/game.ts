import { TheName, theName } from './names';
import { findItemDef, itemDef } from '../content/items';
import { KEYS } from '../content/keys';
import { bossDef } from '../content/bosses';
import { eliteDef } from '../content/elites';
import { mobDef } from '../content/mobs';
import { mutatorDef, type MutatorDef } from '../content/mutators';
import { requestDef } from '../content/requests';
import { themeById, THEMES } from '../content/themes';
import { generateFloor } from '../gen/floorGen';
import { planSpawns } from '../gen/populate';
import { awardBox, flushAchievements, grantAchievement, trackAchievements } from '../sim/achievements';
import { chebyshev, createCrawler, createMob, hostile, isParty, livingMobs, livingParty } from '../sim/actors';
import { applyElite, makeBoss, payBounty, revealBoss } from '../sim/bosses';
import { computeCollapseField } from '../sim/collapse';
import { applyLegacy, buildEstate, fameScore, memorialEntry } from '../sim/legacy';
import { advanceTheme, afterStep, bumpFeature, dressFloor, flushTheme, forceTide, ignite, isFeature, TICKET_MS, trackTheme } from '../sim/themeRules';
import {
  attackOption,
  COMBAT_PAUSE_REASON,
  creditKill,
  combatClick,
  combatStep,
  endCombat,
  endTurn,
  hurt,
  onActorKilled,
  startCombat,
  stepCombat,
  type Host,
} from '../sim/combat';
import { abilityDef } from '../content/abilities';
import { classDef } from '../content/classes';
import { perkDef } from '../content/perks';
import { START_RECIPES } from '../content/recipes';
import { SKILLS } from '../content/skills';
import { speciesDef } from '../content/species';
import { useAbility } from '../sim/abilities';
import { awardXp, choosePerk, flushBuild, gainPerk, learnAbility, raiseAttr, stepBuild, trainSkill } from '../sim/build';
import { craftItem, dismantleItem, experiment, recharge } from '../sim/crafting';
import { computeFov } from '../sim/fov';
import { applyClass, applySpecies, chooseClass, chooseSpecies, rebrandPending } from '../sim/rebrand';
import { bagSize, hasPerk, hasTechnique, isSpecies, lockChance } from '../sim/traits';
import { addToBag, hasSig, itemName, recompute, sigItem } from '../sim/gear';
import { beginIntermission, forceSponsor, nudgeVote, signSponsor, voteWinner } from '../sim/intermission';
import { dropItem, equipItem, unequipItem, useItem } from '../sim/items';
import { makeItem, rollBox, rollConsumable, rollFloorGear, rollGear } from '../sim/loot';
import { stepMobs, updateSightings } from '../sim/mobs';
import { travelPath } from '../sim/path';
import { onRivalKilled, placeRivals, rivalBet, rivalBuy, rivalFight, rivalPay, rivalSwap, rivalTip, settleRivals, stepRivals, swapPlaces } from '../sim/rivals';
import type { MobDef } from '../content/mobs';
import { resetSegment, segmentKill, stepSegment, trackSegment } from '../sim/segments';
import { BLACKOUT_RADIUS, leanPoll, resetPolls, stepPolls, trackPoll } from '../sim/polls';
import { adoptStray, companionCollar, companionDown, companionFloor, companionKill, companionOf, stepCompanion } from '../sim/companion';
import { bagOrPile, lootScrap, lootSell, pileTake, sellPile } from '../sim/pile';
import { buyItem, expandBag, identifyItem, leaveShop, refitItem, rest, sellItem, tinkerItem, visitShop } from '../sim/services';
import { checkFanBoxes, flushShow, liquidationMs, mutator, newShow, resetForFloor, stepShow, trackShow, warningMs } from '../sim/show';
import { DEV_PAUSE_REASON, type Command } from './commands';
import { EventBus } from './events';
import { Rng, RNG_STREAMS, seedState, type RngState, type RngStream } from './rng';
import {
  BAG_PER_FLOOR,
  floorTimerMs,
  FOV_RADIUS,
  MAX_DEPTH,
  NEVER_COLLAPSES,
  SAFE_PAUSE_REASON,
  SNEAK_SPEED,
  START_VIEWERS,
} from './rules';
import { SAVE_VERSION } from './save';
import { Tile, WALKABLE } from './tiles';
import {
  actorAt,
  EQUIP_SLOTS,
  TIERS,
  inBounds,
  inSafeRoom,
  leaderOf,
  tileAt,
  type Actor,
  type GameMode,
  type GameState,
  type ItemInstance,
  type RunLegacy,
  type SkillId,
  type Vec2,
} from './types';

export { floorTimerMs, MAX_DEPTH, TICK_MS, TIMER_LIQUIDATION_MS, TIMER_WARNING_MS } from './rules';

const FIRST_NAMES = ['Dana', 'Marcus', 'Priya', 'Tobias', 'Ines', 'Kwame', 'Lotte', 'Hiro', 'Bex', 'Odalys', 'Ferran', 'Mina'];
const LAST_NAMES = ['Okafor', 'Lindqvist', 'Barros', 'Tanaka', 'Whitlock', 'Ferreira', 'Novak', 'Adeyemi', 'Castellan', 'Brandt', 'Quill', 'Mercer'];

/** Experience for an achievement, per tier of its box. */
const ACHIEVEMENT_XP = 6;
/** Experience for clearing a floor, and for each room walked into for the first time, per floor of depth. */
const FLOOR_XP = 40;
const ROOM_XP = 2;
/** Floor time lost to a fumbled lock. */
export const LOCK_FUMBLE_MS = 15_000;

type StepResult = 'moved' | 'acted' | 'blocked';
type Probe = 'open' | 'door' | 'locked' | 'blocked';

/** Draw one theme per floor, respecting each theme's depth band, no repeats. */
function drawThemeOrder(rng: Rng): string[] {
  const order: string[] = [];
  for (let depth = 1; depth <= MAX_DEPTH; depth++) {
    const candidates = THEMES.filter(
      (t) => depth >= t.minDepth && depth <= t.maxDepth && !order.includes(t.id),
    );
    // The bands are laid out so this never comes up empty; fall back anyway.
    order.push(candidates.length > 0 ? rng.pick(candidates).id : THEMES[0]!.id);
  }
  return order;
}

/** Recompute what the party can see, and remember it as explored. */
export function refreshFov(state: GameState): void {
  const f = state.floor;
  const leader = leaderOf(state);
  // Budget Cuts: somebody sold the lights.
  const lit = mutatorDef(state.show.mutator)?.fov ?? FOV_RADIUS;
  // The audience can vote the lights off (sim/polls.ts).
  const radius = (state.blackoutMs ?? 0) > 0 ? Math.min(lit, BLACKOUT_RADIUS) : lit;
  computeFov(f.tiles, f.width, f.height, leader.pos.x, leader.pos.y, radius, f.visible);
  for (let i = 0; i < f.visible.length; i++) {
    if (f.visible[i]) f.explored[i] = 1;
  }
}

/** The audience's rule for the floor, as it applies to one mob. */
function mutateMob(mob: Actor, m: MutatorDef | undefined): void {
  if (!m) return;
  const grow = (n: number, by: number) => Math.max(1, Math.round(n * by));
  if (m.mobHp) {
    mob.hpMax = grow(mob.hpMax, m.mobHp);
    mob.hp = mob.hpMax;
    mob.base.hpMax = mob.hpMax;
  }
  if (m.mobDamage) {
    for (const atk of mob.attacks) atk.damage = [grow(atk.damage[0], m.mobDamage), grow(atk.damage[1], m.mobDamage)];
    if (mob.slam) mob.slam.damage = [grow(mob.slam.damage[0], m.mobDamage), grow(mob.slam.damage[1], m.mobDamage)];
  }
  if (m.xp) mob.xpValue = grow(mob.xpValue, m.xp);
  if (m.perception) mob.perception = Math.max(2, mob.perception + m.perception);
  if (m.noSleep && mob.behavior === 'asleep') mob.behavior = 'wander';
}

/** A mob fresh from createMob: make it the boss, the elite or the lurker it is meant to be. */
function dressMob(mob: Actor, elite?: string): void {
  const boss = bossDef(mob.defId);
  if (boss) makeBoss(mob, boss);
  else if (elite) applyElite(mob, elite);
  if (mob.behavior === 'lurk') mob.hidden = true;
}

function buildFloor(state: GameState, depth: number): void {
  const gen = generateFloor(state.runSeed, depth);
  const theme = themeById(state.themeOrder[depth - 1] ?? THEMES[0]!.id);
  const rule = mutatorDef(state.show.mutator);
  const field = computeCollapseField(gen.tiles, gen.width, gen.height, gen.stairs);
  state.floor = {
    depth,
    themeId: theme.id,
    themeName: theme.name,
    width: gen.width,
    height: gen.height,
    tiles: gen.tiles,
    visible: new Uint8Array(gen.tiles.length),
    explored: new Uint8Array(gen.tiles.length),
    entry: gen.entry,
    stairs: gen.stairs,
    rooms: gen.rooms,
    districts: gen.districts,
    locks: gen.locks,
    pickups: gen.pickups,
    collapseDist: field.dist,
    collapseMax: field.max,
    collapseLimit: NEVER_COLLAPSES,
    genAttempts: gen.attempts,
    theme: {},
  };
  // Keys only fit the floor they were found on.
  state.party.keyRing = [];
  for (const id of state.party.members) {
    const a = state.actors[id]!;
    a.pos = { x: gen.entry.x, y: gen.entry.y };
    a.moveIntent = null;
    a.queuedStep = null;
    a.path = null;
    a.moveCooldownMs = 0;
    a.blockedNotified = false;
    a.ap = a.apMax;
    a.guard = 0;
    a.statuses = [];
    a.bonusAp = 0;
    a.freeSteps = 0;
    a.fight = {};
    a.redirectTo = null;
    for (const k of a.abilities) {
      k.cooldown = 0;
      k.usedFight = false;
    }
  }
  state.inSafeRoom = false;
  state.intermission = null;

  // Whatever lived on the last floor went down with it. This floor has its own.
  for (const id of Object.keys(state.actors)) {
    if (!state.party.members.includes(id)) delete state.actors[id];
  }
  state.combat = null;
  const spawns = planSpawns(gen, depth, theme.id, Rng.fromSeed(state.runSeed, `mobs:${depth}`), rule?.mobs ?? 1);
  for (const spawn of spawns) {
    const def = mobDef(spawn.defId);
    if (!def) continue;
    const id = `mob-${state.nextActorId++}`;
    const mob = createMob(def, depth, id, spawn.pos, spawn.behavior, spawn.group);
    dressMob(mob, spawn.elite);
    mutateMob(mob, rule);
    state.actors[id] = mob;
  }
  resetPolls(state);
  resetSegment(state);
  // The other crawlers are already down here.
  placeRivals(state);
  // The companion comes too. If there is not one yet, there may be a stray.
  companionFloor(state);
  // The theme's own furniture goes in last, round whatever is already standing there.
  dressFloor(state, Rng.fromSeed(state.runSeed, `theme:${depth}`), state.floor.rooms.find((r) => r.arena) ?? null);
  resetForFloor(state, depth);
  const total = Math.round(floorTimerMs(depth) * (rule?.timer ?? 1));
  state.clock = { totalMs: total, remainingMs: total, pausedBy: [], stage: 'normal', breakMs: 0 };
  state.mode = 'explore';
  refreshFov(state);
}

export function createRunState(seed: string, legacy: RunLegacy = {}): GameState {
  const rng = {} as Record<RngStream, RngState>;
  for (const stream of RNG_STREAMS) rng[stream] = seedState(seed, stream);

  const misc = new Rng(rng.misc);
  const crawler = createCrawler('crawler-1', `${misc.pick(FIRST_NAMES)} ${misc.pick(LAST_NAMES)}`);

  const state: GameState = {
    version: SAVE_VERSION,
    runSeed: seed,
    tick: 0,
    timeMs: 0,
    mode: 'explore',
    themeOrder: drawThemeOrder(new Rng(rng.mapgen)),
    legacy: { kit: 'none', estateFrom: null, locked: [] },
    // Filled in by buildFloor below.
    floor: undefined as unknown as GameState['floor'],
    actors: { [crawler.id]: crawler },
    party: {
      members: [crawler.id],
      leader: crawler.id,
      viewers: START_VIEWERS,
      followers: 0,
      credits: 0,
      boxes: [],
      keyRing: [],
      sponsor: null,
      scrap: 0,
      recipes: [...START_RECIPES],
    },
    clock: { totalMs: 0, remainingMs: 0, pausedBy: [], stage: 'normal', breakMs: 0 },
    combat: null,
    stats: { kills: 0, fights: 0, damageDealt: 0, damageTaken: 0, boxesOpened: 0, itemsUsed: 0, causeOfDeath: null, bosses: 0, floorBosses: 0, elites: 0, peakFollowers: 0, floors: 0 },
    achievements: { earned: [], counters: {}, pending: [] },
    narrator: { used: [], lastAmbientMs: -1_000_000 },
    show: newShow(),
    telemetry: {},
    buildNotices: [],
    intermission: null,
    inSafeRoom: false,
    nextActorId: 1,
    nextItemUid: 1,
    nextBoxId: 1,
    rng,
  };
  buildFloor(state, 1);
  applyLegacy(state, legacy);
  return state;
}

/**
 * The simulation. No DOM, no timers, no randomness of its own: state in,
 * commands in, events out. The app layer drives it with dispatch() and tick().
 */
export class Game implements Host {
  state: GameState;
  readonly events = new EventBus();

  private settledHandlers: (() => void)[] = [];

  constructor(state: GameState) {
    this.state = state;
    // The achievement engine sees every event first, and queues what is earned.
    this.events.onAny((e) => trackAchievements(this.state, e));
    // The audience is watching too.
    this.events.onAny((e) => trackShow(this.state, e));
    this.events.onAny((e) => trackPoll(this.state, e));
    this.events.onAny((e) => trackSegment(this.state, e));
    // So is the floor.
    this.events.onAny((e) => trackTheme(this.state, e));
    // Achievements are worth experience as well as a box.
    this.events.on('AchievementEarned', (e) => awardXp(this, ACHIEVEMENT_XP * (TIERS.indexOf(e.tier) + 1)));
  }

  /**
   * Call a function each time the game has finished handling a command or a
   * tick, after every event of that step is out. The narrator uses this to
   * pick what to say about a step as a whole.
   */
  onSettled(fn: () => void): () => void {
    this.settledHandlers.push(fn);
    return () => {
      this.settledHandlers = this.settledHandlers.filter((h) => h !== fn);
    };
  }

  private settle(): void {
    this.flush();
    const s = this.state;
    if (s.party.followers > s.stats.peakFollowers) s.stats.peakFollowers = s.party.followers;
    for (const fn of [...this.settledHandlers]) fn();
  }

  /** Announce what the audience and the achievement engine have queued up. */
  private flush(): void {
    // An achievement can bring followers, and followers can bring a box: go round until it is quiet.
    for (let guard = 0; guard < 20; guard++) {
      const show = flushShow(this);
      const earned = flushAchievements(this);
      const built = flushBuild(this);
      const themed = flushTheme(this);
      if (!show && !earned && !built && !themed) break;
    }
  }

  /** The floor is done. Everything it earned is paid before the recap is drawn up. */
  private intermission(): void {
    this.flush();
    beginIntermission(this);
  }

  static newRun(seed: string, legacy: RunLegacy = {}): Game {
    return new Game(createRunState(seed, legacy));
  }

  private emitRunStarted(): void {
    const s = this.state;
    this.events.emit({ type: 'RunStarted', runSeed: s.runSeed, crawlerName: leaderOf(s).name, kit: s.legacy.kit, estateFrom: s.legacy.estateFrom });
  }

  /** The run is over: what it was worth, and what it leaves behind. */
  private summarize(finished: boolean): void {
    const s = this.state;
    if (s.party.followers > s.stats.peakFollowers) s.stats.peakFollowers = s.party.followers;
    const fame = fameScore(s, finished);
    this.events.emit({
      type: 'RunSummary',
      outcome: finished ? 'finished' : 'died',
      fame: fame.total,
      parts: fame.parts,
      estate: buildEstate(s, fame.total, finished),
      memorial: memorialEntry(s, finished, fame.total),
    });
  }

  /** Emit the opening events for the current state. Call once listeners are attached. */
  announce(): void {
    this.emitRunStarted();
    this.emitFloorEntered();
    this.settle();
  }

  /** Replace the whole state, e.g. from a save. */
  load(state: GameState): void {
    this.state = state;
    // Derived numbers are worked out afresh, so a save from an older build picks up what has changed since.
    for (const id of state.party.members) {
      const a = state.actors[id];
      if (a) recompute(a);
    }
    this.events.emit({ type: 'StateLoaded' });
  }

  dispatch(cmd: Command): void {
    this.handle(cmd);
    this.settle();
  }

  private handle(cmd: Command): void {
    const s = this.state;
    switch (cmd.type) {
      case 'SetMoveIntent': {
        const a = s.actors[cmd.actorId];
        if (!a || !a.controllable || s.mode !== 'explore') return;
        // Taking the controls always cancels a click-to-travel route.
        a.path = null;
        a.blockedNotified = false;
        const dir: Vec2 = { x: Math.sign(cmd.dx), y: Math.sign(cmd.dy) };
        if (dir.x === 0 && dir.y === 0) {
          a.moveIntent = null;
          return;
        }
        a.moveIntent = dir;
        a.queuedStep = { ...dir };
        return;
      }
      case 'ClearMoveIntent': {
        const a = s.actors[cmd.actorId];
        if (!a) return;
        a.moveIntent = null;
        a.blockedNotified = false;
        return;
      }
      case 'TravelTo': {
        const a = s.actors[cmd.actorId];
        if (!a || !a.controllable || s.mode !== 'explore') return;
        if (!inBounds(s.floor, cmd.x, cmd.y)) return;
        // Clicking something hostile that is in reach jumps it.
        const target = actorAt(s, cmd.x, cmd.y);
        if (target && hostile(a, target) && s.floor.visible[cmd.y * s.floor.width + cmd.x]) {
          if (attackOption(s, a, target).ok) {
            if (s.inSafeRoom) this.events.emit({ type: 'ActionRefused', reason: 'Not from inside a safe room. Management frowns on it.' });
            else startCombat(this, target, true);
            return;
          }
        }
        const path = travelPath(s.floor, a.pos, { x: cmd.x, y: cmd.y }, {
          keyRing: s.party.keyRing,
          exploredOnly: true,
        });
        a.moveIntent = null;
        a.queuedStep = null;
        a.blockedNotified = false;
        a.path = path && path.length > 0 ? path : null;
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'CancelTravel': {
        const a = s.actors[cmd.actorId];
        if (s.combat?.path && s.combat.active === cmd.actorId) {
          s.combat.path = null;
          this.events.emit({ type: 'StateChanged' });
          return;
        }
        if (!a || !a.path) return;
        a.path = null;
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'ToggleSneak': {
        const a = s.actors[cmd.actorId];
        if (!a || !a.controllable || a.hp <= 0) return;
        if (!a.sneaking && isSpecies(a, 'mouthpiece')) {
          this.events.emit({ type: 'ActionRefused', reason: 'A Mouthpiece cannot sneak. No inside voice.' });
          return;
        }
        a.sneaking = !a.sneaking;
        this.events.emit({ type: 'SneakChanged', actorId: a.id, sneaking: a.sneaking });
        return;
      }
      case 'CombatStep':
        combatStep(this, cmd.actorId, cmd.dx, cmd.dy);
        return;
      case 'CombatClick':
        combatClick(this, cmd.actorId, cmd.x, cmd.y);
        return;
      case 'EndTurn':
        endTurn(this, cmd.actorId);
        return;
      case 'Descend': {
        if (cmd.actorId !== s.party.leader) return;
        // A stairwell is a way out of a fight, on your own turn.
        if (s.mode === 'combat' ? s.combat?.active !== cmd.actorId : s.mode !== 'explore') return;
        const a = leaderOf(s);
        if (tileAt(s.floor, a.pos.x, a.pos.y) !== Tile.StairsDown) return;
        if (s.combat) endCombat(this, 'left');
        s.stats.floors++;
        this.events.emit({ type: 'FloorCleared', depth: s.floor.depth, remainingMs: s.clock.remainingMs });
        this.floorXp();
        if (s.floor.depth >= MAX_DEPTH) {
          s.mode = 'ended';
          a.moveIntent = null;
          a.queuedStep = null;
          a.path = null;
          this.events.emit({ type: 'RunCompleted', depth: s.floor.depth, crawlerName: a.name });
          this.flush();
          this.summarize(true);
          return;
        }
        const news = settleRivals(this);
        this.intermission();
        if (s.intermission) s.intermission.rivalNews = news;
        return;
      }
      case 'Rest':
        rest(this, cmd.actorId);
        return;
      case 'VisitShop':
        visitShop(this, cmd.actorId);
        return;
      case 'BuyItem':
        buyItem(this, cmd.actorId, cmd.uid);
        return;
      case 'SellItem':
        sellItem(this, cmd.actorId, cmd.uid);
        return;
      case 'IdentifyItem':
        identifyItem(this, cmd.actorId, cmd.uid);
        return;
      case 'RefitItem':
        refitItem(this, cmd.actorId, cmd.uid);
        return;
      case 'TinkerItem':
        tinkerItem(this, cmd.actorId, cmd.uid);
        return;
      case 'ExpandBag':
        expandBag(this, cmd.actorId);
        return;
      case 'NudgeVote':
        nudgeVote(this, cmd.mutatorId);
        return;
      case 'SignSponsor':
        signSponsor(this, cmd.sponsorId);
        return;
      case 'Continue': {
        const im = s.intermission;
        if (s.mode !== 'intermission' || !im) return;
        if (rebrandPending(s)) {
          this.events.emit({ type: 'ActionRefused', reason: 'Not until the Rebrand is done. Pick a species, then a class.' });
          return;
        }
        // The vote is in. Whatever won is the rule for the floor about to be built.
        const rule = mutatorDef(voteWinner(im.options)?.id);
        s.show.mutator = rule?.id ?? null;
        const nudged = rule !== undefined && im.nudged === rule.id;
        // Nothing on the pile comes down the stairs: it is sold where it lies.
        sellPile(this, 'left');
        const pet = companionOf(s);
        const wasDown = !!pet?.down;
        buildFloor(s, im.fromDepth + 1);
        this.emitFloorEntered();
        if (pet && wasDown && !pet.down) this.events.emit({ type: 'CompanionBack', name: pet.name, why: 'floor' });
        // Surviving a floor is worth a little more room to carry things.
        for (const id of s.party.members) {
          const member = s.actors[id];
          if (!member || member.hp <= 0 || member.kind !== 'crawler') continue;
          member.bagExtra = (member.bagExtra ?? 0) + BAG_PER_FLOOR;
          this.events.emit({ type: 'BagGrew', actorId: member.id, slots: BAG_PER_FLOOR, size: bagSize(member), why: 'floor' });
        }
        if (rule) this.events.emit({ type: 'MutatorChosen', id: rule.id, name: rule.name, desc: rule.desc, nudged });
        return;
      }
      case 'RaiseAttr':
        raiseAttr(this, cmd.actorId, cmd.attr);
        return;
      case 'ChoosePerk':
        choosePerk(this, cmd.actorId, cmd.perkId);
        return;
      case 'UseAbility':
        useAbility(this, cmd.actorId, cmd.id, cmd.x !== undefined && cmd.y !== undefined ? { x: cmd.x, y: cmd.y } : null);
        return;
      case 'PickLock':
        this.pickLock(cmd.actorId, cmd.x, cmd.y);
        return;
      case 'DismantleItem':
        dismantleItem(this, cmd.actorId, cmd.uid);
        return;
      case 'CraftItem':
        craftItem(this, cmd.actorId, cmd.recipeId);
        return;
      case 'Experiment':
        experiment(this, cmd.actorId);
        return;
      case 'Recharge':
        recharge(this, cmd.actorId);
        return;
      case 'ChooseSpecies':
        chooseSpecies(this, cmd.speciesId);
        return;
      case 'ChooseClass':
        chooseClass(this, cmd.classId);
        return;
      case 'EquipItem':
        equipItem(this, cmd.actorId, cmd.uid);
        return;
      case 'UnequipItem':
        unequipItem(this, cmd.actorId, cmd.slot);
        return;
      case 'DropItem':
        dropItem(this, cmd.actorId, cmd.uid);
        return;
      case 'UseItem':
        useItem(this, cmd.actorId, cmd.uid, cmd.x !== undefined && cmd.y !== undefined ? { x: cmd.x, y: cmd.y } : null);
        return;
      case 'OpenBox':
        this.openBox();
        return;
      case 'OpenAllBoxes':
        // Outside a safe room only an Estate Box opens; stop quietly once those are gone.
        for (let n = 0; n < 200 && (s.inSafeRoom || n === 0 || s.party.boxes.some((b) => b.source === 'estate')) && this.openBox(); n++);
        return;
      case 'RivalBuy':
        rivalBuy(this, cmd.rivalId, cmd.uid);
        return;
      case 'RivalTip':
        rivalTip(this, cmd.rivalId);
        return;
      case 'RivalBet':
        rivalBet(this, cmd.rivalId);
        return;
      case 'RivalPay':
        rivalPay(this, cmd.rivalId);
        return;
      case 'RivalFight':
        rivalFight(this, cmd.rivalId);
        return;
      case 'RivalSwap':
        rivalSwap(this, cmd.rivalId);
        return;
      case 'PollLean':
        leanPoll(this, cmd.optionId);
        return;
      case 'DevPoll':
        if (s.mode === 'explore' && !s.poll) {
          s.pollsRun = Math.min(s.pollsRun ?? 0, 2);
          s.pollInMs = 0;
        }
        return;
      case 'DevSegment':
        if (s.mode === 'explore' && !s.segment) s.segmentInMs = 0;
        return;
      case 'AdoptStray':
        adoptStray(this, cmd.actorId);
        return;
      case 'CompanionCollar':
        companionCollar(this, cmd.uid);
        return;
      case 'PileTake':
        pileTake(this, cmd.actorId, cmd.uid);
        return;
      case 'LootSell':
        lootSell(this, cmd.actorId, cmd.uid);
        return;
      case 'LootScrap':
        lootScrap(this, cmd.actorId, cmd.uid);
        return;
      case 'SellPile':
        if (s.mode === 'explore') sellPile(this, 'asked');
        return;
      case 'NewRun': {
        this.state = createRunState(cmd.seed, cmd.legacy);
        this.emitRunStarted();
        this.emitFloorEntered();
        return;
      }
      case 'DevTeleport': {
        const a = s.actors[cmd.actorId];
        if (!a || !inBounds(s.floor, cmd.x, cmd.y)) return;
        if (!WALKABLE[tileAt(s.floor, cmd.x, cmd.y)]) return;
        if (actorAt(s, cmd.x, cmd.y)) return;
        a.path = null;
        this.moveActor(a, cmd.x, cmd.y);
        return;
      }
      case 'DevSetClock': {
        const c = s.clock;
        c.remainingMs = Math.max(0, Math.min(cmd.remainingMs, c.totalMs));
        // Leave the stage one step behind any threshold newly crossed, so the next
        // tick announces it, without repeating a warning already given.
        if (c.remainingMs > warningMs(s)) c.stage = 'normal';
        else if (c.remainingMs > liquidationMs(s)) c.stage = c.stage === 'normal' ? 'normal' : 'warning';
        else c.stage = c.stage === 'liquidation' ? 'liquidation' : 'warning';
        this.events.emit({ type: 'ClockSecond', remainingMs: c.remainingMs });
        return;
      }
      case 'DevPauseClock': {
        const c = s.clock;
        const held = c.pausedBy.includes(DEV_PAUSE_REASON);
        if (cmd.paused && !held) c.pausedBy.push(DEV_PAUSE_REASON);
        if (!cmd.paused && held) c.pausedBy = c.pausedBy.filter((r) => r !== DEV_PAUSE_REASON);
        this.events.emit({ type: 'ClockPauseChanged', pausedBy: [...c.pausedBy] });
        return;
      }
      case 'DevGotoFloor': {
        const depth = Math.max(1, Math.min(MAX_DEPTH, Math.floor(cmd.depth)));
        const a = leaderOf(s);
        if (a.hp <= 0) a.hp = a.hpMax;
        buildFloor(s, depth);
        this.emitFloorEntered();
        return;
      }
      case 'DevSetSpeed': {
        const a = s.actors[cmd.actorId];
        if (a && cmd.speed > 0) a.speed = cmd.speed;
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevSetViewers': {
        s.party.viewers = Math.max(0, Math.floor(cmd.viewers));
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevReveal': {
        s.floor.explored.fill(1);
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevGiveKey': {
        const ids = cmd.keyId === 'all' ? KEYS.map((k) => k.id) : [cmd.keyId];
        for (const id of ids) {
          if (KEYS.some((k) => k.id === id) && !s.party.keyRing.includes(id)) s.party.keyRing.push(id);
        }
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevSpawnMob': {
        const def = mobDef(cmd.defId);
        if (!def || !inBounds(s.floor, cmd.x, cmd.y)) return;
        if (!WALKABLE[tileAt(s.floor, cmd.x, cmd.y)] || actorAt(s, cmd.x, cmd.y)) return;
        const id = `mob-${s.nextActorId++}`;
        // Its own group, so it does not drag the floor's residents into its fights.
        const mob = createMob(def, s.floor.depth, id, { x: cmd.x, y: cmd.y }, cmd.behavior ?? 'guard', 100000 + s.nextActorId);
        dressMob(mob);
        mutateMob(mob, mutator(s));
        mob.inView = !mob.hidden && s.floor.visible[cmd.y * s.floor.width + cmd.x] === 1;
        mob.spotted = mob.inView && !mob.boss;
        if (mob.boss) mob.inView = false;
        s.actors[id] = mob;
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevSpawnBoss':
      case 'DevSpawnElite': {
        const def = cmd.type === 'DevSpawnBoss' ? bossDef(cmd.id) : mobDef(cmd.defId);
        if (!def || !inBounds(s.floor, cmd.x, cmd.y)) return;
        if (!WALKABLE[tileAt(s.floor, cmd.x, cmd.y)] || actorAt(s, cmd.x, cmd.y)) return;
        if (cmd.type === 'DevSpawnElite' && !eliteDef(cmd.elite)) return;
        const id = `mob-${s.nextActorId++}`;
        const mob = createMob(def, s.floor.depth, id, { x: cmd.x, y: cmd.y }, 'guard', 100000 + s.nextActorId);
        dressMob(mob, cmd.type === 'DevSpawnElite' ? cmd.elite : undefined);
        // Left unseen, so that the next tick spots it the way it would on a real floor.
        s.actors[id] = mob;
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevSetTheme': {
        if (!THEMES.some((t) => t.id === cmd.id)) return;
        s.themeOrder[s.floor.depth - 1] = cmd.id;
        buildFloor(s, s.floor.depth);
        this.emitFloorEntered();
        return;
      }
      case 'DevTheme': {
        const th = s.floor.theme;
        const me = leaderOf(s);
        if (cmd.what === 'tide') forceTide(this, 0);
        else if (cmd.what === 'ticket') th.ticketMs = TICKET_MS;
        else if (cmd.what === 'pressure') for (const v of th.valves ?? []) v.pressure += Number(cmd.arg ?? 30) * 1000;
        else if (cmd.what === 'rule' && th.houseRule !== undefined && cmd.arg) th.houseRule = cmd.arg;
        else if (cmd.what === 'fire') {
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) ignite(s, (me.pos.y + dy) * s.floor.width + me.pos.x + dx);
        }
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevHeal': {
        for (const a of livingParty(s)) {
          a.hp = a.hpMax;
          a.statuses = [];
        }
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevKillMobs': {
        for (const m of livingMobs(s)) {
          m.hp = 0;
          this.kill(m, 'developer', null);
        }
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevGiveItem': {
        const a = leaderOf(s);
        const tier = cmd.tier ?? 'stock';
        let item: ItemInstance;
        if (cmd.defId === 'random') {
          item = rollGear(new Rng(s.rng.loot), s.nextItemUid++, { tier, level: s.floor.depth });
        } else {
          const def = findItemDef(cmd.defId);
          if (!def) return;
          item = makeItem(s.nextItemUid++, def.id, def.tier ?? cmd.tier ?? def.minTier ?? 'stock', s.floor.depth, cmd.affixes ?? []);
        }
        this.giveItem(a, item);
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevGiveBox': {
        awardBox(this, 'crawler', cmd.tier, 'Developer generosity');
        return;
      }
      case 'DevGrantAchievement': {
        grantAchievement(s, cmd.id);
        return;
      }
      case 'DevSetFollowers': {
        s.party.followers = Math.max(0, Math.floor(cmd.followers));
        checkFanBoxes(s);
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevGiveCredits': {
        s.party.credits = Math.max(0, s.party.credits + Math.floor(cmd.amount));
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevSetMutator': {
        s.show.mutator = mutatorDef(cmd.id)?.id ?? null;
        refreshFov(s);
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevSetSponsor': {
        forceSponsor(this, cmd.id, cmd.tier ?? 'prime');
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevFanRequest': {
        const def = requestDef(cmd.id);
        if (!def) return;
        s.show.request = { id: def.id, progress: 0 };
        s.show.notices.push({ type: 'newRequest' });
        return;
      }
      case 'DevIntermission': {
        if (s.mode !== 'explore' || s.floor.depth >= MAX_DEPTH) return;
        this.events.emit({ type: 'FloorCleared', depth: s.floor.depth, remainingMs: s.clock.remainingMs });
        this.intermission();
        return;
      }
      case 'DevGiveXp':
        awardXp(this, Math.max(0, Math.floor(cmd.amount)));
        return;
      case 'DevSetAttr': {
        const a = leaderOf(s);
        a.attrs[cmd.attr] = Math.max(1, Math.floor(cmd.value));
        recompute(a);
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevSetSkill': {
        const a = leaderOf(s);
        const def = SKILLS.find((d) => d.id === cmd.skill);
        if (!def) return;
        a.skills[def.id as SkillId] = { level: Math.max(1, Math.min(15, Math.floor(cmd.level))), xp: 0 };
        recompute(a);
        this.events.emit({ type: 'StateChanged' });
        return;
      }
      case 'DevGivePerk':
        if (perkDef(cmd.id)) gainPerk(this, leaderOf(s), cmd.id);
        return;
      case 'DevLearn':
        if (abilityDef(cmd.id)) learnAbility(this, leaderOf(s), cmd.id, 'dev');
        return;
      case 'DevSetSpecies':
        if (speciesDef(cmd.id)) applySpecies(this, leaderOf(s), cmd.id);
        return;
      case 'DevSetClass':
        if (classDef(cmd.id)) applyClass(this, leaderOf(s), cmd.id);
        return;
      case 'DevGiveScrap':
        s.party.scrap = Math.max(0, s.party.scrap + Math.floor(cmd.amount));
        this.events.emit({ type: 'StateChanged' });
        return;
      case 'DevRefill': {
        for (const a of livingParty(s)) {
          a.hp = a.hpMax;
          a.mana = a.manaMax;
          a.charge = a.chargeMax;
          for (const k of a.abilities) {
            k.cooldown = 0;
            k.usedFight = false;
            delete k.usedOnFloor;
          }
        }
        this.events.emit({ type: 'StateChanged' });
        return;
      }
    }
  }

  /** Advance the simulation by one fixed step. */
  tick(dtMs: number): void {
    this.step(dtMs);
    this.settle();
  }

  private step(dtMs: number): void {
    const s = this.state;
    const mode = (): GameMode => s.mode;
    if (mode() === 'combat') {
      s.tick++;
      s.timeMs += dtMs;
      stepCombat(this, dtMs);
      this.noteSightings();
      return;
    }
    if (mode() !== 'explore') return;
    s.tick++;
    s.timeMs += dtMs;
    this.stepMovement(dtMs);
    if (mode() === 'explore') stepCompanion(this, dtMs);
    this.noteSightings();
    // Any of these can start a fight or end the run, and the rest then wait.
    if (mode() === 'explore') stepMobs(this, dtMs);
    if (mode() === 'explore') stepRivals(this, dtMs);
    if (mode() === 'explore') this.stepClock(dtMs);
    if (mode() === 'explore') stepShow(s, dtMs);
    if (mode() === 'explore') stepPolls(this, dtMs);
    if (mode() === 'explore') stepSegment(this, dtMs);
    if (mode() === 'explore') stepBuild(s, dtMs);
    // The floor's own rule keeps time too, except while the party is behind a safe room's door.
    if (mode() === 'explore' && !s.inSafeRoom) advanceTheme(this, dtMs);
  }

  /** Stop the party walking on autopilot when something hostile comes into view. */
  private noteSightings(): void {
    const s = this.state;
    const { appeared, first } = updateSightings(s);
    if (appeared.length === 0) return;
    for (const id of s.party.members) s.actors[id]!.path = null;
    if (s.combat) s.combat.path = null;
    for (const m of first) {
      this.events.emit({ type: 'MobSpotted', actorId: m.id, defId: m.defId, name: m.name });
      if (m.boss) revealBoss(this, m);
      else if (m.elite) this.events.emit({ type: 'EliteSpotted', actorId: m.id, name: m.name, elite: m.elite });
    }
  }

  private emitFloorEntered(): void {
    const f = this.state.floor;
    this.events.emit({
      type: 'FloorEntered',
      depth: f.depth,
      themeId: f.themeId,
      themeName: f.themeName,
    });
  }

  private stepMovement(dtMs: number): void {
    const s = this.state;
    for (const id of s.party.members) {
      if (s.mode !== 'explore') break;
      const a = s.actors[id]!;
      if (a.hp <= 0) continue;
      let dir = a.moveIntent ?? a.queuedStep;
      let waypoint: Vec2 | null = null;
      if (!dir && a.path) {
        waypoint = a.path[0] ?? null;
        if (waypoint) dir = { x: waypoint.x - a.pos.x, y: waypoint.y - a.pos.y };
        // A route only makes sense one step at a time; anything else means it went stale.
        if (!waypoint || !dir || Math.abs(dir.x) > 1 || Math.abs(dir.y) > 1) {
          a.path = null;
          dir = null;
          waypoint = null;
        }
      }

      if (dir && a.moveCooldownMs <= 0) {
        a.queuedStep = null;
        const result = this.tryStep(a, dir);
        // Opening a door takes as long as a step.
        // Soft Shoes: quiet and quick.
        const sneak = a.sneaking && !hasPerk(a, 'soft_shoes') ? SNEAK_SPEED : 1;
        if (result !== 'blocked') a.moveCooldownMs += 1000 / (a.speed * sneak * this.pace(a));
        if (waypoint && a.path) {
          if (result === 'moved') {
            if (a.pos.x === waypoint.x && a.pos.y === waypoint.y) a.path.shift();
            else {
              // Ice carried it on. If where it stopped is on the route, pick the route up from there.
              const at = a.path.findIndex((p) => p.x === a.pos.x && p.y === a.pos.y);
              a.path = at >= 0 ? a.path.slice(at + 1) : null;
            }
            if (a.path && a.path.length === 0) a.path = null;
          } else if (result === 'blocked') {
            a.path = null;
          }
        }
      }

      a.moveCooldownMs -= dtMs;
      // Carry a small debt between steps so speed is exact, but never bank time while idle.
      if (!a.moveIntent && !a.queuedStep && !a.path && a.moveCooldownMs < 0) a.moveCooldownMs = 0;
    }
  }

  /** Boots of Leaving Early: quick while there is plenty of time, slow once there is not. */
  private pace(a: Actor): number {
    if (!hasSig(a, 'leaving_early')) return 1;
    const c = this.state.clock;
    return c.totalMs > 0 && c.remainingMs / c.totalMs > 0.5 ? 1.3 : 0.7;
  }

  /** What would happen if an actor tried to enter this tile. */
  private probe(x: number, y: number): Probe {
    const s = this.state;
    if (!inBounds(s.floor, x, y)) return 'blocked';
    const t = tileAt(s.floor, x, y);
    if (t === Tile.DoorClosed) return 'door';
    if (t === Tile.DoorLocked) {
      const keyId = s.floor.locks[y * s.floor.width + x];
      return keyId !== undefined && s.party.keyRing.includes(keyId) ? 'door' : 'locked';
    }
    if (!WALKABLE[t]) return 'blocked';
    return actorAt(s, x, y) === null ? 'open' : 'blocked';
  }

  /**
   * Step in a direction. Walking into a closed door opens it. A blocked diagonal
   * slides along whichever axis is open, and never cuts a corner.
   */
  private tryStep(a: Actor, dir: Vec2): StepResult {
    const { x, y } = a.pos;
    // Walking into something hostile that has not noticed you is an ambush.
    const bumped = actorAt(this.state, x + dir.x, y + dir.y);
    if (bumped && bumped.faction === 'neutral') {
      // Another crawler. The first push is hello; keep pushing and you squeeze past.
      if (a.blockedNotified) {
        swapPlaces(this, a, bumped);
        return 'moved';
      }
      a.blockedNotified = true;
      a.path = null;
      if (bumped.rival) this.events.emit({ type: 'RivalBumped', rivalId: bumped.rival });
      else this.events.emit({ type: 'StrayBumped', actorId: bumped.id });
      return 'blocked';
    }
    // The companion never blocks the way: walk into it and it changes places.
    if (bumped && bumped.faction === a.faction && a.controllable && !bumped.controllable) {
      swapPlaces(this, a, bumped);
      return 'moved';
    }
    if (bumped && bumped.faction !== a.faction) {
      if (this.state.inSafeRoom) {
        if (!a.blockedNotified) {
          a.blockedNotified = true;
          this.events.emit({ type: 'ActionRefused', reason: 'Not from inside a safe room. Management frowns on it.' });
        }
        return 'blocked';
      }
      // Walking into something that was lying in wait is its ambush, not yours.
      if (bumped.hidden) {
        bumped.hidden = false;
        if (bumped.behavior === 'lurk') bumped.fight['pounce'] = 1;
        this.events.emit({ type: 'AmbusherSprung', actorId: bumped.id, name: bumped.name, spotted: false });
      }
      startCombat(this, bumped, !bumped.fight['pounce']);
      return 'acted';
    }
    const options: [Probe, number, number][] = [];
    if (dir.x !== 0 && dir.y !== 0) {
      const sideX = this.probe(x + dir.x, y);
      const sideY = this.probe(x, y + dir.y);
      if (sideX === 'open' && sideY === 'open' && this.probe(x + dir.x, y + dir.y) === 'open') {
        return this.moveActor(a, x + dir.x, y + dir.y);
      }
      options.push([sideX, x + dir.x, y], [sideY, x, y + dir.y]);
    } else {
      options.push([this.probe(x + dir.x, y + dir.y), x + dir.x, y + dir.y]);
    }

    for (const [result, tx, ty] of options) if (result === 'open') return this.moveActor(a, tx, ty);
    for (const [result, tx, ty] of options) if (result === 'door') return this.openDoor(a, tx, ty);
    // Walking straight into a valve or a ticket dispenser works it.
    if ((dir.x === 0 || dir.y === 0) && isFeature(this.state, x + dir.x, y + dir.y)) {
      if (a.blockedNotified) return 'blocked';
      a.blockedNotified = true;
      return bumpFeature(this, a, x + dir.x, y + dir.y) ? 'acted' : 'blocked';
    }
    for (const [result, tx, ty] of options) {
      if (result !== 'locked') continue;
      if (!a.blockedNotified) {
        a.blockedNotified = true;
        const keyId = this.state.floor.locks[ty * this.state.floor.width + tx] ?? 'unknown';
        this.events.emit({ type: 'DoorLockedBump', actorId: a.id, at: { x: tx, y: ty }, keyId });
      }
      break;
    }
    return 'blocked';
  }

  openDoor(a: Actor, x: number, y: number): StepResult {
    const f = this.state.floor;
    const i = y * f.width + x;
    const unlockedWith = f.tiles[i] === Tile.DoorLocked ? f.locks[i] : undefined;
    f.tiles[i] = Tile.DoorOpen;
    delete f.locks[i];
    this.events.emit({ type: 'DoorOpened', actorId: a.id, at: { x, y }, unlockedWith });
    refreshFov(this.state);
    return 'acted';
  }

  moveActor(a: Actor, x: number, y: number): StepResult {
    const s = this.state;
    const from = { ...a.pos };
    a.pos = { x, y };
    a.blockedNotified = false;
    this.events.emit({ type: 'ActorMoved', actorId: a.id, from, to: { x, y } });
    if (s.party.members.includes(a.id)) {
      // Only somebody with hands picks things up.
      if (a.controllable) this.collectPickups(a);
      refreshFov(s);
      this.updateSafe();
      this.noteRoom(x, y);
    }
    if (tileAt(s.floor, x, y) === Tile.StairsDown) {
      this.events.emit({ type: 'StairsReached', actorId: a.id });
    }
    // Ice, lawns and the like have something to say about a step.
    if (a.hp > 0 && a.pos.x === x && a.pos.y === y) afterStep(this, a, from);
    return 'moved';
  }

  /** The leader has moved: work out whether it is now in a safe room, and what follows from that. */
  private updateSafe(): void {
    const s = this.state;
    const a = leaderOf(s);
    const now = a.hp > 0 && inSafeRoom(s.floor, a.pos.x, a.pos.y);
    if (now === s.inSafeRoom) return;
    s.inSafeRoom = now;
    const c = s.clock;
    if (now) {
      if (!c.pausedBy.includes(SAFE_PAUSE_REASON)) c.pausedBy.push(SAFE_PAUSE_REASON);
      // Nothing hostile follows you in. Whatever was chasing you has to stop at the door.
      if (s.combat) endCombat(this, 'safe');
      this.events.emit({ type: 'SafeRoomEntered', actorId: a.id });
    } else {
      c.pausedBy = c.pausedBy.filter((r) => r !== SAFE_PAUSE_REASON);
      // Only one shop can have been looked at: the one in the room just left.
      let windowShopped = false;
      for (const r of s.floor.rooms) if (r.kind === 'safe' && leaveShop(r)) windowShopped = true;
      this.events.emit({ type: 'SafeRoomLeft', actorId: a.id, windowShopped });
    }
    this.events.emit({ type: 'ClockPauseChanged', pausedBy: [...c.pausedBy] });
  }

  private collectPickups(a: Actor): void {
    const s = this.state;
    const here = s.floor.pickups.filter((p) => p.pos.x === a.pos.x && p.pos.y === a.pos.y);
    if (here.length === 0) return;
    for (const p of here) {
      if (p.kind === 'key') {
        if (!s.party.keyRing.includes(p.keyId)) s.party.keyRing.push(p.keyId);
      } else if (p.kind === 'credits') {
        // Cash Prizes: the audience wanted more money on the floor.
        p.amount = Math.round(p.amount * (mutator(s)?.credits ?? 1) * (hasPerk(a, 'deep_pockets') ? 1.25 : 1));
        s.party.credits += p.amount;
      } else if (!addToBag(a, p.item)) {
        // No room: it stays where it is.
        this.events.emit({ type: 'ActionRefused', reason: `Your bag is full. The ${itemName(p.item)} stays on the floor.` });
        continue;
      }
      s.floor.pickups = s.floor.pickups.filter((q) => q !== p);
      if (p.kind === 'item') recompute(a);
      this.events.emit({ type: 'PickedUp', actorId: a.id, pickup: p });
    }
  }

  /** Put an item in a crawler's bag, or at its feet if the bag is full. Returns false if it went on the floor. */
  giveItem(a: Actor, item: ItemInstance): boolean {
    const s = this.state;
    if (addToBag(a, item)) {
      recompute(a);
      return true;
    }
    const id = s.floor.pickups.reduce((max, p) => Math.max(max, p.id), 0) + 1;
    s.floor.pickups.push({ id, pos: { ...a.pos }, kind: 'item', item });
    return false;
  }

  /** Open the oldest box. Only in a safe room. Returns true if one was opened. */
  private openBox(): boolean {
    const s = this.state;
    const refuse = (reason: string) => {
      this.events.emit({ type: 'ActionRefused', reason });
      return false;
    };
    if (s.mode !== 'explore') return false;
    if (s.party.boxes.length === 0) return refuse('You have no boxes to open.');
    // An Estate Box is the one kind that opens anywhere: it was left for you, not awarded to you.
    const anywhere = s.party.boxes.findIndex((b) => b.source === 'estate');
    if (!s.inSafeRoom && anywhere < 0) return refuse('Boxes only open in a safe room. Find one: the clock stops while you are inside.');
    const a = leaderOf(s);
    const box = s.inSafeRoom ? s.party.boxes.shift()! : s.party.boxes.splice(anywhere, 1)[0]!;
    // No second copy of a rule-bending item the crawler already has.
    const owned = new Set<string>();
    for (const item of [...a.inventory, ...EQUIP_SLOTS.map((slot) => a.equipment[slot])]) {
      if (item && itemDef(item.defId).sig) owned.add(item.defId);
    }
    const contents = rollBox(new Rng(s.rng.loot), box, () => s.nextItemUid++, owned);
    s.party.credits += contents.credits;
    s.stats.boxesOpened++;
    // What does not fit goes on the pile, not on the floor.
    let piled = 0;
    for (const item of contents.items) if (!bagOrPile(s, a, { ...item })) piled++;
    recompute(a);
    this.events.emit({
      type: 'BoxOpened',
      box,
      items: contents.items,
      credits: contents.credits,
      remaining: s.party.boxes.length,
      piled,
    });
    return true;
  }

  spawnMob(def: MobDef, pos: Vec2, group: number): Actor | null {
    const s = this.state;
    if (!inBounds(s.floor, pos.x, pos.y) || !WALKABLE[tileAt(s.floor, pos.x, pos.y)] || actorAt(s, pos.x, pos.y)) return null;
    const id = `mob-${s.nextActorId++}`;
    const mob = createMob(def, s.floor.depth, id, { ...pos }, 'guard', group);
    dressMob(mob);
    mutateMob(mob, mutator(s));
    mob.noticeCooldownMs = 2500;
    s.actors[id] = mob;
    return mob;
  }

  refreshView(): void {
    refreshFov(this.state);
    this.events.emit({ type: 'StateChanged' });
  }

  adjustClock(deltaMs: number, reason: string): void {
    const c = this.state.clock;
    if (c.stage === 'expired') return;
    const before = c.remainingMs;
    c.remainingMs = Math.max(0, Math.min(c.totalMs, c.remainingMs + deltaMs));
    if (c.remainingMs === before) return;
    this.events.emit({ type: 'ClockAdjusted', deltaMs: c.remainingMs - before, reason });
  }

  /**
   * Collapse Insurance: the floor has gone, but the policyholder wakes up on the
   * next one with 1 hit point and nothing else. Returns true if it paid out.
   */
  private claimInsurance(a: Actor): boolean {
    const s = this.state;
    const policy = sigItem(a, 'collapse_insurance');
    if (!policy || a.kind !== 'crawler') return false;
    // Everything goes, except what was never coming off anyway.
    a.inventory = [];
    for (const slot of EQUIP_SLOTS) {
      const item = a.equipment[slot];
      if (item && !itemDef(item.defId).bound) delete a.equipment[slot];
    }
    recompute(a);
    a.hp = 1;
    this.events.emit({
      type: 'SignatureTriggered',
      actorId: a.id,
      sig: 'collapse_insurance',
      text: `Collapse Insurance pays out. ${a.name} wakes up on the next floor with 1 hit point and nothing else.`,
    });
    if (s.combat) endCombat(this, 'left');
    if (s.floor.depth >= MAX_DEPTH) {
      s.mode = 'ended';
      this.events.emit({ type: 'RunCompleted', depth: s.floor.depth, crawlerName: a.name });
      this.summarize(true);
      return true;
    }
    this.intermission();
    return true;
  }

  private stepClock(dtMs: number): void {
    const s = this.state;
    const c = s.clock;
    if (c.pausedBy.length > 0 || c.stage === 'expired') return;
    if (c.breakMs > 0) {
      // Union Break: the clock is on its tea.
      c.breakMs = Math.max(0, c.breakMs - dtMs);
      if (c.breakMs === 0) this.events.emit({ type: 'ClockBreak', ms: 0 });
      return;
    }

    const secondsBefore = Math.ceil(c.remainingMs / 1000);
    c.remainingMs = Math.max(0, c.remainingMs - dtMs);
    if (Math.ceil(c.remainingMs / 1000) !== secondsBefore) {
      this.events.emit({ type: 'ClockSecond', remainingMs: c.remainingMs });
    }

    if (c.stage === 'normal' && c.remainingMs <= warningMs(s)) {
      c.stage = 'warning';
      this.events.emit({ type: 'TimerWarning', stage: 'warning', remainingMs: c.remainingMs });
    }
    if (c.stage === 'warning' && c.remainingMs <= liquidationMs(s)) {
      c.stage = 'liquidation';
      this.events.emit({ type: 'TimerWarning', stage: 'liquidation', remainingMs: c.remainingMs });
    }
    if (c.stage === 'liquidation') this.stepCollapse();

    if (c.remainingMs <= 0 && s.mode === 'explore') {
      c.stage = 'expired';
      this.events.emit({ type: 'TimerExpired' });
      // The floor is gone and so is everyone still on it.
      for (const a of livingParty(s)) {
        if (this.claimInsurance(a)) return;
        this.kill(a, 'floor collapse', null, 'collapse');
      }
    }
  }

  /**
   * Liquidation: the floor falls away from the far ends toward the stairwells.
   * The fall line moves at a steady pace and reaches the stairwells as the
   * timer hits zero.
   */
  private stepCollapse(): void {
    const s = this.state;
    const f = s.floor;
    const limit = Math.floor((f.collapseMax * s.clock.remainingMs) / liquidationMs(s));
    if (limit >= f.collapseLimit) return;
    f.collapseLimit = limit;

    let count = 0;
    for (let i = 0; i < f.tiles.length; i++) {
      const d = f.collapseDist[i]!;
      if (d === NEVER_COLLAPSES || d <= limit) continue;
      if (f.tiles[i] === Tile.Collapsed) continue;
      f.tiles[i] = Tile.Collapsed;
      delete f.locks[i];
      count++;
    }
    if (count === 0) return;

    f.pickups = f.pickups.filter((p) => f.tiles[p.pos.y * f.width + p.pos.x] !== Tile.Collapsed);
    this.events.emit({ type: 'TilesCollapsed', count });
    for (const a of Object.values(s.actors)) {
      if (a.hp > 0 && tileAt(f, a.pos.x, a.pos.y) === Tile.Collapsed) {
        // A payout moves the party to the next floor; this one no longer matters.
        if (this.claimInsurance(a)) return;
        this.kill(a, 'went down with the floor', null, 'collapse');
      }
    }
    refreshFov(s);
  }

  /**
   * Understudy's Mask: somebody else dies this death. The nearest mob and the
   * crawler swap places, the mob dies, and the mask is used up. It cannot help
   * when the floor itself is what is killing you.
   */
  private understudy(a: Actor, cause: string, via: string): boolean {
    const s = this.state;
    if (a.kind !== 'crawler' || via === 'collapse') return false;
    const mask = sigItem(a, 'understudy');
    if (!mask) return false;
    const mobs = livingMobs(s).sort((m, n) => chebyshev(m.pos, a.pos) - chebyshev(n.pos, a.pos));
    const stand = mobs[0];
    if (!stand) return false;
    for (const slot of EQUIP_SLOTS) if (a.equipment[slot] === mask) delete a.equipment[slot];
    recompute(a);
    a.hp = Math.max(1, Math.round(a.hpMax * 0.25));
    const mine = { ...a.pos };
    a.pos = { ...stand.pos };
    stand.pos = mine;
    this.events.emit({
      type: 'SignatureTriggered',
      actorId: a.id,
      sig: 'understudy',
      text: `The Understudy's Mask slips. ${TheName(stand.name)} dies in ${a.name}'s place, and the mask crumbles.`,
    });
    stand.hp = 0;
    this.kill(stand, cause, a, 'understudy');
    refreshFov(s);
    this.updateSafe();
    return true;
  }

  /** Something has run out of hit points (or floor). Callers make sure it only dies once. */
  kill(a: Actor, cause: string, killer: Actor | null, via = 'other'): void {
    const s = this.state;
    if (this.understudy(a, cause, via)) return;
    a.hp = 0;
    if (a.companion) {
      // A companion is knocked out, not killed. A stray that got in the way of something is just gone.
      if (isParty(s, a)) companionDown(this, a, cause);
      else delete s.actors[a.id];
      onActorKilled(this, a);
      return;
    }
    a.moveIntent = null;
    a.queuedStep = null;
    a.path = null;
    a.telegraph = null;

    if (a.kind === 'crawler') {
      s.stats.causeOfDeath = cause;
      this.events.emit({ type: 'CrawlerDied', actorId: a.id, name: a.name, cause });
      // The companion does not carry the show by itself.
      if (!livingParty(s).some((p) => p.controllable)) {
        s.mode = 'dead';
        s.combat = null;
        s.inSafeRoom = false;
        s.clock.pausedBy = s.clock.pausedBy.filter((r) => r !== COMBAT_PAUSE_REASON && r !== SAFE_PAUSE_REASON);
        this.summarize(false);
        return;
      }
      onActorKilled(this, a);
      return;
    }

    delete s.actors[a.id];
    const statuses = a.statuses.map((st) => st.id);
    // Anything that dies in a fight counts, including what its own side flattened.
    const earned = s.combat !== null || (killer !== null && isParty(s, killer));
    const xp = earned ? a.xpValue : 0;
    // The party gets the credit for anything it did not watch another mob do.
    const byParty = earned && (killer === null || isParty(s, killer));
    if (earned) s.stats.kills++;
    this.events.emit({
      type: 'MobKilled',
      actorId: a.id,
      defId: a.defId,
      name: a.name,
      role: a.role,
      elite: a.boss ? undefined : a.elite,
      boss: a.boss,
      bossId: a.bossId,
      killerId: killer?.id ?? null,
      byParty,
      via,
      statuses,
      xp,
      at: { ...a.pos },
    });
    if (a.rival) onRivalKilled(this, a, killer);
    if (byParty) companionKill(this, killer);
    segmentKill(this, a.id, byParty);
    // Anything a boss shouted for turned up with empty pockets.
    if (earned && !a.fight['summoned']) {
      this.dropLoot(a);
      // Whatever it was made of, some of it is still useful.
      const scrap = (a.boss ? 8 : (a.role === 'bruiser' ? 3 : 1) * (a.elite ? 2 : 1)) + Math.floor((s.floor.depth - 1) / 2);
      s.party.scrap += scrap;
      this.events.emit({ type: 'ScrapGained', amount: scrap, reason: 'salvage' });
    }
    payBounty(this, a, byParty);
    if (byParty && killer && hasSig(killer, 'overtime')) this.adjustClock(5000, 'Overtime Watch');
    if (byParty && killer && isParty(s, killer) && killer.hp > 0) creditKill(this, killer);
    if (xp > 0) awardXp(this, xp);
    onActorKilled(this, a);
    if ((mutator(s)?.explode || a.elite === 'volatile') && via !== 'collapse' && cause !== 'developer') this.burst(a, killer);
  }

  /** Volatile Cast: whatever just died goes off, and takes a bite out of everything next to it. */
  private burst(dead: Actor, killer: Actor | null): void {
    const s = this.state;
    const damage = 5 + 2 * s.floor.depth;
    const near = Object.values(s.actors).filter((v) => v.hp > 0 && chebyshev(v.pos, dead.pos) <= 1);
    for (const v of near) {
      if (v.hp <= 0 || s.mode === 'dead') continue;
      hurt(this, v, damage, 'fire', `${theName(dead.name)} exploding`, `an exploding ${dead.name.replace(/^The /, '')}`, killer, 'burst');
    }
  }

  /** Now and then a dead mob leaves something behind. The big ones more often, and better. */
  private dropLoot(mob: Actor): void {
    const s = this.state;
    const f = s.floor;
    if (tileAt(f, mob.pos.x, mob.pos.y) === Tile.Collapsed) return;
    const rng = new Rng(s.rng.loot);
    const big = mob.role === 'bruiser' || !!mob.elite || !!mob.boss;
    // Overbooked: more of them, and they carry more.
    // Loot Goblin goes through their pockets while they are still warm.
    const goblin = livingParty(s).some((p) => hasPerk(p, 'loot_goblin')) ? 2 : 1;
    const roll = rng.float() / ((mutator(s)?.drops ?? 1) * goblin);
    let item: ItemInstance | null = null;
    if (roll < (big ? 0.3 : 0.05)) item = rollFloorGear(rng, s.nextItemUid++, f.depth, big);
    else if (roll < (big ? 0.6 : 0.16)) item = rollConsumable(rng, s.nextItemUid++, 'stock', f.depth);
    if (!item) return;
    const id = f.pickups.reduce((max, p) => Math.max(max, p.id), 0) + 1;
    f.pickups.push({ id, pos: { ...mob.pos }, kind: 'item', item });
    this.events.emit({ type: 'LootDropped', item, at: { ...mob.pos } });
  }

  /** Clearing a floor is worth experience by itself. */
  private floorXp(): void {
    const amount = FLOOR_XP * this.state.floor.depth;
    this.events.emit({ type: 'XpGained', amount, reason: 'clearing the floor' });
    awardXp(this, amount);
  }

  /** Walking into a room for the first time is worth a little experience. */
  private noteRoom(x: number, y: number): void {
    const s = this.state;
    const room = s.floor.rooms.find((r) => !r.seen && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    if (!room) return;
    room.seen = true;
    if (room.kind !== 'entry') awardXp(this, ROOM_XP * s.floor.depth);
  }

  /**
   * Try to pick a locked door next to an actor (docs/PRD.md section 5.5,
   * Lockpicking). A fumble costs time on the floor clock, nothing else.
   */
  private pickLock(actorId: string, x?: number, y?: number): void {
    const s = this.state;
    const a = s.actors[actorId];
    const f = s.floor;
    if (!a || !a.controllable || a.hp <= 0) return;
    const refuse = (reason: string) => this.events.emit({ type: 'ActionRefused', reason });
    if (s.mode !== 'explore') return void refuse('Not in the middle of a fight.');
    let at: Vec2 | null = null;
    if (x !== undefined && y !== undefined) {
      if (Math.abs(x - a.pos.x) + Math.abs(y - a.pos.y) === 1 && tileAt(f, x, y) === Tile.DoorLocked) at = { x, y };
    } else {
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const p = { x: a.pos.x + dx, y: a.pos.y + dy };
        if (inBounds(f, p.x, p.y) && tileAt(f, p.x, p.y) === Tile.DoorLocked) at = p;
      }
    }
    if (!at) return void refuse('There is no locked door right next to you.');
    const i = at.y * f.width + at.x;
    const keyId = f.locks[i];
    if (keyId !== undefined && s.party.keyRing.includes(keyId)) {
      this.openDoor(a, at.x, at.y);
      return;
    }
    let chance = lockChance(a);
    // Master Key: the first lock tried on each floor opens.
    if (!f.lockTried && hasTechnique(a, 'lockpicking', 2)) chance = 100;
    f.lockTried = true;
    const success = new Rng(s.rng.misc).float() * 100 < chance;
    trainSkill(s, a, 'lockpicking', success ? 8 : 4);
    if (success) {
      this.events.emit({ type: 'LockPicked', actorId: a.id, success: true, chance, at, lostMs: 0 });
      // No key was involved, so the door is not reported as unlocked with one.
      f.tiles[i] = Tile.DoorClosed;
      delete f.locks[i];
      this.openDoor(a, at.x, at.y);
      return;
    }
    const lostMs = LOCK_FUMBLE_MS * (hasTechnique(a, 'lockpicking', 1) ? 0.5 : 1);
    this.events.emit({ type: 'LockPicked', actorId: a.id, success: false, chance, at, lostMs });
    this.adjustClock(-lostMs, 'a fumbled lock');
  }
}
