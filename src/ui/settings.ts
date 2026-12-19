import { signal } from '@preact/signals';

/** Player options. Stored in the browser; nothing here changes the rules of the game. */
export interface Settings {
  /** 'highlights' keeps BARKER to floors, achievements and deaths. */
  narrator: 'full' | 'highlights';
  /** Mask the swearing. */
  bleep: boolean;
  /** BARKER's tips for somebody who has not done this before. Turned off by the end of the first run. */
  tips: boolean;
  /** 'colorblind' keeps danger and safety apart by blue and orange rather than red and green. */
  palette: 'standard' | 'colorblind';
  /** Size of the text and everything round the map: 1 is as designed. */
  scale: number;
  /** Size of a map tile, in pixels. */
  glyph: number;
  /** 'reduced' stops the flashing, pulsing, drifting and typing-out. */
  motion: 'full' | 'reduced';
  /** BARKER reads his achievement announcements aloud, where the build has the recordings. */
  voice: boolean;
  /** How loud he is, 0 to 1. */
  volume: number;
}

export const SCALES = [0.9, 1, 1.15, 1.3, 1.5] as const;
export const GLYPHS = [14, 17, 20, 24, 28, 32] as const;
export const VOLUMES = [0.25, 0.5, 0.75, 1] as const;

/** The system's own "reduce motion" switch is respected until the player says otherwise. */
function systemMotion(): Settings['motion'] {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full';
  } catch {
    return 'full';
  }
}

export function defaultSettings(): Settings {
  return { narrator: 'full', bleep: false, tips: true, palette: 'standard', scale: 1, glyph: 20, motion: systemMotion(), voice: true, volume: 0.75 };
}

export const DEFAULT_SETTINGS: Settings = defaultSettings();
export const settings = signal<Settings>({ ...DEFAULT_SETTINGS });

const oneOf = <T extends number>(list: readonly T[], value: unknown, fallback: T): T =>
  typeof value === 'number' && (list as readonly number[]).includes(value) ? (value as T) : fallback;

export function parseSettings(text: string | undefined): Settings {
  const base = defaultSettings();
  if (!text) return base;
  try {
    const raw = JSON.parse(text) as Partial<Settings>;
    return {
      narrator: raw.narrator === 'highlights' ? 'highlights' : 'full',
      bleep: raw.bleep === true,
      tips: raw.tips !== false,
      palette: raw.palette === 'colorblind' ? 'colorblind' : 'standard',
      scale: oneOf(SCALES, raw.scale, 1),
      glyph: oneOf(GLYPHS, raw.glyph, 20),
      motion: raw.motion === 'reduced' || raw.motion === 'full' ? raw.motion : base.motion,
      voice: raw.voice !== false,
      volume: oneOf(VOLUMES, raw.volume, 0.75),
    };
  } catch {
    return base;
  }
}

/** The next value along in a list of choices, going round. */
export function cycle<T>(list: readonly T[], current: T): T {
  return list[(list.indexOf(current) + 1) % list.length]!;
}

const RUDE = /\b\w*(?:fuck|shit)\w*|\b(?:bitch|bastard|piss)(?:es|ed|ing|y|s)?\b|\b(?:dumb|bad|jack|smart)?ass(?:hole|holes|es)?\b|\barse(?:hole|holes|s)?\b|\bpricks?\b|\b(?:god)?damn(?:ed|it)?\b/gi;

/** A line as the player has asked to read it: bleeped if they turned that on. Reads the setting, so it follows it. */
export function voiced(text: string): string {
  return settings.value.bleep ? bleep(text) : text;
}

/** "f***ing". The first letter stays so the rhythm of the line survives. */
export function bleep(text: string): string {
  return text.replace(RUDE, (word) => word.charAt(0) + '*'.repeat(Math.max(2, word.length - 1)));
}
