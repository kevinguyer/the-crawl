import { pollChoice, POLL_KIND_NAMES } from '../content/polls';
import type { Game } from '../core/game';
import { pollLeader, pollPitch, POLLS_PER_FLOOR, pollShares } from '../sim/polls';
import { segmentDef } from '../content/segments';
import { leaderOf } from '../core/types';
import { bearing, segmentPitch, segmentTarget } from '../sim/segments';
import { activePanel, gameVersion } from './signals';

/** The floor's set piece, while it runs: what it is, how long is left, and which way to go. */
export function SegmentTracker({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const seg = s.segment;
  const def = segmentDef(seg?.id);
  if (!seg || !def) return null;
  const target = segmentTarget(s);
  return (
    <section class="panel ballot segment">
      <h2>
        {def.name.toUpperCase()} <span class="ballot-clock">{Math.max(0, Math.ceil(seg.leftMs / 1000))}s</span>
      </h2>
      <div class="small">{segmentPitch(def, s.floor.depth)}</div>
      {target && (
        <div class="segment-where">
          {seg.targetName ? `The ${seg.targetName}` : 'The crate'}: {bearing(leaderOf(s).pos, target)}
        </div>
      )}
      {(seg.id === 'sweeps' || seg.id === 'night_special') && <div class="segment-where">Kills so far: {seg.kills}</div>}
    </section>
  );
}

/** The ballot in the side panel while the lines are open: who is winning, and how long is left. */
export function Ballot({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const poll = s.poll;
  if (!poll) {
    if ((s.blackoutMs ?? 0) <= 0) return null;
    return (
      <section class="panel ballot">
        <h2>LIGHTS OUT</h2>
        <div class="dim small">The audience voted for it. {Math.ceil(s.blackoutMs! / 1000)} seconds.</div>
      </section>
    );
  }
  const shares = pollShares(poll);
  const lead = pollLeader(poll);
  return (
    <section class="panel ballot ballot-live" onClick={() => (activePanel.value = 'vote')} title="The audience is voting on what happens to you. V for the ballot.">
      <h2>
        THE PHONE-IN <span class="ballot-clock">{Math.max(0, Math.ceil(poll.leftMs / 1000))}s</span>
      </h2>
      {poll.options.map((o, i) => {
        const def = pollChoice(o.id)!;
        return (
          <div key={o.id} class={`ballot-row kind-${def.kind}${i === lead ? ' leading' : ''}`}>
            <span class="ballot-fill" style={{ width: `${shares[i]}%` }} />
            <span class="ballot-name">
              {def.name}
              {poll.leaned === o.id ? ' ★' : ''}
            </span>
            <span class="ballot-share">{shares[i]}%</span>
          </div>
        );
      })}
      <div class="dim small">
        <span class="key">V</span> {poll.leaned ? 'Your followers have voted.' : poll.lean > 0 ? `Lean on it (+${poll.lean} points, once)` : 'The ballot'} · kills win them over
      </div>
    </section>
  );
}

/** The ballot in full: what each option does, and the one push the crawler's followers get. */
export function VoteBody({ game }: { game: Game }) {
  gameVersion.value;
  const s = game.state;
  const poll = s.poll;
  if (!poll) {
    return (
      <div>
        <p class="dim">
          No vote is open. Up to {POLLS_PER_FLOOR} times a floor the audience is asked what should happen to you: something kind, something cruel, or
          something to the clock. The lines stay open for thirty seconds of floor time.
        </p>
        <p class="dim">
          Kills while the lines are open win votes for the kind option, and so does finishing a fan request. Boring them wins votes for the cruel one.
          Your followers can be put behind one option, once a vote: the more of them, the harder the push.
        </p>
        <p class="dim small">Votes held on this floor: {s.pollsRun ?? 0}.</p>
      </div>
    );
  }
  const shares = pollShares(poll);
  const lead = pollLeader(poll);
  const can = !poll.leaned && poll.lean > 0;
  return (
    <div class="vote">
      <p>
        The audience is deciding what happens to you. <b>{Math.max(0, Math.ceil(poll.leftMs / 1000))} seconds</b> of floor time left (stopped while you
        read this). Whatever is in front when the lines close, happens.
      </p>
      {poll.options.map((o, i) => {
        const def = pollChoice(o.id)!;
        return (
          <div key={o.id} class={`vote-option kind-${def.kind}${i === lead ? ' leading' : ''}`}>
            <div class="vote-head">
              <span class="vote-kind">{POLL_KIND_NAMES[def.kind]}</span>
              <span class="vote-name">{def.name}</span>
              <span class="vote-share">
                {shares[i]}%{i === lead ? ' · IN FRONT' : ''}
              </span>
            </div>
            <div class="ballot-row">
              <span class="ballot-fill" style={{ width: `${shares[i]}%` }} />
            </div>
            <div class="vote-foot">
              <span class="dim">{pollPitch(def, s.floor.depth)}</span>
              <button class="btn small" disabled={!can} onClick={() => game.dispatch({ type: 'PollLean', optionId: o.id })}>
                <span class="key">{i + 1}</span> {poll.leaned === o.id ? 'Your followers are behind this' : `Lean on it (+${poll.lean})`}
              </button>
            </div>
          </div>
        );
      })}
      <p class="dim small">
        {poll.leaned
          ? 'You have had your one push for this vote.'
          : poll.lean > 0
            ? `Your followers are worth ${poll.lean} points, once. Kills before the lines close win votes for the kind option.`
            : 'Nobody is listening to you yet: you need followers before you can lean on a vote. Kills before the lines close win votes for the kind option.'}
      </p>
    </div>
  );
}
