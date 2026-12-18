import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { COVER_HALF, GUARD_PER_AP, xpToNextLevel } from '../src/core/rules';
import { deserialize, serialize } from '../src/core/save';
import { Tile } from '../src/core/tiles';
import { leaderOf, type Actor } from '../src/core/types';
import { chebyshev } from '../src/sim/actors';
import { attackOption, coverLevel, hitChance, mitigate, perceives, reach, STALEMATE_ROUNDS, startCombat } from '../src/sim/combat';
import { descend, openArena, passTurn, record, run, spawn, untilPartyTurn, useArt } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

function setup(rows: string[], seed = 'combat'): { game: Game; me: Actor; events: GameEvent[] } {
  const game = Game.newRun(seed);
  useArt(game, rows);
  return { game, me: leaderOf(game.state), events: record(game) };
}

/** Keep hitting until it is dead. The dice are seeded, but a test should not care which roll lands. */
function beatToDeath(game: Game, mob: Actor): void {
  const me = leaderOf(game.state);
  for (let n = 0; n < 200 && game.state.actors[mob.id]; n++) {
    me.ap = me.apMax;
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: mob.pos.x - me.pos.x, dy: mob.pos.y - me.pos.y });
  }
  expect(game.state.actors[mob.id]).toBeUndefined();
}

describe('noticing', () => {
  const corridor = ['###############', '#@............#', '###############'];

  it('starts a fight when a mob sees the crawler within its perception', () => {
    const { game, me, events } = setup(corridor);
    const mite = spawn(game, 'form_mite', 13, 1); // perception 6, 12 tiles away
    run(game, 500);
    expect(game.state.mode).toBe('explore');

    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 7, y: 1 });
    run(game, 100);
    expect(game.state.mode).toBe('combat');
    const started = of(events, 'CombatStarted')[0]!;
    expect(started.ambush).toBe(false);
    expect(started.enemies.map((e) => e.id)).toEqual([mite.id]);
    expect(mite.aware).toBe(true);
  });

  it('is shorter-sighted about a sneaking crawler', () => {
    const { game, me } = setup(corridor);
    const mite = spawn(game, 'form_mite', 13, 1);
    me.pos = { x: 8, y: 1 }; // 5 away
    expect(perceives(game.state, mite, me)).toBe(true);
    me.sneaking = true;
    expect(perceives(game.state, mite, me)).toBe(false);
    me.pos = { x: 10, y: 1 }; // 3 away: 60% of 6, rounded down
    expect(perceives(game.state, mite, me)).toBe(true);
  });

  it('lets a sneaking crawler walk right up to a sleeper, and wakes it for a careless one', () => {
    const { game, me } = setup(corridor);
    const mite = spawn(game, 'form_mite', 13, 1, 'asleep');
    me.pos = { x: 10, y: 1 };
    expect(perceives(game.state, mite, me)).toBe(false);
    me.pos = { x: 11, y: 1 };
    expect(perceives(game.state, mite, me)).toBe(true);
    me.sneaking = true;
    me.pos = { x: 12, y: 1 };
    expect(perceives(game.state, mite, me)).toBe(false);
  });

  it('does not see through walls', () => {
    const { game, me } = setup(['#######', '#@.#..#', '#######']);
    const mite = spawn(game, 'form_mite', 4, 1);
    expect(perceives(game.state, mite, me)).toBe(false);
    run(game, 500);
    expect(game.state.mode).toBe('explore');
  });

  it('halves movement speed while sneaking', () => {
    const game = Game.newRun('sneak-speed');
    openArena(game);
    const me = leaderOf(game.state);
    game.dispatch({ type: 'ToggleSneak', actorId: me.id });
    const x0 = me.pos.x;
    game.dispatch({ type: 'SetMoveIntent', actorId: me.id, dx: 1, dy: 0 });
    run(game, 2000);
    expect(me.pos.x - x0).toBe(8); // 4 tiles a second instead of 8
  });

  it('stops click-to-travel when something hostile comes into view', () => {
    const { game, me, events } = setup(['##########################', '#@.......................#', '##########################']);
    const mite = spawn(game, 'form_mite', 24, 1, 'asleep');
    game.state.floor.explored.fill(1);
    game.dispatch({ type: 'TravelTo', actorId: me.id, x: 20, y: 1 });
    run(game, 4000);
    // Sight reaches 10 tiles: the walk ends the moment the mite is seen, well short of the click.
    expect(of(events, 'MobSpotted').map((e) => e.actorId)).toEqual([mite.id]);
    expect(me.path).toBeNull();
    expect(me.pos.x).toBe(14);
    expect(game.state.mode).toBe('explore');
  });
});

describe('starting and stopping the clock', () => {
  it('holds the floor timer for the whole fight and releases it after', () => {
    const { game, me, events } = setup(['#########', '#@.....m#'.replace('m', '.'), '#########']);
    const mite = spawn(game, 'form_mite', 3, 1);
    run(game, 100);
    expect(game.state.mode).toBe('combat');
    expect(game.state.clock.pausedBy).toContain('combat');
    const before = game.state.clock.remainingMs;
    untilPartyTurn(game);
    run(game, 5000);
    expect(game.state.clock.remainingMs).toBe(before);

    mite.pos = { x: 2, y: 1 };
    beatToDeath(game, mite);
    expect(game.state.mode).toBe('explore');
    expect(game.state.combat).toBeNull();
    expect(game.state.clock.pausedBy).toEqual([]);
    expect(of(events, 'CombatEnded')[0]!.outcome).toBe('victory');
    run(game, 1000);
    expect(game.state.clock.remainingMs).toBe(before - 1000);
    expect(me.ap).toBe(me.apMax);
  });
});

describe('ambush', () => {
  it('gives the party the first round when it walks into a sleeper', () => {
    const { game, me, events } = setup(['#######', '#@....#', '#######']);
    const golem = spawn(game, 'queue_golem', 2, 1, 'asleep');
    me.sneaking = true;
    game.dispatch({ type: 'SetMoveIntent', actorId: me.id, dx: 1, dy: 0 });
    run(game, 100);
    game.dispatch({ type: 'ClearMoveIntent', actorId: me.id });

    expect(game.state.mode).toBe('combat');
    expect(of(events, 'CombatStarted')[0]!.ambush).toBe(true);
    expect(game.state.combat!.active).toBe(me.id);
    expect(me.pos).toEqual({ x: 1, y: 1 });
    expect(golem.behavior).toBe('guard');

    passTurn(game);
    const turns = of(events, 'TurnStarted').filter((e) => e.actorId === golem.id);
    expect(turns[0]!.skipped).toBe('surprised');
    expect(game.state.combat!.round).toBe(2);
    // Nothing touched the crawler in the round the golem lost.
    expect(of(events, 'AttackHit').length + of(events, 'AttackMissed').length).toBe(0);
  });

  it('starts one by clicking something unaware that is in throwing range', () => {
    const { game, me, events } = setup(['##########', '#@.......#', '##########']);
    spawn(game, 'queue_golem', 6, 1, 'asleep');
    game.dispatch({ type: 'TravelTo', actorId: me.id, x: 6, y: 1 });
    expect(game.state.mode).toBe('combat');
    expect(of(events, 'CombatStarted')[0]!.ambush).toBe(true);
    expect(me.pos).toEqual({ x: 1, y: 1 });
  });
});

describe('action points', () => {
  // The closet on the right holds an opponent that can reach nothing, so each
  // turn is only about what the test does.
  const arena = ['############', '#@.......#.#', '#........###', '#........###', '############'];

  function fight(rows = arena, closet = { x: 10, y: 1 }) {
    const ctx = setup(rows);
    const dummy = spawn(ctx.game, 'queue_golem', closet.x, closet.y, 'asleep');
    startCombat(ctx.game, dummy, false);
    untilPartyTurn(ctx.game);
    return { ...ctx, dummy };
  }

  it('charges one point a step and refuses steps that cannot be paid for', () => {
    const { game, me, events } = fight();
    expect(me.ap).toBe(6);
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 1 });
    expect(me.pos).toEqual({ x: 3, y: 2 });
    expect(me.ap).toBe(4);
    // Walls cost nothing and do nothing.
    me.pos = { x: 1, y: 1 };
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: -1, dy: 0 });
    expect(me.ap).toBe(4);
    expect(of(events, 'ActionRefused')).toHaveLength(0);
  });

  it('ends the turn by itself when the last point is spent', () => {
    const { game, me, events } = fight();
    for (let n = 0; n < 6; n++) game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    expect(me.pos.x).toBe(7);
    expect(of(events, 'TurnEnded').map((e) => e.actorId)).toEqual([me.id]);
    // A seventh press before the turn comes back round does nothing.
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: -1, dy: 0 });
    expect(me.pos.x).toBe(7);
  });

  it('walks a clicked route one tile at a time and charges for each', () => {
    const { game, me } = fight();
    game.dispatch({ type: 'CombatClick', actorId: me.id, x: 4, y: 3 });
    expect(game.state.combat!.path).toHaveLength(3);
    expect(me.pos).toEqual({ x: 1, y: 1 });
    run(game, 1000);
    expect(me.pos).toEqual({ x: 4, y: 3 });
    expect(me.ap).toBe(3);
  });

  it('refuses a click that is out of reach this turn', () => {
    const { game, me, events } = fight();
    game.state.floor.explored.fill(1);
    me.ap = 2;
    game.dispatch({ type: 'CombatClick', actorId: me.id, x: 6, y: 1 });
    expect(game.state.combat!.path).toBeNull();
    expect(of(events, 'ActionRefused')).toHaveLength(1);
  });

  it('shows the same reach the rules enforce', () => {
    const { game, me } = fight(['#########', '#@.%..#.#', '#..%..###', '#.....###', '#########'], { x: 7, y: 1 });
    me.ap = 3;
    const map = reach(game.state, me.pos, me.ap);
    const cost = (x: number, y: number) => map.get(y * game.state.floor.width + x)?.cost;
    expect(cost(2, 1)).toBe(1);
    expect(cost(3, 1)).toBeUndefined(); // clutter cannot be stood on
    expect(cost(4, 1)).toBeUndefined(); // and going round it is 5 steps
    expect(cost(2, 2)).toBe(1); // diagonals cost the same as straights
    expect(cost(3, 3)).toBe(3); // but never cut the corner of something solid
    expect(cost(4, 3)).toBeUndefined();
  });

  it('charges for an attack and refuses one that cannot be afforded', () => {
    const { game, me, events, dummy } = fight();
    dummy.pos = { x: 2, y: 1 };
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    expect(me.ap).toBe(3);
    expect(of(events, 'AttackHit').length + of(events, 'AttackMissed').length).toBe(1);
    me.ap = 2;
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    expect(me.ap).toBe(2);
    expect(of(events, 'ActionRefused')).toHaveLength(1);
  });

  it('turns unspent points into damage reduction until the next turn', () => {
    const { game, me } = fight();
    me.ap = 5;
    game.dispatch({ type: 'EndTurn', actorId: me.id });
    expect(me.guard).toBeCloseTo(5 * GUARD_PER_AP);
    expect(mitigate(me, 10, 'physical')).toBe(6);
    untilPartyTurn(game);
    expect(me.guard).toBe(0);
    expect(me.ap).toBe(me.apMax);
  });

  it('opens a door for one point', () => {
    const { game, me } = fight(['############', '#@+......#.#', '############'], { x: 10, y: 1 });
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    expect(game.state.floor.tiles[1 * 12 + 2]).toBe(Tile.DoorOpen);
    expect(me.ap).toBe(5);
    expect(me.pos).toEqual({ x: 1, y: 1 });
  });

  it('ignores commands for anyone whose turn it is not', () => {
    const { game, me, dummy } = fight();
    dummy.pos = { x: 8, y: 3 };
    game.dispatch({ type: 'CombatStep', actorId: dummy.id, dx: -1, dy: 0 });
    expect(dummy.pos).toEqual({ x: 8, y: 3 });
    dummy.pos = { x: 10, y: 1 };
    game.dispatch({ type: 'EndTurn', actorId: me.id });
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    expect(me.pos).toEqual({ x: 1, y: 1 });
  });
});

describe('to-hit and cover', () => {
  it('is accuracy less dodge for a punch, kept between 5 and 95', () => {
    const { game, me } = setup(['#####', '#@..#', '#####']);
    const mite = spawn(game, 'form_mite', 2, 1, 'asleep'); // dodge 5
    const punch = me.attacks.find((a) => a.kind === 'melee')!;
    expect(hitChance(game.state, me, mite, punch)).toBe(80);
    mite.dodge = 200;
    expect(hitChance(game.state, me, mite, punch)).toBe(5);
    mite.dodge = -200;
    expect(hitChance(game.state, me, mite, punch)).toBe(95);
  });

  it('gives half cover behind clutter, a corner or a body, and full cover behind two of them', () => {
    const { game, me } = setup([
      '###########',
      '#@..%.....#',
      '#.........#',
      '#.....#...#',
      '#.........#',
      '###########',
    ]);
    const s = game.state;
    const from = me.pos;
    expect(coverLevel(s, from, { x: 5, y: 1 })).toBe(1); // clutter in front of it
    expect(coverLevel(s, from, { x: 5, y: 2 })).toBe(0); // open floor
    expect(coverLevel(s, from, { x: 7, y: 3 })).toBe(1); // tucked behind the pillar's corner
    expect(coverLevel(s, { x: 9, y: 1 }, { x: 5, y: 1 })).toBe(0); // from the other side, nothing in the way
    expect(coverLevel(s, { x: 4, y: 2 }, { x: 5, y: 1 })).toBe(0); // adjacent: no cover up close

    spawn(game, 'form_mite', 3, 1, 'asleep');
    expect(coverLevel(s, from, { x: 5, y: 1 })).toBe(2); // clutter and a body
    expect(coverLevel(s, from, { x: 4, y: 2 })).toBe(0);
  });

  it('takes cover off a thrown attack but not off a punch', () => {
    const { game, me } = setup(['########', '#@..%m.#'.replace('m', '.'), '########']);
    const mite = spawn(game, 'form_mite', 5, 1, 'asleep');
    const option = attackOption(game.state, me, mite);
    if (!option.ok) throw new Error(option.reason);
    expect(option.attack.kind).toBe('ranged');
    expect(option.cover).toBe(1);
    expect(option.chance).toBe(option.attack.accuracy - mite.dodge - COVER_HALF);
  });

  it('says why an attack is not possible', () => {
    const { game, me } = setup(['############', '#@.....#...#', '#..........#', '############']);
    const far = spawn(game, 'form_mite', 10, 2, 'asleep');
    const hidden = spawn(game, 'form_mite', 8, 1, 'asleep');
    hidden.pos = { x: 6, y: 1 };
    const tooFar = attackOption(game.state, me, far);
    expect(tooFar.ok).toBe(false);
    hidden.pos = { x: 8, y: 1 };
    me.pos = { x: 4, y: 1 };
    const blocked = attackOption(game.state, me, hidden);
    expect(blocked).toEqual({ ok: false, reason: 'No line of sight.' });
  });

  it('applies resistance, then armour, then guard, and never less than 1', () => {
    const { game } = setup(['#####', '#@..#', '#####']);
    const jack = spawn(game, 'queue_golem', 3, 1, 'asleep'); // armour 1
    expect(mitigate(jack, 10, 'physical')).toBe(9);
    jack.resist = { fire: 1.5, cold: 0.5 };
    expect(mitigate(jack, 10, 'fire')).toBe(14);
    expect(mitigate(jack, 10, 'cold')).toBe(4);
    jack.guard = 0.5;
    expect(mitigate(jack, 10, 'physical')).toBe(5);
    expect(mitigate(jack, 1, 'cold')).toBe(1);
  });
});

describe('killing', () => {
  it('removes the mob, pays out experience and ends the fight when the last one drops', () => {
    const { game, me, events } = setup(['######', '#@...#', '######']);
    const mite = spawn(game, 'form_mite', 2, 1, 'asleep');
    mite.xpValue = xpToNextLevel(1);
    startCombat(game, mite, true);
    const punch = [...me.attacks[0]!.damage];
    beatToDeath(game, mite);

    const killed = of(events, 'MobKilled')[0]!;
    expect(killed.name).toBe('Form Mite');
    expect(killed.xp).toBe(xpToNextLevel(1));
    expect(game.state.stats.kills).toBe(1);
    expect(game.state.stats.damageDealt).toBeGreaterThanOrEqual(12);
    expect(game.state.mode).toBe('explore');

    expect(of(events, 'LevelUp')[0]!.level).toBe(2);
    expect(me.level).toBe(2);
    // Whatever is left over is what the kill's achievements were worth.
    expect(me.xp).toBeLessThan(xpToNextLevel(2));
    expect(me.attrPoints).toBe(2);
    expect(me.hpMax).toBe(90);
    expect(me.attacks[0]!.damage).toEqual([punch[0]! + 1, punch[1]! + 1]);
  });

  it('carries on against whoever is left', () => {
    const { game, events } = setup(['#######', '#@....#', '#.....#', '#######']);
    const a = spawn(game, 'form_mite', 2, 1, 'asleep');
    const b = spawn(game, 'form_mite', 2, 2, 'asleep');
    b.group = a.group;
    startCombat(game, a, true);
    expect(game.state.combat!.order).toHaveLength(3);
    beatToDeath(game, a);
    expect(game.state.mode).toBe('combat');
    expect(game.state.combat!.order).toHaveLength(2);
    expect(game.state.combat!.order).not.toContain(a.id);
    beatToDeath(game, b);
    expect(of(events, 'CombatEnded')).toHaveLength(1);
  });
});

describe('statuses', () => {
  const sealed = ['###########################', '#@........#...............#', '###########################'];

  it('bleeds at the start of each turn and then stops', () => {
    const { game, me, events } = setup(sealed);
    const far = spawn(game, 'form_mite', 25, 1, 'asleep');
    me.statuses = [{ id: 'bleed', turns: 2 }];
    startCombat(game, far, true);
    expect(me.hp).toBe(77);
    passTurn(game);
    expect(me.hp).toBe(74);
    expect(me.statuses).toEqual([]);
    expect(of(events, 'ActorDamaged').map((e) => e.source)).toEqual(['Bleeding', 'Bleeding']);
  });

  it('takes action points off the chilled and the whole turn off the stunned', () => {
    const { game, me, events } = setup(sealed);
    const far = spawn(game, 'form_mite', 25, 1, 'asleep');
    me.statuses = [{ id: 'chilled', turns: 1 }];
    far.statuses = [{ id: 'stunned', turns: 1 }];
    startCombat(game, far, false);
    untilPartyTurn(game);
    expect(me.ap).toBe(4);
    passTurn(game);
    const skipped = of(events, 'TurnStarted').filter((e) => e.actorId === far.id && e.skipped === 'stunned');
    expect(skipped).toHaveLength(1);
    expect(far.statuses).toEqual([]);
  });

  it('can kill, and says what did it', () => {
    const { game, me, events } = setup(sealed);
    const far = spawn(game, 'form_mite', 25, 1, 'asleep');
    me.hp = 2;
    me.statuses = [{ id: 'burning', turns: 3 }];
    startCombat(game, far, true);
    expect(game.state.mode).toBe('dead');
    expect(of(events, 'CrawlerDied')[0]!.cause).toBe('burned to death');
    expect(game.state.stats.causeOfDeath).toBe('burned to death');
    expect(game.state.combat).toBeNull();
  });
});

describe('telegraphed area attacks', () => {
  function windUp() {
    const ctx = setup(['#######', '#@....#', '#.....#', '#.....#', '#######']);
    const golem = spawn(ctx.game, 'queue_golem', 2, 1, 'asleep');
    startCombat(ctx.game, golem, true);
    golem.telegraph = {
      name: 'Now Serving',
      damage: [10, 10],
      damageType: 'physical',
      tiles: [{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 3, y: 1 }],
    };
    // Ambush only costs it round 1; get that out of the way with nothing spent on guarding.
    ctx.game.state.combat!.ambush = false;
    ctx.me.ap = 0;
    return { ...ctx, golem };
  }

  it('lands on whoever is still standing in it at the start of the owner turn', () => {
    const { game, me, events, golem } = windUp();
    passTurn(game);
    expect(of(events, 'TelegraphResolved')[0]!.hits).toBe(1);
    // The slam uses up most of the golem's turn, so it is the only thing that lands.
    expect(me.hp).toBe(70);
    expect(golem.telegraph).toBeNull();
  });

  it('misses a crawler who stepped out of it', () => {
    const { game, me, events } = windUp();
    me.pos = { x: 1, y: 3 };
    game.dispatch({ type: 'EndTurn', actorId: me.id });
    run(game, 50);
    expect(of(events, 'TelegraphResolved')[0]!.hits).toBe(0);
    expect(of(events, 'ActorDamaged')).toHaveLength(0);
  });

  it('hits the owner friends too, and the party gets the credit', () => {
    const { game, events } = windUp();
    const mite = spawn(game, 'form_mite', 3, 1, 'asleep');
    mite.hp = 1;
    leaderOf(game.state).pos = { x: 5, y: 3 };
    game.dispatch({ type: 'EndTurn', actorId: game.state.party.leader });
    run(game, 50);
    expect(game.state.actors[mite.id]).toBeUndefined();
    expect(of(events, 'MobKilled')[0]!.xp).toBeGreaterThan(0);
  });
});

describe('mob turns', () => {
  it('walks fodder up to the crawler and has it attack', () => {
    const { game, me, events } = setup(['###############', '#@............#', '###############']);
    const mite = spawn(game, 'form_mite', 13, 1, 'asleep');
    startCombat(game, mite, false);
    untilPartyTurn(game);
    for (let n = 0; n < 4; n++) passTurn(game);
    expect(chebyshev(mite.pos, me.pos)).toBe(1);
    const swings = [...of(events, 'AttackHit'), ...of(events, 'AttackMissed')].filter((e) => e.attackerId === mite.id);
    expect(swings.length).toBeGreaterThan(0);
    expect(swings[0]!.attackName).toBe('Nibble');
  });

  it('never spends more action points than a mob has', () => {
    const { game, events } = setup(['###############', '#@............#', '###############']);
    const mite = spawn(game, 'form_mite', 13, 1, 'asleep'); // 6 AP, 12 tiles off
    startCombat(game, mite, false);
    untilPartyTurn(game);
    if (game.state.combat!.round === 1 && of(events, 'ActorMoved').length === 0) passTurn(game);
    const moved = of(events, 'ActorMoved').filter((e) => e.actorId === mite.id);
    expect(moved).toHaveLength(6);
  });

  it('opens doors that are in its way', () => {
    const { game, me, events } = setup(['###########', '#@...+....#', '###########']);
    const mite = spawn(game, 'form_mite', 9, 1, 'asleep');
    startCombat(game, mite, false);
    untilPartyTurn(game);
    for (let n = 0; n < 4; n++) passTurn(game);
    expect(of(events, 'DoorOpened').map((e) => e.actorId)).toEqual([mite.id]);
    expect(chebyshev(mite.pos, me.pos)).toBe(1);
  });

  it('keeps a shooter at a distance and shooting', () => {
    const game = Game.newRun('ranged');
    openArena(game, 30, 12);
    const me = leaderOf(game.state);
    me.pos = { x: 10, y: 5 };
    const events = record(game);
    const drone = spawn(game, 'stapler_drone', 12, 5, 'asleep');
    startCombat(game, drone, false);
    untilPartyTurn(game);
    for (let n = 0; n < 3; n++) passTurn(game);
    expect(chebyshev(drone.pos, me.pos)).toBeGreaterThan(2);
    const shots = [...of(events, 'AttackHit'), ...of(events, 'AttackMissed')].filter((e) => e.attackerId === drone.id);
    expect(shots.length).toBeGreaterThanOrEqual(2);
  });

  it('has a skirmisher back off once it has hit', () => {
    const game = Game.newRun('skirmish');
    openArena(game, 30, 12);
    const me = leaderOf(game.state);
    me.pos = { x: 10, y: 5 };
    const clerk = spawn(game, 'disgruntled_clerk', 11, 5, 'asleep');
    const gaps: number[] = [];
    game.events.on('TurnEnded', (e) => {
      if (e.actorId === clerk.id) gaps.push(chebyshev(clerk.pos, me.pos));
    });
    startCombat(game, clerk, false);
    untilPartyTurn(game);
    if (gaps.length === 0) passTurn(game);
    // 7 AP next to its target: two attacks at 3 each, then one step away.
    expect(gaps[0]).toBe(2);
  });

  it('kills a crawler who cannot fight back, and records how', () => {
    const { game, me, events } = setup(['#####', '#@..#', '#####']);
    spawn(game, 'queue_golem', 2, 1);
    me.hp = 1;
    me.dodge = -500;
    run(game, 100);
    for (let n = 0; n < 60 && game.state.mode === 'combat'; n++) passTurn(game);
    expect(game.state.mode).toBe('dead');
    const died = of(events, 'CrawlerDied')[0]!;
    expect(died.cause).toMatch(/^a Queue Golem's (Shove|Now Serving)$/);
    expect(game.state.stats.causeOfDeath).toBe(died.cause);
    expect(game.state.stats.damageTaken).toBeGreaterThan(0);
    // Dead is dead: nothing more happens.
    const count = events.length;
    run(game, 2000);
    expect(events.length).toBe(count);
  });
});

describe('getting away and getting company', () => {
  const sealed = ['###########################', '#@........#...............#', '###########################'];

  it('ends the fight after two rounds out of sight and out of reach', () => {
    const { game, events } = setup(sealed);
    const far = spawn(game, 'form_mite', 25, 1, 'asleep');
    startCombat(game, far, false);
    untilPartyTurn(game);
    passTurn(game);
    expect(game.state.mode).toBe('combat');
    passTurn(game);
    expect(game.state.mode).toBe('explore');
    expect(of(events, 'CombatEnded')[0]!.outcome).toBe('fled');
    expect(far.aware).toBe(false);
    // It does not instantly notice again.
    expect(far.noticeCooldownMs).toBeGreaterThan(0);
  });

  it('brings in anything close enough to hear a round with fighting in it', () => {
    const { game, me, events } = setup(['#############', '#@..#.......#', '#...+.......#', '#############']);
    const victim = spawn(game, 'queue_golem', 2, 1, 'asleep');
    const neighbour = spawn(game, 'form_mite', 6, 1);
    startCombat(game, victim, true);
    expect(game.state.combat!.order).not.toContain(neighbour.id);
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    passTurn(game);
    expect(of(events, 'ReinforcementsArrived')[0]!.names).toEqual(['Form Mite']);
    expect(neighbour.aware).toBe(true);
    expect(game.state.combat!.order).toContain(neighbour.id);
  });

  it('does not bring in a neighbour with no way through the wall', () => {
    const { game, me, events } = setup(['#############', '#@..#.......#', '#...#.......#', '#############']);
    const victim = spawn(game, 'queue_golem', 2, 1, 'asleep');
    const neighbour = spawn(game, 'form_mite', 6, 2);
    startCombat(game, victim, true);
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    passTurn(game);
    expect(of(events, 'ReinforcementsArrived')).toHaveLength(0);
    expect(game.state.combat!.order).not.toContain(neighbour.id);
  });

  it('calls a fight off when nobody is in sight and nobody is getting hurt', () => {
    const { game, events } = setup(['###########', '#@..+.....#', '###########']);
    const far = spawn(game, 'form_mite', 6, 1, 'asleep');
    // Close enough to come, and never arriving: out cold for the duration.
    far.statuses.push({ id: 'stunned', turns: 99 });
    startCombat(game, far, false);
    untilPartyTurn(game);
    let rounds = 0;
    for (; rounds < STALEMATE_ROUNDS + 3 && game.state.mode === 'combat'; rounds++) passTurn(game);
    expect(rounds).toBeGreaterThan(3);
    expect(game.state.mode).toBe('explore');
    expect(of(events, 'CombatEnded')[0]!.outcome).toBe('fled');
  });

  it('leaves the neighbours alone when the round was quiet', () => {
    const { game, events } = setup(['###########################', '#@...#....#...............#', '###########################']);
    const far = spawn(game, 'form_mite', 25, 1, 'asleep');
    const neighbour = spawn(game, 'form_mite', 7, 1);
    startCombat(game, far, false);
    untilPartyTurn(game);
    passTurn(game);
    passTurn(game);
    expect(of(events, 'ReinforcementsArrived')).toHaveLength(0);
    expect(neighbour.aware).toBe(false);
  });

  it('lets the party leave by a stairwell on its own turn', () => {
    const { game, me, events } = setup(['#######', '#@>...#', '#######']);
    const golem = spawn(game, 'queue_golem', 4, 1, 'asleep');
    startCombat(game, golem, true);
    game.dispatch({ type: 'Descend', actorId: me.id });
    expect(game.state.floor.depth).toBe(1);
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    descend(game);
    expect(game.state.floor.depth).toBe(2);
    expect(game.state.mode).toBe('explore');
    expect(game.state.combat).toBeNull();
    expect(of(events, 'CombatEnded')[0]!.outcome).toBe('left');
    expect(game.state.actors[golem.id]).toBeUndefined();
  });
});

describe('stim patches', () => {
  it('go in the bag when walked over, and heal when used', () => {
    const { game, me, events } = setup(['#####', '#@!.#', '#####']);
    game.dispatch({ type: 'SetMoveIntent', actorId: me.id, dx: 1, dy: 0 });
    run(game, 100);
    game.dispatch({ type: 'ClearMoveIntent', actorId: me.id });
    expect(me.pos.x).toBe(2);
    expect(game.state.floor.pickups).toHaveLength(0);
    expect(me.inventory.map((it) => it.defId)).toEqual(['stim_patch']);
    expect(me.hp).toBe(80);

    me.hp = 70;
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: me.inventory[0]!.uid });
    expect(me.hp).toBe(80);
    expect(me.inventory).toHaveLength(0);
    expect(of(events, 'Healed')[0]!.amount).toBe(10);
  });
});

describe('determinism and saving', () => {
  function script(game: Game): void {
    const me = leaderOf(game.state);
    for (let n = 0; n < 6 && game.state.mode === 'combat'; n++) {
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
      passTurn(game);
    }
  }

  function arena(seed: string): Game {
    const game = Game.newRun(seed);
    useArt(game, ['############', '#@.........#', '#..........#', '############']);
    spawn(game, 'queue_golem', 3, 1, 'asleep');
    spawn(game, 'stapler_drone', 9, 2, 'asleep');
    return game;
  }

  it('plays out the same fight from the same seed and the same commands', () => {
    const a = arena('same');
    const b = arena('same');
    const ea = record(a);
    const eb = record(b);
    for (const g of [a, b]) {
      startCombat(g, Object.values(g.state.actors).find((m) => m.defId === 'queue_golem')!, false);
      untilPartyTurn(g);
      script(g);
    }
    expect(ea.length).toBeGreaterThan(10);
    expect(JSON.stringify(ea)).toBe(JSON.stringify(eb));
    expect(serialize(a.state)).toBe(serialize(b.state));
  });

  it('saves and loads in the middle of a fight and carries on identically', () => {
    const a = arena('midfight');
    startCombat(a, Object.values(a.state.actors).find((m) => m.defId === 'queue_golem')!, false);
    untilPartyTurn(a);
    passTurn(a);

    const saved = serialize(a.state);
    const b = new Game(deserialize(saved));
    expect(serialize(b.state)).toBe(saved);
    expect(b.state.combat!.active).toBe(a.state.combat!.active);

    script(a);
    script(b);
    expect(serialize(b.state)).toBe(serialize(a.state));
  });
});
