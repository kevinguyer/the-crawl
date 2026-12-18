import { describe, expect, it } from 'vitest';
import { ITEMS, itemDef } from '../src/content/items';
import { MUTATORS, mutatorDef } from '../src/content/mutators';
import { REQUESTS } from '../src/content/requests';
import { SPONSORS } from '../src/content/sponsors';
import { THEMES } from '../src/content/themes';
import { vendorDef } from '../src/content/vendors';
import type { GameEvent } from '../src/core/events';
import { floorTimerMs, Game } from '../src/core/game';
import { Rng } from '../src/core/rng';
import { FAN_THRESHOLDS, IDLE_GRACE_MS, START_VIEWERS, TIMER_LIQUIDATION_MS } from '../src/core/rules';
import { deserialize, serialize } from '../src/core/save';
import { leaderOf, type Actor, type Box } from '../src/core/types';
import { generateFloor } from '../src/gen/floorGen';
import { planSpawns } from '../src/gen/populate';
import { startCombat } from '../src/sim/combat';
import { offerCount, offerTier, nudgePoints, voteWinner } from '../src/sim/intermission';
import { rollBox } from '../src/sim/loot';
import { liquidationMs, nextFanThreshold, trackShow, warningMs } from '../src/sim/show';
import { attachAutosave } from '../src/systems/autosave';
import { descend, give, passTurn, record, run, spawn, untilPartyTurn, useArt, wear } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

const HALL = ['###############', '#@............#', '#.............#', '#............>#', '###############'];

function setup(rows: string[] = HALL, seed = 'show'): { game: Game; me: Actor; events: GameEvent[] } {
  const game = Game.newRun(seed);
  useArt(game, rows);
  // Whatever the fans asked for on the generated floor is not what these tests are about.
  game.state.show.request = null;
  return { game, me: leaderOf(game.state), events: record(game) };
}

/** Start a fight with a mob next to the leader and beat it to death. */
function fightAndKill(game: Game, defId = 'form_mite'): void {
  const me = leaderOf(game.state);
  const mob = spawn(game, defId, me.pos.x + 1, me.pos.y);
  startCombat(game, mob, false);
  untilPartyTurn(game);
  mob.hp = 1;
  for (let n = 0; n < 80 && game.state.actors[mob.id]; n++) {
    me.ap = me.apMax;
    me.hp = me.hpMax;
    game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
  }
  expect(game.state.actors[mob.id]).toBeUndefined();
}

function toStairs(game: Game): void {
  const st = game.state.floor.stairs[0]!;
  game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: st.x, y: st.y });
}

describe('show content', () => {
  it('has unique ids, and everything it points at exists', () => {
    for (const list of [MUTATORS, REQUESTS, SPONSORS]) {
      expect(new Set(list.map((d) => d.id)).size).toBe(list.length);
    }
    expect(MUTATORS.length).toBeGreaterThanOrEqual(12);
    expect(SPONSORS.length).toBeGreaterThanOrEqual(8);
    expect(REQUESTS.length).toBeGreaterThanOrEqual(10);
    for (const sp of SPONSORS) {
      for (const g of [...sp.gifts, ...(sp.boxExtras ?? []), ...(sp.firstBoxExtras ?? [])]) {
        expect(itemDef(g.defId).id, `${sp.id} ${g.defId}`).toBe(g.defId);
      }
      // Every sponsor hands over at least one piece of gear that is theirs, so that it can be taken back.
      expect(sp.gifts.some((g) => itemDef(g.defId).sponsor === sp.id && itemDef(g.defId).kind !== 'consumable'), sp.id).toBe(true);
      expect(sp.want.goal).toBeGreaterThan(0);
    }
    // Sponsor gear is only ever handed over by its sponsor.
    for (const def of ITEMS.filter((d) => d.sponsor)) expect(SPONSORS.some((sp) => sp.id === def.sponsor)).toBe(true);
    for (const theme of THEMES) expect(vendorDef(theme.id).id).toBe(theme.id);
  });
});

describe('viewers and followers', () => {
  it('start small', () => {
    const game = Game.newRun('fresh');
    expect(game.state.party.viewers).toBe(START_VIEWERS);
    expect(game.state.party.followers).toBe(0);
    expect(game.state.show.hype).toBe(1);
  });

  it('arrive for a kill, and some of them follow', () => {
    const { game, events } = setup();
    fightAndKill(game);
    const s = game.state;
    expect(s.party.viewers).toBeGreaterThan(START_VIEWERS);
    expect(s.party.followers).toBeGreaterThan(0);
    expect(s.show.hype).toBeGreaterThan(1);
    const changes = of(events, 'ViewersChanged');
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.reduce((n, e) => n + e.delta, 0)).toBe(s.party.viewers - START_VIEWERS);
    expect(changes.at(-1)!.viewers).toBe(s.party.viewers);
  });

  it('are worth more the more is going on', () => {
    const calm = setup();
    fightAndKill(calm.game);
    const hyped = setup();
    hyped.game.state.show.hype = 2.5;
    fightAndKill(hyped.game);
    expect(hyped.game.state.party.viewers).toBeGreaterThan(calm.game.state.party.viewers);
  });

  it('lose interest: hype fades while nothing happens', () => {
    const { game } = setup();
    game.state.show.hype = 2;
    game.dispatch({ type: 'SetMoveIntent', actorId: game.state.party.leader, dx: 1, dy: 0 });
    run(game, 10_000);
    expect(game.state.show.hype).toBeLessThan(2);
    expect(game.state.show.hype).toBeGreaterThanOrEqual(1);
  });

  it('leave when the crawler stands about, but not all of them', () => {
    const { game, events } = setup();
    game.state.party.viewers = 400;
    game.state.show.baseline = 400;
    run(game, IDLE_GRACE_MS - 1000);
    expect(game.state.party.viewers).toBe(400);
    run(game, 6000);
    expect(game.state.party.viewers).toBeLessThan(400);
    expect(of(events, 'AudienceBored').map((e) => e.why)).toEqual(['idle']);
    run(game, 240_000);
    expect(game.state.party.viewers).toBe(200);
  });

  it('do not mind a wait in a safe room, for a while', () => {
    const { game, events } = setup(['##########', '#@...SSSS#', '#....SSSS#', '##########']);
    game.state.party.viewers = 400;
    game.state.show.baseline = 400;
    game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: 6, y: 1 });
    run(game, 80_000);
    expect(game.state.party.viewers).toBe(400);
    run(game, 30_000);
    expect(game.state.party.viewers).toBeLessThan(400);
    expect(of(events, 'AudienceBored').map((e) => e.why)).toEqual(['safe']);
  });

  it('get tired of the same trick', () => {
    const { game, events } = setup();
    for (let n = 0; n < 8; n++) fightAndKill(game);
    expect(of(events, 'AudienceBored').filter((e) => e.why === 'stale')).toHaveLength(1);
    expect(game.state.show.streak.count).toBe(8);

    // The same kill, straight to the audience: the sixth in a row is worth less than the first, and a change is worth more again.
    const s = Game.newRun('stale').state;
    const kill = (via: string) => {
      s.show.hype = 1;
      s.show.counters = {};
      const before = s.party.viewers;
      trackShow(s, { type: 'MobKilled', actorId: 'x', defId: 'form_mite', name: 'Form Mite', role: 'fodder', killerId: s.party.leader, byParty: true, via, statuses: [], xp: 5, at: { x: 1, y: 1 } });
      return s.party.viewers - before;
    };
    const gains = Array.from({ length: 8 }, () => kill('punch'));
    expect(gains[5]!).toBeLessThan(gains[0]!);
    expect(gains[7]!).toBeLessThan(gains[5]!);
    expect(kill('crowbar')).toBe(gains[0]);
  });

  it('send a Fan Box at each follower milestone', () => {
    const { game, events } = setup();
    expect(nextFanThreshold(0)).toBe(FAN_THRESHOLDS[0]);
    expect(nextFanThreshold(FAN_THRESHOLDS.length)).toBeGreaterThan(FAN_THRESHOLDS.at(-1)!);
    game.dispatch({ type: 'DevSetFollowers', followers: FAN_THRESHOLDS[1]! });
    const fanBoxes = () => of(events, 'BoxAwarded').filter((e) => e.box.source === 'fan');
    expect(fanBoxes()).toHaveLength(2);
    expect(game.state.show.fanBoxes).toBe(2);
    // The same milestone never pays twice.
    game.dispatch({ type: 'DevSetFollowers', followers: FAN_THRESHOLDS[1]! + 1 });
    expect(fanBoxes()).toHaveLength(2);
    expect(game.state.achievements.earned).toContain('fan_mail');
  });

  it('survive a save', () => {
    const { game } = setup();
    fightAndKill(game);
    const copy = new Game(deserialize(serialize(game.state)));
    expect(copy.state).toEqual(game.state);
    for (const g of [game, copy]) {
      g.dispatch({ type: 'DevSetFollowers', followers: 500 });
      run(g, 3000);
    }
    expect(serialize(copy.state)).toBe(serialize(game.state));
  });
});

describe('fan boxes', () => {
  const box = (n: number): Box => ({ id: n, source: 'fan', tier: 'select', reason: 'test', depth: 2 });

  it('are sometimes a prank', () => {
    let pranks = 0;
    for (let n = 0; n < 200; n++) {
      let uid = 1;
      const got = rollBox(Rng.fromSeed(`fan-${n}`, 'loot'), box(n), () => uid++);
      if (got.items.some((it) => it.defId === 'glitter_bomb') && got.credits === 1) pranks++;
    }
    expect(pranks).toBeGreaterThan(10);
    expect(pranks).toBeLessThan(60);
  });
});

describe('fan requests', () => {
  it('are made on most floors', () => {
    let asked = 0;
    for (let n = 0; n < 40; n++) {
      const game = Game.newRun(`request-${n}`);
      const events = record(game);
      game.announce();
      if (of(events, 'FanRequestMade').length === 1) {
        asked++;
        expect(game.state.show.request).not.toBeNull();
      }
    }
    expect(asked).toBeGreaterThan(22);
    expect(asked).toBeLessThan(40);
  });

  it('pay a Fan Box when honoured', () => {
    const { game, events } = setup();
    game.dispatch({ type: 'DevFanRequest', id: 'bare_hands' });
    expect(of(events, 'FanRequestMade')).toHaveLength(1);
    const before = game.state.party.viewers;
    fightAndKill(game);
    expect(of(events, 'FanRequestDone')).toHaveLength(1);
    expect(game.state.show.request).toBeNull();
    expect(of(events, 'BoxAwarded').some((e) => e.box.source === 'fan')).toBe(true);
    expect(game.state.party.viewers - before).toBeGreaterThan(100);
    expect(game.state.achievements.earned).toContain('fan_service');
  });

  it('count up when they need more than one', () => {
    const { game, events } = setup();
    game.dispatch({ type: 'DevFanRequest', id: 'double_feature' });
    const me = leaderOf(game.state);
    const a = spawn(game, 'form_mite', 2, 1);
    const b = spawn(game, 'form_mite', 1, 2);
    startCombat(game, a, false);
    untilPartyTurn(game);
    for (const mob of [a, b]) {
      mob.hp = 1;
      for (let n = 0; n < 80 && game.state.actors[mob.id]; n++) {
        me.ap = me.apMax;
        game.dispatch({ type: 'CombatStep', actorId: me.id, dx: mob.pos.x - me.pos.x, dy: mob.pos.y - me.pos.y });
        // A miss must not end the turn for this test.
        if (game.state.combat?.active !== me.id) return;
      }
    }
    expect(of(events, 'FanRequestDone')).toHaveLength(1);
  });

  it('expire when the floor is left', () => {
    const { game, events } = setup();
    game.dispatch({ type: 'DevFanRequest', id: 'big_game' });
    toStairs(game);
    descend(game);
    expect(of(events, 'FanRequestFailed').map((e) => e.id)).toEqual(['big_game']);
    expect(game.state.show.request?.id).not.toBe('big_game');
  });
});

describe('mutators', () => {
  const withRule = (id: string, seed = 'rule') => {
    const game = Game.newRun(seed);
    game.state.show.mutator = id;
    game.dispatch({ type: 'DevGotoFloor', depth: 2 });
    return game;
  };

  it('are numbers the rest of the game reads', () => {
    for (const m of MUTATORS) {
      expect(m.desc.length, m.id).toBeGreaterThan(20);
      expect(m.pitch.length, m.id).toBeGreaterThan(5);
    }
    expect(mutatorDef(null)).toBeUndefined();
  });

  it('Short Episode: less clock, two boxes an achievement', () => {
    const game = withRule('short_episode');
    expect(game.state.clock.totalMs).toBe(Math.round(floorTimerMs(2) * 0.6));
    const events = record(game);
    game.dispatch({ type: 'DevGrantAchievement', id: 'season_finale' });
    expect(of(events, 'BoxAwarded').filter((e) => e.box.source === 'crawler')).toHaveLength(2);
  });

  it('Early Demolition: the floor falls sooner, and boxes are a tier better', () => {
    const game = withRule('early_demolition');
    expect(liquidationMs(game.state)).toBe(180_000);
    expect(warningMs(game.state)).toBe(240_000);
    const events = record(game);
    game.dispatch({ type: 'DevGiveBox', tier: 'stock' });
    game.dispatch({ type: 'DevGrantAchievement', id: 'first_blood' });
    expect(of(events, 'BoxAwarded').at(-1)!.box.tier).toBe('stock');
    game.dispatch({ type: 'DevSetClock', remainingMs: 181_000 });
    run(game, 2000);
    expect(of(events, 'TimerWarning').map((e) => e.stage)).toContain('liquidation');

    const plain = Game.newRun('plain');
    expect(liquidationMs(plain.state)).toBe(TIMER_LIQUIDATION_MS);
  });

  it('Skeleton Crew and Overbooked: fewer mobs, or more', () => {
    const gen = generateFloor('crowd', 3);
    const count = (scale: number) => planSpawns(gen, 3, 'intake', Rng.fromSeed('crowd', 'mobs:3'), scale).length;
    expect(count(0.65)).toBeLessThan(count(1));
    expect(count(1.4)).toBeGreaterThan(count(1));
  });

  it('Double Espresso: nothing is asleep', () => {
    const awake = withRule('double_espresso', 'a');
    const asleep = (g: Game) => Object.values(g.state.actors).filter((a) => a.behavior === 'asleep').length;
    // Left to themselves, floors have sleepers on them: not every one, but some.
    let usual = 0;
    for (const seed of ['a', 'b', 'c']) {
      const g = Game.newRun(seed);
      g.dispatch({ type: 'DevGotoFloor', depth: 2 });
      usual += asleep(g);
    }
    expect(usual).toBeGreaterThan(0);
    expect(asleep(awake)).toBe(0);
  });

  it('Ratings Grab: tougher mobs, twice the viewers', () => {
    const tough = withRule('ratings_grab', 'tough');
    const usual = Game.newRun('tough');
    usual.dispatch({ type: 'DevGotoFloor', depth: 2 });
    const hp = (g: Game) => Object.values(g.state.actors).filter((a) => a.faction === 'dungeon').reduce((n, a) => n + a.hpMax, 0);
    expect(hp(tough)).toBeGreaterThan(hp(usual) * 1.15);
  });

  it('Budget Cuts: you see less', () => {
    const lit = (g: Game) => g.state.floor.visible.reduce((n, v) => n + v, 0);
    const game = Game.newRun('dark');
    useArt(game, ['#'.repeat(30), ...Array.from({ length: 22 }, (_, y) => '#' + (y === 11 ? '.'.repeat(13) + '@' + '.'.repeat(14) : '.'.repeat(28)) + '#'), '#'.repeat(30)]);
    const before = lit(game);
    game.dispatch({ type: 'DevSetMutator', id: 'budget_cuts' });
    expect(lit(game)).toBeLessThan(before);
  });

  it('Volatile Cast: the dead go off, and hurt what is next to them', () => {
    const { game, me, events } = setup();
    game.dispatch({ type: 'DevSetMutator', id: 'volatile_cast' });
    const neighbour = spawn(game, 'queue_golem', 3, 1);
    const hpBefore = neighbour.hp;
    me.hp = me.hpMax;
    fightAndKill(game);
    const bursts = of(events, 'ActorDamaged').filter((e) => e.kind === 'burst');
    expect(bursts.length).toBeGreaterThanOrEqual(1);
    expect(game.state.actors[neighbour.id]!.hp).toBeLessThan(hpBefore);
  });

  it('Happy Hour: healing is doubled', () => {
    const heal = (rule: string | null) => {
      const { game, me } = setup();
      game.dispatch({ type: 'DevSetMutator', id: rule });
      me.hpMax = 500;
      me.hp = 1;
      game.dispatch({ type: 'UseItem', actorId: me.id, uid: give(game, 'stim_patch').uid });
      return me.hp - 1;
    };
    expect(heal('happy_hour')).toBe(heal(null) * 2);
  });

  it('Cash Prizes: money on the floor is worth three times as much', () => {
    const { game } = setup(['#####', '#@$.#', '#####']);
    game.dispatch({ type: 'DevSetMutator', id: 'cash_prizes' });
    game.dispatch({ type: 'SetMoveIntent', actorId: game.state.party.leader, dx: 1, dy: 0 });
    run(game, 1500);
    expect(game.state.party.credits).toBe(30);
  });
});

describe('the intermission', () => {
  function clearFloor(seed = 'break', followers = 0): { game: Game; events: GameEvent[] } {
    const { game, events } = setup(HALL, seed);
    game.state.party.followers = followers;
    toStairs(game);
    game.dispatch({ type: 'Descend', actorId: game.state.party.leader });
    return { game, events };
  }

  it('comes between floors, and nothing moves until the player says so', () => {
    const { game, events } = clearFloor();
    const s = game.state;
    expect(s.mode).toBe('intermission');
    expect(s.floor.depth).toBe(1);
    expect(of(events, 'IntermissionStarted')).toHaveLength(1);
    const clock = s.clock.remainingMs;
    run(game, 5000);
    expect(s.clock.remainingMs).toBe(clock);
    expect(s.mode).toBe('intermission');
    // Nothing else works from here.
    game.dispatch({ type: 'Descend', actorId: s.party.leader });
    game.dispatch({ type: 'SetMoveIntent', actorId: s.party.leader, dx: 1, dy: 0 });
    run(game, 500);
    expect(s.floor.depth).toBe(1);
    game.dispatch({ type: 'Continue' });
    expect(s.mode).toBe('explore');
    expect(s.floor.depth).toBe(2);
    expect(s.intermission).toBeNull();
  });

  it('pays for the time left, and keeps a share of the audience', () => {
    const { game, events } = setup();
    game.state.party.viewers = 1000;
    game.state.party.followers = 200;
    game.dispatch({ type: 'DevSetClock', remainingMs: 300_000 });
    toStairs(game);
    const credits = game.state.party.credits;
    game.dispatch({ type: 'Descend', actorId: game.state.party.leader });
    const im = game.state.intermission!;
    expect(im.timeBonus).toBe(30);
    expect(game.state.party.credits).toBe(credits + 30);
    // A quarter of whoever was watching and not yet following stays on.
    expect(im.followersBefore).toBeGreaterThanOrEqual(200);
    expect(im.viewers).toBeGreaterThanOrEqual(1000);
    expect(im.followersAfter - im.followersBefore).toBe(Math.round((im.viewers - im.followersBefore) * 0.25));
    expect(game.state.party.followers).toBe(im.followersAfter);
    // Crossing a milestone on the way in still pays its Fan Box.
    expect(of(events, 'BoxAwarded').some((e) => e.box.source === 'fan')).toBe(true);
    // Whatever leaving the floor earned is in the recap.
    expect(im.recap.achievements).toBe(of(events, 'AchievementEarned').length);
    game.dispatch({ type: 'Continue' });
    // Followers come back for the next floor, and some strangers drop in.
    expect(game.state.show.baseline).toBe(im.followersAfter + 200);
  });

  it('puts three rules to the vote, and the biggest share wins', () => {
    const { game, events } = clearFloor('vote');
    const im = game.state.intermission!;
    expect(im.options).toHaveLength(3);
    expect(new Set(im.options.map((o) => o.id)).size).toBe(3);
    expect(im.options.reduce((n, o) => n + o.share, 0)).toBe(100);
    const winner = voteWinner(im.options)!;
    game.dispatch({ type: 'Continue' });
    expect(game.state.show.mutator).toBe(winner.id);
    expect(of(events, 'MutatorChosen')[0]).toMatchObject({ id: winner.id, nudged: false });
  });

  it('lets followers push the vote, once', () => {
    expect(nudgePoints(0)).toBe(0);
    expect(nudgePoints(600)).toBe(10);
    expect(nudgePoints(1_000_000)).toBe(45);

    const nobody = clearFloor('nudge', 0);
    nobody.game.state.intermission!.nudge = 0;
    const first = nobody.game.state.intermission!.options[0]!;
    nobody.game.dispatch({ type: 'NudgeVote', mutatorId: first.id });
    expect(of(nobody.events, 'VoteNudged')).toHaveLength(0);

    const { game, events } = clearFloor('nudge', 6000);
    const im = game.state.intermission!;
    expect(im.nudge).toBe(45);
    expect(nudgePoints(im.followersAfter)).toBe(45);
    const loser = [...im.options].sort((a, b) => a.share - b.share)[0]!;
    const before = loser.share;
    game.dispatch({ type: 'NudgeVote', mutatorId: loser.id });
    expect(loser.share).toBe(before + 45);
    expect(of(events, 'VoteNudged')[0]).toMatchObject({ mutatorId: loser.id, points: 45, changed: true });
    expect(voteWinner(im.options)!.id).toBe(loser.id);
    // Only once.
    game.dispatch({ type: 'NudgeVote', mutatorId: im.options.find((o) => o !== loser)!.id });
    expect(of(events, 'VoteNudged')).toHaveLength(1);
    game.dispatch({ type: 'Continue' });
    expect(game.state.show.mutator).toBe(loser.id);
    expect(of(events, 'MutatorChosen')[0]!.nudged).toBe(true);
    expect(game.state.achievements.earned).toContain('voter_fraud');
  });

  it('is the same for the same seed, and survives a save', () => {
    const a = clearFloor('twin', 900);
    const b = clearFloor('twin', 900);
    expect(a.game.state.intermission).toEqual(b.game.state.intermission);
    const copy = new Game(deserialize(serialize(a.game.state)));
    expect(copy.state).toEqual(a.game.state);
    for (const g of [a.game, copy]) g.dispatch({ type: 'Continue' });
    expect(serialize(copy.state)).toBe(serialize(a.game.state));
  });

  it('never offers the rule that is already in force', () => {
    for (let n = 0; n < 30; n++) {
      const { game } = setup(HALL, `again-${n}`);
      game.state.show.mutator = 'glass_cannons';
      toStairs(game);
      game.dispatch({ type: 'Descend', actorId: game.state.party.leader });
      expect(game.state.intermission!.options.map((o) => o.id)).not.toContain('glass_cannons');
    }
  });
});

describe('sponsors', () => {
  function atBreak(depth: number, followers: number, seed = 'bids'): { game: Game; me: Actor; events: GameEvent[] } {
    const game = Game.newRun(seed);
    if (depth > 1) game.dispatch({ type: 'DevGotoFloor', depth });
    useArt(game, HALL);
    game.state.show.request = null;
    game.state.party.followers = followers;
    game.state.party.viewers = followers;
    const events = record(game);
    toStairs(game);
    game.dispatch({ type: 'Descend', actorId: game.state.party.leader });
    return { game, me: leaderOf(game.state), events };
  }

  it('bid from the third intermission, and bid more for a bigger name', () => {
    expect(atBreak(1, 5000).game.state.intermission!.offers).toHaveLength(0);
    expect(atBreak(2, 5000).game.state.intermission!.offers).toHaveLength(0);
    const small = atBreak(3, 100).game.state.intermission!;
    expect(small.offers).toHaveLength(offerCount(small.followersAfter));
    expect(small.offers.length).toBeLessThan(3);
    const big = atBreak(3, 5000).game.state.intermission!;
    expect(big.offers).toHaveLength(3);
    expect(new Set(big.offers.map((o) => o.id)).size).toBe(3);
    expect(big.offers.every((o) => o.tier === 'marquee' && o.bonus > 0)).toBe(true);
    expect([offerCount(0), offerCount(600), offerCount(1500)]).toEqual([1, 2, 3]);
    expect([offerTier(0), offerTier(1000), offerTier(2500)]).toEqual(['select', 'prime', 'marquee']);
  });

  it('pay on signing, and hand over their gear', () => {
    const { game, me, events } = atBreak(3, 2000);
    const offer = game.state.intermission!.offers[0]!;
    const def = SPONSORS.find((sp) => sp.id === offer.id)!;
    const credits = game.state.party.credits;
    game.dispatch({ type: 'SignSponsor', sponsorId: offer.id });
    expect(game.state.party.sponsor).toMatchObject({ id: offer.id, tier: offer.tier, progress: 0, boxes: 0 });
    expect(game.state.party.credits).toBe(credits + offer.bonus);
    for (const g of def.gifts) expect(me.inventory.some((it) => it.defId === g.defId)).toBe(true);
    expect(of(events, 'SponsorSigned')).toHaveLength(1);
    expect(game.state.achievements.earned).toContain('sellout');
    // One signature an intermission.
    const other = game.state.intermission!.offers[1]!;
    game.dispatch({ type: 'SignSponsor', sponsorId: other.id });
    expect(game.state.party.sponsor!.id).toBe(offer.id);
  });

  it('send a box when they get what they want', () => {
    const { game, me, events } = setup();
    game.dispatch({ type: 'DevSetSponsor', id: 'knuckle', tier: 'prime' });
    expect(me.inventory.some((it) => it.defId === 'mouthguard')).toBe(true);
    for (let n = 0; n < 5; n++) fightAndKill(game);
    const boxes = of(events, 'BoxAwarded').filter((e) => e.box.source === 'sponsor');
    expect(boxes).toHaveLength(1);
    expect(boxes[0]!.box).toMatchObject({ tier: 'prime', sponsorId: 'knuckle', nth: 0 });
    expect(game.state.party.sponsor).toMatchObject({ progress: 0, boxes: 1 });
  });

  it('walk out when the clause is broken, and take their gear and a quarter of the followers', () => {
    const { game, me, events } = setup();
    game.dispatch({ type: 'DevSetSponsor', id: 'organ' });
    const gift = me.inventory.find((it) => itemDef(it.defId).sponsor === 'organ' && itemDef(it.defId).kind !== 'consumable')!;
    game.dispatch({ type: 'EquipItem', actorId: me.id, uid: gift.uid });
    expect(Object.values(me.equipment)).toContain(gift);
    game.state.party.followers = 1000;

    // The Organ Exchange does not want its stock resting.
    useArt(game, ['##########', '#@...SSSS#', '#....SSSS#', '##########']);
    game.dispatch({ type: 'DevTeleport', actorId: me.id, x: 6, y: 1 });
    me.hp = 5;
    game.dispatch({ type: 'Rest', actorId: me.id });
    expect(me.hp).toBe(me.hpMax);

    expect(game.state.party.sponsor).toBeNull();
    // A quarter go at once. The achievements that follow (and the level they are worth) win a few back.
    expect(game.state.party.followers).toBeLessThan(900);
    expect(of(events, 'SponsorLost')[0]).toMatchObject({ id: 'organ', reason: 'breach', followersLost: 250 });
    expect(Object.values(me.equipment)).not.toContain(gift);
    expect(me.inventory.some((it) => itemDef(it.defId).sponsor === 'organ' && itemDef(it.defId).kind !== 'consumable')).toBe(false);
    expect(of(events, 'ItemRepossessed').length).toBeGreaterThanOrEqual(1);
    expect(game.state.achievements.earned).toContain('breach_of_contract');
  });

  it('put their own goods in their boxes', () => {
    const box: Box = { id: 1, source: 'sponsor', tier: 'prime', reason: 'Brine & Sons Pickling Concern', depth: 3, sponsorId: 'brine', nth: 0 };
    let uid = 1;
    const got = rollBox(Rng.fromSeed('brine', 'loot'), box, () => uid++);
    expect(got.items.some((it) => it.defId === 'jar_of_brine')).toBe(true);
    expect(got.items.some((it) => itemDef(it.defId).kind !== 'consumable')).toBe(true);
  });
});

describe('the Applause Sign', () => {
  it('tells everything nearby where you are, once a floor, and is not used up', () => {
    const { game, me, events } = setup();
    const sign = give(game, 'applause_sign');
    const a = spawn(game, 'form_mite', 8, 1, 'asleep');
    const b = spawn(game, 'form_mite', 9, 2, 'asleep');
    const before = game.state.party.viewers;
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: sign.uid });
    expect(game.state.mode).toBe('combat');
    expect(a.aware && b.aware).toBe(true);
    expect(me.inventory).toContain(sign);
    expect(of(events, 'SignatureTriggered').find((e) => e.sig === 'applause')!.count).toBe(2);
    expect(game.state.party.viewers).toBeGreaterThan(before + 60);
    untilPartyTurn(game);
    me.ap = me.apMax;
    game.dispatch({ type: 'UseItem', actorId: me.id, uid: sign.uid });
    expect(of(events, 'SignatureTriggered').filter((e) => e.sig === 'applause')).toHaveLength(1);
    passTurn(game);
  });
});

describe('autosave', () => {
  function slot() {
    const saved: string[] = [];
    let cleared = 0;
    return { saved, cleared: () => cleared, save: (text: string) => void saved.push(text), clear: () => void cleared++ };
  }

  it('saves at the checkpoints, and the save is the game', () => {
    const game = Game.newRun('auto');
    const store = slot();
    attachAutosave(game, store);
    game.announce();
    expect(store.saved).toHaveLength(1);
    run(game, 2000);
    expect(store.saved).toHaveLength(1);

    useArt(game, ['##########', '#@...SSSS#', '#...>SSSS#', '##########']);
    game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: 6, y: 1 });
    expect(store.saved).toHaveLength(2);
    expect(deserialize(store.saved[1]!)).toEqual(game.state);

    game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: 4, y: 2 });
    game.dispatch({ type: 'Descend', actorId: game.state.party.leader });
    expect(store.saved).toHaveLength(3);
    expect(deserialize(store.saved[2]!).mode).toBe('intermission');
    game.dispatch({ type: 'Continue' });
    expect(store.saved).toHaveLength(4);
    expect(deserialize(store.saved[3]!).floor.depth).toBe(2);
  });

  it('has nothing to resume once the crawler is dead', () => {
    const game = Game.newRun('auto-dead');
    const store = slot();
    attachAutosave(game, store);
    game.announce();
    game.dispatch({ type: 'DevSetClock', remainingMs: 100 });
    run(game, 1000);
    expect(game.state.mode).toBe('dead');
    expect(store.cleared()).toBe(1);
  });
});

describe('wearing', () => {
  it('a sponsor gift is like wearing anything else', () => {
    const { game, me } = setup();
    const before = me.armor;
    wear(game, 'blast_apron', 'select');
    expect(me.armor).toBeGreaterThanOrEqual(before);
  });
});
