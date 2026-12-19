import { describe, expect, it } from 'vitest';
import { rivalDef, RIVALS } from '../src/content/rivals';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { WALKABLE } from '../src/core/tiles';
import { leaderOf, tileAt, type Actor, type RivalState } from '../src/core/types';
import { livingMobs } from '../src/sim/actors';
import { BET_PER_FLOOR, bribeCost, RIVALS_CAST, rivalsOf, rivalStock, STALK_MS, standings } from '../src/sim/rivals';
import { record } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

/** A run on the given floor, with the leader stood next to the rival of one kind and nothing else alive. */
function meet(kind: 'trader' | 'racer' | 'predator', depth = 2, seed = 'rivals') {
  const game = Game.newRun(seed);
  if (depth > 1) game.dispatch({ type: 'DevGotoFloor', depth });
  game.dispatch({ type: 'DevKillMobs' });
  const s = game.state;
  const me = leaderOf(s);
  const r = rivalsOf(s).find((v) => v.actorId && rivalDef(v.id)?.kind === kind)!;
  const a = s.actors[r.actorId!]!;
  const events = record(game);
  const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => ({ x: a.pos.x + dx!, y: a.pos.y + dy! }))
    .find((p) => {
      game.dispatch({ type: 'DevTeleport', actorId: me.id, x: p.x, y: p.y });
      return me.pos.x === p.x && me.pos.y === p.y;
    });
  expect(beside).toBeTruthy();
  return { game, s, me, r, a, events };
}

describe('the other crawlers', () => {
  it('are cast six to a season, two of each kind, with one of each on the floor as bystanders', () => {
    const game = Game.newRun('cast');
    const s = game.state;
    const cast = rivalsOf(s);
    expect(cast).toHaveLength(RIVALS_CAST);
    for (const kind of ['trader', 'racer', 'predator']) expect(cast.filter((r) => rivalDef(r.id)?.kind === kind)).toHaveLength(2);
    const present = cast.filter((r) => r.actorId);
    expect(present.map((r) => rivalDef(r.id)!.kind).sort()).toEqual(['predator', 'racer', 'trader']);
    for (const r of present) {
      const a = s.actors[r.actorId!]!;
      expect(a.faction).toBe('neutral');
      expect(a.rival).toBe(r.id);
    }
    // Bystanders are nobody's enemy: the dungeon does not count them, and a run with the same seed casts the same people.
    expect(livingMobs(s).some((m) => m.rival)).toBe(false);
    expect(rivalsOf(Game.newRun('cast').state).map((r) => r.id)).toEqual(cast.map((r) => r.id));
    expect(new Set(RIVALS.map((r) => r.id)).size).toBe(RIVALS.length);
  });

  it('say hello on the first push and let you squeeze past on the second', () => {
    const { game, me, a, events } = meet('trader');
    const from = { ...me.pos };
    const dir = { dx: a.pos.x - me.pos.x, dy: a.pos.y - me.pos.y };
    game.dispatch({ type: 'SetMoveIntent', actorId: me.id, ...dir });
    game.tick(50);
    expect(of(events, 'RivalBumped')).toHaveLength(1);
    expect(me.pos).toEqual(from);
    expect(game.state.mode).toBe('explore');
    for (let n = 0; n < 20 && me.pos.x === from.x && me.pos.y === from.y; n++) game.tick(50);
    game.dispatch({ type: 'ClearMoveIntent', actorId: me.id });
    expect(a.pos).toEqual(from);
    expect(a.faction).toBe('neutral');
  });

  it('a trader sells out of its pockets for less than a shop, and knows where the safe room is', () => {
    const { game, s, me, r, events } = meet('trader');
    const stock = rivalStock(s, r);
    expect(stock.length).toBeGreaterThanOrEqual(3);
    game.dispatch({ type: 'DevGiveCredits', amount: 5000 });
    const credits = s.party.credits;
    const first = stock[0]!;
    game.dispatch({ type: 'RivalBuy', rivalId: r.id, uid: first.item.uid });
    expect(me.inventory.some((it) => it.defId === first.item.defId)).toBe(true);
    expect(credits - s.party.credits).toBe(Math.round(first.price * 0.8));
    game.dispatch({ type: 'RivalTip', rivalId: r.id });
    game.dispatch({ type: 'RivalTip', rivalId: r.id });
    expect(of(events, 'RivalDeal')).toHaveLength(2);
    expect(of(events, 'ActionRefused')).toHaveLength(1);
  });

  it('a racer takes a bet: lost if it gets down first, doubled if you do', () => {
    const lost = meet('racer');
    lost.game.dispatch({ type: 'DevGiveCredits', amount: 500 });
    const before = lost.s.party.credits;
    lost.game.dispatch({ type: 'RivalBet', rivalId: lost.r.id });
    const stake = BET_PER_FLOOR * 2;
    expect(lost.r.bet).toBe(stake);
    expect(lost.s.party.credits).toBe(before - stake);
    // Get out of its sight and let the clock run: it makes the stairs and the money is gone.
    lost.game.dispatch({ type: 'DevTeleport', actorId: lost.me.id, x: lost.s.floor.entry.x, y: lost.s.floor.entry.y });
    lost.game.dispatch({ type: 'DevSetClock', remainingMs: lost.s.clock.totalMs * 0.1 });
    for (let n = 0; n < 400 && !lost.r.left; n++) lost.game.tick(50);
    expect(lost.r.left).toBe(true);
    expect(of(lost.events, 'RivalDescended').find((e) => e.rivalId === lost.r.id)!.bet).toBe(stake);
    expect(lost.s.party.credits).toBe(before - stake);

    const won = meet('racer');
    won.game.dispatch({ type: 'DevGiveCredits', amount: 500 });
    const had = won.s.party.credits;
    won.game.dispatch({ type: 'RivalBet', rivalId: won.r.id });
    const stairs = won.s.floor.stairs[0]!;
    won.game.dispatch({ type: 'DevTeleport', actorId: won.me.id, x: stairs.x, y: stairs.y });
    won.game.dispatch({ type: 'Descend', actorId: won.me.id });
    expect(won.s.mode).toBe('intermission');
    expect(won.s.party.credits).toBeGreaterThanOrEqual(had + stake);
    expect(of(won.events, 'RaceWon')[0]!.winnings).toBe(stake * 2);
    expect(won.s.intermission!.rivalNews!.length).toBeGreaterThan(0);
  });

  it('a predator comes for you once it has had a good look, unless it has been paid', () => {
    const hunted = meet('predator');
    for (let n = 0; n < STALK_MS / 50 + 10 && hunted.s.mode === 'explore'; n++) hunted.game.tick(50);
    expect(hunted.s.mode).toBe('combat');
    expect(hunted.a.faction).toBe('dungeon');
    expect(hunted.r.hostile).toBe(true);
    expect(of(hunted.events, 'RivalStalking')).toHaveLength(1);
    expect(of(hunted.events, 'RivalTurned')[0]!.by).toBe('them');

    const paid = meet('predator');
    paid.game.dispatch({ type: 'DevGiveCredits', amount: 500 });
    const credits = paid.s.party.credits;
    paid.game.dispatch({ type: 'RivalPay', rivalId: paid.r.id });
    expect(paid.s.party.credits).toBe(credits - bribeCost(paid.s));
    for (let n = 0; n < STALK_MS / 50 + 40; n++) paid.game.tick(50);
    expect(paid.s.mode).toBe('explore');
    expect(paid.a.faction).toBe('neutral');

    // And on the first floor they leave a new crawler be.
    const early = meet('predator', 1);
    for (let n = 0; n < STALK_MS / 50 + 40; n++) early.game.tick(50);
    expect(early.s.mode).toBe('explore');
  });

  it('can be killed for their followers and their pockets, and killing a bystander is remembered', () => {
    const { game, s, me, r, a, events } = meet('trader');
    const followers = s.party.followers;
    const theirs = r.followers;
    const pickups = s.floor.pickups.length;
    game.dispatch({ type: 'RivalFight', rivalId: r.id });
    expect(s.mode).toBe('combat');
    expect(a.faction).toBe('dungeon');
    a.hp = 0;
    game.kill(a, 'a test', me);
    expect(r.alive).toBe(false);
    expect(s.party.followers).toBeGreaterThanOrEqual(followers + Math.round(theirs * 0.25));
    expect(s.floor.pickups.length).toBeGreaterThan(pickups);
    expect(s.party.heel).toBe(1);
    expect(of(events, 'RivalKilled')[0]!.wronged).toBe(true);
    expect(s.mode).toBe('explore');
    // The board remembers them, below everybody who is still breathing.
    const board = standings(s);
    expect(board).toHaveLength(RIVALS_CAST + 1);
    expect(board[board.length - 1]!.alive).toBe(false);
    expect(board.find((row) => row.you)).toBeTruthy();
  });

  it('walk the floor for minutes on end without standing on each other, and make the news', () => {
    for (const depth of [1, 3]) {
      const game = Game.newRun(`soak-${depth}`);
      if (depth > 1) game.dispatch({ type: 'DevGotoFloor', depth });
      game.dispatch({ type: 'DevKillMobs' });
      const s = game.state;
      // Park the leader in a safe room, where nothing comes for it.
      const safe = s.floor.rooms.find((r) => r.kind === 'safe')!;
      game.dispatch({ type: 'DevTeleport', actorId: leaderOf(s).id, x: safe.x + 1, y: safe.y + 1 });
      const events = record(game);
      const start = new Map(Object.values(s.actors).filter((a) => a.rival).map((a) => [a.id, { ...a.pos }]));
      for (let n = 0; n < 6000; n++) {
        game.tick(50);
        if (n % 200 === 0) {
          const at = new Set<string>();
          for (const a of Object.values(s.actors)) {
            const key = `${a.pos.x},${a.pos.y}`;
            expect(at.has(key), `two actors on ${key}`).toBe(false);
            at.add(key);
            if (a.rival) expect(WALKABLE[tileAt(s.floor, a.pos.x, a.pos.y)], `${a.name} on a wall`).toBe(true);
          }
        }
      }
      expect(s.mode).toBe('explore');
      expect(of(events, 'RivalNews').length).toBeGreaterThan(2);
      const moved = Object.values(s.actors).filter((a) => a.rival && (a.pos.x !== start.get(a.id)!.x || a.pos.y !== start.get(a.id)!.y));
      const gone = rivalsOf(s).filter((r) => r.left);
      expect(moved.length + gone.length).toBeGreaterThan(0);
    }
  });

  it('carry on from floor to floor, the survivors with more followers than they had', () => {
    const game = Game.newRun('season');
    const s = game.state;
    const before = new Map(rivalsOf(s).map((r): [string, RivalState] => [r.id, { ...r }]));
    const me: Actor = leaderOf(s);
    const stairs = s.floor.stairs[0]!;
    game.dispatch({ type: 'DevKillMobs' });
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: stairs.x, y: stairs.y });
    game.dispatch({ type: 'Descend', actorId: me.id });
    game.dispatch({ type: 'Continue' });
    expect(game.state.floor.depth).toBe(2);
    for (const r of rivalsOf(game.state)) {
      if (r.alive) expect(r.followers).toBeGreaterThan(before.get(r.id)!.followers);
      else expect(r.cause).toBeTruthy();
    }
    // Nobody who is dead is standing on the new floor, and everybody who is standing there is alive.
    for (const a of Object.values(game.state.actors)) {
      if (a.rival) expect(rivalsOf(game.state).find((r) => r.id === a.rival)!.alive).toBe(true);
    }
  });
});
