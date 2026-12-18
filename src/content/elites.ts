/**
 * Elite affixes (docs/PRD.md section 5.12). From floor 2, now and then an
 * ordinary mob turns up with one of these: the same creature with one rule
 * changed. The numbers are applied in sim/elites.ts; the rules that need a
 * hook in the fight are read where they bite (sim/combat.ts).
 */
export interface EliteDef {
  id: string;
  /** Goes in front of the mob's name. */
  name: string;
  /** Tint for the glyph's background ring. */
  color: string;
  /** What is different about it, for the inspect card. */
  text: string;
  hp?: number;
  damage?: number;
  armor?: number;
  ap?: number;
}

export const ELITES: EliteDef[] = [
  { id: 'sponsored', name: 'Sponsored', color: '#ffd24a', text: 'Better funded: a quarter more hit points and damage. Drops a Crawler Box.', hp: 1.25, damage: 1.25 },
  { id: 'understudy', name: 'Understudy', color: '#b7bdb9', text: 'Learns the part: once you hit it, it hits back with your own weapon.' },
  { id: 'volatile', name: 'Volatile', color: '#ff6a3c', text: 'Explodes when it dies, and hurts everything next to it.' },
  { id: 'shielded', name: 'Shielded', color: '#6fd0ff', text: 'The first hit on it each round does nothing.' },
  { id: 'camera_shy', name: 'Camera-Shy', color: '#8a7fb8', text: 'Cannot be seen until it is two tiles away, and is hard to hit from farther off than that.' },
  { id: 'overtime', name: 'Overtime', color: '#e7b53c', text: 'On time and a half: two more action points every turn.', ap: 2 },
  { id: 'tenured', name: 'Tenured', color: '#c9a86a', text: 'Cannot be got rid of: over half as many hit points again, and thicker skin.', hp: 1.6, armor: 1 },
  { id: 'method', name: 'Method', color: '#7bd15a', text: 'Stays in character: gets a twelfth of its hit points back at the start of every turn.' },
];

const BY_ID = new Map(ELITES.map((e) => [e.id, e]));

export function eliteDef(id: string | undefined): EliteDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}
