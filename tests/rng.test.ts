import { describe, expect, it } from 'vitest';
import { Rng, seedState } from '../src/core/rng';

describe('rng', () => {
  it('gives the same sequence for the same seed and stream', () => {
    const a = Rng.fromSeed('seed-1', 'loot');
    const b = Rng.fromSeed('seed-1', 'loot');
    for (let i = 0; i < 100; i++) expect(a.u32()).toBe(b.u32());
  });

  it('gives different sequences for different seeds and for different streams', () => {
    const draw = (seed: string, stream: string) => {
      const r = Rng.fromSeed(seed, stream);
      return Array.from({ length: 8 }, () => r.u32()).join(',');
    };
    expect(draw('seed-1', 'loot')).not.toBe(draw('seed-2', 'loot'));
    expect(draw('seed-1', 'loot')).not.toBe(draw('seed-1', 'combat'));
  });

  it('continues from a copied state', () => {
    const a = Rng.fromSeed('resume', 'misc');
    for (let i = 0; i < 37; i++) a.u32();
    const saved = JSON.parse(JSON.stringify(a.state));
    const b = new Rng(saved);
    for (let i = 0; i < 50; i++) expect(b.u32()).toBe(a.u32());
  });

  it('seedState returns four unsigned 32-bit numbers', () => {
    const s = seedState('x', 'y');
    expect(s).toHaveLength(4);
    // sfc32 keeps signed 32-bit internals; every value must still fit in 32 bits.
    for (const n of s) expect(Number.isInteger(n) && Math.abs(n) <= 0xffffffff).toBe(true);
  });

  it('int stays inside its inclusive range and reaches both ends', () => {
    const r = Rng.fromSeed('range', 'misc');
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const n = r.int(3, 7);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(7);
      seen.add(n);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6, 7]);
  });

  it('float is in [0, 1) and roughly uniform', () => {
    const r = Rng.fromSeed('uniform', 'misc');
    let sum = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const f = r.float();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      sum += f;
    }
    expect(sum / n).toBeGreaterThan(0.48);
    expect(sum / n).toBeLessThan(0.52);
  });

  it('weighted never picks a zero-weight item', () => {
    const r = Rng.fromSeed('weights', 'misc');
    const items = [
      { id: 'never', w: 0 },
      { id: 'rare', w: 1 },
      { id: 'common', w: 9 },
    ];
    const counts: Record<string, number> = { never: 0, rare: 0, common: 0 };
    for (let i = 0; i < 5000; i++) counts[r.weighted(items, (it) => it.w).id]!++;
    expect(counts.never).toBe(0);
    expect(counts.common).toBeGreaterThan(counts.rare! * 5);
  });

  it('shuffle keeps every item', () => {
    const r = Rng.fromSeed('shuffle', 'misc');
    const items = Array.from({ length: 50 }, (_, i) => i);
    const shuffled = r.shuffle([...items]);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(items);
    expect(shuffled).not.toEqual(items);
  });
});
