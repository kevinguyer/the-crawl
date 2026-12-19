import { effect, signal } from '@preact/signals';
import type { Game } from '../core/game';
import { voiceKey } from '../content/voiceLines';
import { settings } from './settings';
import { banners } from './signals';

/**
 * BARKER's voice: recordings of his achievement announcements, played when he
 * makes one (docs/PRD.md section 6). The files are made ahead of time by
 * tools/voice.mjs and listed in public/voice/manifest.json; a build without
 * them is simply a build where he does not speak. Nothing here touches the
 * simulation, and a recording is only fetched when its line comes up.
 */

export interface VoiceManifest {
  /** Narrator line key (`ach:<id>#<n>`) to file name under voice/. */
  clips: Record<string, string>;
}

export interface VoicePlayer {
  /** Play one recording. Resolves when it ends, fails or is stopped. */
  play(url: string, volume: number): Promise<void>;
  stop(): void;
}

/** How many recordings this build has. 0 until the manifest is in, and for ever if there is none. */
export const voiceClips = signal(0);
/** The words of the line being read out, so its banner can stay up until he has finished. */
export const speaking = signal<string | null>(null);

const VOICE_DIR = 'voice/';
/** Announcements waiting behind the one being read. More than this and the oldest are dropped. */
const QUEUE_MAX = 3;

export async function fetchManifest(): Promise<VoiceManifest | null> {
  try {
    const res = await fetch(`${VOICE_DIR}manifest.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    const raw = (await res.json()) as Partial<VoiceManifest>;
    return raw && typeof raw.clips === 'object' && raw.clips ? { clips: raw.clips } : null;
  } catch {
    return null;
  }
}

function audioPlayer(): VoicePlayer {
  let current: HTMLAudioElement | null = null;
  let finish: (() => void) | null = null;
  return {
    play(url, volume) {
      return new Promise<void>((resolve) => {
        const audio = new Audio(url);
        audio.volume = volume;
        current = audio;
        finish = () => {
          if (current === audio) current = null;
          finish = null;
          resolve();
        };
        audio.addEventListener('ended', () => finish?.());
        audio.addEventListener('error', () => finish?.());
        // A browser that has not been clicked on yet refuses to play. Then he says nothing, and nothing breaks.
        audio.play().catch(() => finish?.());
      });
    },
    stop() {
      if (current) {
        current.pause();
        current = null;
      }
      finish?.();
    },
  };
}

export function attachVoice(game: Game, opts: { load?: () => Promise<VoiceManifest | null>; player?: VoicePlayer } = {}): () => void {
  const player = opts.player ?? audioPlayer();
  let manifest: VoiceManifest | null = null;
  const loaded = (opts.load ?? fetchManifest)().then((m) => {
    manifest = m;
    voiceClips.value = m ? Object.keys(m.clips).length : 0;
  });
  const queue: { url: string; text: string }[] = [];
  let busy = false;
  // Bumped whenever everything is thrown away, so a recording that was already on its way knows to stay quiet.
  let epoch = 0;

  const pump = async () => {
    if (busy) return;
    busy = true;
    const mine = epoch;
    while (queue.length > 0 && mine === epoch) {
      const next = queue.shift()!;
      speaking.value = next.text;
      // What he is saying goes to the front of the banners, so the words on screen are the ones being read.
      const up = banners.peek();
      const at = up.findIndex((b) => b.text === next.text);
      if (at > 0) banners.value = [up[at]!, ...up.slice(0, at), ...up.slice(at + 1)];
      await player.play(next.url, settings.peek().volume);
    }
    if (mine === epoch) speaking.value = null;
    busy = false;
  };

  const silence = () => {
    epoch++;
    queue.length = 0;
    speaking.value = null;
    busy = false;
    player.stop();
  };

  const off = game.events.onAny((e) => {
    if (e.type === 'RunStarted' || e.type === 'StateLoaded') {
      silence();
      return;
    }
    if (e.type !== 'NarratorSpoke' || !e.line) return;
    const key = e.line;
    const onFloor = e.depth === undefined ? undefined : voiceKey(key, e.depth);
    const text = e.text;
    void loaded.then(() => {
      const s = settings.peek();
      // The recordings say what was written, so a player who asked for bleeps gets the text only.
      if (!s.voice || s.bleep) return;
      const file = (onFloor && manifest?.clips[onFloor]) || manifest?.clips[key];
      if (!file) return;
      queue.push({ url: VOICE_DIR + file, text });
      while (queue.length > QUEUE_MAX) queue.shift();
      void pump();
    });
  });

  // Turned off, or bleeps turned on, in the middle of a sentence: he stops.
  const stopWatch = effect(() => {
    const s = settings.value;
    if (!s.voice || s.bleep) silence();
  });

  return () => {
    off();
    stopWatch();
    silence();
  };
}
