import { TheName, theName } from '../core/names';
import { BOX_SOURCES } from '../content/boxes';
import { findItemDef, SLOT_NAMES, TIER_NAMES } from '../content/items';
import { keyDef } from '../content/keys';
import { STATUSES } from '../content/statuses';
import type { Game } from '../core/game';
import { leaderOf, type ItemInstance } from '../core/types';
import { abilityDef } from '../content/abilities';
import { perkDef } from '../content/perks';
import { itemName } from '../sim/gear';
import { formatClock } from './format';
import { bleep, settings } from './settings';
import { mutatorDef } from '../content/mutators';
import { pollChoice } from '../content/polls';
import { sponsorDef } from '../content/sponsors';
import { vendorDef } from '../content/vendors';
import { eliteDef } from '../content/elites';
import { kitDef } from '../content/kits';
import { themeById } from '../content/themes';
import { activePanel, banners, bossCard, boxReveals, encounter, strayMet, feedEntries, logEntries, viewerTick, type FeedEntry, type LogEntry } from './signals';

const MAX_ENTRIES = 300;
let salvageExplained = false;
let nextId = 1;

function stack(item: ItemInstance): string {
  return item.qty > 1 ? `${item.qty} x ${itemName(item)}` : itemName(item);
}

export function pushLog(kind: LogEntry['kind'], text: string): void {
  const next = [...logEntries.value, { id: nextId++, kind, text }];
  logEntries.value = next.length > MAX_ENTRIES ? next.slice(next.length - MAX_ENTRIES) : next;
}

const MAX_FEED = 60;

export function pushFeed(kind: FeedEntry['kind'], text: string): void {
  feedEntries.value = [{ id: nextId++, kind, text }, ...feedEntries.value].slice(0, MAX_FEED);
}

function count(n: number): string {
  return Math.abs(n).toLocaleString('en-US');
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function listNames(names: string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([n, c]) => (c > 1 ? `${c} x ${n}` : n)).join(', ');
}

/** Turn game events into log lines. */
export function attachLog(game: Game): () => void {
  // Crawlers go by name, everything else is "the Something".
  const label = (id: string, name: string) => (game.state.party.members.includes(id) ? name : theName(name));
  return game.events.onAny((e) => {
    switch (e.type) {
      case 'RunStarted':
        salvageExplained = false;
        boxReveals.value = [];
        banners.value = [];
        feedEntries.value = [];
        viewerTick.value = null;
        bossCard.value = null;
        pushLog('system', `New crawler printed: ${e.crawlerName}. Run seed: ${e.runSeed}.`);
        if (e.kit !== 'none') pushLog('system', `Starting kit: ${kitDef(e.kit).name}. ${kitDef(e.kit).blurb}`);
        if (e.estateFrom) pushLog('loot', `An Estate Box from ${e.estateFrom} is waiting. It opens anywhere: press B.`);
        break;
      case 'FloorEntered': {
        pushLog('system', `Floor ${e.depth}: ${e.themeName}. Find a stairwell before the floor collapses.`);
        {
          const theme = themeById(e.themeId);
          pushLog('system', `${theme.rule.name}: ${theme.rule.text}`);
        }
        const rule = mutatorDef(game.state.show.mutator);
        if (rule && e.depth === 1) pushLog('alert', `In force on this floor: ${rule.name}. ${rule.desc}`);
        break;
      }
      case 'FloorCleared':
        pushLog('system', `Left floor ${e.depth} with ${formatClock(e.remainingMs)} on the clock.`);
        break;
      case 'StairsReached':
        pushLog('system', 'You are standing on a stairwell. Press Enter to descend.');
        break;
      case 'DoorLockedBump': {
        const key = keyDef(e.keyId);
        pushLog('system', `Locked. This door needs the ${key.name} (${key.glyph}).`);
        break;
      }
      case 'DoorOpened':
        if (e.unlockedWith) pushLog('system', `Unlocked with the ${keyDef(e.unlockedWith).name}.`);
        break;
      case 'PickedUp':
        if (e.pickup.kind === 'key') {
          const key = keyDef(e.pickup.keyId);
          pushLog('system', `Picked up the ${key.name} (${key.glyph}). It is on your Key Ring.`);
        } else if (e.pickup.kind === 'credits') {
          pushLog('system', `Picked up ${e.pickup.amount} credits.`);
        } else {
          const def = findItemDef(e.pickup.item.defId);
          const hint = def?.kind === 'consumable' ? 'Number keys use what is on the hotbar.' : 'Press I to look at it.';
          const it = e.pickup.item;
          if (it.unidentified) pushLog('loot', `Picked up: ${itemName(it)}. Put it on to find out what it is, or identify it at a workbench.`);
          else pushLog('loot', `Picked up: ${stack(it)} (${TIER_NAMES[it.tier]}). ${hint}`);
        }
        break;
      case 'Healed':
        pushLog('good', e.amount > 0 ? `+${e.amount} HP.` : 'You were already at full health. That did nothing.');
        break;
      case 'ItemEquipped':
        pushLog('loot', `Equipped: ${itemName(e.item)} (${SLOT_NAMES[e.slot].toLowerCase()}).`);
        break;
      case 'ItemUnequipped':
        pushLog('system', `Took off: ${itemName(e.item)}.`);
        break;
      case 'ItemDropped':
        pushLog('system', `Dropped: ${stack(e.item)}.`);
        break;
      case 'ItemUsed':
        pushLog('system', `${e.at ? 'Threw' : 'Used'}: ${itemName(e.item)}.`);
        break;
      case 'LootDropped':
        pushLog('loot', `It dropped something: ${itemName(e.item)}.`);
        break;
      case 'SignatureTriggered':
        pushLog('loot', e.text);
        break;
      case 'ClockAdjusted': {
        const seconds = Math.round(Math.abs(e.deltaMs) / 1000);
        pushLog(e.deltaMs > 0 ? 'good' : 'hurt', `${e.reason}: ${e.deltaMs > 0 ? '+' : '-'}${seconds} seconds on the floor clock.`);
        break;
      }
      case 'StairwellPlaced':
        pushLog('alert', 'A stairwell unfolds under your feet. Press Enter to descend.');
        break;
      case 'BoxAwarded':
        pushLog('trophy', `${BOX_SOURCES[e.box.source].name} awarded: ${TIER_NAMES[e.box.tier]}, for "${e.box.reason}". It opens in a safe room.`);
        if (e.box.source === 'fan') pushFeed('fan', `A fan sent a ${TIER_NAMES[e.box.tier]} box (${e.box.reason}).`);
        else if (e.box.source === 'sponsor') pushFeed('sponsor', `${e.box.reason} sent a ${TIER_NAMES[e.box.tier]} box.`);
        break;
      case 'BoxOpened': {
        const parts = e.items.map(stack);
        if (e.credits > 0) parts.push(`${e.credits} credits`);
        pushLog('loot', `${TIER_NAMES[e.box.tier]} box opened: ${parts.join(', ')}.${e.piled ? ` Bag full: ${e.piled} on the pile, to take, sell or scrap from the box screen.` : ''}`);
        boxReveals.value = [{ id: nextId++, box: e.box, items: e.items, credits: e.credits, comment: null }, ...boxReveals.value].slice(0, 12);
        break;
      }
      case 'BoxesVoided':
        pushLog('alert', `${e.count} unopened box${e.count === 1 ? ' is' : 'es are'} voided by the ${e.reason}.`);
        break;
      case 'AchievementEarned':
        pushLog('trophy', `Achievement: ${e.name}. ${e.desc}`);
        break;
      case 'SafeRoomEntered':
        pushLog('good', 'Safe room. The clock is held and nothing hostile can come in. B opens boxes; E is the shop, the workbench and a bed.');
        break;
      case 'ViewersChanged':
        viewerTick.value = { id: nextId++, delta: e.delta, reason: e.reason };
        // The Feed keeps the ones worth reading; the trickle would drown it.
        if (Math.abs(e.delta) >= 10) pushFeed(e.delta > 0 ? 'up' : 'down', `${e.delta > 0 ? '+' : '-'}${count(e.delta)} viewers: ${e.reason}.`);
        break;
      case 'AudienceBored':
        pushLog(
          'alert',
          e.why === 'idle'
            ? 'The audience is getting bored. Viewers are leaving until you do something.'
            : e.why === 'safe'
              ? 'You have been in the safe room a while. Viewers are leaving.'
              : `The audience has seen enough of ${e.detail}. Kills made the same way are worth fewer viewers.`,
        );
        break;
      case 'FanRequestMade':
        pushLog('trophy', `Fan request from ${e.fan}: "${e.text}" Do it on this floor for a Fan Box.`);
        pushFeed('fan', `${e.fan} asks: "${e.text}"`);
        break;
      case 'FanRequestDone':
        pushLog('trophy', `Fan request honoured: "${e.text}"`);
        pushFeed('fan', `${e.fan} got what they asked for.`);
        break;
      case 'FanRequestFailed':
        pushLog('system', `Fan request missed (${e.why}): "${e.text}"`);
        pushFeed('down', `${e.fan} did not get what they asked for.`);
        break;
      case 'Rested':
        pushLog('good', e.amount > 0 ? `You rest. +${e.amount} HP, and everything else is topped up.` : 'You rest. You did not need to.');
        break;
      case 'ShopVisited': {
        const v = vendorDef(e.vendor);
        pushLog('system', `${v.name}, ${v.title}: "${e.items > 0 ? v.greeting : v.empty}"`);
        break;
      }
      case 'ItemBought': {
        const v = vendorDef(e.vendor);
        pushLog('loot', `Bought: ${itemName(e.item)} for ${e.price} credits. ${v.name}: "${v.bought[e.item.uid % v.bought.length]}"`);
        break;
      }
      case 'ItemSold': {
        const v = vendorDef(e.vendor);
        pushLog('system', `Sold: ${stack(e.item)} for ${e.price} credits. ${v.name}: "${v.sold[e.item.uid % v.sold.length]}"`);
        break;
      }
      case 'ItemIdentified':
        pushLog(e.flawed ? 'hurt' : 'loot', `Identified: ${itemName(e.item)} (${TIER_NAMES[e.item.tier]}).${e.flawed ? ' There is something wrong with it.' : ''}`);
        break;
      case 'ItemRefitted':
        pushLog('loot', `Refitted: ${itemName(e.item)} is now made for floor ${e.item.level}. ${e.cost} credits.`);
        break;
      case 'SegmentStarted':
        pushLog('alert', `${e.name.toUpperCase()}, ${e.seconds} seconds: ${e.text}`);
        pushFeed('vote', `Now on the floor: ${e.name}.`);
        break;
      case 'SegmentEnded':
        pushLog(e.outcome === 'won' ? 'good' : e.outcome === 'lost' ? 'hurt' : 'system', e.text);
        break;
      case 'PollOpened':
        pushLog('alert', `THE PHONE-IN: the audience is voting on what happens to you. ${e.options.map((id) => pollChoice(id)?.name).join(', or ')}. Thirty seconds. V to have a say.`);
        pushFeed('vote', 'The lines are open. Vote now.');
        break;
      case 'PollLeaned':
        pushLog('system', `Your followers pile in: +${e.points} points for "${e.name}".${e.changed ? ' That puts it in front.' : ''}`);
        pushFeed('vote', `The crawler's followers pushed "${e.name}" by ${e.points} points.`);
        break;
      case 'PollClosed':
        pushLog(e.kind === 'gift' ? 'good' : 'hurt', `THE VOTE: "${e.name}" wins with ${e.share}%. ${e.text}`);
        pushFeed('vote', `Vote result: ${e.name}, ${e.share}%.${e.leaned ? ' The crawler had a hand in that.' : ''}`);
        break;
      case 'PollEffectOver':
        if (e.id === 'blackout') pushLog('good', 'The lights come back on.');
        break;
      case 'StrayBumped':
        strayMet.value = e.actorId;
        activePanel.value = 'companion';
        break;
      case 'StraySpotted':
        pushLog('loot', `A stray: ${e.kind}. Walk into it to take it on.`);
        break;
      case 'CompanionAdopted':
        pushLog('loot', `${e.name} the ${e.kind} is with you now. It follows, and it fights without being told. H for how it is doing.`);
        pushFeed('fan', `The crawler has a pet. Chat has not stopped typing "${e.name.toUpperCase()}" for a minute.`);
        break;
      case 'CompanionDown':
        pushLog('hurt', `${e.name} is down: ${e.cause}. Out cold until you rest in a safe room or reach the next floor.`);
        pushFeed('down', `${e.name} is down. The chat is inconsolable, and blames you.`);
        break;
      case 'CompanionBack':
        pushLog('good', e.why === 'rest' ? `${e.name} comes round, shakes itself and is fine.` : `${e.name} is back on its feet for the new floor.`);
        break;
      case 'CompanionFans':
        pushLog('loot', `${e.name}'s fan club has sent a box. ${count(e.fans)} fans. Bond ${e.bond}: it is tougher and hits harder.`);
        pushFeed('fan', `${e.name} now has ${count(e.fans)} fans of its own, which is more than some crawlers.`);
        break;
      case 'CompanionCollar':
        pushLog('system', e.item ? `${e.name} is now wearing the ${itemName(e.item)}.` : `${e.name} is not wearing anything round its neck.`);
        break;
      case 'RivalBumped':
        encounter.value = e.rivalId;
        activePanel.value = 'rival';
        break;
      case 'RivalSpotted':
        pushLog('system', `Another crawler: ${e.name}. Walk into them to talk. Keep walking to squeeze past.`);
        break;
      case 'RivalNews':
        pushFeed('rival', e.text);
        break;
      case 'RivalStalking':
        pushLog('hurt', `${e.name} is watching you. Break their line of sight, pay them off, or get ready.`);
        break;
      case 'RivalTurned':
        pushLog('hurt', e.by === 'them' ? `${e.name} comes for you. "${e.taunt}"` : `${e.name} is not a bystander any more. "${e.taunt}"`);
        pushFeed('rival', e.by === 'them' ? `${e.name} has gone after another crawler. Chat is picking sides.` : `Crawler on crawler: somebody just swung at ${e.name}.`);
        break;
      case 'RivalKilled':
        pushLog('loot', `${e.name} is dead. ${count(e.followers)} of their followers are yours now, and ${e.credits} credits. What they carried is on the floor.${e.wronged ? ' They had done nothing to you. People saw.' : ''}`);
        pushFeed('rival', `${e.name} was killed by another crawler. ${count(e.followers)} followers have moved on to the killer.`);
        break;
      case 'RivalDied':
        pushLog('system', e.text);
        pushFeed('rival', e.text);
        break;
      case 'RivalDescended':
        pushLog(e.bet > 0 ? 'hurt' : 'system', `${e.name} has gone down the stairs${e.first ? ', first off the floor' : ''}.${e.bet > 0 ? ` You lose the ${e.bet} credits you put on it.` : ''}`);
        pushFeed('rival', `${e.name} is off the floor${e.first ? ' before anybody else' : ''}.`);
        break;
      case 'RaceWon':
        pushLog('loot', `You beat ${e.name} to the stairwell. ${e.winnings} credits.`);
        break;
      case 'RivalDeal':
        pushLog('system', e.text);
        break;
      case 'PileTaken':
        pushLog('loot', `Off the pile and into the bag: ${stack(e.item)}.`);
        break;
      case 'PileSold':
        pushLog('system', e.why === 'left' ? `Left on the pile: ${e.count} thing${e.count === 1 ? '' : 's'}, sold for you at ${e.credits} credits. You are welcome.` : `Pile sold: ${e.count} thing${e.count === 1 ? '' : 's'} for ${e.credits} credits.`);
        break;
      case 'BagGrew':
        pushLog('loot', e.why === 'floor' ? `Your bag holds ${e.slots} more: ${e.size} slots now. Survivors get luggage.` : `Bag let out by ${e.slots}: ${e.size} slots now. ${e.cost} credits.`);
        break;
      case 'ItemTinkered':
        pushLog('loot', `Tinkered: it is now ${itemName(e.item)}. ${e.cost} credits.`);
        break;
      case 'ItemRepossessed':
        pushLog('hurt', `Repossessed by ${e.by}: ${stack(e.item)}.`);
        break;
      case 'IntermissionStarted':
        pushLog(
          'system',
          `Intermission. ${count(e.viewers)} viewers at the bell, ${count(e.followersDelta)} new followers, ${e.timeBonus} credits for the time left.`,
        );
        if (e.followersDelta > 0) pushFeed('up', `+${count(e.followersDelta)} followers stayed on after floor ${e.depth}.`);
        break;
      case 'VoteNudged':
        pushLog('system', `You lean on the vote: +${e.points} points for ${e.name}.${e.changed ? ' That changes the result.' : ''}`);
        pushFeed('vote', `The crawler's followers pushed ${e.name} by ${e.points} points.`);
        break;
      case 'MutatorChosen':
        pushLog('alert', `The audience voted: ${e.name}. ${e.desc}`);
        pushFeed('vote', `Vote result: ${e.name}.`);
        break;
      case 'SponsorSigned': {
        const sp = sponsorDef(e.id);
        pushLog('trophy', `Signed with ${e.name}${e.bonus > 0 ? ` for ${e.bonus} credits` : ''}. They want: ${sp?.want.text ?? ''} The clause: ${sp?.clause.text ?? ''}`);
        pushFeed('sponsor', `${e.name} now sponsors this crawler.`);
        break;
      }
      case 'SponsorLost':
        pushLog(
          'alert',
          e.reason === 'breach'
            ? `${e.name} has dropped you: you ${e.why}. ${count(e.followersLost)} followers leave with them, and they want their gear back.`
            : `The deal with ${e.name} is over. They want their gear back.`,
        );
        pushFeed('sponsor', e.reason === 'breach' ? `${e.name} walked out. Clause broken.` : `${e.name} was replaced.`);
        break;
      case 'SafeRoomLeft':
        pushLog('system', 'You leave the safe room. The clock is running.');
        break;
      case 'SneakChanged':
        pushLog('system', e.sneaking ? 'Sneaking. Half speed, and things notice you from much closer.' : 'No longer sneaking.');
        break;
      case 'MobSpotted':
        pushLog('combat', `In sight: ${e.name}.`);
        break;
      case 'CombatStarted': {
        const who = listNames(e.enemies.map((m) => m.name));
        pushLog(
          'alert',
          e.ambush
            ? `You get the jump on: ${who}. They lose the first round. The floor clock is held.`
            : `Noticed by: ${who}. Fight. The floor clock is held.`,
        );
        break;
      }
      case 'CombatEnded':
        if (e.outcome === 'victory') pushLog('good', `Fight over in ${e.rounds} round${e.rounds === 1 ? '' : 's'}. The clock is running again.`);
        else if (e.outcome === 'fled') pushLog('system', 'You lost them. The clock is running again.');
        else if (e.outcome === 'safe') pushLog('good', 'Nothing hostile can follow you into a safe room. The fight is over.');
        break;
      case 'TurnStarted':
        if (e.skipped === 'stunned') pushLog('combat', `${capital(label(e.actorId, e.name))} is stunned and loses the turn.`);
        else if (e.party) pushLog('combat', `Round ${e.round}: your turn.`);
        break;
      case 'AttackHit':
        pushLog(
          e.targetIsParty ? 'hurt' : 'good',
          `${capital(label(e.attackerId, e.attackerName))} ${e.verb} ${label(e.targetId, e.targetName)} for ${e.damage}.`,
        );
        break;
      case 'AttackMissed':
        pushLog('combat', `${capital(label(e.attackerId, e.attackerName))} misses ${label(e.targetId, e.targetName)} (${e.attackName}).`);
        break;
      case 'ActorDamaged':
        pushLog(e.targetIsParty ? 'hurt' : 'good', `${capital(label(e.actorId, e.name))} takes ${e.amount} from ${e.source}.`);
        break;
      case 'StatusApplied': {
        const st = STATUSES[e.statusId];
        pushLog('combat', `${capital(label(e.actorId, e.name))} is ${st.name.toLowerCase()} for ${e.turns} turn${e.turns === 1 ? '' : 's'}. ${st.desc}`);
        break;
      }
      case 'MobKilled':
        if (e.xp > 0) pushLog('good', `${TheName(e.name)} is dead. +${e.xp} XP.`);
        break;
      case 'LevelUp':
        pushLog('good', `${e.name} is now level ${e.level}. More hit points, harder hits, and ${e.points} attribute points to spend${e.perk ? ', and a perk to pick' : ''}. Press C.`);
        break;
      case 'XpGained':
        pushLog('good', `+${e.amount} XP for ${e.reason}.`);
        break;
      case 'AttrRaised':
        pushLog('good', `${capital(e.attr)} is now ${e.value}.`);
        break;
      case 'PerkOffered':
        pushLog('trophy', `A perk is on offer: ${e.options.map((id) => perkDef(id)?.name ?? id).join(', ')}. Press C to pick one.`);
        break;
      case 'PerkChosen':
        pushLog('trophy', `Perk: ${e.name}. ${e.desc}`);
        break;
      case 'SkillUp':
        pushLog('good', `${e.name} is now ${e.level}.${e.technique ? ` New technique: ${e.technique}. ${e.text}` : ''}`);
        break;
      case 'AbilityLearned': {
        const what = e.kind === 'spell' ? 'spell' : e.kind === 'gadget' ? 'gadget' : 'ability';
        const slot = leaderOf(game.state).abilities.findIndex((k) => k.id === e.id) + 1;
        pushLog('trophy', `New ${what}: ${e.name}. ${abilityDef(e.id)?.text ?? ''}${slot >= 1 && slot <= 9 ? ` Shift+${slot} uses it.` : ' K lists it.'}`);
        break;
      }
      case 'AbilityLevelUp':
        pushLog('good', `${e.name} is now level ${e.level}.${e.upgrade ? ` ${e.upgrade}` : ' It hits harder.'}`);
        break;
      case 'AbilityUsed':
        pushLog('combat', `${leaderOf(game.state).name} uses ${e.name}.`);
        break;
      case 'BuildNote':
        pushLog(e.tone === 'system' ? 'system' : e.tone, e.text);
        break;
      case 'ScrapGained':
        // Every kill drops a little; say what it is for once, then let the counter speak.
        if (e.reason !== 'salvage') pushLog('loot', `+${e.amount} scrap (${e.reason}).`);
        else if (!salvageExplained) {
          salvageExplained = true;
          pushLog('loot', `+${e.amount} scrap, salvaged off the body. Every kill leaves some. A workbench (E, Craft) turns it into things.`);
        }
        break;
      case 'ItemCrafted':
        pushLog('loot', `Built: ${stack(e.item)}, for ${e.scrap} scrap.`);
        break;
      case 'ItemDismantled':
        pushLog('loot', `Took apart ${stack(e.item)}: +${e.scrap} scrap.`);
        break;
      case 'RecipeLearned':
        pushLog('trophy', `New recipe: ${e.name}. Any workbench will build it.`);
        break;
      case 'ExperimentDone':
        if (!e.success) pushLog(e.hurt > 0 ? 'hurt' : 'system', e.hurt > 0 ? `The experiment goes off in your face for ${e.hurt}. You learn nothing you can use.` : 'The experiment produces a smell and nothing else.');
        break;
      case 'Recharged':
        pushLog('good', `Recharged ${e.amount} Charge for ${e.cost} credits.`);
        break;
      case 'LockPicked':
        pushLog(e.success ? 'good' : 'alert', e.success ? `The lock gives (${e.chance}% chance).` : `The lock does not give (${e.chance}% chance). ${Math.round(e.lostMs / 1000)} seconds gone. P tries again.`);
        break;
      case 'ClockBreak':
        pushLog(e.ms > 0 ? 'good' : 'alert', e.ms > 0 ? `The floor clock stops for ${Math.round(e.ms / 1000)} seconds.` : 'Break over. The floor clock is running again.');
        break;
      case 'RebrandOffered':
        pushLog('alert', 'The Rebrand: pick a species, then a class. Neither can be taken back.');
        break;
      case 'SpeciesChosen':
        pushLog('trophy', `${leaderOf(game.state).name} is now a ${e.name}.`);
        break;
      case 'ClassChosen':
        pushLog('trophy', `${leaderOf(game.state).name} is now a ${e.name}.`);
        break;
      case 'TelegraphStarted':
        pushLog('alert', `${TheName(e.name)} winds up ${e.attackName}. It lands on the marked tiles at the start of its next turn.`);
        break;
      case 'TelegraphResolved':
        pushLog('combat', `${TheName(e.name)} lets rip with ${e.attackName}${e.hits === 0 ? ' and hits nothing' : ''}.`);
        break;
      case 'ReinforcementsArrived':
        pushLog('alert', `The noise brings company: ${listNames(e.names)}.`);
        break;
      case 'ActionRefused':
        pushLog('system', e.reason);
        break;
      case 'TimerWarning':
        pushLog(
          'alert',
          e.stage === 'warning'
            ? `${formatClock(game.state.clock.remainingMs)} remain.`
            : `${formatClock(game.state.clock.remainingMs)} remain. Liquidation has begun: the floor is collapsing toward the stairwells.`,
        );
        break;
      case 'CrawlerDied':
        pushLog('alert', `${e.name} died: ${e.cause}. Press N for the title screen.`);
        break;
      case 'RunCompleted':
        pushLog('system', `Floor ${e.depth} cleared. Run complete. Press N for the title screen.`);
        break;
      case 'RunSummary':
        pushLog('system', `Fame: ${count(e.fame)} (${e.parts.map((p) => `${p.label} +${count(p.value)}`).join(', ') || 'nothing at all'}).`);
        pushLog(
          'loot',
          `The next crawler inherits a ${TIER_NAMES[e.estate.tier]} Estate Box${e.estate.heirloom ? ` with the ${itemName({ ...e.estate.heirloom, unidentified: undefined })} in it${e.estate.damaged ? ', a little the worse for wear' : ''}` : ''}.`,
        );
        break;
      case 'ThemeEvent':
        pushLog(e.tone === 'good' ? 'good' : e.tone === 'hurt' ? 'alert' : 'system', e.text);
        break;
      case 'BossRevealed':
        bossCard.value = { id: nextId++, name: e.name, title: e.title, tier: e.tier, phase: false };
        pushLog('alert', `${e.tier === 'floor' ? 'FLOOR BOSS' : 'District boss'}: ${e.name}, ${e.title}. Hover it to see what it does.`);
        break;
      case 'BossPhase':
        bossCard.value = { id: nextId++, name: e.phaseName, title: e.text, tier: 'floor', phase: true };
        pushLog('alert', `${TheName(e.name)} is not finished. ${e.phaseName}: ${e.text}`);
        break;
      case 'BossKilled':
        pushLog('trophy', `${TheName(e.name)} is dead, in ${e.rounds} round${e.rounds === 1 ? '' : 's'}${e.flawless ? ' and without laying a finger on you' : ''}. A Boss Box is yours.`);
        break;
      case 'EliteSpotted': {
        const elite = eliteDef(e.elite);
        pushLog('alert', `Elite: ${e.name}. ${elite?.text ?? ''} Worth double.`);
        break;
      }
      case 'MobSummoned':
        pushLog('alert', `${TheName(e.byName)} calls for help: ${listNames(e.names)}. They carry nothing and are worth little.`);
        break;
      case 'AmbusherSprung':
        pushLog(e.spotted ? 'good' : 'alert', e.spotted ? `Spotted: ${theName(e.name)}, lying in wait. It has lost its jump on you.` : `${TheName(e.name)} was lying in wait. It goes first, and its first hit lands hard.`);
        break;
      case 'NarratorSpoke': {
        const text = settings.value.bleep ? bleep(e.text) : e.text;
        pushLog('narrator', text);
        if (e.major) banners.value = [...banners.value, { id: nextId++, text }].slice(-4);
        if (e.moment === 'boxOpened' && boxReveals.value.length > 0) {
          const [latest, ...rest] = boxReveals.value;
          boxReveals.value = [{ ...latest!, comment: text }, ...rest];
        }
        break;
      }
      case 'StateLoaded':
        boxReveals.value = [];
        banners.value = [];
        feedEntries.value = [];
        viewerTick.value = null;
        pushLog('system', 'Save loaded.');
        break;
    }
  });
}
