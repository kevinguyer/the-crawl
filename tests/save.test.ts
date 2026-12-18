import { describe, expect, it } from 'vitest';
import { Game, TICK_MS } from '../src/core/game';
import { deserialize, SAVE_VERSION, serialize } from '../src/core/save';
import { attachNarrator } from '../src/systems/narrator';

function play(game: Game, steps: number): void {
  const id = game.state.party.leader;
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]] as const;
  for (let i = 0; i < steps; i++) {
    const [dx, dy] = dirs[i % dirs.length]!;
    game.dispatch({ type: 'SetMoveIntent', actorId: id, dx, dy });
    for (let t = 0; t < 400; t += TICK_MS) game.tick(TICK_MS);
  }
}

describe('save', () => {
  it('round-trips the full state, including the tile array', () => {
    const game = Game.newRun('roundtrip');
    play(game, 6);
    const restored = deserialize(serialize(game.state));
    expect(restored.floor.tiles).toBeInstanceOf(Uint8Array);
    expect(restored.floor.explored).toBeInstanceOf(Uint8Array);
    expect(restored.floor.collapseDist).toBeInstanceOf(Uint16Array);
    expect(Array.from(restored.floor.collapseDist)).toEqual(Array.from(game.state.floor.collapseDist));
    expect(restored).toEqual(game.state);
    expect(restored.version).toBe(SAVE_VERSION);
  });

  it('a loaded game plays on exactly like the original', () => {
    const original = Game.newRun('continue');
    attachNarrator(original);
    original.announce();
    play(original, 5);

    const copy = new Game(deserialize(serialize(original.state)));
    attachNarrator(copy);

    for (const g of [original, copy]) {
      play(g, 8);
      g.dispatch({ type: 'DevGotoFloor', depth: 3 });
      play(g, 4);
    }
    expect(serialize(copy.state)).toBe(serialize(original.state));
  });

  it('rejects things that are not saves', () => {
    expect(() => deserialize('not json')).toThrow(/not valid JSON/);
    expect(() => deserialize('{"hello":1}')).toThrow(/Not a save file/);
    expect(() => deserialize('null')).toThrow(/Not a save file/);
  });

  it('rejects a save from a newer version of the game', () => {
    const text = serialize(Game.newRun('future').state).replace(
      `"version":${SAVE_VERSION}`,
      `"version":${SAVE_VERSION + 5}`,
    );
    expect(() => deserialize(text)).toThrow(/newer version/);
  });

  it('runs migrations in order up to the current version', () => {
    const old = JSON.stringify({
      format: 'the-crawl-save',
      version: 1,
      state: { version: 1, name: 'old' },
    });
    const migrated = deserialize(
      old,
      {
        1: (s) => ({ ...s, addedInV2: true }),
        2: (s) => ({ ...s, addedInV3: s.addedInV2 === true }),
      },
      3,
    ) as unknown as Record<string, unknown>;
    expect(migrated).toEqual({ version: 3, name: 'old', addedInV2: true, addedInV3: true });
  });

  it('refuses saves from the M0 prototype with a clear message', () => {
    const old = JSON.stringify({ format: 'the-crawl-save', version: 1, state: {} });
    expect(() => deserialize(old)).toThrow(/M0 prototype/);
  });

  it('fails clearly when a migration is missing', () => {
    const old = JSON.stringify({ format: 'the-crawl-save', version: 1, state: {} });
    expect(() => deserialize(old, {}, 2)).toThrow(/No migration from save version 1/);
  });
});
