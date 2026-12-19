import { companionDef } from '../content/companions';
import { itemDef } from '../content/items';
import type { Game } from '../core/game';
import { leaderOf } from '../core/types';
import { chebyshev } from '../sim/actors';
import { BOND_DAMAGE, BOND_HP, companionActor, companionOf, nextPetBox, STRAY_FROM_DEPTH } from '../sim/companion';
import { Card, ItemName } from './InventoryPanel';
import { activePanel, gameVersion, strayMet } from './signals';

const count = (n: number) => n.toLocaleString('en-US');

/** The companion: how it is doing, what it wears, and what its fans think. Or, before there is one, the stray in front of you. */
export function CompanionBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const c = companionOf(s);
  const me = leaderOf(s);

  if (!c) {
    const stray = strayMet.value ? s.actors[strayMet.value] : undefined;
    const def = companionDef(stray?.companion);
    if (!stray || !def || stray.faction !== 'neutral') {
      return (
        <p class="dim">
          Nothing follows you about yet. From floor {STRAY_FROM_DEPTH} there is a stray somewhere not far from where you come in. Walk into it to take it
          on. It fights beside you without being told, and the audience will like it more than they like you.
        </p>
      );
    }
    const near = chebyshev(stray.pos, me.pos) <= 1 && s.mode === 'explore';
    return (
      <div class="rival">
        <div class="rival-head">
          <span class="rival-glyph" style={{ color: def.color }}>
            {def.glyph}
          </span>
          <div>
            <div class="rival-name" style={{ color: def.color }}>
              A stray: {def.kind}
            </div>
            <div class="dim small">
              HP {stray.hpMax} · {def.attack.name} {stray.attacks[0]?.damage[0]}-{stray.attacks[0]?.damage[1]}
              {def.attack.range > 1 ? ` at ${def.attack.range} tiles` : ''}
            </div>
          </div>
        </div>
        <p class="dim">{def.blurb}</p>
        <div class="info-good">{def.trick}</div>
        <p class="dim small">
          A companion follows you, takes its own turns in a fight and draws some of the attention. If it goes down it is out until you rest in a safe
          room or reach the next floor: it is never lost. Its fans send boxes of their own, and every one makes it tougher. You only get one.
        </p>
        <div class="inv-actions">
          <button
            class="btn"
            disabled={!near}
            onClick={() => {
              game.dispatch({ type: 'AdoptStray', actorId: stray.id });
              activePanel.value = null;
            }}
          >
            Take it with you
          </button>
          <button class="btn" onClick={() => (activePanel.value = null)}>
            <span class="key">Esc</span> Leave it
          </button>
        </div>
      </div>
    );
  }

  const def = companionDef(c.defId)!;
  const a = companionActor(s);
  const attack = a?.attacks[0];
  const necklaces = me.inventory.filter((it) => {
    const d = itemDef(it.defId);
    return d.kind === 'amulet' && !d.bound && !d.sig && !it.unidentified;
  });
  const can = s.mode === 'explore' && !c.down;
  return (
    <div class="rival">
      <div class="rival-head">
        <span class="rival-glyph" style={{ color: def.color }}>
          {def.glyph}
        </span>
        <div>
          <div class="rival-name" style={{ color: def.color }}>
            {c.name}
          </div>
          <div class="dim small">
            {def.kind} · {c.kills} kill{c.kills === 1 ? '' : 's'} · bond {c.bond}
          </div>
        </div>
      </div>
      <p class="dim">{def.blurb}</p>
      {c.down || !a ? (
        <div class="info-bad">Out cold. A rest in a safe room brings it round, and so does the next floor.</div>
      ) : (
        <div class="info-good">
          HP {a.hp}/{a.hpMax} · armour {a.armor} · dodge {a.dodge}% · {a.apMax} AP
          {attack ? ` · ${attack.name} ${attack.damage[0]}-${attack.damage[1]}${attack.range > 1 ? ` at ${attack.range} tiles` : ''}, ${attack.accuracy}% to hit` : ''}
        </div>
      )}
      <p>{def.trick}</p>
      <h3>ITS FANS</h3>
      <p>
        {count(c.fans)} fans. Next box from {c.name}'s fan club at {count(nextPetBox(c.boxes))} ({c.boxes} sent).
        <br />
        <span class="dim small">
          It wins fans with kills of its own, and a few for being there for yours. Every box makes it {Math.round(BOND_HP * 100)}% tougher and adds{' '}
          {BOND_DAMAGE} to its damage. It loses a tenth of them when it goes down.
        </span>
      </p>
      <h3>ROUND ITS NECK</h3>
      {c.collar ? (
        <div class="inv-cols">
          <div class="inv-col">
            <Card item={c.collar} />
          </div>
          <div class="inv-col">
            <button class="btn" disabled={!can} onClick={() => game.dispatch({ type: 'CompanionCollar', uid: null })}>
              Take it off
            </button>
          </div>
        </div>
      ) : (
        <p class="dim">Nothing. It will wear any plain necklace from your bag, and gets what the necklace gives.</p>
      )}
      {necklaces.map((it) => (
        <div key={it.uid} class="loot-line">
          <span class="loot-name">
            <ItemName item={it} />
          </span>
          <button class="btn small" disabled={!can} onClick={() => game.dispatch({ type: 'CompanionCollar', uid: it.uid })}>
            {c.collar ? 'Swap for this' : 'Put it on'}
          </button>
        </div>
      ))}
    </div>
  );
}
