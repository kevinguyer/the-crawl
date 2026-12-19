import { useEffect, useState } from 'preact/hooks';
import { itemDef, KIND_NAMES } from '../content/items';
import { vendorDef } from '../content/vendors';
import type { Game } from '../core/game';
import { EQUIP_SLOTS, leaderOf, type ItemInstance } from '../core/types';
import { bagUpgradeCost, buyPrice, canTinker, currentShop, refitCost, sellPrice, tinkerCost } from '../sim/services';
import { mutator } from '../sim/show';
import { CraftTab } from './BuildPanels';
import { bagSize, hasPerk } from '../sim/traits';
import { BAG_UPGRADE_SLOTS } from '../core/rules';
import { Card, ItemName } from './InventoryPanel';
import { gameVersion } from './signals';

/**
 * What a safe room offers (docs/PRD.md section 5.15): a shop that never
 * restocks, a workbench and one rest. Opened with E.
 */

type Tab = 'buy' | 'sell' | 'bench' | 'craft' | 'rest';
const TABS: { id: Tab; label: string }[] = [
  { id: 'buy', label: 'Buy' },
  { id: 'sell', label: 'Sell' },
  { id: 'bench', label: 'Workbench' },
  { id: 'craft', label: 'Craft' },
  { id: 'rest', label: 'Rest' },
];

interface Row {
  item: ItemInstance;
  /** Right-hand column: a price, or what can be done. */
  note: string;
  bad?: boolean;
  where?: string;
}

export function ServicesBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const a = leaderOf(s);
  const [tab, setTab] = useState<Tab>('buy');
  const [pick, setPick] = useState(0);
  const here = s.inSafeRoom && s.mode === 'explore';
  const closed = !!mutator(s)?.shopsClosed;

  // Walking up to the counter stocks the shelves and gets a greeting.
  useEffect(() => {
    if (here && !closed) game.dispatch({ type: 'VisitShop', actorId: a.id });
  }, [game, here, closed, a.id]);

  const shop = currentShop(s);
  const vendor = vendorDef(s.floor.themeId);
  const credits = s.party.credits;
  const room = here ? s.floor.rooms.find((r) => r.kind === 'safe' && a.pos.x >= r.x && a.pos.x < r.x + r.w && a.pos.y >= r.y && a.pos.y < r.y + r.h) : undefined;
  const rested = !!room?.rested;

  let rows: Row[] = [];
  if (tab === 'buy' && shop && !closed) {
    rows = shop.stock.map((entry) => {
      const price = buyPrice(s, a, entry, shop);
      return { item: entry.item, note: price === 0 ? 'free*' : `${price} cr`, bad: price > credits };
    });
  } else if (tab === 'sell' && !closed) {
    rows = a.inventory
      .filter((item) => !itemDef(item.defId).bound)
      .map((item) => ({ item, note: `${sellPrice(item, a)} cr`, where: KIND_NAMES[itemDef(item.defId).kind] }));
  } else if (tab === 'bench') {
    const owned: { item: ItemInstance; where: string }[] = [];
    for (const slot of EQUIP_SLOTS) {
      const item = a.equipment[slot];
      if (item) owned.push({ item, where: 'worn' });
    }
    for (const item of a.inventory) if (itemDef(item.defId).kind !== 'consumable') owned.push({ item, where: 'bag' });
    rows = owned.map(({ item, where }) => {
      if (item.unidentified) return { item, where, note: 'identify: free' };
      const parts: string[] = [];
      const refit = refitCost(s, item);
      if (refit > 0) parts.push(`refit ${refit} cr`);
      if (canTinker(item)) parts.push(`tinker ${tinkerCost(s, item)} cr`);
      return { item, where, note: parts.join(' · ') || 'nothing to do' };
    });
  }
  const index = Math.max(0, Math.min(rows.length - 1, pick));
  const row = rows[index];
  const item = row?.item ?? null;

  const refit = item && tab === 'bench' && !item.unidentified ? refitCost(s, item) : 0;
  const tinker = item && tab === 'bench' && !item.unidentified && canTinker(item) ? tinkerCost(s, item) : 0;

  const primary = () => {
    if (!here) return;
    if (tab === 'rest') return game.dispatch({ type: 'Rest', actorId: a.id });
    // The Craft tab looks after its own keys.
    if (!item || tab === 'craft') return;
    if (tab === 'buy') game.dispatch({ type: 'BuyItem', actorId: a.id, uid: item.uid });
    else if (tab === 'sell') game.dispatch({ type: 'SellItem', actorId: a.id, uid: item.uid });
    else if (item.unidentified) game.dispatch({ type: 'IdentifyItem', actorId: a.id, uid: item.uid });
    else game.dispatch({ type: 'RefitItem', actorId: a.id, uid: item.uid });
  };
  const bagCost = bagUpgradeCost(s);
  const letOut = () => {
    if (here && tab === 'bench') game.dispatch({ type: 'ExpandBag', actorId: a.id });
  };
  const secondary = () => {
    if (here && item && tab === 'bench') game.dispatch({ type: 'TinkerItem', actorId: a.id, uid: item.uid });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const at = TABS.findIndex((t) => t.id === tab);
      if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Numpad2') {
        e.preventDefault();
        setPick(Math.min(rows.length - 1, index + 1));
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Numpad8') {
        e.preventDefault();
        setPick(Math.max(0, index - 1));
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Tab') {
        e.preventDefault();
        setTab(TABS[(at + 1) % TABS.length]!.id);
        setPick(0);
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        setTab(TABS[(at + TABS.length - 1) % TABS.length]!.id);
        setPick(0);
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        primary();
      } else if (e.code === 'KeyX') {
        e.preventDefault();
        secondary();
      } else if (e.code === 'KeyG') {
        e.preventDefault();
        letOut();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!here) {
    return (
      <div class="services">
        <div class="info-warn">
          {s.mode === 'combat'
            ? 'Not in the middle of a fight.'
            : 'Services need a safe room: the green floor. Every floor has at least one. Inside, the clock stops and nothing hostile can follow.'}
        </div>
        <p class="dim">
          A safe room has a shop (its stock never refreshes), a workbench (identify for nothing; refit and tinker for credits; build
          things out of scrap) and a bed (one full rest per room).
        </p>
      </div>
    );
  }

  const primaryLabel =
    tab === 'rest'
      ? 'Rest'
      : tab === 'buy'
        ? 'Buy one'
        : tab === 'sell'
          ? 'Sell'
          : item?.unidentified
            ? 'Identify'
            : `Refit${refit > 0 ? ` (${refit} cr)` : ''}`;
  const primaryOff =
    tab === 'rest'
      ? rested
      : !item || (tab === 'bench' && !item.unidentified && (refit <= 0 || refit > credits)) || (tab === 'buy' && !!row?.bad);

  const empty =
    tab === 'buy'
      ? closed
        ? 'Shut. Inventory Day: the audience voted for it.'
        : vendor.empty
      : tab === 'sell'
        ? closed
          ? 'Shut. Inventory Day: the audience voted for it.'
          : 'Nothing in your bag to sell. Take gear off first if you want rid of it.'
        : 'You own nothing a workbench can help with.';

  return (
    <div class="services">
      <div class="services-head">
        <span>
          <span class="services-vendor">{vendor.name}</span> <span class="dim">{vendor.title}</span>
        </span>
        <span class="credits">CREDITS {credits}</span>
      </div>
      <div class="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            class={tab === t.id ? 'active' : ''}
            onClick={() => {
              setTab(t.id);
              setPick(0);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'craft' ? (
        <CraftTab game={game} />
      ) : tab === 'rest' ? (
        <div class="services-rest">
          <div class={rested ? 'info-warn' : 'info-good'}>
            {rested
              ? 'You have already rested in this safe room. One rest each.'
              : hasPerk(a, 'workaholic')
                ? `A cot, of sorts. One rest per safe room. Workaholic: you only get half your missing hit points back (${a.hp}/${a.hpMax} now), with full mana and charge.`
                : `A cot, of sorts. One rest per safe room: full hit points (${a.hp}/${a.hpMax} now), mana and charge, and every status cleared.`}
          </div>
          <p class="dim">The clock is stopped in here. The audience is not: stay longer than a minute and a half and viewers start to leave.</p>
        </div>
      ) : (
        <div class="inv-cols">
          <div class="inv-col">
            <h3>
              {tab === 'buy' ? 'ON THE SHELVES' : tab === 'sell' ? 'YOUR BAG' : 'YOUR GEAR'}
              {tab === 'sell' && <span class="dim"> · shops pay {hasPerk(a, 'haggler') ? 'half' : 'a quarter'} of what things are worth</span>}
            </h3>
            {rows.length === 0 && <div class="dim">{empty}</div>}
            {rows.map((r, n) => (
              <div key={r.item.uid} class={`inv-row${n === index ? ' selected' : ''}`} onClick={() => setPick(n)} onDblClick={primary}>
                {r.where && <span class="inv-slot dim">{r.where}</span>}
                <ItemName item={r.item} />
                <span class={`shop-price${r.bad ? ' bad' : ''}`}>{r.note}</span>
              </div>
            ))}
            {tab === 'buy' && rows.some((r) => r.note === 'free*') && (
              <div class="dim small">* The Fine Print: everything is free. The shop collects one thing of its choosing when you leave the floor.</div>
            )}
          </div>
          <div class="inv-col">{item ? <Card item={item} /> : <div class="dim">Nothing selected.</div>}</div>
        </div>
      )}
      {tab !== 'craft' && <div class="inv-actions">
        <button class="btn" disabled={primaryOff} onClick={primary}>
          <span class="key">Enter</span> {primaryLabel}
        </button>
        {tab === 'bench' && (
          <button class="btn" disabled={!item || tinker <= 0 || tinker > credits} onClick={secondary}>
            <span class="key">X</span> Tinker{tinker > 0 ? ` (${tinker} cr)` : ''}
          </button>
        )}
        {tab === 'bench' && (
          <button class="btn" disabled={bagCost > credits} onClick={letOut} title="Two more bag slots, for the rest of the run. The price goes up each time.">
            <span class="key">G</span> Bigger bag: {bagSize(a)} to {bagSize(a) + BAG_UPGRADE_SLOTS} ({bagCost} cr)
          </button>
        )}
        <span class="dim small">
          {tab === 'bench'
            ? 'Refit brings gear up to this floor. Tinker rolls its affixes again (Select gear and better). Bigger bag adds two slots for good; it costs more each time.'
            : 'Left and right change tab, up and down pick.'}
        </span>
      </div>}
    </div>
  );
}
