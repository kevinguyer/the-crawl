import type { GameEvent } from '../core/events';
import type { Actor, GameState } from '../core/types';

/**
 * Fan requests (docs/PRD.md section 5.11). Now and then the fans ask for
 * something specific. Do it before leaving the floor and they send a Fan Box.
 *
 * Triggers look at one game event at a time and read the tallies kept by
 * sim/show.ts. Everything here is original to The Crawl.
 */

/** What a request or a sponsor can see when it looks at an event. */
export interface ShowContext {
  s: GameState;
  leader: Actor;
  /** A running tally from state.show.counters, 0 if nothing has been counted yet. */
  n(key: string): number;
  /** Did a party member do this? */
  mine(actorId: string | null): boolean;
  /** Is this attack id one of the leader's, and which kind? */
  attackKind(attackId: string): 'melee' | 'ranged' | null;
}

export interface RequestDef {
  id: string;
  /** Who is asking. */
  fan: string;
  /** The request, as an instruction. */
  text: string;
  /** How many times it has to happen. Default 1. */
  goal?: number;
  /** Not asked for above this floor or below that one. */
  minDepth?: number;
  /** How much closer this event brings the request: usually 0 or 1. */
  on(e: GameEvent, c: ShowContext): number;
}

const SLOW_DEATHS = ['bleed', 'burning', 'poisoned'];

export const REQUESTS: RequestDef[] = [
  {
    id: 'bare_hands', fan: 'knuckle_enjoyer_44', text: 'Punch something to death. No weapons. Hands.',
    on: (e) => (e.type === 'MobKilled' && e.byParty && e.via === 'punch' ? 1 : 0),
  },
  {
    id: 'fireworks', fan: 'BoomBoomBrenda', text: 'Kill something with a thrown item.',
    on: (e) => (e.type === 'MobKilled' && e.byParty && e.via === 'item' ? 1 : 0),
  },
  {
    id: 'sucker', fan: 'the_real_fight_dad', text: 'Kill two things before they get a turn.', goal: 2,
    on: (e, c) => (e.type === 'MobKilled' && e.byParty && !!c.s.combat?.ambush && c.s.combat.round === 1 ? 1 : 0),
  },
  {
    id: 'slow_burn', fan: 'patient_zero_fan', text: 'Let something die slowly: of bleeding, burning or poison.',
    on: (e) => (e.type === 'MobKilled' && e.byParty && SLOW_DEATHS.includes(e.via) ? 1 : 0),
  },
  {
    id: 'big_game', fan: 'Trophy_Wall_Greg', text: 'Kill one of the big ones. A bruiser.',
    on: (e) => (e.type === 'MobKilled' && e.byParty && e.role === 'bruiser' ? 1 : 0),
  },
  {
    id: 'flawless', fan: 'no_hit_nora', text: 'Win a fight without losing a single hit point.',
    on: (e, c) => (e.type === 'CombatEnded' && e.outcome === 'victory' && c.n('fight:kills') > 0 && c.n('fight:damageTaken') === 0 ? 1 : 0),
  },
  {
    id: 'crowd_pleaser', fan: 'more_is_more_99', text: 'Take on four or more at once, and win.',
    on: (e, c) => (e.type === 'CombatEnded' && e.outcome === 'victory' && c.n('fight:enemies') >= 4 ? 1 : 0),
  },
  {
    id: 'last_gasp', fan: 'heart_attack_harold', text: 'Win a fight with less than a third of your hit points left.',
    on: (e, c) => (e.type === 'CombatEnded' && e.outcome === 'victory' && c.n('fight:kills') > 0 && c.leader.hp < c.leader.hpMax / 3 ? 1 : 0),
  },
  {
    id: 'speedrun', fan: 'skip_to_the_end', text: 'Take a stairwell with more than half the clock left.',
    on: (e, c) => (e.type === 'FloorCleared' && c.s.clock.totalMs > 0 && e.remainingMs / c.s.clock.totalMs > 0.5 ? 1 : 0),
  },
  {
    id: 'friendly_fire', fan: 'chaos_coordinator', text: 'Get one of them to kill another one of them.',
    on: (e) => (e.type === 'MobKilled' && !e.byParty && e.killerId !== null && e.xp > 0 ? 1 : 0),
  },
  {
    id: 'double_feature', fan: 'TwoForOneTuesday', text: 'Kill two things in a single turn.',
    on: (e, c) => (e.type === 'MobKilled' && e.byParty && c.n('turn:kills') >= 2 ? 1 : 0),
  },
];

const BY_ID = new Map(REQUESTS.map((r) => [r.id, r]));

export function requestDef(id: string | null | undefined): RequestDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
