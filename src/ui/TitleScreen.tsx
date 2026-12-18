import { useEffect, useRef, useState } from 'preact/hooks';
import { OptionsBody } from './Options';
import { classDef } from '../content/classes';
import { TIER_COLORS, TIER_NAMES } from '../content/items';
import { KITS, type KitDef } from '../content/kits';
import { speciesDef } from '../content/species';
import { sponsorDef } from '../content/sponsors';
import { isLocked, UNLOCKS, type UnlockDef } from '../content/unlocks';
import type { MemorialEntry } from '../core/events';
import { ESTATE_TIERS } from '../sim/legacy';
import { itemName } from '../sim/gear';
import { lockedIds } from '../content/unlocks';
import { voiced } from './settings';
import { appActions, bossCard, freshUnlocks, profile, runEnd, screen, type RunEnd } from './signals';
import type { Profile } from '../systems/profile';

/**
 * The title screen (docs/PRD.md section 5.14): what the last crawler left,
 * which kit the next one takes, the Memorial Wall, and the backup buttons.
 * Shown before the first run and after every death.
 */

/**
 * What BARKER has to say to whoever is looking at the title screen. This is
 * the front door of an R-rated show and it talks like one. The first run gets
 * its own line; after that they go round by how many runs there have been, so
 * a seed has nothing to do with it and a reload does not change it.
 */
const GREETINGS = [
  'Back again. You dirty little glutton for it. Pick a kit and bend over.',
  'Look who crawled back for another seeing-to. The building missed you. It kept your stain.',
  'Welcome back to the only show that will fuck you for free and bill you afterwards.',
  'Another one? At this rate we will have to start reusing the body bags. We already are. Do not ask which one was yours.',
  'The audience has been rubbing itself raw waiting for your next death. Do not keep them waiting; they chafe.',
  'Fresh meat, same arsehole. Choose your handicap.',
  'You again. The mop has a name for you. It is not a nice name. The mop has been through a lot.',
  'Oh good, it is back. Wipe your feet, pick a kit, and try to die somewhere the lighting is decent.',
  'Round we go. Same hole, new idiot, and eleven trillion perverts with snacks.',
  'Still not put off? There is something wrong with you. Marketing calls it retention. I call it a kink.',
];

export function greeting(p: Profile, end: RunEnd | null): string {
  if (p.runs === 0) return 'A virgin. Oh, the audience loves a virgin. Pick a kit, sweetheart, and try not to die with your mouth open.';
  if (end?.outcome === 'finished') return 'You walked out. Once. Stop strutting, you smug prick, and get back in the hole.';
  if (p.deaths > 0 && p.runs % 4 === 0) {
    return `${p.deaths.toLocaleString('en-US')} dead and you are still here, trousers round your ankles, asking for more. I respect it. I do not respect you, but I respect it.`;
  }
  return GREETINGS[p.runs % GREETINGS.length]!;
}

const KIND_LABEL: Record<UnlockDef['kind'], string> = { kit: 'Starting kit', species: 'Species', class: 'Class', sponsor: 'Sponsor' };

function unlockName(u: UnlockDef): string {
  if (u.kind === 'kit') return KITS.find((k) => k.id === u.target)?.name ?? u.target;
  if (u.kind === 'species') return speciesDef(u.target)?.name ?? u.target;
  if (u.kind === 'class') return classDef(u.target)?.name ?? u.target;
  return sponsorDef(u.target)?.name ?? u.target;
}

export function unlockLabel(u: UnlockDef): string {
  return `${KIND_LABEL[u.kind]}: ${unlockName(u)}`;
}

function day(at: number | undefined): string {
  return at ? new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
}

function count(n: number): string {
  return n.toLocaleString('en-US');
}

export function MemorialBody() {
  const wall = profile.value.memorial;
  if (wall.length === 0) return <div class="dim">Nobody yet. The wall is spotless, and management gets twitchy around anything it has not bled on.</div>;
  return (
    <div class="wall">
      {wall.map((m: MemorialEntry, n) => (
        <div key={n} class={`wall-row${m.outcome === 'finished' ? ' wall-finished' : ''}`}>
          <div class="wall-head">
            <span class="wall-name">{m.name}</span>
            <span class="dim">
              {m.title}, level {m.level}
            </span>
            <span class="wall-date dim">{day(m.at)}</span>
          </div>
          <div class="wall-obit">{voiced(m.obituary)}</div>
          <div class="dim small">
            {m.outcome === 'finished' ? 'Walked out of floor 5' : `Floor ${m.depth}, ${m.theme}: ${m.cause}`} · fame {count(m.fame)} · {count(m.followers)} followers ·{' '}
            {m.kills} kills{m.bosses > 0 ? ` · ${m.bosses} boss${m.bosses === 1 ? '' : 'es'}` : ''} · seed {m.seed}
          </div>
        </div>
      ))}
    </div>
  );
}

export function UnlocksBody() {
  const locked = lockedIds(profile.value);
  return (
    <div class="unlock-list">
      {UNLOCKS.map((u) => {
        const open = !locked.includes(u.id);
        return (
          <div key={u.id} class={`unlock-row${open ? ' open' : ''}`}>
            <span class="unlock-mark">{open ? '✓' : '×'}</span>
            <span class="unlock-name">{unlockLabel(u)}</span>
            <span class="dim">{u.how}</span>
          </div>
        );
      })}
      <div class="dim small">Unlocks widen what can turn up. They never make a crawler stronger by themselves.</div>
    </div>
  );
}

/** Export and import, wherever they are shown. */
export function BackupButtons() {
  const actions = appActions.value;
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  if (!actions) return null;
  const since = profile.value.sinceBackup;
  return (
    <div class="backup">
      <div class="backup-row">
        <button
          class="btn"
          onClick={() => {
            actions.exportBackup();
            setMessage('Backup written to your downloads folder. Keep it somewhere a browser cannot reach.');
          }}
        >
          Export backup
        </button>
        <button class="btn" onClick={() => input.current?.click()}>
          Import backup
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = (e.currentTarget as HTMLInputElement).files?.[0];
            (e.currentTarget as HTMLInputElement).value = '';
            if (!file) return;
            const text = await file.text();
            const problem = actions.checkBackup(text);
            if (problem) {
              setPending(null);
              setMessage(problem);
            } else {
              setPending(text);
              setMessage(null);
            }
          }}
        />
        {since > 0 && !message && !pending && (
          <span class="backup-nag">
            {since} unlock{since === 1 ? '' : 's'} since your last backup. Browsers forget things. Export one.
          </span>
        )}
      </div>
      {pending && (
        <div class="backup-row">
          <span class="backup-nag">That backup is good. Importing replaces everything this browser remembers: lifetime record, settings and any run in progress.</span>
          <button class="btn btn-go" onClick={() => void actions.importBackup(pending)}>
            Replace and reload
          </button>
          <button class="btn" onClick={() => setPending(null)}>
            Cancel
          </button>
        </div>
      )}
      {message && <div class="dim small">{message}</div>}
      <div class="dim small">A backup is one file: your lifetime record, your settings and the run in progress. Nothing leaves this computer.</div>
    </div>
  );
}

function KitCard({ kit, n, picked, how, onPick }: { kit: KitDef; n: number; picked: boolean; how: string | null; onPick: () => void }) {
  return (
    <button class={`kit${picked ? ' picked' : ''}${how ? ' locked' : ''}`} disabled={!!how} onClick={onPick}>
      <div class="kit-head">
        <span class="key">{n}</span>
        <span class="kit-name">{kit.name}</span>
      </div>
      {how ? (
        <div class="kit-lock">Locked. {how}</div>
      ) : (
        <>
          <div class="kit-blurb">{kit.blurb}</div>
          <div class="kit-barker">{voiced(kit.barker)}</div>
        </>
      )}
    </button>
  );
}

export function TitleScreen() {
  const shown = screen.value === 'title';
  const p = profile.value;
  const locked = lockedIds(p);
  const open = KITS.filter((k) => !isLocked(locked, 'kit', k.id));
  const [kit, setKit] = useState(open[0]!.id);
  const [seed, setSeed] = useState('');
  const [view, setView] = useState<'kits' | 'wall' | 'unlocks' | 'options'>('kits');
  const actions = appActions.value;
  const picked = open.some((k) => k.id === kit) ? kit : open[0]!.id;
  // Keys can arrive faster than a render (2 then Enter), so the handler reads the pick from a ref.
  const pick = useRef(picked);
  pick.current = picked;
  const choose = (id: string) => {
    pick.current = id;
    setKit(id);
  };
  const start = () => actions?.startRun(pick.current, seed.trim() || undefined);

  useEffect(() => {
    if (shown) setView('kits');
  }, [shown]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && el.tagName === 'INPUT') {
        if (e.code === 'Enter') start();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        start();
      } else if (/^Digit[1-9]$/.test(e.code)) {
        const k = KITS[Number(e.code.slice(5)) - 1];
        if (k && open.includes(k)) choose(k.id);
      } else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
        const at = open.findIndex((k) => k.id === pick.current);
        choose(open[(at + (e.code === 'ArrowRight' ? 1 : open.length - 1)) % open.length]!.id);
      } else if (e.code === 'Escape') setView('kits');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!shown) return null;
  const end = runEnd.value;
  const fresh = freshUnlocks.value;
  const estate = p.estate;
  const nextTier = estate ? [...ESTATE_TIERS].reverse().find(([need]) => need > estate.fame) : undefined;
  return (
    <div class="title">
      <div class="title-inner">
        <div class="title-head">
          <div class="title-logo">THE CRAWL</div>
          <div class="dim">{voiced('Five floors straight down. All of them are falling in. Eleven trillion perverts are watching you shit yourself, live.')}</div>
          <div class="title-barker">
            <span class="log-speaker">BARKER</span> {voiced(greeting(p, end))}
          </div>
        </div>

        {end && (
          <div class="title-card title-last">
            <div class="title-card-head">
              {voiced(end.outcome === 'finished' ? 'LAST BROADCAST: WALKED OUT, THE JAMMY BASTARD' : 'LAST BROADCAST: DEAD AS SHIT')}
              <span class="title-fame">FAME {count(end.fame)}</span>
            </div>
            <div>
              <b>{end.memorial.name}</b> <span class="dim">{end.memorial.title}, level {end.memorial.level}</span>
            </div>
            <div class="wall-obit">{voiced(end.memorial.obituary)}</div>
            <div class="fame-parts">
              {end.parts.map((part) => (
                <span key={part.label}>
                  {part.label} <b>+{count(part.value)}</b>
                </span>
              ))}
            </div>
          </div>
        )}

        {fresh.length > 0 && (
          <div class="title-card title-fresh">
            <div class="title-card-head">UNLOCKED FOR EVERY RUN FROM NOW ON</div>
            {fresh.map((u) => (
              <div key={u.id}>
                <b>{unlockLabel(u)}</b> <span class="dim">{u.how}</span>
              </div>
            ))}
          </div>
        )}

        {estate && (
          <div class="title-card title-estate">
            <div class="title-card-head">
              WHAT THE LAST ONE LEFT, BESIDES THE STAIN
              <span style={{ color: TIER_COLORS[estate.tier] }}>{TIER_NAMES[estate.tier].toUpperCase()} ESTATE BOX</span>
            </div>
            <div>
              Prised out of the cold hands of <b>{estate.from}</b>, who scored {count(estate.fame)} fame before the end.{' '}
              {estate.heirloom ? (
                <>
                  Inside, among other things: their <b style={{ color: TIER_COLORS[estate.heirloom.tier] }}>{itemName({ ...estate.heirloom, unidentified: undefined })}</b>
                  {estate.damaged ? voiced(', which is a bit fucked.') : '.'}
                </>
              ) : (
                voiced('They owned fuck all worth handing on, so it is the usual.')
              )}
            </div>
            <div class="dim small">
              It opens anywhere, not only in a safe room: press B once you are in.
              {nextTier ? ` A better box takes ${count(nextTier[0])} fame.` : ''}
            </div>
          </div>
        )}

        <div class="title-tabs">
          <button class={view === 'kits' ? 'active' : ''} onClick={() => setView('kits')}>
            Fresh meat
          </button>
          <button class={view === 'wall' ? 'active' : ''} onClick={() => setView('wall')}>
            Memorial Wall ({p.memorial.length})
          </button>
          <button class={view === 'unlocks' ? 'active' : ''} onClick={() => setView('unlocks')}>
            Unlocks ({UNLOCKS.length - locked.length} of {UNLOCKS.length})
          </button>
          <button class={view === 'options' ? 'active' : ''} onClick={() => setView('options')}>
            Options
          </button>
          <span class="title-record dim">
            {p.runs} printed · {p.deaths} mopped up · {p.completions} walked out · deepest floor {p.bestDepth} · {p.bosses} boss{p.bosses === 1 ? '' : 'es'} killed
          </span>
        </div>

        {view === 'kits' && (
          <>
            <div class="dim">{voiced('Pick what the next poor bastard gets handed on the way down.')}</div>
            <div class="kits">
              {KITS.map((k, n) => (
                <KitCard
                  key={k.id}
                  kit={k}
                  n={n + 1}
                  picked={k.id === picked}
                  how={isLocked(locked, 'kit', k.id) ? (UNLOCKS.find((u) => u.id === `kit:${k.id}`)?.how ?? '') : null}
                  onPick={() => choose(k.id)}
                />
              ))}
            </div>
            <div class="title-start">
              <button class="btn btn-go" onClick={start}>
                Print one and shove it in
              </button>
              <span class="dim">
                <span class="key">Enter</span> starts · <span class="key">1</span>-<span class="key">9</span> or arrows pick a kit
              </span>
              <input class="title-seed" placeholder="Seed (optional)" value={seed} maxLength={24} onInput={(e) => setSeed((e.currentTarget as HTMLInputElement).value)} />
            </div>
          </>
        )}
        {view === 'wall' && <MemorialBody />}
        {view === 'unlocks' && <UnlocksBody />}
        {view === 'options' && <OptionsBody game={null} />}

        <BackupButtons />
      </div>
    </div>
  );
}

const BOSS_CARD_MS = 3600;

/** The card that goes up when a boss walks on, or starts its second act. */
export function BossTitleCard() {
  const card = bossCard.value;
  useEffect(() => {
    if (!card) return;
    const timer = setTimeout(() => {
      if (bossCard.peek()?.id === card.id) bossCard.value = null;
    }, BOSS_CARD_MS);
    return () => clearTimeout(timer);
  }, [card?.id]);
  if (!card) return null;
  return (
    <div key={card.id} class={`boss-card boss-${card.tier}`} onClick={() => (bossCard.value = null)}>
      <div class="boss-card-kind">{card.phase ? 'SECOND ACT' : card.tier === 'floor' ? 'FLOOR BOSS' : 'DISTRICT BOSS'}</div>
      <div class="boss-card-name">{card.name.toUpperCase()}</div>
      <div class="boss-card-title">{card.title}</div>
    </div>
  );
}
