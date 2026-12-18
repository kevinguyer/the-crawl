import { useEffect, useState } from 'preact/hooks';
import { itemDef, KIND_NAMES, SLOT_NAMES, TIER_COLORS, TIER_NAMES } from '../content/items';
import type { Game } from '../core/game';
import { EQUIP_AP } from '../core/rules';
import { throwRadius, throwRange } from '../sim/items';
import { bagSize } from '../sim/traits';
import { EQUIP_SLOTS, leaderOf, type Actor, type EquipSlot, type ItemInstance } from '../core/types';
import { attackLine, hotbar, itemCard, itemName, slotFor } from '../sim/gear';
import { activePanel, aiming, gameVersion } from './signals';

/**
 * Inventory and equipment for one actor (docs/PRD.md section 7). Built as
 * "inventory of actor X": V1 only ever shows the leader, but nothing in here
 * assumes there is one crawler.
 */

type Selection = { kind: 'slot'; slot: EquipSlot } | { kind: 'bag'; uid: number };

/** Use a consumable, or start aiming it if it is thrown. */
export function useOrAim(game: Game, actorId: string, item: ItemInstance): void {
  const use = itemDef(item.defId).use;
  if (!use) return;
  if (use.target === 'tile') {
    const me = game.state.actors[actorId];
    aiming.value = { uid: item.uid, name: itemName(item), range: me ? throwRange(me, use) : (use.range ?? 5), radius: me ? throwRadius(me, use) : (use.radius ?? 0) };
    activePanel.value = null;
    return;
  }
  game.dispatch({ type: 'UseItem', actorId, uid: item.uid });
}

/** What colour an item's name is. Nobody knows how good an unidentified one is, so it gets none. */
export function itemColor(item: ItemInstance): string {
  return item.unidentified ? '#9fb0a6' : TIER_COLORS[item.tier];
}

export function ItemName({ item }: { item: ItemInstance }) {
  return (
    <span style={{ color: itemColor(item) }}>
      {itemName(item)}
      {item.qty > 1 ? ` x${item.qty}` : ''}
    </span>
  );
}

export function Card({ item, title }: { item: ItemInstance; title?: string }) {
  const card = itemCard(item);
  return (
    <div class="item-card" style={{ borderColor: itemColor(item) }}>
      {title && <div class="item-card-title dim small">{title}</div>}
      <div class="item-card-name" style={{ color: itemColor(item) }}>
        {card.name}
      </div>
      <div class="dim small">
        {item.unidentified
          ? `Unidentified ${KIND_NAMES[card.def.kind].toLowerCase()}`
          : `${TIER_NAMES[item.tier]} ${KIND_NAMES[card.def.kind].toLowerCase()} · made for floor ${item.level}`}
      </div>
      {card.lines.map((line, i) => (
        <div key={i} class="item-line">
          {line}
        </div>
      ))}
      {card.signature && <div class="item-sig">{card.signature}</div>}
      <div class="item-flavour">BARKER: "{card.flavour}"</div>
    </div>
  );
}

function statLine(a: Actor): string {
  const parts = [`Armour ${a.armor}`, `Dodge ${a.dodge}%`, `Speed ${a.speed.toFixed(1)}`, `AP ${a.apMax}`, `Initiative ${a.initiative}`];
  if (a.stealth !== 0) parts.push(`Stealth ${a.stealth > 0 ? '+' : ''}${a.stealth}`);
  return parts.join(' · ');
}

export function InventoryBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const a = leaderOf(s);
  const [sel, setSel] = useState<Selection>(() => (a.inventory[0] ? { kind: 'bag', uid: a.inventory[0].uid } : { kind: 'slot', slot: 'mainHand' }));

  const entries: Selection[] = [
    ...EQUIP_SLOTS.map((slot): Selection => ({ kind: 'slot', slot })),
    ...a.inventory.map((it): Selection => ({ kind: 'bag', uid: it.uid })),
  ];
  const same = (x: Selection, y: Selection) =>
    x.kind === y.kind && (x.kind === 'slot' ? x.slot === (y as typeof x).slot : x.uid === (y as typeof x).uid);
  let index = entries.findIndex((e) => same(e, sel));
  if (index < 0) index = Math.min(entries.length - 1, EQUIP_SLOTS.length);
  const current = entries[index]!;

  const item = current.kind === 'slot' ? (a.equipment[current.slot] ?? null) : (a.inventory.find((it) => it.uid === current.uid) ?? null);
  const def = item ? itemDef(item.defId) : null;
  const targetSlot = item && current.kind === 'bag' ? slotFor(a, item) : null;
  const worn = targetSlot ? (a.equipment[targetSlot] ?? null) : null;
  const usable = current.kind === 'bag' && !!def?.use;
  const live = s.mode === 'explore' || s.mode === 'combat';
  const hot = hotbar(a);

  const primary = () => {
    if (!item || !live) return;
    if (current.kind === 'slot') game.dispatch({ type: 'UnequipItem', actorId: a.id, slot: current.slot });
    else if (usable) useOrAim(game, a.id, item);
    else game.dispatch({ type: 'EquipItem', actorId: a.id, uid: item.uid });
  };
  const drop = () => {
    if (item && live && current.kind === 'bag') game.dispatch({ type: 'DropItem', actorId: a.id, uid: item.uid });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Numpad2') {
        e.preventDefault();
        setSel(entries[Math.min(entries.length - 1, index + 1)]!);
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Numpad8') {
        e.preventDefault();
        setSel(entries[Math.max(0, index - 1)]!);
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'KeyU') {
        e.preventDefault();
        primary();
      } else if (e.code === 'KeyX') {
        e.preventDefault();
        drop();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const primaryLabel = current.kind === 'slot' ? 'Take off' : usable ? (def?.use?.target === 'tile' ? 'Throw' : 'Use') : 'Equip';

  return (
    <div class="inv">
      <div class="inv-stats small">
        <span>{statLine(a)}</span>
        <span class="dim">
          {a.attacks.map((atk) => `${atk.name}: ${attackLine(atk)}`).join('  ')}
        </span>
      </div>
      <div class="inv-cols">
        <div class="inv-col">
          <h3>EQUIPPED</h3>
          {EQUIP_SLOTS.map((slot) => {
            const it = a.equipment[slot];
            const on = current.kind === 'slot' && current.slot === slot;
            return (
              <div key={slot} class={`inv-row${on ? ' selected' : ''}`} onClick={() => setSel({ kind: 'slot', slot })} onDblClick={primary}>
                <span class="inv-slot dim">{SLOT_NAMES[slot]}</span>
                {it ? <ItemName item={it} /> : <span class="dim">-</span>}
              </div>
            );
          })}
        </div>
        <div class="inv-col">
          <h3>
            BAG {a.inventory.length}/{bagSize(a)}
          </h3>
          {a.inventory.length === 0 && <div class="dim">Empty. Things lie about on the floor, and boxes open in safe rooms.</div>}
          {a.inventory.map((it) => {
            const on = current.kind === 'bag' && current.uid === it.uid;
            const key = hot.indexOf(it);
            return (
              <div key={it.uid} class={`inv-row${on ? ' selected' : ''}`} onClick={() => setSel({ kind: 'bag', uid: it.uid })} onDblClick={primary}>
                <span class="inv-slot dim">{key >= 0 ? `key ${key + 1}` : KIND_NAMES[itemDef(it.defId).kind]}</span>
                <ItemName item={it} />
              </div>
            );
          })}
        </div>
      </div>
      <div class="inv-detail">
        {item ? (
          <>
            <Card item={item} />
            {worn && worn !== item && <Card item={worn} title={`Wearing now (${SLOT_NAMES[targetSlot!].toLowerCase()})`} />}
          </>
        ) : (
          <div class="dim">Nothing in that slot.</div>
        )}
      </div>
      <div class="inv-actions">
        <button class="btn" disabled={!item || !live} onClick={primary}>
          <span class="key">Enter</span> {primaryLabel}
        </button>
        <button class="btn" disabled={!item || !live || current.kind !== 'bag'} onClick={drop}>
          <span class="key">X</span> Drop
        </button>
        <span class="dim small">
          Arrows to move. {s.mode === 'combat' ? `Changing gear in a fight costs ${EQUIP_AP} AP.` : 'Changing gear is free outside a fight.'}
        </span>
      </div>
    </div>
  );
}
