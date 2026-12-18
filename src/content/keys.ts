/**
 * Door keys. Each has a colour and a shape, so a lock and its key can be
 * matched without relying on colour alone.
 */
export interface KeyDef {
  id: string;
  name: string;
  color: string;
  glyph: string;
}

export const KEYS: KeyDef[] = [
  { id: 'red', name: 'red keycard', color: '#ff5a48', glyph: '♦' },
  { id: 'blue', name: 'blue keycard', color: '#5aa2ff', glyph: '♠' },
  { id: 'green', name: 'green keycard', color: '#63e889', glyph: '♣' },
  { id: 'yellow', name: 'yellow keycard', color: '#ffd84a', glyph: '♥' },
];

const BY_ID = new Map(KEYS.map((k) => [k.id, k]));

export function keyDef(id: string | undefined): KeyDef {
  return (id && BY_ID.get(id)) || { id: id ?? 'unknown', name: 'unknown key', color: '#b9c7bd', glyph: '?' };
}
