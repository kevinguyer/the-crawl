import { describe, expect, it } from 'vitest';
import { ITEMS, SIGNATURES } from '../src/content/items';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { BAG_PER_FLOOR, BAG_SLOTS, BAG_UPGRADE_PRICE, BAG_UPGRADE_SLOTS, EQUIP_AP } from '../src/core/rules';
import { Tile } from '../src/core/tiles';
import { leaderOf, tileAt, type Actor } from '../src/core/types';
import { applyStatus, attackOption, hurt, perceives, pullIntoCombat, rawDamage, startCombat } from '../src/sim/combat';
import { hotbar, itemAttack, itemCard, itemMods, itemName } from '../src/sim/gear';
import { makeItem } from '../src/sim/loot';
import { bagSize } from '../src/sim/traits';
import { descend, give, openArena, passTurn, record, run, spawn, untilPartyTurn, useArt, wear } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

function setup(rows: string[], seed = 'items'): { game: Game; me: Actor; events: GameEvent[] } {
  const game = Game.newRun(seed);
  useArt(game, rows);
  return { game, me: leaderOf(game.state), events: record(game) };
}

const HALL = ['###############', '#@............#', '#.............#', '#.............#', '###############'];

/** A fight with one mob that has been hit with nothing yet, on the leader's turn. */
function fight(rows = HALL, mobId = 'queue_golem', x = 6, y = 1) {
  const ctx = setup(rows);
  const mob = spawn(ctx.game, mobId, x, y);
  startCombat(ctx.game, mob, false);
  untilPartyTurn(ctx.game);
  return { ...ctx, mob };
}

describe('gear maths', () => {
  it('a new crawler has nothing on and fights with fists and junk', () => {
    const { me } = setup(HALL);
    expect(me.equipment).toEqual({});
    expect(me.inventory).toEqual([]);
    expect(me.attacks.map((a) => a.id)).toEqual(['punch', 'throw_junk']);
  });

  it('a main-hand weapon replaces the attack of its kind', () => {
    const { game, me } = setup(HALL);
    wear(game, 'crowbar');
    expect(me.attacks[0]).toMatchObject({ id: 'crowbar', damage: [7, 11], apCost: 3 });
    expect(me.attacks[1]!.id).toBe('throw_junk');
    game.dispatch({ type: 'UnequipItem', actorId: me.id, slot: 'mainHand' });
    wear(game, 'slingshot');
    expect(me.attacks.map((a) => a.id)).toEqual(['punch', 'slingshot']);
  });

  it('an off-hand item can give an attack, but the main hand wins a tie', () => {
    const { game, me } = setup(HALL);
    wear(game, 'spork_bandolier');
    expect(me.attacks[1]!.id).toBe('spork_bandolier');
    wear(game, 'slingshot');
    expect(me.attacks[1]!.id).toBe('slingshot');
    wear(game, 'chair_leg');
    // The chair leg takes the main hand, so the sporks are the ranged attack again.
    expect(me.attacks.map((a) => a.id)).toEqual(['chair_leg', 'spork_bandolier']);
  });

  it('adds up armour, hit points, dodge and speed from everything worn', () => {
    const { game, me } = setup(HALL);
    wear(game, 'trash_can_lid');
    wear(game, 'hard_hat');
    wear(game, 'ring_vigor');
    wear(game, 'mood_ring');
    wear(game, 'sneakers');
    expect(me.armor).toBe(3);
    expect(me.hpMax).toBe(90);
    expect(me.dodge).toBe(10 + 4 + 3);
    expect(me.speed).toBeCloseTo(me.base.speed * 1.1);
    expect(me.equipment.ring1!.defId).toBe('ring_vigor');
    expect(me.equipment.ring2!.defId).toBe('mood_ring');
  });

  it('taking off hit points never leaves more health than the new maximum', () => {
    const { game, me } = setup(HALL);
    wear(game, 'ring_vigor');
    me.hp = 90;
    game.dispatch({ type: 'UnequipItem', actorId: me.id, slot: 'ring1' });
    expect(me.hpMax).toBe(80);
    expect(me.hp).toBe(80);
  });

  it('items made for deeper floors are better', () => {
    expect(itemAttack(makeItem(1, 'crowbar', 'stock', 1))!.damage).toEqual([7, 11]);
    expect(itemAttack(makeItem(1, 'crowbar', 'stock', 5))!.damage).toEqual([11, 18]);
    expect(itemMods(makeItem(1, 'trash_can_lid', 'stock', 1)).armor).toBe(2);
    expect(itemMods(makeItem(1, 'trash_can_lid', 'stock', 5)).armor).toBe(4);
    expect(itemMods(makeItem(1, 'ring_vigor', 'stock', 3)).hp).toBe(13);
  });

  it("a weapon's own affix changes that weapon only", () => {
    const { game, me } = setup(HALL);
    const item = wear(game, 'crowbar', 'prime', ['sharpened', 'of_vigor']);
    expect(itemName(item)).toBe('Sharpened Crowbar of Vigor');
    expect(me.attacks[0]!.damage).toEqual([9, 13]);
    // Sharpened does nothing for thrown junk; the suffix helps the wearer whatever is in hand.
    expect(me.attacks[1]!.damage).toEqual([4, 7]);
    expect(me.hpMax).toBe(88);
  });

  it('status affixes and lighter weapons show up in the attack', () => {
    const serrated = itemAttack(makeItem(1, 'crowbar', 'select', 1, ['serrated']))!;
    expect(serrated.status).toMatchObject({ id: 'bleed' });
    const light = itemAttack(makeItem(1, 'crowbar', 'prime', 1, ['lightweight']))!;
    expect(light.apCost).toBe(2);
    expect(light.damage).toEqual([6, 10]);
  });

  it('a general damage bonus applies to every attack', () => {
    const { game, me } = setup(HALL);
    wear(game, 'work_gloves'); // +1 melee
    wear(game, 'ring_vigor', 'select', ['of_spite']); // +1 to everything
    expect(me.attacks[0]!.damage).toEqual([7, 11]);
    expect(me.attacks[1]!.damage).toEqual([5, 8]);
  });

  it('levelling up keeps what gear adds', () => {
    const { game, me } = setup(HALL);
    wear(game, 'ring_vigor');
    wear(game, 'crowbar');
    me.base.hpMax += 10;
    me.base.damage += 1;
    game.dispatch({ type: 'UnequipItem', actorId: me.id, slot: 'ring1' });
    expect(me.hpMax).toBe(90);
    expect(me.attacks[0]!.damage).toEqual([8, 12]);
  });

  it('reach weapons hit from two tiles away', () => {
    const { game, me } = setup(HALL);
    const mob = spawn(game, 'queue_golem', 3, 1, 'asleep');
    // With bare hands, two tiles away means throwing junk.
    expect(attackOption(game.state, me, mob)).toMatchObject({ ok: true, attack: { id: 'throw_junk' } });
    wear(game, 'mop');
    expect(attackOption(game.state, me, mob)).toMatchObject({ ok: true, attack: { id: 'mop' } });
  });

  it('every item has a card, and every signature has its small print', () => {
    for (const def of ITEMS) {
      const card = itemCard(makeItem(1, def.id, def.tier ?? def.minTier ?? 'stock', 1));
      expect(card.flavour.length).toBeGreaterThan(10);
      if (def.sig) expect(SIGNATURES[def.sig], def.id).toBeTruthy();
      if (def.kind !== 'consumable' && !def.sig) expect(card.lines.length, def.id).toBeGreaterThan(0);
    }
    expect(new Set(ITEMS.map((d) => d.id)).size).toBe(ITEMS.length);
  });
});

describe('the bag', () => {
  it('stacks consumables up to nine', () => {
    const { game, me } = setup(HALL);
    for (let i = 0; i < 11; i++) give(game, 'stim_patch');
    give(game, 'stale_donut');
    expect(me.inventory.map((it) => [it.defId, it.qty])).toEqual([
      ['stim_patch', 9],
      ['stim_patch', 2],
      ['stale_donut', 1],
    ]);
  });

  it('puts the first six kinds of consumable on the hotbar', () => {
    const { game, me } = setup(HALL);
    give(game, 'crowbar');
    for (const id of ['stim_patch', 'stale_donut', 'gauze', 'purge_tab', 'energy_sludge', 'molotov_mocktail', 'freezer_pop']) give(game, id);
    expect(hotbar(me).map((it) => it.defId)).toEqual(['stim_patch', 'stale_donut', 'gauze', 'purge_tab', 'energy_sludge', 'molotov_mocktail']);
  });

  it('leaves things on the floor when it is full', () => {
    const { game, me, events } = setup(['#####', '#@!.#', '#####']);
    for (let i = 0; i < BAG_SLOTS; i++) give(game, 'chair_leg');
    expect(me.inventory).toHaveLength(BAG_SLOTS);
    game.dispatch({ type: 'SetMoveIntent', actorId: me.id, dx: 1, dy: 0 });
    run(game, 100);
    game.dispatch({ type: 'ClearMoveIntent', actorId: me.id });
    expect(game.state.floor.pickups).toHaveLength(1);
    expect(of(events, 'ActionRefused').some((e) => e.reason.startsWith('Your bag is full'))).toBe(true);
  });

  it('dropping puts the item on the floor where you stand', () => {
    const { game, me } = setup(HALL);
    const item = give(game, 'crowbar');
    game.dispatch({ type: 'DropItem', actorId: me.id, uid: item.uid });
    expect(me.inventory).toHaveLength(0);
    expect(game.state.floor.pickups).toEqual([expect.objectContaining({ kind: 'item', pos: me.pos })]);
  });
});

describe('equipping', () => {
  it('swaps the old item into the bag', () => {
    const { game, me, events } = setup(HALL);
    wear(game, 'chair_leg');
    wear(game, 'crowbar');
    expect(me.equipment.mainHand!.defId).toBe('crowbar');
    expect(me.inventory.map((it) => it.defId)).toEqual(['chair_leg']);
    expect(of(events, 'ItemEquipped')).toHaveLength(2);
  });

  it('is free while exploring and costs action points in a fight', () => {
    const { game, me, events } = fight();
    const item = give(game, 'crowbar');
    me.ap = EQUIP_AP - 1;
    game.dispatch({ type: 'EquipItem', actorId: me.id, uid: item.uid });
    expect(me.equipment.mainHand).toBeUndefined();
    expect(of(events, 'ActionRefused').at(-1)!.reason).toContain('Changing gear takes 2 action points');
    me.ap = 6;
    game.dispatch({ type: 'EquipItem', actorId: me.id, uid: item.uid });
    expect(me.equipment.mainHand!.defId).toBe('crowbar');
    expect(me.ap).toBe(6 - EQUIP_AP);
  });

  it('will not take something off into a full bag', () => {
    const { game, me } = setup(HALL);
    wear(game, 'crowbar');
    for (let i = 0; i < BAG_SLOTS; i++) give(game, 'chair_leg');
    game.dispatch({ type: 'UnequipItem', actorId: me.id, slot: 'mainHand' });
    expect(me.equipment.mainHand!.defId).toBe('crowbar');
  });

  it('refuses things that are not worn', () => {
    const { game, me, events } = setup(HALL);
    const patch = give(game, 'stim_patch');
    game.dispatch({ type: 'EquipItem', actorId: me.id, uid: patch.uid });
    expect(me.equipment).toEqual({});
    expect(of(events, 'ActionRefused')).toHaveLength(1);
  });
});

describe('consumables', () => {
  it('healing costs action points in a fight and is used up', () => {
    const { game, me } = fight();
    const patch = give(game, 'stim_patch');
    give(game, 'stim_patch');
    me.hp = 40;
    me.ap = 6;
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: patch.uid });
    expect(me.hp).toBe(65);
    expect(me.ap).toBe(4);
    expect(me.inventory[0]!.qty).toBe(1);
    expect(game.state.stats.itemsUsed).toBe(1);
  });

  it('gauze stops bleeding', () => {
    const { game, me } = setup(HALL);
    applyStatus(game, me, 'bleed', 3);
    const gauze = give(game, 'gauze');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: gauze.uid });
    expect(me.statuses).toEqual([]);
  });

  it('energy sludge only works in a fight, and costs nothing to drink', () => {
    const calm = setup(HALL);
    const idle = give(calm.game, 'energy_sludge');
    calm.game.dispatch({ type: 'UseItem', actorId: calm.me.id, uid: idle.uid });
    expect(calm.me.inventory).toHaveLength(1);

    const { game, me } = fight();
    const sludge = give(game, 'energy_sludge');
    me.ap = 1;
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: sludge.uid });
    expect(me.ap).toBe(4);
    expect(me.inventory).toHaveLength(0);
  });

  it('an overtime slip puts time back on the clock', () => {
    const { game, me, events } = setup(HALL);
    const slip = give(game, 'overtime_slip');
    // Not while the clock is full: it would be wasted.
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: slip.uid });
    expect(me.inventory).toHaveLength(1);
    game.dispatch({ type: 'DevSetClock', remainingMs: 200_000 });
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: slip.uid });
    expect(game.state.clock.remainingMs).toBe(245_000);
    expect(of(events, 'ClockAdjusted')[0]!.deltaMs).toBe(45_000);
    expect(me.inventory).toHaveLength(0);
  });

  it('a thrown item starts the fight as an ambush and burns what it lands on', () => {
    const { game, me, events } = setup(HALL);
    const mob = spawn(game, 'queue_golem', 6, 1, 'asleep');
    const hpBefore = mob.hp;
    const bottle = give(game, 'molotov_mocktail');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: bottle.uid, x: 6, y: 1 });
    expect(game.state.mode).toBe('combat');
    expect(of(events, 'CombatStarted')[0]!.ambush).toBe(true);
    expect(mob.hp).toBeLessThan(hpBefore);
    expect(mob.statuses.map((st) => st.id)).toContain('burning');
    expect(me.inventory).toHaveLength(0);
    expect(me.hp).toBe(80);
  });

  it('catches the thrower if they are standing in it', () => {
    const { game, me, events } = setup(HALL);
    spawn(game, 'queue_golem', 3, 1, 'asleep');
    const bottle = give(game, 'molotov_mocktail');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: bottle.uid, x: 2, y: 1 });
    expect(me.hp).toBeLessThan(80);
    expect(of(events, 'ActorDamaged').some((e) => e.targetIsParty && e.kind === 'item' && e.byId === me.id)).toBe(true);
  });

  it('will not be thrown at nothing, out of range, or round a corner', () => {
    const { game, me, events } = setup(['###############', '#@.....#......#', '#......#......#', '###############']);
    spawn(game, 'queue_golem', 12, 1, 'asleep');
    const bottle = give(game, 'molotov_mocktail');
    const reasons = () => of(events, 'ActionRefused').map((e) => e.reason);
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: bottle.uid });
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: bottle.uid, x: 4, y: 1 });
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: bottle.uid, x: 12, y: 1 });
    expect(reasons()[0]).toContain('Pick a tile');
    expect(reasons()[1]).toContain('Nothing hostile there');
    expect(reasons()[2]).toContain('Out of range');
    expect(me.inventory).toHaveLength(1);
    expect(game.state.mode).toBe('explore');
  });

  it('smoke ends a fight, unless something is right next to you', () => {
    const near = fight(HALL, 'queue_golem', 2, 1);
    const blocked = give(near.game, 'smoke_sachet');
    near.game.dispatch({ type: 'UseItem', actorId: near.me.id, uid: blocked.uid });
    expect(near.game.state.mode).toBe('combat');
    expect(near.me.inventory).toHaveLength(1);

    const { game, me, events } = fight(HALL, 'queue_golem', 8, 1);
    const smoke = give(game, 'smoke_sachet');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: smoke.uid });
    expect(game.state.mode).toBe('explore');
    expect(of(events, 'CombatEnded')[0]!.outcome).toBe('fled');
  });

  it('nothing can be used when it is not your turn', () => {
    const { game, me } = fight();
    const patch = give(game, 'stim_patch');
    me.hp = 40;
    game.state.combat!.active = 'nobody';
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: patch.uid });
    expect(me.hp).toBe(40);
  });
});

describe('rule-bending items', () => {
  it('Non-Refundable Sword: never comes off', () => {
    const { game, me, events } = setup(HALL);
    wear(game, 'non_refundable_sword');
    game.dispatch({ type: 'UnequipItem', actorId: me.id, slot: 'mainHand' });
    wear(game, 'crowbar');
    expect(me.equipment.mainHand!.defId).toBe('non_refundable_sword');
    expect(me.inventory.map((it) => it.defId)).toEqual(['crowbar']);
    expect(of(events, 'ActionRefused')).toHaveLength(2);
  });

  it('Severance Package: a kill gives back 2 action points', () => {
    const { game, me, mob, events } = fight(HALL, 'queue_golem', 2, 1);
    // A second one, so the fight is still on after the kill.
    pullIntoCombat(game, spawn(game, 'queue_golem', 12, 3));
    wear(game, 'severance_package');
    mob.hp = 1;
    for (let n = 0; n < 60 && game.state.actors[mob.id]; n++) {
      me.ap = 6;
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    }
    expect(game.state.actors[mob.id]).toBeUndefined();
    expect(me.ap).toBe(6 - 3 + 2);
    expect(of(events, 'SignatureTriggered').some((e) => e.sig === 'severance')).toBe(true);
  });

  it('Exit Interview: double damage in the round the enemy loses to an ambush', () => {
    const { game, me } = setup(HALL);
    wear(game, 'exit_interview');
    const mob = spawn(game, 'queue_golem', 6, 1, 'asleep');
    startCombat(game, mob, true);
    const attack = me.attacks[1]!;
    expect(rawDamage(game.state, me, mob, attack)).toEqual([10, 18]);
    game.state.combat!.round = 2;
    expect(rawDamage(game.state, me, mob, attack)).toEqual([5, 9]);
  });

  it('Liability Waiver: area attacks do nothing, everything else does 2 more', () => {
    const { game, me, mob } = fight(HALL, 'queue_golem', 2, 1);
    const attack = mob.attacks[0]!;
    const [min] = rawDamage(game.state, mob, me, attack);
    wear(game, 'liability_waiver');
    expect(rawDamage(game.state, mob, me, attack)[0]).toBe(min + 2);
    const before = me.hp;
    hurt(game, me, 30, 'physical', 'Slam', 'a slam', mob, 'area');
    expect(me.hp).toBe(before);
    hurt(game, me, 30, 'physical', 'Fire', 'a fire', mob, 'status');
    expect(me.hp).toBe(before - 30);
  });

  it('The Intern: turns start with 2 more action points, 1 fewer, or the usual', () => {
    const { game, me, mob, events } = fight(HALL, 'queue_golem', 2, 1);
    wear(game, 'the_intern');
    const seen = new Set<number>();
    for (let n = 0; n < 40; n++) {
      me.hp = me.hpMax;
      mob.hp = mob.hpMax;
      passTurn(game);
      seen.add(me.ap);
    }
    expect([...seen].sort()).toEqual([5, 6, 8]);
    expect(of(events, 'SignatureTriggered').every((e) => e.sig === 'the_intern')).toBe(true);
  });

  it('Second Opinion: shows both rolls', () => {
    const { game, me, events } = fight(HALL, 'queue_golem', 2, 1);
    wear(game, 'second_opinion');
    me.ap = 6;
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    const notes = of(events, 'SignatureTriggered').filter((e) => e.sig === 'second_opinion');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toMatch(/rolled \d+ and \d+/);
  });

  it("Understudy's Mask: the nearest mob dies in your place, once", () => {
    const { game, me, mob, events } = fight(HALL, 'queue_golem', 4, 1);
    wear(game, 'understudys_mask');
    const myTile = { ...me.pos };
    const itsTile = { ...mob.pos };
    // Far enough from the next level that the kill does not bring one (and the hit points that come with it).
    me.xp = -10_000;
    hurt(game, me, 999, 'physical', 'Doom', 'a doom', mob, 'status');
    expect(me.hp).toBe(20);
    expect(me.pos).toEqual(itsTile);
    expect(game.state.actors[mob.id]).toBeUndefined();
    expect(me.equipment.head).toBeUndefined();
    expect(of(events, 'MobKilled')[0]).toMatchObject({ via: 'understudy' });
    expect(game.state.mode).not.toBe('dead');
    expect(myTile).not.toEqual(me.pos);

    hurt(game, me, 999, 'physical', 'Doom', 'a doom', null, 'status');
    expect(game.state.mode).toBe('dead');
  });

  it('Loud Shirt: mobs notice you from further away', () => {
    const { game, me } = setup(['####################', '#@.................#', '####################']);
    const mite = spawn(game, 'form_mite', 9, 1); // perception 6, 8 tiles away
    expect(perceives(game.state, mite, me)).toBe(false);
    wear(game, 'loud_shirt');
    expect(perceives(game.state, mite, me)).toBe(true);
  });

  it('Hazard Pay Gloves: 2 more damage for each status you are suffering', () => {
    const { game, me, mob } = fight(HALL, 'queue_golem', 2, 1);
    wear(game, 'hazard_pay_gloves');
    const attack = me.attacks[0]!;
    const [min] = rawDamage(game.state, me, mob, attack);
    applyStatus(game, me, 'bleed', 3);
    applyStatus(game, me, 'burning', 3);
    expect(rawDamage(game.state, me, mob, attack)[0]).toBe(min + 4);
  });

  it('Boots of Leaving Early: fast with time in hand, slow without', () => {
    const distance = (boots: boolean, remainingMs: number | null) => {
      const game = Game.newRun('boots');
      openArena(game, 80, 6);
      const me = leaderOf(game.state);
      if (boots) wear(game, 'boots_of_leaving_early');
      if (remainingMs !== null) game.dispatch({ type: 'DevSetClock', remainingMs });
      game.dispatch({ type: 'SetMoveIntent', actorId: me.id, dx: 1, dy: 0 });
      run(game, 4000);
      return me.pos.x - 2;
    };
    const normal = distance(false, null);
    expect(distance(true, null)).toBeGreaterThan(normal * 1.2);
    expect(distance(true, 200_000)).toBeLessThan(normal * 0.8);
  });

  it('Timeshare Boots: the first two steps of a turn are free', () => {
    const { game, me } = fight(HALL, 'queue_golem', 12, 3);
    wear(game, 'timeshare_boots');
    passTurn(game);
    expect(me.ap).toBe(6);
    for (let n = 0; n < 3; n++) game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 0, dy: n === 1 ? -1 : 1 });
    run(game, 1000);
    expect(me.ap).toBe(5);
  });

  it('Participation Trophy: a miss buys an action point, a hit costs viewers', () => {
    const { game, me, mob, events } = fight(HALL, 'queue_golem', 2, 1);
    wear(game, 'participation_trophy');
    game.state.party.viewers = 1000;
    let hits = 0;
    let misses = 0;
    for (let n = 0; n < 200 && (hits === 0 || misses === 0); n++) {
      me.ap = 6;
      me.bonusAp = 0;
      mob.hp = mob.hpMax;
      const viewers = game.state.party.viewers;
      const before = events.length;
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
      const fresh = events.slice(before);
      if (fresh.some((e) => e.type === 'AttackMissed')) {
        misses++;
        expect(me.bonusAp).toBe(1);
        expect(game.state.party.viewers).toBe(viewers);
      } else if (fresh.some((e) => e.type === 'AttackHit')) {
        hits++;
        expect(game.state.party.viewers).toBe(viewers - 5);
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(misses).toBeGreaterThan(0);
  });

  it('Golden Parachute: one lethal blow a floor is bought off with every credit', () => {
    const { game, me, mob, events } = fight(HALL, 'queue_golem', 2, 1);
    wear(game, 'golden_parachute');
    game.state.party.credits = 140;
    hurt(game, me, 999, 'physical', 'Doom', 'a doom', mob, 'status');
    expect(me.hp).toBe(1);
    expect(game.state.party.credits).toBe(0);
    expect(of(events, 'SignatureTriggered')[0]!.sig).toBe('golden_parachute');
    hurt(game, me, 999, 'physical', 'Doom', 'a doom', mob, 'status');
    expect(game.state.mode).toBe('dead');
  });

  it('Overtime Watch: kills add time, hits taken remove it', () => {
    const { game, me, mob } = fight(HALL, 'queue_golem', 2, 1);
    wear(game, 'overtime_watch');
    game.dispatch({ type: 'DevSetClock', remainingMs: 300_000 });
    const start = game.state.clock.remainingMs;
    hurt(game, me, 5, 'physical', 'Poke', 'a poke', mob, 'status');
    expect(game.state.clock.remainingMs).toBe(start - 2000);
    mob.hp = 1;
    for (let n = 0; n < 60 && game.state.actors[mob.id]; n++) {
      me.ap = 6;
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    }
    expect(game.state.clock.remainingMs).toBe(start - 2000 + 5000);
  });

  it('Collapse Insurance: pays out when the clock runs out, and takes everything', () => {
    const { game, me, events } = setup(HALL);
    give(game, 'collapse_insurance');
    wear(game, 'crowbar');
    wear(game, 'hard_hat');
    give(game, 'stim_patch');
    game.dispatch({ type: 'DevSetClock', remainingMs: 100 });
    run(game, 300);
    // It pays out into the intermission, like any other way off a floor.
    expect(game.state.mode).toBe('intermission');
    game.dispatch({ type: 'Continue' });
    expect(game.state.mode).toBe('explore');
    expect(game.state.floor.depth).toBe(2);
    expect(me.hp).toBe(1);
    expect(me.inventory).toEqual([]);
    expect(me.equipment).toEqual({});
    expect(of(events, 'SignatureTriggered').map((e) => e.sig)).toContain('collapse_insurance');
  });

  it('Pocket Stairwell: a way down right here, at the price of every unopened box', () => {
    const { game, me, events } = setup(HALL);
    for (let i = 0; i < 3; i++) game.dispatch({ type: 'DevGiveBox', tier: 'stock' });
    const stairs = give(game, 'pocket_stairwell');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: stairs.uid });
    expect(tileAt(game.state.floor, me.pos.x, me.pos.y)).toBe(Tile.StairsDown);
    expect(of(events, 'BoxesVoided')[0]!.count).toBe(3);
    // The three are gone. What is left was earned by doing this.
    expect(game.state.party.boxes.map((b) => b.reason)).not.toContain('Developer generosity');
    expect(game.state.achievements.earned).toContain('void_where_prohibited');
    descend(game);
    expect(game.state.floor.depth).toBe(2);
  });
});

describe('a bigger bag', () => {
  it('grows with a bag worn on the back, and will not come off if the load would not fit', () => {
    const { game, me } = setup(HALL);
    const base = bagSize(me);
    game.dispatch({ type: 'DevGiveItem', defId: 'tote_for_life', tier: 'select' });
    const tote = me.inventory.find((it) => it.defId === 'tote_for_life')!;
    game.dispatch({ type: 'EquipItem', actorId: me.id, uid: tote.uid });
    expect(me.equipment.back).toBe(tote);
    // Three for the kind, two for being Select.
    expect(bagSize(me)).toBe(base + 5);
    while (me.inventory.length < bagSize(me)) give(game, 'chair_leg');
    game.dispatch({ type: 'UnequipItem', actorId: me.id, slot: 'back' });
    expect(me.equipment.back).toBe(tote);
    // A smaller one cannot be swapped in over a full load either.
    me.inventory.pop();
    game.dispatch({ type: 'DevGiveItem', defId: 'bum_bag', tier: 'scrap' });
    const bum = me.inventory.find((it) => it.defId === 'bum_bag')!;
    game.dispatch({ type: 'EquipItem', actorId: me.id, uid: bum.uid });
    expect(me.equipment.back).toBe(tote);
    me.inventory = [bum];
    game.dispatch({ type: 'EquipItem', actorId: me.id, uid: bum.uid });
    expect(me.equipment.back).toBe(bum);
    expect(bagSize(me)).toBe(base + 2);
  });

  it('grows with Might, with every floor survived, and for money at a workbench', () => {
    const game = Game.newRun('bigger-bag');
    const me = leaderOf(game.state);
    const base = bagSize(me);
    game.dispatch({ type: 'DevSetAttr', attr: 'might', value: me.attrs.might + 4 });
    expect(bagSize(me)).toBe(base + 2);
    game.dispatch({ type: 'DevIntermission' });
    game.dispatch({ type: 'Continue' });
    expect(game.state.floor.depth).toBe(2);
    expect(bagSize(me)).toBe(base + 2 + BAG_PER_FLOOR);
    // Outside a safe room there is no workbench.
    game.dispatch({ type: 'DevGiveCredits', amount: 1000 });
    const credits = game.state.party.credits;
    game.dispatch({ type: 'ExpandBag', actorId: me.id });
    expect(game.state.party.credits).toBe(credits);
    const room = game.state.floor.rooms.find((r) => r.kind === 'safe')!;
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: room.x + 1, y: room.y + 1 });
    game.tick(50);
    game.dispatch({ type: 'ExpandBag', actorId: me.id });
    game.dispatch({ type: 'ExpandBag', actorId: me.id });
    expect(bagSize(me)).toBe(base + 2 + BAG_PER_FLOOR + 2 * BAG_UPGRADE_SLOTS);
    expect(game.state.party.credits).toBe(credits - BAG_UPGRADE_PRICE - 2 * BAG_UPGRADE_PRICE);
  });
});

describe('the pile', () => {
  it('holds what a box gives that the bag cannot, to take, sell or scrap, and sells the rest on the way down', () => {
    const game = Game.newRun('pile');
    const events = record(game);
    const me = leaderOf(game.state);
    const s = game.state;
    const room = s.floor.rooms.find((r) => r.kind === 'safe')!;
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: room.x + 1, y: room.y + 1 });
    game.tick(50);
    while (me.inventory.length < bagSize(me)) give(game, 'chair_leg');
    const onFloor = s.floor.pickups.length;
    for (let n = 0; n < 4; n++) game.dispatch({ type: 'DevGiveBox', tier: 'select' });
    game.dispatch({ type: 'OpenAllBoxes' });
    // Nothing went on the floor, and nothing was lost.
    expect(s.floor.pickups).toHaveLength(onFloor);
    const gear = (s.party.pile ?? []).filter((it) => it.qty === 1);
    expect(gear.length).toBeGreaterThanOrEqual(3);
    expect(of(events, 'BoxOpened').reduce((n, e) => n + (e.piled ?? 0), 0)).toBe(s.party.pile!.length);

    // Full bag: nothing can be taken until something goes.
    const [first, second, third] = gear;
    game.dispatch({ type: 'PileTake', actorId: me.id, uid: first!.uid });
    expect(s.party.pile).toContain(first);
    const credits = s.party.credits;
    game.dispatch({ type: 'LootSell', actorId: me.id, uid: me.inventory[0]!.uid });
    expect(s.party.credits).toBeGreaterThan(credits);
    game.dispatch({ type: 'PileTake', actorId: me.id, uid: first!.uid });
    expect(me.inventory).toContain(first);
    expect(s.party.pile).not.toContain(first);

    const scrap = s.party.scrap;
    game.dispatch({ type: 'LootScrap', actorId: me.id, uid: second!.uid });
    expect(s.party.scrap).toBeGreaterThan(scrap);
    expect(s.party.pile).not.toContain(second);

    // What is left is sold when the party goes down.
    expect(s.party.pile).toContain(third);
    const before = s.party.credits;
    game.dispatch({ type: 'DevIntermission' });
    game.dispatch({ type: 'Continue' });
    expect(game.state.party.pile).toEqual([]);
    expect(game.state.party.credits).toBeGreaterThan(before);
    expect(of(events, 'PileSold')[0]!.why).toBe('left');
  });
});

describe('bound gear', () => {
  it('cannot be dropped out of the bag, any more than it can be sold', () => {
    const { game, me, events } = setup(HALL);
    const sword = give(game, 'non_refundable_sword', 'prime');
    game.dispatch({ type: 'DropItem', actorId: me.id, uid: sword.uid });
    expect(me.inventory).toContain(sword);
    expect(game.state.floor.pickups.some((p) => p.kind === 'item' && p.item === sword)).toBe(false);
    expect(of(events, 'ActionRefused').length).toBeGreaterThan(0);
  });
});
