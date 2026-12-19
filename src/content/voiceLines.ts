import { ACHIEVEMENTS } from './achievements';
import { NARRATOR_LINES, type NarratorMoment } from './narratorLines';

/**
 * The lines BARKER has a recording for, or could have: the three announcements
 * of every achievement, and his commentary on the big moments of a run where
 * the line names nothing but the crawler. The generator (tools/voice.mjs) and
 * the game both read this, so they agree on what each recording is called.
 *
 * A recording cannot say the crawler's name, so wherever a line has one the
 * voice says "crawler" instead. The words on screen still use the name.
 */

export interface VoiceLine {
  /** The narrator's own key for the line, as carried by NarratorSpoke: `ach:<id>#<n>` or `<moment>#<n>`. */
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

/**
 * The moments worth his voice. The rest of his commentary comes too often to be read aloud,
 * and most of it names an enemy or an item, which a recording cannot.
 */
export const VOICED_MOMENTS: readonly NarratorMoment[] = [
  'runStart',
  'death',
  'runComplete',
  'bossReveal',
  'bossKill',
  'rebrand',
  'species',
  'class',
  'timerWarning',
  'liquidation',
  'intermission',
  'mutator',
  'themeRule',
  'sponsorSigned',
];

/** A recording can stand in for a line only if the crawler's name is the one thing it leaves out. */
function recordable(template: string): boolean {
  return [...template.matchAll(/\{(\w+)\}/g)].every((m) => m[1] === 'crawler');
}

export function voiceLines(): VoiceLine[] {
  return [...achievementLines(), ...commentaryLines()];
}

/**
 * Commentary talks about the crawler as often as to them, and "crawler" alone only works as a
 * form of address. So: addressed ("well done, {crawler}") or labelled ("{crawler}: also gone")
 * stays bare, a name standing as its own sentence becomes "this one", and the rest is "the crawler".
 */
function nameless(template: string): string {
  return template
    .replace(/(^|[.!?] )\{crawler\}(?=[.!?])/g, '$1this one')
    .replace(/, \{crawler\}|\{crawler\}(?=[,:])/g, (m) => m.replace('{crawler}', 'crawler'))
    .replace(/\{crawler\}/g, 'the crawler');
}

/** Keyed as the narrator keys them: by moment and by place in the whole library. The file name leaves the place out, so adding a line renames nothing. */
function commentaryLines(): VoiceLine[] {
  const out: VoiceLine[] = [];
  NARRATOR_LINES.forEach((line, n) => {
    if (!VOICED_MOMENTS.includes(line.moment) || !recordable(line.text)) return;
    const text = spokenText(nameless(line.text));
    out.push({ key: `${line.moment}#${n}`, file: `say/${line.moment}-${hashText(text)}.mp3`, text });
  });
  return out;
}

function achievementLines(): VoiceLine[] {
  return ACHIEVEMENTS.flatMap((a) =>
    a.lines.map((line, n) => {
      const text = spokenText(line);
      return { key: `ach:${a.id}#${n}`, file: `ach/${a.id}-${n}-${hashText(text)}.mp3`, text };
    }),
  );
}
