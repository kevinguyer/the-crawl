import { TAGS, type Tag } from '../content/tags';
import type { GameState } from '../core/types';

/**
 * Play-style telemetry (docs/PRD.md section 5.13). The game keeps a few
 * tallies of how a crawler has actually been playing; the Rebrand and the
 * perk offers read them.
 *
 * Tallies (state.telemetry):
 *   dmg:melee dmg:ranged dmg:spell dmg:gadget dmg:thrown   damage dealt, by how
 *   casts gadgets thrown crafted                           things done
 *   ambushes ambushKills                                   fights started unseen, and kills in their first round
 *   damageTaken viewersGained
 * It also reads a few the achievement engine already keeps (sneaking, guarding, shopping).
 */
export function tele(s: GameState, key: string, by = 1): void {
  s.telemetry[key] = (s.telemetry[key] ?? 0) + by;
}

/** Raw points for each play style. Scaled so that an hour of any one of them comes out about the same. */
export function stylePoints(s: GameState): Record<Tag, number> {
  const t = (key: string) => s.telemetry[key] ?? 0;
  const c = (key: string) => s.achievements.counters[key] ?? 0;
  return {
    melee: t('dmg:melee') / 10,
    ranged: t('dmg:ranged') / 10,
    caster: t('dmg:spell') / 10 + 3 * t('casts'),
    tech: t('dmg:gadget') / 10 + 4 * t('gadgets') + 5 * t('crafted'),
    stealth: 3 * t('ambushes') + 4 * t('ambushKills') + c('run:sneakSteps') / 10,
    tank: t('damageTaken') / 8 + 2 * c('run:fullGuard'),
    // Everybody gains viewers just by being here, so they count for little; doing what the fans and sponsors ask counts for a lot.
    showman: t('viewersGained') / 150 + 8 * c('run:requests') + 6 * c('run:sponsorBoxes'),
    explosive: t('dmg:thrown') / 8 + 5 * t('thrown'),
    trader: c('run:spent') / 15 + 3 * c('run:sold'),
  };
}

/** Each play style's share of everything this crawler has done, from 0 to 1. All zero for a crawler who has done nothing. */
export function styleShares(s: GameState): Record<Tag, number> {
  const points = stylePoints(s);
  const total = TAGS.reduce((sum, tag) => sum + points[tag], 0);
  const out = {} as Record<Tag, number>;
  for (const tag of TAGS) out[tag] = total > 0 ? points[tag] / total : 0;
  return out;
}

/** The styles this crawler leans on most, strongest first. */
export function topStyles(s: GameState, count = 3): { tag: Tag; share: number }[] {
  const shares = styleShares(s);
  return TAGS.map((tag) => ({ tag, share: shares[tag] }))
    .filter((x) => x.share > 0)
    .sort((a, b) => b.share - a.share)
    .slice(0, count);
}
