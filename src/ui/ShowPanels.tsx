import { useEffect } from 'preact/hooks';
import { itemDef, TIER_COLORS, TIER_NAMES } from '../content/items';
import { mutatorDef } from '../content/mutators';
import { requestDef } from '../content/requests';
import { sponsorDef } from '../content/sponsors';
import { themeById } from '../content/themes';
import type { Game } from '../core/game';
import { HYPE_MAX } from '../core/rules';
import type { GameState } from '../core/types';
import { voteWinner } from '../sim/intermission';
import { rebrandPending } from '../sim/rebrand';
import { buildTitle } from '../sim/traits';
import { leaderOf } from '../core/types';
import { RebrandScreen } from './RebrandScreen';
import { nextFanThreshold, requestTier } from '../sim/show';
import { formatClock } from './format';
import { activePanel, consoleOpen, feedEntries, gameVersion } from './signals';
import { Standings } from './RivalPanel';

/** The show, as the player sees it (docs/PRD.md sections 5.11 and 5.16). */

const count = (n: number) => n.toLocaleString('en-US');

function giftNames(gifts: { defId: string; qty?: number }[]): string {
  return gifts.map((g) => ((g.qty ?? 1) > 1 ? `${g.qty} x ${itemDef(g.defId).name}` : itemDef(g.defId).name)).join(', ');
}

function requestLine(s: GameState): { fan: string; text: string; progress: string } | null {
  const def = requestDef(s.show.request?.id);
  if (!def || !s.show.request) return null;
  const goal = def.goal ?? 1;
  return { fan: def.fan, text: def.text, progress: goal > 1 ? ` (${Math.min(goal, s.show.request.progress)}/${goal})` : '' };
}

/** In the side panel: what the audience wants right now. */
export function ShowSection({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const request = requestLine(s);
  const deal = s.party.sponsor;
  const sponsor = sponsorDef(deal?.id);
  const rule = mutatorDef(s.show.mutator);
  const next = nextFanThreshold(s.show.fanBoxes);
  return (
    <section class="panel">
      <h2>THE SHOW</h2>
      <div class="show-line">
        <span class="dim">Followers</span> {count(s.party.followers)} <span class="dim">· Fan Box at {count(next)}</span>
      </div>
      {rule && (
        <div class="show-line" title={rule.desc}>
          <span class="chip chip-mutator">{rule.name.toUpperCase()}</span> <span class="dim small">voted in for this floor (F)</span>
        </div>
      )}
      {request ? (
        <div class="show-line">
          <span class="show-fan">{request.fan}:</span> {request.text}
          {request.progress}
        </div>
      ) : (
        <div class="show-line dim">No fan request on this floor.</div>
      )}
      {sponsor && deal && (
        <div class="show-line">
          <span class="show-sponsor">{sponsor.name}:</span> {sponsor.want.text}{' '}
          <span class="dim">
            ({deal.progress}/{sponsor.want.goal})
          </span>
          <div class="dim small">Clause: {sponsor.clause.text}</div>
        </div>
      )}
    </section>
  );
}

/** The Feed (F): the numbers, the deals and what the audience has been up to. */
export function FeedBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const show = s.show;
  const request = requestLine(s);
  const deal = s.party.sponsor;
  const sponsor = sponsorDef(deal?.id);
  const rule = mutatorDef(show.mutator);
  const next = nextFanThreshold(show.fanBoxes);
  const entries = feedEntries.value;
  const hypePct = Math.round(((show.hype - 1) / (HYPE_MAX - 1)) * 100);
  return (
    <div class="feed">
      <div class="feed-stats">
        <div>
          <div class="feed-big">{count(s.party.viewers)}</div>
          <div class="dim small">watching now · peak {count(show.peakViewers)}</div>
        </div>
        <div>
          <div class="feed-big">{count(s.party.followers)}</div>
          <div class="dim small">
            followers · next Fan Box at {count(next)} ({show.fanBoxes} sent)
          </div>
        </div>
        <div>
          <div class="feed-big">x{show.hype.toFixed(2)}</div>
          <div class="bar-track">
            <span class="bar-fill bar-hype" style={{ width: `${hypePct}%` }} />
          </div>
          <div class="dim small">hype: multiplies every viewer gained, and fades when nothing happens</div>
        </div>
      </div>
      <div class="feed-cols">
        <div>
          <h3>FAN REQUEST</h3>
          {request ? (
            <p>
              <span class="show-fan">{request.fan}</span> asks: "{request.text}"{request.progress}
              <br />
              <span class="dim small">
                Do it before you leave this floor for a {TIER_NAMES[requestTier(s.floor.depth)]} Fan Box and a rush of viewers.
              </span>
            </p>
          ) : (
            <p class="dim">Nothing asked for on this floor.</p>
          )}
          <h3>SPONSOR</h3>
          {sponsor && deal ? (
            <p>
              <span class="show-sponsor">{sponsor.name}</span> <span class="dim">"{sponsor.slogan}"</span>
              <br />
              Wants: {sponsor.want.text} ({deal.progress}/{sponsor.want.goal} toward the next{' '}
              <span style={{ color: TIER_COLORS[deal.tier] }}>{TIER_NAMES[deal.tier]}</span> box; {deal.boxes} sent)
              <br />
              <span class="info-warn">Clause: {sponsor.clause.text}</span>
              <br />
              <span class="dim small">Break it and they leave, with their gear and a quarter of your followers.</span>
            </p>
          ) : (
            <p class="dim">Unsigned. Sponsors start bidding at the intermission after floor 3.</p>
          )}
          <h3>AUDIENCE VOTE</h3>
          {rule ? (
            <p>
              <span class="chip chip-mutator">{rule.name.toUpperCase()}</span> {rule.desc}
            </p>
          ) : (
            <p class="dim">No extra rule on this floor. The audience votes one in at every intermission.</p>
          )}
          <h3>THE SEASON</h3>
          <Standings game={game} />
          <h3>HOW IT WORKS</h3>
          <p class="dim small">
            Fights, kills, close calls, boxes and achievements bring viewers. Doing the same thing over and over, standing about and
            hiding in safe rooms lose them. A tenth of new viewers follow on the spot, and a quarter of the rest follow when you clear
            the floor. Followers carry between floors and pay out Fan Boxes.
          </p>
        </div>
        <div>
          <h3>LIVE</h3>
          {entries.length === 0 && <p class="dim">Quiet so far.</p>}
          <div class="feed-list">
            {entries.map((e) => (
              <div key={e.id} class={`feed-line feed-${e.kind}`}>
                {e.text}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Between floors: the recap, the vote, the bids and what is coming. Takes over the map. */
export function IntermissionScreen({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const im = s.intermission;

  useEffect(() => {
    if (!im) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || activePanel.peek() || consoleOpen.peek()) return;
      const state = game.state.intermission;
      // The Rebrand has the keys until it is done.
      if (!state || rebrandPending(game.state)) return;
      const digit = /^(?:Digit|Numpad)([1-6])$/.exec(e.code);
      if (digit) {
        e.preventDefault();
        const n = Number(digit[1]);
        if (n <= 3) {
          const option = state.options[n - 1];
          if (option) game.dispatch({ type: 'NudgeVote', mutatorId: option.id });
        } else {
          const offer = state.offers[n - 4];
          if (offer) game.dispatch({ type: 'SignSponsor', sponsorId: offer.id });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, im !== null]);

  if (!im || s.mode !== 'intermission') return null;
  if (rebrandPending(s)) return <RebrandScreen game={game} />;
  const winner = voteWinner(im.options);
  const theme = themeById(im.nextThemeId);
  const current = sponsorDef(s.party.sponsor?.id);
  const gained = im.followersAfter - im.followersBefore;
  const canNudge = im.nudge > 0 && !im.nudged;

  return (
    <div class="intermission">
      <div class="intermission-inner">
        <div class="intermission-title">INTERMISSION</div>
        <div class="intermission-sub">
          Floor {im.fromDepth} cleared with {formatClock(im.remainingMs)} on the clock
        </div>

        <div class="im-recap">
          <span>
            <b>{im.recap.kills}</b> kills
          </span>
          <span>
            <b>{im.recap.fights}</b> fights
          </span>
          <span>
            <b>{im.recap.damageTaken}</b> damage taken
          </span>
          <span>
            <b>{im.recap.achievements}</b> achievements
          </span>
          <span>
            <b>{im.recap.boxes}</b> boxes
          </span>
          <span>
            <b>{count(im.viewers)}</b> viewers at the bell
          </span>
          <span class="info-good">
            <b>+{count(gained)}</b> followers ({count(im.followersAfter)})
          </span>
          <span class="info-good">
            <b>+{im.timeBonus}</b> credits for time left
          </span>
        </div>
        {im.rebrand && (
          <div class="info-good">
            Rebranded: {leaderOf(s).name} is now a {buildTitle(leaderOf(s))}. C for the character sheet, K for what you can now do.
          </div>
        )}
        {im.taken && <div class="info-bad">The Fine Print: the shop came to collect, and took your {im.taken}.</div>}

        <h3>THE SEASON SO FAR</h3>
        {(im.rivalNews ?? []).map((line) => (
          <div key={line} class="feed-line feed-rival">
            {line}
          </div>
        ))}
        <Standings game={game} />

        <h3>THE AUDIENCE VOTE: ONE RULE FOR FLOOR {im.fromDepth + 1}</h3>
        <div class="im-cards">
          {im.options.map((o, n) => {
            const def = mutatorDef(o.id)!;
            const leading = winner?.id === o.id;
            return (
              <div key={o.id} class={`im-card${leading ? ' leading' : ''}`}>
                <div class="im-card-head">
                  <span class="im-card-name">{def.name}</span>
                  <span class="im-share">{o.share}%</span>
                </div>
                <div class="bar-track">
                  <span class={`bar-fill ${leading ? 'bar-vote-lead' : 'bar-vote'}`} style={{ width: `${Math.min(100, o.share)}%` }} />
                </div>
                <div class="im-desc">{def.desc}</div>
                <div class="dim small">"{def.pitch}"</div>
                <button class="btn" disabled={!canNudge} onClick={() => game.dispatch({ type: 'NudgeVote', mutatorId: o.id })}>
                  <span class="key">{n + 1}</span>{' '}
                  {im.nudged === o.id ? `Pushed +${im.nudge}` : im.nudged ? 'Vote used' : im.nudge > 0 ? `Push +${im.nudge} points` : 'Nobody listens yet'}
                </button>
                {leading && <div class="im-tag">WINNING</div>}
              </div>
            );
          })}
        </div>
        <div class="dim small">
          The biggest share wins. Your followers can push one option, once: 1 point for every 60 followers, up to 45.
        </div>

        {im.offers.length > 0 && (
          <>
            <h3>SPONSORS BIDDING</h3>
            {current && (
              <div class="info-warn small">
                You are signed with {current.name}. Signing with someone else ends that deal, and they take their gear back.
              </div>
            )}
            <div class="im-cards">
              {im.offers.map((o, n) => {
                const def = sponsorDef(o.id)!;
                const signed = im.signed === o.id;
                return (
                  <div key={o.id} class={`im-card${signed ? ' leading' : ''}`}>
                    <div class="im-card-head">
                      <span class="im-card-name show-sponsor">{def.name}</span>
                    </div>
                    <div class="dim small">"{def.slogan}"</div>
                    <div class="im-desc">{def.pitch}</div>
                    <div class="im-term">
                      <span class="dim">Wants:</span> {def.want.text} Every {def.want.goal} pays a{' '}
                      <span style={{ color: TIER_COLORS[o.tier] }}>{TIER_NAMES[o.tier]}</span> Sponsor Box.
                    </div>
                    <div class="im-term info-warn">
                      <span class="dim">Clause:</span> {def.clause.text}
                    </div>
                    <div class="im-term">
                      <span class="dim">On signing:</span> {o.bonus} credits, {giftNames(def.gifts)}
                    </div>
                    <button class="btn" disabled={!!im.signed} onClick={() => game.dispatch({ type: 'SignSponsor', sponsorId: o.id })}>
                      <span class="key">{n + 4}</span> {signed ? 'Signed' : im.signed ? 'Signed elsewhere' : 'Sign'}
                    </button>
                  </div>
                );
              })}
            </div>
            <div class="dim small">
              Signing is optional. Break the clause and the sponsor leaves with their gear, a quarter of your followers and a tenth of
              your viewers.
            </div>
          </>
        )}

        <h3>NEXT</h3>
        <div class="im-next">
          <span class="im-card-name">
            Floor {im.fromDepth + 1}: {theme.name}
          </span>{' '}
          <span class="dim">{theme.blurb}</span>
        </div>

        <div class="im-continue">
          <button class="btn btn-go" onClick={() => game.dispatch({ type: 'Continue' })}>
            <span class="key">Enter</span> Take the stairs
          </button>
          <span class="dim small">I, C, K, B, T and F still open their panels. Boxes stay shut until a safe room.</span>
        </div>
      </div>
    </div>
  );
}
