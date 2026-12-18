import type { DamageType, StatusId } from '../core/types';

/**
 * Status effects (docs/PRD.md section 5.4). Each damage type has one.
 * They act at the start of the affected actor's turn and last a set number of turns.
 */
export interface StatusDef {
  id: StatusId;
  name: string;
  /** Damage taken at the start of each turn. */
  damagePerTurn?: number;
  damageType?: DamageType;
  /** Action points lost each turn. */
  apPenalty?: number;
  /** Lose the turn entirely. */
  skipTurn?: boolean;
  /** Percentage points taken off every attack roll. */
  accuracyPenalty?: number;
  /** Multiplies the damage it deals. */
  damageDealt?: number;
  /** Multiplies the damage it takes. */
  damageTaken?: number;
  /** Mobs only: backs away and will not attack. */
  flee?: boolean;
  /** Does the one suffering it a favour. */
  good?: boolean;
  color: string;
  desc: string;
  /** How a death from this reads on the death screen. */
  cause?: string;
}

export const STATUSES: Record<StatusId, StatusDef> = {
  bleed: { id: 'bleed', name: 'Bleeding', damagePerTurn: 3, damageType: 'physical', color: '#d9483b', desc: 'Loses 3 HP each turn.', cause: 'bled out' },
  burning: { id: 'burning', name: 'Burning', damagePerTurn: 4, damageType: 'fire', color: '#ff8a2b', desc: 'Loses 4 HP each turn.', cause: 'burned to death' },
  poisoned: { id: 'poisoned', name: 'Poisoned', damagePerTurn: 2, damageType: 'toxic', color: '#8fd13f', desc: 'Loses 2 HP each turn. Lasts.', cause: 'poison' },
  chilled: { id: 'chilled', name: 'Chilled', apPenalty: 2, color: '#74b8de', desc: 'Has 2 fewer action points each turn.' },
  stunned: { id: 'stunned', name: 'Stunned', skipTurn: true, color: '#ffe36b', desc: 'Loses its next turn.' },
  hexed: { id: 'hexed', name: 'Hexed', accuracyPenalty: 20, color: '#b47aff', desc: 'Attacks are 20% less likely to hit.' },
  weakened: { id: 'weakened', name: 'Weakened', damageDealt: 0.6, color: '#c9a27f', desc: 'Deals 40% less damage.' },
  feared: { id: 'feared', name: 'Terrified', flee: true, color: '#e6d36b', desc: 'Backs away and will not attack.' },
  marked: { id: 'marked', name: 'Marked', damageTaken: 1.3, color: '#ff5a48', desc: 'Takes 30% more damage from everything.' },
  warded: { id: 'warded', name: 'Warded', damageTaken: 0.6, good: true, color: '#9fe8ff', desc: 'Takes 40% less damage.' },
};
