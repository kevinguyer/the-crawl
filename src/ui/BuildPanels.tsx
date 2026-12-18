import { useEffect, useState } from 'preact/hooks';
import { abilityCostText, castsToNext, SCHOOL_COLORS, SCHOOL_NAMES, SPELL_LEVEL_MAX, type AbilityDef } from '../content/abilities';
import { classDef } from '../content/classes';
import { itemDef } from '../content/items';
import { perkDef } from '../content/perks';
import { EXPERIMENT_SCRAP } from '../content/recipes';
import { SKILL_MAX, SKILL_TIER_1, SKILL_TIER_2, SKILLS, skillXpToNext, type SkillDef } from '../content/skills';
import { speciesDef } from '../content/species';
import { TAG_NAMES } from '../content/tags';
import type { Game } from '../core/game';
import { xpToNextLevel } from '../core/rules';
import { Tile } from '../core/tiles';
import { ATTR_IDS, leaderOf, tileAt, type Actor, type AttrId, type GameState, type ItemInstance, type Vec2 } from '../core/types';
import { abilityView, type AbilityView } from '../sim/abilities';
import { buildCost, buildYield, rechargePrice, scrapValue, unknownRecipes } from '../sim/crafting';
import { makeItem } from '../sim/loot';
import { topStyles } from '../sim/telemetry';
import { bagSize, buildTitle, lockChance, viewerBonus } from '../sim/traits';
import { Card, ItemName } from './InventoryPanel';
import { activePanel, aiming, gameVersion } from './signals';

/**
 * The build screens (docs/PRD.md sections 5.5 to 5.7): the Character panel
 * (attributes, skills, perks), the Abilities panel (spells, gadgets, class
 * abilities) and the crafting half of the workbench.
 */

export const ATTR_INFO: Record<AttrId, { name: string; short: string; text: string }> = {
  might: { name: 'Might', short: 'MIG', text: '+1 melee damage a point.' },
  finesse: { name: 'Finesse', short: 'FIN', text: '+2% to hit and +2% dodge a point. Initiative every second point. Steadier hands on a lock.' },
  wits: { name: 'Wits', short: 'WIT', text: '+2 Mana a point, +1 Charge every second point, and 6% more out of every spell and gadget.' },
  grit: { name: 'Grit', short: 'GRT', text: '+5 hit points a point. Every third point takes a turn off anything nasty done to you.' },
  swagger: { name: 'Swagger', short: 'SWG', text: '4% more viewers a point, 2% off shop prices, and better money from sponsors.' },
};

/** A locked door right next to the crawler, if there is one. */
function adjacentLock(s: GameState, a: Actor): Vec2 | null {
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    const p = { x: a.pos.x + dx, y: a.pos.y + dy };
    if (p.x < 0 || p.y < 0 || p.x >= s.floor.width || p.y >= s.floor.height) continue;
    if (tileAt(s.floor, p.x, p.y) === Tile.DoorLocked) return p;
  }
  return null;
}

/** Use an ability now, or start aiming it if it wants a target. */
export function useAbilityOrAim(game: Game, actorId: string, id: string): void {
  const s = game.state;
  const a = s.actors[actorId];
  const view = a ? abilityView(s, a, id) : null;
  if (!a || !view) return;
  const def = view.def;
  if (def.target === 'self' || view.blocked) {
    // Blocked ones still go through, so the log says why.
    game.dispatch({ type: 'UseAbility', actorId, id });
    activePanel.value = null;
    return;
  }
  if (def.target === 'door') {
    const door = adjacentLock(s, a);
    game.dispatch({ type: 'UseAbility', actorId, id, x: door?.x, y: door?.y });
    activePanel.value = null;
    return;
  }
  aiming.value = { uid: -1, ability: id, needsEnemy: def.target === 'enemy', name: def.name, range: view.range, radius: view.radius };
  activePanel.value = null;
}

export function abilityColor(def: AbilityDef): string {
  if (def.school) return SCHOOL_COLORS[def.school];
  return def.kind === 'gadget' ? '#6fd3c7' : def.kind === 'class' ? '#f2b84b' : '#c9d2cc';
}

export function abilityKindName(def: AbilityDef): string {
  if (def.school) return `${SCHOOL_NAMES[def.school]} spell`;
  return def.kind === 'gadget' ? 'Gadget' : def.kind === 'class' ? 'Class ability' : 'Perk';
}

/** Why an ability cannot be used this second, in as few words as possible. */
export function abilityState(view: AbilityView): string {
  if (!view.blocked) return 'ready';
  if (view.known.cooldown > 0) return `${Math.ceil(view.known.cooldown)} turns`;
  return view.blocked.replace(/\.$/, '').toLowerCase();
}

// ---------------------------------------------------------------- character

function SkillRow({ a, def }: { a: Actor; def: SkillDef }) {
  const st = a.skills[def.id];
  const level = st?.level ?? 1;
  const xp = st?.xp ?? 0;
  const need = skillXpToNext(level);
  const pct = level >= SKILL_MAX ? 100 : Math.min(100, (xp / need) * 100);
  const favoured = classDef(a.cls)?.affinities.includes(def.id);
  const tier = (n: 0 | 1) => {
    const at = n === 0 ? SKILL_TIER_1 : SKILL_TIER_2;
    const t = def.tiers[n];
    return (
      <span class={`skill-tier${level >= at ? ' on' : ''}`} title={`Level ${at}: ${t.name}. ${t.text}`}>
        {at}: {t.name}
      </span>
    );
  };
  return (
    <div class="skill-row" title={`${def.trains} ${def.per}${favoured ? ' Your class trains this half again as fast.' : ''}`}>
      <span class={`skill-name${favoured ? ' favoured' : ''}`}>
        {def.name}
        {favoured ? ' *' : ''}
      </span>
      <span class="skill-level">{level}</span>
      <span class="bar-track">
        <span class="bar-fill bar-skill" style={{ width: `${pct}%` }} />
      </span>
      {tier(0)}
      {tier(1)}
    </div>
  );
}

export function CharacterBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const a = leaderOf(s);
  const species = speciesDef(a.species);
  const cls = classDef(a.cls);
  const offer = a.perkOffer;
  const live = a.hp > 0 && s.mode !== 'dead' && s.mode !== 'ended';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !live) return;
      const digit = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
      if (!digit) return;
      e.preventDefault();
      const n = Number(digit[1]) - 1;
      const me = leaderOf(game.state);
      // A perk on the table comes first; otherwise the numbers spend attribute points.
      if (me.perkOffer) {
        const id = me.perkOffer[n];
        if (id) game.dispatch({ type: 'ChoosePerk', actorId: me.id, perkId: id });
      } else if (me.attrPoints > 0) {
        game.dispatch({ type: 'RaiseAttr', actorId: me.id, attr: ATTR_IDS[n]! });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, live]);

  const styles = topStyles(s, 3).filter((t) => t.share > 0);
  const groups: SkillDef['group'][] = ['Weapons', 'Technology', 'Magic', 'Trade'];

  return (
    <div class="build">
      <div class="build-head">
        <span class="build-title" style={{ color: a.color }}>
          {a.glyph} {a.name}
        </span>
        <span>
          {buildTitle(a)} · Level {a.level} · XP {a.xp}/{xpToNextLevel(a.level)}
        </span>
      </div>

      {offer && (
        <div class="perk-offer">
          <h3>PICK A PERK{a.perkPicks > 1 ? ` (${a.perkPicks} owed)` : ''}</h3>
          <div class="perk-cards">
            {offer.map((id, n) => {
              const p = perkDef(id)!;
              return (
                <button key={id} class="perk-card" disabled={!live} onClick={() => game.dispatch({ type: 'ChoosePerk', actorId: a.id, perkId: id })}>
                  <div class="perk-name">
                    <span class="key">{n + 1}</span> {p.name}
                  </div>
                  <div class="perk-desc">{p.desc}</div>
                  <div class="dim small">"{p.flavour}"</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div class="inv-cols">
        <div class="inv-col">
          <h3>
            ATTRIBUTES
            {a.attrPoints > 0 && <span class="info-good"> · {a.attrPoints} to spend</span>}
          </h3>
          {ATTR_IDS.map((id, n) => (
            <div key={id} class="attr-row" title={ATTR_INFO[id].text}>
              <button class="btn attr-plus" disabled={!live || a.attrPoints <= 0} onClick={() => game.dispatch({ type: 'RaiseAttr', actorId: a.id, attr: id })}>
                {a.attrPoints > 0 && !offer ? <span class="key">{n + 1}</span> : '+'}
              </button>
              <span class="attr-name">{ATTR_INFO[id].name}</span>
              <span class="attr-value">{a.attrs[id]}</span>
              <span class="dim small attr-text">{ATTR_INFO[id].text}</span>
            </div>
          ))}
          <div class="dim small build-note">Two points every level. A perk every third level.</div>

          <h3>NUMBERS</h3>
          <div class="small build-stats">
            <span>HP {a.hp}/{a.hpMax}</span>
            <span>Mana {a.mana}/{a.manaMax}</span>
            <span>Charge {a.charge}/{a.chargeMax}</span>
            <span>AP {a.apMax}</span>
            <span>Armour {a.armor}</span>
            <span>Dodge {a.dodge}%</span>
            <span>Initiative {a.initiative}</span>
            <span>Bag {a.inventory.length}/{bagSize(a)}</span>
            <span>Viewers {viewerBonus(a) >= 0 ? '+' : ''}{viewerBonus(a)}%</span>
            <span>Locks {lockChance(a)}%</span>
            <span>Scrap {s.party.scrap}</span>
          </div>

          <h3>SPECIES AND CLASS</h3>
          {species ? (
            <div class="small">
              <div style={{ color: species.color }}>{species.name}</div>
              {species.traits.map((t) => (
                <div key={t.name}>
                  <span class="info-good">{t.name}.</span> {t.text}
                </div>
              ))}
              <div>
                <span class="info-bad">{species.drawback.name}.</span> {species.drawback.text}
              </div>
            </div>
          ) : (
            <div class="dim small">Human. Unremarkable in every measurable way. Marketing has plans for you after floor 3.</div>
          )}
          {cls && (
            <div class="small build-class">
              <div class="info-head">{cls.name}</div>
              <div>
                <span class="info-good">{cls.passive.name}.</span> {cls.passive.text}
              </div>
              <div class="dim">
                Trains half again as fast (*): {cls.affinities.map((id) => SKILLS.find((d) => d.id === id)?.name).join(', ')}.
              </div>
            </div>
          )}

          <h3>PERKS</h3>
          {a.perks.length === 0 && <div class="dim small">None yet. The first comes at level 3.</div>}
          {a.perks.map((id) => {
            const p = perkDef(id);
            return p ? (
              <div key={id} class="small perk-line">
                <span class="info-good">{p.name}.</span> {p.desc}
              </div>
            ) : null;
          })}
        </div>

        <div class="inv-col">
          <h3>SKILLS · they go up by doing the thing</h3>
          {groups.map((group) => (
            <div key={group}>
              <div class="skill-group dim">{group.toUpperCase()}</div>
              {SKILLS.filter((d) => d.group === group).map((d) => (
                <SkillRow key={d.id} a={a} def={d} />
              ))}
            </div>
          ))}
          <div class="dim small build-note">
            Each skill unlocks a technique at {SKILL_TIER_1} and another at {SKILL_TIER_2}. Hover one to see what it does.
          </div>
          <h3>HOW THE SHOW SEES YOU</h3>
          {styles.length === 0 ? (
            <div class="dim small">No data yet. Go and do something.</div>
          ) : (
            <div class="small">
              {styles.map((t) => (
                <div key={t.tag} class="style-row">
                  <span class="style-name">{TAG_NAMES[t.tag]}</span>
                  <span class="bar-track">
                    <span class="bar-fill bar-vote" style={{ width: `${Math.round(t.share * 100)}%` }} />
                  </span>
                  <span class="dim">{Math.round(t.share * 100)}%</span>
                </div>
              ))}
              <div class="dim build-note">Marketing reads this at the Rebrand, and when it picks which perks to offer you.</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- abilities

export function AbilitiesBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const a = leaderOf(s);
  const [pick, setPick] = useState(0);
  const views = a.abilities.map((k) => abilityView(s, a, k.id)).filter((v): v is AbilityView => !!v);
  const index = Math.max(0, Math.min(views.length - 1, pick));
  const view = views[index];
  const live = s.mode === 'explore' || s.mode === 'combat';

  const use = () => {
    if (view && live) useAbilityOrAim(game, a.id, view.def.id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Numpad2') {
        e.preventDefault();
        setPick(Math.min(views.length - 1, index + 1));
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Numpad8') {
        e.preventDefault();
        setPick(Math.max(0, index - 1));
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        use();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (views.length === 0) {
    return (
      <div class="build">
        <p class="dim">You do not know how to do anything interesting yet.</p>
        <p class="dim">
          Spells come from tomes: read one to learn it. Gadgets work for as long as you carry them. Both turn up in boxes, on the floor and in
          every shop. Class abilities arrive with the Rebrand, after floor 3.
        </p>
      </div>
    );
  }

  const def = view!.def;
  const known = view!.known;
  const spell = def.kind === 'spell';
  return (
    <div class="build">
      <div class="inv-stats small">
        <span>
          Mana {a.mana}/{a.manaMax} · Charge {a.charge}/{a.chargeMax}
          {s.mode === 'combat' ? ` · AP ${a.ap}/${a.apMax}` : ''}
        </span>
        <span class="dim">Mana comes back slowly as you explore. Charge comes back at a workbench, from batteries and from some kills.</span>
      </div>
      <div class="inv-cols">
        <div class="inv-col">
          <h3>WHAT YOU CAN DO</h3>
          {views.map((v, n) => (
            <div key={v.def.id} class={`inv-row${n === index ? ' selected' : ''}`} onClick={() => setPick(n)} onDblClick={use}>
              <span class="inv-slot dim">{n < 9 ? `shift ${n + 1}` : ''}</span>
              <span style={{ color: abilityColor(v.def) }}>
                {v.def.name}
                {v.def.kind === 'spell' ? ` ${v.known.level}` : ''}
              </span>
              <span class={`shop-price${v.blocked ? ' bad' : ''}`}>{abilityState(v)}</span>
            </div>
          ))}
        </div>
        <div class="inv-col">
          <div class="item-card">
            <div class="item-name" style={{ color: abilityColor(def) }}>
              {def.name}
            </div>
            <div class="item-line dim">
              {abilityKindName(def)}
              {spell ? ` · level ${known.level} of ${SPELL_LEVEL_MAX}` : ''}
            </div>
            <div class="item-line">{def.text}</div>
            <div class="item-line">
              Costs {abilityCostText(def, view!.mana, view!.charge).replace(`${def.ap} AP`, `${view!.ap} AP`)}.
              {def.target !== 'self' && view!.range > 1 ? ` Reach ${view!.range}.` : ''}
              {view!.radius > 0 ? ` Catches everything within ${view!.radius}.` : ''}
            </div>
            <div class="item-line">
              Strength x{view!.power.toFixed(2)} <span class="dim">(from Wits, practice and level)</span>
            </div>
            {spell && known.level < SPELL_LEVEL_MAX && (
              <div class="item-line dim">
                Cast {castsToNext(known.level) - known.uses} more time{castsToNext(known.level) - known.uses === 1 ? '' : 's'} for level {known.level + 1}.
              </div>
            )}
            {def.upgrade && (
              <div class={`item-line ${known.level >= 3 ? 'info-good' : 'dim'}`}>
                At level 3: {def.upgrade.text}
              </div>
            )}
            {def.combatOnly && <div class="item-line dim">Only in a fight.</div>}
            {view!.blocked && <div class="item-line info-warn">{view!.blocked}</div>}
            <div class="item-flavour">BARKER: "{def.flavour}"</div>
          </div>
        </div>
      </div>
      <div class="inv-actions">
        <button class="btn" disabled={!live || !!view!.blocked} onClick={use}>
          <span class="key">Enter</span> {def.target === 'self' || def.target === 'door' ? 'Use' : 'Aim'}
        </button>
        <span class="dim small">Shift and a number uses one without opening this. Aimed ones then want a click on the map; Esc cancels.</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- crafting

type CraftRow = { kind: 'recipe'; id: string; item: ItemInstance; cost: number } | { kind: 'scrap'; item: ItemInstance; value: number };

/** The crafting half of the workbench: build from recipes, take things apart, experiment, recharge. */
export function CraftTab({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const a = leaderOf(s);
  const [pick, setPick] = useState(0);
  const scrap = s.party.scrap;

  const rows: CraftRow[] = [
    ...s.party.recipes.map((id): CraftRow => {
      const def = itemDef(id);
      const tier = def.tier ?? (def.kind === 'consumable' ? 'stock' : 'select');
      return { kind: 'recipe', id, item: makeItem(-1, id, tier, s.floor.depth, [], buildYield(a, id)), cost: buildCost(a, id) };
    }),
    ...a.inventory.filter((item) => !itemDef(item.defId).bound).map((item): CraftRow => ({ kind: 'scrap', item, value: scrapValue(a, item) })),
  ];
  const index = Math.max(0, Math.min(rows.length - 1, pick));
  const row = rows[index];
  const unknown = unknownRecipes(s).length;
  const missing = a.chargeMax - a.charge;
  const each = rechargePrice(s);
  const affordable = Math.min(missing, Math.floor(s.party.credits / each));

  const primary = () => {
    if (!row) return;
    if (row.kind === 'recipe') game.dispatch({ type: 'CraftItem', actorId: a.id, recipeId: row.id });
    else game.dispatch({ type: 'DismantleItem', actorId: a.id, uid: row.item.uid });
  };
  const experimentNow = () => game.dispatch({ type: 'Experiment', actorId: a.id });
  const rechargeNow = () => game.dispatch({ type: 'Recharge', actorId: a.id });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Numpad2') {
        e.preventDefault();
        setPick(Math.min(rows.length - 1, index + 1));
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Numpad8') {
        e.preventDefault();
        setPick(Math.max(0, index - 1));
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        if (!e.repeat) primary();
      } else if (e.code === 'KeyX') {
        e.preventDefault();
        if (!e.repeat) experimentNow();
      } else if (e.code === 'KeyG') {
        e.preventDefault();
        if (!e.repeat) rechargeNow();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const firstScrap = rows.findIndex((r) => r.kind === 'scrap');
  return (
    <>
      <div class="inv-cols">
        <div class="inv-col">
          <h3>
            BUILD <span class="dim">· {s.party.recipes.length} recipes known, {unknown} to find</span>
          </h3>
          {rows.map((r, n) => (
            <>
              {n === firstScrap && (
                <h3 key="scrap-head">
                  TAKE APART <span class="dim">· anything in your bag</span>
                </h3>
              )}
              <div key={`${r.kind}-${r.kind === 'recipe' ? r.id : r.item.uid}`} class={`inv-row${n === index ? ' selected' : ''}`} onClick={() => setPick(n)} onDblClick={primary}>
                <ItemName item={r.item} />
                {r.kind === 'recipe' ? (
                  <span class={`shop-price${r.cost > scrap ? ' bad' : ''}`}>{r.cost} scrap</span>
                ) : (
                  <span class="shop-price">+{r.value} scrap</span>
                )}
              </div>
            </>
          ))}
          {firstScrap < 0 && <div class="dim small build-note">Nothing in your bag to take apart.</div>}
        </div>
        <div class="inv-col">{row ? <Card item={row.item} /> : <div class="dim">Nothing selected.</div>}</div>
      </div>
      <div class="inv-actions">
        <button class="btn" disabled={!row || (row.kind === 'recipe' && row.cost > scrap)} onClick={primary}>
          <span class="key">Enter</span> {row?.kind === 'scrap' ? `Take apart (+${row.value})` : `Build${row ? ` (${row.cost} scrap)` : ''}`}
        </button>
        <button class="btn" disabled={unknown === 0 || scrap < EXPERIMENT_SCRAP} onClick={experimentNow} title="Half the time you learn a recipe. The other half you learn something else.">
          <span class="key">X</span> Experiment ({EXPERIMENT_SCRAP} scrap)
        </button>
        <button class="btn" disabled={affordable <= 0} onClick={rechargeNow}>
          <span class="key">G</span> Recharge{missing > 0 ? ` (${each} cr a point)` : ''}
        </button>
        <span class="credits">SCRAP {scrap}</span>
      </div>
    </>
  );
}
