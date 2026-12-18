import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '../src/content/achievements';
import { BOSSES, bossDef, districtBosses, floorBoss } from '../src/content/bosses';
import { ELITES } from '../src/content/elites';
import { itemDef } from '../src/content/items';
import { KITS } from '../src/content/kits';
import { mobDef } from '../src/content/mobs';
import { SPONSORS } from '../src/content/sponsors';
import { THEMES } from '../src/content/themes';
import { isLocked, lockedIds, UNLOCKS } from '../src/content/unlocks';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { aName, theName } from '../src/core/names';
import { MAX_DEPTH } from '../src/core/rules';
import { deserialize, SAVE_VERSION, serialize } from '../src/core/save';
import { DOOR, Tile, WALKABLE } from '../src/core/tiles';
import { leaderOf, TIERS, type Actor } from '../src/core/types';
import { bossBoxTier, eliteChance, specialText } from '../src/sim/bosses';
import { hurt, perceives, startCombat } from '../src/sim/combat';
import { bfsDistances } from '../src/sim/grid';
import { buildRebrand } from '../src/sim/rebrand';
import { buildEstate, estateTier, fameScore } from '../src/sim/legacy';
import { gainViewers } from '../src/sim/show';
import { ROUND_MS, TICKET_MS, TIDE_HIGH_MS, TIDE_LOW_MS, VALVE_MAX_MS } from '../src/sim/themeRules';
import { backupFileName, makeBackup, readBackup } from '../src/systems/backup';
import { attachProfile, emptyProfile, legacyFor, MEMORIAL_LIMIT, parseProfile } from '../src/systems/profile';
import { give, passTurn, record, run, spawn, untilPartyTurn, useArt, wear } from './helpers';

const HALL = ['###############', '#@............#', '#.............#', '#.............#', '###############'];

function setup(rows: string[] = HALL, seed = 'm6', depth = 1): { game: Game; me: Actor; events: GameEvent[] } {
  const game = Game.newRun(seed);
  if (depth > 1) game.dispatch({ type: 'DevGotoFloor', depth });
  useArt(game, rows);
  game.state.show.request = null;
  return { game, me: leaderOf(game.state), events: record(game) };
}

function of<T extends GameEvent['type']>(events: GameEvent[], type: T): Extract<GameEvent, { type: T }>[] {
  return events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
}

const themed = (events: GameEvent[], what: string) => of(events, 'ThemeEvent').filter((e) => e.what === what);
const at = (game: Game, x: number, y: number) => game.state.floor.tiles[y * game.state.floor.width + x];
const put = (game: Game, x: number, y: number, tile: number) => (game.state.floor.tiles[y * game.state.floor.width + x] = tile);
const step = (game: Game, dx: number, dy: number, ms = 400) => {
  const actorId = game.state.party.leader;
  game.dispatch({ type: 'SetMoveIntent', actorId, dx, dy });
  run(game, ms);
  game.dispatch({ type: 'ClearMoveIntent', actorId });
};

// ---------------------------------------------------------------- content

describe('M6 content', () => {
  it('has two district bosses and one floor boss for every theme, each with a second act where it should', () => {
    expect(THEMES).toHaveLength(7);
    for (const theme of THEMES) {
      expect(districtBosses(theme.id), theme.id).toHaveLength(2);
      const boss = floorBoss(theme.id)!;
      expect(boss, theme.id).toBeTruthy();
      expect(boss.boss.phase2?.name, theme.id).toBeTruthy();
      expect(theme.rule.name.length, theme.id).toBeGreaterThan(3);
      expect(theme.rule.text.length, theme.id).toBeGreaterThan(30);
    }
    expect(BOSSES).toHaveLength(21);
    expect(new Set(BOSSES.map((b) => b.id)).size).toBe(21);
    for (const b of BOSSES) {
      expect(mobDef(b.id), b.id).toBe(b);
      if (b.boss.escorts) expect(mobDef(b.boss.escorts[0])?.theme, `${b.id} escort ${b.boss.escorts[0]}`).toBe(b.theme);
      for (const move of [...(b.boss.moves ?? []), ...(b.boss.phase2?.moves ?? [])]) {
        if (move.kind === 'summon') expect(mobDef(move.mob)?.theme, `${b.id} summons ${move.mob}`).toBe(b.theme);
      }
    }
  });

  it('names bosses without a stray article', () => {
    expect(theName('Form Mite')).toBe('the Form Mite');
    expect(theName('The Registrar')).toBe('the Registrar');
    expect(theName('Bailiff Morrow')).toBe('Bailiff Morrow');
    expect(aName('Form Mite')).toBe('a Form Mite');
    expect(aName('Uncle Chuckles')).toBe('Uncle Chuckles');
  });

  it('has eight elite affixes, nine kits whose items all exist, and unlocks that point at real things', () => {
    expect(ELITES).toHaveLength(8);
    expect(KITS).toHaveLength(9);
    for (const kit of KITS) for (const entry of kit.items) expect(itemDef(entry.defId).id, `${kit.id}: ${entry.defId}`).toBe(entry.defId);
    for (const u of UNLOCKS) {
      if (u.kind === 'kit') expect(KITS.some((k) => k.id === u.target), u.id).toBe(true);
      if (u.kind === 'sponsor') expect(SPONSORS.some((sp) => sp.id === u.target), u.id).toBe(true);
    }
    // Three kits are open from the first run.
    expect(KITS.filter((k) => !isLocked(lockedIds(emptyProfile()), 'kit', k.id)).map((k) => k.id)).toEqual(['standard', 'brawler', 'scrounger']);
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(113);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
  });
});

// ---------------------------------------------------------------- generated floors

describe('themed floors', () => {
  it('dress every theme with its own furniture, and never cut the stairs off', () => {
    const seen: Record<string, Set<number>> = {};
    for (const theme of THEMES) {
      seen[theme.id] = new Set();
      for (const seed of ['one', 'two', 'three']) {
        const game = Game.newRun(seed);
        for (const depth of [1, 3, 5]) {
          game.dispatch({ type: 'DevGotoFloor', depth });
          game.dispatch({ type: 'DevSetTheme', id: theme.id });
          const f = game.state.floor;
          const where = `${theme.id} ${seed} floor ${depth}`;
          expect(f.themeId, where).toBe(theme.id);
          for (const t of f.tiles) seen[theme.id]!.add(t);
          // Every stairwell can be walked to, with the tide in and every valve and dispenser in the way.
          const open = (i: number) => (WALKABLE[f.tiles[i]!]! || DOOR[f.tiles[i]!]!) && f.tiles[i] !== Tile.TideLow;
          const dist = bfsDistances(f.tiles, f.width, f.height, [f.entry.y * f.width + f.entry.x], open);
          for (const st of f.stairs) expect(dist[st.y * f.width + st.x], where).toBeGreaterThanOrEqual(0);
          // Nothing starts out standing in a wall or on something solid.
          for (const a of Object.values(game.state.actors)) expect(WALKABLE[f.tiles[a.pos.y * f.width + a.pos.x]!], `${where}: ${a.name}`).toBe(true);
          expect(f.tiles[f.entry.y * f.width + f.entry.x], where).toBe(Tile.Floor);
          if (theme.id === 'boiler') {
            expect(f.theme.valves!.length, where).toBeGreaterThan(0);
            for (const v of f.theme.valves!) expect(f.tiles[v.i], where).toBe(Tile.Valve);
          }
          if (theme.id === 'foreclosure') expect(f.theme.houseRule, where).toBeTruthy();
          if (theme.id === 'lowtide') for (const i of f.theme.tide!.tiles) expect(f.tiles[i], where).toBe(Tile.TideLow);
        }
      }
    }
    expect(seen['intake']!.has(Tile.Dispenser)).toBe(true);
    expect(seen['overgrowth']!.has(Tile.Vegetation)).toBe(true);
    expect(seen['backlot']!.has(Tile.Stage)).toBe(true);
    expect(seen['coldchain']!.has(Tile.Ice)).toBe(true);
    expect([Tile.ConveyorN, Tile.ConveyorE, Tile.ConveyorS, Tile.ConveyorW].some((t) => seen['coldchain']!.has(t))).toBe(true);
    expect(seen['lowtide']!.has(Tile.TideLow)).toBe(true);
    expect(seen['foreclosure']!.has(Tile.Lawn)).toBe(true);
    expect(seen['boiler']!.has(Tile.Valve)).toBe(true);
  }, 30_000);

  it('put a district boss on every floor and a floor boss on the nearest open stairs from floor 2', () => {
    for (const seed of ['kings', 'queens']) {
      const game = Game.newRun(seed);
      for (let depth = 1; depth <= MAX_DEPTH; depth++) {
        if (depth > 1) game.dispatch({ type: 'DevGotoFloor', depth });
        const s = game.state;
        const where = `${seed} floor ${depth}`;
        const mobs = Object.values(s.actors).filter((a) => a.kind === 'mob');
        const district = mobs.filter((m) => m.boss === 'district');
        const floor = mobs.filter((m) => m.boss === 'floor');
        expect(district, where).toHaveLength(1);
        expect(bossDef(district[0]!.bossId)!.theme, where).toBe(s.floor.themeId);
        expect(floor, where).toHaveLength(depth >= 2 ? 1 : 0);
        if (depth === 1) expect(mobs.some((m) => m.elite && !m.boss), where).toBe(false);
        if (floor[0]) {
          const arena = s.floor.rooms.find((r) => r.arena)!;
          expect(arena.kind, where).toBe('stairs');
          const b = floor[0];
          expect(b.pos.x >= arena.x && b.pos.x < arena.x + arena.w && b.pos.y >= arena.y && b.pos.y < arena.y + arena.h, where).toBe(true);
          expect(b.bossId, where).toBe(floorBoss(s.floor.themeId)!.id);
        }
        // Lurkers start out of sight.
        for (const m of mobs) if (m.behavior === 'lurk') expect(m.hidden, where).toBe(true);
      }
    }
  });

  it('roll no elites on floor 1 and never more than three mobs in ten', () => {
    expect(eliteChance(1)).toBe(0);
    expect(eliteChance(2)).toBeCloseTo(0.08);
    expect(eliteChance(4)).toBeCloseTo(0.24);
    expect(eliteChance(5)).toBe(0.3);
    expect(eliteChance(9)).toBe(0.3);
  });
});

// ---------------------------------------------------------------- the seven rules

describe('Intake: Take a Number', () => {
  it('hides a ticket holder from the staff, until the ticket runs out', () => {
    const { game, me, events } = setup(['#########', '#@......#', '#########']);
    put(game, 2, 1, Tile.Dispenser);
    const mite = spawn(game, 'form_mite', 5, 1);
    expect(perceives(game.state, mite, me)).toBe(true);
    step(game, 1, 0, 100);
    expect(themed(events, 'ticketTaken')).toHaveLength(1);
    expect(game.state.floor.theme.ticketMs).toBeGreaterThan(TICKET_MS - 1000);
    // It is used up: one ticket a dispenser.
    expect(at(game, 2, 1)).toBe(Tile.Clutter);
    expect(perceives(game.state, mite, me)).toBe(false);
    run(game, 5000);
    expect(game.state.mode).toBe('explore');
    run(game, TICKET_MS);
    expect(themed(events, 'ticketCalled')).toHaveLength(1);
    expect(game.state.mode).toBe('combat');
  });

  it('tears the ticket up the moment you hit something, and bosses never queued', () => {
    const { game, me, events } = setup(['#########', '#@......#', '#########']);
    const mite = spawn(game, 'form_mite', 2, 1, 'asleep');
    game.dispatch({ type: 'DevTheme', what: 'ticket' });
    expect(perceives(game.state, mite, me)).toBe(false);
    game.dispatch({ type: 'DevSpawnBoss', id: 'deputy_pell', x: 6, y: 1 });
    const boss = Object.values(game.state.actors).find((a) => a.boss)!;
    expect(perceives(game.state, boss, me)).toBe(true);
    delete game.state.actors[boss.id];
    step(game, 1, 0, 100);
    expect(game.state.mode).toBe('combat');
    expect(game.state.floor.theme.ticketMs).toBe(0);
    expect(themed(events, 'ticketVoid')).toHaveLength(1);
  });
});

describe('Overgrowth: Fire Hazard', () => {
  it('sets undergrowth alight when something standing in it takes fire damage, and the fire spreads and burns out', () => {
    const { game, events } = setup(['###########', '#@........#', '#.........#', '###########']);
    for (let x = 4; x <= 9; x++) for (let y = 1; y <= 2; y++) put(game, x, y, Tile.Vegetation);
    const hound = spawn(game, mobDef('spore_hound') ? 'spore_hound' : 'form_mite', 6, 1, 'asleep');
    hurt(game, hound, 1, 'fire', 'a test', 'a test', leaderOf(game.state), 'item');
    game.tick(50);
    expect(at(game, 6, 1)).toBe(Tile.Fire);
    expect(themed(events, 'fireStarted')).toHaveLength(1);
    const hp = hound.hp;
    game.state.mode === 'combat' && game.dispatch({ type: 'EndTurn', actorId: game.state.party.leader });
    // Fire burns whoever stands in it, as floor damage.
    for (let n = 0; n < 40 && hound.hp === hp && hound.hp > 0; n++) run(game, 500);
    expect(hound.hp).toBeLessThan(hp);
    expect(of(events, 'ActorDamaged').some((e) => e.kind === 'hazard' && e.damageType === 'fire')).toBe(true);
  });

  it('spreads through green tiles and leaves bare floor behind', () => {
    const { game, events } = setup(['###########', '#@........#', '#.........#', '###########']);
    for (let x = 4; x <= 9; x++) for (let y = 1; y <= 2; y++) put(game, x, y, Tile.Vegetation);
    game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: 5, y: 1 });
    game.dispatch({ type: 'DevTheme', what: 'fire' });
    game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: 1, y: 1 });
    expect(at(game, 5, 1)).toBe(Tile.Fire);
    run(game, 60_000);
    const tiles = [];
    for (let x = 4; x <= 9; x++) for (let y = 1; y <= 2; y++) tiles.push(at(game, x, y));
    expect(tiles.filter((t) => t === Tile.Fire)).toHaveLength(0);
    expect(tiles.filter((t) => t === Tile.Floor).length).toBeGreaterThan(6);
    expect(themed(events, 'fireOut')).toHaveLength(1);
  });

  it('hurts whoever stands in a spore cloud', () => {
    const { game, me, events } = setup(['#####', '#@..#', '#...#', '#####']);
    game.state.floor.theme.clouds = [{ x: 1, y: 1 }];
    run(game, 3000);
    expect(me.hp).toBeLessThan(me.hpMax);
    expect(themed(events, 'spores').length).toBeGreaterThan(0);
    expect(of(events, 'ActorDamaged').every((e) => e.kind === 'hazard')).toBe(true);
  });
});

describe('Backlot: Stage Lights', () => {
  it('doubles viewers under the lights, and makes sneaking useless there', () => {
    const { game, me } = setup(['###########', '#@........#', '###########']);
    const other = setup(['###########', '#@........#', '###########']);
    const dark = gainViewers(other.game.state, 100, 'a test');
    put(game, 1, 1, Tile.Stage);
    const lit = gainViewers(game.state, 100, 'a test');
    expect(dark).toBeGreaterThan(0);
    expect(lit).toBe(dark * 2);
    put(game, 1, 1, Tile.Floor);
    const grip = spawn(game, mobDef('boom_operator') ? 'boom_operator' : 'form_mite', 6, 1);
    me.sneaking = true;
    const quiet = perceives(game.state, grip, me);
    put(game, 1, 1, Tile.Stage);
    expect(quiet).toBe(false);
    expect(perceives(game.state, grip, me)).toBe(true);
  });
});

describe('Coldchain: In Transit', () => {
  it('slides whoever steps onto ice until something stops them', () => {
    const { game, me } = setup(['###########', '#@........#', '###########']);
    for (let x = 2; x <= 6; x++) put(game, x, 1, Tile.Ice);
    step(game, 1, 0, 100);
    // One step went on for six tiles: onto the ice, across it, and off the far end.
    expect(me.pos).toEqual({ x: 7, y: 1 });
  });

  it('carries whatever stands on a conveyor, crawler or mob', () => {
    const { game, me } = setup(['######################', '#.@..................#', '#....................#', '#....................#', '######################']);
    for (let x = 2; x <= 6; x++) put(game, x, 1, Tile.ConveyorE);
    for (let x = 14; x <= 19; x++) put(game, x, 3, Tile.ConveyorW);
    const mite = spawn(game, 'form_mite', 19, 3, 'asleep');
    run(game, 1600);
    expect(me.pos.x).toBeGreaterThanOrEqual(5);
    expect(mite.pos.x).toBeLessThanOrEqual(17);
    run(game, 3000);
    // Off the end, they stop.
    expect(me.pos).toEqual({ x: 7, y: 1 });
    expect(mite.pos).toEqual({ x: 13, y: 3 });
    expect(game.state.mode).toBe('explore');
  });

  it('moves a fighter two tiles along the belt at the end of its turn', () => {
    const { game, me } = setup(['###############', '#.@...........#', '###############']);
    for (let x = 2; x <= 8; x++) put(game, x, 1, Tile.ConveyorE);
    const mite = spawn(game, 'form_mite', 13, 1, 'asleep');
    startCombat(game, mite, true);
    untilPartyTurn(game);
    const from = me.pos.x;
    passTurn(game);
    expect(me.pos.x).toBe(from + 2);
  });
});

describe('Low Tide: Tide Tables', () => {
  const beach = (): { game: Game; me: Actor; events: GameEvent[] } => {
    const made = setup(['###########', '#@........#', '#.........#', '###########']);
    const f = made.game.state.floor;
    const pool: number[] = [];
    for (let x = 4; x <= 6; x++) for (let y = 1; y <= 2; y++) pool.push(y * f.width + x);
    for (const i of pool) f.tiles[i] = Tile.TideLow;
    f.theme.tide = { tiles: pool, high: false, ms: TIDE_LOW_MS, warned: false };
    return made;
  };

  it('covers the sand on a timetable, with a warning, and uncovers it again', () => {
    const { game, events } = beach();
    run(game, TIDE_LOW_MS - 3000);
    expect(themed(events, 'tideWarning')).toHaveLength(1);
    expect(at(game, 5, 1)).toBe(Tile.TideLow);
    run(game, 3500);
    expect(at(game, 5, 1)).toBe(Tile.TideHigh);
    expect(WALKABLE[Tile.TideHigh]).toBe(false);
    expect(themed(events, 'tideIn')).toHaveLength(1);
    run(game, TIDE_HIGH_MS + 500);
    expect(at(game, 5, 1)).toBe(Tile.TideLow);
    expect(themed(events, 'tideOut')).toHaveLength(1);
  });

  it('washes out and hurts anything standing on the sand when it turns', () => {
    const { game, me, events } = beach();
    const mite = spawn(game, 'form_mite', 6, 2, 'asleep');
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 4, y: 1 });
    game.dispatch({ type: 'DevTheme', what: 'tide' });
    expect(at(game, 4, 1)).toBe(Tile.TideHigh);
    expect(WALKABLE[at(game, me.pos.x, me.pos.y)!]).toBe(true);
    expect(WALKABLE[at(game, mite.pos.x, mite.pos.y)!]).toBe(true);
    expect(me.hp).toBeLessThan(me.hpMax);
    expect(mite.hp).toBeLessThan(mite.hpMax);
    const swept = themed(events, 'sweptAway');
    expect(swept.map((e) => e.tone).sort()).toEqual(['good', 'hurt']);
    expect(swept.find((e) => e.tone === 'good')!.count).toBe(1);
  });
});

describe('Foreclosure Estates: House Rules', () => {
  it('brings the street down on anyone who breaks the rule, and then gives them a moment', () => {
    const { game, me, events } = setup(['####################', '#@.................#', '#..................#', '####################']);
    game.state.floor.themeId = 'foreclosure';
    game.state.floor.theme.houseRule = 'grass';
    put(game, 2, 1, Tile.Lawn);
    put(game, 3, 1, Tile.Lawn);
    const near = spawn(game, 'form_mite', 12, 2, 'asleep');
    const also = spawn(game, 'form_mite', 16, 2, 'asleep');
    step(game, 1, 0, 100);
    const broken = themed(events, 'ruleBroken');
    expect(broken).toHaveLength(1);
    expect(broken[0]!.count).toBe(2);
    expect(game.state.mode).toBe('combat');
    expect(near.aware && also.aware).toBe(true);
    expect(game.state.floor.theme.breaches).toBe(1);
    // A second offence straight away is not a second complaint.
    untilPartyTurn(game);
    game.dispatch({ type: 'CombatClick', actorId: me.id, x: 3, y: 1 });
    run(game, 1000);
    expect(themed(events, 'ruleBroken')).toHaveLength(1);
  });

  it('counts a fourth round, a thrown item or a spell against the rule that forbids it', () => {
    const quiet = setup(['####################', '#@.................#', '####################']);
    quiet.game.state.floor.theme.houseRule = 'quiet';
    const far = spawn(quiet.game, 'form_mite', 18, 1, 'asleep');
    far.hpMax = far.hp = 999;
    startCombat(quiet.game, far, true);
    untilPartyTurn(quiet.game);
    for (let n = 0; n < 3; n++) passTurn(quiet.game);
    expect(quiet.game.state.combat!.round).toBe(4);
    expect(themed(quiet.events, 'ruleBroken')).toHaveLength(1);

    const ball = setup(['####################', '#@.................#', '####################']);
    ball.game.state.floor.theme.houseRule = 'ballgames';
    const bomb = give(ball.game, 'glitter_bomb');
    spawn(ball.game, 'form_mite', 4, 1, 'asleep');
    ball.game.dispatch({ type: 'UseItem', actorId: ball.me.id, uid: bomb.uid, x: 4, y: 1 });
    expect(themed(ball.events, 'ruleBroken')).toHaveLength(1);

    const show = setup(['####################', '#@.................#', '####################']);
    show.game.state.floor.theme.houseRule = 'performances';
    show.game.dispatch({ type: 'DevLearn', id: 'flick' });
    spawn(show.game, 'form_mite', 4, 1, 'asleep');
    show.game.dispatch({ type: 'UseAbility', actorId: show.me.id, id: 'flick', x: 4, y: 1 });
    expect(themed(show.events, 'ruleBroken')).toHaveLength(1);
  });
});

describe('Boiler Cathedral: Pressure', () => {
  const boiler = (pressure: number): { game: Game; me: Actor; events: GameEvent[] } => {
    const made = setup(['############', '#..........#', '#@.........#', '#..........#', '############']);
    const f = made.game.state.floor;
    const i = 2 * f.width + 2;
    f.tiles[i] = Tile.Valve;
    f.theme.valves = [{ i, dx: 1, dy: 0, pressure }];
    return made;
  };

  it('scalds everything down the line when a valve is walked into, harder the fuller it is', () => {
    const low = boiler(0);
    const a = spawn(low.game, 'form_mite', 4, 2, 'asleep');
    a.hpMax = a.hp = 200;
    step(low.game, 1, 0, 100);
    const weak = 200 - a.hp;

    const high = boiler(VALVE_MAX_MS - 5000);
    const b = spawn(high.game, 'form_mite', 4, 2, 'asleep');
    const c = spawn(high.game, 'form_mite', 7, 2, 'asleep');
    const aside = spawn(high.game, 'form_mite', 5, 1, 'asleep');
    b.hpMax = b.hp = 200;
    c.hpMax = c.hp = 200;
    step(high.game, 1, 0, 100);
    const strong = 200 - b.hp;
    expect(weak).toBeGreaterThan(0);
    expect(strong).toBeGreaterThan(weak * 2);
    expect(c.hp).toBeLessThan(200);
    expect(aside.hp).toBe(aside.hpMax);
    expect(high.me.hp).toBe(high.me.hpMax);
    expect(themed(high.events, 'valveVented')[0]!.count).toBe(2);
    expect(high.game.state.floor.theme.valves![0]!.pressure).toBeLessThan(1000);
    // Scalding something that had not noticed you is your ambush.
    expect(high.game.state.mode).toBe('combat');
    expect(of(high.events, 'CombatStarted')[0]!.ambush).toBe(true);
  });

  it('bursts a valve left alone too long, on everything near it', () => {
    const { game, me, events } = boiler(VALVE_MAX_MS - 2000);
    run(game, 1000);
    expect(themed(events, 'valveWarning')).toHaveLength(1);
    run(game, 1500);
    expect(themed(events, 'valveBurst')).toHaveLength(1);
    expect(at(game, 2, 2)).toBe(Tile.Clutter);
    expect(game.state.floor.theme.valves).toHaveLength(0);
    expect(me.hp).toBeLessThan(me.hpMax);
  });

  it('costs 2 AP in a fight, builds a round at a time, and gets under the Stoker Pontiff\'s plate', () => {
    const { game, me, events } = boiler(20_000);
    game.dispatch({ type: 'DevSpawnBoss', id: 'stoker_pontiff', x: 6, y: 2 });
    const pontiff = Object.values(game.state.actors).find((m) => m.bossId === 'stoker_pontiff')!;
    pontiff.hpMax = pontiff.hp = 5000;
    const armor = pontiff.armor;
    expect(armor).toBeGreaterThanOrEqual(4);
    startCombat(game, pontiff, true);
    untilPartyTurn(game);
    const ap = me.ap;
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
    expect(me.ap).toBe(ap - 2);
    expect(pontiff.armor).toBe(armor - 2);
    expect(pontiff.hp).toBeLessThan(5000);
    expect(themed(events, 'valveVented').length).toBeGreaterThanOrEqual(2);
    const before = game.state.floor.theme.valves![0]!.pressure;
    passTurn(game);
    expect(game.state.floor.theme.valves![0]!.pressure).toBeGreaterThanOrEqual(before + ROUND_MS);
  });
});

// ---------------------------------------------------------------- elites, lurkers and bosses

describe('elites', () => {
  const elite = (game: Game, id: string, x: number, y: number, defId = 'form_mite'): Actor => {
    const before = new Set(Object.keys(game.state.actors));
    game.dispatch({ type: 'DevSpawnElite', defId, elite: id, x, y });
    return game.state.actors[Object.keys(game.state.actors).find((k) => !before.has(k))!]!;
  };

  it('change one rule each, wear the name, and are worth double', () => {
    const { game } = setup();
    const plain = spawn(game, 'form_mite', 3, 1);
    const tenured = elite(game, 'tenured', 5, 1);
    const overtime = elite(game, 'overtime', 7, 1);
    const sponsored = elite(game, 'sponsored', 9, 1);
    expect(tenured.name).toBe('Tenured Form Mite');
    expect(tenured.hpMax).toBeGreaterThan(plain.hpMax * 1.5);
    expect(tenured.armor).toBeGreaterThan(plain.armor);
    expect(overtime.apMax).toBe(plain.apMax + 2);
    expect(sponsored.attacks[0]!.damage[1]).toBeGreaterThan(plain.attacks[0]!.damage[1]);
    for (const m of [tenured, overtime, sponsored]) expect(m.xpValue).toBe(plain.xpValue * 2);
    expect(specialText(tenured)).toContain('Tenured');
    expect(specialText(plain)).toBeNull();
  });

  it('are announced when first seen, counted when killed, and a Sponsored one drops a box', () => {
    const { game, events } = setup();
    const m = elite(game, 'sponsored', 6, 1);
    run(game, 200);
    expect(of(events, 'EliteSpotted').map((e) => e.elite)).toEqual(['sponsored']);
    untilPartyTurn(game);
    const boxes = game.state.party.boxes.length;
    hurt(game, m, 999, 'physical', 'a test', 'a test', leaderOf(game.state), 'item');
    const killed = of(events, 'MobKilled')[0]!;
    expect(killed.elite).toBe('sponsored');
    expect(game.state.stats.elites).toBe(1);
    expect(game.state.party.boxes.length).toBe(boxes + 1);
  });

  it('Shielded shrugs off the first hit of each round, Volatile goes off when it dies, Method mends', () => {
    const { game, me } = setup();
    const shielded = elite(game, 'shielded', 2, 1);
    shielded.hpMax = shielded.hp = 500;
    startCombat(game, shielded, true);
    untilPartyTurn(game);
    hurt(game, shielded, 20, 'physical', 'a test', 'a test', me, 'item');
    expect(shielded.hp).toBe(500);
    hurt(game, shielded, 20, 'physical', 'a test', 'a test', me, 'item');
    expect(shielded.hp).toBeLessThan(500);

    const bang = setup();
    const volatile = elite(bang.game, 'volatile', 2, 1);
    const bystander = spawn(bang.game, 'form_mite', 3, 1);
    bystander.hpMax = bystander.hp = 300;
    startCombat(bang.game, volatile, true);
    untilPartyTurn(bang.game);
    hurt(bang.game, volatile, 999, 'physical', 'a test', 'a test', null, 'item');
    expect(bystander.hp).toBeLessThan(300);
    expect(bang.me.hp).toBeLessThan(bang.me.hpMax);

    const mend = setup();
    const method = elite(mend.game, 'method', 12, 1);
    method.hpMax = 120;
    method.hp = 60;
    startCombat(mend.game, method, false);
    untilPartyTurn(mend.game);
    passTurn(mend.game);
    // A twelfth of 120 at the start of each of its turns.
    expect(method.hp % 10).toBe(0);
    expect(method.hp).toBeGreaterThanOrEqual(70);
  });
});

describe('lurkers', () => {
  const lurker = (game: Game, x: number, y: number): Actor => {
    const def = ['paper_jam', 'filing_cabinet', 'notary'].map((id) => mobDef(id)!).find((d) => d.role === 'ambusher')!;
    const m = spawn(game, def.id, x, y);
    m.behavior = 'lurk';
    m.hidden = true;
    m.inView = false;
    m.spotted = false;
    return m;
  };

  it('are not seen or announced until the crawler is two tiles away, and then they go first', () => {
    const { game, me, events } = setup(['###############', '#@............#', '###############']);
    const m = lurker(game, 7, 1);
    run(game, 500);
    expect(of(events, 'MobSpotted')).toHaveLength(0);
    expect(game.state.mode).toBe('explore');
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 5, y: 1 });
    run(game, 300);
    const sprung = of(events, 'AmbusherSprung');
    expect(sprung).toHaveLength(1);
    expect(sprung[0]!.spotted).toBe(false);
    expect(m.hidden).toBeFalsy();
    expect(game.state.mode).toBe('combat');
    expect(of(events, 'CombatStarted')[0]!.ambush).toBe(false);
    // It had the drop on you: its turn comes before yours.
    const first = of(events, 'TurnStarted')[0]!;
    expect(first.actorId).toBe(m.id);
  });

  it('are spotted from three tiles by a crawler who is sneaking, and lose their jump', () => {
    const { game, me, events } = setup(['###############', '#@............#', '###############']);
    const m = lurker(game, 8, 1);
    me.sneaking = true;
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 5, y: 1 });
    run(game, 300);
    const sprung = of(events, 'AmbusherSprung');
    expect(sprung).toHaveLength(1);
    expect(sprung[0]!.spotted).toBe(true);
    expect(m.hidden).toBeFalsy();
    expect(m.fight['pounce']).toBeFalsy();
  });
});

describe('bosses', () => {
  const boss = (game: Game, id: string, x: number, y: number): Actor => {
    game.dispatch({ type: 'DevSpawnBoss', id, x, y });
    return Object.values(game.state.actors).find((a) => a.bossId === id)!;
  };

  it('get a title card when first seen, and a description of what they do', () => {
    const { game, events } = setup(['####################', '#@.................#', '####################']);
    const b = boss(game, 'the_registrar', 7, 1);
    expect(b.boss).toBe('floor');
    expect(b.role).toBe('boss');
    run(game, 200);
    const card = of(events, 'BossRevealed');
    expect(card).toHaveLength(1);
    expect(card[0]!.tier).toBe('floor');
    expect(card[0]!.title).toBe(bossDef('the_registrar')!.boss.title);
    expect(specialText(b)).toContain('Floor boss');
    expect(specialText(b)).toContain('half hit points');
  });

  it('change at half hit points, once', () => {
    const { game, me, events } = setup(['####################', '#@.................#', '####################']);
    const b = boss(game, 'the_registrar', 15, 1);
    startCombat(game, b, true);
    untilPartyTurn(game);
    const p2 = bossDef('the_registrar')!.boss.phase2!;
    hurt(game, b, Math.ceil(b.hpMax * 0.4), 'physical', 'a test', 'a test', me, 'item');
    expect(b.phase).toBe(1);
    hurt(game, b, Math.ceil(b.hpMax * 0.3), 'physical', 'a test', 'a test', me, 'item');
    expect(b.phase).toBe(2);
    const turns = of(events, 'BossPhase');
    expect(turns).toHaveLength(1);
    expect(turns[0]!.phaseName).toBe(p2.name);
    hurt(game, b, 1, 'physical', 'a test', 'a test', me, 'item');
    expect(of(events, 'BossPhase')).toHaveLength(1);
    expect(specialText(b)).toContain(p2.name);
  });

  it('pay a Boss Box, credits and a place in the record when killed', () => {
    const { game, me, events } = setup(['####################', '#@.................#', '####################'], 'bounty', 3);
    const b = boss(game, 'deputy_pell', 6, 1);
    startCombat(game, b, true);
    untilPartyTurn(game);
    const credits = game.state.party.credits;
    const viewers = game.state.party.viewers;
    hurt(game, b, 9999, 'physical', 'a test', 'a test', me, 'item');
    game.tick(50);
    const killed = of(events, 'BossKilled');
    expect(killed).toHaveLength(1);
    expect(killed[0]!.tier).toBe('district');
    expect(killed[0]!.flawless).toBe(true);
    expect(game.state.stats.bosses).toBe(1);
    expect(game.state.stats.floorBosses).toBe(0);
    expect(game.state.stats.elites).toBe(0);
    expect(game.state.party.credits).toBe(credits + 75);
    const box = game.state.party.boxes.find((x) => x.source === 'boss')!;
    expect(box.tier).toBe('prime');
    expect(game.state.party.viewers).toBeGreaterThan(viewers + 100);
    expect(game.state.achievements.earned).toContain('management_material');
    expect(bossBoxTier('district', 1)).toBe('select');
    expect(bossBoxTier('floor', 2)).toBe('prime');
    expect(bossBoxTier('floor', 5)).toBe('marquee');
  });

  it('call for help that carries nothing and is worth little', () => {
    const summoner = BOSSES.find((d) => (d.boss.moves ?? []).some((m) => m.kind === 'summon'))!;
    const move = summoner.boss.moves!.find((m) => m.kind === 'summon')!;
    const { game, events } = setup(['####################', '#@.................#', '#..................#', '#..................#', '####################']);
    const b = boss(game, summoner.id, 15, 2);
    b.hpMax = b.hp = 9999;
    startCombat(game, b, false);
    untilPartyTurn(game);
    // Its turn comes round `every` times before it shouts. Stop the moment it has.
    for (let n = 0; n < move.every + 2 && of(events, 'MobSummoned').length === 0; n++) {
      game.dispatch({ type: 'EndTurn', actorId: game.state.party.leader });
      for (let t = 0; t < 20_000 && of(events, 'MobSummoned').length === 0 && !(game.state.combat?.active === game.state.party.leader && !game.state.combat.path); t += 50) game.tick(50);
    }
    const called = of(events, 'MobSummoned');
    expect(called.length).toBeGreaterThan(0);
    const helpers = Object.values(game.state.actors).filter((a) => a.fight['summoned']);
    expect(helpers.length).toBeGreaterThan(0);
    const plain = mobDef(helpers[0]!.defId!)!;
    expect(helpers[0]!.xpValue).toBeLessThan(plain.xp);
    const pickups = game.state.floor.pickups.length;
    const scrap = game.state.party.scrap;
    hurt(game, helpers[0]!, 9999, 'physical', 'a test', 'a test', leaderOf(game.state), 'item');
    expect(game.state.floor.pickups.length).toBe(pickups);
    expect(game.state.party.scrap).toBe(scrap);
  });
});

// ---------------------------------------------------------------- what a run leaves, and what it starts with

describe('fame and the Estate Box', () => {
  it('scores a run from what it did', () => {
    const game = Game.newRun('fame');
    const st = game.state.stats;
    expect(fameScore(game.state, false).total).toBe(0);
    st.floors = 2;
    st.kills = 10;
    st.bosses = 2;
    st.floorBosses = 1;
    st.elites = 3;
    st.peakFollowers = 455;
    game.state.achievements.earned.push('first_blood', 'sucker_punch');
    const fame = fameScore(game.state, false);
    expect(fame.total).toBe(200 + 45 + 30 + 240 + 180 + 75 + 30);
    expect(fame.parts.reduce((sum, p) => sum + p.value, 0)).toBe(fame.total);
    expect(fameScore(game.state, true).total).toBe(fame.total + 500);
  });

  it('pays a better box for more fame, and the best for walking out', () => {
    expect(estateTier(0, false)).toBe('stock');
    expect(estateTier(249, false)).toBe('stock');
    expect(estateTier(250, false)).toBe('select');
    expect(estateTier(700, false)).toBe('prime');
    expect(estateTier(1500, false)).toBe('marquee');
    expect(estateTier(10, true)).toBe('marquee');
  });

  it('hands on one thing the crawler owned, made for the shallow floors, never a consumable or anything bound', () => {
    for (const seed of ['heir-a', 'heir-b', 'heir-c', 'heir-d']) {
      const game = Game.newRun(seed);
      game.dispatch({ type: 'DevGotoFloor', depth: 4 });
      const blade = wear(game, 'box_cutter', 'prime');
      blade.level = 7;
      give(game, 'stim_patch');
      give(game, 'non_refundable_sword');
      const estate = buildEstate(game.state, 800, false);
      expect(estate.tier).toBe('prime');
      expect(estate.from).toBe(leaderOf(game.state).name);
      const heirloom = estate.heirloom!;
      expect(heirloom.defId, seed).toBe('box_cutter');
      expect(heirloom.level, seed).toBe(4);
      expect(heirloom).not.toBe(blade);
      if (estate.damaged) expect(TIERS.indexOf(heirloom.tier) < TIERS.indexOf('prime') || heirloom.affixes.length < blade.affixes.length, seed).toBe(true);
      else expect(heirloom.tier, seed).toBe('prime');
    }
    // Somebody who owned nothing leaves a box with no heirloom in it.
    expect(buildEstate(Game.newRun('pauper').state, 0, false).heirloom).toBeNull();
  });

  it('sums a run up when the crawler dies, with an obituary for the wall', () => {
    const { game, me, events } = setup(['#####', '#>.@#', '#####'], 'obit');
    wear(game, 'box_cutter');
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 2, y: 1 });
    game.dispatch({ type: 'DevSetClock', remainingMs: 500 });
    run(game, 2000);
    expect(game.state.mode).toBe('dead');
    const sum = of(events, 'RunSummary');
    expect(sum).toHaveLength(1);
    expect(sum[0]!.outcome).toBe('died');
    expect(sum[0]!.memorial.name).toBe(me.name);
    expect(sum[0]!.memorial.title).toBe('Human, no class');
    expect(sum[0]!.memorial.obituary.length).toBeGreaterThan(10);
    expect(sum[0]!.memorial.obituary).not.toMatch(/[{}]/);
    expect(sum[0]!.memorial.seed).toBe('obit');
    expect(sum[0]!.estate.heirloom?.defId).toBe('box_cutter');
    expect(sum[0]!.fame).toBe(fameScore(game.state, false).total);
    // The summary comes after the death, so that whoever is listening has already counted it.
    expect(events.findIndex((e) => e.type === 'RunSummary')).toBeGreaterThan(events.findIndex((e) => e.type === 'CrawlerDied'));
  });
});

describe('starting a run', () => {
  it('starts bare with no legacy, so a seed alone is always the same run', () => {
    const game = Game.newRun('bare');
    expect(leaderOf(game.state).inventory).toEqual([]);
    expect(game.state.legacy).toEqual({ kit: 'none', estateFrom: null, locked: [] });
    const kitted = Game.newRun('bare', { kit: 'standard' });
    expect(kitted.state.floor.tiles).toEqual(game.state.floor.tiles);
    expect(Object.values(kitted.state.actors).map((a) => `${a.name}@${a.pos.x},${a.pos.y}`)).toEqual(Object.values(game.state.actors).map((a) => `${a.name}@${a.pos.x},${a.pos.y}`));
  });

  it('hands over the chosen kit: gear goes on, the rest goes in the bag', () => {
    const standard = leaderOf(Game.newRun('kit', { kit: 'standard' }).state);
    expect(standard.inventory.map((it) => `${it.defId}x${it.qty}`)).toEqual(['stim_patchx2']);

    const brawler = leaderOf(Game.newRun('kit', { kit: 'brawler' }).state);
    expect(brawler.equipment.mainHand?.defId).toBe('chair_leg');
    expect(brawler.equipment.offHand?.defId).toBe('trash_can_lid');
    expect(brawler.attrs.might).toBe(standard.attrs.might + 1);
    expect(brawler.hp).toBe(brawler.hpMax);

    const school = Game.newRun('kit', { kit: 'night_school' });
    expect(leaderOf(school.state).abilities.map((a) => a.id)).toContain('flick');
    expect(leaderOf(school.state).mana).toBe(leaderOf(school.state).manaMax);

    const fingers = leaderOf(Game.newRun('kit', { kit: 'light_fingers' }).state);
    expect(fingers.skills.stealth?.level).toBe(3);
    expect(fingers.skills.lockpicking?.level).toBe(3);

    const money = Game.newRun('kit', { kit: 'old_money' });
    expect(money.state.party.credits).toBe(250);
    const famous = Game.newRun('kit', { kit: 'influencer' });
    expect(famous.state.party.viewers).toBe(Game.newRun('kit').state.party.viewers + 150);
    const scrounger = Game.newRun('kit', { kit: 'scrounger' });
    expect(scrounger.state.party.scrap).toBe(10);
    expect(scrounger.state.legacy.kit).toBe('scrounger');
  });

  it('puts the last crawler\'s Estate Box in hand, and it opens anywhere', () => {
    const last = Game.newRun('last');
    const blade = wear(last, 'box_cutter', 'select');
    const estate = buildEstate(last.state, 300, false);
    const game = Game.newRun('next', { kit: 'standard', estate });
    const events = record(game);
    game.announce();
    expect(of(events, 'RunStarted')[0]!.estateFrom).toBe(estate.from);
    expect(of(events, 'RunStarted')[0]!.kit).toBe('standard');
    const s = game.state;
    expect(s.party.boxes).toHaveLength(1);
    expect(s.party.boxes[0]!.source).toBe('estate');
    expect(s.party.boxes[0]!.tier).toBe('select');
    expect(s.inSafeRoom).toBe(false);
    game.dispatch({ type: 'OpenBox' });
    const opened = of(events, 'BoxOpened');
    expect(opened).toHaveLength(1);
    expect(opened[0]!.items.some((it) => it.defId === 'box_cutter')).toBe(true);
    const got = leaderOf(s).inventory.find((it) => it.defId === 'box_cutter')!;
    expect(got.uid).not.toBe(blade.uid);
    expect(new Set(leaderOf(s).inventory.map((it) => it.uid)).size).toBe(leaderOf(s).inventory.length);
    expect(s.party.boxes.some((b) => b.source === 'estate')).toBe(false);
    expect(s.achievements.earned).toContain('inheritance');
    // Ordinary boxes still wait for a safe room.
    const waiting = s.party.boxes.length;
    expect(waiting).toBeGreaterThan(0);
    game.dispatch({ type: 'OpenBox' });
    expect(s.party.boxes).toHaveLength(waiting);
  });

  it('keeps what is still locked out of the Rebrand and the sponsor bids', () => {
    const locked = lockedIds(emptyProfile());
    expect(locked).toContain('species:lampmoth');
    expect(locked).toContain('class:stunt_double');
    for (const seed of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']) {
      const game = Game.newRun(seed, { kit: 'standard', locked });
      const offer = buildRebrand(game.state);
      for (const sp of offer.species) expect(isLocked(locked, 'species', sp.id), `${seed}: ${sp.id}`).toBe(false);
      for (const cl of offer.classes) expect(isLocked(locked, 'class', cl.id), `${seed}: ${cl.id}`).toBe(false);
      expect(offer.species).toHaveLength(4);
      expect(offer.classes).toHaveLength(4);
      game.dispatch({ type: 'DevSetFollowers', followers: 50_000 });
      game.dispatch({ type: 'DevGotoFloor', depth: 3 });
      game.dispatch({ type: 'DevIntermission' });
      for (const bid of game.state.intermission?.offers ?? []) expect(isLocked(locked, 'sponsor', bid.id), `${seed}: ${bid.id}`).toBe(false);
    }
  });
});

// ---------------------------------------------------------------- the profile, the wall and the backup

describe('the lifetime record', () => {
  const die = (game: Game) => {
    const me = leaderOf(game.state);
    useArt(game, ['#####', '#>.@#', '#####']);
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 2, y: 1 });
    game.dispatch({ type: 'DevSetClock', remainingMs: 500 });
    run(game, 2000);
  };

  it('keeps the estate until the next crawler collects it, and writes each one on the wall', () => {
    const profile = emptyProfile();
    const unlocked: string[] = [];
    let saves = 0;
    const game = Game.newRun('first', legacyFor(profile, 'standard'));
    attachProfile(game, profile, { onChange: () => saves++, onUnlock: (u) => unlocked.push(...u.map((x) => x.id)), now: () => 1234 });
    game.announce();
    expect(profile.runs).toBe(1);
    wear(game, 'box_cutter');
    die(game);
    expect(profile.deaths).toBe(1);
    expect(profile.estate?.from).toBe(leaderOf(game.state).name);
    expect(profile.memorial).toHaveLength(1);
    expect(profile.memorial[0]!.at).toBe(1234);
    expect(profile.memorial[0]!.outcome).toBe('died');
    expect(saves).toBeGreaterThan(2);

    // The next run is handed the box, and the profile lets go of it.
    const legacy = legacyFor(profile, 'brawler');
    expect(legacy.estate?.from).toBe(profile.estate!.from);
    const first = leaderOf(game.state).name;
    game.dispatch({ type: 'NewRun', seed: 'second', legacy });
    expect(profile.runs).toBe(2);
    expect(profile.estate).toBeNull();
    expect(game.state.party.boxes[0]!.from).toBe(first);
    die(game);
    expect(profile.memorial).toHaveLength(2);
    // Newest first.
    expect(profile.memorial[0]!.seed).toBe('second');
    expect(profile.deaths).toBe(2);
    expect(unlocked).toContain('sponsor:organ');
    expect(profile.sinceBackup).toBe(unlocked.length);
  });

  it('opens things up as the tally grows, and never holds more than the wall can', () => {
    const p = emptyProfile();
    const before = lockedIds(p);
    expect(before).toHaveLength(UNLOCKS.length);
    p.bestDepth = 5;
    p.deaths = 5;
    p.bosses = 3;
    p.floorBosses = 1;
    p.bestFollowers = 2000;
    p.bestFame = 1500;
    p.completions = 1;
    for (let n = 0; n < 25; n++) p.achievements[`a${n}`] = 1;
    expect(lockedIds(p)).toEqual([]);

    // Kills of bosses are counted as they happen.
    const game = Game.newRun('tally');
    const profile = emptyProfile();
    attachProfile(game, profile, { onChange: () => undefined });
    useArt(game, HALL);
    game.dispatch({ type: 'DevSpawnBoss', id: 'the_registrar', x: 5, y: 1 });
    const boss = Object.values(game.state.actors).find((a) => a.boss)!;
    startCombat(game, boss, true);
    untilPartyTurn(game);
    hurt(game, boss, 9999, 'physical', 'a test', 'a test', leaderOf(game.state), 'item');
    expect(profile.bosses).toBe(1);
    expect(profile.floorBosses).toBe(1);
    expect(lockedIds(profile)).not.toContain('kit:toolbox');
    expect(lockedIds(profile)).not.toContain('species:understudy');
    expect(MEMORIAL_LIMIT).toBe(50);
  });

  it('reads an older stored profile without losing it', () => {
    const old = JSON.stringify({ version: 1, runs: 7, deaths: 6, completions: 0, bestDepth: 4, last: null, causes: {}, achievements: { first_blood: 3 } });
    const p = parseProfile(old);
    expect(p.runs).toBe(7);
    expect(p.memorial).toEqual([]);
    expect(p.estate).toBeNull();
    expect(p.bosses).toBe(0);
    expect(lockedIds(p)).not.toContain('kit:hazard_pay');
    expect(parseProfile('not json').runs).toBe(0);
  });
});

describe('backups', () => {
  it('carry the lifetime record, the settings and the run, and come back the same', () => {
    const profile = emptyProfile();
    profile.runs = 12;
    profile.deaths = 9;
    profile.sinceBackup = 3;
    profile.memorial.push({ name: 'A', title: 'Human, no class', level: 2, depth: 1, theme: 'Intake & Processing', outcome: 'died', cause: 'a Form Mite', obituary: 'x', fame: 10, followers: 0, kills: 1, bosses: 0, seed: 's', at: 5 });
    const game = Game.newRun('backup', { kit: 'brawler' });
    const run = serialize(game.state);
    const text = makeBackup(profile, '{"narrator":"full"}', run, '2026-12-18T10:00:00.000Z');
    const result = readBackup(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.runDropped).toBe(false);
    expect(result.backup.profile.runs).toBe(12);
    expect(result.backup.profile.memorial).toHaveLength(1);
    // A fresh backup is, by definition, up to date.
    expect(result.backup.profile.sinceBackup).toBe(0);
    expect(profile.sinceBackup).toBe(3);
    expect(result.backup.settings).toBe('{"narrator":"full"}');
    expect(deserialize(result.backup.run!).legacy.kit).toBe('brawler');
    expect(backupFileName('2026-12-18T10:00:00.000Z')).toBe('the-crawl-backup-2026-12-18.json');
  });

  it('refuse anything that is not one, and drop a run that will not load rather than the whole file', () => {
    expect(readBackup('hello').ok).toBe(false);
    expect(readBackup('{"app":"something-else"}').ok).toBe(false);
    expect(readBackup(JSON.stringify({ app: 'the-crawl', version: 99, profile: emptyProfile() })).ok).toBe(false);
    expect(readBackup(JSON.stringify({ app: 'the-crawl', version: 1 })).ok).toBe(false);
    const broken = readBackup(makeBackup(emptyProfile(), null, '{"nonsense":true}', 'now'));
    expect(broken.ok).toBe(true);
    if (broken.ok) {
      expect(broken.runDropped).toBe(true);
      expect(broken.backup.run).toBeNull();
      expect(broken.backup.settings).toBeNull();
    }
  });
});

describe('saving', () => {
  it('keeps the floor\'s rule, its elites and bosses, and what the run inherited', () => {
    const game = Game.newRun('keep', { kit: 'scrounger', locked: ['class:stunt_double'] });
    game.dispatch({ type: 'DevGotoFloor', depth: 3 });
    game.dispatch({ type: 'DevSetTheme', id: 'boiler' });
    const back = deserialize(serialize(game.state));
    expect(back.floor.theme.valves).toEqual(game.state.floor.theme.valves);
    expect(back.legacy).toEqual(game.state.legacy);
    const boss = Object.values(back.actors).find((a) => a.boss === 'floor')!;
    expect(boss.bossId).toBe('stoker_pontiff');
    expect(back.stats.floors).toBe(game.state.stats.floors);
  });

  it('brings a save from before M6 up to date', () => {
    expect(SAVE_VERSION).toBe(7);
    const old = JSON.parse(serialize(Game.newRun('old', { kit: 'standard' }).state));
    old.version = 6;
    delete old.state.floor.theme;
    delete old.state.legacy;
    for (const key of ['bosses', 'floorBosses', 'elites', 'peakFollowers', 'floors']) delete old.state.stats[key];
    const s = deserialize(JSON.stringify(old));
    expect(s.floor.theme).toEqual({});
    expect(s.legacy).toEqual({ kit: 'standard', estateFrom: null, locked: [] });
    expect(s.stats.bosses).toBe(0);
    expect(s.stats.floors).toBe(0);
    // And it plays: the floor's own clock runs without anything to run.
    const game = Game.newRun('host');
    game.load(s);
    run(game, 2000);
    expect(game.state.mode).toBe('explore');
  });
});
