import { RIVAL_KIND_NAMES, rivalDef } from '../content/rivals';
import type { Game } from '../core/game';
import { leaderOf } from '../core/types';
import { chebyshev } from '../sim/actors';
import { betStake, bribeCost, PREDATOR_FROM_DEPTH, rivalPrice, rivalState, rivalStock, standings } from '../sim/rivals';
import { Card, ItemName } from './InventoryPanel';
import { activePanel, encounter, gameVersion } from './signals';
import { useState } from 'preact/hooks';

const count = (n: number) => n.toLocaleString('en-US');

/** Everybody in the season, most followed first. */
export function Standings({ game }: { game: Game }) {
  gameVersion.value;
  const rows = standings(game.state);
  if (rows.length <= 1) return null;
  return (
    <table class="standings">
      <tbody>
        {rows.map((row, n) => {
          const def = rivalDef(row.id);
          return (
            <tr key={row.id} class={row.you ? 'you' : row.alive ? '' : 'dead'}>
              <td class="dim">{row.alive ? n + 1 : '✝'}</td>
              <td style={{ color: row.you ? undefined : def?.color }}>
                {row.name}
                {row.you ? ' (you)' : ''}
              </td>
              <td class="num">{count(row.followers)}</td>
              <td class="dim small">{row.you ? '' : row.alive ? `${def ? RIVAL_KIND_NAMES[def.kind].toLowerCase() : ''}${row.note ? ` · ${row.note}` : ''}` : row.note}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Talking to another crawler: what it says, and what can be done about it. */
export function RivalBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const id = encounter.value;
  const r = rivalState(s, id);
  const def = rivalDef(id);
  const a = r?.actorId ? s.actors[r.actorId] : undefined;
  const me = leaderOf(s);
  const [pick, setPick] = useState<number | null>(null);
  if (!r || !def || !a || a.hp <= 0 || a.faction !== 'neutral') {
    return <p class="dim">Nobody here to talk to. They have gone, or they are past talking.</p>;
  }
  const near = chebyshev(a.pos, me.pos) <= 1 && s.mode === 'explore';
  const credits = s.party.credits;
  const close = () => (activePanel.value = null);
  const send = (cmd: Parameters<Game['dispatch']>[0], shut = false) => {
    game.dispatch(cmd);
    if (shut) close();
  };
  const stock = def.kind === 'trader' ? rivalStock(s, r) : [];
  const picked = stock.find((e) => e.item.uid === pick) ?? null;
  const heel = s.party.heel ?? 0;
  const hello = def.hello[(s.floor.depth + r.kills) % def.hello.length]!;
  const calm = def.kind === 'predator' && s.floor.depth < PREDATOR_FROM_DEPTH;

  return (
    <div class="rival">
      <div class="rival-head">
        <span class="rival-glyph" style={{ color: def.color }}>
          @
        </span>
        <div>
          <div class="rival-name" style={{ color: def.color }}>
            {def.name}
          </div>
          <div class="dim small">
            {RIVAL_KIND_NAMES[def.kind]} · {count(r.followers)} followers · HP {a.hp}/{a.hpMax} · {def.weapon}
          </div>
        </div>
        <span class="credits">CREDITS {credits}</span>
      </div>
      <p class="dim">{def.blurb}</p>
      <p class="rival-says">"{hello}"</p>
      {!near && <div class="info-warn">They have moved on. Walk up to them again to deal.</div>}

      {def.kind === 'trader' && (
        <div class="inv-cols">
          <div class="inv-col">
            <h3>
              OUT OF THEIR POCKETS <span class="dim small">a fifth under shop prices{heel > 0 ? ', plus what you did to the last one' : ''}</span>
            </h3>
            {stock.length === 0 && <div class="dim">Cleaned out.</div>}
            {stock.map((e) => {
              const price = rivalPrice(s, e.price);
              return (
                <div key={e.item.uid} class={`inv-row${pick === e.item.uid ? ' selected' : ''}`} onClick={() => setPick(e.item.uid)}>
                  <ItemName item={e.item} />
                  <span class={`shop-price${price > credits ? ' bad' : ''}`}>{price} cr</span>
                  <button
                    class="btn small"
                    disabled={!near || price > credits}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      send({ type: 'RivalBuy', rivalId: r.id, uid: e.item.uid });
                    }}
                  >
                    Buy
                  </button>
                </div>
              );
            })}
          </div>
          <div class="inv-col">{picked ? <Card item={picked.item} /> : <div class="dim">Click something to read it.</div>}</div>
        </div>
      )}

      {def.kind === 'racer' && (
        <div class={r.bet > 0 ? 'info-warn' : 'info-good'}>
          {r.bet > 0
            ? `${r.bet} credits riding on it. Reach the stairwell and go down before ${def.handle} does, and it comes back doubled.`
            : `A bet: ${betStake(s)} credits that you are down the stairs first. Double or nothing. The moment you shake on it, ${def.handle} runs.`}
        </div>
      )}
      {def.kind === 'predator' && (
        <div class={r.paid ? 'info-good' : 'info-bad'}>
          {r.paid
            ? `Paid. ${def.handle} will leave you alone until the next floor.`
            : calm
              ? `${def.handle} does not bother with anybody on floor 1. From floor ${PREDATOR_FROM_DEPTH} on, a predator that watches you for a few seconds comes for you.`
              : `${def.handle} hunts crawlers. If they get a clear look at you for a few seconds, they attack. ${bribeCost(s)} credits makes them look elsewhere this floor.`}
        </div>
      )}

      <div class="inv-actions">
        {def.kind !== 'predator' && (
          <button class="btn" disabled={!near || r.tipped} onClick={() => send({ type: 'RivalTip', rivalId: r.id })}>
            {def.kind === 'racer' ? 'Ask where the stairs are' : 'Ask where a safe room is'}
          </button>
        )}
        {def.kind === 'racer' && (
          <button class="btn" disabled={!near || r.bet > 0 || betStake(s) <= 0} onClick={() => send({ type: 'RivalBet', rivalId: r.id }, true)}>
            Bet {betStake(s)} cr on the race
          </button>
        )}
        {def.kind === 'predator' && !calm && (
          <button class="btn" disabled={!near || r.paid || credits < bribeCost(s)} onClick={() => send({ type: 'RivalPay', rivalId: r.id })}>
            Pay them off ({bribeCost(s)} cr)
          </button>
        )}
        <button class="btn" disabled={!near} onClick={() => send({ type: 'RivalSwap', rivalId: r.id }, true)}>
          Squeeze past
        </button>
        <button class="btn btn-danger" disabled={!near || s.inSafeRoom} onClick={() => send({ type: 'RivalFight', rivalId: r.id }, true)}>
          Attack them
        </button>
        <button class="btn" onClick={close}>
          <span class="key">Esc</span> Leave it
        </button>
      </div>
      <div class="dim small">
        Kill another crawler and a quarter of their followers become yours, with whatever they were carrying. Kill one who had done nothing to you and
        the ones who sell things will have seen the replay: their prices go up.
      </div>
    </div>
  );
}
