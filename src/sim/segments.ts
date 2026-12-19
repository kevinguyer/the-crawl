import { segmentDef, SEGMENTS, type SegmentDef } from '../content/segments';
import type { GameEvent } from '../core/events';
import { Rng } from '../core/rng';
import { Tile } from '../core/tiles';
import { leaderOf, tileAt, type GameState, type SegmentState, type Vec2 } from '../core/types';
import { chebyshev, livingMobs } from './actors';
import { awardBox } from './boxes';
import type { Host } from './combat';
import { gainViewers, requestTier } from './show';

/**
 * Segments (docs/PRD.md section 5.19). Once a floor the producers run a set piece: a sale, a
 * bounty, a crate dropped somewhere. It runs on floor time, like the clock, and waits when the
 * clock does.
 */

/** How far into a floor the segment starts. */
export const SEGMENT_START_MS: [number, number] = [90_000, 150_000];
/** Not with less than this on the clock. */
const SEGMENT_MIN_CLOCK_MS = 150_000;
export const FLASH_SALE_PRICES = 0.6;
export const SWEEPS_CLOCK_MS = 5000;
/** Extra viewers, before hype, for a kill in the dark. */
const NIGHT_KILL_VIEWERS = 30;
/** How far away the bounty and the crate are put, when the floor allows. */
const FAR: [number, number] = [14, 34];

export function segmentNumber(id: string, depth: number): number {
  switch (id) {
    case 'bounty': return 30 * depth;
    case 'sweeps': return 12 * depth;
    default: return 0;
  }
}

export function segmentPitch(def: SegmentDef, depth: number): string {
  return def.pitch.replace('{n}', String(segmentNumber(def.id, depth)));
}

export function resetSegment(s: GameState): void {
  const dice = Rng.fromSeed(s.runSeed, `segment-start:${s.floor.depth}`);
  s.segment = null;
  s.segmentInMs = dice.int(SEGMENT_START_MS[0], SEGMENT_START_MS[1]);
}

/** Shop prices, as the segment has them. */
export function segmentPrices(s: GameState): number {
  return s.segment?.id === 'flash_sale' ? FLASH_SALE_PRICES : 1;
}

/** Where the thing the segment is about is, for the tracker: the bounty's head, or the crate. */
export function segmentTarget(s: GameState): Vec2 | null {
  const seg = s.segment;
  if (!seg) return null;
  if (seg.pos) return seg.pos;
  const mob = seg.targetId ? s.actors[seg.targetId] : undefined;
  return mob && mob.hp > 0 ? mob.pos : null;
}

/** "14 tiles north-east", from the leader. */
export function bearing(from: Vec2, to: Vec2): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.max(Math.abs(dx), Math.abs(dy));
  if (d === 0) return 'right here';
  const ns = Math.abs(dy) * 2 >= Math.abs(dx) ? (dy < 0 ? 'north' : 'south') : '';
  const ew = Math.abs(dx) * 2 >= Math.abs(dy) ? (dx < 0 ? 'west' : 'east') : '';
  return `${d} tile${d === 1 ? '' : 's'} ${ns && ew ? `${ns}-${ew}` : ns || ew}`;
}

function start(host: Host): void {
  const s = host.state;
  const me = leaderOf(s);
  const depth = s.floor.depth;
  const dice = Rng.fromSeed(s.runSeed, `segment:${depth}`);
  const far = (p: Vec2) => {
    const d = chebyshev(p, me.pos);
    return d >= FAR[0] && d <= FAR[1];
  };

  // What this floor can stage. A sale needs a shop; a bounty and the kill segments need something to kill.
  const mobs = livingMobs(s).filter((m) => !m.boss && !m.hidden && !m.rival);
  const marks = mobs.filter((m) => far(m.pos));
  const spots: Vec2[] = [];
  for (const r of s.floor.rooms) {
    if (r.kind === 'safe' || r.kind === 'entry' || r.arena || r.lockedBy) continue;
    const p = { x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) };
    if (tileAt(s.floor, p.x, p.y) === Tile.Floor && far(p)) spots.push(p);
  }
  const can = SEGMENTS.filter((def) => {
    if (def.id === 'flash_sale') return s.floor.rooms.some((r) => r.kind === 'safe') && s.party.credits >= 20 * depth;
    if (def.id === 'bounty') return marks.length > 0;
    if (def.id === 'airdrop') return spots.length > 0;
    return mobs.length >= 3;
  });
  if (can.length === 0) return;
  const def = can[dice.int(0, can.length - 1)]!;
  const seg: SegmentState = { id: def.id, leftMs: def.seconds * 1000, kills: 0 };
  let detail = '';
  if (def.id === 'bounty') {
    const mark = marks[dice.int(0, marks.length - 1)]!;
    seg.targetId = mark.id;
    seg.targetName = mark.name;
    detail = `The ${mark.name}, ${bearing(me.pos, mark.pos)}.`;
  } else if (def.id === 'airdrop') {
    seg.pos = { ...spots[dice.int(0, spots.length - 1)]! };
    detail = `It is ${bearing(me.pos, seg.pos)}.`;
  } else if (def.id === 'night_special') {
    s.blackoutMs = Math.max(s.blackoutMs ?? 0, seg.leftMs);
    host.refreshView();
  }
  s.segment = seg;
  host.events.emit({ type: 'SegmentStarted', id: def.id, name: def.name, text: `${segmentPitch(def, depth)}${detail ? ` ${detail}` : ''}`, seconds: def.seconds });
}

function finish(host: Host, outcome: 'won' | 'lost' | 'over', text: string): void {
  const s = host.state;
  const seg = s.segment;
  const def = segmentDef(seg?.id);
  if (!seg || !def) return;
  s.segment = null;
  host.events.emit({ type: 'SegmentEnded', id: def.id, name: def.name, outcome, text });
}

export function stepSegment(host: Host, dtMs: number): void {
  const s = host.state;
  if (s.clock.pausedBy.length > 0 || s.clock.stage === 'expired') return;
  const seg = s.segment;
  if (!seg) {
    if (s.segmentInMs === undefined || s.segmentInMs < 0) return;
    s.segmentInMs -= dtMs;
    if (s.segmentInMs > 0) return;
    s.segmentInMs = -1;
    if (s.clock.remainingMs >= SEGMENT_MIN_CLOCK_MS && s.clock.stage === 'normal') start(host);
    return;
  }
  if (seg.id === 'airdrop' && seg.pos) {
    const me = leaderOf(s);
    if (me.pos.x === seg.pos.x && me.pos.y === seg.pos.y) {
      awardBox(host, 'fan', requestTier(s.floor.depth + 1), 'the airdrop');
      gainViewers(s, 40, 'getting to the airdrop');
      return finish(host, 'won', 'The crate is yours. It was heavier than it looked on the screen.');
    }
  }
  seg.leftMs -= dtMs;
  if (seg.leftMs > 0) return;
  switch (seg.id) {
    case 'bounty':
      return finish(host, 'lost', `Time. The ${seg.targetName ?? 'mark'} keeps its head, and the bounty is withdrawn.`);
    case 'airdrop':
      return finish(host, 'lost', 'Time. A hook comes down and takes the crate back up.');
    case 'flash_sale':
      return finish(host, 'over', 'The sale is over. Prices are back where they were.');
    case 'sweeps':
      return finish(host, seg.kills > 0 ? 'won' : 'lost', seg.kills > 0 ? `Sweeps Minute is over: ${seg.kills} kill${seg.kills === 1 ? '' : 's'}, ${seg.kills * segmentNumber('sweeps', s.floor.depth)} credits.` : 'Sweeps Minute is over. You killed nothing. They noticed.');
    default:
      return finish(host, seg.kills > 0 ? 'won' : 'over', seg.kills > 0 ? `The Night Special is over: ${seg.kills} kill${seg.kills === 1 ? '' : 's'} in the dark.` : 'The Night Special is over. Nothing died in the dark.');
  }
}

/** Kills are what most segments are about. Called by the game as each one lands. */
export function segmentKill(host: Host, deadId: string, byParty: boolean): void {
  const s = host.state;
  const seg = s.segment;
  if (!seg) return;
  const depth = s.floor.depth;
  if (seg.id === 'bounty' && seg.targetId === deadId) {
    if (!byParty) return finish(host, 'lost', `Something else got to the ${seg.targetName ?? 'mark'} first. No bounty.`);
    const credits = segmentNumber('bounty', depth);
    s.party.credits += credits;
    awardBox(host, 'fan', requestTier(depth), 'the bounty');
    gainViewers(s, 50, 'collecting the bounty');
    return finish(host, 'won', `Bounty collected: ${credits} credits and a box.`);
  }
  if (!byParty) return;
  if (seg.id === 'sweeps') {
    seg.kills++;
    s.party.credits += segmentNumber('sweeps', depth);
    host.adjustClock(SWEEPS_CLOCK_MS, 'Sweeps Minute');
  } else if (seg.id === 'night_special') {
    seg.kills++;
    gainViewers(s, NIGHT_KILL_VIEWERS, 'a kill in the dark');
  }
}

/** Nothing else to watch for yet, but shopping in a sale is worth a cheer. */
export function trackSegment(s: GameState, e: GameEvent): void {
  if (e.type === 'ItemBought' && s.segment?.id === 'flash_sale') s.segment.kills++;
}
