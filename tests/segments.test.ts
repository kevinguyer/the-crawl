import { describe, expect, it } from 'vitest';
import { SEGMENTS } from '../src/content/segments';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { leaderOf, type SegmentState } from '../src/core/types';
import { livingMobs } from '../src/sim/actors';
import { bearing, segmentPrices, segmentTarget } from '../src/sim/segments';
import { record, spawn } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

/** A floor with a given segment running. */
function running(seg: Partial<SegmentState> & { id: string }, seed = 'segments') {
  const game = Game.newRun(seed);
  const s = game.state;
  const events = record(game);
  s.segmentInMs = -1;
  s.segment = { leftMs: 60_000, kills: 0, ...seg };
  return { game, s, events, me: leaderOf(s) };
}

describe('segments', () => {
  it('runs one a floor, a while in, and it ends', () => {
    const seen = new Set<string>();
    for (const seed of ['seg-a', 'seg-b', 'seg-c', 'seg-d', 'seg-e', 'seg-f']) {
      const game = Game.newRun(seed);
      const s = game.state;
      s.party.credits = 500;
      // A quiet floor, so nothing interrupts: that leaves the sale and the airdrop to stage.
      game.dispatch({ type: 'DevKillMobs' });
      s.pollsRun = 3;
      const events = record(game);
      for (let n = 0; n < 20 * 155 && !s.segment; n++) game.tick(50);
      expect(s.segment, seed).toBeTruthy();
      expect(s.timeMs).toBeGreaterThanOrEqual(90_000);
      seen.add(s.segment!.id);
      for (let n = 0; n < 20 * 125 && s.segment; n++) game.tick(50);
      expect(s.segment, seed).toBeNull();
      for (let n = 0; n < 20 * 60; n++) game.tick(50);
      expect(of(events, 'SegmentStarted'), seed).toHaveLength(1);
      expect(of(events, 'SegmentEnded'), seed).toHaveLength(1);
    }
    expect(seen.size).toBeGreaterThan(1);
    for (const id of seen) expect(SEGMENTS.some((d) => d.id === id)).toBe(true);
  });

  it('takes 40% off in the shops during a flash sale', () => {
    const { s } = running({ id: 'flash_sale' });
    expect(segmentPrices(s)).toBe(0.6);
    s.segment = null;
    expect(segmentPrices(s)).toBe(1);
  });

  it('pays the bounty for the right head, in time', () => {
    const { game, s, me, events } = running({ id: 'bounty' });
    const mark = livingMobs(s)[0]!;
    s.segment!.targetId = mark.id;
    s.segment!.targetName = mark.name;
    expect(segmentTarget(s)).toEqual(mark.pos);
    const before = { credits: s.party.credits, boxes: s.party.boxes.length };
    mark.hp = 0;
    game.kill(mark, 'a test', me);
    expect(s.segment).toBeNull();
    expect(s.party.credits).toBeGreaterThanOrEqual(before.credits + 30);
    expect(s.party.boxes.some((b) => b.reason === 'the bounty')).toBe(true);
    expect(of(events, 'SegmentEnded')[0]!.outcome).toBe('won');

    const late = running({ id: 'bounty', leftMs: 100 });
    late.s.segment!.targetId = livingMobs(late.s)[0]!.id;
    late.game.tick(50);
    late.game.tick(50);
    expect(late.s.segment).toBeNull();
    expect(of(late.events, 'SegmentEnded')[0]!.outcome).toBe('lost');
  });

  it('pays cash and time for every kill in Sweeps Minute', () => {
    const { game, s, me } = running({ id: 'sweeps' });
    s.clock.remainingMs -= 60_000;
    const before = { credits: s.party.credits, clock: s.clock.remainingMs };
    const mob = spawn(game, 'creeper_vine', s.floor.entry.x + 1, s.floor.entry.y);
    mob.hp = 0;
    game.kill(mob, 'a test', me);
    expect(s.segment!.kills).toBe(1);
    expect(s.party.credits).toBeGreaterThanOrEqual(before.credits + 12);
    expect(s.clock.remainingMs).toBe(before.clock + 5000);
  });

  it('hands over the airdrop to whoever stands on it', () => {
    const { game, s, me, events } = running({ id: 'airdrop' });
    game.dispatch({ type: 'DevKillMobs' });
    s.segment!.pos = { x: me.pos.x, y: me.pos.y };
    expect(bearing(me.pos, s.segment!.pos!)).toBe('right here');
    expect(bearing({ x: 0, y: 0 }, { x: 10, y: -10 })).toBe('10 tiles north-east');
    expect(bearing({ x: 0, y: 0 }, { x: -9, y: 1 })).toBe('9 tiles west');
    game.tick(50);
    expect(s.segment).toBeNull();
    expect(s.party.boxes.some((b) => b.reason === 'the airdrop')).toBe(true);
    expect(of(events, 'SegmentEnded')[0]!.outcome).toBe('won');
  });

  it('is gone with the floor', () => {
    const { game } = running({ id: 'sweeps' });
    game.dispatch({ type: 'DevGotoFloor', depth: 2 });
    expect(game.state.segment).toBeNull();
    expect(game.state.segmentInMs).toBeGreaterThan(0);
  });
});
