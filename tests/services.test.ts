import { describe, expect, it } from 'vitest';
import { AFFIXES } from '../src/content/affixes';
import { itemDef } from '../src/content/items';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { SELL_SHARE } from '../src/core/rules';
import { deserialize, serialize } from '../src/core/save';
import { leaderOf, safeRoomAt, type Actor } from '../src/core/types';
import { hotbar, itemCard, itemName, trueName } from '../src/sim/gear';
import { isFlawed, makeItem, rollFloorGear } from '../src/sim/loot';
import { buyPrice, canTinker, currentShop, itemValue, refitCost, sellPrice, tinkerCost } from '../src/sim/services';
import { give, record, useArt, wear } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

// A hall with a safe room (S) at its east end, and a stairwell.
const WITH_SAFE = [
  '##################',
  '#@.........#SSSS.#',
  '#..........SSSSS.#',
  '#.........>#SSSS.#',
  '##################',
];

function setup(seed = 'services', depth = 1): { game: Game; me: Actor; events: GameEvent[] } {
  const game = Game.newRun(seed);
  if (depth > 1) game.dispatch({ type: 'DevGotoFloor', depth });
  useArt(game, WITH_SAFE);
  game.state.show.request = null;
  game.state.show.mutator = null;
  return { game, me: leaderOf(game.state), events: record(game) };
}

const enter = (game: Game) => game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: 13, y: 2 });
const leave = (game: Game) => game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: 2, y: 2 });

describe('rest', () => {
  it('is one per safe room, and only in a safe room', () => {
    const { game, me, events } = setup();
    me.hp = 3;
    game.dispatch({ type: 'Rest', actorId: me.id });
    expect(me.hp).toBe(3);
    expect(of(events, 'ActionRefused')).toHaveLength(1);

    enter(game);
    game.dispatch({ type: 'Rest', actorId: me.id });
    expect(me.hp).toBe(me.hpMax);
    expect(of(events, 'Rested')[0]!.amount).toBe(me.hpMax - 3);

    me.hp = 3;
    game.dispatch({ type: 'Rest', actorId: me.id });
    expect(me.hp).toBe(3);
    expect(of(events, 'Rested')).toHaveLength(1);
  });

  it('at full health is its own achievement', () => {
    const { game, me } = setup();
    enter(game);
    game.dispatch({ type: 'Rest', actorId: me.id });
    expect(game.state.achievements.earned).toContain('power_nap');
  });
});

describe('the shop', () => {
  it('is stocked the same way for the same run, and never restocks', () => {
    const a = setup('stock');
    const b = setup('stock');
    for (const g of [a.game, b.game]) {
      enter(g);
      g.dispatch({ type: 'VisitShop', actorId: g.state.party.leader });
    }
    const shop = currentShop(a.game.state)!;
    expect(shop.stock.length).toBeGreaterThanOrEqual(5);
    expect(shop.stock.map((e) => [e.item.defId, e.item.qty, e.price])).toEqual(currentShop(b.game.state)!.stock.map((e) => [e.item.defId, e.item.qty, e.price]));
    expect(shop.stock.some((e) => e.item.defId === 'stim_patch')).toBe(true);
    expect(of(a.events, 'ShopVisited')).toHaveLength(1);

    // Coming back later finds the same shelves, less whatever was bought.
    a.game.state.party.credits = 10_000;
    const first = shop.stock[0]!;
    const had = first.item.qty;
    a.game.dispatch({ type: 'BuyItem', actorId: a.me.id, uid: first.item.uid });
    leave(a.game);
    enter(a.game);
    a.game.dispatch({ type: 'VisitShop', actorId: a.me.id });
    const again = currentShop(a.game.state)!;
    expect(again).toBe(shop);
    expect(again.stock.find((e) => e.item.defId === first.item.defId)?.item.qty ?? 0).toBe(had - 1);
  });

  it('sells one at a time, for credits', () => {
    const { game, me, events } = setup();
    enter(game);
    game.dispatch({ type: 'VisitShop', actorId: me.id });
    const shop = currentShop(game.state)!;
    const entry = shop.stock.find((e) => e.item.defId === 'stim_patch')!;
    const price = buyPrice(game.state, me, entry);

    game.state.party.credits = price - 1;
    game.dispatch({ type: 'BuyItem', actorId: me.id, uid: entry.item.uid });
    expect(me.inventory).toHaveLength(0);
    expect(of(events, 'ItemBought')).toHaveLength(0);

    game.state.party.credits = price + 5;
    game.dispatch({ type: 'BuyItem', actorId: me.id, uid: entry.item.uid });
    expect(game.state.party.credits).toBe(5);
    expect(me.inventory.map((it) => [it.defId, it.qty])).toEqual([['stim_patch', 1]]);
    expect(entry.item.qty).toBe(2);
    expect(of(events, 'ItemBought')[0]).toMatchObject({ price });
    // What was bought is the player's own copy, not the shop's.
    expect(me.inventory[0]!.uid).not.toBe(entry.item.uid);
  });

  it('buys what is in the bag for a quarter of its worth', () => {
    const { game, me, events } = setup();
    enter(game);
    const bar = give(game, 'crowbar', 'select');
    const worth = itemValue(bar);
    expect(sellPrice(bar)).toBe(Math.floor(worth * SELL_SHARE));
    const credits = game.state.party.credits;
    game.dispatch({ type: 'SellItem', actorId: me.id, uid: bar.uid });
    expect(me.inventory).toHaveLength(0);
    expect(game.state.party.credits).toBe(credits + Math.floor(worth * SELL_SHARE));
    expect(of(events, 'ItemSold')).toHaveLength(1);

    // Not what is being worn, and not what cannot be got rid of.
    const hat = wear(game, 'hard_hat');
    game.dispatch({ type: 'SellItem', actorId: me.id, uid: hat.uid });
    expect(me.equipment.head).toBe(hat);
    const sword = give(game, 'non_refundable_sword');
    game.dispatch({ type: 'SellItem', actorId: me.id, uid: sword.uid });
    expect(me.inventory).toContain(sword);
  });

  it('values better things higher', () => {
    const at = (tier: 'stock' | 'select' | 'prime', level = 1) => itemValue(makeItem(1, 'crowbar', tier, level));
    expect(at('select')).toBeGreaterThan(at('stock'));
    expect(at('prime')).toBeGreaterThan(at('select'));
    expect(at('stock', 4)).toBeGreaterThan(at('stock', 1));
    expect(itemValue(makeItem(1, 'stim_patch', 'stock', 1))).toBeLessThan(at('stock'));
  });

  it('is shut on Inventory Day, and dearer on Cash Prizes', () => {
    const { game, me, events } = setup();
    enter(game);
    game.dispatch({ type: 'VisitShop', actorId: me.id });
    const entry = currentShop(game.state)!.stock[0]!;
    const usual = buyPrice(game.state, me, entry);
    game.state.show.mutator = 'cash_prizes';
    expect(buyPrice(game.state, me, entry)).toBe(Math.round(usual * 1.5));

    game.state.show.mutator = 'inventory_day';
    game.state.party.credits = 10_000;
    game.dispatch({ type: 'BuyItem', actorId: me.id, uid: entry.item.uid });
    expect(of(events, 'ItemBought')).toHaveLength(0);
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/shut/);
  });

  it('notices a window shopper', () => {
    const { game, me } = setup();
    for (let n = 0; n < 5; n++) {
      enter(game);
      game.dispatch({ type: 'VisitShop', actorId: me.id });
      leave(game);
    }
    expect(game.state.achievements.counters['run:windowShop']).toBe(5);
    expect(game.state.achievements.earned).toContain('window_shopper');
  });

  it('survives a save', () => {
    const { game, me } = setup();
    enter(game);
    game.dispatch({ type: 'VisitShop', actorId: me.id });
    game.state.party.credits = 500;
    const copy = new Game(deserialize(serialize(game.state)));
    expect(copy.state).toEqual(game.state);
    for (const g of [game, copy]) {
      const entry = currentShop(g.state)!.stock[1]!;
      g.dispatch({ type: 'BuyItem', actorId: g.state.party.leader, uid: entry.item.uid });
      g.dispatch({ type: 'Rest', actorId: g.state.party.leader });
    }
    expect(serialize(copy.state)).toBe(serialize(game.state));
  });
});

describe('The Fine Print', () => {
  it('makes everything free, and the shop collects at the intermission', () => {
    const { game, me, events } = setup();
    wear(game, 'the_fine_print', 'prime');
    enter(game);
    game.dispatch({ type: 'VisitShop', actorId: me.id });
    const entry = currentShop(game.state)!.stock.find((e) => e.price > 0)!;
    expect(buyPrice(game.state, me, entry)).toBe(0);
    game.state.party.credits = 0;
    game.dispatch({ type: 'BuyItem', actorId: me.id, uid: entry.item.uid });
    expect(of(events, 'ItemBought')[0]!.price).toBe(0);
    expect(game.state.show.finePrintOwed).toBe(true);

    const owned = () => me.inventory.length + Object.keys(me.equipment).length;
    const before = owned();
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 10, y: 3 });
    game.dispatch({ type: 'Descend', actorId: me.id });
    expect(game.state.mode).toBe('intermission');
    expect(owned()).toBe(before - 1);
    expect(of(events, 'ItemRepossessed')[0]!.by).toBe('The Fine Print');
    expect(game.state.intermission!.taken).toBeTruthy();
    expect(game.state.show.finePrintOwed).toBe(false);
    expect(game.state.achievements.earned).toContain('read_the_back');
  });

  it('costs nothing if nothing was taken', () => {
    const { game, me, events } = setup();
    wear(game, 'the_fine_print', 'prime');
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 10, y: 3 });
    game.dispatch({ type: 'Descend', actorId: me.id });
    expect(of(events, 'ItemRepossessed')).toHaveLength(0);
    expect(game.state.intermission!.taken).toBeNull();
  });
});

describe('unidentified gear', () => {
  it('turns up from the second floor, and some of it is flawed', () => {
    const roll = (depth: number) => Array.from({ length: 400 }, (_, n) => rollFloorGear(Rng.fromSeed(`unid-${depth}-${n}`, 'loot'), n + 1, depth, false));
    expect(roll(1).some((it) => it.unidentified)).toBe(false);
    const deeper = roll(3);
    const hidden = deeper.filter((it) => it.unidentified);
    expect(hidden.length).toBeGreaterThan(60);
    expect(hidden.length).toBeLessThan(340);
    const flawed = hidden.filter(isFlawed);
    expect(flawed.length).toBeGreaterThan(5);
    expect(flawed.length).toBeLessThan(hidden.length);
    // Only what nobody has looked at can be flawed.
    expect(deeper.filter((it) => !it.unidentified).some(isFlawed)).toBe(false);
    for (const flaw of AFFIXES.filter((a) => a.flaw)) expect(flaw.id).toBeTruthy();
  });

  it('gives nothing away until somebody looks', () => {
    const item = makeItem(1, 'the_intern', 'prime', 3);
    item.unidentified = true;
    expect(itemName(item)).toMatch(/^Unidentified /);
    expect(itemName(item)).not.toContain('Intern');
    expect(trueName(item)).toContain('Intern');
    const card = itemCard(item);
    expect(card.signature).toBeNull();
    expect(card.lines.join(' ')).toMatch(/workbench/);
    expect(sellPrice(item)).toBeLessThan(itemValue(item) * SELL_SHARE);
  });

  it('is identified for nothing at a workbench', () => {
    const { game, me, events } = setup();
    const item = give(game, 'crowbar', 'select', ['bent']);
    item.unidentified = true;
    game.dispatch({ type: 'IdentifyItem', actorId: me.id, uid: item.uid });
    expect(item.unidentified).toBe(true);

    enter(game);
    const credits = game.state.party.credits;
    game.dispatch({ type: 'IdentifyItem', actorId: me.id, uid: item.uid });
    expect(item.unidentified).toBeUndefined();
    expect(game.state.party.credits).toBe(credits);
    expect(of(events, 'ItemIdentified')[0]).toMatchObject({ how: 'workbench', flawed: true });
    expect(game.state.achievements.earned).not.toContain('blind_date');
  });

  it('is identified the hard way by putting it on', () => {
    const { game, me, events } = setup();
    const item = give(game, 'hard_hat', 'select', ['dented']);
    item.unidentified = true;
    game.dispatch({ type: 'EquipItem', actorId: me.id, uid: item.uid });
    expect(me.equipment.head).toBe(item);
    expect(item.unidentified).toBeUndefined();
    expect(of(events, 'ItemIdentified')[0]).toMatchObject({ how: 'worn', flawed: true });
    expect(game.state.achievements.earned).toContain('blind_date');
    expect(game.state.achievements.earned).toContain('buyer_beware');
  });

  it('carried trinkets with a use show on the hotbar', () => {
    const { game, me } = setup();
    const sign = give(game, 'applause_sign');
    expect(hotbar(me)).toContain(sign);
    expect(itemDef('applause_sign').use?.keeps).toBe(true);
  });
});

describe('the workbench', () => {
  it('refits gear to the floor you are on, for credits', () => {
    const { game, me, events } = setup('bench', 3);
    enter(game);
    const bar = give(game, 'crowbar', 'select');
    bar.level = 1;
    const cost = refitCost(game.state, bar);
    expect(cost).toBe(15 * 3 * 2);

    game.state.party.credits = cost - 1;
    game.dispatch({ type: 'RefitItem', actorId: me.id, uid: bar.uid });
    expect(bar.level).toBe(1);

    game.state.party.credits = cost;
    game.dispatch({ type: 'RefitItem', actorId: me.id, uid: bar.uid });
    expect(bar.level).toBe(3);
    expect(game.state.party.credits).toBe(0);
    expect(of(events, 'ItemRefitted')).toHaveLength(1);
    expect(refitCost(game.state, bar)).toBe(0);
  });

  it('re-rolls affixes on Select gear and better', () => {
    const { game, me, events } = setup('tinker', 2);
    enter(game);
    const plain = give(game, 'crowbar', 'stock');
    expect(canTinker(plain)).toBe(false);
    const bar = give(game, 'fire_axe', 'prime', ['sharpened', 'of_vigor']);
    expect(canTinker(bar)).toBe(true);
    const cost = tinkerCost(game.state, bar);
    game.state.party.credits = cost * 12;
    const seen = new Set<string>();
    for (let n = 0; n < 12; n++) {
      game.dispatch({ type: 'TinkerItem', actorId: me.id, uid: bar.uid });
      expect(bar.affixes.length).toBe(2);
      expect(isFlawed(bar)).toBe(false);
      seen.add(bar.affixes.join('+'));
    }
    expect(seen.size).toBeGreaterThan(2);
    expect(game.state.party.credits).toBe(0);
    expect(of(events, 'ItemTinkered')).toHaveLength(12);
    expect(game.state.achievements.earned).toContain('aftermarket');
  });

  it('works on what is being worn, too', () => {
    const { game, me } = setup('worn', 2);
    const hat = wear(game, 'hard_hat', 'select');
    hat.level = 1;
    enter(game);
    game.state.party.credits = 1000;
    const armor = me.armor;
    game.dispatch({ type: 'RefitItem', actorId: me.id, uid: hat.uid });
    expect(hat.level).toBe(2);
    expect(me.armor).toBeGreaterThanOrEqual(armor);
    expect(safeRoomAt(game.state.floor, me.pos.x, me.pos.y)).not.toBeNull();
  });
});
