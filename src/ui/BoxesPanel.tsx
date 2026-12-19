import { useEffect, useState } from 'preact/hooks';
import { ACHIEVEMENTS } from '../content/achievements';
import { BOX_SOURCES } from '../content/boxes';
import { itemDef, KIND_NAMES, TIER_COLORS, TIER_NAMES } from '../content/items';
import type { Game } from '../core/game';
import { leaderOf, type Actor, type ItemInstance } from '../core/types';
import { scrapValue } from '../sim/crafting';
import { slotFor } from '../sim/gear';
import { sellPrice } from '../sim/services';
import { bagSize } from '../sim/traits';
import { Card, ItemName } from './InventoryPanel';
import { boxReveals, gameVersion, profile } from './signals';

/**
 * One thing out of a box, wherever it has ended up, and what can be done with it from here: take it off
 * the pile, put it on, sell it or scrap it. Click the name to read the item (and what it would replace).
 */
function LootRow({ game, a, shown, open, toggle }: { game: Game; a: Actor; shown: ItemInstance; open: boolean; toggle: () => void }) {
  const s = game.state;
  const piled = (s.party.pile ?? []).find((it) => it.uid === shown.uid);
  const bagged = a.inventory.find((it) => it.uid === shown.uid);
  const item = piled ?? bagged;
  const def = itemDef(shown.defId);
  const worn = Object.values(a.equipment).some((it) => it?.uid === shown.uid);
  // A consumable that topped up a stack is in the bag, but no longer as a thing of its own.
  const merged = !item && !worn && def.kind === 'consumable' && a.inventory.some((it) => it.defId === shown.defId);
  const slot = item && !item.unidentified ? slotFor(a, item) : null;
  const replaces = slot ? a.equipment[slot] : undefined;
  const can = !!item && s.mode === 'explore' && (!!piled || s.inSafeRoom) && !def.bound;
  const act = (type: 'PileTake' | 'LootSell' | 'LootScrap' | 'EquipItem') => (e: Event) => {
    e.stopPropagation();
    if (item) game.dispatch({ type, actorId: a.id, uid: item.uid });
  };
  return (
    <div class={`loot-row${open ? ' open' : ''}${item || worn || merged ? '' : ' gone'}`}>
      <div class="loot-line" onClick={toggle}>
        <span class={`loot-where ${piled ? 'bad' : 'dim'}`}>{piled ? 'PILE' : worn ? 'worn' : bagged || merged ? 'bag' : 'gone'}</span>
        <span class="loot-name">
          <ItemName item={item ?? shown} /> <span class="dim small">{KIND_NAMES[def.kind]}</span>
        </span>
        {item && (
          <span class="loot-actions">
            {piled && (
              <button class="btn small" disabled={a.inventory.length >= bagSize(a) && def.kind !== 'consumable'} onClick={act('PileTake')}>
                Take
              </button>
            )}
            {bagged && slot && s.mode === 'explore' && (
              <button class="btn small" onClick={act('EquipItem')}>
                Wear
              </button>
            )}
            <button class="btn small" disabled={!can} onClick={act('LootSell')}>
              Sell {sellPrice(item, a)} cr
            </button>
            <button class="btn small" disabled={!can} onClick={act('LootScrap')}>
              Scrap {scrapValue(a, item)}
            </button>
          </span>
        )}
      </div>
      {open && (
        <div class="loot-cards">
          <Card item={item ?? shown} />
          {replaces && replaces.uid !== shown.uid && <Card item={replaces} title="Wearing now" />}
        </div>
      )}
    </div>
  );
}

/** The box queue, what came out of the last few, and the pile of what did not fit (docs/PRD.md section 5.9). */
export function BoxesBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const boxes = s.party.boxes;
  const reveals = boxReveals.value;
  const a = leaderOf(s);
  const pile = s.party.pile ?? [];
  const [open, setOpen] = useState<number | null>(null);
  const row = (it: ItemInstance) => <LootRow key={it.uid} game={game} a={a} shown={it} open={open === it.uid} toggle={() => setOpen(open === it.uid ? null : it.uid)} />;
  // An Estate Box is the one kind that opens anywhere.
  const estate = boxes.some((b) => b.source === 'estate');
  const canOpen = (s.inSafeRoom || estate) && s.mode === 'explore' && boxes.length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
      e.preventDefault();
      game.dispatch({ type: e.shiftKey ? 'OpenAllBoxes' : 'OpenBox' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  return (
    <div class="boxes">
      <div class={s.inSafeRoom || estate ? 'info-good' : 'info-warn'}>
        {boxes.length === 0
          ? 'No unopened boxes. Achievements pay out in boxes.'
          : s.inSafeRoom
            ? `You are in a safe room. ${boxes.length} box${boxes.length === 1 ? '' : 'es'} to open.`
            : estate
              ? `The Estate Box opens anywhere: press Enter.${boxes.length > 1 ? ' The rest wait for a safe room.' : ''}`
              : `${boxes.length} unopened box${boxes.length === 1 ? '' : 'es'}. They only open in a safe room, and they are lost if you die.`}
      </div>
      <div class="inv-actions">
        <button class="btn" disabled={!canOpen} onClick={() => game.dispatch({ type: 'OpenBox' })}>
          <span class="key">Enter</span> Open next
        </button>
        <button class="btn" disabled={!canOpen} onClick={() => game.dispatch({ type: 'OpenAllBoxes' })}>
          <span class="key">Shift+Enter</span> Open all
        </button>
        <span class="loot-tally">
          <span class={a.inventory.length >= bagSize(a) ? 'bad' : ''}>
            BAG {a.inventory.length}/{bagSize(a)}
          </span>
          <span class="credits">CREDITS {s.party.credits}</span>
          <span>SCRAP {s.party.scrap}</span>
        </span>
      </div>
      {pile.length > 0 && (
        <div class="loot-pile">
          <h3>
            DID NOT FIT: {pile.length} ON THE PILE
            <button class="btn small" disabled={s.mode !== 'explore'} onClick={() => game.dispatch({ type: 'SellPile' })}>
              Sell the lot ({pile.reduce((n, it) => n + (itemDef(it.defId).bound ? 0 : sellPrice(it, a)), 0)} cr)
            </button>
          </h3>
          <div class="dim small">Held for you, not lost. Take, sell or scrap each one. Anything still here when you leave the floor is sold for you.</div>
          {pile.map(row)}
        </div>
      )}
      {boxes.length > 0 && (
        <div class="box-queue">
          {boxes.map((box, n) => (
            <div key={box.id} class="box-row">
              <span class="box-chip" style={{ color: TIER_COLORS[box.tier], borderColor: TIER_COLORS[box.tier] }}>
                {TIER_NAMES[box.tier].toUpperCase()}
              </span>
              <span>
                {BOX_SOURCES[box.source].name}: {box.reason}
              </span>
              <span class="dim small">
                floor {box.depth}
                {n === 0 ? ' · next' : ''}
              </span>
            </div>
          ))}
        </div>
      )}
      {reveals.length > 0 && <h3>JUST OPENED <span class="dim small">click a name to read it; sell and scrap work on anything here while you are in a safe room</span></h3>}
      {reveals.map((r) => (
        <div key={r.id} class="box-reveal" style={{ borderColor: TIER_COLORS[r.box.tier] }}>
          <div style={{ color: TIER_COLORS[r.box.tier] }}>
            {TIER_NAMES[r.box.tier]} {BOX_SOURCES[r.box.source].name.toLowerCase()} <span class="dim">for "{r.box.reason}"</span>
          </div>
          <div class="loot-list">
            {r.items.map(row)}
            {r.credits > 0 && <div class="credits">{r.credits} credits</div>}
          </div>
          {r.comment && <div class="item-flavour">BARKER: "{r.comment}"</div>}
        </div>
      ))}
    </div>
  );
}

/** Achievements: what has been earned this run, hints for the rest, and the lifetime tally. */
export function TrophyBody({ game }: { game: Game }) {
  gameVersion.value;
  const earned = game.state.achievements.earned;
  const life = profile.value.achievements;
  const got = ACHIEVEMENTS.filter((a) => earned.includes(a.id)).sort((a, b) => earned.indexOf(b.id) - earned.indexOf(a.id));
  const open = ACHIEVEMENTS.filter((a) => !earned.includes(a.id) && !a.hidden);
  const hidden = ACHIEVEMENTS.filter((a) => !earned.includes(a.id) && a.hidden);
  const everEarned = ACHIEVEMENTS.filter((a) => (life[a.id] ?? 0) > 0).length;
  const chip = (tier: (typeof ACHIEVEMENTS)[number]['tier']) => (
    <span class="box-chip" style={{ color: TIER_COLORS[tier], borderColor: TIER_COLORS[tier] }}>
      {TIER_NAMES[tier].toUpperCase()}
    </span>
  );
  return (
    <div class="trophies">
      <div class="dim small">
        This run: {got.length} of {ACHIEVEMENTS.length}. Across all runs: {everEarned} of {ACHIEVEMENTS.length}. Each one pays a box of the tier shown,
        once per run.
      </div>
      {got.length > 0 && <h3>EARNED THIS RUN</h3>}
      {got.map((a) => (
        <div key={a.id} class="trophy-row earned">
          {chip(a.tier)}
          <span class="trophy-name">{a.name}</span>
          <span class="dim">{a.desc}</span>
        </div>
      ))}
      <h3>STILL TO EARN</h3>
      {open.map((a) => (
        <div key={a.id} class="trophy-row">
          {chip(a.tier)}
          <span class="trophy-name dim">{a.name}</span>
          <span class="dim">
            {a.desc}
            {(life[a.id] ?? 0) > 0 ? ` (earned in ${life[a.id]} earlier run${life[a.id] === 1 ? '' : 's'})` : ''}
          </span>
        </div>
      ))}
      {hidden.length > 0 && (
        <div class="dim small trophy-hidden">
          ...and {hidden.length} hidden. They show up when you earn them. Most of them are for doing something stupid.
        </div>
      )}
    </div>
  );
}
