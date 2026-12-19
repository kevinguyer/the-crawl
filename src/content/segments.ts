/**
 * Segments (docs/PRD.md section 5.19): the one set piece the producers run on every floor. Each
 * is a stretch of floor time with its own rule. All of it is original to The Crawl.
 */
export interface SegmentDef {
  id: string;
  name: string;
  /** How long it runs, in seconds of floor time. */
  seconds: number;
  /** What it is, for the tracker and the log. `{n}` is its number at this depth. */
  pitch: string;
}

export const SEGMENTS: SegmentDef[] = [
  { id: 'flash_sale', name: 'Flash Sale', seconds: 75, pitch: 'Every shop on the floor is 40% off until this runs out. The timer stops while you are in a safe room.' },
  { id: 'bounty', name: 'Bounty', seconds: 120, pitch: 'One of the locals has a price on its head. Kill it in time for a box and {n} credits.' },
  { id: 'sweeps', name: 'Sweeps Minute', seconds: 60, pitch: 'Every kill pays {n} credits and puts 5 seconds back on the clock.' },
  { id: 'airdrop', name: 'Airdrop', seconds: 100, pitch: 'A crate has landed somewhere on the floor. Stand on it before it is taken away.' },
  { id: 'night_special', name: 'The Night Special', seconds: 45, pitch: 'Lights out: you see three tiles. Every kill in the dark is worth a lot more to the audience.' },
];

const BY_ID = new Map(SEGMENTS.map((s) => [s.id, s]));

export function segmentDef(id: string | undefined | null): SegmentDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
