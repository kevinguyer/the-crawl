import { useEffect, useState } from 'preact/hooks';
import type { Game } from '../core/game';
import { APP_VERSION } from '../app/version';
import { cycle, GLYPHS, SCALES, settings, VOLUMES, type Settings } from './settings';
import { activePanel, appActions, paused } from './signals';
import { dismissTip, resetTips, stopTips, tipQueue, tipSide } from './tips';
import { BackupButtons } from './TitleScreen';
import { voiceClips } from './voice';

/**
 * Options, the pause menu and BARKER's tip card (docs/PRD.md sections 5.2 and 7).
 * Nothing in here changes the rules: it is all about how the game is shown.
 */

function Row({ label, value, hint, onClick }: { label: string; value: string; hint: string; onClick: () => void }) {
  return (
    <div class="opt-row">
      <button class="btn opt-btn" onClick={onClick} title={hint}>
        <span class="opt-label">{label}</span>
        <span class="opt-value">{value}</span>
      </button>
      <span class="dim small">{hint}</span>
    </div>
  );
}

/** Every option there is. `game` is absent on the title screen, where there is no run to abandon. */
export function OptionsBody({ game }: { game: Game | null }) {
  const value = settings.value;
  const [sure, setSure] = useState(false);
  const set = (patch: Partial<Settings>) => (settings.value = { ...value, ...patch });
  const live = !!game && (game.state.mode === 'explore' || game.state.mode === 'intermission' || game.state.mode === 'combat');
  const clips = voiceClips.value;
  return (
    <div class="opt-list">
      <h3>BARKER</h3>
      <Row
        label="Commentary"
        value={value.narrator === 'full' ? 'Everything' : 'Highlights only'}
        hint="Highlights keeps it to floors, achievements, bosses and deaths."
        onClick={() => set({ narrator: value.narrator === 'full' ? 'highlights' : 'full' })}
      />
      <Row
        label="Swearing"
        value={value.bleep ? 'Bleeped' : 'As written'}
        hint="Bleeped masks the rude words. The contempt stays."
        onClick={() => set({ bleep: !value.bleep })}
      />
      <Row
        label="Voice"
        value={clips === 0 ? 'No recordings' : value.bleep ? 'Off (bleeped)' : value.voice ? 'On' : 'Off'}
        hint={
          clips === 0
            ? 'This build has no recordings of BARKER, so he is text only.'
            : 'BARKER reads out new achievements. The recordings are not bleeped, so bleeping the swearing turns him off.'
        }
        onClick={() => set({ voice: !value.voice })}
      />
      <Row
        label="Voice volume"
        value={`${Math.round(value.volume * 100)}%`}
        hint="How loud he is."
        onClick={() => set({ volume: cycle(VOLUMES, value.volume as (typeof VOLUMES)[number]) })}
      />
      <Row
        label="First-run tips"
        value={value.tips ? 'On' : 'Off'}
        hint="BARKER explains the controls as they come up. Goes off by itself after your first run."
        onClick={() => {
          if (!value.tips) resetTips();
          else tipQueue.value = [];
          set({ tips: !value.tips });
        }}
      />
      <h3>DISPLAY</h3>
      <Row
        label="Text and panel size"
        value={`${Math.round(value.scale * 100)}%`}
        hint="Everything round the map: bars, panels, log and menus."
        onClick={() => set({ scale: cycle(SCALES, value.scale as (typeof SCALES)[number]) })}
      />
      <Row
        label="Map tile size"
        value={`${value.glyph} px`}
        hint="Bigger tiles are easier to read and show less of the floor."
        onClick={() => set({ glyph: cycle(GLYPHS, value.glyph as (typeof GLYPHS)[number]) })}
      />
      <Row
        label="Colours"
        value={value.palette === 'colorblind' ? 'Colour-blind' : 'Standard'}
        hint="Colour-blind tells danger from safety by orange and blue, not red and green. Shapes mark both either way."
        onClick={() => set({ palette: value.palette === 'colorblind' ? 'standard' : 'colorblind' })}
      />
      <Row
        label="Motion"
        value={value.motion === 'reduced' ? 'Reduced' : 'Full'}
        hint="Reduced stops the flashing, pulsing and typing-out."
        onClick={() => set({ motion: value.motion === 'reduced' ? 'full' : 'reduced' })}
      />
      <h3>THE RUN</h3>
      {game && (
        <div class="opt-row">
          <button
            class="btn opt-btn"
            disabled={!live}
            onClick={() => {
              if (!sure) return setSure(true);
              setSure(false);
              activePanel.value = null;
              paused.value = false;
              appActions.value?.abandon();
            }}
          >
            {sure ? 'Sure? This crawler is gone for good. Click again.' : 'Abandon this run'}
          </button>
          <span class="dim small">Back to the title screen. Nothing is scored and nothing is left behind.</span>
        </div>
      )}
      <div class="dim small">
        The run is saved in this browser when you arrive on a floor, walk into a safe room or reach an intermission. Close the tab and it
        picks up from the last of those.
      </div>
      {game && (
        <>
          <h3>BACKUP</h3>
          <div class="options">
            <BackupButtons />
            <button class="btn" onClick={() => ((paused.value = false), (activePanel.value = 'memorial'))}>
              Memorial Wall and unlocks
            </button>
          </div>
        </>
      )}
      <div class="dim small">The Crawl, version {APP_VERSION}. Nothing you do here leaves this computer.</div>
    </div>
  );
}

/**
 * Esc. The clock stops and the map goes away: a pause is for answering the
 * door, not for planning the next room.
 */
export function PauseMenu({ game }: { game: Game }) {
  const [options, setOptions] = useState(false);
  const on = paused.value;
  useEffect(() => {
    if (!on) setOptions(false);
  }, [on]);
  if (!on) return null;
  const s = game.state;
  return (
    <div class="pause" role="dialog" aria-modal="true" aria-label="Paused">
      <div class="pause-box">
        <div class="pause-title">PAUSED</div>
        <div class="dim">
          Floor {s.floor.depth}, {s.floor.themeName}. The clock is stopped and the map is put away. BARKER is telling the audience you have
          gone to cry.
        </div>
        <div class="pause-buttons">
          <button class="btn" autofocus onClick={() => (paused.value = false)}>
            <span class="key">Esc</span> Back to it
          </button>
          <button class={`btn${options ? ' active' : ''}`} onClick={() => setOptions(!options)}>
            Options
          </button>
          <button class="btn" onClick={() => ((paused.value = false), (activePanel.value = 'help'))}>
            <span class="key">?</span> Manual
          </button>
        </div>
        {options && <OptionsBody game={game} />}
      </div>
    </div>
  );
}

/** One tip at a time, over the top of the map. Enter or a click puts it away. */
export function TipCard() {
  const queue = tipQueue.value;
  const tip = queue[0];
  if (!tip || !settings.value.tips) return null;
  return (
    <div class={`tip tip-${tipSide.value}`} role="status" aria-live="polite">
      <div class="tip-head">
        <span class="log-speaker">BARKER</span>
        <span class="dim small">orientation{queue.length > 1 ? ` · ${queue.length - 1} more` : ''}</span>
      </div>
      <div class="tip-text">{tip.text}</div>
      <div class="tip-buttons">
        <button class="btn" onClick={dismissTip}>
          <span class="key">G</span> Got it
        </button>
        <button class="btn" onClick={stopTips} title="Turn them back on in Options">
          Stop telling me things
        </button>
      </div>
    </div>
  );
}
