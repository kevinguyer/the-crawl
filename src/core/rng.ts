/**
 * Seeded random numbers. All game randomness goes through here so that a run
 * seed reproduces the same floors, loot and offers.
 *
 * The generator state is a plain 4-number array, so it lives inside GameState
 * and is saved and restored with it. Each system draws from its own named
 * stream, so one system's rolls never shift another's.
 */

export type RngState = [number, number, number, number];

/** Named streams kept in GameState.rng. */
export const RNG_STREAMS = ['mapgen', 'loot', 'combat', 'ai', 'narrator', 'misc', 'show'] as const;
export type RngStream = (typeof RNG_STREAMS)[number];

/** 128-bit string hash (cyrb128), used to turn a seed string into generator state. */
function hash128(str: string): RngState {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Advance the generator (sfc32) and return an unsigned 32-bit integer. */
function nextU32(s: RngState): number {
  let [a, b, c, d] = s;
  const t = (((a + b) | 0) + d) | 0;
  d = (d + 1) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  c = (c + t) | 0;
  s[0] = a;
  s[1] = b;
  s[2] = c;
  s[3] = d;
  return t >>> 0;
}

/** Build the starting state for one stream of one seed. */
export function seedState(seed: string, stream: string): RngState {
  const state = hash128(`${seed}\u001f${stream}`);
  for (let i = 0; i < 15; i++) nextU32(state);
  return state;
}

/** Convenience wrapper around a state array. Mutates the array it is given. */
export class Rng {
  constructor(readonly state: RngState) {}

  static fromSeed(seed: string, stream: string): Rng {
    return new Rng(seedState(seed, stream));
  }

  u32(): number {
    return nextU32(this.state);
  }

  /** Float in [0, 1). */
  float(): number {
    return nextU32(this.state) / 4294967296;
  }

  /** Integer in [min, max], both inclusive. */
  int(min: number, max: number): number {
    if (max < min) throw new Error(`Rng.int: max ${max} < min ${min}`);
    return min + Math.floor(this.float() * (max - min + 1));
  }

  chance(probability: number): boolean {
    return this.float() < probability;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick: empty list');
    return items[Math.floor(this.float() * items.length)]!;
  }

  /** Pick by weight. Items with weight <= 0 are never chosen. */
  weighted<T>(items: readonly T[], weightOf: (item: T) => number): T {
    let total = 0;
    for (const item of items) total += Math.max(0, weightOf(item));
    if (total <= 0) throw new Error('Rng.weighted: no positive weights');
    let roll = this.float() * total;
    for (const item of items) {
      const w = Math.max(0, weightOf(item));
      if (w <= 0) continue;
      if (roll < w) return item;
      roll -= w;
    }
    return items[items.length - 1]!;
  }

  /** Fisher-Yates shuffle, in place. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.float() * (i + 1));
      const tmp = items[i]!;
      items[i] = items[j]!;
      items[j] = tmp;
    }
    return items;
  }
}
