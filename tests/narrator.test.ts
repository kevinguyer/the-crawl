import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, achievementDef } from '../src/content/achievements';
import { NARRATOR_LINES } from '../src/content/narratorLines';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { leaderOf } from '../src/core/types';
import { startCombat } from '../src/sim/combat';
import { attachNarrator, pickLine, type NarratorOptions } from '../src/systems/narrator';
import { attachProfile, emptyProfile, parseProfile } from '../src/systems/profile';
import { bleep, parseSettings } from '../src/ui/settings';
import { run, spawn, untilPartyTurn, useArt } from './helpers';

type Spoke = Extract<GameEvent, { type: 'NarratorSpoke' }>;

function start(seed: string, opts: NarratorOptions = {}): { game: Game; said: Spoke[] } {
  const game = Game.newRun(seed);
  const said: Spoke[] = [];
  attachNarrator(game, opts);
  game.events.on('NarratorSpoke', (e) => said.push(e));
  game.announce();
  return { game, said };
}

const HALL = ['###############', '#@............#', '#.............#', '###############'];
const KNOWN_SLOTS = [
  'crawler', 'enemy', 'item', 'count', 'cause', 'depth', 'theme', 'tier', 'level', 'box', 'lastCrawler', 'lastCause', 'deaths', 'title',
  'credits', 'viewers', 'followers', 'fan', 'request', 'sponsor', 'mutator', 'vendor', 'attack',
  'perk', 'skill', 'technique', 'spell', 'species', 'cls', 'rival', 'pet',
];

describe('the line library', () => {
  it('only uses slots the director knows how to fill', () => {
    for (const line of NARRATOR_LINES) {
      for (const slot of line.text.match(/\{(\w+)\}/g) ?? []) {
        expect(KNOWN_SLOTS, line.text).toContain(slot.slice(1, -1));
      }
    }
  });

  it('has no line twice, and a few hundred in all', () => {
    const texts = NARRATOR_LINES.map((l) => l.text);
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts.length + ACHIEVEMENTS.length * 3).toBeGreaterThanOrEqual(300);
  });
});

describe('picking a line', () => {
  const request = (moment: string, tags: string[] = [], vars: Record<string, string | number> = {}) =>
    ({ moment, tags, vars: { crawler: 'Test', enemy: 'the Form Mite', ...vars }, priority: 1, chance: 1, urgent: false }) as Parameters<typeof pickLine>[1];

  it('does not repeat itself until it has run out of things to say', () => {
    const { game } = start('norepeat');
    const pool = NARRATOR_LINES.filter((l) => l.moment === 'kill' && l.tags.length === 0).length;
    const first = Array.from({ length: pool }, () => pickLine(game.state, request('kill'))!);
    expect(new Set(first).size).toBe(pool);
    // The pool is dry, so it starts again rather than going quiet.
    expect(pickLine(game.state, request('kill'))).toBeTruthy();
  });

  it('prefers the more specific line, most of the time', () => {
    let specific = 0;
    for (let n = 0; n < 60; n++) {
      const { game } = start(`specific-${n}`);
      expect(pickLine(game.state, request('kill', ['punch']))).toBeTruthy();
      // The line just used is the last one remembered, as "moment#index".
      const index = Number(game.state.narrator.used.at(-1)!.split('#')[1]);
      if (NARRATOR_LINES[index]!.tags.includes('punch')) specific++;
    }
    // Three times in four, give or take.
    expect(specific).toBeGreaterThan(34);
    expect(specific).toBeLessThan(57);
  });

  it('never uses a line it cannot fill in', () => {
    for (let n = 0; n < 40; n++) {
      const { game } = start(`slots-${n}`);
      // No last crawler is known here, so the lines that mention one are out.
      const text = pickLine(game.state, request('runStart', ['hasPast', 'veteran']));
      expect(text).toBeTruthy();
      expect(text).not.toMatch(/[{}]/);
    }
  });

  it('capitalises a name that lands at the start of a sentence', () => {
    const { game } = start('caps');
    for (let n = 0; n < 12; n++) {
      const text = pickLine(game.state, request('kill', [], { enemy: 'the Form Mite' }))!;
      expect(text).not.toMatch(/(^|[.!?] )the Form Mite/);
    }
  });

  it('says nothing when it has nothing', () => {
    const { game } = start('nothing');
    expect(pickLine(game.state, request('signature', ['no_such_tag']))).toBeNull();
  });
});

describe('the director', () => {
  it('opens a run with a welcome and a floor announcement, both as banners', () => {
    const { game, said } = start('opening');
    // The fans may pipe up with a request straight after, but these two come first.
    expect(said.slice(0, 2).map((e) => e.moment)).toEqual(['runStart', 'floorEnter']);
    expect(said.slice(0, 2).every((e) => e.major)).toBe(true);
    expect(said.slice(2).every((e) => e.moment === 'fanRequest' && !e.major)).toBe(true);
    expect(said[0]!.text).toContain(leaderOf(game.state).name);
    expect(said[1]!.text).toContain(game.state.floor.themeName);
  });

  it('brings up the last crawler when there was one', () => {
    let mentions = 0;
    for (let n = 0; n < 30; n++) {
      const { said } = start(`past-${n}`, { past: () => ({ lastCrawler: 'Poor Old Dave', lastCause: 'a Form Mite', deaths: 2 }) });
      if (said[0]!.text.includes('Poor Old Dave')) mentions++;
    }
    expect(mentions).toBeGreaterThan(15);
  });

  it('announces achievements with their own lines', () => {
    const { game, said } = start('ach');
    game.dispatch({ type: 'DevGrantAchievement', id: 'season_finale' });
    const line = said.find((e) => e.moment === 'achievement')!;
    expect(line.major).toBe(true);
    const name = leaderOf(game.state).name;
    expect(achievementDef('season_finale')!.lines.map((l) => l.replaceAll('{crawler}', name))).toContain(line.text);
  });

  it('gives the clock warnings and the death', () => {
    const { game, said } = start('clock');
    useArt(game, HALL);
    game.dispatch({ type: 'DevSetClock', remainingMs: 181_000 });
    run(game, 2000);
    game.dispatch({ type: 'DevSetClock', remainingMs: 91_000 });
    run(game, 2000);
    game.dispatch({ type: 'DevSetClock', remainingMs: 500 });
    run(game, 1000);
    const moments = said.map((e) => e.moment);
    expect(moments).toContain('timerWarning');
    expect(moments).toContain('liquidation');
    expect(moments).toContain('death');
    expect(game.state.mode).toBe('dead');
  });

  it('makes one remark for a pile of boxes, not one each', () => {
    const { game, said } = start('pile');
    useArt(game, ['#######', '#@SSSS#', '#######']);
    for (let n = 0; n < 4; n++) game.dispatch({ type: 'DevGiveBox', tier: 'stock' });
    game.dispatch({ type: 'DevTeleport', actorId: game.state.party.leader, x: 3, y: 1 });
    said.length = 0;
    game.dispatch({ type: 'OpenAllBoxes' });
    expect(said.filter((e) => e.moment === 'boxOpened')).toHaveLength(1);
  });

  it('rations small talk: one remark, then quiet for a while', () => {
    const { game, said } = start('ration');
    useArt(game, HALL);
    said.length = 0;
    for (let n = 0; n < 40; n++) {
      game.events.emit({ type: 'DoorLockedBump', actorId: game.state.party.leader, keyId: 'red', at: { x: 1, y: 1 } });
      game.tick(50);
    }
    expect(said.filter((e) => e.moment === 'lockedDoor')).toHaveLength(1);
    run(game, 10_000);
    for (let n = 0; n < 40; n++) {
      game.events.emit({ type: 'DoorLockedBump', actorId: game.state.party.leader, keyId: 'red', at: { x: 1, y: 1 } });
      game.tick(50);
    }
    expect(said.filter((e) => e.moment === 'lockedDoor')).toHaveLength(2);
    expect(said.every((e) => !e.major)).toBe(true);
  });

  it('keeps to the big moments when asked for highlights only', () => {
    const { game, said } = start('highlights', { settings: () => ({ frequency: 'highlights' }) });
    useArt(game, HALL);
    for (let n = 0; n < 6; n++) {
      const mite = spawn(game, 'form_mite', 2, 1);
      startCombat(game, mite, false);
      untilPartyTurn(game);
      const me = leaderOf(game.state);
      mite.hp = 1;
      for (let i = 0; i < 80 && game.state.actors[mite.id]; i++) {
        me.ap = me.apMax;
        me.hp = me.hpMax;
        game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
      }
      run(game, 10_000);
    }
    expect(said.length).toBeGreaterThan(2);
    expect(said.every((e) => e.major)).toBe(true);
  });

  it('talks during fights when left to it', () => {
    const { game, said } = start('chatty');
    useArt(game, HALL);
    said.length = 0;
    for (let n = 0; n < 6; n++) {
      const golem = spawn(game, 'queue_golem', 2, 1);
      startCombat(game, golem, false);
      untilPartyTurn(game);
      const me = leaderOf(game.state);
      golem.hp = 1;
      for (let i = 0; i < 80 && game.state.actors[golem.id]; i++) {
        me.ap = me.apMax;
        me.hp = me.hpMax;
        game.dispatch({ type: 'CombatStep', actorId: me.id, dx: 1, dy: 0 });
      }
      run(game, 10_000);
    }
    const ambient = said.filter((e) => !e.major);
    expect(ambient.length).toBeGreaterThan(2);
    expect(new Set(ambient.map((e) => e.text)).size).toBe(ambient.length);
    for (const e of said) expect(e.text).not.toMatch(/[{}]|undefined|NaN/);
  });

  it('says the same things for the same seed', () => {
    const play = () => {
      const { game, said } = start('same-again');
      for (let n = 0; n < 4; n++) {
        game.dispatch({ type: 'DevGiveBox', tier: 'stock' });
        game.dispatch({ type: 'DevGrantAchievement', id: ACHIEVEMENTS[n]!.id });
        run(game, 3000);
      }
      return said.map((e) => e.text);
    };
    expect(play()).toEqual(play());
  });

  it('stops when detached', () => {
    const game = Game.newRun('detach');
    const said: Spoke[] = [];
    const stop = attachNarrator(game);
    game.events.on('NarratorSpoke', (e) => said.push(e));
    stop();
    game.announce();
    expect(said).toEqual([]);
  });
});

describe('what is remembered between runs', () => {
  it('counts runs, deaths and achievements, and remembers the last crawler', () => {
    const game = Game.newRun('profile');
    const profile = emptyProfile();
    let saves = 0;
    attachProfile(game, profile, { onChange: () => saves++ });
    game.announce();
    const name = leaderOf(game.state).name;
    game.dispatch({ type: 'DevGrantAchievement', id: 'season_finale' });
    game.dispatch({ type: 'DevGotoFloor', depth: 3 });
    useArt(game, HALL);
    game.dispatch({ type: 'DevSetClock', remainingMs: 100 });
    run(game, 500);
    expect(profile).toMatchObject({ runs: 1, deaths: 1, bestDepth: 3, achievements: { season_finale: 1 } });
    expect(profile.last).toMatchObject({ name, depth: 3 });
    expect(Object.values(profile.causes)).toEqual([1]);
    expect(saves).toBeGreaterThanOrEqual(4);
    expect(parseProfile(JSON.stringify(profile))).toEqual(profile);
  });

  it('shrugs off a missing or mangled record', () => {
    expect(parseProfile(undefined)).toEqual(emptyProfile());
    expect(parseProfile('not json')).toEqual(emptyProfile());
    expect(parseProfile('{"version":99,"runs":4}')).toEqual(emptyProfile());
    expect(parseSettings('{"narrator":"highlights","bleep":true}')).toMatchObject({ narrator: 'highlights', bleep: true });
    expect(parseSettings('{"narrator":7}')).toMatchObject({ narrator: 'full', bleep: false });
    expect(parseSettings('][')).toMatchObject({ narrator: 'full', bleep: false });
  });
});

describe('the bleep button', () => {
  it('masks the swearing and leaves the rest alone', () => {
    expect(bleep('No fucking clue, dipshit.')).toBe('No f****** clue, d******.');
    expect(bleep('Legal can eat my entire ass.')).toBe('Legal can eat my entire a**.');
    expect(bleep('Find the goddamn stairs, dumbass.')).toBe('Find the g****** stairs, d******.');
    const clean = 'Pass the Molotov Mocktail to the first-class assassin on the grass.';
    expect(bleep(clean)).toBe(clean);
  });

  it('leaves nothing rude in any line', () => {
    const rude = /fuck|shit|bitch|\bass\b|asshole|dumbass|damn/i;
    const all = [...NARRATOR_LINES.map((l) => l.text), ...ACHIEVEMENTS.flatMap((a) => a.lines)];
    expect(all.some((t) => rude.test(t))).toBe(true);
    for (const text of all) expect(bleep(text), text).not.toMatch(rude);
  });
});
