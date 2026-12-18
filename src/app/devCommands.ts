import { ACHIEVEMENTS } from '../content/achievements';
import { perf } from './loop';
import { AFFIXES } from '../content/affixes';
import { findItemDef, ITEMS, TIER_NAMES } from '../content/items';
import { BOSSES, bossDef } from '../content/bosses';
import { ELITES, eliteDef } from '../content/elites';
import { mobDef, mobsForTheme } from '../content/mobs';
import { HOUSE_RULES, THEMES } from '../content/themes';
import { MUTATORS, mutatorDef } from '../content/mutators';
import { REQUESTS, requestDef } from '../content/requests';
import { SPONSORS, sponsorDef } from '../content/sponsors';
import { MAX_DEPTH, type Game } from '../core/game';
import { deserialize, serialize } from '../core/save';
import { ATTR_IDS, TIERS, leaderOf, type Tier } from '../core/types';
import { ABILITIES, abilityDef, SPELLS } from '../content/abilities';
import { CLASSES, classDef } from '../content/classes';
import { PERKS, perkDef } from '../content/perks';
import { SKILLS } from '../content/skills';
import { SPECIES, speciesDef } from '../content/species';
import { styleShares } from '../sim/telemetry';
import { itemName, trueName } from '../sim/gear';
import { currentShop } from '../sim/services';
import { randomSeed } from '../ui/input';
import { kvDelete, kvGet, kvSet } from './storage';

export interface DevContext {
  game: Game;
  setCellSize(px: number): number;
}

interface DevCommandDef {
  name: string;
  usage: string;
  help: string;
  run(args: string[], ctx: DevContext): string | Promise<string>;
}

const SAVE_KEY = 'dev-save';

function asTier(value: string | undefined): Tier | undefined {
  return TIERS.find((t) => t === value?.toLowerCase());
}

function num(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const COMMANDS: DevCommandDef[] = [
  {
    name: 'help',
    usage: 'help',
    help: 'List commands.',
    run: () => COMMANDS.map((c) => `${c.usage.padEnd(26)} ${c.help}`).join('\n'),
  },
  {
    name: 'perf',
    usage: 'perf',
    help: 'Frame timings over the last second: frames, how many were redrawn, and the cost of the simulation and the drawing.',
    run: () =>
      `${perf.frames} frames in the last second (${perf.drawn} redrawn); simulation ${perf.simMs.toFixed(2)} ms a frame, drawing ${perf.drawMs.toFixed(2)} ms a frame; longest gap between frames ${perf.worstGapMs.toFixed(1)} ms.`,
  },
  {
    name: 'seed',
    usage: 'seed [value]',
    help: 'Show the run seed, or start a new run with the given seed ("seed random" for a fresh one).',
    run: (args, { game }) => {
      if (args.length === 0) return `Run seed: ${game.state.runSeed}`;
      const seed = args[0] === 'random' ? randomSeed() : args.join(' ');
      game.dispatch({ type: 'NewRun', seed });
      return `New run with seed "${seed}".`;
    },
  },
  {
    name: 'floor',
    usage: `floor <1-${MAX_DEPTH}>`,
    help: 'Jump to a floor (also regenerates it and resets its timer).',
    run: (args, { game }) => {
      const depth = num(args[0]);
      if (depth === null || depth < 1 || depth > MAX_DEPTH) return `Usage: floor <1-${MAX_DEPTH}>`;
      game.dispatch({ type: 'DevGotoFloor', depth });
      return `Now on floor ${game.state.floor.depth}: ${game.state.floor.themeName}.`;
    },
  },
  {
    name: 'regen',
    usage: 'regen',
    help: 'Rebuild the current floor from its seed and reset the timer.',
    run: (_args, { game }) => {
      game.dispatch({ type: 'DevGotoFloor', depth: game.state.floor.depth });
      return 'Floor rebuilt.';
    },
  },
  {
    name: 'reveal',
    usage: 'reveal',
    help: 'Mark the whole floor as explored.',
    run: (_args, { game }) => {
      game.dispatch({ type: 'DevReveal' });
      return 'Floor revealed.';
    },
  },
  {
    name: 'key',
    usage: 'key <red|blue|green|yellow|all>',
    help: 'Put a key on the Key Ring.',
    run: (args, { game }) => {
      if (!args[0]) return 'Usage: key <red|blue|green|yellow|all>';
      game.dispatch({ type: 'DevGiveKey', keyId: args[0].toLowerCase() });
      return `Key Ring: ${game.state.party.keyRing.join(', ') || 'empty'}`;
    },
  },
  {
    name: 'gen',
    usage: 'gen',
    help: 'Show how this floor was generated.',
    run: (_args, { game }) => {
      const f = game.state.floor;
      const kinds: Record<string, number> = {};
      for (const r of f.rooms) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
      return [
        `Floor ${f.depth}, ${f.width}x${f.height}, built in ${f.genAttempts} attempt(s).`,
        `Districts: ${f.districts.map((d) => d.style).join(', ')}`,
        `Rooms: ${f.rooms.length} (${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')})`,
        `Locks: ${Object.values(f.locks).join(', ') || 'none'}. Pickups left: ${f.pickups.length}.`,
        `Farthest tile from a stairwell: ${f.collapseMax} steps.`,
      ].join('\n');
    },
  },
  {
    name: 'tp',
    usage: 'tp <x> <y> | tp stairs [n]',
    help: 'Teleport the leader to a walkable tile, or to stairwell n (1 = farthest from the entry).',
    run: (args, { game }) => {
      const s = game.state;
      let x = num(args[0]);
      let y = num(args[1]);
      if (args[0] === 'stairs') {
        const st = s.floor.stairs[(num(args[1]) ?? 1) - 1];
        if (!st) return `This floor has ${s.floor.stairs.length} stairwells.`;
        x = st.x;
        y = st.y;
      }
      if (x === null || y === null) return 'Usage: tp <x> <y> | tp stairs [n]';
      game.dispatch({ type: 'DevTeleport', actorId: s.party.leader, x, y });
      const pos = leaderOf(game.state).pos;
      return pos.x === x && pos.y === y ? `Teleported to ${x},${y}.` : `Cannot stand on ${x},${y}.`;
    },
  },
  {
    name: 'where',
    usage: 'where',
    help: 'Show the leader position and the stairwell positions.',
    run: (_args, { game }) => {
      const s = game.state;
      const p = leaderOf(s).pos;
      const stairs = s.floor.stairs.map((v) => `${v.x},${v.y}`).join('  ');
      return `Leader at ${p.x},${p.y}. Map ${s.floor.width}x${s.floor.height}. Stairwells: ${stairs}`;
    },
  },
  {
    name: 'mobs',
    usage: 'mobs',
    help: 'List what lives on this floor, and the mob ids that "spawn" accepts.',
    run: (_args, { game }) => {
      const s = game.state;
      const here = Object.values(s.actors).filter((a) => a.faction === 'dungeon' && a.hp > 0);
      const lines = here.map(
        (a) => `${a.glyph} ${a.name.padEnd(20)} ${String(a.hp).padStart(3)}/${String(a.hpMax).padEnd(3)} at ${a.pos.x},${a.pos.y}  ${a.aware ? 'aware' : a.behavior}`,
      );
      const ids = mobsForTheme(s.floor.themeId).map((m) => m.id).join(', ');
      return [`${here.length} mobs on this floor.`, ...lines, `Ids for this theme: ${ids}`].join('\n');
    },
  },
  {
    name: 'spawn',
    usage: 'spawn <mob id> [dx dy] [asleep|guard|wander]',
    help: 'Put a mob near the leader (default 3 tiles east). See "mobs" for ids.',
    run: (args, { game }) => {
      const s = game.state;
      const def = args[0] ? mobDef(args[0]) : undefined;
      if (!def) return 'Usage: spawn <mob id> [dx dy] [asleep|guard|wander]. See "mobs" for ids.';
      const p = leaderOf(s).pos;
      const x = p.x + (num(args[1]) ?? 3);
      const y = p.y + (num(args[2]) ?? 0);
      const behavior = args[3] === 'asleep' || args[3] === 'wander' ? args[3] : 'guard';
      const before = Object.keys(s.actors).length;
      game.dispatch({ type: 'DevSpawnMob', defId: def.id, x, y, behavior });
      return Object.keys(game.state.actors).length > before ? `Spawned ${def.name} at ${x},${y}.` : `Cannot put anything on ${x},${y}.`;
    },
  },
  {
    name: 'heal',
    usage: 'heal',
    help: 'Restore the party to full hit points and clear statuses.',
    run: (_args, { game }) => {
      game.dispatch({ type: 'DevHeal' });
      return 'Healed.';
    },
  },
  {
    name: 'killall',
    usage: 'killall',
    help: 'Kill every mob on the floor.',
    run: (_args, { game }) => {
      game.dispatch({ type: 'DevKillMobs' });
      return 'The floor is quiet.';
    },
  },
  {
    name: 'give',
    usage: 'give <item id|random> [tier] [affix ids]',
    help: 'Put an item in the bag. See "items" for ids and "affixes" for affix ids.',
    run: (args, { game }) => {
      const id = args[0]?.toLowerCase();
      if (!id) return 'Usage: give <item id|random> [tier] [affix ids]. See "items".';
      if (id !== 'random' && !findItemDef(id)) return `No item called "${id}". See "items".`;
      const tier = asTier(args[1]);
      const affixes = args.slice(tier ? 2 : 1).filter((a) => AFFIXES.some((x) => x.id === a));
      const bag = leaderOf(game.state).inventory;
      const before = new Map(bag.map((it) => [it.uid, it.qty]));
      game.dispatch({ type: 'DevGiveItem', defId: id, tier, affixes });
      const got = leaderOf(game.state).inventory.find((it) => before.get(it.uid) !== it.qty);
      return got ? `Given: ${itemName(got)} (${TIER_NAMES[got.tier]}).` : 'It did not fit in the bag. It is at your feet, if anywhere.';
    },
  },
  {
    name: 'items',
    usage: 'items [text]',
    help: 'List item ids, optionally only those containing some text.',
    run: (args) => {
      const want = args[0]?.toLowerCase() ?? '';
      const rows = ITEMS.filter((d) => d.id.includes(want) || d.kind.includes(want)).map(
        (d) => `${d.id.padEnd(24)} ${d.kind.padEnd(11)} ${d.sig ? 'signature' : ''}`,
      );
      return rows.length > 0 ? rows.join('\n') : 'Nothing matches.';
    },
  },
  {
    name: 'affixes',
    usage: 'affixes',
    help: 'List affix ids that "give" accepts.',
    run: () => AFFIXES.map((a) => `${a.id.padEnd(18)} ${a.label.padEnd(22)} ${a.on}`).join('\n'),
  },
  {
    name: 'box',
    usage: 'box [tier] [count]',
    help: 'Add unopened boxes (default one Stock box). They open in a safe room; see "safe".',
    run: (args, { game }) => {
      const tier = asTier(args[0]) ?? 'stock';
      const count = Math.max(1, Math.min(20, num(args[asTier(args[0]) ? 1 : 0]) ?? 1));
      for (let i = 0; i < count; i++) game.dispatch({ type: 'DevGiveBox', tier });
      return `${count} ${TIER_NAMES[tier]} box${count === 1 ? '' : 'es'} added. Unopened: ${game.state.party.boxes.length}.`;
    },
  },
  {
    name: 'ach',
    usage: 'ach [id]',
    help: 'List achievements, or grant one.',
    run: (args, { game }) => {
      const earned = game.state.achievements.earned;
      if (!args[0]) {
        return ACHIEVEMENTS.map((a) => `${earned.includes(a.id) ? '*' : ' '} ${a.id.padEnd(24)} ${a.tier.padEnd(8)} ${a.name}`).join('\n');
      }
      const def = ACHIEVEMENTS.find((a) => a.id === args[0]!.toLowerCase());
      if (!def) return `No achievement called "${args[0]}". Type ach for the list.`;
      if (earned.includes(def.id)) return `${def.name} has already been earned this run.`;
      game.dispatch({ type: 'DevGrantAchievement', id: def.id });
      return `Granted: ${def.name}.`;
    },
  },
  {
    name: 'safe',
    usage: 'safe [n]',
    help: 'Teleport the leader into a safe room.',
    run: (args, { game }) => {
      const s = game.state;
      const rooms = s.floor.rooms.filter((r) => r.kind === 'safe');
      const room = rooms[(num(args[0]) ?? 1) - 1];
      if (!room) return `This floor has ${rooms.length} safe room(s).`;
      const x = room.x + Math.floor(room.w / 2);
      const y = room.y + Math.floor(room.h / 2);
      game.dispatch({ type: 'DevTeleport', actorId: s.party.leader, x, y });
      return game.state.inSafeRoom ? `In the safe room at ${x},${y}.` : `Could not stand on ${x},${y}.`;
    },
  },
  {
    name: 'clock',
    usage: 'clock <seconds|pause|resume>',
    help: 'Set the time left on the floor, or hold/release the clock.',
    run: (args, { game }) => {
      if (args[0] === 'pause' || args[0] === 'resume') {
        game.dispatch({ type: 'DevPauseClock', paused: args[0] === 'pause' });
        return args[0] === 'pause' ? 'Clock held.' : 'Clock released.';
      }
      const seconds = num(args[0]);
      if (seconds === null || seconds < 0) return 'Usage: clock <seconds|pause|resume>';
      game.dispatch({ type: 'DevSetClock', remainingMs: seconds * 1000 });
      return `Clock set to ${Math.round(game.state.clock.remainingMs / 1000)}s.`;
    },
  },
  {
    name: 'speed',
    usage: 'speed <tiles per second>',
    help: 'Set the leader exploration speed (default 8).',
    run: (args, { game }) => {
      const speed = num(args[0]);
      if (speed === null || speed <= 0) return 'Usage: speed <tiles per second>';
      game.dispatch({ type: 'DevSetSpeed', actorId: game.state.party.leader, speed });
      return `Speed set to ${speed} tiles per second.`;
    },
  },
  {
    name: 'viewers',
    usage: 'viewers <count>',
    help: 'Set the viewer count.',
    run: (args, { game }) => {
      const n = num(args[0]);
      if (n === null || n < 0) return 'Usage: viewers <count>';
      game.dispatch({ type: 'DevSetViewers', viewers: n });
      return `Viewers set to ${game.state.party.viewers}.`;
    },
  },
  {
    name: 'followers',
    usage: 'followers <count>',
    help: 'Set the follower count. Fan Boxes for the milestones passed arrive at once.',
    run: (args, { game }) => {
      const n = num(args[0]);
      if (n === null || n < 0) return 'Usage: followers <count>';
      game.dispatch({ type: 'DevSetFollowers', followers: n });
      return `Followers set to ${game.state.party.followers}.`;
    },
  },
  {
    name: 'credits',
    usage: 'credits <amount>',
    help: 'Add credits (or take them away with a negative number).',
    run: (args, { game }) => {
      const n = num(args[0]);
      if (n === null) return 'Usage: credits <amount>';
      game.dispatch({ type: 'DevGiveCredits', amount: n });
      return `Credits: ${game.state.party.credits}.`;
    },
  },
  {
    name: 'mutator',
    usage: 'mutator [id|none]',
    help: 'List floor mutators, or put one in force now. Spawn-time effects need "regen" after.',
    run: (args, { game }) => {
      if (args.length === 0) {
        return MUTATORS.map((m) => `${m.id.padEnd(18)} ${m.name}: ${m.desc}`).join('\n');
      }
      const def = mutatorDef(args[0]);
      if (!def && args[0] !== 'none') return `No mutator "${args[0]}". Type mutator for the list.`;
      game.dispatch({ type: 'DevSetMutator', id: def?.id ?? null });
      return def ? `In force: ${def.name}.` : 'No mutator in force.';
    },
  },
  {
    name: 'sponsor',
    usage: 'sponsor [id|none] [tier]',
    help: 'List sponsors, or sign with one now (gifts included).',
    run: (args, { game }) => {
      if (args.length === 0) {
        return SPONSORS.map((sp) => `${sp.id.padEnd(12)} ${sp.name}. Wants: ${sp.want.text} Clause: ${sp.clause.text}`).join('\n');
      }
      const def = sponsorDef(args[0]);
      if (!def && args[0] !== 'none') return `No sponsor "${args[0]}". Type sponsor for the list.`;
      game.dispatch({ type: 'DevSetSponsor', id: def?.id ?? null, tier: asTier(args[1]) });
      return def ? `Signed with ${def.name}.` : 'Unsigned.';
    },
  },
  {
    name: 'request',
    usage: 'request [id]',
    help: 'List fan requests, or have the fans ask for one now.',
    run: (args, { game }) => {
      if (args.length === 0) return REQUESTS.map((r) => `${r.id.padEnd(16)} ${r.fan}: ${r.text}`).join('\n');
      const def = requestDef(args[0]);
      if (!def) return `No request "${args[0]}". Type request for the list.`;
      game.dispatch({ type: 'DevFanRequest', id: def.id });
      return `${def.fan} asks: ${def.text}`;
    },
  },
  {
    name: 'intermission',
    usage: 'intermission',
    help: 'Clear the floor now and go to the intermission.',
    run: (_args, { game }) => {
      if (game.state.mode !== 'explore') return 'Only while exploring.';
      if (game.state.floor.depth >= MAX_DEPTH) return 'The last floor has no intermission.';
      game.dispatch({ type: 'DevIntermission' });
      return 'Intermission.';
    },
  },
  {
    name: 'xp',
    usage: 'xp <amount>',
    help: 'Give the party experience.',
    run: (args, { game }) => {
      const amount = num(args[0]);
      if (amount === null || amount <= 0) return 'Usage: xp <amount>';
      game.dispatch({ type: 'DevGiveXp', amount });
      const a = leaderOf(game.state);
      return `Level ${a.level}. ${a.attrPoints} attribute points, ${a.perkPicks} perk picks.`;
    },
  },
  {
    name: 'attr',
    usage: 'attr <name> <value>',
    help: `Set an attribute: ${ATTR_IDS.join(', ')}.`,
    run: (args, { game }) => {
      const attr = ATTR_IDS.find((id) => id === args[0]?.toLowerCase());
      const value = num(args[1]);
      if (!attr || value === null) return `Usage: attr <${ATTR_IDS.join('|')}> <value>`;
      game.dispatch({ type: 'DevSetAttr', attr, value });
      return `${attr} is ${leaderOf(game.state).attrs[attr]}.`;
    },
  },
  {
    name: 'skill',
    usage: 'skill [id] [level]',
    help: 'List skills, or set one (1 to 15).',
    run: (args, { game }) => {
      const a = leaderOf(game.state);
      if (args.length === 0) return SKILLS.map((d) => `${d.id.padEnd(14)} ${a.skills[d.id]?.level ?? 1}`).join('\n');
      const level = num(args[1]);
      if (!SKILLS.some((d) => d.id === args[0]) || level === null) return 'Usage: skill <id> <level>';
      game.dispatch({ type: 'DevSetSkill', skill: args[0]!, level });
      return `${args[0]} is ${a.skills[args[0] as keyof typeof a.skills]?.level}.`;
    },
  },
  {
    name: 'perk',
    usage: 'perk [id]',
    help: 'List perks, or take one.',
    run: (args, { game }) => {
      const a = leaderOf(game.state);
      if (args.length === 0) return PERKS.map((p) => `${a.perks.includes(p.id) ? '*' : ' '} ${p.id.padEnd(18)} ${p.desc}`).join('\n');
      if (!perkDef(args[0])) return `No perk called "${args[0]}".`;
      game.dispatch({ type: 'DevGivePerk', id: args[0]! });
      return `Perks: ${a.perks.join(', ')}`;
    },
  },
  {
    name: 'learn',
    usage: 'learn [id|all]',
    help: 'List spells and abilities, or learn one ("learn all" for every spell).',
    run: (args, { game }) => {
      const a = leaderOf(game.state);
      if (args.length === 0) return ABILITIES.map((d) => `${a.abilities.some((k) => k.id === d.id) ? '*' : ' '} ${d.id.padEnd(22)} ${d.kind.padEnd(7)} ${d.text}`).join('\n');
      const ids = args[0] === 'all' ? SPELLS.map((d) => d.id) : [args[0]!];
      if (ids.some((id) => !abilityDef(id))) return `No ability called "${args[0]}".`;
      for (const id of ids) game.dispatch({ type: 'DevLearn', id });
      return `Known: ${a.abilities.map((k) => k.id).join(', ')}`;
    },
  },
  {
    name: 'boss',
    usage: 'boss [id] [dx dy]',
    help: 'List bosses, or put one near the leader (default 4 tiles east).',
    run: (args, { game }) => {
      if (args.length === 0) return BOSSES.map((d) => `${d.id.padEnd(20)} ${d.boss.tier.padEnd(9)} ${d.theme.padEnd(12)} ${d.name}`).join('\n');
      const def = bossDef(args[0]);
      if (!def) return `No boss called "${args[0]}".`;
      const p = leaderOf(game.state).pos;
      const x = p.x + (num(args[1]) ?? 4);
      const y = p.y + (num(args[2]) ?? 0);
      const before = Object.keys(game.state.actors).length;
      game.dispatch({ type: 'DevSpawnBoss', id: def.id, x, y });
      return Object.keys(game.state.actors).length > before ? `${def.name} is at ${x},${y}.` : `Cannot put anything on ${x},${y}.`;
    },
  },
  {
    name: 'elite',
    usage: 'elite [affix] [mob id] [dx dy]',
    help: 'List elite affixes, or put an elite near the leader (default: the first mob of this floor, 3 tiles east).',
    run: (args, { game }) => {
      if (args.length === 0) return ELITES.map((d) => `${d.id.padEnd(12)} ${d.text}`).join('\n');
      const s = game.state;
      const elite = eliteDef(args[0]);
      if (!elite) return `No elite affix called "${args[0]}".`;
      const def = args[1] ? mobDef(args[1]) : mobsForTheme(s.floor.themeId)[0];
      if (!def) return `No mob called "${args[1]}".`;
      const p = leaderOf(s).pos;
      const x = p.x + (num(args[2]) ?? 3);
      const y = p.y + (num(args[3]) ?? 0);
      const before = Object.keys(s.actors).length;
      game.dispatch({ type: 'DevSpawnElite', defId: def.id, elite: elite.id, x, y });
      return Object.keys(game.state.actors).length > before ? `${elite.name} ${def.name} is at ${x},${y}.` : `Cannot put anything on ${x},${y}.`;
    },
  },
  {
    name: 'theme',
    usage: 'theme [id]',
    help: 'List themes and their rules, or rebuild this floor in one.',
    run: (args, { game }) => {
      if (args.length === 0) return THEMES.map((t) => `${t.id.padEnd(12)} ${t.rule.name}: ${t.rule.text}`).join('\n');
      if (!THEMES.some((t) => t.id === args[0])) return `No theme called "${args[0]}".`;
      game.dispatch({ type: 'DevSetTheme', id: args[0]! });
      return `This floor is now ${game.state.floor.themeName}.`;
    },
  },
  {
    name: 'rule',
    usage: 'rule <tide|pressure [s]|ticket|fire|house [id]>',
    help: "Poke this floor's rule: turn the tide, add valve pressure, take a ticket, light a fire here, or set the house rule.",
    run: (args, { game }) => {
      const th = game.state.floor.theme;
      switch (args[0]) {
        case 'tide':
          if (!th.tide) return 'There is no tide on this floor.';
          game.dispatch({ type: 'DevTheme', what: 'tide' });
          return `The tide is ${game.state.floor.theme.tide?.high ? 'in' : 'out'}.`;
        case 'pressure':
          if (!th.valves?.length) return 'There are no valves on this floor.';
          game.dispatch({ type: 'DevTheme', what: 'pressure', arg: args[1] ?? '30' });
          return `Added ${args[1] ?? '30'} seconds of pressure to ${th.valves.length} valves.`;
        case 'ticket':
          game.dispatch({ type: 'DevTheme', what: 'ticket' });
          return 'You are holding a ticket.';
        case 'fire':
          game.dispatch({ type: 'DevTheme', what: 'fire' });
          return 'Lit whatever will burn within a tile of you.';
        case 'house':
          if (th.houseRule === undefined) return 'There is no house rule on this floor.';
          if (!args[1]) return `House rule: ${th.houseRule}. Options: ${HOUSE_RULES.map((r) => r.id).join(', ')}.`;
          if (!HOUSE_RULES.some((r) => r.id === args[1])) return `No house rule called "${args[1]}".`;
          game.dispatch({ type: 'DevTheme', what: 'rule', arg: args[1] });
          return `House rule: ${args[1]}.`;
        default:
          return 'Usage: rule <tide|pressure [s]|ticket|fire|house [id]>';
      }
    },
  },
  {
    name: 'species',
    usage: 'species [id]',
    help: 'List species, or become one.',
    run: (args, { game }) => {
      if (args.length === 0) return SPECIES.map((d) => `${d.id.padEnd(12)} ${d.blurb}`).join('\n');
      if (!speciesDef(args[0])) return `No species called "${args[0]}".`;
      game.dispatch({ type: 'DevSetSpecies', id: args[0]! });
      return `Now a ${speciesDef(args[0])!.name}.`;
    },
  },
  {
    name: 'class',
    usage: 'class [id]',
    help: 'List classes, or take one.',
    run: (args, { game }) => {
      if (args.length === 0) return CLASSES.map((d) => `${d.id.padEnd(18)} ${d.blurb}`).join('\n');
      if (!classDef(args[0])) return `No class called "${args[0]}".`;
      game.dispatch({ type: 'DevSetClass', id: args[0]! });
      return `Now a ${classDef(args[0])!.name}.`;
    },
  },
  {
    name: 'scrap',
    usage: 'scrap <amount>',
    help: 'Give (or take) scrap.',
    run: (args, { game }) => {
      const amount = num(args[0]);
      if (amount === null) return 'Usage: scrap <amount>';
      game.dispatch({ type: 'DevGiveScrap', amount });
      return `Scrap: ${game.state.party.scrap}`;
    },
  },
  {
    name: 'refill',
    usage: 'refill',
    help: 'Fill hit points, Mana and Charge, and clear cooldowns.',
    run: (_args, { game }) => {
      game.dispatch({ type: 'DevRefill' });
      return 'Topped up.';
    },
  },
  {
    name: 'style',
    usage: 'style',
    help: 'Show the play-style telemetry the Rebrand and perk offers read.',
    run: (_args, { game }) => {
      const shares = styleShares(game.state);
      const rows = Object.entries(shares).sort((x, y) => y[1] - x[1]).map(([tag, share]) => `${tag.padEnd(10)} ${(share * 100).toFixed(0)}%`);
      const raw = Object.entries(game.state.telemetry).map(([k, v]) => `${k}=${v}`).join('  ');
      return `${rows.join('\n')}\n${raw || '(no telemetry yet)'}`;
    },
  },
  {
    name: 'shop',
    usage: 'shop',
    help: 'Print what the shop in this safe room stocks.',
    run: (_args, { game }) => {
      const shop = currentShop(game.state);
      if (!shop) return 'No shop here. Stand in a safe room and press E first.';
      return shop.stock.map((e) => `${String(e.price).padStart(5)} cr  ${e.item.qty} x ${trueName(e.item)}`).join('\n') || 'Sold out.';
    },
  },
  {
    name: 'cell',
    usage: 'cell <pixels>',
    help: 'Set the map tile size (8-48).',
    run: (args, ctx) => {
      const px = num(args[0]);
      if (px === null) return 'Usage: cell <pixels>';
      return `Tile size is now ${ctx.setCellSize(px)}px.`;
    },
  },
  {
    name: 'state',
    usage: 'state',
    help: 'Print a summary of the game state.',
    run: (_args, { game }) => {
      const s = game.state;
      return JSON.stringify(
        {
          seed: s.runSeed,
          mode: s.mode,
          tick: s.tick,
          floor: { depth: s.floor.depth, theme: s.floor.themeId, size: `${s.floor.width}x${s.floor.height}` },
          themeOrder: s.themeOrder,
          clock: s.clock,
          leader: leaderOf(s),
          party: s.party,
          show: { ...s.show, counters: undefined, notices: undefined },
          intermission: s.intermission,
          inSafeRoom: s.inSafeRoom,
          combat: s.combat,
          stats: s.stats,
          achievements: { earned: s.achievements.earned, counters: s.achievements.counters },
          narrator: { linesUsed: s.narrator.used.length, lastAmbientMs: s.narrator.lastAmbientMs },
        },
        null,
        2,
      );
    },
  },
  {
    name: 'save',
    usage: 'save',
    help: 'Save the current state to this browser.',
    run: async (_args, { game }) => {
      const text = serialize(game.state);
      await kvSet(SAVE_KEY, text);
      return `Saved (${(text.length / 1024).toFixed(1)} KB).`;
    },
  },
  {
    name: 'load',
    usage: 'load',
    help: 'Load the state saved with "save".',
    run: async (_args, { game }) => {
      const text = await kvGet(SAVE_KEY);
      if (!text) return 'No save found.';
      game.load(deserialize(text));
      return 'Loaded.';
    },
  },
  {
    name: 'wipe',
    usage: 'wipe',
    help: 'Delete the dev save from this browser.',
    run: async () => {
      await kvDelete(SAVE_KEY);
      return 'Save deleted.';
    },
  },
];

export async function runDevCommand(line: string, ctx: DevContext): Promise<string> {
  const parts = line.trim().split(/\s+/).filter(Boolean);
  const name = parts[0]?.toLowerCase();
  if (!name) return '';
  const cmd = COMMANDS.find((c) => c.name === name);
  if (!cmd) return `Unknown command "${name}". Type help.`;
  try {
    return await cmd.run(parts.slice(1), ctx);
  } catch (err) {
    return `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
}
