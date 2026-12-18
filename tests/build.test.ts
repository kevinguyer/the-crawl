import { describe, expect, it } from 'vitest';
import { ABILITIES, abilityDef, castsToNext, CLASS_ABILITIES, GADGET_ABILITIES, SPELLS } from '../src/content/abilities';
import { CLASSES, classDef } from '../src/content/classes';
import { findItemDef, itemDef } from '../src/content/items';
import { PERKS } from '../src/content/perks';
import { EXPERIMENT_SCRAP, RECIPES, START_RECIPES } from '../src/content/recipes';
import { SKILLS, skillXpToNext } from '../src/content/skills';
import { SPECIES } from '../src/content/species';
import { TAGS } from '../src/content/tags';
import type { GameEvent } from '../src/core/events';
import { Game, LOCK_FUMBLE_MS } from '../src/core/game';
import { ATTR_POINTS_PER_LEVEL, REBRAND_DEPTH, xpToNextLevel } from '../src/core/rules';
import { deserialize as decodeSave, serialize as encodeSave } from '../src/core/save';
import { Tile } from '../src/core/tiles';
import { leaderOf, tileAt, type Actor } from '../src/core/types';
import { abilityView } from '../src/sim/abilities';
import { trainSkill } from '../src/sim/build';
import { applyStatus, startCombat } from '../src/sim/combat';
import { buildCost, scrapValue } from '../src/sim/crafting';
import { rebrandPending } from '../src/sim/rebrand';
import { buyPrice, sellPrice } from '../src/sim/services';
import { styleShares, tele } from '../src/sim/telemetry';
import { bagSize, lockChance, skillLevel } from '../src/sim/traits';
import { descend, give, record, run, spawn, untilPartyTurn, useArt } from './helpers';

const HALL = ['###############', '#@............#', '#.............#', '###############'];

function setup(rows: string[] = HALL, seed = 'build'): { game: Game; me: Actor; events: GameEvent[] } {
  const game = Game.newRun(seed);
  useArt(game, rows);
  game.state.show.request = null;
  return { game, me: leaderOf(game.state), events: record(game) };
}

function of<T extends GameEvent['type']>(events: GameEvent[], type: T): Extract<GameEvent, { type: T }>[] {
  return events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
}

const learn = (game: Game, id: string) => game.dispatch({ type: 'DevLearn', id });
const cast = (game: Game, id: string, x?: number, y?: number) => game.dispatch({ type: 'UseAbility', actorId: game.state.party.leader, id, x, y });

describe('the content', () => {
  it('is well formed', () => {
    expect(SPELLS).toHaveLength(24);
    for (const school of ['pyre', 'rime', 'hex', 'bodge']) expect(SPELLS.filter((sp) => sp.school === school)).toHaveLength(6);
    expect(new Set(ABILITIES.map((d) => d.id)).size).toBe(ABILITIES.length);
    expect(new Set(ABILITIES.map((d) => d.name)).size).toBe(ABILITIES.length);
    expect(SKILLS).toHaveLength(14);
    expect(SPECIES).toHaveLength(8);
    expect(CLASSES).toHaveLength(10);
    expect(new Set(PERKS.map((p) => p.id)).size).toBe(PERKS.length);
    for (const d of ABILITIES) {
      expect(d.text.length, d.id).toBeGreaterThan(10);
      expect(d.flavour.length, d.id).toBeGreaterThan(5);
      if (d.target !== 'self' && d.target !== 'door') expect(d.range, d.id).toBeGreaterThan(0);
    }
  });

  it('gives every class three abilities that exist, and three skills to lean on', () => {
    const used = new Set<string>();
    for (const c of CLASSES) {
      for (const id of c.abilities) {
        expect(abilityDef(id)?.kind, `${c.id}: ${id}`).toBe('class');
        used.add(id);
      }
      for (const id of c.affinities) expect(SKILLS.some((d) => d.id === id), `${c.id}: ${id}`).toBe(true);
      for (const tag of c.tags) expect(TAGS).toContain(tag);
      for (const id of c.grants?.spells ?? []) expect(abilityDef(id)?.kind).toBe('spell');
      for (const g of c.grants?.items ?? []) expect(findItemDef(g.defId), g.defId).toBeTruthy();
    }
    expect(used.size).toBe(CLASS_ABILITIES.length);
  });

  it('has a tome for every spell, a gadget for every gadget ability, and an item for every recipe', () => {
    for (const sp of SPELLS) expect(itemDef(`tome_${sp.id}`).use?.effect).toMatchObject({ type: 'learn', ability: sp.id });
    for (const g of GADGET_ABILITIES) expect(itemDef(`gadget_${g.id}`).ability).toBe(g.id);
    for (const r of RECIPES) expect(findItemDef(r.id), r.id).toBeTruthy();
    expect(START_RECIPES.length).toBeGreaterThanOrEqual(3);
  });
});

describe('levelling', () => {
  it('pays two attribute points a level and a perk pick every third', () => {
    const { game, me, events } = setup();
    game.dispatch({ type: 'DevGiveXp', amount: xpToNextLevel(1) });
    expect(me.level).toBe(2);
    expect(me.attrPoints).toBe(ATTR_POINTS_PER_LEVEL);
    expect(me.perkOffer).toBeNull();
    game.dispatch({ type: 'DevGiveXp', amount: xpToNextLevel(2) });
    expect(me.level).toBe(3);
    expect(me.attrPoints).toBe(2 * ATTR_POINTS_PER_LEVEL);
    expect(me.perkOffer).toHaveLength(3);
    expect(new Set(me.perkOffer).size).toBe(3);
    expect(of(events, 'PerkOffered')).toHaveLength(1);
  });

  it('spends points on attributes, and each attribute does what it says', () => {
    const { game, me, events } = setup();
    me.attrPoints = 5;
    const before = { hp: me.hpMax, mana: me.manaMax, dodge: me.dodge, dmg: [...me.attacks[0]!.damage], acc: me.attacks[0]!.accuracy };
    const hpBefore = me.hp;
    for (const attr of ['might', 'finesse', 'wits', 'grit', 'swagger'] as const) game.dispatch({ type: 'RaiseAttr', actorId: me.id, attr });
    expect(me.attrPoints).toBe(0);
    expect(me.attacks[0]!.damage).toEqual([before.dmg[0]! + 1, before.dmg[1]! + 1]);
    expect(me.attacks[0]!.accuracy).toBe(before.acc + 2);
    expect(me.dodge).toBe(before.dodge + 2);
    expect(me.manaMax).toBe(before.mana + 2);
    expect(me.hpMax).toBe(before.hp + 5);
    // New hit points arrive full.
    expect(me.hp).toBe(hpBefore + 5);
    expect(of(events, 'AttrRaised')).toHaveLength(5);

    game.dispatch({ type: 'RaiseAttr', actorId: me.id, attr: 'might' });
    expect(me.attrs.might).toBe(6);
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/No attribute points/);
  });

  it('lets a perk be picked once, and only from the three on offer', () => {
    const { game, me, events } = setup();
    game.dispatch({ type: 'DevGiveXp', amount: xpToNextLevel(1) + xpToNextLevel(2) });
    const offer = [...me.perkOffer!];
    const other = PERKS.find((p) => !offer.includes(p.id))!;
    game.dispatch({ type: 'ChoosePerk', actorId: me.id, perkId: other.id });
    expect(me.perks).toHaveLength(0);
    game.dispatch({ type: 'ChoosePerk', actorId: me.id, perkId: offer[1]! });
    expect(me.perks).toEqual([offer[1]]);
    expect(me.perkOffer).toBeNull();
    expect(me.perkPicks).toBe(0);
    expect(of(events, 'PerkChosen')[0]!.id).toBe(offer[1]);
    game.dispatch({ type: 'ChoosePerk', actorId: me.id, perkId: offer[0]! });
    expect(me.perks).toHaveLength(1);
  });

  it('folds perk numbers into the crawler, and hands over the ability a perk comes with', () => {
    const { game, me } = setup();
    const armor = me.armor;
    const bag = bagSize(me);
    game.dispatch({ type: 'DevGivePerk', id: 'thick_skin' });
    game.dispatch({ type: 'DevGivePerk', id: 'pack_rat' });
    game.dispatch({ type: 'DevGivePerk', id: 'union_break' });
    expect(me.armor).toBe(armor + 2);
    expect(bagSize(me)).toBeGreaterThan(bag);
    expect(me.abilities.map((k) => k.id)).toContain('union_break');
  });

  it('pays experience for achievements and for clearing a floor', () => {
    const game = Game.newRun('xp-sources');
    const events = record(game);
    const me = leaderOf(game.state);
    const st = game.state.floor.stairs[0]!;
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: st.x, y: st.y });
    const before = me.xp + me.level * 1000;
    game.dispatch({ type: 'Descend', actorId: me.id });
    expect(of(events, 'XpGained')[0]).toMatchObject({ amount: 40, reason: 'clearing the floor' });
    expect(me.xp + me.level * 1000).toBeGreaterThan(before);
  });
});

describe('skills', () => {
  it('go up by doing the thing, and announce it', () => {
    const { game, me, events } = setup();
    const mob = spawn(game, 'queue_golem', 2, 1, 'asleep');
    mob.hp = mob.hpMax = 10_000;
    startCombat(game, mob, true);
    for (let n = 0; n < 12; n++) {
      untilPartyTurn(game);
      if (game.state.mode !== 'combat') break;
      me.hp = me.hpMax;
      me.ap = me.apMax;
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
      game.dispatch({ type: 'EndTurn', actorId: me.id });
    }
    expect(skillLevel(me, 'unarmed')).toBeGreaterThan(1);
    const ups = of(events, 'SkillUp').filter((e) => e.skill === 'unarmed');
    expect(ups.length).toBeGreaterThan(0);
    expect(ups[0]).toMatchObject({ name: 'Unarmed', level: 2, technique: null });
  });

  it('make weapons more accurate and, every third level, harder hitting', () => {
    const { game, me } = setup();
    const before = { ...me.attacks[0]!, damage: [...me.attacks[0]!.damage] };
    game.dispatch({ type: 'DevSetSkill', skill: 'unarmed', level: 7 });
    expect(me.attacks[0]!.accuracy).toBe(before.accuracy + 12);
    expect(me.attacks[0]!.damage).toEqual([before.damage[0]! + 2, before.damage[1]! + 2]);
  });

  it('unlock a technique at level 5, and say which', () => {
    const { game, me, events } = setup();
    let need = 0;
    for (let level = 1; level < 5; level++) need += skillXpToNext(level);
    trainSkill(game.state, me, 'lockpicking', need);
    game.tick(50);
    expect(skillLevel(me, 'lockpicking')).toBe(5);
    const up = of(events, 'SkillUp').at(-1)!;
    expect(up.level).toBe(5);
    expect(up.technique).toBe(SKILLS.find((d) => d.id === 'lockpicking')!.tiers[0].name);
  });

  it('come half again as fast for the three a class leans on', () => {
    const { game, me } = setup();
    game.dispatch({ type: 'DevSetClass', id: 'janitor' });
    const [favoured] = classDef('janitor')!.affinities;
    const other = SKILLS.find((d) => !classDef('janitor')!.affinities.includes(d.id))!.id;
    trainSkill(game.state, me, favoured, 10);
    trainSkill(game.state, me, other, 10);
    expect(me.skills[favoured]!.xp + (me.skills[favoured]!.level - 1) * 1000).toBeGreaterThan(me.skills[other]!.xp + (me.skills[other]!.level - 1) * 1000);
  });
});

describe('lockpicking', () => {
  const VAULT = ['#######', '#@R...#', '#######'];

  it('opens the door on a success and costs the clock on a fumble', () => {
    let opened = 0;
    let fumbled = 0;
    for (let n = 0; n < 30; n++) {
      const { game, me, events } = setup(VAULT, `lock-${n}`);
      const clock = game.state.clock.remainingMs;
      game.dispatch({ type: 'PickLock', actorId: me.id });
      const result = of(events, 'LockPicked')[0]!;
      expect(result.chance).toBe(lockChance(me));
      if (result.success) {
        opened++;
        expect(tileAt(game.state.floor, 2, 1)).toBe(Tile.DoorOpen);
        expect(game.state.clock.remainingMs).toBe(clock);
      } else {
        fumbled++;
        expect(tileAt(game.state.floor, 2, 1)).toBe(Tile.DoorLocked);
        expect(game.state.clock.remainingMs).toBe(clock - LOCK_FUMBLE_MS);
      }
      expect(me.skills.lockpicking!.xp).toBeGreaterThan(0);
    }
    // 35% at the start: both happen, and fumbles are the more common.
    expect(opened).toBeGreaterThan(3);
    expect(fumbled).toBeGreaterThan(opened);
  });

  it('is refused with nothing to pick', () => {
    const { game, me, events } = setup();
    game.dispatch({ type: 'PickLock', actorId: me.id });
    expect(of(events, 'LockPicked')).toHaveLength(0);
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/no locked door/);
  });

  it('Master Key: the first lock tried on a floor always opens', () => {
    for (let n = 0; n < 10; n++) {
      const { game, me, events } = setup(VAULT, `master-${n}`);
      game.dispatch({ type: 'DevSetSkill', skill: 'lockpicking', level: 10 });
      game.dispatch({ type: 'PickLock', actorId: me.id });
      expect(of(events, 'LockPicked')[0]).toMatchObject({ success: true, chance: 100 });
    }
  });
});

describe('spells', () => {
  it('are learned by reading a tome, and practised by reading another', () => {
    const { game, me, events } = setup();
    const tome = give(game, 'tome_flick');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: tome.uid });
    expect(me.abilities.map((k) => k.id)).toEqual(['flick']);
    expect(me.inventory).not.toContain(tome);
    expect(of(events, 'AbilityLearned')[0]).toMatchObject({ id: 'flick', kind: 'spell', school: 'pyre', source: 'tome' });

    const again = give(game, 'tome_flick');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: again.uid });
    expect(me.abilities).toHaveLength(1);
    expect(me.abilities[0]!.uses).toBeGreaterThan(0);
  });

  it('cost Mana and action points, hurt what they are pointed at, and start the fight', () => {
    const { game, me, events } = setup();
    const mob = spawn(game, 'queue_golem', 6, 1, 'asleep');
    learn(game, 'flick');
    const mana = me.mana;
    cast(game, 'flick', 6, 1);
    expect(game.state.mode).toBe('combat');
    expect(game.state.combat!.ambush).toBe(true);
    expect(me.mana).toBe(mana - 3);
    expect(me.ap).toBe(me.apMax - 2);
    expect(mob.hp).toBeLessThan(mob.hpMax);
    expect(of(events, 'AbilityUsed')[0]).toMatchObject({ id: 'flick', kind: 'spell', hits: 1 });
    expect(of(events, 'ActorDamaged').some((e) => e.kind === 'ability' && e.actorId === mob.id)).toBe(true);
    expect(me.skills.pyre!.xp).toBeGreaterThan(0);
  });

  it('are refused without the Mana, out of range, with no target, or from a safe room', () => {
    const { game, me, events } = setup();
    spawn(game, 'queue_golem', 13, 1, 'asleep');
    learn(game, 'flick');
    const last = () => of(events, 'ActionRefused').at(-1)!.reason;
    cast(game, 'flick', 13, 1);
    expect(last()).toMatch(/Out of range/);
    cast(game, 'flick', 4, 1);
    expect(last()).toMatch(/hostile/);
    cast(game, 'flick');
    expect(last()).toMatch(/Pick a target/);
    me.mana = 1;
    cast(game, 'flick', 6, 1);
    expect(last()).toMatch(/Needs 3 Mana/);
    expect(game.state.mode).toBe('explore');
    expect(of(events, 'AbilityUsed')).toHaveLength(0);

    const safe = setup(['##########', '#@...SSSS#', '#....SSSS#', '##########']);
    spawn(safe.game, 'queue_golem', 2, 1, 'asleep');
    learn(safe.game, 'flick');
    safe.game.dispatch({ type: 'DevTeleport', actorId: safe.me.id, x: 6, y: 1 });
    cast(safe.game, 'flick', 2, 1);
    expect(of(safe.events, 'ActionRefused').at(-1)!.reason).toMatch(/safe room/);
  });

  it('level with use, and change at level 3', () => {
    const { game, me, events } = setup();
    learn(game, 'flick');
    const mob = spawn(game, 'queue_golem', 4, 1, 'asleep');
    const casts = castsToNext(1) + castsToNext(2);
    for (let n = 0; n < casts; n++) {
      mob.hp = mob.hpMax = 10_000;
      me.mana = me.manaMax;
      me.hp = me.hpMax;
      me.ap = me.apMax;
      untilPartyTurn(game);
      cast(game, 'flick', mob.pos.x, mob.pos.y);
    }
    expect(of(events, 'AbilityUsed')).toHaveLength(casts);
    expect(me.abilities[0]!.level).toBe(3);
    expect(of(events, 'AbilityLevelUp').map((e) => e.level)).toEqual([2, 3]);
    expect(of(events, 'AbilityLevelUp')[1]!.upgrade).toBe(abilityDef('flick')!.upgrade!.text);
    // Flick's upgrade: 1 Mana cheaper.
    expect(abilityView(game.state, me, 'flick')!.mana).toBe(2);
    expect(abilityView(game.state, me, 'flick')!.power).toBeGreaterThan(1.2);
  });

  it('get stronger with Wits', () => {
    const { game, me } = setup();
    learn(game, 'flick');
    const base = abilityView(game.state, me, 'flick')!.power;
    game.dispatch({ type: 'DevSetAttr', attr: 'wits', value: 10 });
    expect(abilityView(game.state, me, 'flick')!.power).toBeCloseTo(base + 0.3, 5);
    expect(me.manaMax).toBe(10 + 2 * 10);
  });

  it('Back Off throws the target into the wall, and that hurts as well', () => {
    const { game, events } = setup(['#######', '#@....#', '#######']);
    const mob = spawn(game, 'queue_golem', 3, 1, 'asleep');
    mob.hp = mob.hpMax = 500;
    learn(game, 'back_off');
    cast(game, 'back_off', 3, 1);
    // Thrown from 3 toward the wall at 6: it stops at 5 and hits the wall.
    expect(mob.pos).toEqual({ x: 5, y: 1 });
    const hits = of(events, 'ActorDamaged').filter((e) => e.actorId === mob.id);
    expect(hits).toHaveLength(2);
    expect(hits[1]!.source).toMatch(/scenery/);
  });

  it('Skip Ahead moves you, and Jiggle the Handle opens a locked door', () => {
    const { game, me } = setup(['########', '#@...R.#', '########']);
    learn(game, 'skip_ahead');
    learn(game, 'jiggle_the_handle');
    cast(game, 'skip_ahead', 4, 1);
    expect(me.pos).toEqual({ x: 4, y: 1 });
    cast(game, 'jiggle_the_handle', 5, 1);
    expect(tileAt(game.state.floor, 5, 1)).toBe(Tile.DoorOpen);
  });

  it('with an area catch everything in it', () => {
    const { game, me, events } = setup();
    const a = spawn(game, 'form_mite', 6, 1, 'asleep');
    const b = spawn(game, 'form_mite', 7, 2, 'asleep');
    a.hp = a.hpMax = 200;
    b.hp = b.hpMax = 200;
    learn(game, 'cold_snap');
    me.mana = me.manaMax = 20;
    cast(game, 'cold_snap', 6, 1);
    expect(of(events, 'AbilityUsed')[0]!.hits).toBe(2);
    for (const m of [a, b]) {
      expect(m.hp).toBeLessThan(200);
      expect(m.statuses.some((st) => st.id === 'chilled')).toBe(true);
    }
  });

  it('give Mana back slowly while exploring', () => {
    const { game, me } = setup();
    me.mana = 0;
    run(game, 11_000);
    expect(me.mana).toBe(2);
  });
});

describe('gadgets', () => {
  it('work for as long as they are carried, and cost Charge', () => {
    const { game, me, events } = setup();
    const baton = give(game, 'gadget_shock_baton');
    expect(me.abilities.map((k) => k.id)).toEqual(['shock_baton']);
    expect(of(events, 'AbilityLearned')[0]).toMatchObject({ kind: 'gadget', source: 'gadget' });
    const mob = spawn(game, 'queue_golem', 2, 1, 'asleep');
    const charge = me.charge;
    cast(game, 'shock_baton', 2, 1);
    expect(me.charge).toBe(charge - 1);
    expect(mob.hp).toBeLessThan(mob.hpMax);
    expect(me.skills.gadgetry!.xp).toBeGreaterThan(0);

    game.state.mode = 'explore';
    game.state.combat = null;
    game.dispatch({ type: 'DropItem', actorId: me.id, uid: baton.uid });
    expect(me.abilities).toHaveLength(0);
  });

  it('are refused when the Charge has run out, and a battery puts some back', () => {
    const { game, me, events } = setup();
    give(game, 'gadget_shock_baton');
    spawn(game, 'queue_golem', 2, 1, 'asleep');
    me.charge = 0;
    cast(game, 'shock_baton', 2, 1);
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/Needs 1 Charge/);
    const battery = give(game, 'battery_pack');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: battery.uid });
    expect(me.charge).toBeGreaterThan(0);
  });

  it('Scanner Pulse maps what is near and shows what lives there', () => {
    const { game, me } = setup(['###############', '#@....#.......#', '#.....#.......#', '###############']);
    const hidden = spawn(game, 'form_mite', 10, 1, 'asleep');
    give(game, 'gadget_scanner_pulse');
    me.charge = me.chargeMax = 4;
    expect(game.state.floor.explored[1 * 15 + 10]).toBe(0);
    cast(game, 'scanner_pulse');
    expect(game.state.floor.explored[1 * 15 + 10]).toBe(1);
    expect(hidden.spotted).toBe(true);
    expect(game.state.floor.scanUntilMs).toBeGreaterThan(game.state.timeMs);
    expect(game.state.mode).toBe('explore');
  });

  it('Tow Hook drags the target to you', () => {
    const { game, me } = setup();
    const mob = spawn(game, 'queue_golem', 7, 1, 'asleep');
    give(game, 'gadget_tow_hook');
    cast(game, 'tow_hook', 7, 1);
    expect(mob.pos).toEqual({ x: 3, y: 1 });
    expect(mob.statuses.some((st) => st.id === 'weakened')).toBe(true);
    expect(me.pos).toEqual({ x: 1, y: 1 });
  });
});

describe('crafting', () => {
  const BENCH = ['##########', '#@...SSSS#', '#....SSSS#', '##########'];
  const atBench = (seed = 'bench') => {
    const ctx = setup(BENCH, seed);
    ctx.game.dispatch({ type: 'DevTeleport', actorId: ctx.me.id, x: 6, y: 1 });
    return ctx;
  };

  it('drops scrap from kills', () => {
    const { game, events } = setup();
    const mob = spawn(game, 'form_mite', 2, 1, 'asleep');
    startCombat(game, mob, true);
    mob.hp = 0;
    game.kill(mob, 'a test', leaderOf(game.state));
    expect(game.state.party.scrap).toBeGreaterThan(0);
    expect(of(events, 'ScrapGained')[0]).toMatchObject({ reason: 'salvage' });
  });

  it('builds from a known recipe, for scrap, at a workbench only', () => {
    const { game, me, events } = atBench();
    game.dispatch({ type: 'DevGiveScrap', amount: 20 });
    const cost = buildCost(me, 'stim_patch');
    game.dispatch({ type: 'CraftItem', actorId: me.id, recipeId: 'stim_patch' });
    expect(game.state.party.scrap).toBe(20 - cost);
    expect(me.inventory.some((it) => it.defId === 'stim_patch')).toBe(true);
    expect(of(events, 'ItemCrafted')).toHaveLength(1);

    const unknown = RECIPES.find((r) => !r.start)!;
    game.dispatch({ type: 'CraftItem', actorId: me.id, recipeId: unknown.id });
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/do not know how/);

    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 1, y: 1 });
    game.dispatch({ type: 'CraftItem', actorId: me.id, recipeId: 'stim_patch' });
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/workbench/);
    expect(of(events, 'ItemCrafted')).toHaveLength(1);
  });

  it('takes gear apart for scrap', () => {
    const { game, me, events } = atBench();
    const item = give(game, 'fire_axe', 'select');
    const worth = scrapValue(me, item);
    expect(worth).toBeGreaterThan(0);
    game.dispatch({ type: 'DismantleItem', actorId: me.id, uid: item.uid });
    expect(me.inventory).not.toContain(item);
    expect(game.state.party.scrap).toBe(worth);
    expect(of(events, 'ItemDismantled')[0]!.scrap).toBe(worth);
  });

  it('experiments: sometimes a recipe, sometimes a bang, never a death', () => {
    let learned = 0;
    let failed = 0;
    for (let n = 0; n < 30; n++) {
      const { game, me, events } = atBench(`experiment-${n}`);
      game.dispatch({ type: 'DevGiveScrap', amount: EXPERIMENT_SCRAP });
      me.hp = 3;
      game.dispatch({ type: 'Experiment', actorId: me.id });
      expect(game.state.party.scrap).toBe(0);
      expect(me.hp).toBeGreaterThan(0);
      const done = of(events, 'ExperimentDone')[0]!;
      if (done.success) {
        learned++;
        expect(game.state.party.recipes).toHaveLength(START_RECIPES.length + 1);
        expect(of(events, 'RecipeLearned')[0]!.source).toBe('experiment');
      } else {
        failed++;
        expect(game.state.party.recipes).toHaveLength(START_RECIPES.length);
      }
    }
    expect(learned).toBeGreaterThan(5);
    expect(failed).toBeGreaterThan(5);
  });

  it('teaches a recipe from a schematic, and recharges for credits', () => {
    const { game, me, events } = atBench();
    const sheet = give(game, 'schematic');
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: sheet.uid });
    expect(game.state.party.recipes).toHaveLength(START_RECIPES.length + 1);
    expect(of(events, 'RecipeLearned')[0]!.source).toBe('schematic');

    me.charge = 0;
    game.dispatch({ type: 'DevGiveCredits', amount: 1000 });
    const credits = game.state.party.credits;
    game.dispatch({ type: 'Recharge', actorId: me.id });
    expect(me.charge).toBe(me.chargeMax);
    expect(game.state.party.credits).toBeLessThan(credits);
    expect(of(events, 'Recharged')[0]!.amount).toBe(me.chargeMax);
  });

  it('puts a spell book in every shop', () => {
    for (let n = 0; n < 5; n++) {
      const { game, me } = atBench(`stock-${n}`);
      game.dispatch({ type: 'VisitShop', actorId: me.id });
      const shop = game.state.floor.rooms[0]!.shop!;
      expect(shop.stock.some((e) => e.item.defId.startsWith('tome_'))).toBe(true);
    }
  });

  it('Swagger talks prices down, and a Haggler sells for double', () => {
    const { game, me } = atBench();
    game.dispatch({ type: 'VisitShop', actorId: me.id });
    const shop = game.state.floor.rooms[0]!.shop!;
    const entry = shop.stock[0]!;
    const full = buyPrice(game.state, me, entry, shop);
    game.dispatch({ type: 'DevSetAttr', attr: 'swagger', value: 10 });
    expect(buyPrice(game.state, me, entry, shop)).toBeLessThan(full);
    const axe = give(game, 'fire_axe', 'select');
    const plain = sellPrice(axe, me);
    game.dispatch({ type: 'DevGivePerk', id: 'haggler' });
    expect(sellPrice(axe, me)).toBe(plain * 2);
  });
});

describe('telemetry', () => {
  it('turns what the crawler does into shares of a style', () => {
    const { game } = setup();
    const none = styleShares(game.state);
    expect(Object.values(none).every((v) => v === 0)).toBe(true);
    tele(game.state, 'casts', 20);
    tele(game.state, 'dmg:spell', 300);
    const shares = styleShares(game.state);
    const total = Object.values(shares).reduce((sum, v) => sum + v, 0);
    expect(total).toBeCloseTo(1, 5);
    expect(shares.caster).toBe(Math.max(...Object.values(shares)));
  });

  it('counts what is done in a real fight', () => {
    const { game, me } = setup();
    const mob = spawn(game, 'form_mite', 2, 1, 'asleep');
    startCombat(game, mob, true);
    untilPartyTurn(game);
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    expect(Object.keys(game.state.telemetry).length).toBeGreaterThan(0);
    expect(styleShares(game.state).melee + styleShares(game.state).stealth).toBeGreaterThan(0);
  });
});

describe('the Rebrand', () => {
  function toRebrand(seed = 'rebrand'): { game: Game; me: Actor; events: GameEvent[] } {
    const game = Game.newRun(seed);
    const me = leaderOf(game.state);
    game.dispatch({ type: 'DevGotoFloor', depth: REBRAND_DEPTH });
    const events = record(game);
    const st = game.state.floor.stairs[0]!;
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: st.x, y: st.y });
    game.dispatch({ type: 'Descend', actorId: me.id });
    return { game, me, events };
  }

  it('is not offered before floor 3', () => {
    const game = Game.newRun('early');
    const me = leaderOf(game.state);
    const st = game.state.floor.stairs[0]!;
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: st.x, y: st.y });
    game.dispatch({ type: 'Descend', actorId: me.id });
    expect(game.state.mode).toBe('intermission');
    expect(game.state.intermission!.rebrand).toBeNull();
  });

  it('offers four species and four classes after floor 3, one of each a wildcard', () => {
    const { game, events } = toRebrand();
    const rb = game.state.intermission!.rebrand!;
    expect(rb.species).toHaveLength(4);
    expect(rb.classes).toHaveLength(4);
    expect(new Set(rb.species.map((o) => o.id)).size).toBe(4);
    expect(new Set(rb.classes.map((o) => o.id)).size).toBe(4);
    expect(rb.species.filter((o) => o.wildcard)).toHaveLength(1);
    expect(rb.classes.filter((o) => o.wildcard)).toHaveLength(1);
    for (const o of [...rb.species, ...rb.classes]) {
      expect(o.why.length).toBeGreaterThan(10);
      expect(o.why).not.toMatch(/[{}]/);
    }
    expect(of(events, 'RebrandOffered')).toHaveLength(1);
    expect(rebrandPending(game.state)).toBe(true);
  });

  it('holds the stairs until both are picked, species first', () => {
    const { game, me, events } = toRebrand();
    const rb = game.state.intermission!.rebrand!;
    game.dispatch({ type: 'Continue' });
    expect(game.state.mode).toBe('intermission');
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/Rebrand/);

    game.dispatch({ type: 'ChooseClass', classId: rb.classes[0]!.id });
    expect(me.cls).toBeNull();
    game.dispatch({ type: 'ChooseSpecies', speciesId: 'not_on_the_list' });
    expect(me.species).toBeNull();

    game.dispatch({ type: 'ChooseSpecies', speciesId: rb.species[0]!.id });
    expect(me.species).toBe(rb.species[0]!.id);
    game.dispatch({ type: 'ChooseSpecies', speciesId: rb.species[1]!.id });
    expect(me.species).toBe(rb.species[0]!.id);

    const levelThen = me.level;
    game.dispatch({ type: 'ChooseClass', classId: rb.classes[1]!.id });
    expect(me.cls).toBe(rb.classes[1]!.id);
    // The level it was picked at, whatever the achievement for picking is worth afterwards.
    expect(me.clsLevel).toBe(levelThen);
    expect(rebrandPending(game.state)).toBe(false);
    expect(of(events, 'SpeciesChosen')).toHaveLength(1);
    expect(of(events, 'ClassChosen')).toHaveLength(1);

    game.dispatch({ type: 'Continue' });
    expect(game.state.mode).toBe('explore');
    expect(game.state.floor.depth).toBe(REBRAND_DEPTH + 1);
  });

  it('leans toward how the crawler has played', () => {
    let fits = 0;
    const runs = 40;
    for (let n = 0; n < runs; n++) {
      const game = Game.newRun(`lean-${n}`);
      const me = leaderOf(game.state);
      game.dispatch({ type: 'DevGotoFloor', depth: REBRAND_DEPTH });
      tele(game.state, 'casts', 60);
      tele(game.state, 'dmg:spell', 900);
      const st = game.state.floor.stairs[0]!;
      game.dispatch({ type: 'DevTeleport', actorId: me.id, x: st.x, y: st.y });
      game.dispatch({ type: 'Descend', actorId: me.id });
      const rb = game.state.intermission!.rebrand!;
      fits += rb.classes.filter((o) => !o.wildcard && classDef(o.id)!.tags.includes('caster')).length;
    }
    const casters = CLASSES.filter((c) => c.tags.includes('caster')).length;
    // Drawn blind, three picks would hold 3 x casters / 10 on average. A caster's offers hold clearly more.
    expect(fits / runs).toBeGreaterThan((3 * casters) / CLASSES.length + 0.3);
  });

  it('a species shifts attributes, and takes off what no longer fits', () => {
    const { game, me } = setup();
    const noHead = SPECIES.find((sp) => sp.noSlots?.includes('head'));
    const grit = me.attrs.grit;
    game.dispatch({ type: 'DevSetSpecies', id: 'kiln_born' });
    expect(me.species).toBe('kiln_born');
    expect(me.attrs.grit).toBe(grit + 2);
    expect(me.attrs.finesse).toBe(4);
    expect(me.armor).toBeGreaterThanOrEqual(3);
    expect(me.hp).toBeLessThanOrEqual(me.hpMax);
    if (noHead) {
      const other = setup();
      const hat = give(other.game, 'hard_hat');
      other.game.dispatch({ type: 'EquipItem', actorId: other.me.id, uid: hat.uid });
      expect(other.me.equipment.head).toBe(hat);
      other.game.dispatch({ type: 'DevSetSpecies', id: noHead.id });
      expect(other.me.equipment.head).toBeUndefined();
      expect(other.me.inventory).toContain(hat);
      other.game.dispatch({ type: 'EquipItem', actorId: other.me.id, uid: hat.uid });
      expect(other.me.equipment.head).toBeUndefined();
    }
  });

  it('a class hands over its first ability now and the others two and four levels on', () => {
    const { game, me, events } = setup();
    const def = classDef('gaffer')!;
    game.dispatch({ type: 'DevSetClass', id: 'gaffer' });
    expect(me.abilities.map((k) => k.id)).toContain(def.abilities[0]);
    expect(me.abilities.map((k) => k.id)).not.toContain(def.abilities[1]);
    let xp = 0;
    for (let level = me.level; level < me.level + 2; level++) xp += xpToNextLevel(level);
    game.dispatch({ type: 'DevGiveXp', amount: xp });
    expect(me.abilities.map((k) => k.id)).toContain(def.abilities[1]);
    expect(me.abilities.map((k) => k.id)).not.toContain(def.abilities[2]);
    xp = xpToNextLevel(me.level) + xpToNextLevel(me.level + 1);
    game.dispatch({ type: 'DevGiveXp', amount: xp });
    expect(me.abilities.map((k) => k.id)).toContain(def.abilities[2]);
    expect(of(events, 'AbilityLearned').filter((e) => e.source === 'class')).toHaveLength(3);
  });

  it('every species and every class can be taken without anything breaking', () => {
    for (const sp of SPECIES) {
      for (const cl of CLASSES.filter((_, n) => n % SPECIES.length === SPECIES.indexOf(sp) % CLASSES.length || sp === SPECIES[0])) {
        const { game, me } = setup(HALL, `${sp.id}-${cl.id}`);
        game.dispatch({ type: 'DevSetSpecies', id: sp.id });
        game.dispatch({ type: 'DevSetClass', id: cl.id });
        expect(me.hp).toBeGreaterThan(0);
        expect(me.hpMax).toBeGreaterThan(0);
        expect(me.attacks.length).toBeGreaterThan(0);
        for (const k of me.abilities) expect(abilityView(game.state, me, k.id), k.id).toBeTruthy();
        const mob = spawn(game, 'form_mite', 2, 1, 'asleep');
        startCombat(game, mob, true);
        untilPartyTurn(game);
        game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
        game.dispatch({ type: 'EndTurn', actorId: me.id });
        run(game, 2000);
        expect(Number.isFinite(me.hp)).toBe(true);
      }
    }
  });

  it('plays through to the end of the run from a fresh start', () => {
    const game = Game.newRun('whole-run');
    const me = leaderOf(game.state);
    for (let depth = 1; depth < 5; depth++) {
      const st = game.state.floor.stairs[0]!;
      game.dispatch({ type: 'DevTeleport', actorId: me.id, x: st.x, y: st.y });
      descend(game);
    }
    expect(me.species).not.toBeNull();
    expect(me.cls).not.toBeNull();
    expect(game.state.floor.depth).toBe(5);
  });
});

describe('every ability', () => {
  it('can be used on a target without throwing, and does what its kind says', () => {
    for (const def of ABILITIES) {
      const { game, me, events } = setup(['###############', '#@............#', '#.............#', '#######R#######'], `ability-${def.id}`);
      game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 7, y: 2 });
      me.mana = me.manaMax = 60;
      me.charge = me.chargeMax = 10;
      game.state.party.scrap = 50;
      game.state.party.viewers = 1000;
      const mob = spawn(game, 'queue_golem', 8, 2, 'asleep');
      spawn(game, 'form_mite', 10, 2, 'asleep');
      mob.hp = mob.hpMax = 400;
      learn(game, def.id);
      if (def.combatOnly || def.target === 'self') {
        startCombat(game, mob, true);
        untilPartyTurn(game);
      }
      me.ap = 6;
      const target = def.target === 'enemy' ? mob.pos : def.target === 'door' ? { x: 7, y: 3 } : def.effects.some((e) => e.type === 'blink') ? { x: 5, y: 1 } : mob.pos;
      if (def.target === 'self') cast(game, def.id);
      else cast(game, def.id, target.x, target.y);
      const refused = of(events, 'ActionRefused').map((e) => e.reason);
      const used = of(events, 'AbilityUsed').filter((e) => e.id === def.id);
      // Fire Exit will not work with something hostile at your elbow; everything else goes off.
      if (def.effects.some((e) => e.type === 'escape')) expect(refused.join(' ')).toMatch(/next to you/);
      else expect(used, `${def.id}: ${refused.join(' | ')}`).toHaveLength(1);
      expect(Number.isFinite(me.hp) && Number.isFinite(mob.hp), def.id).toBe(true);
      run(game, 500);
    }
  });
});

describe('saving', () => {
  it('keeps the build, and brings an older save up to date', () => {
    const { game, me } = setup();
    game.dispatch({ type: 'DevGiveXp', amount: 500 });
    learn(game, 'flick');
    game.dispatch({ type: 'DevSetSpecies', id: 'lampmoth' });
    game.dispatch({ type: 'DevSetClass', id: 'gaffer' });
    game.dispatch({ type: 'DevGiveScrap', amount: 9 });
    const back = decodeSave(encodeSave(game.state));
    const them = leaderOf(back);
    expect(them.attrs).toEqual(me.attrs);
    expect(them.abilities).toEqual(me.abilities);
    expect(them.species).toBe('lampmoth');
    expect(them.cls).toBe('gaffer');
    expect(back.party.scrap).toBe(9);
    expect(back.party.recipes).toEqual(game.state.party.recipes);

    // A save from before the build existed: strip what version 6 added, and stamp it version 5.
    const old = JSON.parse(JSON.stringify(JSON.parse(encodeSave(Game.newRun('old').state))));
    old.version = 5;
    for (const a of Object.values(old.state.actors) as Record<string, unknown>[]) {
      for (const key of ['attrs', 'attrPoints', 'skills', 'perks', 'perkPicks', 'perkOffer', 'abilities', 'species', 'cls', 'clsLevel', 'fight', 'redirectTo', 'mimic']) delete a[key];
    }
    delete old.state.party.scrap;
    delete old.state.party.recipes;
    delete old.state.telemetry;
    delete old.state.buildNotices;
    delete old.state.clock.breakMs;
    const migrated = decodeSave(JSON.stringify(old));
    const crawler = leaderOf(migrated);
    expect(crawler.attrs).toEqual({ might: 5, finesse: 5, wits: 5, grit: 5, swagger: 5 });
    expect(crawler.abilities).toEqual([]);
    expect(migrated.party.recipes).toEqual(START_RECIPES);
    expect(migrated.clock.breakMs).toBe(0);
    const loaded = new Game(migrated);
    loaded.tick(50);
    expect(leaderOf(loaded.state).hpMax).toBeGreaterThan(0);
  });
});

describe('rules that perks, species and classes change', () => {
  const SAFE = ['##########', '#@...SSSS#', '#....SSSS#', '##########'];

  it('Kiln-born cannot be set burning, and the Committee cannot be stunned', () => {
    const kiln = setup();
    kiln.game.dispatch({ type: 'DevSetSpecies', id: 'kiln_born' });
    applyStatus(kiln.game, kiln.me, 'burning', 3);
    expect(kiln.me.statuses).toHaveLength(0);
    applyStatus(kiln.game, kiln.me, 'chilled', 3);
    expect(kiln.me.statuses.map((st) => st.id)).toEqual(['chilled']);

    const many = setup();
    many.game.dispatch({ type: 'DevSetSpecies', id: 'committee' });
    applyStatus(many.game, many.me, 'stunned', 2);
    expect(many.me.statuses).toHaveLength(0);
  });

  it('a Mouthpiece cannot sneak', () => {
    const { game, me, events } = setup();
    game.dispatch({ type: 'DevSetSpecies', id: 'mouthpiece' });
    game.dispatch({ type: 'ToggleSneak', actorId: me.id });
    expect(me.sneaking).toBe(false);
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/Mouthpiece/);
  });

  it('Blood Magic pays for missing Mana in hit points', () => {
    const { game, me } = setup();
    spawn(game, 'queue_golem', 4, 1, 'asleep');
    learn(game, 'flick');
    game.dispatch({ type: 'DevGivePerk', id: 'blood_magic' });
    me.mana = 1;
    const hp = me.hp;
    cast(game, 'flick', 4, 1);
    expect(me.mana).toBe(0);
    expect(me.hp).toBe(hp - 4);
  });

  it('Union Break stops the floor clock for a while, once a floor', () => {
    const { game, me, events } = setup();
    game.dispatch({ type: 'DevGivePerk', id: 'union_break' });
    const before = game.state.clock.remainingMs;
    cast(game, 'union_break');
    expect(game.state.clock.breakMs).toBeGreaterThan(0);
    const pause = game.state.clock.breakMs;
    run(game, 2000);
    expect(game.state.clock.remainingMs).toBe(before);
    run(game, pause);
    expect(game.state.clock.remainingMs).toBeLessThan(before);
    cast(game, 'union_break');
    expect(of(events, 'ActionRefused').at(-1)!.reason).toMatch(/Once a floor/);
    expect(me.abilities[0]!.usedOnFloor).toBe(1);
  });

  it('Loss Leader: the first thing in each shop is free and the second costs double', () => {
    const { game, me } = setup(SAFE);
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 6, y: 1 });
    game.dispatch({ type: 'VisitShop', actorId: me.id });
    const shop = game.state.floor.rooms[0]!.shop!;
    const [first, second] = shop.stock;
    const full = buyPrice(game.state, me, second!, shop);
    game.dispatch({ type: 'DevGivePerk', id: 'loss_leader' });
    game.dispatch({ type: 'DevGiveCredits', amount: 5000 });
    expect(buyPrice(game.state, me, first!, shop)).toBe(0);
    const credits = game.state.party.credits;
    game.dispatch({ type: 'BuyItem', actorId: me.id, uid: first!.item.uid });
    expect(game.state.party.credits).toBe(credits);
    expect(buyPrice(game.state, me, second!, shop)).toBe(full * 2);
    game.dispatch({ type: 'BuyItem', actorId: me.id, uid: second!.item.uid });
    const third = shop.stock[0]!;
    expect(buyPrice(game.state, me, third, shop)).toBeGreaterThan(0);
    expect(game.state.show.finePrintOwed).toBeFalsy();
  });

  it('a Workaholic gets half a rest, and Iron Liver gets more out of a patch', () => {
    const { game, me } = setup(SAFE);
    game.dispatch({ type: 'DevGivePerk', id: 'workaholic' });
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 6, y: 1 });
    me.hp = me.hpMax - 40;
    game.dispatch({ type: 'Rest', actorId: me.id });
    expect(me.hp).toBe(me.hpMax - 20);

    const plain = setup();
    plain.me.hp = 1;
    const patch = give(plain.game, 'stim_patch');
    plain.game.dispatch({ type: 'UseItem', actorId: plain.me.id, uid: patch.uid });
    const liver = setup();
    liver.game.dispatch({ type: 'DevGivePerk', id: 'iron_liver' });
    liver.me.hp = 1;
    const other = give(liver.game, 'stim_patch');
    liver.game.dispatch({ type: 'UseItem', actorId: liver.me.id, uid: other.uid });
    expect(liver.me.hp).toBeGreaterThan(plain.me.hp);
  });

  it('a Prop Master builds for less and gets two of anything used up', () => {
    const { game, me } = setup(SAFE);
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 6, y: 1 });
    const full = buildCost(me, 'stim_patch');
    game.dispatch({ type: 'DevSetClass', id: 'prop_master' });
    expect(buildCost(me, 'stim_patch')).toBeLessThan(full);
    game.state.party.scrap = 50;
    game.dispatch({ type: 'CraftItem', actorId: me.id, recipeId: 'stim_patch' });
    expect(me.inventory.find((it) => it.defId === 'stim_patch')!.qty).toBe(2);
  });

  it('a Debt Collector takes back a third of what a marked target loses', () => {
    const { game, me } = setup();
    game.dispatch({ type: 'DevSetClass', id: 'debt_collector' });
    const mob = spawn(game, 'queue_golem', 2, 1, 'asleep');
    mob.hp = mob.hpMax = 1000;
    startCombat(game, mob, true);
    untilPartyTurn(game);
    applyStatus(game, mob, 'marked', 5);
    me.hp = 10;
    let healed = false;
    for (let n = 0; n < 12 && !healed; n++) {
      me.ap = me.apMax;
      const before = me.hp;
      game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
      healed = me.hp > before;
    }
    expect(healed).toBe(true);
  });

  it('cooldowns count down by the turn in a fight and by the clock outside one', () => {
    const { game, me } = setup();
    game.dispatch({ type: 'DevSetClass', id: 'prop_master' });
    const mob = spawn(game, 'queue_golem', 4, 1, 'asleep');
    mob.hp = mob.hpMax = 1000;
    cast(game, 'improvise', 4, 1);
    const known = me.abilities.find((k) => k.id === 'improvise')!;
    const full = known.cooldown;
    expect(full).toBeGreaterThan(0);
    expect(abilityView(game.state, me, 'improvise')!.blocked).toMatch(/Ready in/);
    me.hp = me.hpMax = 5000;
    game.dispatch({ type: 'EndTurn', actorId: me.id });
    untilPartyTurn(game);
    expect(known.cooldown).toBe(full - 1);
  });
});
