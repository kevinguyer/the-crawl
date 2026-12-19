# The Crawl

A browser roguelike set on a televised death-dungeon. Design: [docs/PRD.md](docs/PRD.md).

Current state: **milestone M7 (tuned and ready to host), version 0.7.0**. Each floor is generated in districts with
doors, locked vaults, keys, a safe room and things living on it. You explore in real time
under fog of war; when something notices you (or you jump it) the floor clock stops and the
fight is played in turns on the same map, with action points, to-hit chances shown before
you commit, cover and status effects. There is gear to find and wear, including items that
bend the rules, consumables to throw and drink, 113 achievements that pay out in loot boxes
(which only open in safe rooms, and are lost if you die first), and BARKER, the narrator,
who has an opinion about all of it and remembers your last crawler.

It is all on television. Spectacle brings viewers, and repetition, dawdling and hiding
lose them; some viewers follow, followers send Fan Boxes and move the audience vote, and
fans ask for things. Between floors there is an intermission: a recap, a vote on one extra
rule for the next floor, and (from floor 3) sponsors bidding to put their name on you, each
with something it wants and one thing it will not stand for. Safe rooms have a shop, a
workbench and a bed. In the last ninety seconds the floor falls away toward the
stairwells. Five floors. The run is saved in the browser as you go.

Your crawler is a build. Levels pay attribute points and, every third level, a perk that
changes a rule. Fourteen skills go up by doing the thing and unlock techniques. Spells are
learned from tomes and cost Mana; gadgets work while you carry them and cost Charge; scrap
off the dead builds things at a workbench. After floor 3 comes the Rebrand: the show reads
how you have been playing and offers four species and four classes, one of each a joke.
You pick one of each, for good.

There are seven themes, and each floor is one of them with a rule of its own: ticket
queues that make you invisible, undergrowth that burns, stage lights, conveyors and ice, a
tide, a street with house rules, steam valves. Some mobs are elites with one extra trick,
some lie in wait, every floor has an optional district boss, and from floor 2 a floor boss
stands on the nearest stairs.

A run ends on a title screen. It is scored for fame, the next crawler inherits an Estate
Box with one thing the last one owned, the dead go on the Memorial Wall, and what you have
done across all your runs unlocks starting kits, species, classes and sponsors. Everything
the browser remembers can be exported to one file and imported again.

A first run comes with BARKER's orientation: short, contemptuous tips that appear when the
thing they are about does, and stop after that run. Options (`O`, the title screen, or the
pause menu on `Esc`) change the size of the text and panels, the size of the map tiles, a
colour-blind palette and reduced motion. The whole game can be played from the keyboard
or with the mouse.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install dependencies (once) |
| `npm run dev` | Run locally at http://localhost:5173 with the developer console enabled |
| `npm test` | Run the test suite |
| `npm run typecheck` | Type-check without building |
| `npm run build` | Type-check, then build the static site into `dist/` |
| `npm run preview` | Serve the built `dist/` locally at http://localhost:4173 |
| `npm run bot` | Have the headless bot play seeded runs and print balance figures (see below) |

## Deploying

The game is a static site: no server code, no accounts, no analytics, and no network
requests once the page has loaded.

1. `npm install`, then `npm run build`.
2. Copy everything in `dist/` to any static host: a folder on a web server, GitHub Pages,
   Netlify, an S3 bucket, a USB stick with a web server on it.

Asset paths are relative, so it works from a subfolder (`https://example.com/games/crawl/`)
as well as from the root. The build is one page, one stylesheet and three scripts, about
215 kB gzipped in all. The scripts and stylesheet have a hash in their names and can be
cached for ever; `index.html` should be served with a short or no cache so a new build is
picked up. `npm run preview` serves the built files locally to check them first.

For GitHub Pages there is a workflow in `.github/workflows/pages.yml` that builds and
publishes `dist/` on every push to `main`. It needs one setting in the repository first:
Settings > Pages > Source: "GitHub Actions".

Players' progress (lifetime record, options, the run in progress) lives in their browser's
IndexedDB for the address the game is served from. Moving the game to a different address
starts everybody from nothing unless they export a backup first and import it at the new
one. `?seed=anything` starts a specific run; `?dev` turns on the developer console.

## BARKER's voice

BARKER can read aloud his achievement announcements and his commentary on the big moments of
a run (its start and end, deaths, bosses, the rebrand, the timer, intermissions, mutators, floor
rules, sponsors) where the line names nothing but the crawler; `VOICED_MOMENTS` in
`src/content/voiceLines.ts` is the list. He also reads the floor-arrival lines written for one
theme, and lines that say the floor's number have a recording for each floor they can be said
on. The rest of his chatter stays text. The recordings are made ahead of time
with ElevenLabs text-to-speech by `tools/voice.mjs` and live in `public/voice/`, with a
`manifest.json` the game reads. A build without them is a build where he is text only.

- `npm run voice -- --dry` lists what would be made and how many characters it costs.
- `npm run voice -- --limit 3` makes the first three, to hear the voice.
- `npm run voice` makes everything that is missing. Run it again after rewording a line:
  only that line is made again, and its old file is deleted.
- `npm run voice -- --manifest` makes nothing and needs no key: it lists in the manifest
  whatever recordings are already in `public/voice/` under the names `--dry` prints. Use it
  after dropping in recordings made some other way, such as with ElevenLabs' own tools.

It needs `ELEVENLABS_API_KEY` in the environment or in `.env.local` (git-ignored); a key
with Text to Speech permission is enough. `VOICE_ID`, `VOICE_MODEL`, `VOICE_FORMAT` and
`VOICE_SETTINGS` change the voice, model, file format and delivery; the top of the script
has the details. A recording cannot say the crawler's name, so the voice says "crawler"
where the text has one. In the game, Options has the voice on/off and its volume; bleeping
the swearing turns the voice off, because the recordings are not bleeped.

## The balance bot

`npm run bot` plays whole runs without a browser and prints, for each floor, how many
runs cleared it or died there, levels, credits, what killed them and how the bosses did.
It is how the M7 numbers were tuned and how soft-locks were found.

| Variable | Default | Meaning |
|---|---|---|
| `BOT_RUNS` | 100 | Runs per profile |
| `BOT_PROFILE` | both | `skilled` (ambushes, dodges telegraphs, heals early, shops), `novice` (none of that, wastes turns) or `both` |
| `BOT_SEED` | bot | Seeds are `<prefix>-0`, `<prefix>-1`, ... so a batch can be repeated exactly |
| `BOT_KIT` | standard | Starting kit |

In PowerShell: `$env:BOT_RUNS = 40; npm run bot`. In a POSIX shell: `BOT_RUNS=40 npm run bot`.

The bot is a stand-in, not a person: it never gets bored, never misreads a tooltip and
never has a clever idea. Its win rates are for comparing one set of numbers with another,
not a promise about how hard the game is for people.

## Controls

- Arrows, WASD or numpad: move. Click the map: walk to an explored tile.
- Walk into a door to open it. Locked doors need the key with the same colour and shape.
- `Z`: sneak. Half speed, things notice you from much closer, and sleepers do not wake.
- Enter or `>`: take a stairwell (also a way out of a fight, on your own turn). `?`: help.
- In a fight: a move key steps one tile or attacks what is there; click a hostile to
  attack it or a highlighted tile to walk there; Space ends your turn, and unspent action
  points reduce the damage you take until your next one. Hover a hostile to see your odds.
- Walk over things to pick them up. `I`: inventory (arrows to pick, Enter to equip, take
  off or use, `X` to drop). `1` to `6`: use the consumable on that hotbar key; thrown ones
  put a cursor on the nearest target (Enter throws, Tab picks another, or click a tile;
  Esc cancels).
- `X` or right-click: look mode, the keyboard's mouse. Move keys move a cursor, Tab jumps
  to the next thing in view (hostiles first, nearest first), Enter does what a click on
  that tile would do, Esc puts it away.
- On the map, `!` on a mob means it has noticed you and `z` means it is asleep. Hatched
  tiles are about to be hit; a single stroke means the floor there is about to fall.
- `Esc` with nothing open: pause. The clock stops and the map is hidden. `O`: options.
- `Space` out of a fight: ad break. The clock, the audience and everything on the floor stop,
  with the map and the log still up, until you do something. Any open panel stops them too,
  so boxes and the log can be read at leisure.
  `G`: put away the tip on screen.
- Safe rooms have a tinted, outlined floor. The clock stops inside, nothing hostile can come in, and
  `B` opens your boxes there. `E` is the room's services: a shop that never restocks, a
  workbench (identify for nothing, refit and tinker for credits) and one rest.
- `F`: The Feed (viewers, followers, hype, the fan request, your sponsor, the voted rule).
  `T`: achievements.
- Intermission: `1` to `3` push the audience vote (once), `4` to `6` sign with a sponsor,
  Enter goes down.
- `C`: character. Spend attribute points with `1` to `5`, pick a perk with `1` to `3` when
  one is on offer, and see skills, techniques and how the show reads your play style.
- `K`: abilities (spells, gadgets, class abilities). `Shift`+`1` to `9` uses one without
  opening the panel; aimed ones then want a click on the map (Esc cancels). Using one on
  something that has not noticed you starts the fight on your terms.
- `P`: pick a locked door next to you. A fumble costs 15 seconds of the clock.
- `E`, Craft tab: build from recipes with scrap, take bag items apart, experiment for new
  recipes (`X`), buy Charge back (`G`).
- The Rebrand, after floor 3: `1` to `4` select a card, Enter commits. Species, then class.
- `M`: floor map. `R`: Key Ring. `L`: log.
- Title screen: `1` to `9` or the arrows pick a starting kit, Enter starts. It also has the
  Memorial Wall, the unlock list, an optional seed, and Export backup / Import backup.
- Walk into a ticket dispenser or a steam valve to use it. A valve vents the way its arrow
  points and costs 2 AP in a fight. The chip next to the clock is the floor's rule and what
  it is doing; hover it to read the rule.
- A coloured ring is an elite, a gold ring is a boss; hover either to read what it does.
- An Estate Box opens anywhere with `B`. `N` after a run goes back to the title screen.
- `?` also has the options: how much BARKER talks, whether his swearing is bleeped, a
  button to abandon the run, the backup buttons and the Memorial Wall.
- `` ` ``: developer console (dev builds, or add `?dev` to the URL). Type `help`.
  For combat: `mobs`, `spawn <id>`, `heal`, `killall`. For loot: `give <item>`, `items`,
  `box [tier] [n]`, `ach [id]`, `safe`. For the show: `viewers`, `followers`, `credits`,
  `mutator [id]`, `sponsor [id]`, `request [id]`, `intermission`, `shop`. For builds:
  `xp <n>`, `attr <name> <n>`, `skill [id] [level]`, `perk [id]`, `learn [id|all]`,
  `species [id]`, `class [id]`, `scrap <n>`, `refill`, `style`. For floors: `theme [id]`,
  `boss [id]`, `elite [affix] [mob]`, `rule <tide|pressure|ticket|fire|house>`.
- The run is saved on arriving at a floor, in safe rooms and at intermissions, and picked
  up again when the page is opened. `?seed=anything` in the URL starts that specific run
  instead, straight away, with the standard kit and nothing locked.

## Layout

```
src/core/      state, commands, events, seeded RNG, save format   (no DOM)
src/sim/       field of view, pathfinding, collapse, combat, mob behaviour, gear maths,
               loot rolls, item actions, the achievement engine, the audience (viewers,
               requests, sponsors), safe-room services, the intermission, levelling and
               skills, the ability engine, crafting, telemetry, the Rebrand, theme rules,
               elites and bosses, fame and the Estate Box  (no DOM)
src/gen/       floor generator, mob placement, and the validation every floor must pass
src/systems/   listeners on game events: the narrator director, the between-runs profile
               (unlocks, estate, Memorial Wall), autosave, backup export and import
src/content/   data: themes, keys, mobs, status effects, items, affixes, achievements,
               narrator lines, mutators, fan requests, sponsors, shopkeepers, skills,
               perks, abilities (spells, gadgets, class kits), species, classes, recipes,
               elite affixes, bosses, starting kits, lifetime unlocks
src/render/    canvas glyph renderer
src/ui/        HUD, panels, input (keys, look mode, pause), options, first-run tips,
               developer console (Preact)
src/app/       boot, frame loop and frame timings, browser storage, dev commands, crash
               screen, version stamp
src/tools/     the headless bot that plays seeded runs (no DOM)
tools/         balance.bot.ts, the runner behind `npm run bot`
tests/         simulation, combat, items, boxes, achievements, narrator, the show,
               services, builds, generator, RNG and save tests, m6.test.ts for theme
               rules, elites, bosses, legacy, the profile and backups, and m7.test.ts for
               the bot, the tuned numbers, ice routes, tips, options and keyboard play
```

The simulation in `src/core` never touches the browser: it takes commands, advances in
fixed 50 ms ticks, and emits events. Everything on screen is a listener.
