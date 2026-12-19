import { ACHIEVEMENTS } from './achievements';
import { NARRATOR_LINES, type NarratorMoment } from './narratorLines';
import { THEMES } from './themes';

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
  /** The narrator's own key for the line, as carried by NarratorSpoke: `ach:<id>#<n>` `<moment>#<n>`, or `<moment>#<n>@<depth>` for a line that says the floor number. */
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
  'pollOpen',
  'pollGift',
  'pollNasty',
  'pollClock',
  'pollLeaned',
];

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

/** The floors a moment can happen on, for lines that say the number. The run is five floors and ends on the fifth. */
const DEPTHS: Partial<Record<NarratorMoment, readonly number[]>> = {
  runComplete: [5],
  intermission: [1, 2, 3, 4],
};

function blanksOf(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].filter((b) => b !== 'crawler');
}

/** The key a recording is found by: the narrator's key for the line, and the floor number if the line says it. */
export function voiceKey(line: string, depth?: number): string {
  return depth === undefined ? line : `${line}@${depth}`;
}

/**
 * Keyed as the narrator keys them: by moment and by place in the whole library. The file name
 * leaves the place out, so adding a line renames nothing.
 *
 * A line that names the floor's number has a recording for each floor it can be said on. A
 * floor-entry line written for one theme has that theme's name in it and nothing to choose.
 * Entry lines that would need every theme, or every theme on every floor, stay text.
 */
function commentaryLines(): VoiceLine[] {
  const out: VoiceLine[] = [];
  NARRATOR_LINES.forEach((line, n) => {
    const blanks = blanksOf(line.text);
    const base = `${line.moment}#${n}`;
    const add = (template: string, key: string, stem: string) => {
      const text = spokenText(nameless(template));
      out.push({ key, file: `say/${stem}-${hashText(text)}.mp3`, text });
    };
    if (line.moment === 'floorEnter') {
      const theme = THEMES.find((t) => line.tags.includes(t.id));
      if (!theme || !blanks.every((b) => b === 'theme' || b === 'depth')) return;
      const named = line.text.replace(/\{theme\}/g, theme.name);
      if (!blanks.includes('depth')) return add(named, base, `floorEnter-${theme.id}`);
      for (let d = theme.minDepth; d <= theme.maxDepth; d++) {
        add(named.replace(/\{depth\}/g, String(d)), voiceKey(base, d), `floorEnter-${theme.id}-${d}`);
      }
      return;
    }
    if (!VOICED_MOMENTS.includes(line.moment)) return;
    if (blanks.length === 0) return add(line.text, base, line.moment);
    if (blanks.length === 1 && blanks[0] === 'depth') {
      for (const d of DEPTHS[line.moment] ?? [1, 2, 3, 4, 5]) {
        add(line.text.replace(/\{depth\}/g, String(d)), voiceKey(base, d), `${line.moment}-${d}`);
      }
    }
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
