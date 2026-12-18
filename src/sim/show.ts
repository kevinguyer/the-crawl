import { ABILITIES } from '../content/abilities';
import { itemDef } from '../content/items';
import { mutatorDef, type MutatorDef } from '../content/mutators';
import { REQUESTS, requestDef, type ShowContext } from '../content/requests';
import { sponsorDef } from '../content/sponsors';
import type { GameEvent } from '../core/events';
import { Rng } from '../core/rng';
import {
  BREACH_FOLLOWER_LOSS,
  DROP_INS_PER_FLOOR,
  FAN_STEP,
  FAN_THRESHOLDS,
  FOLLOW_SHARE,
  HYPE_DECAY,
  HYPE_MAX,
  HYPE_PER,
  IDLE_GRACE_MS,
  IDLE_LOSS,
  SAFE_GRACE_MS,
  SAFE_LOSS,
  STALE_AFTER,
  START_VIEWERS,
  TIMER_LIQUIDATION_MS,
  TIMER_WARNING_MS,
  VIEWER_DEPTH_SCALING,
} from '../core/rules';
import { Tile } from '../core/tiles';
import { EQUIP_SLOTS, TIERS, leaderOf, tileAt, type Actor, type GameState, type ItemInstance, type ShowState, type Tier } from '../core/types';
import { awardBox } from './boxes';
import type { Host } from './combat';
import { trainSkill } from './build';
import { recompute } from './gear';
import { tele } from './telemetry';
import { hasPerk, hasTechnique, isClass, isSpecies, viewerBonus } from './traits';

/**
 * The show (docs/PRD.md section 5.11): who is watching, how many of them
 * stay, what the fans ask for and what a sponsor expects.
 *
 * Like the achievement engine, this watches every game event and only ever
 * changes state while doing so. Anything that needs announcing (a Fan Box, a
 * broken sponsor clause) is queued as a notice and goes out once the current
 * step has finished, so it is reported after the thing that caused it.
 *
 * Tallies (state.show.counters). Keys starting "floor:", "fight:" and "turn:"
 * are wiped at the start of each floor, fight and party turn.
 *   floor:kills floor:fights floor:boxes floor:achievements floor:damageTaken floor:thrown
 *   fight:enemies fight:kills fight:damageTaken
 *   turn:kills
 */

export function newShow(): ShowState {
  return {
    hype: 1,
    followerCarry: 0,
    baseline: START_VIEWERS,
    peakViewers: START_VIEWERS,
    fanBoxes: 0,
    request: null,
    requestsMade: [],
    mutator: null,
    counters: {},
    streak: { via: '', count: 0 },
    idleMs: 0,
    safeMs: 0,
    secondMs: 0,
    delta: 0,
    reason: '',
    best: 0,
    notices: [],
    finePrintOwed: false,
  };
}

/** The audience-voted rule in force on this floor, if any. */
export function mutator(s: GameState): MutatorDef | undefined {
  return mutatorDef(s.show.mutator);
}

/** How much time is left when the floor starts to fall. */
export function liquidationMs(s: GameState): number {
  return mutator(s)?.liquidationMs ?? TIMER_LIQUIDATION_MS;
}

/** The warning comes at 3:00, or a minute before the floor starts to fall if that is sooner. */
export function warningMs(s: GameState): number {
  return Math.max(TIMER_WARNING_MS, liquidationMs(s) + 60_000);
}

export function viewerScale(s: GameState): number {
  return (1 + VIEWER_DEPTH_SCALING * (s.floor.depth - 1)) * (mutator(s)?.viewers ?? 1);
}

/** The follower count that pays the next Fan Box. */
export function nextFanThreshold(paid: number): number {
  if (paid < FAN_THRESHOLDS.length) return FAN_THRESHOLDS[paid]!;
  return FAN_THRESHOLDS[FAN_THRESHOLDS.length - 1]! + (paid - FAN_THRESHOLDS.length + 1) * FAN_STEP;
}

const FAN_TIERS: Tier[] = ['stock', 'stock', 'select', 'select', 'prime', 'prime', 'prime', 'marquee'];

function fanTier(paid: number): Tier {
  return FAN_TIERS[Math.min(paid, FAN_TIERS.length - 1)]!;
}

/** The tier of the box a fan request pays, by floor. */
export function requestTier(depth: number): Tier {
  return depth >= 4 ? 'prime' : depth >= 2 ? 'select' : 'stock';
}

/** Queue a Fan Box for every follower milestone passed and not yet paid. */
export function checkFanBoxes(s: GameState): void {
  const show = s.show;
  for (let guard = 0; guard < 20 && s.party.followers >= nextFanThreshold(show.fanBoxes); guard++) {
    const at = nextFanThreshold(show.fanBoxes);
    show.notices.push({ type: 'fanBox', tier: fanTier(show.fanBoxes), reason: `${at.toLocaleString('en-US')} followers` });
    show.fanBoxes++;
  }
}

function note(show: ShowState, amount: number, reason: string): void {
  show.delta += amount;
  if (Math.abs(amount) >= show.best) {
    show.best = Math.abs(amount);
    show.reason = reason;
  }
}

/**
 * Spectacle: viewers arrive. `base` is before hype, depth and the floor's
 * mutator. A share of them follow on the spot, and the hype builds.
 */
export function gainViewers(s: GameState, base: number, reason: string): number {
  if (base <= 0) return 0;
  const show = s.show;
  const me = leaderOf(s);
  // Swagger, Showmanship and anything else the crawler brings to the camera.
  let scale = show.hype * viewerScale(s) * (1 + viewerBonus(me) / 100);
  // Rubbernecker: nobody slows down for a safe driver.
  if (hasPerk(me, 'rubbernecker') && me.hp > 0 && me.hp < me.hpMax * 0.25) scale *= 3;
  // Stage Lights: it all counts double under them.
  if (tileAt(s.floor, me.pos.x, me.pos.y) === Tile.Stage) scale *= 2;
  const amount = Math.max(1, Math.round(base * scale));
  tele(s, 'viewersGained', amount);
  trainSkill(s, me, 'showmanship', base >= 40 ? 2 : 1);
  s.party.viewers += amount;
  show.peakViewers = Math.max(show.peakViewers, s.party.viewers);
  note(show, amount, reason);
  show.followerCarry += amount * FOLLOW_SHARE;
  const whole = Math.floor(show.followerCarry);
  if (whole > 0) {
    show.followerCarry -= whole;
    s.party.followers += whole;
    checkFanBoxes(s);
  }
  show.hype = Math.min(hypeMax(me), show.hype + base / HYPE_PER);
  return amount;
}

/** How high hype can build. Headliner raises the ceiling. */
export function hypeMax(a: Actor): number {
  return HYPE_MAX + (hasTechnique(a, 'showmanship', 2) ? 0.5 : 0);
}

/** How fast hype fades, per second. */
export function hypeDecay(a: Actor): number {
  return HYPE_DECAY * (hasPerk(a, 'slow_burn') ? 0.5 : 1) * (hasTechnique(a, 'showmanship', 1) ? 0.75 : 1);
}

/** Boring television: a share of the audience leaves. Never below half of what the floor started with. */
export function loseViewers(s: GameState, share: number, reason: string): number {
  const floor = Math.round(s.show.baseline * 0.5);
  const amount = Math.min(Math.max(0, s.party.viewers - floor), Math.max(1, Math.round(s.party.viewers * share)));
  if (amount <= 0) return 0;
  s.party.viewers -= amount;
  note(s.show, -amount, reason);
  return amount;
}

/** Start-of-floor numbers: followers come back, and a few strangers drop in. */
export function resetForFloor(s: GameState, depth: number): void {
  const show = s.show;
  s.party.viewers = depth <= 1 && s.party.followers === 0 ? START_VIEWERS : s.party.followers + DROP_INS_PER_FLOOR * depth;
  show.baseline = s.party.viewers;
  show.peakViewers = Math.max(show.peakViewers, s.party.viewers);
  // Some of the excitement carries over. Not all of it.
  show.hype = 1 + (show.hype - 1) * 0.5;
  show.streak = { via: '', count: 0 };
  show.idleMs = 0;
  show.safeMs = 0;
  show.secondMs = 0;
}

function wipe(counters: Record<string, number>, prefix: string): void {
  for (const key of Object.keys(counters)) if (key.startsWith(prefix)) delete counters[key];
}

/** Abilities whose kills a Stunt Coordinator counts as stunts: anything that goes bang or throws somebody. */
const ABILITIES_THAT_THROW = new Set(ABILITIES.filter((d) => (d.radius ?? 0) > 0 || d.effects.some((e) => e.type === 'push')).map((d) => d.id));

const KILL_BASE: Record<string, number> = { fodder: 12, skirmisher: 20, ranged: 20, bruiser: 50, caster: 30, ambusher: 25, boss: 150 };
/** What an elite is worth on top, and what a floor boss is worth in place of the usual. */
const ELITE_BONUS = 40;
const FLOOR_BOSS_BASE = 400;
const ACHIEVEMENT_BASE: Record<Tier, number> = { scrap: 30, stock: 45, select: 70, prime: 110, marquee: 170, apex: 260 };
const SLOW_DEATHS = ['bleed', 'burning', 'poisoned'];
const CHEATED_DEATH = ['understudy', 'golden_parachute', 'collapse_insurance'];

function context(s: GameState): ShowContext {
  const leader = leaderOf(s);
  return {
    s,
    leader,
    n: (key) => s.show.counters[key] ?? 0,
    mine: (id) => id !== null && s.party.members.includes(id),
    attackKind: (id) => leader.attacks.find((a) => a.id === id)?.kind ?? null,
  };
}

/** How a kill plays to the audience: the multiplier, and what to call it. */
function killStyle(s: GameState, e: Extract<GameEvent, { type: 'MobKilled' }>, leader: Actor): [number, string] {
  let mult = 1;
  let label = 'a kill';
  const style = (m: number, name: string) => {
    mult *= m;
    label = name;
  };
  if (s.combat?.ambush && s.combat.round === 1) style(1.5, 'a sucker punch');
  if (e.via === 'item') style(1.5, 'explosives');
  if (e.byParty) {
    // Practical Effects, Upstaging and a Catchphrase: classes and species with their own ideas about a good kill.
    const staged = e.via === 'item' || ABILITIES_THAT_THROW.has(e.via);
    if (staged && isClass(leader, 'stunt_coordinator')) style(1.5, 'a stunt');
    if (s.combat?.ambush && s.combat.round === 1 && isClass(leader, 'scene_stealer')) style(2, 'stealing the scene');
    if ((s.show.counters['fight:kills'] ?? 0) <= 1 && s.combat && isSpecies(leader, 'mouthpiece')) style(2, 'a catchphrase');
  }
  if (SLOW_DEATHS.includes(e.via)) style(1.5, 'a slow death');
  if (e.via === 'burst') style(1.5, 'a chain reaction');
  if (!e.byParty) style(2, 'a workplace accident');
  if (leader.hp > 0 && leader.hp <= leader.hpMax * 0.25) style(1.5, 'a kill at death\'s door');
  const inTurn = s.show.counters['turn:kills'] ?? 0;
  if (inTurn >= 2) style(1 + 0.5 * (inTurn - 1), 'a multi-kill');
  return [mult, label];
}

/** Pick what the fans ask for on a new floor. Most floors, they ask for something. */
function newRequest(s: GameState): void {
  const show = s.show;
  const rng = new Rng(s.rng.show);
  if (!rng.chance(0.8)) return;
  const depth = s.floor.depth;
  const pool = REQUESTS.filter((r) => !show.requestsMade.includes(r.id) && depth >= (r.minDepth ?? 1));
  if (pool.length === 0) return;
  const def = rng.pick(pool);
  show.request = { id: def.id, progress: 0 };
  show.requestsMade.push(def.id);
  show.notices.push({ type: 'newRequest' });
}

/** Feed one event to the show. State changes only: anything to announce is queued in state.show.notices. */
export function trackShow(s: GameState, e: GameEvent): void {
  switch (e.type) {
    case 'StateLoaded':
    case 'StateChanged':
    case 'NarratorSpoke':
    case 'ViewersChanged':
    case 'AudienceBored':
    case 'ClockSecond':
    case 'ClockPauseChanged':
      return;
    default:
      break;
  }
  const show = s.show;
  const c = show.counters;
  const add = (key: string, by = 1) => (c[key] = (c[key] ?? 0) + by);
  const ctx = context(s);
  const me = ctx.leader;
  const active = () => {
    show.idleMs = 0;
  };

  switch (e.type) {
    case 'RunStarted':
      break;
    case 'FloorEntered': {
      wipe(c, 'floor:');
      wipe(c, 'fight:');
      wipe(c, 'turn:');
      // Whatever the fans wanted on the last floor, it is too late now.
      if (show.request) {
        show.notices.push({ type: 'requestFailed', id: show.request.id, why: 'the floor is gone' });
        show.request = null;
      }
      newRequest(s);
      break;
    }
    case 'ActorMoved':
      if (ctx.mine(e.actorId)) active();
      break;
    case 'DoorOpened':
      active();
      break;
    case 'SafeRoomEntered':
      show.safeMs = 0;
      active();
      break;
    case 'CombatStarted':
      wipe(c, 'fight:');
      wipe(c, 'turn:');
      c['fight:enemies'] = e.enemies.length;
      add('floor:fights');
      active();
      if (e.enemies.length >= 4) gainViewers(s, 25, 'being outnumbered');
      break;
    case 'ReinforcementsArrived':
      add('fight:enemies', e.names.length);
      break;
    case 'TurnStarted':
      if (e.party) wipe(c, 'turn:');
      break;
    case 'AttackHit':
      if (e.targetIsParty) {
        add('fight:damageTaken', e.damage);
        add('floor:damageTaken', e.damage);
        if (!e.killed && e.damage >= me.hpMax * 0.25) gainViewers(s, 15, 'a big hit');
      }
      break;
    case 'ActorDamaged':
      if (!e.targetIsParty) break;
      add('fight:damageTaken', e.amount);
      add('floor:damageTaken', e.amount);
      if (e.kind === 'item' && ctx.mine(e.byId)) gainViewers(s, 30, 'blowing yourself up');
      break;
    case 'TelegraphResolved':
      if (e.hits === 0) gainViewers(s, 10, 'a dodge');
      break;
    case 'MobKilled': {
      if (e.xp <= 0) break;
      if (e.byParty) {
        add('floor:kills');
        add('fight:kills');
        add('turn:kills');
      }
      const [mult, label] = killStyle(s, e, me);
      // The same trick, again and again, stops being a trick.
      let stale = 1;
      if (e.byParty) {
        if (e.via === show.streak.via) show.streak.count++;
        else show.streak = { via: e.via, count: 1 };
        const over = show.streak.count - STALE_AFTER;
        if (over >= 0) {
          stale = Math.max(0.4, 0.8 - over * 0.2);
          if (over === 0) {
            const attack = me.attacks.find((a) => a.id === e.via);
            show.notices.push({ type: 'bored', why: 'stale', detail: attack?.name ?? 'that' });
          }
        }
      }
      const base = e.boss === 'floor' ? FLOOR_BOSS_BASE : (KILL_BASE[e.role ?? 'fodder'] ?? 12) + (e.elite ? ELITE_BONUS : 0);
      gainViewers(s, base * mult * stale, e.boss ? 'a boss going down' : e.elite ? `${label}, and an elite` : label);
      break;
    }
    case 'CombatEnded':
      if (e.outcome === 'victory' && (c['fight:kills'] ?? 0) > 0) {
        if (me.hp > 0 && me.hp <= me.hpMax * 0.25) gainViewers(s, 60, 'a close call');
        else if ((c['fight:damageTaken'] ?? 0) === 0 && (c['fight:enemies'] ?? 0) >= 2) gainViewers(s, 30, 'a flawless fight');
      } else if (e.outcome === 'fled') loseViewers(s, 0.06, 'running away');
      else if (e.outcome === 'safe') loseViewers(s, 0.03, 'hiding in a safe room');
      break;
    case 'AchievementEarned':
      add('floor:achievements');
      gainViewers(s, ACHIEVEMENT_BASE[e.tier], 'an achievement');
      break;
    case 'BoxAwarded':
      add('floor:boxes');
      break;
    case 'LevelUp':
      gainViewers(s, 25, 'a level up');
      break;
    case 'SignatureTriggered':
      if (CHEATED_DEATH.includes(e.sig)) gainViewers(s, 120, 'cheating death');
      if (e.sig === 'applause') gainViewers(s, 40 * (e.count ?? 1), 'the Applause Sign');
      break;
    case 'BoxOpened':
      gainViewers(s, TIERS.indexOf(e.box.tier) >= TIERS.indexOf('prime') ? 30 : 8, 'an unboxing');
      break;
    case 'TimerWarning':
      if (e.stage === 'liquidation') gainViewers(s, 40, 'the floor falling in');
      break;
    case 'StairwellPlaced':
      gainViewers(s, 80, 'a pocket stairwell');
      break;
    case 'ItemUsed':
      active();
      if (e.at) add('floor:thrown');
      break;
    case 'AbilityUsed':
      active();
      add('floor:abilities');
      // The first time anybody sees a trick, it is a trick.
      if (!c[`seen:${e.id}`]) {
        c[`seen:${e.id}`] = 1;
        gainViewers(s, e.kind === 'spell' ? 20 : 15, e.kind === 'spell' ? 'a new spell' : 'a new trick');
      }
      break;
    case 'TurnEnded': {
      // Milking It: you could finish it. You look at the camera instead.
      const who = s.actors[e.actorId];
      if (!who || !ctx.mine(e.actorId) || !hasPerk(who, 'milking_it') || who.ap < 3) break;
      const close = Object.values(s.actors).some((m) => m.faction === 'dungeon' && m.hp > 0 && Math.max(Math.abs(m.pos.x - who.pos.x), Math.abs(m.pos.y - who.pos.y)) <= 1);
      if (close) gainViewers(s, 20, 'milking it');
      break;
    }
    case 'SpeciesChosen':
    case 'ClassChosen':
      gainViewers(s, 100, 'the Rebrand');
      break;
    case 'FloorCleared': {
      const total = s.clock.totalMs;
      if (e.remainingMs <= 10_000) gainViewers(s, 150, 'cutting it fine');
      else if (total > 0 && e.remainingMs / total > 0.7 && (c['floor:kills'] ?? 0) === 0) loseViewers(s, 0.2, 'skipping the episode');
      break;
    }
    case 'FanRequestDone':
      gainViewers(s, 100, 'giving the fans what they asked for');
      break;
    case 'SponsorSigned':
      gainViewers(s, 60, 'selling out');
      break;
    case 'CrawlerDied':
      gainViewers(s, 200, 'dying on air');
      break;
    default:
      break;
  }

  // What the fans asked for.
  if (show.request) {
    const def = requestDef(show.request.id);
    if (!def) show.request = null;
    else {
      show.request.progress += def.on(e, ctx);
      if (show.request.progress >= (def.goal ?? 1)) {
        show.notices.push({ type: 'requestDone', id: def.id });
        show.request = null;
      }
    }
  }

  // What the sponsor wants, and what it will not stand for.
  const deal = s.party.sponsor;
  const sponsor = sponsorDef(deal?.id);
  if (deal && sponsor && !show.notices.some((n) => n.type === 'sponsorBreach')) {
    const why = sponsor.clause.broken(e, ctx);
    if (why) show.notices.push({ type: 'sponsorBreach', why });
    else {
      deal.progress += sponsor.want.on(e, ctx);
      while (deal.progress >= sponsor.want.goal) {
        deal.progress -= sponsor.want.goal;
        show.notices.push({ type: 'sponsorBox' });
      }
    }
  }
}

/** Take back the gear a sponsor handed over. Consumables it gave are yours to keep. */
export function repossess(host: Host, sponsorId: string, by: string): ItemInstance[] {
  const s = host.state;
  const taken: ItemInstance[] = [];
  for (const id of s.party.members) {
    const a = s.actors[id]!;
    const theirs = (item: ItemInstance | undefined): item is ItemInstance => {
      if (!item) return false;
      const def = itemDef(item.defId);
      return def.sponsor === sponsorId && def.kind !== 'consumable';
    };
    for (const slot of EQUIP_SLOTS) {
      const item = a.equipment[slot];
      if (theirs(item)) {
        delete a.equipment[slot];
        taken.push(item);
      }
    }
    for (const item of a.inventory.filter(theirs)) taken.push(item);
    a.inventory = a.inventory.filter((item) => !theirs(item));
    recompute(a);
  }
  for (const item of taken) host.events.emit({ type: 'ItemRepossessed', item, by });
  return taken;
}

/** Announce everything queued. Returns true if anything was. */
export function flushShow(host: Host): boolean {
  const s = host.state;
  const show = s.show;
  let did = false;

  for (let guard = 0; guard < 50; guard++) {
    const notice = show.notices.shift();
    if (!notice) break;
    did = true;
    switch (notice.type) {
      case 'fanBox': {
        awardBox(host, 'fan', notice.tier, notice.reason);
        if (hasPerk(leaderOf(s), 'tipping_culture')) {
          // Tipping Culture: the screen swivels round.
          const tip = 30 * s.floor.depth;
          s.party.credits += tip;
          host.events.emit({ type: 'BuildNote', actorId: s.party.leader, text: `Tipping Culture: the fans add ${tip} credits.`, tone: 'good' });
        }
        break;
      }
      case 'newRequest': {
        const def = requestDef(show.request?.id);
        if (def) host.events.emit({ type: 'FanRequestMade', id: def.id, fan: def.fan, text: def.text });
        break;
      }
      case 'requestDone': {
        const def = requestDef(notice.id);
        if (!def) break;
        host.events.emit({ type: 'FanRequestDone', id: def.id, fan: def.fan, text: def.text });
        awardBox(host, 'fan', requestTier(s.floor.depth), `a request from ${def.fan}`);
        break;
      }
      case 'requestFailed': {
        const def = requestDef(notice.id);
        if (def) host.events.emit({ type: 'FanRequestFailed', id: def.id, fan: def.fan, text: def.text, why: notice.why });
        break;
      }
      case 'sponsorBox': {
        const deal = s.party.sponsor;
        const sponsor = sponsorDef(deal?.id);
        if (!deal || !sponsor) break;
        awardBox(host, 'sponsor', deal.tier, sponsor.name, { sponsorId: sponsor.id, nth: deal.boxes });
        deal.boxes++;
        break;
      }
      case 'sponsorBreach': {
        const deal = s.party.sponsor;
        const sponsor = sponsorDef(deal?.id);
        if (!deal || !sponsor) break;
        s.party.sponsor = null;
        const lost = Math.round(s.party.followers * BREACH_FOLLOWER_LOSS);
        s.party.followers -= lost;
        loseViewers(s, 0.1, 'a sponsor walking out');
        host.events.emit({ type: 'SponsorLost', id: sponsor.id, name: sponsor.name, reason: 'breach', why: notice.why, followersLost: lost });
        repossess(host, sponsor.id, sponsor.name);
        break;
      }
      case 'bored':
        host.events.emit({ type: 'AudienceBored', why: notice.why, detail: notice.detail });
        break;
    }
  }

  if (show.delta !== 0) {
    did = true;
    const delta = show.delta;
    const reason = show.reason;
    show.delta = 0;
    show.best = 0;
    show.reason = '';
    host.events.emit({ type: 'ViewersChanged', delta, reason, viewers: s.party.viewers });
  }
  return did;
}

/** Time passing while exploring: hype fades, and an audience with nothing to watch drifts off. */
export function stepShow(s: GameState, dtMs: number): void {
  const show = s.show;
  if (s.inSafeRoom) show.safeMs += dtMs;
  else if (s.clock.pausedBy.length === 0) show.idleMs += dtMs;

  show.secondMs += dtMs;
  while (show.secondMs >= 1000) {
    show.secondMs -= 1000;
    show.hype = Math.max(1, show.hype - hypeDecay(leaderOf(s)));
    if (s.inSafeRoom) {
      if (show.safeMs < SAFE_GRACE_MS) continue;
      if (show.safeMs - SAFE_GRACE_MS < 1000) show.notices.push({ type: 'bored', why: 'safe', detail: '' });
      loseViewers(s, SAFE_LOSS, 'hiding in a safe room');
    } else if (show.idleMs >= IDLE_GRACE_MS && s.clock.pausedBy.length === 0) {
      if (show.idleMs - IDLE_GRACE_MS < 1000) show.notices.push({ type: 'bored', why: 'idle', detail: '' });
      loseViewers(s, IDLE_LOSS, 'dead air');
    }
  }
}
