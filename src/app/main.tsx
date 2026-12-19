import { effect } from '@preact/signals';
import { render } from 'preact';
import { Game } from '../core/game';
import { deserialize } from '../core/save';
import { leaderOf, type GameState } from '../core/types';
import { attachAutosave } from '../systems/autosave';
import { backupFileName, makeBackup, readBackup } from '../systems/backup';
import { attachNarrator } from '../systems/narrator';
import { attachProfile, legacyFor, parseProfile } from '../systems/profile';
import { attachAdBreak, randomSeed } from '../ui/input';
import { attachLog, pushLog } from '../ui/log';
import { parseSettings, settings } from '../ui/settings';
import { attachTips } from '../ui/tips';
import { attachVoice } from '../ui/voice';
import { activePanel, appActions, freshUnlocks, gameVersion, profile, runEnd, screen, splashNext } from '../ui/signals';
import { unlockLabel } from '../ui/TitleScreen';
import { App } from './App';
import { kvDelete, kvGet, kvSet } from './storage';
import { APP_VERSION } from './version';
import '../ui/styles.css';

const PROFILE_KEY = 'profile';
const SETTINGS_KEY = 'settings';
const AUTOSAVE_KEY = 'autosave';

const params = new URLSearchParams(location.search);
// ?seed=abc starts that specific run, and does not pick up where the last one stopped.
// ?dev turns the developer console on in a production build.
const askedSeed = params.get('seed');
const seed = askedSeed || randomSeed();
const devEnabled = import.meta.env.DEV || params.has('dev');

/** Storage can be unavailable (private windows, blocked cookies). The game still runs; it just forgets. */
async function read(key: string): Promise<string | undefined> {
  try {
    return await kvGet(key);
  } catch {
    return undefined;
  }
}
function write(key: string, value: string): void {
  kvSet(key, value).catch(() => undefined);
}

async function start(): Promise<void> {
  // What is remembered between runs has to be in hand before BARKER greets the new crawler.
  const [storedProfile, storedSettings, storedRun] = await Promise.all([
    read(PROFILE_KEY),
    read(SETTINGS_KEY),
    askedSeed ? Promise.resolve(undefined) : read(AUTOSAVE_KEY),
  ]);
  // A run left unfinished in this browser is picked up from its last checkpoint.
  let resumed: GameState | null = null;
  if (storedRun) {
    try {
      resumed = deserialize(storedRun);
    } catch {
      // From an older version of the game, or damaged. Start fresh.
      kvDelete(AUTOSAVE_KEY).catch(() => undefined);
    }
  }
  // The one copy that is kept up to date; the signal holds snapshots of it for the screen.
  const record = parseProfile(storedProfile);
  profile.value = { ...record };
  const keep = () => {
    profile.value = { ...record };
    write(PROFILE_KEY, JSON.stringify(record));
  };
  settings.value = parseSettings(storedSettings);
  // Somebody with runs behind them from before there were tips does not need the orientation now.
  if (record.runs > 0 && !(storedSettings ?? '').includes('"tips"')) settings.value = { ...settings.value, tips: false };
  let settingsLoaded = false;
  effect(() => {
    const text = JSON.stringify(settings.value);
    if (settingsLoaded) write(SETTINGS_KEY, text);
    settingsLoaded = true;
  });

  // A named seed starts at once, with the standard kit and nothing locked, so the same seed is the same run for everybody.
  // Otherwise the title screen is up first, and the run it starts replaces this one.
  const game = Game.newRun(seed, askedSeed ? { kit: 'standard' } : {});
  attachAdBreak(game);
  attachVoice(game);
  attachNarrator(game, {
    settings: () => ({ frequency: settings.peek().narrator }),
    past: () => {
      const p = profile.peek();
      return { lastCrawler: p.last?.name ?? null, lastCause: p.last?.cause ?? null, deaths: p.deaths };
    },
  });
  attachLog(game);
  // BARKER's orientation, for a first run. Also written to the log, so a tip put away too fast can be read again.
  attachTips(game, { say: (text) => pushLog('narrator', text) });
  // After the narrator, so that a greeting about the last crawler is chosen before this run is counted.
  attachProfile(game, record, {
    onChange: keep,
    now: () => Date.now(),
    onUnlock: (unlocks) => {
      freshUnlocks.value = [...freshUnlocks.peek(), ...unlocks];
      for (const u of unlocks) pushLog('trophy', `Unlocked for every run from now on: ${unlockLabel(u)}. Browsers forget things: export a backup from the title screen or Help.`);
    },
  });
  game.events.onAny((e) => {
    if (e.type === 'RunStarted') {
      runEnd.value = null;
      freshUnlocks.value = [];
    } else if (e.type === 'RunSummary') {
      runEnd.value = { outcome: e.outcome, fame: e.fame, parts: e.parts, estate: e.estate, memorial: e.memorial };
    }
  });
  game.events.onAny((e) => {
    // Mobs shuffling about out of combat are drawn by the map; the HUD need not redraw for each step.
    if (e.type === 'ActorMoved' && game.state.mode === 'explore' && !game.state.party.members.includes(e.actorId)) return;
    gameVersion.value++;
  });

  if (devEnabled) {
    (window as unknown as { crawl: { game: Game } }).crawl = { game };
  }

  attachAutosave(game, {
    save: (text) => write(AUTOSAVE_KEY, text),
    clear: () => void kvDelete(AUTOSAVE_KEY).catch(() => undefined),
  });

  appActions.value = {
    startRun: (kit, typedSeed) => {
      activePanel.value = null;
      game.dispatch({ type: 'NewRun', seed: typedSeed || randomSeed(), legacy: legacyFor(record, kit) });
      screen.value = 'game';
    },
    abandon: () => {
      kvDelete(AUTOSAVE_KEY).catch(() => undefined);
      activePanel.value = null;
      screen.value = 'title';
    },
    exportBackup: () => {
      void Promise.all([read(SETTINGS_KEY), read(AUTOSAVE_KEY)]).then(([storedNow, runNow]) => {
        const at = new Date().toISOString();
        const url = URL.createObjectURL(new Blob([makeBackup(record, storedNow ?? null, runNow ?? null, at)], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = backupFileName(at);
        link.click();
        URL.revokeObjectURL(url);
        record.sinceBackup = 0;
        keep();
      });
    },
    checkBackup: (text) => {
      const result = readBackup(text);
      return result.ok ? null : result.reason;
    },
    importBackup: async (text) => {
      const result = readBackup(text);
      if (!result.ok) return;
      const { backup } = result;
      // Written straight to storage, then loaded like any other start-up: one path, not two.
      await kvSet(PROFILE_KEY, JSON.stringify(backup.profile));
      if (backup.settings !== null) await kvSet(SETTINGS_KEY, backup.settings);
      else await kvDelete(SETTINGS_KEY);
      if (backup.run !== null) await kvSet(AUTOSAVE_KEY, backup.run);
      else await kvDelete(AUTOSAVE_KEY);
      location.replace(location.pathname + (params.has('dev') ? '?dev=1' : ''));
    },
  };

  render(<App game={game} devEnabled={devEnabled} />, document.getElementById('app')!);
  if (resumed) {
    game.load(resumed);
    const s = game.state;
    pushLog('system', `Picked up where you left off: ${leaderOf(s).name}, floor ${s.floor.depth}, ${s.floor.themeName}. Runs are saved on arriving at a floor, in safe rooms and at intermissions.`);
  } else if (askedSeed) {
    game.announce();
  } else {
    // Somebody arriving cold gets the front door. `?title` goes straight past it.
    screen.value = params.has('title') ? 'title' : 'splash';
  }
  // `?splash` shows the front door whatever else is going on, and PLAY NOW then carries on from there.
  if (params.has('splash') && screen.peek() !== 'splash') {
    splashNext.value = screen.peek() === 'title' ? 'title' : 'game';
    screen.value = 'splash';
  }
}

/** Something broke badly enough to stop the game. Say so plainly, and say what is and is not lost. */
function showCrash(error: unknown): void {
  if (document.getElementById('crash')) return;
  const box = document.createElement('div');
  box.id = 'crash';
  box.setAttribute('role', 'alert');
  box.style.cssText =
    'position:fixed;inset:0;z-index:99;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(7,9,11,0.94);color:#b9c7bd;font:13px/1.5 Consolas,Menlo,monospace';
  const inner = document.createElement('div');
  inner.style.cssText = 'max-width:640px;border:1px solid #5c1f18;padding:18px 22px;background:#0b0f0d';
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const lines = [
    'THE CRAWL HAS FALLEN OVER',
    'That is a bug, not a twist. Your lifetime record is untouched, and the run is saved as of the last floor arrival, safe room or intermission.',
    `Version ${APP_VERSION}. ${detail}`,
  ];
  lines.forEach((text, n) => {
    const p = document.createElement('p');
    p.textContent = text;
    if (n === 0) p.style.cssText = 'color:#ff5a48;letter-spacing:0.2em;margin-top:0';
    if (n === 2) p.style.cssText = 'color:#5f7166;word-break:break-word';
    inner.append(p);
  });
  const reload = document.createElement('button');
  reload.textContent = 'Reload and pick up from the last save';
  reload.style.cssText = 'font:inherit;color:#b9c7bd;background:#0e1512;border:1px solid #2c4436;padding:4px 12px;cursor:pointer';
  reload.onclick = () => location.reload();
  inner.append(reload);
  box.append(inner);
  document.body.append(box);
}

window.addEventListener('error', (e) => showCrash(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => showCrash(e.reason));

start().catch(showCrash);
