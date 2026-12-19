import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, achievementDef } from '../src/content/achievements';
import { AFFIXES } from '../src/content/affixes';
import { findItemDef, itemDef } from '../src/content/items';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { deserialize, serialize } from '../src/core/save';
import { TIERS, leaderOf, type Actor, type Box, type Tier } from '../src/core/types';
import { generateFloor } from '../src/gen/floorGen';
import { startCombat } from '../src/sim/combat';
import { rollBox, rollGear, tierRank } from '../src/sim/loot';
import { bagSize } from '../src/sim/traits';
import { give, passTurn, record, run, spawn, untilPartyTurn, useArt, wear } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

function setup(rows: string[], seed = 'boxes'): { game: Game; me: Actor; events: GameEvent[] } {
  const game = Game.newRun(seed);
  useArt(game, rows);
  return { game, me: leaderOf(game.state), events: record(game) };
}

// A hall with a safe room (S) at its east end, through a doorway.
const WITH_SAFE = [
  '##################',
  '#@.........#SSSS.#',
  '#..........SSSSS.#',
  '#..........#SSSS.#',
  '##################',
];

function walkTo(game: Game, x: number, y: number): void {
  game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x, y });
}

const isGear = (defId: string) => itemDef(defId).kind !== 'consumable';

describe('loot rolls', () => {
  const box = (tier: Tier, depth = 1): Box => ({ id: 1, source: 'crawler', tier, reason: 'test', depth });
  const roll = (tier: Tier, seed: string, depth = 1) => {
    let uid = 1;
    return rollBox(Rng.fromSeed(seed, 'loot'), box(tier, depth), () => uid++);
  };

  it('are the same for the same seed', () => {
    expect(roll('prime', 'a')).toEqual(roll('prime', 'a'));
    expect(JSON.stringify(roll('prime', 'a'))).not.toBe(JSON.stringify(roll('prime', 'b')));
  });

  it('hold what the tier promises', () => {
    for (let n = 0; n < 40; n++) {
      const seed = `tier-${n}`;
      const scrap = roll('scrap', seed);
      expect(scrap.items.every((it) => !isGear(it.defId))).toBe(true);
      expect(scrap.items.length).toBeGreaterThanOrEqual(1);

      const stock = roll('stock', seed);
      expect(stock.items.filter((it) => isGear(it.defId))).toHaveLength(1);

      const prime = roll('prime', seed);
      const gear = prime.items.filter((it) => isGear(it.defId));
      expect(gear).toHaveLength(2);
      expect(gear.some((it) => it.tier === 'prime')).toBe(true);

      const marquee = roll('marquee', seed);
      expect(marquee.items.some((it) => !!itemDef(it.defId).sig)).toBe(true);

      const apex = roll('apex', seed);
      expect(apex.items.filter((it) => isGear(it.defId))).toHaveLength(3);
      expect(apex.credits).toBeGreaterThan(marquee.credits * 0);
    }
  });

  it('pay more credits on deeper floors', () => {
    expect(roll('select', 'deep', 5).credits).toBeGreaterThan(roll('select', 'deep', 1).credits);
  });

  it('give uncommon gear one affix and rare gear a prefix and a suffix, all of which fit', () => {
    for (let n = 0; n < 200; n++) {
      const rng = Rng.fromSeed(`affix-${n}`, 'loot');
      const tier = TIERS[n % TIERS.length]!;
      const item = rollGear(rng, n, { tier, level: 1, signatureChance: 0 });
      const def = itemDef(item.defId);
      expect(def.sig, item.defId).toBeUndefined();
      // Gadgets are trinkets, and trinkets take no affixes.
      const want = def.kind === 'trinket' || tierRank(tier) < tierRank('select') ? 0 : tier === 'select' ? 1 : 2;
      expect(item.affixes, `${tier} ${item.defId}`).toHaveLength(want);
      const affixes = item.affixes.map((id) => AFFIXES.find((a) => a.id === id)!);
      if (want === 2) expect(affixes.map((a) => a.position).sort()).toEqual(['prefix', 'suffix']);
      for (const a of affixes) {
        expect(tierRank(a.minTier ?? 'scrap')).toBeLessThanOrEqual(tierRank(tier));
        if (a.on === 'weapon') expect(def.kind).toBe('weapon');
        if (a.on === 'armor') expect(def.kind).not.toBe('weapon');
      }
    }
  });

  it('never roll a rule-bender below the tier it needs, or one that is excluded', () => {
    const seen = new Set<string>();
    for (let n = 0; n < 400; n++) {
      const tier: Tier = n % 2 ? 'select' : 'marquee';
      const item = rollGear(Rng.fromSeed(`sig-${n}`, 'loot'), n, { tier, level: 1, signatureChance: 1, exclude: new Set(['the_intern']) });
      const def = itemDef(item.defId);
      expect(def.sig, item.defId).toBeTruthy();
      expect(tierRank(def.minTier ?? 'scrap')).toBeLessThanOrEqual(tierRank(tier));
      expect(item.defId).not.toBe('the_intern');
      seen.add(item.defId);
    }
    expect(seen.size).toBeGreaterThan(8);
  });

  it('scatter items about generated floors, all of them real', () => {
    let gear = 0;
    let consumables = 0;
    for (let depth = 1; depth <= 5; depth++) {
      const floor = generateFloor(`loot-floor-${depth}`, depth);
      const uids = new Set<number>();
      for (const p of floor.pickups) {
        if (p.kind !== 'item') continue;
        expect(findItemDef(p.item.defId), p.item.defId).toBeTruthy();
        expect(p.item.level).toBe(depth);
        expect(uids.has(p.item.uid)).toBe(false);
        uids.add(p.item.uid);
        if (isGear(p.item.defId)) gear++;
        else consumables++;
      }
    }
    expect(gear).toBeGreaterThan(0);
    expect(consumables).toBeGreaterThan(5);
  });
});

describe('boxes', () => {
  it('only open in a safe room', () => {
    const { game, me, events } = setup(WITH_SAFE);
    game.dispatch({ type: 'DevGiveBox', tier: 'stock' });
    expect(of(events, 'BoxAwarded')).toHaveLength(1);
    game.dispatch({ type: 'OpenBox' });
    expect(game.state.party.boxes).toHaveLength(1);
    expect(of(events, 'ActionRefused')[0]!.reason).toContain('only open in a safe room');

    walkTo(game, 13, 2);
    expect(game.state.inSafeRoom).toBe(true);
    game.dispatch({ type: 'OpenBox' });
    // The one that was there is open. Opening a first box earns another.
    expect(game.state.party.boxes.map((b) => b.reason)).toEqual(['Unboxing Video']);
    const opened = of(events, 'BoxOpened')[0]!;
    expect(opened.items.length).toBeGreaterThan(0);
    expect(me.inventory.length).toBeGreaterThan(0);
    expect(game.state.stats.boxesOpened).toBe(1);
    expect(game.state.achievements.earned).toContain('unboxing');
  });

  it('open all at once, and what does not fit goes on the pile, not the floor', () => {
    const { game, me, events } = setup(WITH_SAFE);
    while (me.inventory.length < bagSize(me) - 1) give(game, 'chair_leg');
    for (let i = 0; i < 4; i++) game.dispatch({ type: 'DevGiveBox', tier: 'prime' });
    walkTo(game, 13, 2);
    game.dispatch({ type: 'OpenAllBoxes' });
    expect(of(events, 'BoxOpened')).toHaveLength(4);
    expect(game.state.party.boxes.every((b) => b.reason !== 'Developer generosity')).toBe(true);
    expect(me.inventory.length).toBeLessThanOrEqual(bagSize(me));
    expect(game.state.floor.pickups.filter((p) => p.kind === 'item')).toHaveLength(0);
    expect(game.state.party.pile!.length).toBeGreaterThan(0);
    expect(game.state.party.credits).toBeGreaterThan(0);
  });

  it('never hand over a second copy of a rule-bender you already have', () => {
    const { game, me, events } = setup(WITH_SAFE);
    wear(game, 'the_intern');
    walkTo(game, 13, 2);
    for (let i = 0; i < 12; i++) {
      game.dispatch({ type: 'DevGiveBox', tier: 'marquee' });
      game.dispatch({ type: 'OpenBox' });
      for (const it of [...me.inventory]) game.dispatch({ type: 'DropItem', actorId: me.id, uid: it.uid });
    }
    const got = of(events, 'BoxOpened').flatMap((e) => e.items.map((it) => it.defId));
    expect(got).not.toContain('the_intern');
    expect(got.some((id) => !!itemDef(id).sig)).toBe(true);
  });

  it('survive a save', () => {
    const { game } = setup(WITH_SAFE);
    wear(game, 'crowbar', 'prime', ['sharpened', 'of_vigor']);
    give(game, 'stim_patch');
    game.dispatch({ type: 'DevGiveBox', tier: 'select' });
    const copy = new Game(deserialize(serialize(game.state)));
    expect(copy.state).toEqual(game.state);
    for (const g of [game, copy]) {
      g.dispatch({ type: 'DevTeleport', actorId: g.state.party.leader, x: 13, y: 2 });
      g.dispatch({ type: 'OpenBox' });
    }
    expect(serialize(copy.state)).toBe(serialize(game.state));
  });
});

describe('safe rooms', () => {
  it('hold the clock while you are inside', () => {
    const { game, events } = setup(WITH_SAFE);
    run(game, 1000);
    const before = game.state.clock.remainingMs;
    walkTo(game, 13, 2);
    expect(of(events, 'SafeRoomEntered')).toHaveLength(1);
    run(game, 3000);
    expect(game.state.clock.remainingMs).toBe(before);
    walkTo(game, 2, 2);
    expect(of(events, 'SafeRoomLeft')).toHaveLength(1);
    run(game, 1000);
    expect(game.state.clock.remainingMs).toBe(before - 1000);
  });

  it('end a fight the moment you step in, and nothing follows', () => {
    const { game, me, events } = setup(WITH_SAFE);
    walkTo(game, 9, 2);
    const golem = spawn(game, 'queue_golem', 5, 2);
    startCombat(game, golem, false);
    untilPartyTurn(game);
    me.ap = 6;
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    run(game, 500);
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    run(game, 500);
    expect(me.pos).toEqual({ x: 11, y: 2 });
    expect(game.state.mode).toBe('explore');
    expect(of(events, 'CombatEnded')[0]!.outcome).toBe('safe');
    expect(game.state.achievements.earned).toContain('safe_word');

    // It knows where you are. It still cannot come in, or start anything.
    run(game, 8000);
    expect(game.state.mode).toBe('explore');
    const inside = (a: Actor) => a.pos.x >= 11 && a.pos.x <= 15;
    expect(inside(golem)).toBe(false);
  });

  it('are no place to start a fight from', () => {
    const { game, me, events } = setup(WITH_SAFE);
    walkTo(game, 11, 2);
    const mite = spawn(game, 'form_mite', 10, 2, 'asleep');
    game.dispatch({ type: 'SetMoveIntent', actorId: me.id, dx: -1, dy: 0 });
    run(game, 300);
    game.dispatch({ type: 'ClearMoveIntent', actorId: me.id });
    expect(game.state.mode).toBe('explore');
    expect(mite.hp).toBe(mite.hpMax);
    expect(of(events, 'ActionRefused').some((e) => e.reason.includes('safe room'))).toBe(true);

    const bottle = give(game, 'molotov_mocktail');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: bottle.uid, x: 10, y: 2 });
    expect(game.state.mode).toBe('explore');
    expect(me.inventory).toHaveLength(1);
  });

  it('exist on every generated floor, with nothing living in them', () => {
    for (let depth = 1; depth <= 5; depth++) {
      const game = Game.newRun(`safe-${depth}`);
      game.dispatch({ type: 'DevGotoFloor', depth });
      const rooms = game.state.floor.rooms.filter((r) => r.kind === 'safe');
      expect(rooms.length).toBeGreaterThanOrEqual(depth >= 3 ? 2 : 1);
      for (const r of rooms) {
        const inside = Object.values(game.state.actors).filter(
          (a) => a.faction === 'dungeon' && a.pos.x >= r.x && a.pos.x < r.x + r.w && a.pos.y >= r.y && a.pos.y < r.y + r.h,
        );
        expect(inside).toEqual([]);
      }
    }
  });
});

describe('achievements', () => {
  const HALL = ['###############', '#@............#', '#.............#', '###############'];

  function kill(game: Game, mob: Actor): void {
    const me = leaderOf(game.state);
    mob.hp = 1;
    for (let n = 0; n < 80 && game.state.actors[mob.id]; n++) {
      me.ap = me.apMax;
      me.hp = me.hpMax;
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: mob.pos.x - me.pos.x, dy: mob.pos.y - me.pos.y });
    }
    expect(game.state.actors[mob.id]).toBeUndefined();
  }

  it('are well formed', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    expect(new Set(ACHIEVEMENTS.map((a) => a.name)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) {
      expect(a.lines, a.id).toHaveLength(3);
      expect(a.desc.length, a.id).toBeGreaterThan(5);
      // The crawler's name is the only thing BARKER can count on knowing here.
      for (const line of a.lines) expect(line.replaceAll('{crawler}', ''), a.id).not.toMatch(/[{}]/);
    }
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(50);
  });

  it('are announced after the thing that earned them, and pay a box of their tier', () => {
    const { game, events } = setup(HALL);
    const mite = spawn(game, 'form_mite', 2, 1);
    startCombat(game, mite, false);
    untilPartyTurn(game);
    kill(game, mite);
    const types = events.map((e) => e.type);
    const killed = types.indexOf('MobKilled');
    const earned = types.indexOf('AchievementEarned');
    expect(killed).toBeGreaterThanOrEqual(0);
    expect(earned).toBeGreaterThan(killed);
    expect(types[earned + 1]).toBe('BoxAwarded');
    const first = of(events, 'AchievementEarned')[0]!;
    expect(first.id).toBe('first_blood');
    const box = of(events, 'BoxAwarded')[0]!.box;
    expect(box).toMatchObject({ source: 'crawler', tier: achievementDef('first_blood')!.tier, reason: 'First Blood', depth: 1 });
  });

  it('are earned once a run', () => {
    const { game, events } = setup(HALL);
    for (let n = 0; n < 3; n++) {
      const mite = spawn(game, 'form_mite', 2, 1);
      startCombat(game, mite, false);
      untilPartyTurn(game);
      kill(game, mite);
    }
    expect(of(events, 'AchievementEarned').filter((e) => e.id === 'first_blood')).toHaveLength(1);
    expect(new Set(game.state.achievements.earned).size).toBe(game.state.achievements.earned.length);
  });

  it('count kills by turn, and forget the count when the turn is over', () => {
    const { game, events } = setup(HALL);
    const a = spawn(game, 'form_mite', 2, 1);
    const b = spawn(game, 'form_mite', 2, 2);
    const c = spawn(game, 'form_mite', 1, 2);
    startCombat(game, a, false);
    untilPartyTurn(game);
    kill(game, a);
    expect(game.state.achievements.counters['turn:kills']).toBe(1);
    passTurn(game);
    expect(game.state.achievements.counters['turn:kills']).toBeUndefined();
    expect(game.state.achievements.earned).not.toContain('bulk_discount');
    kill(game, b);
    kill(game, c);
    expect(of(events, 'AchievementEarned').map((e) => e.id)).toContain('bulk_discount');
  });

  it('notice gear and consumables', () => {
    const { game, me } = setup(HALL);
    wear(game, 'hard_hat');
    expect(game.state.achievements.earned).toContain('pants_optional');
    expect(game.state.achievements.earned).not.toContain('terms_and_conditions');
    wear(game, 'the_intern');
    expect(game.state.achievements.earned).toContain('terms_and_conditions');
    for (let n = 0; n < 10; n++) {
      me.hp = 10;
      game.dispatch({ type: 'UseItem', actorId: me.id, uid: give(game, 'stale_donut').uid });
    }
    expect(game.state.achievements.earned).toContain('self_medicating');
  });

  it('five boxes in hand is its own achievement', () => {
    const { game } = setup(HALL);
    for (let n = 0; n < 5; n++) game.dispatch({ type: 'DevGiveBox', tier: 'scrap' });
    expect(game.state.achievements.earned).toContain('hoarder');
    // The Hoarder box makes six.
    expect(game.state.party.boxes).toHaveLength(6);
  });

  it('standing about for a minute is noticed, but not in a safe room', () => {
    const idle = setup(HALL);
    run(idle.game, 61_000);
    expect(idle.game.state.achievements.earned).toContain('dead_air');

    const safe = setup(WITH_SAFE);
    walkTo(safe.game, 13, 2);
    run(safe.game, 61_000);
    expect(safe.game.state.achievements.earned).not.toContain('dead_air');
  });

  it('can be granted from the console, once', () => {
    const { game, events } = setup(HALL);
    game.dispatch({ type: 'DevGrantAchievement', id: 'season_finale' });
    game.dispatch({ type: 'DevGrantAchievement', id: 'season_finale' });
    game.dispatch({ type: 'DevGrantAchievement', id: 'no_such_thing' });
    expect(of(events, 'AchievementEarned').map((e) => e.id)).toEqual(['season_finale']);
  });
});
