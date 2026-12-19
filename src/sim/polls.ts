import { mobsForTheme } from '../content/mobs';
import { pollChoice, POLL_CHOICES, type PollChoiceDef, type PollKind } from '../content/polls';
import type { GameEvent } from '../core/events';
import { Rng } from '../core/rng';
import { leaderOf, type GameState, type PollState } from '../core/types';
import { awardBox } from './boxes';
import { refuse, type Host } from './combat';
import { nearFree } from './companion';
import { nudgePoints } from './intermission';
import { gainViewers, requestTier } from './show';
import { livingMobs } from './actors';

/**
 * The phone-in (docs/PRD.md section 5.18). A couple of times a floor the audience is asked what
 * should happen to the crawler: something kind, something cruel, or something to the clock. The
 * vote is open for thirty seconds of floor time. What the crawler does in those seconds moves it,
 * and their followers can lean on it once.
 */

/** No vote before this much of a floor has been played, and this long between votes. */
export const POLL_FIRST_MS: [number, number] = [50_000, 80_000];
export const POLL_GAP_MS: [number, number] = [90_000, 130_000];
export const POLL_OPEN_MS = 30_000;
export const POLLS_PER_FLOOR = 3;
/** Nothing is put to the vote with less than this left on the clock: the floor is doing the job already. */
const POLL_MIN_CLOCK_MS = 75_000;

/** Points a kill, a bored audience and a finished request move the vote. */
const SWAY_KILL = 7;
const SWAY_BORED = 10;
const SWAY_REQUEST = 12;

export const BLACKOUT_RADIUS = 3;
/** A mid-floor vote is closer run than the one between floors, and followers count for more in it. */
const POLL_LEAN_SCALE = 1.5;

/** The number on the ballot for a choice at this depth. */
export function pollNumber(id: string, depth: number): number {
  switch (id) {
    case 'tips': return 35 * depth;
    case 'overtime': return 45;
    case 'ambush': return depth >= 4 ? 3 : 2;
    case 'blackout': return 40;
    case 'rush': return 45;
    case 'fast_forward': return 30;
    default: return 0;
  }
}

export function pollPitch(def: PollChoiceDef, depth: number): string {
  return def.pitch.replace('{n}', String(pollNumber(def.id, depth)));
}

/** A new floor: no vote open, and the first one a little way off. */
export function resetPolls(s: GameState): void {
  const dice = Rng.fromSeed(s.runSeed, `poll-first:${s.floor.depth}`);
  s.poll = null;
  s.pollsRun = 0;
  s.pollInMs = dice.int(POLL_FIRST_MS[0], POLL_FIRST_MS[1]);
  s.blackoutMs = 0;
}

/** Shares of the vote as whole percentages that add up to 100. */
export function pollShares(poll: PollState): number[] {
  const total = poll.options.reduce((n, o) => n + o.points, 0) || 1;
  const raw = poll.options.map((o) => Math.floor((o.points / total) * 100));
  let left = 100 - raw.reduce((n, v) => n + v, 0);
  // Whatever rounding left over goes to the front-runner.
  const lead = pollLeader(poll);
  raw[lead] = raw[lead]! + left;
  left = 0;
  return raw;
}

/** Which option is in front. The earlier one wins a dead heat. */
export function pollLeader(poll: PollState): number {
  let best = 0;
  poll.options.forEach((o, i) => {
    if (o.points > poll.options[best]!.points) best = i;
  });
  return best;
}

function openPoll(host: Host): void {
  const s = host.state;
  const n = s.pollsRun ?? 0;
  const dice = Rng.fromSeed(s.runSeed, `poll:${s.floor.depth}:${n}`);
  const pick = (kind: PollKind) => {
    const pool = POLL_CHOICES.filter((c) => c.kind === kind && (c.id !== 'audit' || s.party.credits >= 50));
    return pool[dice.int(0, pool.length - 1)]!;
  };
  // A crowd that is enjoying itself is kinder. Not kind: kinder.
  const warm = Math.min(18, Math.round((s.show.hype - 1) * 12));
  const options = [
    { id: pick('gift').id, points: 26 + warm + dice.int(0, 14) },
    { id: pick('nasty').id, points: 34 + dice.int(0, 14) },
    { id: pick('clock').id, points: 30 + dice.int(0, 14) },
  ];
  s.poll = { options, leftMs: POLL_OPEN_MS, leaned: null, lean: Math.round(nudgePoints(s.party.followers) * POLL_LEAN_SCALE) };
  s.pollsRun = n + 1;
  host.events.emit({ type: 'PollOpened', options: options.map((o) => o.id) });
}

/** Time passing on the floor with the clock running. */
export function stepPolls(host: Host, dtMs: number): void {
  const s = host.state;
  if ((s.blackoutMs ?? 0) > 0) {
    s.blackoutMs = Math.max(0, s.blackoutMs! - dtMs);
    if (s.blackoutMs === 0) {
      host.refreshView();
      host.events.emit({ type: 'PollEffectOver', id: 'blackout' });
    }
  }
  if (s.clock.pausedBy.length > 0 || s.clock.stage === 'expired') return;
  const poll = s.poll;
  if (poll) {
    poll.leftMs -= dtMs;
    if (poll.leftMs <= 0) closePoll(host);
    return;
  }
  if ((s.pollsRun ?? 0) >= POLLS_PER_FLOOR || s.pollInMs === undefined) return;
  s.pollInMs -= dtMs;
  if (s.pollInMs > 0) return;
  if (s.clock.remainingMs < POLL_MIN_CLOCK_MS || s.clock.stage === 'liquidation') {
    s.pollsRun = POLLS_PER_FLOOR;
    return;
  }
  openPoll(host);
}

/** What the crawler does while the lines are open moves the vote. */
export function trackPoll(s: GameState, e: GameEvent): void {
  const poll = s.poll;
  if (!poll) return;
  const add = (kind: PollKind, points: number) => {
    const o = poll.options.find((v) => pollChoice(v.id)?.kind === kind);
    if (o) o.points += points;
  };
  switch (e.type) {
    case 'MobKilled':
      if (e.byParty) add('gift', SWAY_KILL);
      break;
    case 'AudienceBored':
      add('nasty', SWAY_BORED);
      break;
    case 'FanRequestDone':
      add('gift', SWAY_REQUEST);
      break;
  }
}

/** Put the crawler's followers behind one of the options. Once a vote. */
export function leanPoll(host: Host, optionId: string): void {
  const s = host.state;
  const poll = s.poll;
  if (!poll || s.mode === 'dead' || s.mode === 'ended') return;
  const option = poll.options.find((o) => o.id === optionId);
  const def = pollChoice(optionId);
  if (!option || !def) return;
  if (poll.leaned) return refuse(host, 'You have already begged once this vote. They heard.');
  if (poll.lean <= 0) return refuse(host, 'Nobody is listening to you yet. Get some followers.');
  const before = pollLeader(poll);
  option.points += poll.lean;
  poll.leaned = optionId;
  host.events.emit({ type: 'PollLeaned', id: optionId, name: def.name, points: poll.lean, changed: pollLeader(poll) !== before });
}

function closePoll(host: Host): void {
  const s = host.state;
  const poll = s.poll;
  if (!poll) return;
  const shares = pollShares(poll);
  const won = pollLeader(poll);
  const def = pollChoice(poll.options[won]!.id)!;
  const leaned = poll.leaned === def.id;
  s.poll = null;
  const gap = Rng.fromSeed(s.runSeed, `poll-gap:${s.floor.depth}:${s.pollsRun ?? 0}`);
  s.pollInMs = gap.int(POLL_GAP_MS[0], POLL_GAP_MS[1]);
  const text = applyChoice(host, def);
  host.events.emit({ type: 'PollClosed', id: def.id, kind: def.kind, name: def.name, share: shares[won]!, leaned, text });
  // Whatever they chose, they tuned in for it.
  gainViewers(s, def.kind === 'gift' ? 10 : 25, 'the phone-in');
}

/** Do it. Returns what happened, for the log. */
function applyChoice(host: Host, def: PollChoiceDef): string {
  const s = host.state;
  const me = leaderOf(s);
  const depth = s.floor.depth;
  const n = pollNumber(def.id, depth);
  switch (def.id) {
    case 'crate':
      awardBox(host, 'fan', requestTier(depth), 'the phone-in');
      return 'A crate comes down a chute you had not noticed and hits you in the chest.';
    case 'medic': {
      const amount = Math.min(me.hpMax - me.hp, Math.ceil(me.hpMax * 0.5));
      me.hp += amount;
      me.statuses = [];
      return `A drone sprays you with something cold. ${amount} hit points back.`;
    }
    case 'tips':
      s.party.credits += n;
      return `${n} credits rattle out of the ceiling.`;
    case 'overtime':
      host.adjustClock(n * 1000, 'the phone-in');
      return `${n} seconds go back on the clock.`;
    case 'audit': {
      const lost = Math.floor(s.party.credits * 0.2);
      s.party.credits -= lost;
      return `The house takes ${lost} credits. There is a receipt. It is also on fire.`;
    }
    case 'blackout':
      s.blackoutMs = n * 1000;
      host.refreshView();
      return `The lights go out. ${n} seconds.`;
    case 'dinner_bell': {
      let woken = 0;
      for (const m of livingMobs(s)) {
        if (m.boss || (m.behavior !== 'asleep' && m.behavior !== 'guard')) continue;
        m.behavior = 'wander';
        woken++;
      }
      return woken > 0 ? `A bell rings through the whole floor. ${woken} things get up.` : 'A bell rings through the whole floor. Nothing was asleep.';
    }
    case 'ambush': {
      const roster = mobsForTheme(s.floor.themeId).filter((m) => m.role !== 'boss' && m.role !== 'ambusher');
      const dice = Rng.fromSeed(s.runSeed, `poll-ambush:${depth}:${s.pollsRun ?? 0}`);
      const group = 200000 + s.nextActorId;
      let sent = 0;
      for (let i = 0; i < n && roster.length > 0; i++) {
        const pos = nearFree(s, me.pos, 4);
        if (!pos) break;
        if (host.spawnMob(roster[dice.int(0, roster.length - 1)]!, pos, group)) sent++;
      }
      return sent > 0 ? `${sent} of the locals drop out of the ceiling next to you. You have a moment.` : 'Something was meant to drop in. It got stuck. Lucky.';
    }
    case 'rush':
      host.adjustClock(-n * 1000, 'the phone-in');
      return `${n} seconds come off the clock.`;
    case 'fast_forward': {
      const sorry = 15 * depth;
      host.adjustClock(-n * 1000, 'the phone-in');
      s.party.credits += sorry;
      return `${n} seconds come off the clock. ${sorry} credits for the inconvenience.`;
    }
  }
  return '';
}
