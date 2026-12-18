import { describe, expect, it } from 'vitest';
import { floorTimerMs, Game, MAX_DEPTH } from '../src/core/game';
import { NEVER_COLLAPSES } from '../src/core/rules';
import { serialize } from '../src/core/save';
import { Tile, tileDef } from '../src/core/tiles';
import { leaderOf, tileAt } from '../src/core/types';
import { descend, openArena, record, run, useArt } from './helpers';

describe('new run', () => {
  it('is identical for the same seed and different for another', () => {
    expect(serialize(Game.newRun('alpha').state)).toBe(serialize(Game.newRun('alpha').state));
    expect(serialize(Game.newRun('alpha').state)).not.toBe(serialize(Game.newRun('beta').state));
  });

  it('starts on floor 1 with a full timer and the leader on the entry', () => {
    const s = Game.newRun('start').state;
    expect(s.floor.depth).toBe(1);
    expect(s.mode).toBe('explore');
    expect(s.clock.remainingMs).toBe(floorTimerMs(1));
    expect(floorTimerMs(1)).toBe(11 * 60_000);
    expect(floorTimerMs(5)).toBe(13 * 60_000);
    expect(leaderOf(s).pos).toEqual(s.floor.entry);
    expect(s.party.members).toEqual([s.party.leader]);
    expect(s.party.keyRing).toEqual([]);
  });

  it('starts with only the area around the entry explored', () => {
    const f = Game.newRun('fog').state.floor;
    const explored = f.explored.reduce((n, v) => n + v, 0);
    expect(f.explored[f.entry.y * f.width + f.entry.x]).toBe(1);
    expect(explored).toBeGreaterThan(8);
    expect(explored).toBeLessThan(f.tiles.length / 4);
    expect(Array.from(f.explored)).toEqual(Array.from(f.visible));
  });

  it('draws five distinct themes inside their depth bands', async () => {
    const { themeById } = await import('../src/content/themes');
    for (let i = 0; i < 50; i++) {
      const order = Game.newRun(`themes-${i}`).state.themeOrder;
      expect(order).toHaveLength(MAX_DEPTH);
      expect(new Set(order).size).toBe(MAX_DEPTH);
      order.forEach((id, index) => {
        const t = themeById(id);
        expect(index + 1).toBeGreaterThanOrEqual(t.minDepth);
        expect(index + 1).toBeLessThanOrEqual(t.maxDepth);
      });
    }
  });

  it('announces the run and the floor', () => {
    const game = Game.newRun('announce');
    const events = record(game);
    game.announce();
    // The run and the floor come first. The audience and the fans may have something to add after.
    expect(events.map((e) => e.type).slice(0, 2)).toEqual(['RunStarted', 'FloorEntered']);
  });
});

describe('movement', () => {
  it('moves at the actor speed while a direction is held', () => {
    const game = Game.newRun('move');
    openArena(game);
    const id = game.state.party.leader;
    game.dispatch({ type: 'SetMoveIntent', actorId: id, dx: 1, dy: 0 });
    run(game, 1000);
    // 8 tiles per second.
    expect(leaderOf(game.state).pos).toEqual({ x: 10, y: 2 });
    run(game, 4000);
    expect(leaderOf(game.state).pos).toEqual({ x: 42, y: 2 });
  });

  it('takes exactly one step for a tap that starts and ends between ticks', () => {
    const game = Game.newRun('tap');
    openArena(game);
    const id = game.state.party.leader;
    game.dispatch({ type: 'SetMoveIntent', actorId: id, dx: 0, dy: 1 });
    game.dispatch({ type: 'ClearMoveIntent', actorId: id });
    run(game, 1000);
    expect(leaderOf(game.state).pos).toEqual({ x: 2, y: 3 });
  });

  it('stops at walls and emits a move event per step', () => {
    const game = Game.newRun('walls');
    openArena(game, 10, 8);
    const events = record(game);
    const id = game.state.party.leader;
    game.dispatch({ type: 'SetMoveIntent', actorId: id, dx: -1, dy: 0 });
    run(game, 2000);
    expect(leaderOf(game.state).pos).toEqual({ x: 1, y: 2 });
    expect(events.filter((e) => e.type === 'ActorMoved')).toHaveLength(1);
  });

  it('slides along a wall on a blocked diagonal and never cuts corners', () => {
    const game = Game.newRun('slide');
    useArt(game, ['########', '#....#.#', '#.@....#', '#......#', '########']);
    const s = game.state;
    const id = s.party.leader;
    // Up-right: the tile to the right is open, straight up is open, but the diagonal
    // target is fine too, so this is a clean diagonal.
    game.dispatch({ type: 'SetMoveIntent', actorId: id, dx: 1, dy: -1 });
    game.dispatch({ type: 'ClearMoveIntent', actorId: id });
    run(game, 500);
    expect(leaderOf(s).pos).toEqual({ x: 3, y: 1 });
    // Up-right again from the top row: up is wall, so it slides right.
    game.dispatch({ type: 'SetMoveIntent', actorId: id, dx: 1, dy: -1 });
    game.dispatch({ type: 'ClearMoveIntent', actorId: id });
    run(game, 500);
    expect(leaderOf(s).pos).toEqual({ x: 4, y: 1 });
    // Down-right past the pillar at (5,1): right is blocked, so it steps down, not through the corner.
    game.dispatch({ type: 'SetMoveIntent', actorId: id, dx: 1, dy: 1 });
    game.dispatch({ type: 'ClearMoveIntent', actorId: id });
    run(game, 500);
    expect(leaderOf(s).pos).toEqual({ x: 4, y: 2 });
  });

  it('never leaves walkable ground on a real floor', () => {
    const game = Game.newRun('real-floor');
    const s = game.state;
    const id = s.party.leader;
    const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const;
    for (let i = 0; i < 60; i++) {
      const [dx, dy] = dirs[i % dirs.length]!;
      game.dispatch({ type: 'SetMoveIntent', actorId: id, dx, dy });
      run(game, 700);
      const p = leaderOf(s).pos;
      expect(tileDef(tileAt(s.floor, p.x, p.y)).walkable).toBe(true);
      expect(s.floor.explored[p.y * s.floor.width + p.x]).toBe(1);
    }
  });
});

describe('fog of war', () => {
  it('reveals more of the floor as the crawler moves, and never forgets', () => {
    const game = Game.newRun('explore');
    useArt(game, [
      '####################################',
      '#@.................................#',
      '####################################',
    ]);
    const f = game.state.floor;
    const at = (x: number) => 1 * f.width + x;
    expect(f.visible[at(10)]).toBe(1);
    expect(f.explored[at(30)]).toBe(0);
    game.dispatch({ type: 'SetMoveIntent', actorId: game.state.party.leader, dx: 1, dy: 0 });
    run(game, 3000);
    expect(leaderOf(game.state).pos.x).toBe(25);
    expect(f.explored[at(30)]).toBe(1);
    expect(f.explored[at(1)]).toBe(1); // remembered
    expect(f.visible[at(1)]).toBe(0); // but no longer in view
  });
});

describe('doors, keys and pickups', () => {
  it('opens a closed door by walking into it, which takes one step of time', () => {
    const game = Game.newRun('door');
    useArt(game, ['#######', '#@+...#', '#######']);
    const events = record(game);
    const s = game.state;
    expect(s.floor.visible[1 * 7 + 4]).toBe(0);
    game.dispatch({ type: 'SetMoveIntent', actorId: s.party.leader, dx: 1, dy: 0 });
    run(game, 50);
    expect(tileAt(s.floor, 2, 1)).toBe(Tile.DoorOpen);
    expect(leaderOf(s).pos).toEqual({ x: 1, y: 1 });
    expect(s.floor.visible[1 * 7 + 4]).toBe(1); // can see through it now
    run(game, 100);
    expect(leaderOf(s).pos).toEqual({ x: 1, y: 1 }); // still paying for the door
    run(game, 100);
    expect(leaderOf(s).pos).toEqual({ x: 2, y: 1 });
    expect(events.filter((e) => e.type === 'DoorOpened')).toHaveLength(1);
  });

  it('keeps a locked door shut without its key, and says so once', () => {
    const game = Game.newRun('locked');
    useArt(game, ['#######', '#@R...#', '#######']);
    const events = record(game);
    const s = game.state;
    game.dispatch({ type: 'SetMoveIntent', actorId: s.party.leader, dx: 1, dy: 0 });
    run(game, 2000);
    expect(leaderOf(s).pos).toEqual({ x: 1, y: 1 });
    expect(tileAt(s.floor, 2, 1)).toBe(Tile.DoorLocked);
    const bumps = events.filter((e) => e.type === 'DoorLockedBump');
    expect(bumps).toHaveLength(1);
    expect(bumps[0]).toMatchObject({ keyId: 'red' });
    // Letting go and trying again reports it again.
    game.dispatch({ type: 'ClearMoveIntent', actorId: s.party.leader });
    game.dispatch({ type: 'SetMoveIntent', actorId: s.party.leader, dx: 1, dy: 0 });
    run(game, 200);
    expect(events.filter((e) => e.type === 'DoorLockedBump')).toHaveLength(2);
  });

  it('picks up a key by walking over it and then opens the matching lock', () => {
    const game = Game.newRun('key');
    useArt(game, ['########', '#@r$.R>#', '########']);
    const events = record(game);
    const s = game.state;
    game.dispatch({ type: 'SetMoveIntent', actorId: s.party.leader, dx: 1, dy: 0 });
    run(game, 3000);
    expect(s.party.keyRing).toEqual(['red']);
    expect(s.party.credits).toBe(10);
    expect(s.floor.pickups).toEqual([]);
    expect(s.floor.locks).toEqual({});
    expect(leaderOf(s).pos).toEqual({ x: 6, y: 1 });
    expect(events.filter((e) => e.type === 'PickedUp')).toHaveLength(2);
    expect(events.find((e) => e.type === 'DoorOpened')).toMatchObject({ unlockedWith: 'red' });
  });

  it('drops the keys when leaving the floor', () => {
    const game = Game.newRun('keys-reset');
    game.dispatch({ type: 'DevGiveKey', keyId: 'all' });
    expect(game.state.party.keyRing).toHaveLength(4);
    game.dispatch({ type: 'DevGotoFloor', depth: 2 });
    expect(game.state.party.keyRing).toEqual([]);
  });
});

describe('click to travel', () => {
  const art = ['#########', '#@..#...#', '#...+...#', '#...#..>#', '#########'];

  it('walks to an explored tile, opening doors on the way', () => {
    const game = Game.newRun('travel');
    useArt(game, art);
    const s = game.state;
    game.dispatch({ type: 'DevReveal' });
    game.dispatch({ type: 'TravelTo', actorId: s.party.leader, x: 7, y: 3 });
    expect(leaderOf(s).path).not.toBeNull();
    run(game, 3000);
    expect(leaderOf(s).pos).toEqual({ x: 7, y: 3 });
    expect(leaderOf(s).path).toBeNull();
    expect(tileAt(s.floor, 4, 2)).toBe(Tile.DoorOpen);
  });

  it('refuses to route through places not yet seen', () => {
    const game = Game.newRun('travel-fog');
    useArt(game, art);
    const s = game.state;
    game.dispatch({ type: 'TravelTo', actorId: s.party.leader, x: 7, y: 3 });
    expect(leaderOf(s).path).toBeNull();
  });

  it('is cancelled by taking the controls or by CancelTravel', () => {
    const game = Game.newRun('travel-cancel');
    openArena(game);
    const s = game.state;
    const id = s.party.leader;
    game.dispatch({ type: 'DevReveal' });
    game.dispatch({ type: 'TravelTo', actorId: id, x: 40, y: 10 });
    run(game, 500);
    game.dispatch({ type: 'CancelTravel', actorId: id });
    const stopped = { ...leaderOf(s).pos };
    run(game, 1000);
    expect(leaderOf(s).pos).toEqual(stopped);

    game.dispatch({ type: 'TravelTo', actorId: id, x: 40, y: 10 });
    game.dispatch({ type: 'SetMoveIntent', actorId: id, dx: -1, dy: 0 });
    expect(leaderOf(s).path).toBeNull();
  });
});

describe('floor clock', () => {
  it('counts down in exploration and stops while held', () => {
    const game = Game.newRun('clock');
    const start = game.state.clock.remainingMs;
    run(game, 3000);
    expect(game.state.clock.remainingMs).toBe(start - 3000);
    game.dispatch({ type: 'DevPauseClock', paused: true });
    run(game, 3000);
    expect(game.state.clock.remainingMs).toBe(start - 3000);
    game.dispatch({ type: 'DevPauseClock', paused: false });
    run(game, 1000);
    expect(game.state.clock.remainingMs).toBe(start - 4000);
  });

  it('warns once at three minutes and once at ninety seconds', () => {
    const game = Game.newRun('warnings');
    const events = record(game);
    game.dispatch({ type: 'DevSetClock', remainingMs: 181_000 });
    run(game, 2000);
    game.dispatch({ type: 'DevSetClock', remainingMs: 91_000 });
    run(game, 2000);
    const warnings = events.filter((e) => e.type === 'TimerWarning');
    expect(warnings.map((w) => (w.type === 'TimerWarning' ? w.stage : ''))).toEqual([
      'warning',
      'liquidation',
    ]);
    expect(game.state.clock.stage).toBe('liquidation');
  });

  it('kills a crawler still on the stairwell when the timer runs out, and then stops', () => {
    const game = Game.newRun('collapse');
    useArt(game, ['#####', '#>.@#', '#####']);
    const events = record(game);
    const s = game.state;
    game.dispatch({ type: 'DevTeleport', actorId: s.party.leader, x: 1, y: 1 });
    game.dispatch({ type: 'DevSetClock', remainingMs: 1000 });
    run(game, 3000);
    expect(s.mode).toBe('dead');
    expect(s.clock.remainingMs).toBe(0);
    expect(leaderOf(s).hp).toBe(0);
    expect(events.filter((e) => e.type === 'TimerExpired')).toHaveLength(1);
    const deaths = events.filter((e) => e.type === 'CrawlerDied');
    expect(deaths).toHaveLength(1);
    expect(deaths[0]).toMatchObject({ cause: 'floor collapse' });
    const tick = s.tick;
    run(game, 1000);
    expect(s.tick).toBe(tick);
  });
});

describe('liquidation', () => {
  // A corridor 20 steps long with the stairwell at the left end.
  const art = ['######################', '#>..................@#', '######################'];

  it('does nothing before ninety seconds', () => {
    const game = Game.newRun('liq-before');
    useArt(game, art);
    game.dispatch({ type: 'DevSetClock', remainingMs: 100_000 });
    run(game, 5000);
    expect(game.state.floor.collapseLimit).toBe(NEVER_COLLAPSES);
    expect(game.state.floor.tiles.includes(Tile.Collapsed)).toBe(false);
  });

  it('collapses the floor from the far end toward the stairwell, at a steady pace', () => {
    const game = Game.newRun('liq-wave');
    useArt(game, art);
    const s = game.state;
    game.dispatch({ type: 'DevTeleport', actorId: s.party.leader, x: 1, y: 1 });
    expect(s.floor.collapseMax).toBe(19);
    game.dispatch({ type: 'DevSetClock', remainingMs: 90_000 });
    run(game, 45_000);
    // Halfway through liquidation, the far half is gone and the near half stands.
    expect(tileAt(s.floor, 20, 1)).toBe(Tile.Collapsed);
    expect(tileAt(s.floor, 12, 1)).toBe(Tile.Collapsed);
    expect(tileAt(s.floor, 9, 1)).toBe(Tile.Floor);
    expect(tileAt(s.floor, 20, 0)).toBe(Tile.Collapsed); // walls go with it
    expect(tileAt(s.floor, 1, 1)).toBe(Tile.StairsDown);
    expect(s.mode).toBe('explore');
    run(game, 44_000);
    expect(tileAt(s.floor, 2, 1)).toBe(Tile.Collapsed);
    expect(tileAt(s.floor, 1, 1)).toBe(Tile.StairsDown); // the stairwell stands to the last second
    expect(s.mode).toBe('explore');
  });

  it('kills a crawler standing on a tile when it falls, and destroys pickups', () => {
    const game = Game.newRun('liq-death');
    // The credits sit on the farthest tile and fall first; the crawler's tile falls a few seconds later.
    useArt(game, ['######################', '#>.................@$#', '######################']);
    const events = record(game);
    const s = game.state;
    game.dispatch({ type: 'DevSetClock', remainingMs: 90_000 });
    run(game, 10_000);
    expect(s.mode).toBe('dead');
    expect(s.clock.remainingMs).toBeGreaterThan(70_000);
    expect(events.find((e) => e.type === 'CrawlerDied')).toMatchObject({ cause: 'went down with the floor' });
    expect(events.some((e) => e.type === 'TilesCollapsed')).toBe(true);
    expect(s.floor.pickups).toEqual([]);
  });

  it('can be outrun', () => {
    const game = Game.newRun('liq-escape');
    useArt(game, art);
    const s = game.state;
    game.dispatch({ type: 'DevSetClock', remainingMs: 90_000 });
    game.dispatch({ type: 'SetMoveIntent', actorId: s.party.leader, dx: -1, dy: 0 });
    run(game, 5000);
    expect(leaderOf(s).pos).toEqual({ x: 1, y: 1 });
    expect(s.mode).toBe('explore');
    descend(game);
    expect(s.floor.depth).toBe(2);
  });
});

describe('stairs and run end', () => {
  it('only descends from a stairwell, and reports the time left', () => {
    const game = Game.newRun('descend');
    const events = record(game);
    const id = game.state.party.leader;
    game.dispatch({ type: 'Descend', actorId: id });
    expect(game.state.floor.depth).toBe(1);

    run(game, 2000);
    const st = game.state.floor.stairs[0]!;
    game.dispatch({ type: 'DevTeleport', actorId: id, x: st.x, y: st.y });
    game.dispatch({ type: 'Descend', actorId: id });
    // Between floors there is an intermission. Nothing moves until the player says go.
    expect(game.state.mode).toBe('intermission');
    expect(game.state.floor.depth).toBe(1);
    game.dispatch({ type: 'Continue' });
    expect(game.state.mode).toBe('explore');
    expect(game.state.floor.depth).toBe(2);
    // The audience may have voted the timer shorter, but it starts full.
    expect(game.state.clock.remainingMs).toBe(game.state.clock.totalMs);
    expect(game.state.clock.totalMs).toBeLessThanOrEqual(floorTimerMs(2));
    expect(leaderOf(game.state).pos).toEqual(game.state.floor.entry);
    expect(events.find((e) => e.type === 'FloorCleared')).toMatchObject({
      depth: 1,
      remainingMs: floorTimerMs(1) - 2000,
    });
  });

  it('ends the run after the last floor', () => {
    const game = Game.newRun('finale');
    const events = record(game);
    const id = game.state.party.leader;
    for (let depth = 1; depth <= MAX_DEPTH; depth++) {
      expect(game.state.floor.depth).toBe(depth);
      const st = game.state.floor.stairs[0]!;
      game.dispatch({ type: 'DevTeleport', actorId: id, x: st.x, y: st.y });
      descend(game);
    }
    expect(game.state.floor.depth).toBe(MAX_DEPTH);
    expect(game.state.mode).toBe('ended');
    expect(events.filter((e) => e.type === 'RunCompleted')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'FloorEntered')).toHaveLength(MAX_DEPTH - 1);
  });

  it('builds the same floor whether reached by stairs or by a dev jump', () => {
    const a = Game.newRun('same-floor');
    const b = Game.newRun('same-floor');
    const st = a.state.floor.stairs[0]!;
    a.dispatch({ type: 'DevTeleport', actorId: a.state.party.leader, x: st.x, y: st.y });
    descend(a);
    b.dispatch({ type: 'DevGotoFloor', depth: 2 });
    expect(Array.from(a.state.floor.tiles)).toEqual(Array.from(b.state.floor.tiles));
  });
});
