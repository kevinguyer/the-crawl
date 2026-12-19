import { useEffect, useRef } from 'preact/hooks';
import { voiced } from './settings';
import { OptionsBody } from './Options';
import { ACHIEVEMENTS } from '../content/achievements';
import { itemDef, TIER_COLORS, TIER_NAMES } from '../content/items';
import { keyDef } from '../content/keys';
import { mobDef } from '../content/mobs';
import { sponsorDef } from '../content/sponsors';
import { houseRule, themeById } from '../content/themes';
import { STATUSES } from '../content/statuses';
import type { Game } from '../core/game';
import { COVER_FULL, COVER_HALF, GUARD_PER_AP, xpToNextLevel } from '../core/rules';
import { Tile, tileDef } from '../core/tiles';
import { actorAt, inSafeRoom, leaderOf, tileAt, type Actor, type GameState, type Vec2 } from '../core/types';
import { drawMinimap } from '../render/minimap';
import { chebyshev } from '../sim/actors';
import { attackOption, moveBudget, reach } from '../sim/combat';
import { hotbar, itemCard, itemName } from '../sim/gear';
import { specialText } from '../sim/bosses';
import { mutator } from '../sim/show';
import { compass, TIDE_WARN_MS, VALVE_MAX_MS, valveAt } from '../sim/themeRules';
import { abilityView } from '../sim/abilities';
import { perkDef } from '../content/perks';
import { buildTitle, guardMax, hasTechnique, lockChance } from '../sim/traits';
import { BoxesBody, TrophyBody } from './BoxesPanel';
import { AbilitiesBody, abilityColor, abilityState, CharacterBody, useAbilityOrAim } from './BuildPanels';
import { formatClock, formatCount } from './format';
import { InventoryBody, ItemName, useOrAim } from './InventoryPanel';
import { ServicesBody } from './ServicesPanel';
import { FeedBody, ShowSection } from './ShowPanels';
import { RivalBody } from './RivalPanel';
import { CompanionBody } from './CompanionPanel';
import { Ballot, SegmentTracker, VoteBody } from './PollPanel';
import { companionActor, companionOf } from '../sim/companion';
import { RIVAL_KIND_NAMES, rivalDef } from '../content/rivals';
import { activePanel, adBreak, aiming, gameVersion, hoverTile, logEntries, runEnd, viewerTick, worldStopped, type PanelId } from './signals';
import { MemorialBody, UnlocksBody } from './TitleScreen';

export function TopBar({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const paused = s.clock.pausedBy.length > 0;
  // Stopped from this side of the glass: a panel is open, or the player called an ad break.
  const stopped = worldStopped.value;
  const tick = viewerTick.value;
  const rule = mutator(s);
  const theme = themeChip(s);
  return (
    <div class="topbar">
      <span class="topbar-floor">
        FLOOR {s.floor.depth} <span class="dim">/</span> {s.floor.themeName.toUpperCase()}
      </span>
      <span class="topbar-spacer" />
      <span class={`topbar-clock stage-${s.clock.stage}`} title="Time until this floor collapses">
        {formatClock(s.clock.remainingMs)}
        {stopped === 'break' ? (
          <span class="tag tag-break">AD BREAK</span>
        ) : stopped === 'panel' ? (
          <span class="tag tag-break">STOPPED: READING</span>
        ) : (
          paused && <span class="tag">{s.mode === 'combat' ? 'HELD: COMBAT' : s.inSafeRoom ? 'HELD: SAFE ROOM' : 'PAUSED'}</span>
        )}
      </span>
      {s.mode === 'explore' && (
        <button
          class={`chip chip-break${stopped === 'break' ? ' on' : ''}`}
          title="Ad break: stops the clock, the audience and everything on the floor until you do something. Opening any panel stops them too."
          onClick={(e) => {
            adBreak.value = !adBreak.value;
            (e.currentTarget as HTMLButtonElement).blur();
          }}
        >
          <span class="key">Space</span> {stopped === 'break' ? 'BACK ON AIR' : 'AD BREAK'}
        </button>
      )}
      <span class={`chip chip-theme${theme.hot ? ' hot' : ''}`} title={theme.title}>
        {theme.text}
      </span>
      {rule && (
        <span class="chip chip-mutator" title={rule.desc}>
          {rule.name.toUpperCase()}
        </span>
      )}
      <span class="topbar-viewers" title="Beings watching you right now. Press F for The Feed.">
        VIEWERS {formatCount(s.party.viewers)}
        {tick && tick.delta !== 0 && (
          <span key={tick.id} class={`viewer-tick ${tick.delta > 0 ? 'up' : 'down'}`}>
            {tick.delta > 0 ? '+' : '-'}
            {formatCount(Math.abs(tick.delta))} {tick.reason}
          </span>
        )}
      </span>
      <span class={`topbar-hype${s.show.hype >= 2 ? ' hot' : ''}`} title="Hype multiplies every viewer you gain. It builds with spectacle and fades when nothing happens.">
        HYPE x{s.show.hype.toFixed(1)}
      </span>
      <span class="topbar-followers" title="Followers carry between floors and pay out Fan Boxes">
        FOLLOWERS {formatCount(s.party.followers)}
      </span>
    </div>
  );
}

/** The floor's own rule, and whatever it is doing right now. */
function themeChip(s: GameState): { text: string; title: string; hot: boolean } {
  const def = themeById(s.floor.themeId);
  const th = s.floor.theme;
  const title = `${def.rule.name}: ${def.rule.text}`;
  const secs = (ms: number) => formatClock(Math.max(0, ms));
  if ((th.ticketMs ?? 0) > 0) return { text: `TICKET ${secs(th.ticketMs!)}`, title, hot: th.ticketMs! <= 8000 };
  if (th.tide && th.tide.tiles.length > 0) {
    const held = !!th.tide.heldRounds;
    return { text: th.tide.high ? `TIDE IN${held ? '' : ` ${secs(th.tide.ms)}`}` : `TIDE OUT ${secs(th.tide.ms)}`, title, hot: !th.tide.high && th.tide.ms <= TIDE_WARN_MS };
  }
  const house = houseRule(th.houseRule);
  if (house) return { text: house.sign, title: `${title} Today: ${house.text}`, hot: (th.breachAtMs ?? -1) >= 0 && s.timeMs - (th.breachAtMs ?? 0) < 4000 };
  if (th.valves && th.valves.length > 0) {
    const worst = Math.max(...th.valves.map((v) => v.pressure)) / VALVE_MAX_MS;
    return { text: `PRESSURE ${Math.min(100, Math.round(worst * 100))}%`, title, hot: worst >= 0.8 };
  }
  return { text: def.rule.name.toUpperCase(), title, hot: false };
}

function Bar(props: { label: string; value: number; max: number; kind: string }) {
  const pct = props.max > 0 ? Math.max(0, Math.min(100, (props.value / props.max) * 100)) : 0;
  return (
    <div class="bar-row">
      <span class="bar-label">{props.label}</span>
      <span class="bar-track">
        <span class={`bar-fill bar-${props.kind}`} style={{ width: `${pct}%` }} />
      </span>
      <span class="bar-value">
        {props.value}/{props.max}
      </span>
    </div>
  );
}

function KeyGlyph({ keyId }: { keyId: string }) {
  const key = keyDef(keyId);
  return (
    <span style={{ color: key.color }} title={key.name}>
      {key.glyph}
    </span>
  );
}

type Tone = 'head' | 'dim' | 'warn' | 'bad' | 'good';
interface InfoLine {
  text: string;
  tone: Tone;
}

function statusText(a: Actor): string {
  return a.statuses.map((st) => `${STATUSES[st.id].name} (${st.turns})`).join(', ');
}

function mobState(a: Actor): string {
  if (a.aware) return 'Hostile. It knows exactly where you are.';
  if (a.behavior === 'asleep') return 'Asleep. Sneak (Z) and it will not wake. Hit it first and it loses a round.';
  return 'Has not noticed you. Attack first and it loses a round.';
}

/** Everything worth knowing about a mob before you decide to hit it. */
function describeMob(s: GameState, mob: Actor): InfoLine[] {
  const out: InfoLine[] = [];
  const def = mob.defId ? mobDef(mob.defId) : undefined;
  out.push({ text: `${mob.glyph} ${mob.name}`, tone: 'head' });
  const rival = rivalDef(mob.rival);
  if (rival && mob.faction === 'neutral') {
    out.push({ text: `Another crawler · ${RIVAL_KIND_NAMES[rival.kind].toLowerCase()} · HP ${mob.hp}/${mob.hpMax}`, tone: 'dim' });
    out.push({ text: rival.blurb, tone: 'dim' });
    out.push({ text: rival.kind === 'predator' ? 'Hunts crawlers. Do not let them watch you for long.' : 'Not hostile. Walk into them to talk.', tone: rival.kind === 'predator' ? 'warn' : 'good' });
    return out;
  }
  if (rival) out.push({ text: rival.blurb, tone: 'dim' });
  out.push({ text: `HP ${mob.hp}/${mob.hpMax} · ${mob.role ?? 'mob'} · level ${mob.level}`, tone: 'dim' });
  if (def) out.push({ text: def.desc, tone: 'dim' });
  const special = specialText(mob);
  if (special) out.push({ text: special, tone: 'warn' });
  out.push({ text: mobState(mob), tone: mob.aware ? 'bad' : 'dim' });
  if (mob.statuses.length > 0) out.push({ text: statusText(mob), tone: 'good' });
  if (mob.telegraph) {
    out.push({ text: `Winding up ${mob.telegraph.name}. It lands on the marked tiles at the start of its next turn.`, tone: 'warn' });
  }

  const me = leaderOf(s);
  if (me.hp > 0) {
    const option = attackOption(s, me, mob);
    if (option.ok) {
      const cover = option.cover === 2 ? ` Full cover (-${COVER_FULL}%).` : option.cover === 1 ? ` Half cover (-${COVER_HALF}%).` : '';
      out.push({
        text: `${option.attack.name}: ${option.chance}% to hit, ${option.min}-${option.max} damage, ${option.attack.apCost} AP.${cover}`,
        tone: 'good',
      });
    } else {
      out.push({ text: option.reason, tone: 'warn' });
    }
  }

  const atk = mob.attacks[0];
  if (atk) {
    const reachText = atk.kind === 'ranged' ? `, reach ${atk.range}` : '';
    out.push({ text: `Its ${atk.name}: ${atk.damage[0]}-${atk.damage[1]} ${atk.damageType}${reachText}.`, tone: 'dim' });
  }
  const weak = Object.entries(mob.resist).filter(([, v]) => v > 1).map(([k]) => k);
  const tough = Object.entries(mob.resist).filter(([, v]) => v < 1).map(([k]) => k);
  if (mob.armor > 0) tough.push(`all hits (-${mob.armor})`);
  if (weak.length > 0) out.push({ text: `Weak to ${weak.join(', ')}.`, tone: 'dim' });
  if (tough.length > 0) out.push({ text: `Resists ${tough.join(', ')}.`, tone: 'dim' });
  return out;
}

/** What the side panel says about a tile the mouse is over. */
function describeTile(s: GameState, at: Vec2): InfoLine[] {
  const f = s.floor;
  const i = at.y * f.width + at.x;
  const plain = (rows: string[]): InfoLine[] => rows.map((text, n) => ({ text, tone: n === 0 ? 'head' : 'dim' }));
  if (!f.explored[i]) return plain(['Unexplored', 'You have not seen this yet.']);
  const t = tileAt(f, at.x, at.y);
  const def = tileDef(t);

  const there = actorAt(s, at.x, at.y);
  const who = there && !there.hidden && (f.visible[i] || s.party.members.includes(there.id)) ? there : null;
  if (who && who.faction !== 'party') return describeMob(s, who);

  const lines: string[] = [];
  if (who) lines.push(`${who.glyph} ${who.name}`, `HP ${who.hp}/${who.hpMax}`);

  for (const p of f.pickups) {
    if (p.pos.x !== at.x || p.pos.y !== at.y) continue;
    if (p.kind === 'key') {
      const key = keyDef(p.keyId);
      lines.push(`${key.glyph} The ${key.name}`, 'Opens the door with the same colour and shape.');
    } else if (p.kind === 'item') {
      const card = itemCard(p.item);
      lines.push(p.item.unidentified ? itemName(p.item) : `${itemName(p.item)} (${TIER_NAMES[p.item.tier]})`, ...card.lines);
      if (card.signature) lines.push(card.signature);
      lines.push('Walk over it to pick it up.');
    } else {
      lines.push(`$ ${p.amount} credits`, 'Money. Walk over it.');
    }
  }
  const safe = inSafeRoom(f, at.x, at.y);

  if (t === Tile.DoorLocked) {
    const key = keyDef(f.locks[i]);
    const have = s.party.keyRing.includes(key.id);
    const me = leaderOf(s);
    const sure = !f.lockTried && hasTechnique(me, 'lockpicking', 2);
    lines.push(
      `${key.glyph} Locked door`,
      have ? `You hold the ${key.name}. Walk into it.` : `Needs the ${key.name}.`,
      ...(have ? [] : [`Or stand next to it and press P to pick it: ${sure ? 100 : lockChance(me)}%. A fumble costs 15 seconds of the clock.`]),
    );
  } else if (t === Tile.Valve) {
    const valve = valveAt(s, at.x, at.y);
    lines.push(`${def.glyph} ${def.name}`, def.desc);
    if (valve) {
      lines.push(
        `Points ${compass(valve.dx, valve.dy)}. Pressure ${Math.min(100, Math.round((valve.pressure / VALVE_MAX_MS) * 100))}%: the fuller it is, the harder it scalds.`,
        'Costs 2 AP in a fight. Stand out of its line.',
      );
    }
  } else if (lines.length === 0) {
    lines.push(`${def.glyph.trim() ? def.glyph + ' ' : ''}${def.name}`, def.desc);
  } else {
    lines.push(`On: ${def.name}`);
  }
  if (safe) lines.push('Safe room. The clock stops while you are in here and nothing hostile can come in. B opens boxes. E is the shop, the workbench and a bed.');
  if (!f.visible[i]) lines.push('Remembered, not in view.');

  // On your turn in a fight: what it costs to walk there.
  const c = s.combat;
  const me = leaderOf(s);
  if (c && c.active === me.id && !who) {
    const node = reach(s, me.pos, moveBudget(me)).get(i);
    if (node && node.cost > 0) lines.push(`Move here: ${node.cost} AP.`);
    else if (def.walkable) lines.push('Too far to reach this turn.');
  }
  return plain(lines);
}

/** With nothing under the mouse: what hostile things are in view, nearest first. */
function nearbyLines(s: GameState): InfoLine[] {
  const f = s.floor;
  const me = leaderOf(s);
  const mobs = Object.values(s.actors)
    .filter((a) => a.faction === 'dungeon' && a.hp > 0 && !a.hidden && f.visible[a.pos.y * f.width + a.pos.x])
    .sort((a, b) => chebyshev(a.pos, me.pos) - chebyshev(b.pos, me.pos));
  if (mobs.length === 0) {
    return [
      { text: 'Nothing hostile in sight.', tone: 'head' },
      { text: 'Hover the map to inspect a tile. Click to walk there.', tone: 'dim' },
    ];
  }
  const out: InfoLine[] = mobs.slice(0, 7).map((m) => ({
    text: `${m.glyph} ${m.name}  ${m.hp}/${m.hpMax}  ${m.boss ? 'BOSS · ' : m.elite ? 'elite · ' : ''}${m.aware ? 'hostile' : m.behavior === 'asleep' ? 'asleep' : 'unaware'}`,
    tone: m.aware ? 'bad' : m.boss || m.elite ? 'warn' : 'head',
  }));
  if (mobs.length > 7) out.push({ text: `...and ${mobs.length - 7} more.`, tone: 'dim' });
  out.push({ text: 'Hover one for your odds against it.', tone: 'dim' });
  return out;
}

function ApPips({ ap, max }: { ap: number; max: number }) {
  return (
    <div class="bar-row">
      <span class="bar-label">AP</span>
      <span class="ap-pips">
        {Array.from({ length: max }, (_, n) => (
          <span key={n} class={n < ap ? 'pip on' : 'pip'} />
        ))}
      </span>
      <span class="bar-value">
        {ap}/{max}
      </span>
    </div>
  );
}

/** Over the map while an ad break is on, so nobody wonders why nothing is moving. */
export function AdBreakCard({ game }: { game: Game }) {
  gameVersion.value;
  if (worldStopped.value !== 'break' || game.state.mode !== 'explore') return null;
  return (
    <div class="adbreak" role="status" onClick={() => (adBreak.value = false)} title="Click to go back on air">
      <b>AD BREAK</b> Clock stopped, nobody watching. Move or press <span class="key">Space</span> to go back on air.
    </div>
  );
}

export function SidePanels({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const a = leaderOf(s);
  const hover = hoverTile.value;

  const targetTitle = hover ? `TILE ${hover.x},${hover.y}` : 'NEARBY';
  const targetLines = hover ? describeTile(s, hover) : nearbyLines(s);
  const inCombat = s.mode === 'combat';
  const myTurn = inCombat && s.combat?.active === a.id;
  const pet = companionOf(s);
  const petActor = companionActor(s);
  const guardPct = Math.round(Math.min(guardMax(a), a.ap * GUARD_PER_AP) * 100);
  const owed = a.attrPoints > 0 || !!a.perkOffer;
  const known = a.abilities.slice(0, 9);
  const hot = hotbar(a);
  const aim = aiming.value;

  return (
    <div class={`side${inCombat ? ' fighting' : ''}`}>
      {/* Everything above NEARBY scrolls if it has to; NEARBY and the counts under it always have their room. */}
      <div class="side-top">
      <Ballot game={game} />
      <SegmentTracker game={game} />
      <section class="panel">
        <h2>CRAWLER</h2>
        <div class="crawler-name">
          <span class="glyph">{a.glyph}</span> {a.name}
        </div>
        <div class="dim small">
          {buildTitle(a)}. Level {a.level} · XP {a.xp}/{xpToNextLevel(a.level)}
        </div>
        {owed && (
          <button class="chip chip-levelup" onClick={() => (activePanel.value = 'character')}>
            <span class="key">C</span> {a.perkOffer ? 'PICK A PERK' : `${a.attrPoints} POINT${a.attrPoints === 1 ? '' : 'S'} TO SPEND`}
          </button>
        )}
        <Bar label="HP" value={a.hp} max={a.hpMax} kind="hp" />
        <Bar label="MP" value={a.mana} max={a.manaMax} kind="mana" />
        <Bar label="CH" value={a.charge} max={a.chargeMax} kind="charge" />
        {inCombat && <ApPips ap={a.ap} max={a.apMax} />}
        {pet && (
          <div class="pet-line" onClick={() => (activePanel.value = 'companion')} title="Your companion. H for more.">
            {petActor ? <Bar label={pet.name.slice(0, 9).toUpperCase()} value={petActor.hp} max={petActor.hpMax} kind="hp" /> : <span class="dim small">{pet.name}: out cold until you rest</span>}
          </div>
        )}
        <div class="tags">
          {a.sneaking && <span class="chip chip-sneak">SNEAKING</span>}
          {inCombat && a.guard > 0 && <span class="chip chip-guard">GUARD {Math.round(a.guard * 100)}%</span>}
          {a.statuses.map((st) => (
            <span key={st.id} class="chip" style={{ color: STATUSES[st.id].color }} title={STATUSES[st.id].desc}>
              {STATUSES[st.id].name.toUpperCase()} {st.turns}
            </span>
          ))}
        </div>
      </section>
      <section class="panel">
        <h2>ACTIONS</h2>
        <ul class="actions">
          {a.attacks.map((atk) => (
            <li key={atk.id}>
              <span class="key">{atk.kind === 'melee' ? 'bump' : 'click'}</span> {atk.name}{' '}
              <span class="dim">
                {atk.apCost} AP · {atk.damage[0]}-{atk.damage[1]}
                {atk.kind === 'ranged' || atk.range > 1 ? ` · reach ${atk.range}` : ''}
              </span>
            </li>
          ))}
          <li>
            <span class="key">Space</span> End turn{' '}
            <span class="dim">{myTurn ? `guard ${guardPct}%` : 'in a fight'}</span>
          </li>
          <li>
            <span class="key">Z</span> Sneak <span class="dim">{a.sneaking ? 'on' : 'off'}</span>
          </li>
        </ul>
      </section>
      <section class="panel">
        <h2>HOTBAR</h2>
        {hot.length === 0 ? (
          <div class="dim small">Nothing to use yet. Consumables you pick up go on keys 1 to 6.</div>
        ) : (
          <ul class="hotbar">
            {hot.map((it, n) => (
              <li key={it.uid} class={aim?.uid === it.uid ? 'aiming' : ''} title={itemDef(it.defId).use?.text} onClick={() => useOrAim(game, a.id, it)}>
                <span class="key">{n + 1}</span> <ItemName item={it} />
              </li>
            ))}
          </ul>
        )}
        {aim && !aim.ability && <div class="info info-warn">Throwing {aim.name}: click a tile within {aim.range}. Esc cancels.</div>}
      </section>
      {known.length > 0 && (
        <section class="panel">
          <h2>ABILITIES</h2>
          <ul class="hotbar ability-list">
            {known.map((k, n) => {
              const view = abilityView(s, a, k.id);
              if (!view) return null;
              return (
                <li key={k.id} class={aim?.ability === k.id ? 'aiming' : ''} title={`${view.def.text} ${view.blocked ?? ''}`} onClick={() => useAbilityOrAim(game, a.id, k.id)}>
                  <span class="key">⇧{n + 1}</span> <span style={{ color: abilityColor(view.def) }}>{view.def.name}</span>{' '}
                  <span class={view.blocked ? 'info-warn small' : 'dim small'}>
                    {view.blocked ? abilityState(view) : [view.mana ? `${view.mana} MP` : '', view.charge ? `${view.charge} CH` : '', `${view.ap} AP`].filter(Boolean).join(' · ')}
                  </span>
                </li>
              );
            })}
          </ul>
          {aim?.ability && (
            <div class="info info-warn">
              {aim.name}: click {aim.needsEnemy ? 'something hostile' : 'a tile'} within {aim.range}. Esc cancels.
            </div>
          )}
        </section>
      )}
      <ShowSection game={game} />
      </div>
      <section class="panel grow">
        <h2>{targetTitle}</h2>
        {targetLines.map((line, i) => (
          <div key={i} class={`info info-${line.tone}`}>
            {line.text}
          </div>
        ))}
      </section>
      <section class="panel">
        <div class="counts">
          <span class={s.party.boxes.length > 0 ? 'has-boxes' : ''} title="Unopened boxes. They only open in a safe room.">
            BOXES {s.party.boxes.length}
          </span>
          <span>
            KEYS{' '}
            {s.party.keyRing.length === 0
              ? '0'
              : s.party.keyRing.map((id) => <KeyGlyph key={id} keyId={id} />)}
          </span>
          <span>CREDITS {s.party.credits}</span>
          <span title="Scrap. Comes off kills and out of dismantled gear; a workbench turns it into things.">SCRAP {s.party.scrap}</span>
        </div>
      </section>
    </div>
  );
}

export function LogPanel() {
  const entries = logEntries.value;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);
  return (
    <div class="log" ref={ref} role="log" aria-live="polite" aria-label="Game log">
      {entries.map((e) => (
        <div key={e.id} class={`log-line log-${e.kind}`}>
          {e.kind === 'narrator' && <span class="log-speaker">BARKER: </span>}
          {e.text}
        </div>
      ))}
    </div>
  );
}

const MENU: { key: string; panel: PanelId; label: string }[] = [
  { key: 'I', panel: 'inventory', label: 'Inventory' },
  { key: 'C', panel: 'character', label: 'Character' },
  { key: 'K', panel: 'abilities', label: 'Abilities' },
  { key: 'B', panel: 'boxes', label: 'Boxes' },
  { key: 'E', panel: 'services', label: 'Services' },
  { key: 'R', panel: 'keyring', label: 'Key Ring' },
  { key: 'T', panel: 'achievements', label: 'Achievements' },
  { key: 'M', panel: 'map', label: 'Map' },
  { key: 'H', panel: 'companion', label: 'Companion' },
  { key: 'F', panel: 'feed', label: 'The Feed' },
  { key: 'L', panel: 'log', label: 'Log' },
  { key: 'O', panel: 'options', label: 'Options' },
  { key: '?', panel: 'help', label: 'Help' },
];

export function MenuBar() {
  const open = activePanel.value;
  return (
    <div class="menu">
      {MENU.map((m) => (
        <button
          key={m.panel}
          class={open === m.panel ? 'active' : ''}
          onClick={() => (activePanel.value = open === m.panel ? null : m.panel)}
        >
          <span class="key">{m.key}</span> {m.label}
        </button>
      ))}
    </div>
  );
}

function HelpBody({ game, devEnabled }: { game: Game; devEnabled: boolean }) {
  const rows: [string, string][] = [
    ['Arrows / WASD / Numpad', 'Move (hold to keep moving; numpad 7 9 1 3 for diagonals)'],
    ['Click the map', 'Walk to an explored tile. Any move key or Esc cancels.'],
    ['Walk into a door', 'Open it. Locked doors need the key of the same colour and shape.'],
    ['Enter or >', 'Take the stairwell you are standing on (also a way out of a fight, on your turn)'],
    ['Z', 'Sneak: half speed, and things notice you from much closer'],
    ['Fights', 'Start when something notices you, or when you walk into or click something hostile. The floor clock stops.'],
    ['Move keys, in a fight', 'Step one tile (1 AP), or attack what is there. One press, one action.'],
    ['Click, in a fight', 'Attack a hostile in reach, or walk to a highlighted tile'],
    ['Space', 'End your turn. Each unspent AP blocks 8% of incoming damage until your next turn.'],
    ['Space, out of a fight', 'Ad break. The clock, the audience and everything on the floor stop until you do something, with the map and the log still in front of you.'],
    ['Any panel', 'While one is open (inventory, boxes, the log, this one) nothing moves: the clock is stopped and nobody leaves. Read as slowly as you like.'],
    ['Hover a hostile', 'See your chance to hit, the damage, and what it does'],
    ['X, or right-click', 'Look mode, for playing without a mouse: move keys move a cursor, Tab jumps to the next thing in view (hostiles first), Enter does what a click there would do, Esc puts it away'],
    ['Marks on mobs', '! has noticed you and is coming. z is asleep. Hatched tiles are about to be hit; a single stroke means the floor there is about to fall.'],
    ['% clutter', 'Cover. Shots across it, or past a corner or a body, are less likely to hit.'],
    ['Items on the floor', 'Walk over them. ) weapon, [ armour, = ring, " neckwear, ! consumable, * trinket. Colour is rarity.'],
    ['I', 'Inventory: arrows to pick, Enter to equip, take off or use, X to drop'],
    ['1 to 6', 'Use the consumable on that hotbar key. Thrown ones put a cursor on the nearest target: Enter throws, Tab picks another, or click a tile.'],
    ['C', 'Character: spend attribute points (2 a level), pick a perk (every third level), and see your skills'],
    ['Skills', 'Go up by doing the thing: swing a blade, cast a spell, pick a lock. Each unlocks a technique at 5 and at 10.'],
    ['K', 'Abilities: spells (read a tome to learn one; cost Mana), gadgets (work while carried; cost Charge) and class abilities'],
    ['Shift + 1 to 9', 'Use that ability. Aimed ones put a cursor on the nearest target: Enter, Tab or a click. Using one on something unaware starts the fight your way.'],
    ['P', 'Pick a locked door next to you. A fumble costs 15 seconds of the clock; you can try again.'],
    ['Scrap', 'Comes off kills. At a workbench (E, Craft) it builds things from recipes; dismantling gear makes more.'],
    ['The Rebrand', 'After floor 3: pick 1 of 4 species and 1 of 4 classes, offered by how you have played. Permanent.'],
    ['Safe rooms (outlined floor)', 'The clock stops, nothing hostile can come in, and boxes can be opened. Stepping in ends a fight.'],
    ['B', 'Boxes. Achievements, fans and sponsors pay out in boxes; they only open in a safe room and are lost if you die.'],
    ['Other crawlers (@)', 'Walk into one to talk: traders sell, racers bet, predators want paying or fighting. Walk into them again to squeeze past.'],
    ['H', 'Companion. From floor 2 there is a stray near where you come in. Walk into it to take it on: it follows, and fights without being told.'],
    ['Segments', 'Once a floor the producers run a set piece: a sale, a bounty, a crate dropped somewhere. It is tracked at the top of the side panel while it runs.'],
    ['V', 'The phone-in. A few times a floor the audience votes on what happens to you. Kills win them over; your followers can lean on it once, with 1, 2 or 3.'],
    ['E', 'Services, in a safe room: a shop (stock never refreshes), a workbench (identify, refit, tinker, craft) and one rest per room'],
    ['Unidentified gear', 'Found from floor 2. Put it on to find out the hard way, or identify it for nothing at a workbench.'],
    ['Viewers and hype', 'Spectacle brings viewers; repetition, standing about and hiding lose them. Hype multiplies gains.'],
    ['Followers', 'Some viewers follow. Followers carry between floors, pay out Fan Boxes, and move the audience vote.'],
    ['F', 'The Feed: viewers, followers, the fan request, your sponsor and the rule the audience voted in'],
    ['Intermission', 'Between floors: 1 to 3 push the vote (once), 4 to 6 sign a sponsor (from floor 3), Enter goes down'],
    ['This floor', `${themeById(game.state.floor.themeId).rule.name}: ${themeById(game.state.floor.themeId).rule.text}`],
    ['Elites', 'A mob with a coloured ring has one extra trick and is worth double. Hover it to read the trick.'],
    ['Bosses', 'Gold ring. One district boss a floor, off the main route, optional. From floor 2 a floor boss stands on the nearest stairwell; the others are locked or further off.'],
    ['Lurkers', 'Some things cannot be seen until you are two tiles away. Sneaking spots them at three, before they pounce.'],
    ['Fame and the Estate Box', 'When a run ends it is scored. The next crawler gets a box for it, with one thing the last one owned inside. It opens anywhere.'],
    ['T', 'Achievements: earned, still to earn, and how many are hidden'],
    ['I C K B E R T M F L O', 'Open a panel'],
    ['?', 'This help'],
    ['Esc', 'Close whatever is open. With nothing open: pause. The clock stops and the map is hidden until you come back.'],
    ['O', 'Options: text and panel size, map tile size, colour-blind colours, reduced motion, BARKER, tips, backup'],
    ['G', 'Put away the tip on screen'],
    ['N', 'Back to the title screen (after a run ends): pick a kit, read the Memorial Wall, export a backup'],
  ];
  if (devEnabled) rows.push(['` (backquote)', 'Developer console; type help inside it']);
  return (
    <>
      <table class="help-table">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td class="key-cell">{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div class="options">
        <button class="btn" onClick={() => (activePanel.value = 'options')}>
          <span class="key">O</span> Options: text size, colours, motion, tips, backup
        </button>
      </div>
    </>
  );
}

function MapBody({ game }: { game: Game }) {
  const version = gameVersion.value;
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawMinimap(ref.current, game.state, 640, 440);
  }, [version, game]);
  const f = game.state.floor;
  let explored = 0;
  let total = 0;
  for (let i = 0; i < f.tiles.length; i++) {
    if (f.tiles[i] === Tile.Wall || f.tiles[i] === Tile.Void) continue;
    total++;
    if (f.explored[i]) explored++;
  }
  const stairsSeen = f.stairs.filter((s) => f.explored[s.y * f.width + s.x]).length;
  return (
    <div class="map-panel">
      <canvas ref={ref} />
      <div class="dim small">
        Explored {total > 0 ? Math.round((explored / total) * 100) : 0}% of the floor. Stairwells found:{' '}
        {stairsSeen} of {f.stairs.length}. White is you, yellow is a stairwell, green is a safe room.
      </div>
    </div>
  );
}

function KeyRingBody({ game }: { game: Game }) {
  gameVersion.value;
  const ring = game.state.party.keyRing;
  if (ring.length === 0) {
    return <p class="dim">No keys. Keys lie around the floor and only fit the floor they were found on.</p>;
  }
  return (
    <table class="help-table">
      <tbody>
        {ring.map((id) => {
          const key = keyDef(id);
          return (
            <tr key={id}>
              <td class="key-cell" style={{ color: key.color }}>
                {key.glyph}
              </td>
              <td>The {key.name}. Opens doors marked {key.glyph} on this floor.</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function PanelModal({ game, devEnabled }: { game: Game; devEnabled: boolean }) {
  const panel = activePanel.value;
  if (!panel) return null;
  const title = panel === 'rival' ? 'Another Crawler' : panel === 'vote' ? 'The Phone-In' : panel === 'memorial' ? 'Memorial Wall' : (MENU.find((m) => m.panel === panel)?.label ?? panel);
  return (
    <div class="modal-backdrop" onClick={() => (activePanel.value = null)}>
      <div class={`modal${panel === 'inventory' || panel === 'services' || panel === 'rival' || panel === 'companion' || panel === 'feed' || panel === 'character' || panel === 'abilities' || panel === 'options' ? ' modal-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div class="modal-head">
          <h2>{title.toUpperCase()}</h2>
          <button onClick={() => (activePanel.value = null)}>Esc</button>
        </div>
        <div class="modal-body">
          {panel === 'help' && <HelpBody game={game} devEnabled={devEnabled} />}
          {panel === 'options' && <OptionsBody game={game} />}
          {panel === 'memorial' && (
            <>
              <MemorialBody />
              <h3>UNLOCKS</h3>
              <UnlocksBody />
            </>
          )}
          {panel === 'map' && <MapBody game={game} />}
          {panel === 'keyring' && <KeyRingBody game={game} />}
          {panel === 'inventory' && <InventoryBody game={game} />}
          {panel === 'character' && <CharacterBody game={game} />}
          {panel === 'abilities' && <AbilitiesBody game={game} />}
          {panel === 'boxes' && <BoxesBody game={game} />}
          {panel === 'services' && <ServicesBody game={game} />}
          {panel === 'feed' && <FeedBody game={game} />}
          {panel === 'rival' && <RivalBody game={game} />}
          {panel === 'companion' && <CompanionBody game={game} />}
          {panel === 'vote' && <VoteBody game={game} />}
          {panel === 'achievements' && <TrophyBody game={game} />}
          {panel === 'log' && (
            <div class="log log-full">
              {logEntries.value.map((e) => (
                <div key={e.id} class={`log-line log-${e.kind}`}>
                  {e.kind === 'narrator' && <span class="log-speaker">BARKER: </span>}
                  {e.text}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** What the run was worth, and what it leaves for the next crawler. */
function RunEndLines() {
  const end = runEnd.value;
  if (!end) return null;
  return (
    <div class="run-end">
      <div class="run-end-fame">FAME {end.fame.toLocaleString('en-US')}</div>
      <div class="fame-parts">
        {end.parts.map((part) => (
          <span key={part.label}>
            {part.label} <b>+{part.value.toLocaleString('en-US')}</b>
          </span>
        ))}
      </div>
      <div class="wall-obit">{voiced(end.memorial.obituary)}</div>
      <div>
        The next crawler inherits a <b style={{ color: TIER_COLORS[end.estate.tier] }}>{TIER_NAMES[end.estate.tier]} Estate Box</b>
        {end.estate.heirloom ? (
          <>
            {' '}
            with the <b>{itemName({ ...end.estate.heirloom, unidentified: undefined })}</b> in it{end.estate.damaged ? ', a little the worse for wear' : ''}.
          </>
        ) : (
          '.'
        )}
      </div>
    </div>
  );
}

export function StatusBanner({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  if (s.mode === 'dead') {
    const a = leaderOf(s);
    const rows: [string, string][] = [
      ['Cause of death', s.stats.causeOfDeath ?? 'unknown'],
      ['Got as far as', `Floor ${s.floor.depth}, ${s.floor.themeName}`],
      ['Was', `${buildTitle(a)}, level ${a.level}`],
      ['Perks', a.perks.map((id) => perkDef(id)?.name ?? id).join(', ') || 'none'],
      ['Kills', String(s.stats.kills)],
      ['Fights', String(s.stats.fights)],
      ['Damage dealt', String(s.stats.damageDealt)],
      ['Damage taken', String(s.stats.damageTaken)],
      ['Achievements', `${s.achievements.earned.length} of ${ACHIEVEMENTS.length}`],
      ['Boxes opened', String(s.stats.boxesOpened)],
      ['Boxes lost unopened', String(s.party.boxes.length)],
      ['Credits', String(s.party.credits)],
      ['Most viewers at once', s.show.peakViewers.toLocaleString('en-US')],
      ['Followers', s.party.followers.toLocaleString('en-US')],
      ['Sponsor', sponsorDef(s.party.sponsor?.id)?.name ?? 'none'],
      ['Run seed', s.runSeed],
    ];
    return (
      <div class="banner banner-dead">
        <div class="banner-title">YOU DIED</div>
        <div class="banner-name">{a.name}</div>
        <table class="death-table">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td class="dim">{k}</td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <RunEndLines />
        <div>
          Press <span class="key">N</span> for the title screen, and the next crawler.
        </div>
      </div>
    );
  }
  if (s.mode === 'ended') {
    return (
      <div class="banner banner-ended">
        <div class="banner-title">TO BE CONTINUED</div>
        <div>
          Floor {s.floor.depth} cleared. {s.show.peakViewers.toLocaleString('en-US')} viewers at the peak,{' '}
          {s.party.followers.toLocaleString('en-US')} followers.
        </div>
        <RunEndLines />
        <div>
          Press <span class="key">N</span> for the title screen, and the next crawler.
        </div>
      </div>
    );
  }
  return null;
}

/** Across the top of the map during a fight: whose turn it is, who is next, and the way to end yours. */
export function CombatStrip({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const c = s.combat;
  if (!c || s.mode !== 'combat') return null;
  const f = s.floor;
  const me = leaderOf(s);
  const active = s.actors[c.active];
  const myTurn = c.active === me.id;
  return (
    <div class="combat-strip">
      <span class="combat-round">ROUND {c.round}</span>
      <span class="combat-order">
        {c.order.map((id) => {
          const a = s.actors[id];
          if (!a) return null;
          const mine = s.party.members.includes(id);
          // Something that joined from out of sight stays a question mark until you see it.
          const known = mine || a.spotted || f.visible[a.pos.y * f.width + a.pos.x] === 1;
          return (
            <span
              key={id}
              class={`turn-chip${id === c.active ? ' active' : ''}${mine ? ' mine' : ''}`}
              style={{ color: known ? a.color : undefined }}
              title={known ? `${a.name} ${a.hp}/${a.hpMax}` : 'Something you have not seen yet'}
            >
              {known ? a.glyph : '?'}
            </span>
          );
        })}
      </span>
      {myTurn ? (
        <>
          <span class="combat-turn mine">
            YOUR TURN · {me.ap} AP
          </span>
          <button onClick={() => game.dispatch({ type: 'EndTurn', actorId: me.id })}>
            End turn <span class="key">Space</span>
          </button>
        </>
      ) : (
        <span class="combat-turn">{active ? `${active.name.toUpperCase()}` : '...'}</span>
      )}
    </div>
  );
}
