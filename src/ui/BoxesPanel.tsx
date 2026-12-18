import { useEffect } from 'preact/hooks';
import { ACHIEVEMENTS } from '../content/achievements';
import { BOX_SOURCES } from '../content/boxes';
import { TIER_COLORS, TIER_NAMES } from '../content/items';
import type { Game } from '../core/game';
import { ItemName } from './InventoryPanel';
import { boxReveals, gameVersion, profile } from './signals';

/** The box queue and what came out of the last few (docs/PRD.md section 5.9). */
export function BoxesBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const boxes = s.party.boxes;
  const reveals = boxReveals.value;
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
      </div>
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
      {reveals.length > 0 && <h3>JUST OPENED</h3>}
      {reveals.map((r) => (
        <div key={r.id} class="box-reveal" style={{ borderColor: TIER_COLORS[r.box.tier] }}>
          <div style={{ color: TIER_COLORS[r.box.tier] }}>
            {TIER_NAMES[r.box.tier]} {BOX_SOURCES[r.box.source].name.toLowerCase()} <span class="dim">for "{r.box.reason}"</span>
          </div>
          <ul>
            {r.items.map((it) => (
              <li key={it.uid}>
                <ItemName item={it} />
              </li>
            ))}
            {r.credits > 0 && <li class="credits">{r.credits} credits</li>}
          </ul>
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
