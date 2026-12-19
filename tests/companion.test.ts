import { describe, expect, it } from 'vitest';
import { companionDef } from '../src/content/companions';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { leaderOf, type Actor } from '../src/core/types';
import { chebyshev, livingMobs } from '../src/sim/actors';
import { pullIntoCombat, startCombat } from '../src/sim/combat';
import { BOND_DAMAGE, companionActor, companionOf, nextPetBox } from '../src/sim/companion';
import { give, record, spawn } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

/** Floor 2 with nothing alive on it but the party and the stray, and the leader stood next to the stray. */
function withStray(seed = 'stray') {
  const game = Game.newRun(seed);
  game.dispatch({ type: 'DevGotoFloor', depth: 2 });
  game.dispatch({ type: 'DevKillMobs' });
  const s = game.state;
  const me = leaderOf(s);
  const stray = Object.values(s.actors).find((a) => a.companion && a.faction === 'neutral')!;
  expect(stray).toBeTruthy();
  const events = record(game);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: stray.pos.x + dx, y: stray.pos.y + dy });
    if (chebyshev(me.pos, stray.pos) === 1) break;
  }
  expect(chebyshev(me.pos, stray.pos)).toBe(1);
  return { game, s, me, stray, events };
}

function adopted(seed = 'stray') {
  const ctx = withStray(seed);
  ctx.game.dispatch({ type: 'AdoptStray', actorId: ctx.stray.id });
  const pet = companionActor(ctx.s)!;
  expect(pet).toBeTruthy();
  return { ...ctx, pet, c: companionOf(ctx.s)! };
}

describe('the companion', () => {
  it('is a stray from floor 2 that can be taken on, once', () => {
    const first = Game.newRun('stray');
    expect(Object.values(first.state.actors).some((a) => a.companion)).toBe(false);

    const { game, s, me, stray, events } = withStray();
    const dir = { dx: stray.pos.x - me.pos.x, dy: stray.pos.y - me.pos.y };
    game.dispatch({ type: 'SetMoveIntent', actorId: me.id, ...dir });
    game.tick(50);
    game.dispatch({ type: 'ClearMoveIntent', actorId: me.id });
    expect(of(events, 'StrayBumped')).toHaveLength(1);
    game.dispatch({ type: 'AdoptStray', actorId: stray.id });
    const c = companionOf(s)!;
    const pet = companionActor(s)!;
    expect(companionDef(c.defId)!.names).toContain(c.name);
    expect(s.party.members).toEqual([me.id, pet.id]);
    expect(pet.faction).toBe('party');
    expect(pet.controllable).toBe(false);
    expect(s.actors[stray.id]).toBeUndefined();
    expect(of(events, 'CompanionAdopted')[0]!.name).toBe(c.name);
  });

  it('keeps to heel, turns up when it is lost, and gets out of the way', () => {
    const { game, s, me, pet } = adopted();
    const far = s.floor.entry;
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: far.x, y: far.y });
    game.tick(50);
    const now = companionActor(s)!;
    expect(chebyshev(now.pos, me.pos)).toBeLessThanOrEqual(3);
    // Walk into it: it changes places with you.
    const from = { ...me.pos };
    const to = { ...now.pos };
    game.dispatch({ type: 'SetMoveIntent', actorId: me.id, dx: to.x - from.x, dy: to.y - from.y });
    for (let n = 0; n < 10 && me.pos.x === from.x && me.pos.y === from.y; n++) game.tick(50);
    game.dispatch({ type: 'ClearMoveIntent', actorId: me.id });
    expect(me.pos).toEqual(to);
    expect(pet.id).toBe(now.id);
  });

  it('takes its own turns in a fight and goes for whatever is nearest', () => {
    const { game, s, me, pet, events } = adopted();
    const spot = [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, -2]]
      .map(([dx, dy]) => ({ x: me.pos.x + dx!, y: me.pos.y + dy! }))
      .find((p) => !Object.values(s.actors).some((a) => a.pos.x === p.x && a.pos.y === p.y) && s.floor.tiles[p.y * s.floor.width + p.x] === s.floor.tiles[me.pos.y * s.floor.width + me.pos.x]);
    expect(spot).toBeTruthy();
    const mob = spawn(game, livingMobs(s)[0]?.defId ?? 'creeper_vine', spot!.x, spot!.y);
    mob.hpMax = mob.hp = 500;
    startCombat(game, mob, false);
    pullIntoCombat(game, mob);
    expect(s.combat!.order).toContain(pet.id);
    // The leader only ever ends its turn: any damage the mob takes is the companion's doing.
    for (let n = 0; n < 4000 && s.mode === 'combat' && mob.hp === 500; n++) {
      if (s.combat!.active === me.id) game.dispatch({ type: 'EndTurn', actorId: me.id });
      else game.tick(50);
    }
    expect(mob.hp).toBeLessThan(500);
    expect(of(events, 'TurnStarted').filter((e) => e.actorId === pet.id).every((e) => !e.party)).toBe(true);
  });

  it('is knocked out, not killed: the run goes on, and a rest or a new floor brings it round', () => {
    const { game, s, me, pet, c, events } = adopted();
    c.fans = 100;
    pet.hp = 0;
    game.kill(pet, 'a test', null);
    expect(c.down).toBe(true);
    expect(companionActor(s)).toBeNull();
    expect(s.party.members).toEqual([me.id]);
    expect(s.mode).toBe('explore');
    expect(c.fans).toBe(90);
    expect(of(events, 'CompanionDown')).toHaveLength(1);

    const safe = s.floor.rooms.find((r) => r.kind === 'safe')!;
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: safe.x + 1, y: safe.y + 1 });
    game.tick(50);
    game.dispatch({ type: 'Rest', actorId: me.id });
    expect(c.down).toBe(false);
    const back = companionActor(s)!;
    expect(back.hp).toBe(back.hpMax);
    expect(of(events, 'CompanionBack')[0]!.why).toBe('rest');

    // Down again, and down the stairs: it is up for the new floor. And the leader dying still ends the run.
    back.hp = 0;
    game.kill(back, 'a test', null);
    game.dispatch({ type: 'DevIntermission' });
    game.dispatch({ type: 'Continue' });
    expect(game.state.floor.depth).toBe(3);
    const again = companionActor(game.state)!;
    expect(again).toBeTruthy();
    expect(chebyshev(again.pos, leaderOf(game.state).pos)).toBeLessThanOrEqual(3);
    const lead: Actor = leaderOf(game.state);
    lead.hp = 0;
    game.kill(lead, 'a test', null);
    expect(game.state.mode).toBe('dead');
  });

  it('has fans of its own, who send boxes that make it better', () => {
    const { game, s, pet, c, events } = adopted();
    const boxes = s.party.boxes.length;
    const damage = pet.attacks[0]!.damage[0];
    c.fans = nextPetBox(0) - 1;
    const mob = spawn(game, 'creeper_vine', s.floor.entry.x, s.floor.entry.y);
    mob.hp = 0;
    game.kill(mob, 'a test', pet);
    expect(c.kills).toBe(1);
    expect(c.boxes).toBe(1);
    expect(c.bond).toBe(1);
    expect(s.party.boxes.length).toBe(boxes + 1);
    expect(companionActor(s)!.attacks[0]!.damage[0]).toBe(damage + BOND_DAMAGE);
    expect(of(events, 'CompanionFans')).toHaveLength(1);
  });

  it('wears a necklace from the bag and gets what it gives', () => {
    const { game, s, me, pet, c } = adopted();
    const hp = pet.hpMax;
    const ball = give(game, 'stress_ball');
    game.dispatch({ type: 'CompanionCollar', uid: ball.uid });
    expect(c.collar).toBe(ball);
    expect(me.inventory).not.toContain(ball);
    expect(companionActor(s)!.hpMax).toBeGreaterThan(hp);
    game.dispatch({ type: 'CompanionCollar', uid: null });
    expect(c.collar).toBeNull();
    expect(me.inventory).toContain(ball);
    expect(companionActor(s)!.hpMax).toBe(hp);
    // Not a hat, and nothing with a clause in it.
    const hat = give(game, 'chair_leg');
    game.dispatch({ type: 'CompanionCollar', uid: hat.uid });
    expect(c.collar).toBeNull();
  });
});
