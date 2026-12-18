import { itemDef } from '../content/items';
import { MUTATORS, mutatorDef } from '../content/mutators';
import { SPONSORS, sponsorDef } from '../content/sponsors';
import { isLocked } from '../content/unlocks';
import { Rng } from '../core/rng';
import { buildRebrand } from './rebrand';
import { over } from './traits';
import {
  NUDGE_FOLLOWERS_PER_POINT,
  NUDGE_MAX,
  REBRAND_DEPTH,
  SPONSOR_FROM_DEPTH,
  STICKY_SHARE,
  TIME_BONUS_SECONDS,
} from '../core/rules';
import { EQUIP_SLOTS, leaderOf, type ItemInstance, type SponsorOffer, type Tier, type VoteOption } from '../core/types';
import { refuse, type Host } from './combat';
import { recompute, trueName } from './gear';
import { makeItem } from './loot';
import { checkFanBoxes, repossess } from './show';

/**
 * The break between floors (docs/PRD.md section 5.16): the recap, the time
 * bonus, the audience vote on the next floor's mutator, and (from floor 3)
 * sponsors bidding for the crawler.
 */

/** The tier of box a sponsor offers, by how many followers the crawler has. */
export function offerTier(followers: number): Tier {
  return followers >= 2500 ? 'marquee' : followers >= 1000 ? 'prime' : 'select';
}

/** How many sponsors bother to bid. */
export function offerCount(followers: number): number {
  return followers >= 1500 ? 3 : followers >= 600 ? 2 : 1;
}

/** Points of the vote this many followers can move. */
export function nudgePoints(followers: number): number {
  return Math.min(NUDGE_MAX, Math.floor(followers / NUDGE_FOLLOWERS_PER_POINT));
}

/** The option the audience is going for: the biggest share, the earlier one on a tie. */
export function voteWinner(options: VoteOption[]): VoteOption | null {
  let best: VoteOption | null = null;
  for (const o of options) if (!best || o.share > best.share) best = o;
  return best;
}

function drawVote(rng: Rng, current: string | null): VoteOption[] {
  const picks = rng.shuffle(MUTATORS.filter((m) => m.id !== current)).slice(0, 3);
  const weights = picks.map(() => rng.int(20, 60));
  const total = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => Math.floor((w / total) * 100));
  // Whatever rounding lost goes to the front-runner, so the shares add up to 100.
  const top = shares.indexOf(Math.max(...shares));
  shares[top]! += 100 - shares.reduce((a, b) => a + b, 0);
  return picks.map((m, i) => ({ id: m.id, share: shares[i]! }));
}

/** The shop collects on The Fine Print: one thing the crawler owns, and the shop chooses. */
function collectFinePrint(host: Host): string | null {
  const s = host.state;
  if (!s.show.finePrintOwed) return null;
  s.show.finePrintOwed = false;
  const a = leaderOf(s);
  const candidates: ItemInstance[] = [];
  for (const slot of EQUIP_SLOTS) {
    const item = a.equipment[slot];
    if (item && !itemDef(item.defId).bound) candidates.push(item);
  }
  candidates.push(...a.inventory.filter((item) => !itemDef(item.defId).bound));
  if (candidates.length === 0) return null;
  const item = new Rng(s.rng.show).pick(candidates);
  for (const slot of EQUIP_SLOTS) if (a.equipment[slot] === item) delete a.equipment[slot];
  a.inventory = a.inventory.filter((it) => it !== item);
  recompute(a);
  host.events.emit({ type: 'ItemRepossessed', item, by: 'The Fine Print' });
  return trueName(item);
}

/** The floor is cleared. Count the takings and set up the vote and the bids. */
export function beginIntermission(host: Host): void {
  const s = host.state;
  const p = s.party;
  const show = s.show;
  const depth = s.floor.depth;
  const rng = new Rng(s.rng.show);
  const a = leaderOf(s);
  a.moveIntent = null;
  a.queuedStep = null;
  a.path = null;

  // The sticky share of whoever was watching at the end become followers.
  const before = p.followers;
  const gap = p.viewers - p.followers;
  if (gap > 0) p.followers += Math.round(gap * STICKY_SHARE);
  // They may have crossed a Fan Box line on the way in.
  checkFanBoxes(s);

  const remainingMs = s.clock.remainingMs;
  const timeBonus = Math.floor(remainingMs / 1000 / TIME_BONUS_SECONDS) * depth;
  p.credits += timeBonus;

  const taken = collectFinePrint(host);

  const offers: SponsorOffer[] = [];
  if (depth >= SPONSOR_FROM_DEPTH) {
    const bidders = rng.shuffle(SPONSORS.filter((sp) => sp.id !== p.sponsor?.id && !isLocked(s.legacy.locked, 'sponsor', sp.id))).slice(0, offerCount(p.followers));
    for (const sp of bidders) {
      // Swagger gets a better signing fee out of them: 5% a point.
      const charm = 1 + Math.max(-0.25, 0.05 * over(a, 'swagger'));
      offers.push({ id: sp.id, tier: offerTier(p.followers), bonus: Math.round((40 * depth + Math.floor(p.followers / 20)) * charm) });
    }
  }

  // The Rebrand: once, after floor 3, for a crawler who is still an unremarkable human.
  const rebrand = depth >= REBRAND_DEPTH && a.species === null && a.cls === null ? buildRebrand(s) : null;

  const c = show.counters;
  s.intermission = {
    fromDepth: depth,
    remainingMs,
    timeBonus,
    viewers: p.viewers,
    followersBefore: before,
    followersAfter: p.followers,
    recap: {
      kills: c['floor:kills'] ?? 0,
      fights: c['floor:fights'] ?? 0,
      boxes: c['floor:boxes'] ?? 0,
      achievements: c['floor:achievements'] ?? 0,
      damageTaken: c['floor:damageTaken'] ?? 0,
    },
    options: drawVote(rng, show.mutator),
    nudge: nudgePoints(p.followers),
    nudged: null,
    offers,
    signed: null,
    nextThemeId: s.themeOrder[depth] ?? s.floor.themeId,
    taken,
    rebrand,
  };
  s.mode = 'intermission';
  host.events.emit({
    type: 'IntermissionStarted',
    depth,
    timeBonus,
    viewers: p.viewers,
    followers: p.followers,
    followersDelta: p.followers - before,
  });
  if (rebrand) {
    host.events.emit({ type: 'RebrandOffered', species: rebrand.species.map((o) => o.id), classes: rebrand.classes.map((o) => o.id) });
  }
}

/** Lean on the vote. A crawler's followers can move it once, by as many points as they are worth. */
export function nudgeVote(host: Host, mutatorId: string): void {
  const s = host.state;
  const im = s.intermission;
  if (!im || s.mode !== 'intermission') return;
  const option = im.options.find((o) => o.id === mutatorId);
  const def = mutatorDef(mutatorId);
  if (!option || !def) return;
  if (im.nudged) return refuse(host, 'You have already leaned on this vote. The audience noticed the first time.');
  if (im.nudge <= 0) return refuse(host, 'Nobody is listening to you yet. Get some followers.');
  const before = voteWinner(im.options)?.id;
  option.share += im.nudge;
  im.nudged = mutatorId;
  host.events.emit({ type: 'VoteNudged', mutatorId, name: def.name, points: im.nudge, changed: voteWinner(im.options)?.id !== before });
}

/** Sign with one of the sponsors bidding. Whoever held the contract before takes their gear back. */
export function signSponsor(host: Host, sponsorId: string): void {
  const s = host.state;
  const im = s.intermission;
  if (!im || s.mode !== 'intermission') return;
  const offer = im.offers.find((o) => o.id === sponsorId);
  const def = sponsorDef(sponsorId);
  if (!offer || !def) return;
  if (im.signed) return refuse(host, 'You have signed once this intermission. The ink is still wet.');
  const p = s.party;
  const old = sponsorDef(p.sponsor?.id);
  if (old) {
    p.sponsor = null;
    host.events.emit({ type: 'SponsorLost', id: old.id, name: old.name, reason: 'replaced', why: `signed with ${def.name}`, followersLost: 0 });
    repossess(host, old.id, old.name);
  }
  p.sponsor = { id: def.id, tier: offer.tier, progress: 0, boxes: 0 };
  p.credits += offer.bonus;
  im.signed = def.id;
  const a = leaderOf(s);
  for (const gift of def.gifts) {
    const g = itemDef(gift.defId);
    host.giveItem(a, makeItem(s.nextItemUid++, g.id, g.tier ?? offer.tier, im.fromDepth + 1, [], gift.qty ?? 1));
  }
  host.events.emit({ type: 'SponsorSigned', id: def.id, name: def.name, tier: offer.tier, bonus: offer.bonus });
}

/** What the vote came to. Called as the party heads down. */
export function settleVote(host: Host): void {
  const s = host.state;
  const im = s.intermission;
  if (!im) return;
  const winner = voteWinner(im.options);
  const def = mutatorDef(winner?.id);
  s.show.mutator = def?.id ?? null;
  if (def) host.events.emit({ type: 'MutatorChosen', id: def.id, name: def.name, desc: def.desc, nudged: im.nudged === def.id });
}

/** For the dev console: put a sponsor's deal in place without an intermission. */
export function forceSponsor(host: Host, sponsorId: string | null, tier: Tier): void {
  const s = host.state;
  const old = sponsorDef(s.party.sponsor?.id);
  if (old) repossess(host, old.id, old.name);
  s.party.sponsor = null;
  const def = sponsorDef(sponsorId);
  if (!def) return;
  s.party.sponsor = { id: def.id, tier, progress: 0, boxes: 0 };
  const a = leaderOf(s);
  for (const gift of def.gifts) {
    const g = itemDef(gift.defId);
    host.giveItem(a, makeItem(s.nextItemUid++, g.id, g.tier ?? tier, s.floor.depth, [], gift.qty ?? 1));
  }
  host.events.emit({ type: 'SponsorSigned', id: def.id, name: def.name, tier, bonus: 0 });
}
