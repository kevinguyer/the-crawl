import { defineConfig } from 'vitest/config';

// `npm run bot`: a few hundred seeded runs played by the rule-following bot in src/tools/bot.ts.
// BOT_RUNS (default 100), BOT_PROFILE (skilled, novice or both), BOT_SEED (a prefix for the seeds).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tools/**/*.bot.ts'],
    testTimeout: 3_600_000,
    silent: false,
    disableConsoleIntercept: true,
  },
});
