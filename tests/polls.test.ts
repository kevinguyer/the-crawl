import { describe, expect, it } from 'vitest';
import { pollChoice } from '../src/content/polls';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { leaderOf } from '../src/core/types';
import { livingMobs } from '../src/sim/actors';
import { BLACKOUT_RADIUS, POLL_OPEN_MS, POLLS_PER_FLOOR, pollLeader, pollShares } from '../src/sim/polls';
import { record, spawn } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

/** A quiet floor with a vote just opened. */
function withPoll(seed = 'phone-in') {
  const game = Game.newRun(seed);
  game.dispatch({ type: 'DevKillMobs' });
  const events = record(game);
  game.dispatch({ type: 'DevPoll' });
  game.tick(50);
  const s = game.state;
  expect(s.poll).toBeTruthy();
  return { game, s, events, poll: s.poll! };
}

/** Make one option certain to win, and let the lines close. */
function win(game: Game, id: string) {
  const poll = game.state.poll!;
  poll.options[0] = { id, points: 1000 };
  poll.leftMs = 50;
  game.tick(50);
}

describe('the phone-in', () => {
  it('opens a vote a little way into a floor, with one option of each kind', () => {
    const game = Game.newRun('phone-in');
    game.dispatch({ type: 'DevKillMobs' });
    const events = record(game);
    expect(game.state.poll).toBeFalsy();
    for (let n = 0; n < 20 * 85 && !game.state.poll; n++) game.tick(50);
    const poll = game.state.poll!;
    expect(poll).toBeTruthy();
    expect(game.state.timeMs).toBeGreaterThanOrEqual(50_000);
    expect(poll.options.map((o) => pollChoice(o.id)!.kind)).toEqual(['gift', 'nasty', 'clock']);
    expect(poll.leftMs).toBeGreaterThan(POLL_OPEN_MS - 100);
    expect(pollShares(poll).reduce((a, b) => a + b, 0)).toBe(100);
    expect(of(events, 'PollOpened')).toHaveLength(1);
  });

  it('closes after thirty seconds of floor time, does what won, and holds no more than three a floor', () => {
    const { game, s, events } = withPoll();
    const lead = s.poll!.options[pollLeader(s.poll!)]!.id;
    for (let n = 0; n < 20 * 31 && s.poll; n++) game.tick(50);
    expect(s.poll).toBeNull();
    const closed = of(events, 'PollClosed');
    expect(closed).toHaveLength(1);
    expect(closed[0]!.id).toBe(lead);
    expect(closed[0]!.text.length).toBeGreaterThan(5);
    s.clock.remainingMs = s.clock.totalMs;
    for (let n = 0; n < 20 * 600; n++) {
      game.tick(50);
      s.clock.remainingMs = s.clock.totalMs;
    }
    expect(of(events, 'PollOpened').length).toBe(POLLS_PER_FLOOR);
  });

  it('is moved by kills, and by the crawler leaning on it once', () => {
    const { game, s, poll, events } = withPoll();
    const gift = poll.options[0]!;
    const before = gift.points;
    const mob = spawn(game, 'creeper_vine', s.floor.entry.x + 1, s.floor.entry.y);
    mob.hp = 0;
    game.kill(mob, 'a test', leaderOf(s));
    expect(gift.points).toBeGreaterThan(before);

    // Nobody listens to a crawler with no followers.
    poll.lean = 0;
    game.dispatch({ type: 'PollLean', optionId: gift.id });
    expect(poll.leaned).toBeNull();
    poll.lean = 20;
    const pts = gift.points;
    game.dispatch({ type: 'PollLean', optionId: gift.id });
    expect(gift.points).toBe(pts + 20);
    expect(poll.leaned).toBe(gift.id);
    game.dispatch({ type: 'PollLean', optionId: poll.options[1]!.id });
    expect(poll.leaned).toBe(gift.id);
    expect(of(events, 'PollLeaned')).toHaveLength(1);
  });

  it('pays out the kind ones', () => {
    for (const id of ['crate', 'medic', 'tips', 'overtime']) {
      const { game, s } = withPoll();
      const me = leaderOf(s);
      me.hp = 1;
      s.clock.remainingMs -= 120_000;
      const before = { boxes: s.party.boxes.length, credits: s.party.credits, clock: s.clock.remainingMs };
      win(game, id);
      if (id === 'crate') expect(s.party.boxes.some((b) => b.reason === 'the phone-in'), id).toBe(true);
      if (id === 'medic') expect(me.hp, id).toBeGreaterThan(1);
      if (id === 'tips') expect(s.party.credits, id).toBeGreaterThan(before.credits);
      if (id === 'overtime') expect(s.clock.remainingMs, id).toBeGreaterThan(before.clock + 40_000);
    }
  });

  it('does the cruel ones and the clock ones too', () => {
    {
      const { game, s } = withPoll();
      win(game, 'ambush');
      const mobs = livingMobs(s);
      expect(mobs.length).toBe(2);
      const me = leaderOf(s);
      for (const m of mobs) expect(Math.max(Math.abs(m.pos.x - me.pos.x), Math.abs(m.pos.y - me.pos.y))).toBeLessThanOrEqual(4);
      // They take a moment, and then it is a fight.
      expect(s.mode).toBe('explore');
      for (let n = 0; n < 200 && s.mode === 'explore'; n++) game.tick(50);
      expect(s.mode).toBe('combat');
    }
    {
      const { game, s, events } = withPoll();
      const seen = () => s.floor.visible.reduce((n, v) => n + v, 0);
      const before = seen();
      win(game, 'blackout');
      expect(s.blackoutMs).toBeGreaterThan(30_000);
      expect(seen()).toBeLessThan(before);
      expect(seen()).toBeLessThanOrEqual((2 * BLACKOUT_RADIUS + 1) ** 2);
      for (let n = 0; n < 20 * 41; n++) game.tick(50);
      expect(s.blackoutMs).toBe(0);
      expect(seen()).toBe(before);
      expect(of(events, 'PollEffectOver')).toHaveLength(1);
    }
    {
      const { game, s } = withPoll();
      s.party.credits = 200;
      win(game, 'audit');
      expect(s.party.credits).toBe(160);
    }
    {
      const { game, s } = withPoll();
      const mob = spawn(game, 'creeper_vine', s.floor.entry.x + 6, s.floor.entry.y, 'asleep');
      win(game, 'dinner_bell');
      expect(mob.behavior).toBe('wander');
    }
    for (const id of ['rush', 'fast_forward']) {
      const { game, s } = withPoll();
      const before = s.clock.remainingMs;
      win(game, id);
      expect(before - s.clock.remainingMs, id).toBeGreaterThanOrEqual(30_000);
    }
  });

  it('waits while the clock is held, and is gone with the floor', () => {
    const { game, s, poll } = withPoll();
    s.clock.pausedBy.push('test');
    const left = poll.leftMs;
    for (let n = 0; n < 100; n++) game.tick(50);
    expect(poll.leftMs).toBe(left);
    s.clock.pausedBy = [];
    game.dispatch({ type: 'DevGotoFloor', depth: 2 });
    expect(game.state.poll).toBeNull();
    expect(game.state.pollsRun).toBe(0);
  });
});
