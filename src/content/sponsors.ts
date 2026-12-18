import type { GameEvent } from '../core/events';
import { GUARD_PER_AP } from '../core/rules';
import type { ShowContext } from './requests';

/**
 * Sponsors (docs/PRD.md section 5.11). From the intermission after floor 3,
 * brands bid for the crawler. A deal has three parts:
 *
 * - a gift, handed over on signing (and taken back if the deal ends);
 * - a want: do it often enough and the sponsor sends a Sponsor Box;
 * - a clause: break it and the sponsor walks, taking a quarter of your followers.
 *
 * Every brand, slogan and product here is original to The Crawl.
 */
export interface SponsorDef {
  id: string;
  name: string;
  slogan: string;
  /** What they are like, for the offer card. */
  pitch: string;
  want: {
    text: string;
    /** How many times it takes to earn a box. */
    goal: number;
    /** How much closer this event brings the next box: usually 0 or 1. */
    on(e: GameEvent, c: ShowContext): number;
  };
  clause: {
    text: string;
    /** If this event breaks the deal, what the crawler did. Otherwise null. */
    broken(e: GameEvent, c: ShowContext): string | null;
  };
  /** Handed over on signing. Gear in here goes back if the deal ends. */
  gifts: { defId: string; qty?: number }[];
  /** Added to every Sponsor Box they send. */
  boxExtras?: { defId: string; qty?: number }[];
  /** Added to the first Sponsor Box only. */
  firstBoxExtras?: { defId: string; qty?: number }[];
}

export const SPONSORS: SponsorDef[] = [
  {
    id: 'brine', name: 'Brine & Sons Pickling Concern', slogan: 'If it holds still, we can pickle it.',
    pitch: 'A family firm, four generations deep in vinegar. They want to see things die pickled, and they send gear that you can smell through the screen.',
    want: {
      text: 'Kill things while they are Poisoned.', goal: 3,
      on: (e) => (e.type === 'MobKilled' && e.byParty && (e.statuses.includes('poisoned') || e.via === 'poisoned') ? 1 : 0),
    },
    clause: {
      text: 'Never use a Purge Tab. Brine & Sons do not rinse.',
      broken: (e, c) => (e.type === 'ItemUsed' && c.mine(e.actorId) && e.item.defId === 'purge_tab' ? 'used a Purge Tab' : null),
    },
    gifts: [{ defId: 'pickle_fork' }, { defId: 'jar_of_brine', qty: 3 }],
    boxExtras: [{ defId: 'jar_of_brine', qty: 2 }],
  },
  {
    id: 'hollowpoint', name: 'Hollowpoint Ministries', slogan: 'Reach out and touch someone. From over there.',
    pitch: 'A church with a very specific idea of outreach. They want kills at range, and a congregation that never, ever backs down.',
    want: {
      text: 'Kill things with ranged attacks.', goal: 4,
      on: (e, c) => (e.type === 'MobKilled' && e.byParty && c.attackKind(e.via) === 'ranged' ? 1 : 0),
    },
    clause: {
      text: 'Never leave a fight that is not finished: no losing them, no safe rooms, no stairwells.',
      broken: (e) => (e.type === 'CombatEnded' && e.outcome !== 'victory' ? 'walked out of a fight' : null),
    },
    gifts: [{ defId: 'the_good_word' }],
    boxExtras: [{ defId: 'shock_puck', qty: 2 }],
  },
  {
    id: 'organ', name: 'Gently Used Organ Exchange', slogan: 'You were not using all of it.',
    pitch: 'They buy low. They would like you alive, but only just: a crawler in good health is a crawler holding on to inventory.',
    want: {
      text: 'Take a stairwell with less than half your hit points left.', goal: 1,
      on: (e, c) => (e.type === 'FloorCleared' && c.leader.hp < c.leader.hpMax / 2 ? 1 : 0),
    },
    clause: {
      text: 'Never rest in a safe room.',
      broken: (e) => (e.type === 'Rested' ? 'had a nice lie down' : null),
    },
    gifts: [{ defId: 'second_hand_kidney' }],
    boxExtras: [{ defId: 'gently_used_liver', qty: 1 }],
  },
  {
    id: 'mumblecore', name: 'Mumblecore Mutual', slogan: 'We would rather not say what is covered.',
    pitch: 'An insurer. They pay out for clean, careful work and they cancel the policy the moment you are hurt by something you could have stepped away from.',
    want: {
      text: 'Win fights without losing a hit point.', goal: 2,
      on: (e, c) => (e.type === 'CombatEnded' && e.outcome === 'victory' && c.n('fight:kills') > 0 && c.n('fight:damageTaken') === 0 ? 1 : 0),
    },
    clause: {
      text: 'Never be hurt by a telegraphed area attack, or by something you threw yourself.',
      broken: (e, c) => {
        if (e.type !== 'ActorDamaged' || !e.targetIsParty || e.amount <= 0) return null;
        if (e.kind === 'area') return 'stood in a marked tile';
        if (e.kind === 'item' && c.mine(e.byId)) return 'blew themselves up';
        return null;
      },
    },
    gifts: [{ defId: 'policy_binder' }],
    firstBoxExtras: [{ defId: 'collapse_insurance' }],
  },
  {
    id: 'yell', name: 'YELL! Brand Energy Gravel', slogan: 'Chew harder.',
    pitch: 'An energy product with the texture of a driveway. They want fights that are over fast, and they cannot stand a crawler who stands there bracing.',
    want: {
      text: 'Win fights in three rounds or fewer.', goal: 3,
      on: (e, c) => (e.type === 'CombatEnded' && e.outcome === 'victory' && c.n('fight:kills') > 0 && e.rounds <= 3 ? 1 : 0),
    },
    clause: {
      text: 'Never end a turn with 3 or more action points unspent. No bracing. Chew.',
      broken: (e, c) => (e.type === 'TurnEnded' && c.mine(e.actorId) && e.guard >= 3 * GUARD_PER_AP - 0.001 ? 'stood there guarding' : null),
    },
    gifts: [{ defId: 'yell_sneakers' }, { defId: 'energy_gravel', qty: 2 }],
    boxExtras: [{ defId: 'energy_gravel', qty: 2 }],
  },
  {
    id: 'quiet', name: 'Quiet Please Mattress Outlet', slogan: 'They never felt a thing.',
    pitch: 'Mattresses, pillows and a worrying interest in things that die before they wake up. They hate noise. Explosions are noise.',
    want: {
      text: 'Kill things before they get a turn, in fights you start.', goal: 3,
      on: (e, c) => (e.type === 'MobKilled' && e.byParty && !!c.s.combat?.ambush && c.s.combat.round === 1 ? 1 : 0),
    },
    clause: {
      text: 'Never throw anything. Thrown items are loud.',
      broken: (e, c) => (e.type === 'ItemUsed' && c.mine(e.actorId) && e.at !== null ? 'threw something loud' : null),
    },
    gifts: [{ defId: 'foam_slippers' }],
    boxExtras: [{ defId: 'smoke_sachet', qty: 1 }],
  },
  {
    id: 'dermot', name: "Dermot's Discount Explosives", slogan: 'Mostly fine.',
    pitch: 'One man, one shed, no licence. Dermot wants to see his product used, every single floor, and he sends more of it whenever it works.',
    want: {
      text: 'Kill things with thrown items.', goal: 2,
      on: (e) => (e.type === 'MobKilled' && e.byParty && e.via === 'item' ? 1 : 0),
    },
    clause: {
      text: 'Never finish a floor without having thrown something on it.',
      broken: (e, c) => (e.type === 'FloorCleared' && c.n('floor:thrown') === 0 ? 'left a floor without blowing anything up' : null),
    },
    gifts: [{ defId: 'blast_apron' }, { defId: 'mostly_fine_dynamite', qty: 3 }],
    boxExtras: [{ defId: 'mostly_fine_dynamite', qty: 2 }],
  },
  {
    id: 'knuckle', name: 'Knuckle & Daughters Family Dentistry', slogan: 'We will see you after.',
    pitch: 'A dental practice that sponsors face-to-face violence for reasons they describe as "pipeline". Anything done from a distance is no use to them.',
    want: {
      text: 'Kill things in melee.', goal: 5,
      on: (e, c) => (e.type === 'MobKilled' && e.byParty && c.attackKind(e.via) === 'melee' ? 1 : 0),
    },
    clause: {
      text: 'Never make a ranged attack. Thrown junk counts.',
      broken: (e, c) =>
        (e.type === 'AttackHit' || e.type === 'AttackMissed') && c.mine(e.attackerId) && c.attackKind(e.attackId) === 'ranged'
          ? 'attacked from a distance'
          : null,
    },
    gifts: [{ defId: 'mouthguard' }],
    boxExtras: [{ defId: 'stim_patch', qty: 2 }],
  },
];

const BY_ID = new Map(SPONSORS.map((s) => [s.id, s]));

export function sponsorDef(id: string | null | undefined): SponsorDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
