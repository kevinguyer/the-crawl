import { aName, theName } from '../core/names';
import { achievementDef } from '../content/achievements';
import { findItemDef, TIER_NAMES } from '../content/items';
import { NARRATOR_LINES, type NarratorMoment } from '../content/narratorLines';
import type { GameEvent } from '../core/events';
import type { Game } from '../core/game';
import { Rng } from '../core/rng';
import { leaderOf, type GameState, type ItemInstance } from '../core/types';
import { vendorDef } from '../content/vendors';
import { itemName, trueName } from '../sim/gear';
import { tierRank } from '../sim/loot';

/**
 * BARKER's director (docs/PRD.md section 6). It listens to game events, works
 * out what is worth a line, and once the game has finished a step it decides
 * what actually gets said:
 *
 * - Priority 3 lines (floors, achievements, deaths) are always said, and go up as a banner.
 * - Priority 2 lines (boxes, level-ups, rule-bending items) are said unless the
 *   player has asked for highlights only.
 * - Priority 1 lines are ambient colour. At most one per step, never straight
 *   after another, and only some of the time, so he does not talk over himself.
 *
 * A line is picked by matching context tags from most to least specific, and
 * is not repeated within a run until its pool runs dry. Which lines have been
 * used is part of the saved game.
 *
 * The rest of the game only knows `say(moment, context)`, so a generated-text
 * narrator could stand in for this library later.
 */

export interface NarratorSettings {
  frequency: 'full' | 'highlights';
}

/** What BARKER knows about earlier runs. */
export interface NarratorPast {
  lastCrawler: string | null;
  lastCause: string | null;
  deaths: number;
}

export interface NarratorOptions {
  settings?: () => NarratorSettings;
  past?: () => NarratorPast;
}

type Vars = Record<string, string | number>;

interface Request {
  moment: NarratorMoment | 'achievement';
  tags: string[];
  vars: Vars;
  priority: 1 | 2 | 3;
  /** Ambient lines only: how likely he is to bother. */
  chance: number;
  /** Ambient lines only: said even if he has only just spoken. */
  urgent: boolean;
  /** For achievements: whose lines to use. */
  achievementId?: string;
}

/** Game time that must pass between two ambient lines. */
const AMBIENT_GAP_MS = 9000;
/** Nobody hears the same line more than this many times in a run (docs/PRD.md section 3). */
export const MAX_REPEATS = 2;
/** How often the most specific matching lines are preferred over more general ones. */
const SPECIFIC_BIAS = 0.75;

interface Candidate {
  key: string;
  text: string;
  specificity: number;
}

function fill(template: string, vars: Vars): string | null {
  let missing = false;
  const text = template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    if (!(key in vars)) {
      missing = true;
      return '';
    }
    return String(vars[key]);
  });
  if (missing) return null;
  // Slots can land at the start of a sentence: "the Form Mite is paste." A fan's handle is left as they typed it.
  return text.replace(/(^|[.!?]\s+)([a-z])(?![a-z]*[_\d])/g, (_m, lead: string, ch: string) => lead + ch.toUpperCase());
}

function candidatesFor(req: Request): Candidate[] {
  if (req.moment === 'achievement') {
    const def = req.achievementId ? achievementDef(req.achievementId) : undefined;
    return (def?.lines ?? []).map((text, n) => ({ key: `ach:${def!.id}#${n}`, text, specificity: 0 }));
  }
  const out: Candidate[] = [];
  NARRATOR_LINES.forEach((line, n) => {
    if (line.moment !== req.moment) return;
    if (!line.tags.every((t) => req.tags.includes(t))) return;
    out.push({ key: `${line.moment}#${n}`, text: line.text, specificity: line.tags.length });
  });
  return out;
}

/** Choose a line for a request, or null if there is nothing suitable. Marks it used. */
export function pickLine(s: GameState, req: Request): string | null {
  return chooseLine(s, req)?.text ?? null;
}

function chooseLine(s: GameState, req: Request): { text: string; key: string } | null {
  const rng = new Rng(s.rng.narrator);
  const all = candidatesFor(req)
    .map((c) => ({ ...c, filled: fill(c.text, req.vars) }))
    .filter((c): c is Candidate & { filled: string } => c.filled !== null);
  if (all.length === 0) return null;

  // A line that has had its two outings is retired. If that is all of them, he would sooner say
  // nothing, unless it is something that has to be announced: then the least worn one will do.
  const counts = (s.narrator.counts ??= {});
  let pool = all.filter((c) => (counts[c.key] ?? 0) < MAX_REPEATS);
  if (pool.length === 0) {
    if (req.priority < 3) return null;
    const least = Math.min(...all.map((c) => counts[c.key] ?? 0));
    pool = all.filter((c) => (counts[c.key] ?? 0) === least);
  }

  const used = s.narrator.used;
  let fresh = pool.filter((c) => !used.includes(c.key));
  if (fresh.length === 0) {
    // Everything for this moment has been said. Start the pool again.
    const keys = new Set(all.map((c) => c.key));
    s.narrator.used = used.filter((k) => !keys.has(k));
    fresh = pool;
  }
  const levels = [...new Set(fresh.map((c) => c.specificity))].sort((a, b) => b - a);
  let level = levels[0]!;
  for (let i = 0; i < levels.length - 1; i++) {
    if (rng.chance(SPECIFIC_BIAS)) break;
    level = levels[i + 1]!;
  }
  const choice = rng.pick(fresh.filter((c) => c.specificity === level));
  s.narrator.used.push(choice.key);
  counts[choice.key] = (counts[choice.key] ?? 0) + 1;
  return { text: choice.filled, key: choice.key };
}

function describeLoot(items: ItemInstance[]): string {
  const names = items.map((it) => (it.qty > 1 ? `${it.qty} x ${itemName(it)}` : itemName(it)));
  if (names.length === 0) return 'nothing at all';
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function article(name: string): string {
  return aName(name);
}

function crowd(names: string[]): string {
  const first = names[0] ?? 'something';
  if (names.length <= 1) return article(first);
  return names.length === 2 ? `${article(first)} and a friend` : `${article(first)} gang`;
}

export function attachNarrator(game: Game, opts: NarratorOptions = {}): () => void {
  const settings = opts.settings ?? (() => ({ frequency: 'full' as const }));
  const past = opts.past ?? (() => ({ lastCrawler: null, lastCause: null, deaths: 0 }));

  let queue: Request[] = [];
  // Small things worth remembering between events. Not saved: they only shape ambient chatter.
  let lowHpWarned = false;
  let safeSeenOnFloor = -1;
  let stairsSeenOnFloor = -1;
  let idleSaid = false;
  let bagFullOnFloor = -1;
  const castSchools = new Set<string>();

  const ask = (
    moment: Request['moment'],
    priority: Request['priority'],
    vars: Vars = {},
    tags: string[] = [],
    extra: Partial<Request> = {},
  ) => {
    const s = game.state;
    queue.push({
      moment,
      tags,
      vars: { crawler: leaderOf(s).name, depth: s.floor.depth, theme: s.floor.themeName, ...vars },
      priority,
      chance: 1,
      urgent: false,
      ...extra,
    });
  };

  const onEvent = (e: GameEvent): void => {
    const s = game.state;
    const me = leaderOf(s);
    const mine = (id: string | null) => id !== null && s.party.members.includes(id);
    switch (e.type) {
      case 'RunStarted': {
        lowHpWarned = false;
        safeSeenOnFloor = -1;
        stairsSeenOnFloor = -1;
        castSchools.clear();
        const p = past();
        const tags: string[] = [];
        const vars: Vars = { crawler: e.crawlerName };
        if (p.lastCrawler && p.lastCause) {
          tags.push('hasPast');
          vars.lastCrawler = p.lastCrawler;
          vars.lastCause = p.lastCause;
        }
        if (p.deaths >= 5) {
          tags.push('veteran');
          vars.deaths = p.deaths;
          vars.count = p.deaths + 1;
        }
        ask('runStart', 3, vars, tags);
        if (e.estateFrom) ask('estate', 2, { lastCrawler: e.estateFrom });
        break;
      }
      case 'FloorEntered':
        idleSaid = false;
        ask('floorEnter', 3, { depth: e.depth, theme: e.themeName }, [`depth${e.depth}`, e.themeId]);
        break;
      case 'TimerWarning':
        ask(e.stage === 'warning' ? 'timerWarning' : 'liquidation', 3);
        break;
      case 'CrawlerDied': {
        const tags: string[] = [];
        const vars: Vars = { crawler: e.name, cause: e.cause };
        if (e.cause === 'floor collapse' || e.cause === 'went down with the floor') tags.push('collapse');
        else if (e.cause.startsWith('their own')) tags.push('self');
        else if (!/^an? /.test(e.cause)) tags.push('status');
        if (s.party.boxes.length >= 2) {
          tags.push('boxes');
          vars.count = s.party.boxes.length;
        }
        ask('death', 3, vars, tags);
        break;
      }
      case 'RunCompleted':
        ask('runComplete', 3, { depth: e.depth });
        break;
      case 'AchievementEarned':
        ask('achievement', 3, {}, [], { achievementId: e.id });
        break;
      case 'LevelUp':
        ask('levelUp', 2, { level: e.level });
        break;
      case 'PerkChosen':
        ask('perk', 2, { perk: e.name });
        break;
      case 'SkillUp':
        if (e.technique) ask('technique', 2, { skill: e.name, technique: e.technique });
        break;
      case 'AbilityLearned':
        if (e.kind === 'spell' && e.source !== 'class') ask('spellLearned', 2, { spell: e.name });
        else if (e.kind === 'gadget') ask('gadget', 1, { item: article(`${e.name}`) }, [], { chance: 0.8, urgent: true });
        break;
      case 'AbilityLevelUp':
        ask('spellLevel', e.upgrade ? 2 : 1, { spell: e.name, level: e.level }, e.upgrade ? ['upgrade'] : [], { chance: e.upgrade ? 1 : 0.6 });
        break;
      case 'AbilityUsed':
        // The first time each school is used in a run gets a word.
        if (e.school && !castSchools.has(e.school)) {
          castSchools.add(e.school);
          ask('firstCast', 1, {}, [e.school], { urgent: true });
        }
        break;
      case 'ItemCrafted':
        ask('crafted', 1, { item: article(itemName(e.item)) }, [], { chance: 0.6 });
        break;
      case 'RecipeLearned':
        ask('recipe', 1, { item: article(e.name) }, [], { urgent: true });
        break;
      case 'ExperimentDone':
        if (!e.success) ask('experimentFailed', 1, {}, e.hurt > 0 ? ['hurt'] : [], { urgent: true });
        break;
      case 'LockPicked':
        ask('lockPicked', 1, {}, [e.success ? 'success' : 'fail'], { chance: e.success ? 0.8 : 0.5, urgent: true });
        break;
      case 'RebrandOffered':
        ask('rebrand', 3);
        break;
      case 'SpeciesChosen':
        ask('species', 3, { species: e.name }, e.wildcard ? [e.id, 'wildcard'] : [e.id]);
        break;
      case 'ClassChosen':
        ask('class', 3, { cls: e.name }, e.wildcard ? [e.id, 'wildcard'] : [e.id]);
        break;
      case 'CombatStarted': {
        lowHpWarned = false;
        const names = e.enemies.map((m) => m.name);
        const tags: string[] = [];
        if (names.length >= 4) tags.push('crowd');
        if (!me.equipment.mainHand && !e.ambush) tags.push('unarmed');
        ask(e.ambush ? 'ambush' : 'combatStart', 1, { enemy: crowd(names), count: names.length }, tags, { chance: e.ambush ? 0.7 : 0.6 });
        break;
      }
      case 'BossRevealed':
        ask('bossReveal', 3, { enemy: theName(e.name), title: e.title }, e.tier === 'floor' ? ['floor', e.bossId] : [e.bossId]);
        break;
      case 'BossPhase':
        ask('bossPhase', 3, { enemy: theName(e.name) }, [e.bossId]);
        break;
      case 'BossKilled': {
        const tags = [e.bossId];
        if (e.tier === 'floor') tags.push('floor');
        if (e.flawless) tags.push('flawless');
        ask('bossKill', 3, { enemy: theName(e.name) }, tags);
        break;
      }
      case 'EliteSpotted':
        ask('elite', 1, { enemy: theName(e.name) }, [e.elite], { chance: 0.7 });
        break;
      case 'AmbusherSprung':
        ask('ambushed', 2, { enemy: theName(e.name) }, e.spotted ? ['spotted'] : [], { urgent: true });
        break;
      case 'MobSummoned':
        ask('summoned', 1, { enemy: theName(e.byName), count: e.names.length }, [], { chance: 0.6 });
        break;
      case 'ThemeEvent':
        // Most of what a floor does is not worth a line. These are.
        if (['ticketTaken', 'ticketVoid', 'ruleBroken', 'tideIn', 'sweptAway', 'fireStarted'].includes(e.what) || (e.what === 'valveVented' && (e.count ?? 0) > 0) || (e.what === 'valveBurst' && e.tone === 'hurt')) {
          ask('themeRule', e.what === 'ruleBroken' ? 2 : 1, e.count !== undefined ? { count: e.count } : {}, [e.what], { chance: e.what === 'ruleBroken' || e.what === 'ticketVoid' ? 1 : 0.6 });
        }
        break;
      case 'MobKilled': {
        if (e.xp <= 0) break;
        if (e.boss) break;
        if (e.elite) {
          ask('eliteKill', 1, { enemy: theName(e.name) }, [e.elite], { chance: 0.8 });
          break;
        }
        const tags = [e.via];
        if (e.role) tags.push(e.role);
        const lastOne = !Object.values(s.actors).some((a) => a.faction === 'dungeon' && a.hp > 0 && a.aware && a.id !== e.actorId);
        if (lastOne && s.combat) tags.push('lastOne');
        const attack = me.attacks.find((a) => a.id === e.via);
        if (attack?.kind === 'ranged') tags.push('ranged');
        ask('kill', 1, { enemy: theName(e.name) }, tags, { chance: e.role === 'bruiser' ? 0.9 : lastOne ? 0.6 : 0.3 });
        break;
      }
      case 'CombatEnded':
        if (e.outcome === 'fled') ask('fled', 1, {}, [], { urgent: true });
        else if (e.outcome === 'safe') ask('sanctuary', 1, {}, [], { urgent: true });
        break;
      case 'TelegraphStarted':
        ask('slamWarning', 1, { enemy: theName(e.name) }, [], { chance: 0.4 });
        break;
      case 'ActorDamaged':
        if (!e.targetIsParty) break;
        if (e.kind === 'area') ask('slamHit', 1, { count: e.amount }, [], { chance: 0.7 });
        if (e.kind === 'item' && mine(e.byId)) ask('selfBlast', 1, { count: e.amount }, [], { chance: 0.8, urgent: true });
        break;
      case 'AttackHit':
        if (e.targetIsParty) {
          if (e.damage >= me.hpMax * 0.22 && !e.killed) {
            ask('bigHit', 1, { enemy: theName(e.attackerName), count: e.damage }, [], { chance: 0.6 });
          }
          if (!e.killed && !lowHpWarned && me.hp > 0 && me.hp <= me.hpMax * 0.25) {
            lowHpWarned = true;
            ask('lowHp', 1, {}, [], { urgent: true });
          }
        }
        break;
      case 'AttackMissed':
        if (mine(e.attackerId)) ask('miss', 1, { enemy: theName(e.targetName) }, [], { chance: 0.15 });
        break;
      case 'ReinforcementsArrived':
        ask('reinforcements', 1, { enemy: crowd(e.names), count: e.names.length }, [], { chance: 0.6 });
        break;
      case 'MobSpotted':
        if (s.mode === 'explore') ask('spotted', 1, { enemy: article(e.name) }, [], { chance: 0.2 });
        break;
      case 'SafeRoomEntered': {
        const first = safeSeenOnFloor !== s.floor.depth;
        safeSeenOnFloor = s.floor.depth;
        const boxes = s.party.boxes.length;
        ask('safeEnter', first ? 2 : 1, { count: boxes }, boxes > 0 ? ['boxes'] : [], { chance: first ? 1 : 0.3 });
        break;
      }
      case 'SafeRoomLeft':
        ask('safeLeave', 1, {}, [], { chance: 0.4 });
        break;
      case 'BoxOpened': {
        const tags: string[] = [e.box.tier];
        if (e.items.some((it) => findItemDef(it.defId)?.sig)) tags.push('signature');
        else if (tierRank(e.box.tier) >= tierRank('prime')) tags.push('good');
        ask('boxOpened', 2, { item: describeLoot(e.items), tier: TIER_NAMES[e.box.tier], box: e.box.reason }, tags);
        break;
      }
      case 'BoxesVoided':
        ask('boxesVoided', 2, { count: e.count });
        break;
      case 'PickedUp':
        if (e.pickup.kind !== 'item' || !mine(e.actorId)) break;
        // He does not know what it is either, until somebody finds out.
        if (e.pickup.item.unidentified) ask('itemFound', 1, { item: itemName(e.pickup.item) }, [], { chance: 0.4 });
        else if (findItemDef(e.pickup.item.defId)?.sig) ask('itemFound', 2, { item: itemName(e.pickup.item) }, ['signature']);
        else if (findItemDef(e.pickup.item.defId)?.kind !== 'consumable') ask('itemFound', 1, { item: itemName(e.pickup.item) }, [], { chance: 0.4 });
        break;
      case 'LootDropped':
        ask('lootDrop', 1, { item: itemName(e.item) }, [], { chance: 0.4 });
        break;
      case 'ItemEquipped': {
        const bound = !!findItemDef(e.item.defId)?.bound;
        ask('equip', bound ? 2 : 1, { item: itemName(e.item) }, bound ? ['bound'] : [], { chance: bound ? 1 : 0.3 });
        break;
      }
      case 'DoorLockedBump':
        ask('lockedDoor', 1, {}, [], { chance: 0.5 });
        break;
      case 'ActionRefused':
        // Once a floor: walking past the same thing on the floor is not news the second time.
        if (e.reason.startsWith('Your bag is full') && bagFullOnFloor !== s.floor.depth) {
          bagFullOnFloor = s.floor.depth;
          ask('bagFull', 1, {}, [], { urgent: true });
        }
        break;
      case 'StairsReached':
        if (mine(e.actorId) && stairsSeenOnFloor !== s.floor.depth && s.mode === 'explore') {
          stairsSeenOnFloor = s.floor.depth;
          ask('stairs', 1, {}, [], { chance: 0.8 });
        }
        break;
      case 'SignatureTriggered':
        if (e.sig === 'understudy' || e.sig === 'collapse_insurance' || e.sig === 'golden_parachute') {
          ask('signature', 2, {}, [e.sig]);
        } else if (e.sig === 'applause') {
          ask('signature', 2, { count: e.count ?? 0 }, [e.sig]);
        }
        break;
      case 'Rested':
        ask('rest', 1, { count: e.amount }, e.amount === 0 ? ['full'] : [], { chance: 0.8, urgent: true });
        break;
      case 'SegmentStarted': {
        const moment = ({ flash_sale: 'segFlashSale', bounty: 'segBounty', sweeps: 'segSweeps', airdrop: 'segAirdrop', night_special: 'segNight' } as const)[e.id as 'bounty'];
        if (moment) ask(moment, 3, {}, [], { urgent: true });
        break;
      }
      case 'SegmentEnded':
        if (e.outcome !== 'over') ask(e.outcome === 'won' ? 'segWon' : 'segLost', 2);
        break;
      case 'PollOpened':
        ask('pollOpen', 3, {}, [], { urgent: true });
        break;
      case 'PollLeaned':
        ask('pollLeaned', 2);
        break;
      case 'PollClosed':
        ask(e.kind === 'gift' ? 'pollGift' : e.kind === 'nasty' ? 'pollNasty' : 'pollClock', 3, {}, [], { urgent: true });
        break;
      case 'StraySpotted':
        ask('strayFound', 2, { pet: e.kind }, [], { urgent: true });
        break;
      case 'CompanionAdopted':
        ask('petAdopted', 3, { pet: e.name });
        break;
      case 'CompanionDown':
        ask('petDown', 3, { pet: e.name });
        break;
      case 'CompanionFans':
        ask('petFans', 2, { pet: e.name });
        break;
      case 'RivalSpotted':
        ask('rivalSpotted', 2, { rival: e.name }, [e.kind], { urgent: true });
        break;
      case 'RivalStalking':
        ask('rivalStalking', 2, { rival: e.name }, [], { urgent: true });
        break;
      case 'RivalTurned':
        ask('rivalTurned', 3, { rival: e.name }, [e.by]);
        break;
      case 'RivalKilled':
        ask('rivalKilled', 3, { rival: e.name }, e.wronged ? ['wronged'] : []);
        break;
      case 'RivalDied':
        ask('rivalDied', 1, { rival: e.name }, [], { chance: 0.7 });
        break;
      case 'RivalDescended':
        if (e.bet > 0) ask('rivalDescended', 2, { rival: e.name }, ['bet']);
        else ask('rivalDescended', 1, { rival: e.name }, [], { chance: e.first ? 0.8 : 0.3 });
        break;
      case 'RaceWon':
        ask('raceWon', 2, { rival: e.name, credits: e.winnings });
        break;
      case 'ShopVisited':
        if (e.first) ask('shop', 1, { vendor: vendorDef(e.vendor).name }, [], { chance: 0.7, urgent: true });
        break;
      case 'ItemBought':
        ask('shopBuy', 1, { item: article(itemName(e.item)), credits: e.price, vendor: vendorDef(e.vendor).name }, e.price === 0 ? ['free'] : [], { chance: 0.4 });
        break;
      case 'ItemSold':
        ask('shopSell', 1, { item: itemName(e.item), credits: e.price, vendor: vendorDef(e.vendor).name }, [], { chance: 0.4 });
        break;
      case 'ItemIdentified': {
        const sig = !!findItemDef(e.item.defId)?.sig;
        const tags = e.flawed ? ['flawed'] : sig ? ['signature'] : [e.how];
        ask('identify', e.flawed || sig ? 2 : 1, { item: article(itemName(e.item)) }, tags, { chance: 0.6, urgent: true });
        break;
      }
      case 'ItemRefitted':
      case 'ItemTinkered':
        ask('bench', 1, { item: itemName(e.item), credits: e.cost }, [], { chance: 0.5 });
        break;
      case 'BoxAwarded':
        if (e.box.source === 'fan') {
          ask('fanBox', 2, { followers: s.party.followers.toLocaleString('en-US'), tier: TIER_NAMES[e.box.tier] });
        } else if (e.box.source === 'sponsor') {
          ask('sponsorBox', 2, { sponsor: e.box.reason });
        }
        break;
      case 'FanRequestMade':
        ask('fanRequest', 2, { fan: e.fan, request: e.text });
        break;
      case 'FanRequestDone':
        ask('requestDone', 2, { fan: e.fan, request: e.text });
        break;
      case 'FanRequestFailed':
        ask('requestFailed', 1, { fan: e.fan, request: e.text }, [], { chance: 0.7, urgent: true });
        break;
      case 'AudienceBored':
        // One remark about standing still is plenty.
        if (e.why === 'idle') idleSaid = true;
        ask('bored', 1, { attack: e.detail, viewers: s.party.viewers.toLocaleString('en-US') }, [e.why], { urgent: true });
        break;
      case 'ViewersChanged': {
        // Only the big swings are worth a word.
        const big = Math.abs(e.delta) >= Math.max(80, e.viewers * 0.2);
        if (big && s.mode !== 'intermission') {
          ask('crowd', 1, { count: Math.abs(e.delta).toLocaleString('en-US'), viewers: e.viewers.toLocaleString('en-US') }, [e.delta > 0 ? 'up' : 'down'], { chance: 0.5 });
        }
        break;
      }
      case 'IntermissionStarted':
        ask(
          'intermission',
          3,
          {
            depth: e.depth,
            viewers: e.viewers.toLocaleString('en-US'),
            followers: e.followers.toLocaleString('en-US'),
            count: e.followersDelta.toLocaleString('en-US'),
            credits: e.timeBonus,
          },
          (s.intermission?.offers.length ?? 0) > 0 ? ['sponsors'] : [],
        );
        break;
      case 'VoteNudged':
        ask('voteNudged', 2, { mutator: e.name, count: e.points }, [e.changed ? 'changed' : 'same']);
        break;
      case 'MutatorChosen':
        ask('mutator', 2, { mutator: e.name }, e.nudged ? [e.id, 'nudged'] : [e.id]);
        break;
      case 'SponsorSigned':
        ask('sponsorSigned', 2, { sponsor: e.name }, [e.id]);
        break;
      case 'SponsorLost':
        ask('sponsorLost', e.reason === 'breach' ? 3 : 2, { sponsor: e.name, count: e.followersLost.toLocaleString('en-US') }, [e.reason]);
        break;
      case 'ItemRepossessed':
        ask('repossessed', 2, { item: trueName(e.item), sponsor: e.by }, [e.by === 'The Fine Print' ? 'finePrint' : 'sponsor']);
        break;
      case 'ActorMoved':
        if (mine(e.actorId)) idleSaid = false;
        break;
      case 'ClockSecond':
        // Thirty seconds of nothing is worth a remark. A minute is worth an achievement.
        if (!idleSaid && (s.achievements.counters['run:idleSec'] ?? 0) >= 30) {
          idleSaid = true;
          ask('idle', 1, {}, [], { urgent: true });
        }
        break;
      default:
        break;
    }
  };

  const speak = (req: Request): boolean => {
    const line = chooseLine(game.state, req);
    if (!line) return false;
    // The floor the line was about goes too: a recording of a line that says the number is one per floor.
    const depth = typeof req.vars.depth === 'number' ? req.vars.depth : undefined;
    game.events.emit({ type: 'NarratorSpoke', text: line.text, major: req.priority === 3, moment: req.moment, line: line.key, depth });
    return true;
  };

  const onSettled = (): void => {
    if (queue.length === 0) return;
    const pending = queue;
    queue = [];
    const s = game.state;
    const highlightsOnly = settings().frequency === 'highlights';

    // One remark per kind of moment in a step: opening ten boxes gets one comment, on the best of them.
    const always: Request[] = [];
    for (const req of pending) {
      if (req.priority === 1) continue;
      if (req.priority === 2 && highlightsOnly) continue;
      const twin = req.moment === 'achievement' ? -1 : always.findIndex((r) => r.moment === req.moment);
      if (twin >= 0) always[twin] = req;
      else always.push(req);
    }
    let spoke = false;
    for (const req of always) spoke = speak(req) || spoke;
    if (spoke || highlightsOnly) return;

    // Nothing important happened: maybe one bit of colour.
    const rng = new Rng(s.rng.narrator);
    const quiet = s.timeMs - s.narrator.lastAmbientMs >= AMBIENT_GAP_MS;
    const ambient = pending.filter((r) => r.priority === 1 && (r.urgent || quiet) && rng.chance(r.chance));
    if (ambient.length === 0) return;
    const urgent = ambient.filter((r) => r.urgent);
    const choice = urgent.length > 0 ? urgent[urgent.length - 1]! : ambient[ambient.length - 1]!;
    if (speak(choice)) s.narrator.lastAmbientMs = s.timeMs;
  };

  const stopEvents = game.events.onAny(onEvent);
  const stopSettled = game.onSettled(onSettled);
  return () => {
    stopEvents();
    stopSettled();
  };
}
