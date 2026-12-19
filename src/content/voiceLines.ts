import { ACHIEVEMENTS } from './achievements';

/**
 * The lines BARKER has a recording for, or could have: at present, the three
 * announcements of every achievement. The generator (tools/voice.mjs) and the
 * game both read this, so they agree on what each recording is called.
 *
 * A recording cannot say the crawler's name, so wherever a line has one the
 * voice says "crawler" instead. The words on screen still use the name.
 */

export interface VoiceLine {
  /** The narrator's own key for the line, as carried by NarratorSpoke: `ach:<id>#<n>`. */
  key: string;
  /** Where the recording lives under public/voice/. The name changes when the words do. */
  file: string;
  /** What is actually said. */
  text: string;
}

/** A line as it is read out: no blanks left in it. */
export function spokenText(template: string): string {
  return template
    .replace(/\{crawler\}/g, 'crawler')
    .replace(/\{\w+\}/g, '')
    .replace(/(^|[.!?]\s+)([a-z])/g, (_m, lead: string, ch: string) => lead + ch.toUpperCase())
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Eight hex digits of FNV-1a: enough to tell one wording of a line from the next. */
export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function voiceLines(): VoiceLine[] {
  return ACHIEVEMENTS.flatMap((a) =>
    a.lines.map((line, n) => {
      const text = spokenText(line);
      return { key: `ach:${a.id}#${n}`, file: `ach/${a.id}-${n}-${hashText(text)}.mp3`, text };
    }),
  );
}
