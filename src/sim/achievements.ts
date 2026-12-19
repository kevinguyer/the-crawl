import { ACHIEVEMENTS, achievementDef, type AchievementContext } from '../content/achievements';
import type { EventBus, GameEvent } from '../core/events';
import { mutatorDef } from '../content/mutators';
import { Tile } from '../core/tiles';
import { leaderOf, tileAt, type GameState } from '../core/types';
import { awardBox } from './boxes';

export { awardBox } from './boxes';

/**
 * The achievement engine (docs/PRD.md section 5.10). It watches every game
 * event, keeps the tallies the triggers read, and queues anything earned. The
 * Game announces what is queued once the current step has finished, so that an
 * achievement is reported after the thing that earned it.
 *
 * Tallies (state.achievements.counters). Keys starting "floor:", "fight:" and
 * "turn:" are wiped at the start of each floor, fight and party turn.
 *   run:kills run:punchKills run:missStreak run:fled run:doors run:sneakSteps
 *   run:slamsDodged run:slamsEaten run:fullGuard run:consumables run:idleSec
 *   floor:kills floor:fights floor:selfBlast
 *   fight:enemies fight:damageTaken fight:kills
 *   turn:kills turn:blastKills
 *   run:windowShop run:spent run:sold run:bench run:requests run:sponsorBoxes
 *   run:bosses run:elites run:vents floor:breaches floor:litKills
 *   run:rivalKills run:rivalBuys run:petDowns
 */

interface Subject {
  state: GameState;
  readonly events: EventBus;
}

function wipe(counters: Record<string, number>, prefix: string): void {
  for (const key of Object.keys(counters)) if (key.startsWith(prefix)) delete counters[key];
}

function track(s: GameState, e: GameEvent): void {
  const c = s.achievements.counters;
  const add = (key: string, by = 1) => (c[key] = (c[key] ?? 0) + by);
  const mine = (id: string | null) => id !== null && s.party.members.includes(id);
  switch (e.type) {
    case 'FloorEntered':
      wipe(c, 'floor:');
      c['run:idleSec'] = 0;
      break;
    case 'CombatStarted':
      wipe(c, 'fight:');
      wipe(c, 'turn:');
      c['fight:enemies'] = e.enemies.length;
      add('floor:fights');
      c['run:idleSec'] = 0;
      break;
    case 'ReinforcementsArrived':
      add('fight:enemies', e.names.length);
      break;
    case 'TurnStarted':
      if (e.party) wipe(c, 'turn:');
      break;
    case 'TurnEnded': {
      const a = s.actors[e.actorId];
      if (a && mine(e.actorId) && a.ap >= a.apMax) add('run:fullGuard');
      break;
    }
    case 'AttackHit':
      if (mine(e.attackerId)) c['run:missStreak'] = 0;
      if (e.targetIsParty) add('fight:damageTaken', e.damage);
      break;
    case 'AttackMissed':
      if (mine(e.attackerId)) add('run:missStreak');
      break;
    case 'ActorDamaged':
      if (!e.targetIsParty) break;
      add('fight:damageTaken', e.amount);
      if (e.kind === 'area') add('run:slamsEaten');
      if (e.kind === 'item' && mine(e.byId)) add('floor:selfBlast');
      break;
    case 'TelegraphResolved':
      if (e.hits === 0) add('run:slamsDodged');
      break;
    case 'MobKilled':
      if (!e.byParty) break;
      add('run:kills');
      add('floor:kills');
      add('fight:kills');
      add('turn:kills');
      if (e.via === 'punch') add('run:punchKills');
      if (e.via === 'burst' || e.via === 'item') add('turn:blastKills');
      if (e.elite && !e.boss) add('run:elites');
      {
        const dead = s.actors[e.actorId];
        if (dead && tileAt(s.floor, dead.pos.x, dead.pos.y) === Tile.Stage) add('floor:litKills');
      }
      break;
    case 'BossKilled':
      add('run:bosses');
      break;
    case 'RivalKilled':
      add('run:rivalKills');
      break;
    case 'RivalDeal':
      if (e.deal === 'buy') add('run:rivalBuys');
      break;
    case 'CompanionDown':
      add('run:petDowns');
      break;
    case 'ThemeEvent':
      if (e.what === 'valveVented' && e.count !== undefined) add('run:vents');
      else if (e.what === 'ruleBroken') add('floor:breaches');
      break;
    case 'SafeRoomLeft':
      if (e.windowShopped) add('run:windowShop');
      break;
    case 'ItemBought':
      add('run:spent', e.price);
      c['run:idleSec'] = 0;
      break;
    case 'ItemSold':
      add('run:sold');
      c['run:idleSec'] = 0;
      break;
    case 'ItemRefitted':
    case 'ItemTinkered':
      add('run:bench');
      break;
    case 'FanRequestDone':
      add('run:requests');
      break;
    case 'BoxAwarded':
      if (e.box.source === 'sponsor') add('run:sponsorBoxes');
      break;
    case 'CombatEnded':
      if (e.outcome === 'fled') add('run:fled');
      break;
    case 'DoorOpened':
      if (mine(e.actorId)) add('run:doors');
      break;
    case 'ActorMoved':
      if (!mine(e.actorId)) break;
      c['run:idleSec'] = 0;
      if (s.actors[e.actorId]?.sneaking) add('run:sneakSteps');
      break;
    case 'LockPicked':
      if (!e.success) add('run:lockFails');
      break;
    case 'ItemUsed':
      add('run:consumables');
      c['run:idleSec'] = 0;
      break;
    case 'ClockSecond':
      // Only time actually running counts as dead air: not fights, not safe rooms.
      if (s.mode === 'explore' && s.clock.pausedBy.length === 0) add('run:idleSec');
      break;
    default:
      break;
  }
}

/** Feed one event to the engine. Anything earned is queued in state.achievements.pending. */
export function trackAchievements(s: GameState, e: GameEvent): void {
  if (e.type === 'StateLoaded' || e.type === 'StateChanged' || e.type === 'NarratorSpoke') return;
  track(s, e);
  const ach = s.achievements;
  const ctx: AchievementContext = {
    s,
    leader: leaderOf(s),
    n: (key) => ach.counters[key] ?? 0,
    mine: (id) => id !== null && s.party.members.includes(id),
  };
  for (const def of ACHIEVEMENTS) {
    if (ach.earned.includes(def.id) || ach.pending.includes(def.id)) continue;
    if (def.on(e, ctx)) ach.pending.push(def.id);
  }
}

/**
 * Announce everything queued, and hand over the boxes. Earning one can earn
 * another, so this loops. Returns true if anything was announced.
 */
export function flushAchievements(host: Subject): boolean {
  let did = false;
  for (let guard = 0; guard < 50; guard++) {
    const ach = host.state.achievements;
    const id = ach.pending.shift();
    if (id === undefined) return did;
    const def = achievementDef(id);
    if (!def || ach.earned.includes(id)) continue;
    ach.earned.push(id);
    did = true;
    host.events.emit({ type: 'AchievementEarned', id: def.id, name: def.name, desc: def.desc, tier: def.tier });
    awardBox(host, 'crawler', def.tier, def.name);
    // Short Episode: less time, more prizes.
    if (mutatorDef(host.state.show.mutator)?.doubleBoxes) awardBox(host, 'crawler', def.tier, `${def.name} (bonus)`);
  }
  return did;
}

/** Dev console: hand out an achievement regardless of its trigger. */
export function grantAchievement(s: GameState, id: string): boolean {
  if (!achievementDef(id) || s.achievements.earned.includes(id) || s.achievements.pending.includes(id)) return false;
  s.achievements.pending.push(id);
  return true;
}
