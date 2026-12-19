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
import { THEMES } from '../src/content/themes';
import { hashText, spokenText, VOICED_MOMENTS, voiceKey, voiceLines } from '../src/content/voiceLines';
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
import { activePanel, adBreak, aiming, banners, paused, worldStopped } from '../src/ui/signals';
import { attachTips, dismissTip, stopTips, TIPS, tipQueue } from '../src/ui/tips';
import { attachVoice, speaking, voiceClips, type VoicePlayer } from '../src/ui/voice';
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
      voice: true,
      volume: 0.75,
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

describe("BARKER's voice", () => {
  beforeEach(() => {
    settings.value = defaultSettings();
    speaking.value = null;
  });

  /** A player that records what it was asked to play and finishes a clip when told to. */
  function fakePlayer(): VoicePlayer & { played: { url: string; volume: number }[]; end(): void; stops: number } {
    let done: (() => void) | null = null;
    const p = {
      played: [] as { url: string; volume: number }[],
      stops: 0,
      play(url: string, volume: number) {
        p.played.push({ url, volume });
        return new Promise<void>((resolve) => (done = resolve));
      },
      stop() {
        p.stops++;
        done?.();
        done = null;
      },
      end() {
        done?.();
        done = null;
      },
    };
    return p;
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('has a line to read for every announcement, with no blanks and no names in it', () => {
    const lines = voiceLines();
    expect(lines.filter((l) => l.key.startsWith('ach:'))).toHaveLength(ACHIEVEMENTS.length * 3);
    expect(new Set(lines.map((l) => l.key)).size).toBe(lines.length);
    expect(new Set(lines.map((l) => l.file)).size).toBe(lines.length);
    for (const l of lines) {
      expect(l.text, l.key).not.toMatch(/[{}]/);
      expect(l.text.length, l.key).toBeGreaterThan(20);
      expect(l.file, l.key).toMatch(/^(ach\/[a-z0-9_]+-[012]|say\/[a-zA-Z]+(-[a-z]+)?(-[1-5])?)-[0-9a-f]{8}\.mp3$/);
    }
    expect(spokenText('You ended a life, {crawler}. Well done.')).toBe('You ended a life, crawler. Well done.');
    expect(spokenText('Nice. {crawler} is learning.')).toBe('Nice. Crawler is learning.');
    // Reword a line and its recording gets a new name, so a stale file is never played over new words.
    expect(hashText('one thing')).not.toBe(hashText('another thing'));
    expect(hashText('one thing')).toBe(hashText('one thing'));
  });

  it('voices the big moments of a run, and only lines a recording can say whole', () => {
    const said = voiceLines().filter((l) => !l.key.startsWith('ach:'));
    expect(said.length).toBeGreaterThan(150);
    for (const l of said) {
      const [moment, rest] = l.key.split('#');
      const [n, depth] = rest!.split('@');
      const line = NARRATOR_LINES[Number(n)]!;
      // The key is the narrator's own, so the recording found is the one for the line he picked.
      expect(line.moment, l.key).toBe(moment);
      expect(l.file.startsWith(`say/${moment}-`), l.key).toBe(true);
      // A line that says the floor number has a recording per floor, and says that floor's number.
      expect(line.text.includes('{depth}'), l.key).toBe(depth !== undefined);
      if (depth !== undefined) expect(l.text, l.key).toContain(depth);
      if (moment === 'floorEnter') {
        // Arrival lines are voiced only where they were written for one theme, whose name they say.
        const theme = THEMES.find((t) => line.tags.includes(t.id))!;
        expect(theme, l.key).toBeDefined();
        expect(l.text, l.key).toContain(theme.name);
        if (depth !== undefined) {
          expect(Number(depth)).toBeGreaterThanOrEqual(theme.minDepth);
          expect(Number(depth)).toBeLessThanOrEqual(theme.maxDepth);
        }
      } else {
        expect(VOICED_MOMENTS, l.key).toContain(line.moment);
        expect(line.text.replace(/\{(crawler|depth)\}/g, ''), l.key).not.toMatch(/[{}]/);
      }
    }
    // Every theme has voiced arrivals; the run ends on floor five, and there is no intermission after it.
    for (const t of THEMES) expect(said.some((l) => l.file.startsWith(`say/floorEnter-${t.id}-`)), t.id).toBe(true);
    expect(said.filter((l) => l.key.startsWith('runComplete#') && l.key.includes('@')).every((l) => l.key.endsWith('@5'))).toBe(true);
    expect(said.some((l) => l.key.startsWith('intermission#') && l.key.endsWith('@5'))).toBe(false);
    expect(voiceKey('floorEnter#7', 3)).toBe('floorEnter#7@3');
    expect(voiceKey('floorEnter#7')).toBe('floorEnter#7');
    // Chatter stays text: it comes too often, and most of it names an enemy or an item.
    for (const quiet of ['kill', 'miss', 'idle', 'itemFound', 'lowHp']) expect(VOICED_MOMENTS).not.toContain(quiet);
    // Spoken about, the crawler is "the crawler"; spoken to, just "crawler".
    const texts = said.map((l) => l.text);
    expect(texts.some((t) => /\bthe crawler\b/i.test(t))).toBe(true);
    expect(texts.some((t) => /, crawler\b/.test(t))).toBe(true);
    expect(texts.every((t) => !/(^|[.!?] )Crawler (is|has|went|walks|beat|survives)\b/.test(t))).toBe(true);
  });

  it('keys its recordings the way the narrator names the line he picked', async () => {
    const game = Game.newRun('voice-keys');
    const player = fakePlayer();
    const first = voiceLines().filter((l) => l.key.startsWith('ach:first_blood#'));
    const stop = attachVoice(game, { player, load: async () => ({ clips: Object.fromEntries(first.map((l) => [l.key, l.file])) }) });
    attachNarrator(game);
    await settle();
    expect(voiceClips.value).toBe(3);
    const events = record(game);
    useArt(game, ['#######', '#@....#', '#######']);
    const mite = spawn(game, 'form_mite', 2, 1, 'asleep');
    mite.hp = 1;
    startCombat(game, mite, true);
    untilPartyTurn(game);
    for (let n = 0; n < 12 && mite.hp > 0; n++) {
      game.dispatch({ type: 'CombatStep', actorId: leaderOf(game.state).id, dx: 1, dy: 0 });
      run(game, 400);
      untilPartyTurn(game);
    }
    expect(mite.hp).toBeLessThanOrEqual(0);
    run(game, 2000);
    await settle();
    const said = of(events, 'NarratorSpoke').filter((e) => e.line?.startsWith('ach:first_blood#'));
    expect(said).toHaveLength(1);
    expect(player.played).toHaveLength(1);
    expect(player.played[0]!.url).toBe('voice/' + first.find((l) => l.key === said[0]!.line)!.file);
    expect(player.played[0]!.volume).toBe(0.75);
    // The banner waits on this: the words on screen, name and all, while he reads them.
    expect(speaking.value).toBe(said[0]!.text);
    player.end();
    await settle();
    expect(speaking.value).toBeNull();
    stop();
  });

  it('finds the recording for the floor a line was said on', async () => {
    settings.value = defaultSettings();
    const game = Game.newRun('voice-floor');
    const player = fakePlayer();
    const clips = { 'floorEnter#9@3': 'say/three.mp3', 'floorEnter#9@4': 'say/four.mp3', 'floorEnter#10': 'say/plain.mp3' };
    const stop = attachVoice(game, { player, load: async () => ({ clips }) });
    await settle();
    const say = (line: string, depth?: number) =>
      game.events.emit({ type: 'NarratorSpoke', text: line, major: true, moment: 'floorEnter', line, depth });
    say('floorEnter#9', 4);
    await settle();
    player.end();
    say('floorEnter#9', 2); // no recording for that floor: text only
    say('floorEnter#10', 2); // says no number, so one recording does for every floor
    await settle();
    expect(player.played.map((p) => p.url)).toEqual(['voice/say/four.mp3', 'voice/say/plain.mp3']);
    player.end();
    stop();
    // The narrator says which floor a line was about, so the right one is found.
    const real = Game.newRun('voice-floor-2');
    const heard: Array<number | undefined> = [];
    real.events.on('NarratorSpoke', (e) => heard.push(e.depth));
    attachNarrator(real);
    real.dispatch({ type: 'DevSetClock', remainingMs: 181_000 });
    for (let i = 0; i < 60 && heard.length === 0; i++) real.tick(50);
    expect(heard.length).toBeGreaterThan(0);
    expect(heard[0]).toBe(1);
  });

  it('reads them one after another, says nothing without a recording, and shuts up when told', async () => {
    const game = Game.newRun('voice-queue');
    const player = fakePlayer();
    const stop = attachVoice(game, { player, load: async () => ({ clips: { 'ach:a#0': 'ach/a.mp3', 'ach:b#0': 'ach/b.mp3' } }) });
    await settle();
    const say = (line: string, text: string) => game.events.emit({ type: 'NarratorSpoke', text, major: true, moment: 'achievement', line });
    say('ach:a#0', 'A!');
    say('ach:nothing#0', 'No file for this one.');
    say('ach:b#0', 'B!');
    say('floorEnter#3', 'Not an achievement.');
    await settle();
    expect(player.played.map((p) => p.url)).toEqual(['voice/ach/a.mp3']);
    expect(speaking.value).toBe('A!');
    player.end();
    await settle();
    expect(player.played.map((p) => p.url)).toEqual(['voice/ach/a.mp3', 'voice/ach/b.mp3']);
    // Bleeps on: the recordings are not bleeped, so he stops and stays stopped.
    settings.value = { ...defaultSettings(), bleep: true };
    expect(speaking.value).toBeNull();
    say('ach:a#0', 'A!');
    await settle();
    expect(player.played).toHaveLength(2);
    settings.value = { ...defaultSettings(), voice: false };
    say('ach:a#0', 'A!');
    await settle();
    expect(player.played).toHaveLength(2);
    settings.value = { ...defaultSettings(), volume: 0.25 };
    say('ach:a#0', 'A!');
    await settle();
    expect(player.played[2]).toEqual({ url: 'voice/ach/a.mp3', volume: 0.25 });
    stop();
  });

  it('puts the line he is reading at the front of the banners', async () => {
    const game = Game.newRun('voice-banner');
    const player = fakePlayer();
    const stop = attachVoice(game, { player, load: async () => ({ clips: { 'ach:a#0': 'ach/a.mp3' } }) });
    await settle();
    banners.value = [
      { id: 1, text: 'Floor one.' },
      { id: 2, text: 'A request.' },
      { id: 3, text: 'A!' },
    ];
    game.events.emit({ type: 'NarratorSpoke', text: 'A!', major: true, moment: 'achievement', line: 'ach:a#0' });
    await settle();
    expect(banners.value.map((b) => b.id)).toEqual([3, 1, 2]);
    banners.value = [];
    stop();
  });

  it('is silent, and breaks nothing, in a build with no recordings', async () => {
    const game = Game.newRun('voice-none');
    const player = fakePlayer();
    const stop = attachVoice(game, { player, load: async () => null });
    await settle();
    expect(voiceClips.value).toBe(0);
    game.events.emit({ type: 'NarratorSpoke', text: 'A!', major: true, moment: 'achievement', line: 'ach:first_blood#0' });
    await settle();
    expect(player.played).toHaveLength(0);
    stop();
  });

  it('keeps the voice options through a save and a reload', () => {
    expect(parseSettings(JSON.stringify({ voice: false, volume: 0.5 }))).toMatchObject({ voice: false, volume: 0.5 });
    expect(parseSettings(JSON.stringify({ volume: 7 }))).toMatchObject({ voice: true, volume: 0.75 });
  });
});
