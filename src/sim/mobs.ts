import { Rng } from '../core/rng';
import { inSafeRoom, type Actor, type GameState } from '../core/types';
import { chebyshev, livingMobs, livingParty } from './actors';
import { canStep, perceives, startCombat, type Host } from './combat';
import { DIRS8 } from './grid';
import { hasLineOfSight } from './los';
import { isLit, ticketHides } from './themeRules';

/** Wandering mobs stay within this many tiles of where they were put. */
const WANDER_RADIUS = 6;

/**
 * What mobs do while nobody is fighting (docs/PRD.md section 5.3): sleepers
 * sleep, guards stand, wanderers drift about their patch. All of them watch
 * for crawlers, and the first one to notice starts a fight.
 */
export function stepMobs(host: Host, dtMs: number): void {
  const s = host.state;
  const party = livingParty(s);
  if (party.length === 0) return;
  for (const mob of livingMobs(s)) {
    if (mob.noticeCooldownMs > 0) mob.noticeCooldownMs -= dtMs;
    if (mob.behavior === 'wander') wander(host, mob, dtMs);
    if (mob.hidden || mob.behavior === 'lurk') {
      if (lurk(host, mob, party)) return;
      if (mob.behavior === 'lurk') continue;
    }
    if (mob.noticeCooldownMs > 0) continue;
    if (party.some((p) => perceives(s, mob, p))) {
      startCombat(host, mob, false);
      return;
    }
  }
}

/** How close a crawler has to come before something hidden shows itself, and how close a careful one spots it from. */
export const SPRING_RADIUS = 2;
export const SPOT_RADIUS = 3;

/**
 * Something that cannot be seen yet. An ambusher springs when a crawler walks
 * within reach, unless the crawler was creeping and saw it first. Returns true
 * if a fight started.
 */
function lurk(host: Host, mob: Actor, party: Actor[]): boolean {
  const s = host.state;
  const near = party
    .filter((p) => !inSafeRoom(s.floor, p.pos.x, p.pos.y) && hasLineOfSight(s.floor, mob.pos, p.pos))
    .sort((a, b) => chebyshev(a.pos, mob.pos) - chebyshev(b.pos, mob.pos))[0];
  if (!near) return false;
  const d = chebyshev(near.pos, mob.pos);
  if (mob.behavior !== 'lurk') {
    // Camera-Shy: it just stops hiding once you are close enough to see it.
    if (d <= SPRING_RADIUS) mob.hidden = false;
    return false;
  }
  const careful = near.sneaking && !isLit(s, near.pos);
  if (careful && d <= SPOT_RADIUS) {
    mob.hidden = false;
    mob.behavior = 'guard';
    mob.noticeCooldownMs = 2500;
    host.events.emit({ type: 'AmbusherSprung', actorId: mob.id, name: mob.name, spotted: true });
    return false;
  }
  if (d > SPRING_RADIUS || ticketHides(s, mob)) return false;
  mob.hidden = false;
  mob.fight['pounce'] = 1;
  host.events.emit({ type: 'AmbusherSprung', actorId: mob.id, name: mob.name, spotted: false });
  startCombat(host, mob, false);
  return true;
}

function wander(host: Host, mob: Actor, dtMs: number): void {
  const s = host.state;
  mob.moveCooldownMs = Math.max(0, mob.moveCooldownMs - dtMs);
  if (mob.wanderWaitMs > 0) {
    mob.wanderWaitMs -= dtMs;
    return;
  }
  if (mob.moveCooldownMs > 0) return;

  const rng = new Rng(s.rng.ai);
  // Mostly keep going the same way; now and then pick a new heading or stop for a bit.
  if (!mob.moveIntent || rng.chance(0.25)) {
    const [dx, dy] = rng.pick(DIRS8);
    mob.moveIntent = { x: dx, y: dy };
  }
  const to = { x: mob.pos.x + mob.moveIntent.x, y: mob.pos.y + mob.moveIntent.y };
  if (chebyshev(to, mob.home) > WANDER_RADIUS || !canStep(s, mob.pos, to) || inSafeRoom(s.floor, to.x, to.y)) {
    mob.moveIntent = null;
    mob.wanderWaitMs = rng.int(200, 900);
    return;
  }
  host.moveActor(mob, to.x, to.y);
  mob.moveCooldownMs = 1000 / mob.speed;
  if (rng.chance(0.2)) mob.wanderWaitMs = rng.int(600, 2600);
}

/**
 * Keep track of which mobs the party can see. Returns the mobs that have just
 * come into view, so the caller can stop the party walking blindly at them.
 */
export function updateSightings(s: GameState): { appeared: Actor[]; first: Actor[] } {
  const appeared: Actor[] = [];
  const first: Actor[] = [];
  const { visible, width } = s.floor;
  for (const mob of livingMobs(s)) {
    // What is lying in wait is not seen, however good the light.
    const now = !mob.hidden && visible[mob.pos.y * width + mob.pos.x] === 1;
    if (now && !mob.inView) {
      appeared.push(mob);
      if (!mob.spotted) {
        mob.spotted = true;
        first.push(mob);
      }
    }
    mob.inView = now;
  }
  return { appeared, first };
}
