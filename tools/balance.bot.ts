import { test } from 'vitest';
import { Game } from '../src/core/game';
import { attachNarrator } from '../src/systems/narrator';
import { BOT_PROFILES, playRun, summarize, type BotResult } from '../src/tools/bot';

// Node's own types are not installed; this is all of them that is needed here.
declare const process: { env: Record<string, string | undefined> };

const runs = Number(process.env.BOT_RUNS ?? 100);
const which = process.env.BOT_PROFILE ?? 'both';
const prefix = process.env.BOT_SEED ?? 'bot';
const kit = process.env.BOT_KIT ?? 'standard';

test(`${runs} runs`, () => {
  const out: string[] = [];
  for (const name of which === 'both' ? ['skilled', 'novice'] : [which]) {
    const profile = BOT_PROFILES[name]!;
    const results: BotResult[] = [];
    const started = Date.now();
    let ticks = 0;
    // How often BARKER says the very same line twice in one run (docs/PRD.md section 3).
    let spoken = 0;
    let worstRepeat = 0;
    let runsOverTwo = 0;
    for (let n = 0; n < runs; n++) {
      const said = new Map<string, number>();
      const r = playRun((seed) => Game.newRun(seed, { kit }), `${prefix}-${n}`, profile, {
        setup: (game) => {
          attachNarrator(game);
          game.events.on('NarratorSpoke', (e) => {
            const key = e.line ?? e.text;
            said.set(key, (said.get(key) ?? 0) + 1);
          });
        },
      });
      results.push(r);
      ticks += r.ticks;
      const most = Math.max(0, ...said.values());
      spoken += [...said.values()].reduce((a, b) => a + b, 0);
      worstRepeat = Math.max(worstRepeat, most);
      if (most > 2) runsOverTwo++;
    }
    const secs = (Date.now() - started) / 1000;
    out.push(summarize(results));
    out.push(`  narrator: ${Math.round(spoken / runs)} lines a run; most times one line was said in a run: ${worstRepeat}; runs with a line said more than twice: ${runsOverTwo}`);
    out.push(`  speed: ${Math.round(ticks / secs).toLocaleString('en-US')} ticks a second (${(secs / runs).toFixed(1)}s a run)`);
  }
  const report = out.join('\n');
  console.log('\n' + report);
});
