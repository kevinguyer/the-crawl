/**
 * Names that are somebody's own: "The Registrar", "Bailiff Morrow". They take
 * no article, where an ordinary mob is "the Form Mite" or "a Form Mite".
 */
const PROPER = new Set<string>();

export function registerProperName(name: string): void {
  PROPER.add(name);
}

/** How something is named mid-sentence: "the Form Mite", but "Bailiff Morrow" and "the Registrar". */
export function theName(name: string): string {
  if (!PROPER.has(name)) return `the ${name}`;
  return name.startsWith('The ') ? `the ${name.slice(4)}` : name.startsWith('A ') ? `a ${name.slice(2)}` : name;
}

/** As a cause: "a Form Mite", but "Bailiff Morrow" and "the Registrar". */
export function aName(name: string): string {
  if (PROPER.has(name)) return theName(name);
  return /^[aeiou]/i.test(name) ? `an ${name}` : `a ${name}`;
}

/** At the start of a sentence. */
export function TheName(name: string): string {
  const text = theName(name);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
