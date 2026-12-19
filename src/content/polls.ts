/**
 * The phone-in (docs/PRD.md section 5.18): what the audience can vote to do to a crawler in the
 * middle of a floor. Every vote offers one of each kind. All of it is original to The Crawl.
 */
export type PollKind = 'gift' | 'nasty' | 'clock';

export interface PollChoiceDef {
  id: string;
  kind: PollKind;
  /** On the ballot. */
  name: string;
  /** What it does, in a line, with `{n}` for its number at this depth. */
  pitch: string;
}

export const POLL_CHOICES: PollChoiceDef[] = [
  { id: 'crate', kind: 'gift', name: 'Send a crate', pitch: 'A Fan Box, dropped straight into your arms.' },
  { id: 'medic', kind: 'gift', name: 'Patch them up', pitch: 'Half your hit points back, and whatever is wrong with you cured.' },
  { id: 'tips', kind: 'gift', name: 'Pass the hat', pitch: '{n} credits from the cheap seats.' },
  { id: 'overtime', kind: 'gift', name: 'Give them a minute', pitch: '{n} seconds added to the clock.' },
  { id: 'ambush', kind: 'nasty', name: 'Send something in', pitch: '{n} of the locals, dropped in right next to you.' },
  { id: 'blackout', kind: 'nasty', name: 'Kill the lights', pitch: 'You see three tiles and no further, for {n} seconds.' },
  { id: 'audit', kind: 'nasty', name: 'Audit them', pitch: 'A fifth of your credits, gone to the house.' },
  { id: 'dinner_bell', kind: 'nasty', name: 'Ring the dinner bell', pitch: 'Everything asleep or standing guard on this floor gets up and goes looking.' },
  { id: 'rush', kind: 'clock', name: 'Hurry them up', pitch: '{n} seconds off the clock.' },
  { id: 'fast_forward', kind: 'clock', name: 'Skip to the good bit', pitch: '{n} seconds off the clock. They throw in some credits for the inconvenience.' },
];

const BY_ID = new Map(POLL_CHOICES.map((c) => [c.id, c]));

export function pollChoice(id: string | undefined | null): PollChoiceDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}

export const POLL_KIND_NAMES: Record<PollKind, string> = { gift: 'KIND', nasty: 'CRUEL', clock: 'THE CLOCK' };
