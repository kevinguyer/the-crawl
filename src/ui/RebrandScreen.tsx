import { useEffect, useState } from 'preact/hooks';
import { abilityCostText, abilityDef } from '../content/abilities';
import { classDef } from '../content/classes';
import { itemDef } from '../content/items';
import { SKILLS } from '../content/skills';
import { speciesDef } from '../content/species';
import { TAG_NAMES } from '../content/tags';
import type { Game } from '../core/game';
import { ATTR_IDS, leaderOf, type RebrandOffer } from '../core/types';
import { topStyles } from '../sim/telemetry';
import { ATTR_INFO } from './BuildPanels';
import { SLOT_NAMES } from '../content/items';
import { activePanel, consoleOpen, gameVersion } from './signals';

/**
 * The Rebrand (docs/PRD.md section 5.13): the intermission after floor 3.
 * Species first, then class. Number keys look, Enter commits, and neither
 * choice can be taken back.
 */

function SpeciesCard({ offer }: { offer: RebrandOffer }) {
  const def = speciesDef(offer.id)!;
  const shifts = ATTR_IDS.filter((id) => def.attrs[id]).map((id) => `${ATTR_INFO[id].name} ${def.attrs[id]! > 0 ? '+' : ''}${def.attrs[id]}`);
  return (
    <>
      <div class="im-card-head">
        <span class="im-card-name" style={{ color: def.color }}>
          {def.name}
        </span>
      </div>
      <div class="im-desc">{def.blurb}</div>
      <div class="im-term">{shifts.length > 0 ? shifts.join(' · ') : 'No change to attributes.'}</div>
      {def.traits.map((t) => (
        <div key={t.name} class="im-term">
          <span class="info-good">{t.name}.</span> {t.text}
        </div>
      ))}
      <div class="im-term">
        <span class="info-bad">{def.drawback.name}.</span> {def.drawback.text}
        {def.noSlots && def.noSlots.length > 0 ? ` (No ${def.noSlots.map((sl) => SLOT_NAMES[sl].toLowerCase()).join(', ')}.)` : ''}
      </div>
    </>
  );
}

function ClassCard({ offer, open }: { offer: RebrandOffer; open: boolean }) {
  const def = classDef(offer.id)!;
  const gifts: string[] = [];
  for (const id of def.grants?.spells ?? []) gifts.push(`the spell ${abilityDef(id)?.name ?? id}`);
  for (const g of def.grants?.items ?? []) gifts.push(`${(g.qty ?? 1) > 1 ? `${g.qty} x ` : ''}${itemDef(g.defId).name}`);
  if (def.grants?.scrap) gifts.push(`${def.grants.scrap} scrap`);
  return (
    <>
      <div class="im-card-head">
        <span class="im-card-name show-sponsor">{def.name}</span>
      </div>
      <div class="im-desc">{def.blurb}</div>
      <div class="im-term">
        <span class="info-good">{def.passive.name}.</span> {def.passive.text}
      </div>
      {!open && (
        <div class="im-term">
          <span class="dim">Abilities:</span> {def.abilities.map((id) => abilityDef(id)?.name ?? id).join(', ')}.
        </div>
      )}
      {open &&
        def.abilities.map((id, n) => {
          const ab = abilityDef(id);
          if (!ab) return null;
          return (
            <div key={id} class="im-term">
              <span class="info-head">{ab.name}</span> <span class="dim">({n === 0 ? 'now' : `${n * 2} levels on`} · {abilityCostText(ab)})</span> {ab.text}
            </div>
          );
        })}
      <div class="im-term dim">Trains faster: {def.affinities.map((id) => SKILLS.find((d) => d.id === id)?.name).join(', ')}.</div>
      {gifts.length > 0 && <div class="im-term dim">Comes with {gifts.join(', ')}.</div>}
    </>
  );
}

export function RebrandScreen({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const rb = s.intermission?.rebrand ?? null;
  const [look, setLook] = useState<number | null>(null);
  const stage: 'species' | 'class' = rb && !rb.pickedSpecies ? 'species' : 'class';
  const offers = rb ? (stage === 'species' ? rb.species : rb.classes) : [];

  const commit = (n: number | null) => {
    const offer = n === null ? undefined : offers[n];
    if (!offer) return;
    setLook(null);
    if (stage === 'species') game.dispatch({ type: 'ChooseSpecies', speciesId: offer.id });
    else game.dispatch({ type: 'ChooseClass', classId: offer.id });
  };

  useEffect(() => {
    if (!rb) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || activePanel.peek() || consoleOpen.peek()) return;
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
      if (digit) {
        e.preventDefault();
        const n = Number(digit[1]) - 1;
        if (offers[n]) setLook(n);
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        commit(look);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!rb) return null;
  const a = leaderOf(s);
  const styles = topStyles(s, 3).filter((t) => t.share > 0);
  const picked = look === null ? null : offers[look];
  const pickedName = picked ? (stage === 'species' ? speciesDef(picked.id)?.name : classDef(picked.id)?.name) : null;

  return (
    <div class="intermission">
      <div class="intermission-inner">
        <div class="intermission-title">THE REBRAND</div>
        <div class="intermission-sub">
          Three floors of data on {a.name}. Marketing has notes. {stage === 'species' ? 'First: what you are.' : `You are now a ${speciesDef(rb.pickedSpecies)?.name}. Next: what you do.`}
        </div>
        <div class="im-recap">
          <span>STEP {stage === 'species' ? 1 : 2} OF 2</span>
          {styles.length === 0 ? (
            <span>The numbers say: nothing much.</span>
          ) : (
            styles.map((t) => (
              <span key={t.tag}>
                <b>{Math.round(t.share * 100)}%</b> {TAG_NAMES[t.tag].toLowerCase()}
              </span>
            ))
          )}
        </div>

        <h3>{stage === 'species' ? 'PICK A SPECIES' : 'PICK A CLASS'} · permanent, for this crawler</h3>
        <div class="im-cards im-cards-4">
          {offers.map((o, n) => (
            <div key={o.id} class={`im-card rebrand-card${look === n ? ' leading' : ''}`} onClick={() => setLook(n)}>
              {stage === 'species' ? <SpeciesCard offer={o} /> : <ClassCard offer={o} open={look === n} />}
              <div class="rebrand-why">BARKER: "{o.why}"</div>
              <button
                class="btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setLook(n);
                }}
              >
                <span class="key">{n + 1}</span> {look === n ? 'Selected' : 'Look closer'}
              </button>
              {o.wildcard && <div class="im-tag">WILDCARD</div>}
            </div>
          ))}
        </div>

        <div class="im-continue im-continue-fixed">
          <button class="btn btn-go" disabled={!picked} onClick={() => commit(look)}>
            <span class="key">Enter</span> {pickedName ? `Become a ${pickedName}` : 'Pick one first'}
          </button>
          <span class="dim small">
            1 to 4 select. Enter commits. There is no undo: the old you has already been recycled. The vote and the sponsors come after.
          </span>
        </div>
      </div>
    </div>
  );
}
