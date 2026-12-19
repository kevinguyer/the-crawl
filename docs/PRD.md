# The Crawl — Product Requirements Document

**Version:** 0.1 (draft for review)
**Date:** 2026-12-17
**Status:** Ready for build planning

---

## 1. Summary

**The Crawl** is a browser-based, glyph-rendered roguelike in the "televised death-dungeon" LitRPG genre. The player is a *crawler*: unwilling talent on the galaxy's most-watched bloodsport broadcast. Each floor is procedurally generated around a theme, and each floor collapses on a timer, so the player must find a stairwell down before the clock runs out. Exploration is real-time on a tile grid; when a fight starts the game shifts to turn-based tactical combat on the same map.

Around that core loop sit the systems that make the genre fun: a crude, snarky AI announcer who narrates everything you do; achievements that pay out in loot boxes; rule-bending loot; a live viewer count that turns into fan and sponsor boxes; safe rooms; and a floor-3 "Rebrand" where the crawler picks a species and class from options shaped by how they have played so far.

Runs are expected to end in death. A small carry-forward (an **Estate Box** plus lifetime unlocks) makes each death feed the next attempt.

### Decisions already made

| Topic | Decision |
|---|---|
| V1 scope | Floors 1–5 with **every** core system working. Floors 6–18 arrive later as data-only content packs. |
| Narrator | Hand-authored template library with variable slots. No LLM, no network calls. |
| Hosting | Static site only. Saves live in the browser, with export/import. |
| Floor timer | Real-time countdown during exploration; **paused in combat and in safe rooms**. |
| Combat | Turn-based, tactical, action-point based, on the exploration map (no separate battle screen). |
| Floor length | About 15 minutes of play per floor. |
| Carry-forward | Estate Box (tier reflects the previous run) plus lifetime unlocks of races, classes and starting kits. |
| Tone | Crude, R-rated dark comedy. |
| Party | Single crawler in V1; the data model and combat loop are party-ready. |

### Originality rule

The Crawl is an **original setting** in a shared genre. It takes genre mechanics (a broadcast dungeon, an announcer, loot boxes, sponsors, safe rooms) and none of the names, characters, factions, creatures, floors, items or text of any existing book or game. All content written for this project, including narrator lines, must be original. This is a requirement on every content file, not just a note here.

---

## 2. Setting

You died. That was supposed to be the end of it, but your insurer sold your consciousness licence to **Omnivore Entertainment Combine**, and Omnivore has printed you a fresh body and dropped you into **the Stack**: eighteen floors of engineered dungeon, broadcast live to several trillion viewers.

- **The show** is called *The Crawl*. It is in its umpteenth season and its ratings are slipping, which is why the producers keep making it nastier.
- **BARKER** is the show's announcer AI: a carnival barker with root access. It narrates your achievements, your loot and your failures, and it does not like you. It is the voice of the whole game.
- **Crawlers** are reprinted dead people. Each new run is a new *print* of a new unlucky person. This is why death is permanent for the crawler but the player keeps going.
- **The Rebrand** happens on floor 3: Omnivore's marketing department decides your stock human body tests poorly and reprints you as something more marketable. You choose from what they offer.
- **The Estate** is what a dead crawler leaves behind. Omnivore's legal department is obliged to pass a box of it to the next print. They resent this.
- **Viewers, fans and sponsors** are real forces in the fiction: viewers tune in when you are entertaining, fans mail you boxes, and brands sponsor you once you are worth being seen with.

The tone is gallows humour: bureaucratic cruelty, corporate cheerfulness, gore played for laughs, frequent profanity.

---

## 3. Goals and non-goals

### Goals

1. A complete, fun, replayable 5-floor run that takes 60–90 minutes and usually ends in death.
2. Every system in the genre fantasy is present in V1, even if content volume is modest: boxes, achievements, viewers, sponsors, safe rooms, Rebrand, tech, magic, perks, narrator, carry-forward.
3. "One more run" pull: each run should produce at least one story worth telling (an absurd item, a close escape, a humiliating death narrated by BARKER).
4. Content is data. Adding a theme, mob, item, achievement or narrator line never requires touching engine code.
5. Deployable by copying a folder to any web server.

### Non-goals for V1

- Floors 6–18 (architecture supports them; content does not exist yet).
- Controllable party members (hooks only, see §14).
- Accounts, cloud saves, leaderboards, multiplayer.
- Mobile/touch layouts. V1 is desktop: keyboard plus mouse, minimum 1280×720.
- Sound and music beyond a small set of UI/combat blips (nice-to-have).
- LLM-generated narration (the narrator interface allows it later).

### Success criteria for V1

- A new player reaches a stairwell on floor 1 without reading external instructions.
- Median floor time is 12–18 minutes in playtests.
- A skilled player clears floor 5 in roughly 1 of 5 attempts; a new player in roughly 1 of 20.
- In a full run the player hears no repeated narrator line for the same trigger more than twice.
- The same seed produces the same floors, loot and offers (deterministic).
- Steady 60 fps on a mid-range laptop; initial load under 2 MB gzipped.

---

## 4. Core loop

```
        ┌──────────────────────────────────────────────────────────┐
        │  ARRIVE on floor  →  theme reveal, timer starts          │
        │       ↓                                                   │
        │  EXPLORE (real time)  ⇄  FIGHT (turn-based, clock paused) │
        │       ↓                         ↓                         │
        │  earn achievements, boxes, viewers, XP, loot              │
        │       ↓                                                   │
        │  SAFE ROOM (clock paused): open boxes, shop, craft, rest  │
        │       ↓                                                   │
        │  find a STAIRWELL before the floor collapses              │
        │       ↓                                                   │
        │  INTERMISSION: recap, level-ups, sponsor offers, next     │
        │  theme vote                                               │
        └───────────────→ next floor (harder) ─────────────────────┘
                 death at any point → Estate Box → new crawler
```

The central tension on every floor: **the stairwell is the only thing you need, and everything else you want costs time.**

---

## 5. Game systems

### 5.1 Floors, themes and generation

**Structure of a floor**

- Tile grid, roughly 80×50 on floor 1 growing to about 110×70 by floor 5.
- Built from 3–5 **districts** (clusters of rooms sharing a sub-flavour of the theme), connected by corridors, with loops so there is rarely only one route.
- Guaranteed contents: 1 entry point, 2–3 stairwells (at least one far from the entry), 1–2 safe rooms, 1 district boss, several locked rooms and vaults, 1 optional "bad idea" room (high risk, high reward, clearly signposted).
- From floor 2 on, one stairwell is **guarded** by the floor boss and the others are distant, hidden or locked. Killing the boss is optional but lucrative.

**Themes**

A theme is a data bundle: tile palette and glyph set, room templates, hazard set, mob roster, boss roster, loot bias, ambient narrator lines, and one **signature rule** that changes how the floor plays.

V1 ships a pool of **7 themes**; each run draws 5, constrained by depth band, so runs differ. Floor 1 is always drawn from the gentlest band.

| Theme | Depth band | Flavour | Signature rule |
|---|---|---|---|
| **Intake & Processing** | 1 | A dead bureaucracy: waiting rooms, form-filing golems, vending machines that bite. | Take-a-number dispensers: holding a ticket makes clerks ignore you until it is "called". |
| **The Overgrowth** | 1–2 | A hydroponics deck that won. Fungus, vines, pollinators the size of dogs. | Spore clouds drift in real time; fire spreads through vegetation. |
| **Backlot** | 2–3 | Abandoned studio sets from cancelled seasons. Props, stunt creatures, a director who will not yell cut. | Stage lights: lit tiles double viewer gain and remove stealth. |
| **Coldchain** | 2–4 | A frozen logistics hub of conveyors and sorting drones. | Conveyors move everything on them, in and out of combat. Ice tiles slide. |
| **Low Tide** | 3–5 | A flooded boardwalk and arcade. Rust, eels, prize machines. | The water level rises and falls on a cycle, opening and closing routes. |
| **Foreclosure Row** | 3–5 | Suburban cul-de-sacs being repossessed mid-occupancy. Lawn ornaments, HOA enforcers. | Break a house rule (posted on signs) and the whole street aggros. |
| **The Boiler Cathedral** | 4–5 | Industrial steamworks worshipped as a church. | Pressure valves: venting steam damages everything in a line; unvented pressure explodes. |

**Generation requirements**

- Fully seeded and deterministic (run seed → floor seed → everything).
- Validation pass on every generated floor; regenerate on failure:
  - every stairwell and safe room is reachable from the entry without keys, or the required key is reachable first;
  - the shortest entry-to-nearest-stairwell walk takes no more than 35% of the floor timer at base speed;
  - no room is sealed without a matching key, switch or breakable wall.
- Content density is driven by a **difficulty budget** per floor (see §5.12).

**Keys and locks.** Keys, keycards, tokens and quest oddities live on a separate **Key Ring** (not in the inventory, weightless). Locks are colour- and glyph-coded on the map. Door keys only fit the floor they were found on and are dropped on descent. Some locks can be bypassed by skill (lockpicking, hacking) or force (explosives), each with a cost.

### 5.2 The collapse timer

- Each floor has a countdown, shown permanently in the HUD. Target values: about **11:00 on floor 1 rising to 13:00 on floor 5** of exploration clock, which with combat produces roughly 15 minutes of play.
- The clock **runs** during exploration, including while inventory and other panels are open outside a safe room.
- The clock **pauses** during combat, inside safe rooms, during box openings and narrator set-pieces, and in the pause menu.
- Escalation, announced by BARKER:
  - **T-3:00** — warning. The map starts to shudder; music and palette shift.
  - **T-1:30** — **liquidation** begins: tiles collapse inward from the districts farthest from the stairwells, in real time, destroying loot and killing anything on them.
  - **T-0:00** — the floor is gone. Any crawler still on it dies.
- **Leaving early pays a little, staying pays more.** Unused time converts to a small credit bonus at intermission. Exploring earns more than leaving, but only if you survive it. This is intended as the main risk decision of each floor.
- Some loot and perks bend the timer (add time, freeze it once, make collapse start later, make it start *sooner* in exchange for power).

### 5.3 Exploration mode (real time)

- Tile-to-tile movement with held-key repeat (WASD/arrows/numpad, 8-directional), and click-to-travel with pathfinding. Travel is interrupted when anything hostile comes into view.
- Mobs act in real time on a fixed simulation tick: wandering, patrolling, sleeping, guarding.
- **Field of view** with fog of war; explored tiles stay on the map dimmed.
- **Noise and light** drive detection. Running, fighting, breaking things and explosions make noise that pulls mobs. Sneaking (toggle) is slower and quieter.
- **Interactables:** doors, chests, terminals, switches, vending machines, traps (detect/disarm/trigger deliberately), breakable walls, theme-specific props.
- **Hazards** tick in real time: fire spread, gas, rising water, conveyors, collapsing tiles.
- A manual **tactical pause** is *not* available in exploration (the clock is the point). The pause menu hides the map.

### 5.4 Combat mode (turn-based tactical)

**Entering combat.** Combat starts when a hostile notices the crawler or the crawler attacks. The clock stops, a banner drops, and all aware hostiles within the engagement radius join. Attacking an unaware enemy grants an **ambush round**.

**Turn structure**

- Initiative order from Finesse plus modifiers, shown as a turn-order strip.
- Each actor gets **action points (AP)** per turn, base 6.

| Action | AP |
|---|---|
| Move one tile | 1 (difficult terrain 2) |
| Basic attack | 3 (light weapons 2, heavy 4) |
| Cast a spell / fire a gadget | 2–5, per ability |
| Use a consumable | 2 |
| Swap weapon set | 1 |
| Interact (door, switch) | 1 |
| Guard (end turn early) | spends the rest; unspent AP becomes damage reduction until next turn |

**Tactical layer**

- Line of sight and cover: half and full cover from tiles and props.
- To-hit chance and expected damage are shown before committing. No hidden rolls.
- Area effects with previewed templates (cone, line, burst).
- Damage types: **Physical, Fire, Cold, Shock, Toxic, Arcane**, each with resistances and a matching status (Bleed, Burning, Chilled, Stunned, Poisoned, Hexed).
- Environment is a weapon: explosive barrels, conveyors, valves, water plus shock, fire plus vegetation, doors as chokepoints, luring mobs into traps or into each other.
- Mob factions can be hostile to each other.
- Mob **intent telegraphs**: big attacks show their target tiles a turn ahead.

**Leaving combat.** Combat ends when no hostile is aware of the crawler: all dead, or the crawler has broken line of sight and gained distance for two rounds. Reinforcements drawn by noise can join mid-fight.

**Death** is permanent. On death the player sees the cause, BARKER's eulogy, a run recap and the Estate Box calculation.

### 5.5 The crawler: stats, levels, skills, perks

**Attributes**

| Attribute | Drives |
|---|---|
| **Might** | Melee damage, carry capacity, breaking things |
| **Finesse** | Accuracy, dodge, initiative, stealth, lockpicking |
| **Wits** | Mana pool, spell power, tech effectiveness, hacking, trap detection |
| **Grit** | Hit points, resistances, status recovery |
| **Swagger** | Viewer gain, shop prices, sponsor offer quality, some social abilities |

**Resources:** Hit Points, **Mana** (spells), **Charge** (technology), AP (combat only).

**Levelling.** XP from kills, exploration, achievements and floor completion. Each level grants attribute points; every third level grants a **perk pick** (choose 1 of 3). Expected level at the end of floor 5 is about 12–15.

**Skills** improve by use, levels 1–15, each with small passive bonuses and thresholds that unlock techniques. V1 skill list (about 14): Blades, Bludgeons, Polearms, Unarmed, Ranged, Explosives, Gadgetry, Hacking, each magic school (see §5.7), Stealth, Lockpicking, Showmanship.

**Perks** are passive rule changes, sourced from level-ups, race, class, achievements and boxes. They should change decisions, not only numbers. Examples:

- *Rubbernecker* — viewers gained while below 25% HP are tripled.
- *Loss Leader* — the first item bought in each safe room is free; the second costs double.
- *Union Break* — once per floor, the collapse timer pauses for 60 seconds of exploration.
- *Splash Zone* — your area effects no longer hurt you, but always hit one extra tile at random.

### 5.6 Technology

- **Gadgets** are equippable tools that spend Charge: grapnel, tripmine launcher, shock baton, drone decoy, scanner pulse (reveals part of the map), portable cover, jump boots.
- **Charge** recharges at safe-room benches, from battery consumables, and from certain kills and perks.
- **Crafting** at safe-room workbenches: combine salvage into explosives, traps, ammunition, mods. Recipes are discovered by finding schematics or by experimenting (failed experiments are narrated).
- **Mods** socket into weapons, armour and gadgets (a small number of sockets per item).
- **Hacking** turns terminals, turrets, doors, vending machines and some mechanical mobs to your side through a quick risk-based choice, not a minigame.

### 5.7 Magic

- Spells are learned from **tomes** (box loot, shops, drops) and cost Mana. Each spell levels with use, gaining power and sometimes a new behaviour at set levels.
- Four schools in V1, about 6 spells each:
  - **Pyre** — fire and force; raw damage, terrain ignition.
  - **Rime** — cold and control; slows, walls, slick tiles.
  - **Hex** — curses, debuffs, life drain, fear.
  - **Bodge** — utility and nonsense: blink, shrink a door, swap places, conjure a temporary and unreliable ally.
- Mana regenerates slowly in exploration, fully on rest, and through potions and perks.
- **Tech and magic interact** on purpose: shock spells overcharge gadgets, water conducts, fire detonates crafted explosives, a hexed turret misfires.

### 5.8 Equipment and loot

**Slots:** main hand, off hand, head, body, hands, feet, 2 rings, 1 amulet, 2 gadget slots, and a hotbar for consumables and abilities. Two weapon sets, swappable.

**Item anatomy**

- **Base type** (e.g. cleaver, riot shield, lab coat) sets core numbers.
- **Rarity** (matches box tiers, §5.9) sets how many affixes it rolls.
- **Affixes** are prefix/suffix modifiers from pools biased by theme.
- **Signature effect**: Select-tier items and above may carry one **rule-bending** effect. This is where the fun lives.

**Rule-bending loot (examples, all original)**

| Item | Effect |
|---|---|
| **Participation Trophy** (amulet) | Whenever you miss an attack, gain +1 AP next turn. Whenever you hit, lose 5 viewers. |
| **Non-Refundable Sword** | Massive damage. Cannot be unequipped, sold or dropped. Ever. |
| **Boots of Leaving Early** | +30% move speed while the timer is above 50%. −30% below it. |
| **The Fine Print** (ring) | Shop prices are 0. At each intermission, the shop takes one random item back. |
| **Applause Sign** (off hand) | Use: gain viewers equal to the number of enemies that can see you. They can all see you now. |
| **Pocket Stairwell** (consumable) | Places a stairwell. Using it voids all unopened boxes. |
| **Second Opinion** (helmet) | Every to-hit roll is rolled twice. A coin flip decides which one counts. (This changes nothing about the odds; see the M3 note in section 10.) |
| **Legally Distinct Fireball** (tome) | A fireball that is technically a very hot liquid. Extinguishes fires; conducts shock. |
| **Understudy's Mask** | On death, once per run, swap places with the nearest mob instead. You are now that mob's size. |
| **Collapse Insurance** (trinket) | If the floor collapses with you on it, you survive at 1 HP on the next floor with no inventory. |

**Requirements**

- Every item has a short mechanical description and a BARKER flavour line.
- Unidentified items exist from floor 2: usable blind (risky) or identified at a safe room.
- Inventory is weight-limited by Might, with fast compare and one-key equip.
- Loot tables are data-driven and biased by theme, depth, box tier and source.

### 5.9 Loot boxes

Boxes are the primary reward channel. They are **awarded immediately but can only be opened in a safe room**, which makes the safe room a destination and unopened boxes a reason not to die.

**Tiers** (also used as item rarities):

| Tier | Colour | Typical contents |
|---|---|---|
| **Scrap** | grey | Consumables, salvage, credits |
| **Stock** | white | Basic gear, common tomes and schematics |
| **Select** | green | Gear with affixes; first chance of a signature effect |
| **Prime** | blue | Strong gear, guaranteed affixes, good chance of a signature effect |
| **Marquee** | purple | Guaranteed signature effect, perk tokens, rare tomes |
| **Apex** | gold | Run-defining uniques; one or two per successful run at most |

**Sources** (each has its own loot table and presentation):

| Box type | Earned by | Character |
|---|---|---|
| **Crawler Box** | Achievements | The standard. Tier set by the achievement. |
| **Boss Box** | District and floor bosses | Themed to the boss; guaranteed gear. |
| **Fan Box** | Viewer and follower thresholds | Fans send what *they* find funny. Useful, odd, sometimes a prank. |
| **Sponsor Box** | Fulfilling a sponsor's clause | Branded gear with strong effects and strings attached. |
| **Estate Box** | Previous run (§5.14) | Opened at the start of a run. |
| **Apology Box** | Rare; "technical difficulties" events | Omnivore admits no fault. Contents are insultingly small or accidentally amazing. |

**Opening** is a moment: boxes queue up, open one at a time with a short reveal, and BARKER comments on why you earned it and what he thinks of what is inside. A "open all" button exists for impatient players.

### 5.10 Achievements

- Achievements fire on game events and each grants a box. There are two layers:
  - **Run achievements** — can be earned once per run; most of the catalogue.
  - **Lifetime achievements** — tracked across runs; feed unlocks (§5.14).
- Defined entirely in data: `id`, name, description, trigger predicate over the event stream, box tier, narrator line set, hidden flag.
- V1 target: **about 120** achievements, spread across combat style, exploration, stupidity, thrift, cruelty, speed, survival and theme-specific stunts. Many are hidden until earned.
- Achievements should reward *interesting* behaviour and gently mock the rest. Examples (original):

| Achievement | Trigger | Box |
|---|---|---|
| **Customer Service** | Kill a mob with a vending machine | Select |
| **Read the Room** | Enter a boss room at under 10% HP | Stock |
| **Friendly Fire Isn't** | Damage yourself with your own area effect three times on one floor | Scrap |
| **Cutting It Fine** | Take a stairwell with under 5 seconds left | Prime |
| **Pacifist (Technically)** | Clear a floor where every kill was environmental | Marquee |
| **Window Shopper** | Leave a safe-room shop without buying anything, five times | Scrap |
| **It Was Like That When I Got Here** | Cause a chain reaction that kills 5 or more mobs | Prime |
| **Speedrun Any%** | Reach a stairwell with over 70% of the timer left | Select |

### 5.11 Viewers, followers, fans and sponsors

**Viewers** are a live number in the HUD: how many beings are watching you right now.

- **Goes up** for spectacle: stylish or environmental kills, multi-kills, close calls, boss fights, first-time achievements, fighting under stage lights, taking "bad idea" rooms, anything that triggers BARKER.
- **Goes down** for boring television: hiding, long idle periods, repeating the same safe tactic, leaving a floor very early without doing anything.
- Has momentum: a hot streak builds a multiplier that decays.

**Followers** are the sticky fraction of viewers who stay between floors. Followers set your baseline viewers at the start of each floor and are the main input to sponsor quality and to the Estate Box.

**Fan boxes** arrive at follower thresholds. Fans also occasionally send a **request** ("kill the next one with the chair"), which pays out a Fan Box if honoured.

**Sponsors** unlock after the Rebrand (floor 3 intermission).

- At each intermission from floor 3 on, up to 3 sponsors bid. The player signs with one (or none). Offer quality scales with followers and Swagger.
- Each sponsor is a brand with a personality, a **clause** (an ongoing condition) and a reward track of Sponsor Boxes.
- Breaking the clause loses the sponsor, costs followers, and gets you mocked on air.
- V1 ships about 8 sponsors. Examples (original):
  - **Brine & Sons Pickling Concern** — wants kills with Toxic damage; sends corrosive gear that smells.
  - **Hollowpoint Ministries** — wants ranged kills and no retreats from combat.
  - **Gently Used Organ Exchange** — wants you to finish floors below half HP; sends excellent regeneration items.
  - **Mumblecore Mutual** — an insurer; wants you to take *no* damage from hazards; pays in defensive gear and one Collapse Insurance.

**Audience votes.** At each intermission the audience votes on the next floor's **mutator** (one extra rule, e.g. "all mobs explode on death", "shops are closed", "double boxes, half timer"). The player sees the options and the result; high followers let the player nudge the vote.

### 5.12 Mobs, bosses and difficulty

- Each theme has a roster of about 8–10 mobs in roles: fodder, bruiser, skirmisher, ranged, caster/support, hazard-maker, ambusher, plus 2 district bosses and 1 floor boss.
- Mobs are data: glyph, colour, stats, AI behaviour profile, abilities, resistances, faction, loot bias, narrator tags.
- **Elite affixes** (from floor 2) create variety from a small roster: *Sponsored* (better gear, drops a box), *Understudy* (copies the last ability used on it), *Volatile*, *Shielded*, *Camera-Shy* (invisible unless adjacent).
- **Bosses** have a name, a title card, an arena, 2 phases and at least one mechanic tied to the theme's signature rule. Boss kills always pay a Boss Box and a viewer spike.
- **Difficulty budget.** Each floor has a point budget that scales with depth. The generator spends it on mobs, elites, hazards and traps. Later floors raise mob level, elite frequency and ability complexity, not only hit points.
- Target curve: floor 1 teaches; floor 2 punishes carelessness; floor 3 is a gear check before the Rebrand; floors 4–5 require a build that works.

### 5.13 The Rebrand (floor 3 species and class selection)

Every crawler starts as an unremarkable human with no class. During floors 1–3 the game records **playstyle telemetry**: damage dealt by type and range, spells cast by school, gadgets used, stealth kills, hacks, damage taken, time spent, viewers gained, shop behaviour, and which achievements fired.

On reaching the stairwell of floor 3, the intermission includes the Rebrand:

1. **Species** — choose 1 of 4 offered.
2. **Class** — choose 1 of 4 offered.

**How offers are built**

- Each species and class carries tags (melee, caster, tech, stealth, tank, showman, and so on). Offers are weighted toward the player's telemetry tags.
- One slot in each list is always a **wildcard**: something off-profile or a joke option with real upside.
- Lifetime unlocks (§5.14) add entries to the pool. Some options are gated by specific achievements earned this run.
- BARKER explains, insultingly, why marketing thinks each option suits you.

**Species** grant attribute shifts, 2 passive traits and 1 drawback. V1 ships **8**, for example:

- **Kiln-born** — ceramic body: high armour, immune to Burning, shatters (extra damage) when Chilled.
- **Loanshark** — literal shark, figurative lender: bite attack, smells blood through walls, cannot use rings.
- **Committee** — a swarm in a trench coat: spreads into adjacent tiles, takes double area damage, wears no body armour.
- **Understudy** — bland by design: copies one trait from the last boss killed; lower base stats.

**Classes** grant a 3-ability kit (unlocking at the Rebrand, and at two later levels), a perk pool, and skill affinities. V1 ships **10**, for example:

- **Stunt Coordinator** — bonuses to environmental kills and fall/knockback damage; sets up chain reactions.
- **Debt Collector** — marks a target; damage to it is repaid to you as healing; unpaid marks hurt you.
- **Prop Master** — improvises weapons from any map object; crafted items are stronger and break faster.
- **Hype Priest** — converts viewers into Mana and buffs; weak when ratings are low.
- **Claims Adjuster** — Hex/tech hybrid that redirects damage between targets.
- **Janitor** — the wildcard: cleans tiles, hazards and status effects; inexplicably excellent with a mop.

Choices are permanent for the run and shape the perk pools and box loot bias for the remaining floors.

### 5.14 Death and carry-forward

On death (or on clearing floor 5 in V1):

1. **Fame score** is computed from deepest floor, peak followers, achievements earned, bosses killed and style bonuses.
2. Fame sets the tier of the **Estate Box**, which the next crawler opens at the start of floor 1. Its contents are drawn partly from a general table and partly from what the dead crawler was carrying (one item is guaranteed to be something they owned, possibly damaged).
3. **Lifetime achievements** are updated, unlocking new species, classes, **starting kits** (pick one at run start), sponsors and themes for future pools.
4. The crawler is added to the **Memorial Wall**: name, cause of death, BARKER's one-line obituary, and stats.

Design rule: carry-forward widens options and gives a small head start. It must never be strong enough that a run is won by the previous run.

Nice-to-have: **Reruns** — the previous crawler's corpse appears on the floor where they died, holding one more of their items and possibly guarded by what killed them.

### 5.15 Safe rooms

One or two per floor, marked on the map once seen. Inside:

- No hostiles can enter; the **clock is paused**.
- **Open boxes** (the only place this is possible).
- **Rest** — restores HP, Mana and Charge; usable once per safe room.
- **Shop** — a vendor with theme-biased stock and a personality; buys junk; prices affected by Swagger.
- **Workbench** — crafting, mods, recharging, identification.
- **The Feed** — a screen showing current viewers and followers, sponsor status, fan requests, the floor's known stairwells and a BARKER recap of your floor so far.
- **Autosave** on entry.

A safe room is safe, not free: rest is single-use, and stock does not refresh.

### 5.16 Other twists

- **Intermission** between floors: recap reel with stats, level-ups, sponsor bidding, audience mutator vote, next theme reveal, and **patch notes** — if the player leaned hard on one tactic, Omnivore "balances" it with a small, announced, funny nerf for the next floor (and occasionally a buff for something they never use).
- **Ratings stunts:** if viewers dip too low, production intervenes on the current floor: releases something nasty, moves a stairwell, or drops a tempting crate in a terrible location.
- **Technical difficulties:** rare scripted glitch events that briefly break a rule in the player's favour or against them, followed by an Apology Box.
- **Bad idea rooms:** one per floor, loudly advertised, with a clearly stated wager (e.g. "everything in here is free; the door locks for 90 seconds of exploration clock").

---

## 6. The narrator (BARKER)

BARKER is the game's personality and its main feedback channel.

**Voice.** A carnival barker turned corporate AI: gleeful, contemptuous, crude, quick. Swears freely. Punches at the player, the producers, the sponsors and the audience alike. Never cruel about real-world groups; the targets are the crawler and the fictional universe. Occasionally, grudgingly, impressed.

**When BARKER speaks**

- Achievement earned (always): what you did and why it counts.
- Box awarded and box opened: why you got it, what he thinks of the contents.
- Floor arrival, timer warnings, collapse.
- Boss introductions and deaths.
- Level-ups, the Rebrand, sponsor events, audience votes.
- Notable stupidity, notable skill, long inactivity.
- Death (eulogy) and run start (greeting that references previous crawlers).

**System requirements**

- Lines live in data files, keyed by **event type** and **context tags**, with **variable slots** (`{item}`, `{mob}`, `{count}`, `{cause}`, `{crawler}`, `{sponsor}`).
- A **director** chooses lines: matches tags from most to least specific, avoids repeats within a run, enforces cooldowns so he does not talk over himself, and prioritises (achievement beats ambient).
- **Memory:** BARKER can reference earlier events in the run and facts from past runs (how the last crawler died, the player's most frequent cause of death).
- Delivery: a dedicated narrator panel in the log with a distinct colour and typewriter reveal; major lines also appear as a banner. Text only in V1.
- **Volume target for V1:** about 1,200 lines, including at least 3 variants for every achievement and at least 8 for every high-frequency event.
- **Settings:** narrator frequency (full / highlights only) and a "bleep" toggle that masks profanity.
- The director sits behind an interface (`Narrator.say(event, context)`), so a generated-text narrator could replace or supplement the library later.

**Sample lines (original)**

- *Achievement — Customer Service:* "New achievement! You killed a living creature with a snack machine. It wanted exact change and you gave it blunt-force trauma. Reward: a Select box, and the knowledge that this is who you are now."
- *Box opened, poor contents:* "And inside your Scrap box... scrap! Holy shit, the system works."
- *Timer warning:* "Three minutes, crawler. The floor is about to fold like you did in that last fight."
- *Idle:* "Take your time. No, really. Eleven trillion viewers love watching a dumbass read tooltips."
- *Death:* "And that's a wrap on {crawler}, killed by {cause}. Legal says I have to pass their stuff to the next idiot. Legal can eat my entire ass."

---

## 7. User interface

**Style.** Cogmind-inspired: a dense, readable, terminal-like interface. Monospace glyphs and small pixel icons on a dark background, strong colour coding, no ornate art. Information is always visible; animation is used for feedback (hits, explosions, box reveals, collapse) and stays out of the way.

**Layout (desktop, 16:9)**

```
┌───────────────────────────────────────────────────┬──────────────────────┐
│ FLOOR 2 · THE OVERGROWTH        ⏱ 08:41   👁 12.4k │ CRAWLER              │
├───────────────────────────────────────────────────┤ HP ████████░░ 64/80  │
│                                                   │ MP ████░░░░░░ 18/45  │
│                                                   │ CH ██████░░░░ 6/10   │
│                                                   │ Lv 5  XP ███░░       │
│                 MAP VIEWPORT                      │ Status: Burning(2)   │
│              (glyph tile grid)                    ├──────────────────────┤
│                                                   │ EQUIPPED / HOTBAR    │
│                                                   │ 1 Cleaver  2 Spark   │
│                                                   │ 3 Medkit   4 Tripmine│
│                                                   ├──────────────────────┤
│                                                   │ NEARBY / TARGET      │
│                                                   │ g Spore Hound  22/30 │
│                                                   │ ▣ Vending Unit       │
├───────────────────────────────────────────────────┼──────────────────────┤
│ LOG  · BARKER: "New achievement! ..."             │ BOXES 3 · KEYS 2     │
│ You hit the Spore Hound for 9.                    │ [I]nv [C]har [K]its  │
│ The vines catch fire.                             │ [T]rophy [M]ap [F]eed│
└───────────────────────────────────────────────────┴──────────────────────┘
```

In combat, the top bar swaps the running clock for a **turn-order strip** and an AP meter, and the map shows movement range, attack previews and enemy intent.

**Panels (one key each, also clickable; Esc closes)**

| Key | Panel |
|---|---|
| `I` | Inventory and equipment (compare, equip, drop, hotbar assign) |
| `C` | Character: attributes, skills, perks, species/class |
| `K` | Abilities: spells, gadgets, class abilities |
| `B` | Boxes: unopened queue (opens only in safe rooms) |
| `R` | Key Ring |
| `T` | Achievements ("trophies"): earned, hinted, lifetime. Not `A`, which is move-left in WASD. |
| `M` | Full floor map with markers |
| `F` | The Feed: viewers, followers, sponsor clause, fan requests |
| `L` | Full log and narrator history |
| `?` | Controls and glossary |

**UI requirements**

- Everything on screen has a hover tooltip; right-click or `X` enters look mode for keyboard inspection.
- Full keyboard play and full mouse play are both possible.
- Colour is never the only signal (glyph or shape changes too); a colour-blind palette is included.
- Font size and UI scale options; the map viewport scales to the window.
- First-floor onboarding is delivered by BARKER as contemptuous tips, dismissible and disabled after the first run.

---

## 8. Technical approach

### 8.1 Stack

| Concern | Choice | Why |
|---|---|---|
| Language | **TypeScript** (strict) | Large data model; catches content and state errors early. |
| Build | **Vite** | Fast dev loop; outputs a static folder. |
| Map rendering | **Canvas 2D** with a pre-rendered glyph atlas | Fast for tile grids, crisp at any scale, no heavy engine. |
| UI panels | **DOM with Preact** | Menus, tooltips and text are far easier in HTML/CSS than on a canvas. |
| Roguelike utilities | Our own field of view (shadowcasting), pathfinding (breadth-first) and seeded RNG | Small, fully tested, and they share the game's movement rules exactly (doors, no corner cutting). Decided in M1 in place of rot.js. |
| Content validation | **Zod** schemas | Content files are checked at build time and in tests. |
| Persistence | **IndexedDB** (via a thin wrapper), JSON export/import | No backend; survives large saves; portable. |
| Tests | **Vitest**; Playwright smoke test | The simulation runs headless, so most logic is unit-testable. |
| Hosting | Any static host | `npm run build` → copy `dist/`. Relative asset paths so it works from a subfolder. |

### 8.2 Architecture principles

1. **Simulation is separate from presentation.** The game core is a pure TypeScript module with no DOM access: state in, commands in, events out. The renderer and UI subscribe to events and read state.
2. **Deterministic.** All randomness flows from a seeded RNG with named sub-streams (mapgen, loot, combat, narrator) so that one system's rolls never shift another's.
3. **Event-driven.** Every meaningful thing emits a typed event (`MobKilled`, `BoxAwarded`, `TimerWarning`). Achievements, viewers, telemetry, narrator and the log are all just listeners. This is what keeps those systems cheap to extend.
4. **Content is data.** Themes, mobs, items, affixes, spells, gadgets, perks, species, classes, achievements, sponsors, mutators and narrator lines are data files validated by schema. Unusual behaviour is attached through a registry of named effect hooks, so rule-bending items are data referencing small, tested effect functions.
5. **Actors, not "the player".** All commands are addressed to an actor id; the party is a list (see §14).
6. **Versioned saves** with migrations from day one.

### 8.3 Suggested project layout

```
src/
  core/         state, commands, events, RNG, save/load, clock
  sim/          exploration tick, combat, AI, FOV, hazards, effects registry
  gen/          floor generator, district/room templates, validators
  systems/      loot, boxes, achievements, viewers, sponsors, telemetry,
                rebrand, meta-progression, narrator director
  content/      themes/ mobs/ items/ spells/ perks/ species/ classes/
                achievements/ sponsors/ narrator/   (data + schemas)
  render/       canvas map renderer, glyph atlas, effects
  ui/           Preact panels, HUD, tooltips, input mapping
  app/          boot, settings, screens (title, run, intermission, death)
tests/          sim, gen invariants, content validation, save migrations
```

### 8.4 Non-functional requirements

- 60 fps on a mid-range laptop with integrated graphics; simulation tick decoupled from frame rate.
- Initial load under 2 MB gzipped; no runtime network requests after load.
- Works in current Chrome, Edge, Firefox and Safari.
- Autosave on safe-room entry, floor transition and tab close; a crash or refresh mid-floor resumes from the last autosave. No manual save-scumming: one slot per run, deleted on death.
- No personal data collected; no analytics in V1.
- A developer console (dev builds only): set seed, jump to floor, spawn item, grant box, fire event, fast-forward clock.

---

## 9. Content targets for V1

| Content | Target |
|---|---|
| Themes | 7 (5 drawn per run) |
| Mobs | ~60 (8–10 per theme, some shared) |
| Bosses | 14 district bosses, 7 floor bosses |
| Elite affixes | 8 |
| Base item types | ~70 (weapons, armour, accessories, gadgets) |
| Affixes | ~80 |
| Signature (rule-bending) effects | ~50 |
| Consumables | ~30 |
| Spells | 24 (4 schools × 6) |
| Gadgets | 12 |
| Crafting recipes | ~25 |
| Perks | ~60 |
| Species | 8 |
| Classes | 10 (3 abilities each) |
| Achievements | ~120 |
| Sponsors | 8 |
| Floor mutators | 12 |
| Narrator lines | ~1,200 |

---

## 10. Milestones

Each milestone ends with something playable in the browser.

**Status (2026-12-18):** M0, M1, M2, M3 and M4 are built.

- M1 left hazards, traps, sneaking and noise for M2. Sneaking and noise are in (noise is what brings reinforcements to a fight). Hazards and traps are not: they moved to M6 with the rest of the per-theme content, because they need per-theme tiles to be worth having.
- Safe rooms hold the clock, keep hostiles out and open boxes as of M3, and have a shop, a workbench and a bed as of M4 (both below).
- M2 as built, where it differs from or pins down section 5.4:
  - Action points: 6 a turn; a step costs 1, opening a door 1, a punch 3, a throw 4. There is no separate Guard action: ending a turn with points unspent blocks 8% of incoming damage per point (at most 50%) until the next turn.
  - Cover applies to ranged attacks only: half cover (-25%) for a wall corner, a heap of clutter or a body in the line of fire, full cover (-45%) for two of those. Clutter is a new tile the generator scatters in open rooms.
  - To-hit is accuracy less the target's dodge less cover, kept between 5% and 95%, and is shown before committing along with the damage range.
  - An ambush (walking into, or clicking, something that has not noticed you) costs the other side the whole first round.
  - A fight ends when the last aware hostile dies, when no hostile has been within 8 tiles or in sight of the party for two rounds, or when the party takes a stairwell on its own turn.
  - Statuses last a set number of turns and are cleared when a fight ends. All six exist; arcane damage and Hexed have rules but few sources until spells arrive.
  - Mob roles built: fodder, bruiser (telegraphed area attack that also hits its own side), skirmisher (hit and back off), ranged (keeps its distance). Caster, hazard-maker and ambusher come with their content in M6. Four mobs per theme, 28 in all; elites and bosses are M6.
  - Stand-ins until M3 and M5: the crawler fights with Punch and Throw Junk, healing comes from stim patches on the floor, and a level-up gives +10 hit points and +1 damage. Initiative is a flat number until attributes exist.
  - Difficulty numbers (mob budget of 8 + 5 per floor, 18% growth per floor) are placeholders. A bot that fights every group on a floor head-on, with no ambushes or cover, survives floors 1 and 2 and usually dies by floor 5. Proper tuning is M7.
  - Saves are now version 3; earlier developer saves are refused.
- M3 as built, where it differs from or pins down sections 5.8 to 5.10, 5.15 and 6:
  - Items: 75 bases (21 weapons, 7 off-hand, 34 pieces of armour and jewellery, 1 trinket, 12 consumables), 28 affixes, six rarities. Nine equipment slots; gadget slots wait for M5. A main-hand weapon replaces Punch or Throw Junk according to its kind; an off-hand item can supply the other. Long weapons reach two tiles. Uncommon gear rolls one affix, rare and better a prefix and a suffix. Gear made for deeper floors is better: weapon damage and bonus hit points grow 15% a floor, armour by 1 every two floors.
  - The bag holds 16 things, with consumables stacking to 9. This stands in for the weight limit until Might exists (M5). The first six kinds of consumable are on keys 1 to 6. Changing gear in a fight costs 2 action points; thrown consumables hit everything in their blast, the thrower included, and thrown at something unaware they start the fight as an ambush.
  - Nothing is unidentified yet (that arrives with the workbench in M4), and the crawler starts with nothing (starting kits are M6). Mobs drop loot now and then, bruisers more often.
  - Rule-bending items: 16 built, each with a test. Seven are from the table in 5.8 (Participation Trophy, Non-Refundable Sword, Boots of Leaving Early, Pocket Stairwell, Second Opinion, Understudy's Mask, Collapse Insurance). The other three in that table wait for what they act on: The Fine Print for the shop and Applause Sign for viewers (M4), Legally Distinct Fireball for tomes (M5). Nine are new: Severance Package (a kill refunds 2 action points), Exit Interview (double damage on a round the enemy lost to an ambush), Liability Waiver (telegraphed area attacks do nothing to you, everything else does 2 more), The Intern (each turn: 1 in 4 you gain 2 action points, 1 in 4 you lose 1), Loud Shirt (good armour, seen from 3 tiles further), Hazard Pay Gloves (+2 damage per status you are suffering), Timeshare Boots (first 2 steps a turn are free, at a cost in dodge), Golden Parachute (a lethal blow leaves you on 1 hit point and costs every credit, once a floor) and Overtime Watch (kills add 5 seconds, hits taken remove 2). Tier decides how likely a box is to hold one: never below Select, always at Marquee and Apex, and never a second copy of one already owned.
  - **Second Opinion does nothing to the odds.** Rolling twice and letting a coin choose is the same as rolling once. It is built as written, as a joke item: +1 armour, and both rolls are shown in the log. If it should matter, it needs a different rule (for example: the wearer picks which roll counts for their own attacks).
  - Participation Trophy takes 5 viewers per hit, which costs nothing until viewers do something (M4).
  - Boxes: only Crawler Boxes are awarded so far, one per achievement, of the achievement's tier. Contents are rolled when the box is opened, for the floor it was earned on. They open only in a safe room, oldest first, and are lost on death. Boss, Fan, Sponsor, Estate and Apology boxes have names and nothing else.
  - Safe rooms were pulled forward from M4 as far as boxes need them: while the leader is inside, the clock is held, nothing hostile can see in, path in or be attacked from inside, and stepping in during a fight ends it.
  - Achievements: 55, each with three announcement lines, about a fifth of them hidden until earned. Earned once per run. The lifetime layer is a tally only (shown in the Achievements panel); unlocks from it are M6.
  - Narrator: about 370 lines (207 general, 165 achievement announcements) plus a flavour line on every item. Lines are chosen by tags, most specific first three times in four, and are not repeated in a run until their pool is used up. Floors, deaths, clock warnings and achievements always get a line and a banner; boxes, level-ups and rule-benders get a line unless the player asks for highlights only; everything else is rationed to one remark at a time with at least 9 seconds of game time between them. A small record kept in the browser (runs, deaths, the last crawler and what killed them, achievement tallies) lets BARKER bring up the previous crawler; it is also the start of the profile M6 builds on. Options so far: narrator frequency and bleeped swearing, both in the Help panel.
  - Saves are now version 4; earlier developer saves are refused.
- M4 as built, where it differs from or pins down sections 5.11, 5.15 and 5.16:
  - Viewers: a run starts with 100. Every floor after that starts with the crawler's followers plus 100 per floor of drop-ins. Kills (12 for fodder, 20 for skirmishers and ranged, 50 for a bruiser), fights against four or more, big hits taken, dodged slams, close calls, flawless fights, achievements, level-ups, unboxings, cheating death and dying all bring viewers. Each gain is multiplied by hype, by the floor (+50% a floor) and by the floor's mutator. Kills with style are worth more: ambushes, explosives, slow deaths, chain reactions, multi-kills, kills at death's door, and anything that dies without the crawler doing it.
  - Hype runs from 1 to 3. It rises with each gain, falls by 0.015 a second while exploring, and half of it carries to the next floor.
  - Viewers leave when the crawler stands still for 20 seconds with the clock running (1% a second), sits in a safe room for more than 90 seconds (0.4% a second), loses a fight's pursuers (6%), ends a fight by stepping into a safe room (3%) or takes the stairs with over 70% of the clock left and no kills (20%). They never fall below half of what the floor started with. From the sixth kill in a row made the same way, each is worth less (80%, then 60%, then 40%) until the crawler kills some other way.
  - Followers: a tenth of every gain follows on the spot, and a quarter of the viewers who do not yet follow do so when the floor is cleared. Followers are never lost except to a broken sponsor clause.
  - Fan Boxes arrive at 150, 400, 800, 1,400, 2,200, 3,200, 4,500, 6,000, 8,000 and 10,000 followers, then every 2,500; Stock for the first two, then Select, Prime and (from the eighth) Marquee. About one in seven is a prank: glitter bombs, a stale donut and one credit.
  - Fan requests: on four floors in five a named fan asks for something (11 requests, none repeated in a run). Doing it before leaving the floor pays a Fan Box (Stock on floor 1, Select on 2 and 3, Prime from 4) and a rush of viewers. The donation drives, cheer bonuses and ratings stunts of 5.11 are not built; fan requests and the vote nudge stand in for them.
  - Sponsors: eight, each with a slogan, gear of its own, something it wants and a clause. From the intermission after floor 3, one to three of them bid (by followers: under 600, under 1,500, or more), offering credits, their gear and a tier of Sponsor Box (Select, Prime from 1,000 followers, Marquee from 2,500). The box is earned over and over by doing what the sponsor wants. Breaking the clause ends the deal: a quarter of the followers and a tenth of the viewers leave, and the sponsor's gear is taken back (consumables are kept). Signing with a new sponsor ends the old deal the same way, without the losses. One signature per intermission. Sponsor gear is never found any other way.
  - Audience vote: 12 mutators, all plain numbers read by the rest of the game (timer length, when the collapse starts, how many mobs, their hit points and damage, experience, whether anything sleeps, how far mobs and crawler see, viewer gains, credits, shop prices, shops closed, healing, damage, drop rates, box tiers, double boxes, exploding dead). Three are put to the vote at each intermission with made-up shares; the biggest share wins. The crawler may push one option once, by 1 point per 60 followers, to a limit of 45. Floor 1 has no mutator. Patch notes are not built.
  - Intermission: a new game mode between floors, reached by stairwell or by Collapse Insurance. It shows the recap, pays `floor(seconds left / 10) x floor` credits, converts followers, lets The Fine Print collect, runs the vote and the sponsor bids, and shows the next floor's theme. Nothing happens until the player goes on.
  - Safe-room services, on E: one full rest per safe room (hit points, mana, charge, statuses). A shop per safe room, stocked once from the run seed and never restocked: healing, three other consumables, three pieces of gear and, three times in ten, something rule-bending. Shops sell one unit at a time and buy whole stacks from the bag at a quarter of their worth; each theme has its own shopkeeper. A workbench: identify for nothing, refit gear to the current floor (15 credits x tier x floors), or re-roll the affixes of Select gear and better (20 credits x tier x floor). Crafting and recharging gadgets wait for M5, and Swagger does nothing to prices until attributes exist.
  - Unidentified gear: from floor 2, gear lying on the floor is unidentified a quarter of the time at Stock, more often above it. It shows only what kind of thing it is. Putting it on identifies it; so does a workbench, for nothing. A quarter of unidentified finds carry one of six flaws in place of an affix. Gear from boxes and shops is always identified.
  - The Fine Print makes every shop free, and the shop takes one unbound thing of its choosing at the next intermission if anything was taken. Applause Sign is a carried trinket used from the bag once a floor, not an off-hand as 5.8 has it: everything within 14 tiles joins the fight, for viewers. That makes 18 rule-benders from the main pool, and two more that only a sponsor hands out.
  - Achievements: 76 (21 new, for the audience, sponsors, shops and workbench), 19 of them hidden. Everything a floor earned is paid before the intermission's recap is drawn up.
  - Narrator: about 575 lines (348 general, 228 achievement announcements). Each sponsor and each mutator has a line of its own. He does not name an unidentified item.
  - Autosave: the run is written to the browser on arriving at a floor, on entering a safe room and at the intermission, and removed on death or completion. Opening the game resumes it, unless the address carries `?seed=`. Help has a button to abandon a run. Export and import of saves are still M6.
  - Saves are now version 5; earlier saves are refused.
- M5 as built, where it differs from or pins down sections 5.5 to 5.7 and 5.13:
  - Attributes start at 5. Each level pays 2 points (and still +10 hit points, +1 damage and a 30-point heal); every third level pays a perk pick. Might: +1 melee damage a point. Finesse: +2% to hit and +2% dodge a point, initiative every second point, and 3% on a lock. Wits: Mana is 10 + 2 a point, Charge is 3 + 1 for every second point, and spells and gadgets are 6% stronger a point. Grit: +5 hit points a point, and every third point takes a turn off a harmful status. Swagger: 4% more viewers a point, 2% off shop prices (a quarter off at most) and 5% on a sponsor's signing fee.
  - Experience also comes from achievements (6 for each tier of the box), from clearing a floor (40 x floor) and from each room walked into for the first time (2 x floor).
  - Skills: 14 (Blades, Bludgeons, Polearms, Unarmed, Ranged, Explosives, Gadgetry, Pyre, Rime, Hex, Bodge, Stealth, Lockpicking, Showmanship), levels 1 to 15, needing `8 + 6 x level` uses for the next level, each with a technique at 5 and another at 10. Weapon skills give +2% to hit a level and +1 damage every third. Hacking is not built: there is nothing to hack until terminals exist.
  - Lockpicking: P, next to a locked door. The chance is 35% + 6% a level + 3% a point of Finesse over 5, between 10% and 95%. A fumble costs 15 seconds of the floor clock and can be tried again.
  - Perks: 32, not the 60 of section 9. Three are offered at a time, weighted toward the play styles in the telemetry and the crawler's class; there are no class-only perk pools.
  - Magic: 24 spells, six in each of Pyre, Rime, Hex and Bodge, learned by reading a tome (a consumable; a second copy of a known one is three casts of practice). Mana comes back at 1 every 5 seconds while exploring and in full on a rest. Spells level from 1 to 5 by casting (`4 x level` casts for the next), each level worth 12% more, and each spell changes at level 3. Nothing places walls or slick tiles and nothing summons an ally or a decoy: the spells that would have are pushes, pulls, swaps and statuses instead.
  - Technology: 9 gadgets, not 12. A gadget is a trinket that works for as long as it is carried, costs Charge to fire and grows with its item level. Charge comes back on a rest, from a Battery Pack, at a workbench for 4 credits x floor a point, and from a few perks and class rules. Mods, sockets and hacking are not built.
  - One engine runs spells, gadgets and class abilities (64 in all) from a small set of effects. Using one on something that has not noticed the crawler starts the fight as an ambush. Abilities are on Shift+1 to Shift+9 in the order learned, and on K. Cooldowns run down a turn at a time in a fight and one "turn" every 2 seconds outside it.
  - Crafting: every kill the party earns leaves scrap (1, or 3 from a bruiser, plus 1 for every two floors down). A workbench builds from known recipes (17, not 25; three known from the start), takes bag items apart for scrap (an eighth of their value), experiments (8 scrap for an even chance of a new recipe; a failure sometimes costs up to 5 hit points and never kills) and recharges. Schematics teach a recipe. Every shop stocks one tome and, six times in ten, a gadget.
  - Telemetry: tallies of damage by kind, casts, gadget uses, throws, crafting, ambushes, damage taken, viewers and trade, turned into shares of nine play styles (melee, ranged, caster, tech, stealth, tank, showman, explosive, trader). The Character panel shows the top three.
  - The Rebrand happens at the intermission after floor 3, before the vote and the sponsors, and the stairs stay shut until it is done. Four species and four classes are offered: three weighted by the style shares, one wildcard (a joke option six times in ten when one is left, otherwise the worst fit). Each card says why it was offered. Species first, then class; number keys select, Enter commits, and neither can be changed.
  - Species: 8 (Kiln-born, Loanshark, Committee, Understudy, Live Wire, Mouthpiece, Lampmoth, Carry-on), each with attribute shifts, two traits and a drawback. Classes: 10 (Stunt Coordinator, Debt Collector, Prop Master, Hype Priest, Claims Adjuster, Janitor, Effects Supervisor, Gaffer, Scene Stealer, Stunt Double), each with a passive rule, three abilities (at the Rebrand, then two and four levels later) and three skills that train half again as fast. Options are not yet gated by achievements or lifetime unlocks (M6). The Understudy copies the damage type of its last kill, not a boss's trait, until bosses exist; the Loanshark does a quarter more to anything bleeding or below half its hit points in place of smelling blood through walls.
  - Achievements: 93 (17 new, for the build), 23 hidden. Narrator: about 430 general lines and 279 achievement announcements, with a line for every species and class.
  - Saves are now version 6. A version 5 save is brought up to date on loading.
- M6 as built, where it differs from or pins down sections 5.1, 5.12, 5.14 and 9:
  - Themes: all seven have a signature rule, and the floor's rule is on a chip in the top bar and in Help. Intake: ticket dispensers; a ticket lasts 40 seconds, hides the party from everything but bosses, and is void on hitting anything. Overgrowth: fire damage to something standing in undergrowth sets it alight, fire spreads and burns out, and spore clouds drift and poison. Backlot: lit sets pay double viewers and sneaking does nothing on them. Coldchain: conveyors carry whatever stands on them (two tiles at the end of a turn in a fight) and ice slides a step on until something stops it. Low Tide: wet sand floods for 22 seconds in every 62, with a warning, and washes out and hurts anything caught on it. Foreclosure Row: one of four house rules a floor (keep off the grass, no ball games, no unlicensed performances, quiet hours); a breach brings every unaware mob within 18 tiles, at most once every 45 seconds. Boiler Cathedral: valves build pressure for 70 seconds and burst; walking into one vents it down a line of seven tiles, harder the fuller it is, for 2 AP in a fight.
  - The tide makes pools, not routes: a floor is only given tide tiles if everything stays reachable with the water in. Floor damage is its own kind ("hazard"), so it does not set off rules that are about attacks.
  - Themes are not locked behind lifetime unlocks: a run is five floors out of seven themes, and holding some back would leave too few. Kits, species, classes and sponsors are.
  - Mobs: 7 for each theme (49), not 8 to 10: fodder, a bruiser, a skirmisher, a ranged mob, a caster that heals or rallies, a second of one of those, and an ambusher that cannot be seen until the crawler is two tiles away (three, and it loses its pounce, if the crawler is sneaking). There is no separate hazard-maker: the theme rules and the bosses make the hazards.
  - Elites: 8 affixes (Sponsored, Understudy, Volatile, Shielded, Camera-Shy, Overtime, Tenured, Method), from floor 2, on 6% of ordinary mobs for each floor past the first, a quarter at most. An elite costs 2 more of the floor's budget, is worth double experience and scrap, and wears a ring in its affix's colour.
  - Bosses: 21. One of a theme's two district bosses is on every floor, in the largest ordinary room well away from the entrance, with an escort; it is optional, and most have one elite rule built in. From floor 2 the theme's floor boss stands in the room of the nearest unlocked stairwell; the other stairwells are farther off or behind a lock. Floor bosses have a second act at half hit points and moves tied to the floor's rule (the Registrar voids tickets and calls clerks, Mother Culture breathes spore clouds, the Showrunner brings the lights up, the Dispatcher freezes the floor, the House turns the tide and mends while the water is up, the Chairwoman calls the street, the Stoker Pontiff stokes every valve and loses armour to steam). A boss and its escort are extra to the floor's budget. A kill pays a Boss Box (district: Select, Prime from floor 3; floor: Prime, Marquee on floor 5), credits and a viewer spike. Arenas are the rooms the generator already makes, dressed by the theme; there are no hand-built arena layouts.
  - Fame: 100 a floor cleared, a tenth of peak followers, 15 an achievement, 120 a boss and 180 more for a floor boss, 25 an elite, 3 a kill, 500 for walking out. There are no separate style bonuses. The Estate Box is Stock below 250, Select below 700, Prime below 1,500 and Marquee above, or for any finished run. Its heirloom is one thing the crawler owned (never a consumable, a bound item or sponsor gear), picked by value, at half its item level, and four times in ten it has lost an affix or a tier. The box is in hand from the first step and is the only kind that opens outside a safe room.
  - Starting kits: 9, three open from the first run. Lifetime unlocks: 14 (six kits, three species, three classes, two sponsors), each with its condition shown on the title screen. A run is told what is still locked when it starts; `?seed=` runs start with the standard kit and nothing locked, so a seed is the same run for everybody.
  - The title screen is shown before the first run and after each one: the last broadcast and its fame, anything newly unlocked, the Estate Box waiting, the kits, the Memorial Wall (the last 50 crawlers, with BARKER's obituary), the unlock list and the backup buttons. Abandoning a run goes there too, and leaves no estate.
  - Backup: one JSON file holding the lifetime record, the settings and the run in progress. Import checks the file before anything is overwritten, drops a run that will not load in favour of keeping the record, and reloads. The title screen and Help say how many unlocks have been earned since the last export.
  - Achievements: 113 (20 new), 27 hidden. Narrator: about 500 general lines, with lines for each floor boss.
  - Still not built from section 5.16 and 5.14: patch notes, ratings stunts, bad idea rooms, traps as a budget item, and reruns (the last crawler's corpse on the floor).
  - Saves are now version 7. A version 6 save is brought up to date on loading; the floor it was saved on has no theme furniture until the next one.
- M7 as built, where it differs from or pins down sections 3, 5.2, 5.4, 5.5, 5.12, 6, 7, 8.4 and 11:
  - The bot (section 11): `npm run bot` plays whole seeded runs with no browser, about one to two seconds a run. Two profiles: skilled (ambushes, dodges telegraphed attacks, heals at 45%, rests, shops, hunts the optional boss when ahead of the floor) and novice (none of that, heals at 22%, and throws away one turn in five). It reports clears and deaths by floor, levels, credits, causes of death, death rate by theme, how each tier of boss did, narrator repeats and any run that got stuck. A smoke run of it is in the test suite. It is a stand-in for a player, not a player: its win rates compare one set of numbers with another and are not a measurement of the success criteria in section 3, which still need people.
  - Soft-locks the bot found, all fixed: a mob shut away with no route kept a fight going for ever (mobs now only join or hold a fight if they can see the party or walk to it); on Coldchain a mob slid back and forth on ice without ever arriving (mobs route round ice when they can; a fight with nothing in sight and nobody hurt for 6 rounds is called off); ice against walls and doors made some doors impossible to click-walk to (ice is kept off the edges of rooms; click-to-walk goes round ice, or failing that plans the slides). A bystander that is attacked now joins the fight at once.
  - Numbers, replacing the placeholders noted under M2. Experience for the next level is 20 + 25 x level + 4 x level squared (was 30 x level): crawlers finish floor 5 at about level 14, inside the 12 to 15 of section 5.5. Mob hit points and damage grow by 1 + 0.3d + 0.115d squared for d floors below the first (was 18% a floor), their accuracy by 4 points a floor, and what a kill is worth by 30% a floor. The mob budget is 8 + 4 x depth + depth squared (13, 20, 29, 40, 53). Elites are 8% of ordinary mobs per floor below the first, 30% at most. Armour never takes more than half of one hit. A district boss on floor 1 brings one escort, not its full retinue. Credits were cut to roughly a third: box credits scale 35% a level instead of doubling, and floor pickups and vaults are smaller.
  - Where that leaves the bot over 100 seeded runs a profile: skilled finishes 31% (deaths by floor 5 / 8 / 21 / 13 / 22 in a hundred), novice 7% (13 / 28 / 24 / 18 / 10). The targets in section 3 are about 20% and about 5%. Those figures are from before the boss pass in the next point. The Overgrowth kills almost nobody. Floor times for the bot are 2 to 6 minutes of clock; it does not dawdle, read or shop like a person, so the 12 to 18 minute target is also unmeasured.
  - Boss pass after M7 (asked for: even out the Low Tide and Foreclosure Row floor bosses). Before it, The House killed 14 of the 59 skilled runs that met it and The Chairwoman 7 of 51, against 0 to 5 of 50-odd for each of the other four. The House lost the stun on its ranged attack, one of its two Rust Eel escorts, a quarter of its gulls (two every four turns, not every three) and a third of its mending while the tide is in (4% a turn, not 6%). The Chairwoman's motion now brings the three nearest neighbours, not the whole street (a broken house rule still brings all of it), and her Process Servers come every three turns, not two. That alone took the skilled bot to 42% finished, so the depth curve went from 0.1 to 0.115 to put some of it back on the deep floors generally. After: The House kills 5 of 65 skilled runs and The Chairwoman 5 of 58, with The Showrunner at 4 of 53, The Dispatcher 6 of 56 and the Stoker Pontiff 8 of 60, so the six sit between 0% and 13% where they were between 0% and 24%. Both are still about one in five on floor 5 and a few in a hundred on floors 3 and 4. Death rate by theme for the skilled bot: Low Tide 21% (was 36%), Foreclosure Row 25% (was 33%), Boiler Works 16%, Coldchain 15%, Backlot 11%. Skilled finishes 39% and novice 8%, both above target; for the novice bot the two were never out of line as bosses (about 3 in 10 who meet either, like The Showrunner and the Stoker Pontiff, before and after); its Low Tide death rate fell from 56% to 29% but Foreclosure Row went from 55% to 64% on a few dozen visits, which the steeper depth curve and noise both feed. `npm run bot` now prints each floor boss's kills by depth.
  - Title screen language, same pass: the front door talks like the show. A tagline, a line from BARKER that depends on the lifetime record (first run, last run finished, and ten that go round by run count, so nothing random), ruder kit opinions and obituaries, and ruder labels. All of it goes through the bleep setting, which also learned "arse" and "prick".
  - A bag that grows (replaces "weight-limited by Might" in 5.8): 16 slots was fine on floor 1 and meant throwing loot away by floor 3. Four things now add to it, on top of the Pack Rat perk and the Carry-on species. A bag worn on the back (a tenth equipment slot; five kinds, 2 to 7 slots, plus one a tier over Scrap; they drop and sell like other gear, and one will not come off, or swap for a smaller one, if the load would not fit). Might: one slot for every two points over five. Every floor survived: 2 slots, at the intermission. And a workbench lets the bag out by 2 for good (G on the Workbench tab), for 40 credits times the number of times it has been done that run. Slots, not weight: it is easier to read.
  - Loot is for keeping (changes 5.8 and 5.9 as built): arriving at a safe room with 19 boxes and a 16-slot bag meant dropping nearly all of it on the floor, one trip to the inventory per box. The bag now starts at 40 slots, before any of the growth above. A box never puts anything on the floor: what does not fit goes on the pile, held for the party. The box screen lists everything out of each box, and the pile, with buttons on every line: Take (off the pile), Wear, Sell (the shop's price, a quarter of its worth) and Scrap (an eighth, in scrap); clicking a name opens its card beside what it would replace. Pile things can be dealt with anywhere; things already in the bag only in a safe room. Whatever is still on the pile when the party goes down is sold for it at the same price, so nothing out of a box is ever worth nothing.
  - The other crawlers (new section 5.16 in effect; sim/rivals.ts, content/rivals.ts): the show has a cast. Six rivals are printed for each run from nine, two of each kind, and up to three of the living (one of each kind) are on the party's floor as bystanders: nothing attacks them and they attack nothing. Walking into one opens a conversation; pushing again squeezes past. A trader sells four things out of its pockets a fifth under shop prices and knows where the nearest safe room is. A racer knows where the stairs are and takes a bet (30 credits a floor of depth, double or nothing) on who is down them first, and runs the moment it is made. A predator, from floor 2, attacks once it has had four seconds' clear look at the leader from seven tiles, unless paid (25 credits a floor of depth) to look elsewhere for the floor. Any of them can be attacked; one that is fighting is on the dungeon's side of every fight and uses the ordinary mob AI. Killing one takes a quarter of its followers, a bounty and what it carried; killing one that had done nothing puts trader prices up by half for the rest of the run. The rest of the cast is on somebody else's feed: a headline every 35 to 65 seconds, follower counts that grow every floor, and deaths at the intermission, where the season's standings are shown (also on The Feed). BARKER has 54 new lines for it, text only for now: they are not recorded.
  - The companion (new section 5.17 in effect; sim/companion.ts, content/companions.ts): the first use of the party hooks. From floor 2, until one is taken on, each floor has a stray in one of the four nearest ordinary rooms to the way in: one of four kinds (a tough dog, a drone that shoots, a quick ferret whose cuts bleed, a fern that mends the party each turn of a fight). Walking into it offers to take it on; a run gets one. It is a party member that takes no orders: it keeps within two tiles of the leader (and simply turns up if it falls twelve behind, or the leader is in a safe room without it), changes places when walked into, and in a fight takes its own turns with the ordinary mob AI pointed at the nearest enemy in the fight. Its numbers are a mob's, scaled by depth and rebuilt every floor. It is knocked out, not killed: a rest or the next floor brings it back, and the run ends when the leader dies whatever the companion is doing. It gets three tenths of its hit points back after a won fight. It has fans of its own (16 a floor of depth for its own kills, 4 for the leader's), who send a Fan Box at 60, 160, 320, 540, 820 and every 340 after; each box is a point of bond, worth a tenth more hit points and 1 damage. It wears one plain necklace from the leader's bag and gets its numbers. H opens its panel; its hit points are under the leader's in the side panel. BARKER has 24 lines for it, text only.
  - The phone-in (new section 5.18 in effect; sim/polls.ts, content/polls.ts): up to three times a floor the audience votes on the crawler. The first vote opens 50 to 80 seconds of floor time in, later ones 90 to 130 seconds after the last closed, and none opens with under 75 seconds on the clock. A ballot has one kind option (a Fan Box, half hit points back, 35 credits a floor of depth, 45 seconds on the clock), one cruel (two or three locals dropped within four tiles with 2.5 seconds before they notice, sight cut to three tiles for 40 seconds, a fifth of credits, everything asleep or on guard set wandering) and one for the clock (45 seconds off, or 30 off with 15 credits a floor of depth back). The lines are open for 30 seconds of floor time and wait whenever the clock does. Points start near 26 (plus up to 18 for hype), 34 and 30, each plus 0 to 14; a kill adds 7 to the kind option, a finished fan request 12, a bored audience 10 to the cruel one. The crawler's followers can be put behind one option once a vote, for one and a half times what they are worth at the intermission vote. Whatever leads at the close happens. The ballot sits at the top of the side panel; V opens it in full, where 1, 2 and 3 lean. BARKER has 32 lines for it, without blanks so they can be recorded.
  - Twelve achievements for the other crawlers and the companion (six each).
  - Segments (new section 5.19 in effect; sim/segments.ts, content/segments.ts): one set piece a floor, starting 90 to 150 seconds of floor time in if there are 150 seconds left and the clock is not yet warning. It runs on floor time and waits when the clock does. Five kinds, drawn from those the floor can stage: Flash Sale (75 s, shop prices times 0.6; needs a safe room and 20 credits a floor of depth in hand), Bounty (120 s, one resident 14 to 34 tiles off is named; killing it pays a Fan Box and 30 credits a floor of depth), Sweeps Minute (60 s, each kill pays 12 credits a floor of depth and 5 seconds), Airdrop (100 s, a crate at the middle of a room 14 to 34 tiles off; standing on it gives a Fan Box a tier up), The Night Special (45 s of the three-tile blackout, each kill worth 30 more viewers before hype). The tracker at the top of the side panel gives the time left and the distance and compass direction to the bounty or the crate. BARKER has 42 lines for it, text only.
  - Time to read, after the first played floor (changes sections 5.2 and 5.11 as written): the clock pressure left no time to read BARKER, the log or what came out of a box. Nothing now moves while any panel is open (inventory, boxes, log, feed and the rest): the loop does not tick, so the floor clock, viewer loss and mobs all wait, and the top bar says STOPPED: READING. Space out of a fight calls an ad break, the same stop with the map and log still up, ended by any action or Space again; there is a button for it by the clock, and a third opening tip about it. BARKER's banner stays up while the world is stopped and for a couple of seconds after. The simulation is untouched (no new pause reason, nothing saved), so seeds and the bot are unaffected. It is unlimited on purpose: the Esc pause already was, and reading is not a thing to ration. Dead-air and safe-room viewer loss are as they were, but no longer run while somebody is reading a panel.
  - Side column: the sections above NEARBY scroll when the column is too short for them (many abilities and a full hotbar pushed NEARBY and the counts off the bottom). NEARBY keeps at least a few lines, a third of the column in a fight, and the counts row is always there.
  - BARKER's voice (new; section 6 said text only): recordings of the 339 achievement announcements, made ahead of time with ElevenLabs text-to-speech by `npm run voice` (tools/voice.mjs) into public/voice/ with a manifest. The game plays the recording for the line the narrator picked (NarratorSpoke carries its key), one at a time, and keeps that line's banner at the front and on screen until he has finished. Recordings are fetched one by one as they come up, so the page weight is unchanged, though the game now makes those requests after load. `{crawler}` is read as "crawler". Options: voice on/off and volume; bleeping turns the voice off. No recordings, no voice, nothing else changes. Still authored, not generated at play time: no key or service is involved once the files exist. Extended to commentary on the big moments (run start and end, death, boss reveal and kill, rebrand, species, class, timer warning, liquidation, intermission, mutator, floor rule, sponsor signed): the 120 of those lines whose only blank is the crawler's name. There the name is read as "the crawler" when he is talked about and "crawler" when talked to. Everyday chatter stays text, because it comes too often and mostly names an enemy or an item. Then 59 more: the floor-arrival lines written for one theme (its name is in the recording), and lines that say the floor's number, recorded once for each floor they can be said on (NarratorSpoke now carries the depth, and such a recording's key ends `@<depth>`). Arrival lines that would need every theme, or every theme on every floor, stay text.
  - Narrator (section 6): 1,202 lines (863 general, 339 achievement), at least 6 for every kind of moment and 8 or more for the common ones, with lines of their own for each theme, each depth and each elite affix. The "never more than twice in a run" rule is now enforced by the director rather than hoped for: a line said twice is retired for the run, and when every candidate is retired BARKER says nothing (or, for the most important moments, the least-used line). The bag-full remark is once a floor.
  - BARKER's banner keeps off the action: it sits at the bottom of the map unless the crawler or something in sight is under it and the top is clearer, in which case it moves under the turn strip (and back again by the same rule). A tip card keeps the top while it is up.
  - Onboarding (section 7): 13 tips in BARKER's voice, each shown the first time the thing it is about happens (moving, looking, a mob in view, the first fight, a telegraphed attack, being badly hurt, a box, a pickup, a level, a safe room, stairs, a locked door, the timer). One card at a time over the map, `G` or a click to dismiss, a button to stop them, and they turn themselves off when the first run ends. They are also written to the log. They never touch the simulation: a seed plays the same with them on or off, and there is a test for it.
  - Pause (section 5.2): `Esc` with nothing else open stops the clock and covers the map. It holds the options and a way to the manual. Panels still do not pause, as specified.
  - Keyboard play (section 7): look mode on `X` or right-click, a cursor moved with the move keys, `Tab` and `Shift+Tab` through hostiles (nearest first), pickups and stairs, `Enter` to do what a click there would. Aiming a thrown item or an ability from the keyboard puts the cursor on the nearest target in range. Inspection is by the same side panel the mouse uses.
  - Options: commentary, bleep, tips, text and panel size (90 to 150%, one setting for both rather than separate font and UI scales), map tile size (14 to 32 px), a colour-blind palette (danger in orange, safety and health in blue), and reduced motion (no flashing, pulsing, drifting numbers or typed-out banners; follows the system setting until changed). On the title screen, in the pause menu and on `O`.
  - Colour is never the only signal on the map: aware mobs carry a `!` and sleeping ones a `z`, telegraphed tiles are cross-hatched, tiles about to collapse carry a stroke, safe rooms are outlined. Not done: the log still tells kinds of line apart by colour (BARKER's lines are labelled; the rest are not), and item rarity on the map is colour only, with the tier name in the tooltip.
  - Performance (section 8.4): the map is only redrawn when the game, the cursor or something animated has changed, and the walk range in a fight is worked out once per change instead of once per frame. Measured on an 80 x 50 floor on one desktop machine: in the production build, frames arrived every 16.7 ms (60 a second) and none took longer than 17 ms over four seconds of walking; in the development build, drawing cost about half a millisecond a frame and the simulation about a twentieth. The developer console's `perf` prints the figures. Not measured on a slow machine or a phone.
  - Deployment (section 8.4): `npm run build` makes a static `dist/` of one page, one stylesheet and three scripts, about 215 kB gzipped (the budget is 2 MB). Written content is in a chunk of its own. No requests leave the page once it is loaded. There is a favicon, a no-JavaScript message, a version stamp (0.7.0, in Options) and a crash screen that says what is and is not lost. Checked in current Chromium only; Firefox and Safari are untested, and the size options rely on CSS `zoom`, which older versions of Firefox (before 126) do not have.
  - Still not built: tooltips on every last control (most have them), a touch layout, and the items listed as not built under M6.

| # | Milestone | Outcome |
|---|---|---|
| **M0** | Foundations | Project scaffold, seeded RNG, state/command/event core, canvas glyph renderer, HUD shell, dev console. |
| **M1** | Walk and escape | Floor generator with validation, FOV, real-time exploration, doors/keys, timer with collapse, stairwells, floor-to-floor transition. One theme. |
| **M2** | Fight | Combat transition, AP turns, attacks, cover, statuses, mob AI roles, death screen. |
| **M3** | Loot and voice | Items, inventory, equipment, affixes, signature effects, boxes, achievements, narrator director with a first few hundred lines. |
| **M4** | The show | Safe rooms (shop, rest, workbench), viewers, followers, fan boxes, intermission, sponsors, audience mutators. |
| **M5** | Builds | Levelling, skills, perks, magic, technology, crafting, telemetry, the Rebrand with species and classes. |
| **M6** | Content and legacy | All 7 themes, bosses, elites; Estate Box, lifetime unlocks, starting kits, Memorial Wall; save/export/import. |
| **M7** | Tune and ship | Balance passes, onboarding, accessibility options, performance, narrator line volume, static deployment. Done. |

M1–M3 together are the "is this fun?" checkpoint. If the loop of explore, fight, get mocked and open a box is not enjoyable there, fix that before building M4 onward.

---

## 11. Risks

| Risk | Mitigation |
|---|---|
| Real-time exploration and turn-based combat feel disjointed at the seam. | Prototype the transition in M2 before anything else in combat; keep both on the same grid with the same movement rules. |
| The timer feels punishing, not exciting. | Clock pauses in combat and safe rooms; generous floor 1; time-bending loot; tune from playtest medians. |
| Rule-bending loot breaks the game. | That is partly the point. Effects are small tested functions; a headless bot runs many seeded games to catch crashes and soft-locks. Patch notes (§5.16) give an in-fiction pressure valve. |
| Narrator gets repetitive. | Volume target, per-run no-repeat, cooldowns, tag specificity, cross-run memory, frequency setting. |
| Content volume is large for one team. | Data-driven pipeline; themes share mob roles and item bases; ship M1–M3 with one theme and widen later. |
| Scope creep from 18-floor ambitions. | V1 is five floors. Anything beyond is a content pack on a stable engine. |
| Browser storage gets cleared. | Export/import of saves and lifetime progress; a reminder to export after notable unlocks. |

---

## 12. Open questions

1. ~~**Run length for V1's ending.**~~ **Decided (2026-12-17):** clearing floor 5 ends the V1 run with a "to be continued" beat and a top-tier Estate Box. No endless mode.
2. **Mid-floor saving.** Proposed: autosave only at safe rooms and floor transitions. Confirm that quitting mid-floor returns the player to the last safe room state.
3. **Starting state.** Proposed: every crawler starts as a classless human with a chosen starting kit. Alternative: a light background choice at run start (a former job that gives one perk).
4. **Narrator audio.** Text only in V1. Is synthesized or recorded voice wanted later?
5. **Crawler naming.** Random generated names with a rename option, or always player-named?
6. **Art.** Pure text glyphs, or glyphs plus a small custom pixel-icon set for items and UI? (Recommended: glyphs on the map, small icons in panels.)

---

## 13. Roadmap after V1

- **Floors 6–18** as content packs: new themes, deeper mob rosters, larger floors with more districts, late-game systems (crafting tiers, class advancement at a later floor, multi-floor sponsor contracts).
- **Party play** (§14).
- **Daily seed** and shareable run codes; later, optional backend for leaderboards and cloud saves.
- **Reruns** (encountering your dead crawlers), rival AI crawlers on the same floor.
- **Optional generated narration** layered on the template library.
- **Sound and music**, touch layout, installable PWA.

---

## 14. Party hooks (built in V1, used later)

V1 has one crawler, but the following are requirements on the V1 code so that party play is an addition and not a rewrite:

- State holds a `party: { members: ActorId[], leader: ActorId }`; V1 caps membership at 1.
- All commands take an `actorId`. No system reads "the player" directly; they read the party or a specific actor.
- Inventory, equipment, skills, perks, species and class belong to an **actor**. Credits, boxes, Key Ring, viewers, followers and sponsors belong to the **party**.
- Combat turn order already iterates over all controllable actors and hands input to whichever one is active.
- Exploration moves the leader; a follow behaviour slot exists for other members.
- The inventory UI is built as "inventory of actor X", with a (hidden in V1) actor switcher and a transfer action between actors.
- Save format stores an array of party actors.
- Recruitable characters, their AI when not directly controlled, party-wide perks and difficulty scaling for party size are out of scope for V1.
