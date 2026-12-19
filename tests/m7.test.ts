import { beforeEach, describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '../src/content/achievements';
import { NARRATOR_LINES } from '../src/content/narratorLines';
import type { GameEvent } from '../src/core/events';
import { Game } from '../src/core/game';
import { xpToNextLevel } from '../src/core/rules';
import { Tile } from '../src/core/tiles';
import { leaderOf } from '../src/core/types';
import { depthScale } from '../src/sim/actors';
import { bossDef } from '../src/content/bosses';
import { KITS } from '../src/content/kits';
import { BOSS_AGGRO_MAX, HOUSE_MEND } from '../src/sim/bosses';
import { streetAggro } from '../src/sim/themeRules';
import { emptyProfile } from '../src/systems/profile';
import { greeting } from '../src/ui/TitleScreen';
import { mitigate, startCombat } from '../src/sim/combat';
import { slidePath, travelPath } from '../src/sim/path';
import { attachNarrator, MAX_REPEATS } from '../src/systems/narrator';
import { BOT_PROFILES, NOVICE, playRun, SKILLED } from '../src/tools/bot';
import { attachAdBreak, confirmTile, lookTargets } from '../src/ui/input';
import { bleep, defaultSettings, parseSettings, settings, voiced } from '../src/ui/settings';
import { activePanel, adBreak, aiming, paused, worldStopped } from '../src/ui/signals';
import { attachTips, dismissTip, stopTips, TIPS, tipQueue } from '../src/ui/tips';
import { record, run, spawn, untilPartyTurn, useArt } from './helpers';

const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) => events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('the bot', () => {
  it('plays whole runs without getting stuck, and the same seed is the same run', () => {
    for (const profile of [SKILLED, NOVICE]) {
      for (const seed of ['smoke-1', 'smoke-2']) {
        const a = playRun((s) => Game.newRun(s, { kit: 'standard' }), seed, profile);
        expect(['died', 'finished'], `${profile.name} ${seed}: ${a.detail}`).toContain(a.outcome);
        expect(a.floors.length).toBeGreaterThan(0);
        const b = playRun((s) => Game.newRun(s, { kit: 'standard' }), seed, profile);
        expect({ ...b }).toEqual({ ...a });
      }
    }
    expect(Object.keys(BOT_PROFILES)).toEqual(['skilled', 'novice']);
  }, 120_000);

  it('never hears BARKER say one line more than twice in a run', () => {
    for (const seed of ['repeat-1', 'repeat-2', 'repeat-3']) {
      const counts = new Map<string, number>();
      playRun((s) => Game.newRun(s, { kit: 'standard' }), seed, SKILLED, {
        setup: (game) => {
          attachNarrator(game);
          game.events.on('NarratorSpoke', (e) => {
            if (e.line) counts.set(e.line, (counts.get(e.line) ?? 0) + 1);
          });
        },
      });
      expect(counts.size).toBeGreaterThan(20);
      expect(Math.max(...counts.values())).toBeLessThanOrEqual(MAX_REPEATS);
    }
  }, 120_000);
});

describe('the numbers after tuning', () => {
  it('ask more experience for every level, and more again the higher it goes', () => {
    let last = 0;
    let lastStep = 0;
    for (let level = 1; level <= 20; level++) {
      const need = xpToNextLevel(level);
      expect(need).toBeGreaterThan(last);
      expect(need - last).toBeGreaterThanOrEqual(lastStep);
      lastStep = level > 1 ? need - last : 0;
      last = need;
    }
  });

  it('scale mobs faster the deeper the floor', () => {
    expect(depthScale(1)).toBe(1);
    const steps = [2, 3, 4, 5].map((d) => depthScale(d) - depthScale(d - 1));
    for (let n = 1; n < steps.length; n++) expect(steps[n]!).toBeGreaterThan(steps[n - 1]!);
    expect(depthScale(5)).toBeGreaterThan(3);
  });

  it('never let armour take more than half of a hit', () => {
    const game = Game.newRun('armour');
    const me = leaderOf(game.state);
    me.armor = 50;
    me.guard = 0;
    expect(mitigate(me, 10, 'physical')).toBe(5);
    expect(mitigate(me, 3, 'physical')).toBe(2);
    me.armor = 2;
    expect(mitigate(me, 10, 'physical')).toBe(8);
  });

  it('bring a bystander into the fight the moment it is attacked', () => {
    const game = Game.newRun('bystander');
    useArt(game, ['##########', '#@.......#', '#........#', '##########']);
    const me = leaderOf(game.state);
    const awake = spawn(game, 'form_mite', 2, 1, 'guard');
    const asleep = spawn(game, 'queue_golem', 4, 2, 'asleep');
    startCombat(game, awake, true);
    untilPartyTurn(game);
    expect(game.state.combat!.order).not.toContain(asleep.id);
    me.ap = me.apMax;
    game.dispatch({ type: 'CombatClick', actorId: me.id, x: asleep.pos.x, y: asleep.pos.y });
    expect(asleep.aware).toBe(true);
    expect(game.state.combat!.order).toContain(asleep.id);
  });
});

describe('walking on ice', () => {
  // Ice from wall to wall: there is no way round it, and a step onto it slides until something stops it.
  const rows = ['##########', '#@.____.>#', '#..____..#', '#..____..#', '##########'];
  function icy(seed: string): Game {
    const game = Game.newRun(seed);
    useArt(game, rows.map((r) => r.replace(/_/g, '.')));
    const f = game.state.floor;
    rows.forEach((row, y) => [...row].forEach((ch, x) => ch === '_' && (f.tiles[y * f.width + x] = Tile.Ice)));
    return game;
  }

  it('plans a route that knows where a slide ends', () => {
    const game = icy('ice-plan');
    const f = game.state.floor;
    const path = slidePath(f, { x: 1, y: 1 }, { x: 8, y: 1 }, { keyRing: [], exploredOnly: false })!;
    expect(path.at(-1)).toEqual({ x: 8, y: 1 });
    // Every tile passed over is in the route, so the walker can keep its place on it.
    expect(path.length).toBeGreaterThanOrEqual(7);
    expect(travelPath(f, { x: 1, y: 1 }, { x: 8, y: 1 }, { keyRing: [], exploredOnly: false })!.at(-1)).toEqual({ x: 8, y: 1 });
  });

  it('gets a crawler across it to the stairs with one click', () => {
    const game = icy('ice-walk');
    const me = leaderOf(game.state);
    game.dispatch({ type: 'TravelTo', actorId: me.id, x: 8, y: 1 });
    run(game, 12_000);
    expect(me.pos).toEqual({ x: 8, y: 1 });
  });
});

describe("BARKER's library", () => {
  it('holds about twelve hundred lines, with enough for every kind of moment', () => {
    const achievementLines = ACHIEVEMENTS.reduce((n, a) => n + a.lines.length, 0);
    expect(NARRATOR_LINES.length + achievementLines).toBeGreaterThanOrEqual(1200);
    const by = new Map<string, number>();
    for (const line of NARRATOR_LINES) by.set(line.moment, (by.get(line.moment) ?? 0) + 1);
    for (const [moment, count] of by) expect(count, moment).toBeGreaterThanOrEqual(6);
    // No line is in there twice.
    expect(new Set(NARRATOR_LINES.map((l) => l.text)).size).toBe(NARRATOR_LINES.length);
  });
});

describe('options', () => {
  it('fall back to the defaults for anything missing or wrong', () => {
    const base = defaultSettings();
    expect(parseSettings(undefined)).toEqual(base);
    expect(parseSettings('][')).toEqual(base);
    expect(parseSettings('{"scale":7,"glyph":"big","palette":"sepia","motion":3,"tips":"yes"}')).toEqual(base);
    expect(parseSettings('{"scale":1.3,"glyph":28,"palette":"colorblind","motion":"reduced","tips":false,"bleep":true,"narrator":"highlights"}')).toEqual({
      narrator: 'highlights',
      bleep: true,
      tips: false,
      palette: 'colorblind',
      scale: 1.3,
      glyph: 28,
      motion: 'reduced',
    });
  });
});

describe('first-run tips', () => {
  beforeEach(() => {
    settings.value = { ...defaultSettings(), tips: true };
    tipQueue.value = [];
  });

  it('come up when the moment they are about does, once each', () => {
    const game = Game.newRun('tips');
    const said: string[] = [];
    attachTips(game, { say: (text) => said.push(text) });
    game.announce();
    expect(tipQueue.value.map((t) => t.id)).toEqual(['move', 'look', 'break']);
    dismissTip();
    dismissTip();
    dismissTip();
    expect(tipQueue.value).toHaveLength(0);

    useArt(game, ['#######', '#@....#', '#######']);
    const mite = spawn(game, 'form_mite', 3, 1, 'asleep');
    startCombat(game, mite, true);
    startCombat(game, mite, true);
    expect(tipQueue.value.map((t) => t.id)).toEqual(['combat']);
    expect(said).toHaveLength(4);
    expect(new Set(TIPS.map((t) => t.id)).size).toBe(TIPS.length);
  });

  it('stop for good when told to, and by themselves when the first run ends', () => {
    const game = Game.newRun('tips-off');
    attachTips(game);
    game.announce();
    stopTips();
    expect(settings.value.tips).toBe(false);
    expect(tipQueue.value).toHaveLength(0);

    settings.value = { ...settings.value, tips: true };
    const events = record(game);
    const me = leaderOf(game.state);
    game.dispatch({ type: 'Dev', op: { kind: 'kill' } } as never);
    if (of(events, 'RunSummary').length === 0) {
      // No such developer shortcut: end the run the ordinary way.
      useArt(game, ['#####', '#@..#', '#####']);
      const mob = spawn(game, 'queue_golem', 2, 1, 'guard');
      me.hp = 1;
      me.armor = 0;
      startCombat(game, mob, false);
      for (let n = 0; n < 40 && game.state.mode === 'combat'; n++) {
        untilPartyTurn(game);
        if (game.state.mode === 'combat') game.dispatch({ type: 'EndTurn', actorId: me.id });
      }
    }
    expect(of(events, 'RunSummary')).toHaveLength(1);
    expect(settings.value.tips).toBe(false);
  });

  it('do not change the run: the same seed plays the same with them on or off', () => {
    const play = (tips: boolean) => {
      settings.value = { ...defaultSettings(), tips };
      return playRun(
        (s) => Game.newRun(s, { kit: 'standard' }),
        'tips-same',
        SKILLED,
        { setup: (game) => void attachTips(game) },
      );
    };
    expect(play(true)).toEqual(play(false));
  }, 60_000);
});

describe('playing without a mouse', () => {
  it('steps through hostiles nearest first, then things on the floor, then the stairs', () => {
    const game = Game.newRun('look');
    useArt(game, ['##########', '#@......>#', '#........#', '##########']);
    const far = spawn(game, 'form_mite', 6, 1, 'guard');
    const near = spawn(game, 'form_mite', 3, 2, 'asleep');
    const targets = lookTargets(game.state);
    expect(targets[0]).toEqual(near.pos);
    expect(targets[1]).toEqual(far.pos);
    expect(targets.at(-1)).toEqual({ x: 8, y: 1 });
  });

  it('does with a tile what a click on it would', () => {
    const game = Game.newRun('confirm');
    useArt(game, ['##########', '#@.......#', '##########']);
    const me = leaderOf(game.state);
    aiming.value = null;
    confirmTile(game, { x: 5, y: 1 });
    run(game, 5_000);
    expect(me.pos).toEqual({ x: 5, y: 1 });

    const mite = spawn(game, 'form_mite', 7, 1, 'asleep');
    startCombat(game, mite, true);
    untilPartyTurn(game);
    const events = record(game);
    confirmTile(game, mite.pos);
    expect(of(events, 'AttackHit').length + of(events, 'AttackMissed').length + of(events, 'ActorMoved').length).toBeGreaterThan(0);
  });
});

describe('M7 follow-up: the two floor bosses that killed too many', () => {
  it('lets a boss call the nearest few neighbours, while a broken rule still brings the street', () => {
    const game = Game.newRun('m7-street');
    const me = leaderOf(game.state);
    const f = game.state.floor;
    // Six sleepers on whatever floor tiles are nearest the crawler.
    const spots: { x: number; y: number }[] = [];
    for (let r = 2; r <= 8 && spots.length < 6; r++) {
      for (let dy = -r; dy <= r && spots.length < 6; dy++) {
        for (let dx = -r; dx <= r && spots.length < 6; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = me.pos.x + dx;
          const y = me.pos.y + dy;
          if (x < 0 || y < 0 || x >= f.width || y >= f.height || f.tiles[y * f.width + x] !== Tile.Floor) continue;
          if (Object.values(game.state.actors).some((o) => o.pos.x === x && o.pos.y === y)) continue;
          spots.push({ x, y });
        }
      }
    }
    expect(spots.length).toBe(6);
    const mobs = spots.map((p) => spawn(game, 'form_mite', p.x, p.y, 'asleep'));
    expect(streetAggro(game, BOSS_AGGRO_MAX)).toBe(BOSS_AGGRO_MAX);
    expect(mobs.filter((m) => m.aware).length).toBe(BOSS_AGGRO_MAX);
    // The rest of the street is still there for whoever walks on the grass.
    expect(streetAggro(game)).toBeGreaterThanOrEqual(6 - BOSS_AGGRO_MAX);
    expect(mobs.every((m) => m.aware)).toBe(true);
  });

  it('keeps The House and The Chairwoman as tuned', () => {
    const house = bossDef('the_house')!;
    expect(house.attack.status).toBeUndefined();
    expect(house.boss.escorts).toEqual(['rust_eel', 1]);
    expect(house.boss.phase2?.cues).toContain('tide');
    expect(HOUSE_MEND).toBeLessThan(0.06);
    const chair = bossDef('the_chairwoman')!;
    expect(chair.boss.phase2?.cues).toContain('aggro');
    expect(BOSS_AGGRO_MAX).toBe(3);
  });
});

describe('M7 follow-up: the title screen talks like the show', () => {
  beforeEach(() => {
    settings.value = defaultSettings();
  });

  it('greets a first-timer, a regular and a survivor differently, and never with a blank', () => {
    const p = emptyProfile();
    const first = greeting(p, null);
    expect(first).toMatch(/virgin/);
    const seen = new Set<string>([first]);
    for (let runs = 1; runs <= 24; runs++) {
      const line = greeting({ ...p, runs, deaths: runs }, null);
      expect(line.length).toBeGreaterThan(20);
      expect(line).not.toMatch(/[{}]|undefined|NaN/);
      seen.add(line);
    }
    expect(seen.size).toBeGreaterThanOrEqual(10);
    // The same record gets the same line: nothing random on the front door.
    expect(greeting({ ...p, runs: 7, deaths: 7 }, null)).toBe(greeting({ ...p, runs: 7, deaths: 7 }, null));
  });

  it('bleeps the title screen with everything else when asked to', () => {
    expect(voiced('Fresh meat, same arsehole.')).toBe('Fresh meat, same arsehole.');
    settings.value = { ...defaultSettings(), bleep: true };
    expect(voiced('Fresh meat, same arsehole.')).not.toMatch(/arsehole/);
    expect(bleep('smug prick')).not.toMatch(/prick/);
    expect(bleep('a parse error and a hoarse voice')).toBe('a parse error and a hoarse voice');
    for (const k of KITS) expect(voiced(k.barker)).not.toMatch(/fuck|shit|arse/i);
  });
});

describe('Stopping the world to read', () => {
  beforeEach(() => {
    paused.value = false;
    activePanel.value = null;
    adBreak.value = false;
  });

  it('is stopped by the pause menu, by any open panel and by an ad break, and by nothing else', () => {
    expect(worldStopped.value).toBeNull();
    activePanel.value = 'boxes';
    expect(worldStopped.value).toBe('panel');
    activePanel.value = 'log';
    expect(worldStopped.value).toBe('panel');
    activePanel.value = null;
    adBreak.value = true;
    expect(worldStopped.value).toBe('break');
    paused.value = true;
    expect(worldStopped.value).toBe('pause');
    paused.value = false;
    adBreak.value = false;
    expect(worldStopped.value).toBeNull();
  });

  it('ends an ad break on anything the player does, but not on letting go of a key', () => {
    const game = Game.newRun('adbreak');
    attachAdBreak(game);
    const me = leaderOf(game.state);
    adBreak.value = true;
    game.dispatch({ type: 'ClearMoveIntent', actorId: me.id });
    game.dispatch({ type: 'CancelTravel', actorId: me.id });
    expect(adBreak.value).toBe(true);
    game.dispatch({ type: 'ToggleSneak', actorId: me.id });
    expect(adBreak.value).toBe(false);
    expect(me.sneaking).toBe(true);
  });

  it('tells a new player about it', () => {
    expect(TIPS.some((t) => t.id === 'break' && /Space/.test(t.text))).toBe(true);
  });
});
