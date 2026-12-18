import { mutatorDef } from '../content/mutators';
import type { EventBus } from '../core/events';
import { TIERS, type Box, type BoxSource, type GameState, type Tier } from '../core/types';

interface Subject {
  state: GameState;
  readonly events: EventBus;
}

/**
 * Hand the party an unopened box (docs/PRD.md section 5.9). Every kind of box
 * comes through here: achievements, fans and sponsors.
 */
export function awardBox(
  host: Subject,
  source: BoxSource,
  tier: Tier,
  reason: string,
  extra: { sponsorId?: string; nth?: number } = {},
): Box {
  const s = host.state;
  // Early Demolition: everything handed out on the floor is one tier better.
  const bumped = mutatorDef(s.show.mutator)?.boxTierUp ? TIERS[Math.min(TIERS.length - 1, TIERS.indexOf(tier) + 1)]! : tier;
  const box: Box = { id: s.nextBoxId++, source, tier: bumped, reason, depth: s.floor.depth, ...extra };
  s.party.boxes.push(box);
  host.events.emit({ type: 'BoxAwarded', box });
  return box;
}
