import type { ActorId, AttrId, Behavior, EquipSlot, RunLegacy, Tier } from './types';

/**
 * The only way to change the game. Every command that acts for someone names
 * the actor, so nothing in the core assumes there is exactly one player.
 */
export type Command =
  | { type: 'SetMoveIntent'; actorId: ActorId; dx: number; dy: number }
  | { type: 'ClearMoveIntent'; actorId: ActorId }
  /** Walk to an explored tile by the shortest known route. */
  | { type: 'TravelTo'; actorId: ActorId; x: number; y: number }
  | { type: 'CancelTravel'; actorId: ActorId }
  | { type: 'ToggleSneak'; actorId: ActorId }
  /** In combat: step one tile, or attack or open whatever is there. */
  | { type: 'CombatStep'; actorId: ActorId; dx: number; dy: number }
  /** In combat: attack the enemy on a tile, or walk to it if action points allow. */
  | { type: 'CombatClick'; actorId: ActorId; x: number; y: number }
  /** In combat: end the turn. Unspent action points become damage reduction. */
  | { type: 'EndTurn'; actorId: ActorId }
  | { type: 'Descend'; actorId: ActorId }
  /** Put on an item from the bag. Whatever was in the slot goes back in the bag. */
  | { type: 'EquipItem'; actorId: ActorId; uid: number }
  | { type: 'UnequipItem'; actorId: ActorId; slot: EquipSlot }
  /** Leave an item from the bag on the floor. */
  | { type: 'DropItem'; actorId: ActorId; uid: number }
  /** Use a consumable. Thrown ones need a target tile. */
  | { type: 'UseItem'; actorId: ActorId; uid: number; x?: number; y?: number }
  /** Open the oldest unopened box. Only works in a safe room. */
  | { type: 'OpenBox' }
  | { type: 'OpenAllBoxes' }
  /** The box screen: move something off the pile into the bag, or turn something from the pile or the bag into credits or scrap. */
  | { type: 'PileTake'; actorId: ActorId; uid: number }
  | { type: 'LootSell'; actorId: ActorId; uid: number }
  | { type: 'LootScrap'; actorId: ActorId; uid: number }
  | { type: 'SellPile' }
  /** Put your followers behind one option of the vote that is open. Once a vote. */
  | { type: 'PollLean'; optionId: string }
  | { type: 'DevPoll' }
  | { type: 'DevSegment' }
  /** Take on the stray the leader is standing next to. */
  | { type: 'AdoptStray'; actorId: ActorId }
  /** Put a necklace from the bag on the companion (it gives back the one it had), or take its one off. */
  | { type: 'CompanionCollar'; uid: number | null }
  // Another crawler, standing next to the leader (sim/rivals.ts).
  | { type: 'RivalBuy'; rivalId: string; uid: number }
  | { type: 'RivalTip'; rivalId: string }
  | { type: 'RivalBet'; rivalId: string }
  | { type: 'RivalPay'; rivalId: string }
  | { type: 'RivalFight'; rivalId: string }
  | { type: 'RivalSwap'; rivalId: string }
  /** Safe room: restore hit points. Once per safe room. */
  | { type: 'Rest'; actorId: ActorId }
  /** Safe room: look at what the shop has. */
  | { type: 'VisitShop'; actorId: ActorId }
  /** Buy one of a shop item, by the uid of its stock line. */
  | { type: 'BuyItem'; actorId: ActorId; uid: number }
  /** Sell a whole stack from the bag. */
  | { type: 'SellItem'; actorId: ActorId; uid: number }
  /** Workbench: find out what an unidentified item is. */
  | { type: 'IdentifyItem'; actorId: ActorId; uid: number }
  /** Workbench: bring an item up to the standard of the current floor. */
  | { type: 'RefitItem'; actorId: ActorId; uid: number }
  /** Workbench: roll an item's affixes again. */
  | { type: 'TinkerItem'; actorId: ActorId; uid: number }
  /** At a workbench: pay to have the bag let out. */
  | { type: 'ExpandBag'; actorId: ActorId }
  /** Intermission: lean on the audience vote for the next floor's mutator. Once. */
  | { type: 'NudgeVote'; mutatorId: string }
  /** Intermission: sign with one of the sponsors bidding. */
  | { type: 'SignSponsor'; sponsorId: string }
  /** Intermission: go down to the next floor. */
  | { type: 'Continue' }
  /** Spend an attribute point. */
  | { type: 'RaiseAttr'; actorId: ActorId; attr: AttrId }
  /** Take one of the perks on offer. */
  | { type: 'ChoosePerk'; actorId: ActorId; perkId: string }
  /** Cast a spell, fire a gadget or use a class ability. Most want a target tile. */
  | { type: 'UseAbility'; actorId: ActorId; id: string; x?: number; y?: number }
  /** Try to pick a locked door next to the actor. Without x and y, whichever one is nearest. */
  | { type: 'PickLock'; actorId: ActorId; x?: number; y?: number }
  /** Workbench: take an item from the bag apart for scrap. */
  | { type: 'DismantleItem'; actorId: ActorId; uid: number }
  /** Workbench: build something from a known recipe. */
  | { type: 'CraftItem'; actorId: ActorId; recipeId: string }
  /** Workbench: burn some scrap to see if a new recipe falls out. */
  | { type: 'Experiment'; actorId: ActorId }
  /** Workbench: buy back as much Charge as the party can afford. */
  | { type: 'Recharge'; actorId: ActorId }
  /** The Rebrand, at the intermission after floor 3: species first, then class. */
  | { type: 'ChooseSpecies'; speciesId: string }
  | { type: 'ChooseClass'; classId: string }
  /** Start over. `legacy` is what the last runs left: a kit, an estate, and what is still locked. */
  | { type: 'NewRun'; seed: string; legacy?: RunLegacy }
  | DevCommand;

/** Developer-console commands. They go through dispatch like everything else. */
export type DevCommand =
  | { type: 'DevTeleport'; actorId: ActorId; x: number; y: number }
  | { type: 'DevSetClock'; remainingMs: number }
  | { type: 'DevPauseClock'; paused: boolean }
  | { type: 'DevGotoFloor'; depth: number }
  | { type: 'DevSetSpeed'; actorId: ActorId; speed: number }
  | { type: 'DevSetViewers'; viewers: number }
  | { type: 'DevReveal' }
  | { type: 'DevGiveKey'; keyId: string }
  | { type: 'DevSpawnMob'; defId: string; x: number; y: number; behavior?: Behavior }
  | { type: 'DevHeal' }
  | { type: 'DevKillMobs' }
  /** defId 'random' rolls a piece of gear of the given tier. */
  | { type: 'DevGiveItem'; defId: string; tier?: Tier; affixes?: string[] }
  | { type: 'DevGiveBox'; tier: Tier }
  | { type: 'DevGrantAchievement'; id: string }
  | { type: 'DevSetFollowers'; followers: number }
  | { type: 'DevGiveCredits'; amount: number }
  /** null clears it. Takes effect on the floor in play. */
  | { type: 'DevSetMutator'; id: string | null }
  | { type: 'DevSetSponsor'; id: string | null; tier?: Tier }
  | { type: 'DevFanRequest'; id: string }
  /** End the floor as if a stairwell had been taken. */
  | { type: 'DevIntermission' }
  | { type: 'DevGiveXp'; amount: number }
  | { type: 'DevSetAttr'; attr: AttrId; value: number }
  | { type: 'DevSetSkill'; skill: string; level: number }
  | { type: 'DevGivePerk'; id: string }
  | { type: 'DevLearn'; id: string }
  | { type: 'DevSetSpecies'; id: string }
  | { type: 'DevSetClass'; id: string }
  | { type: 'DevGiveScrap'; amount: number }
  /** Fill hit points, Mana and Charge. */
  | { type: 'DevRefill' }
  /** Put a boss (content/bosses.ts) or an elite of some mob next to the leader. */
  | { type: 'DevSpawnBoss'; id: string; x: number; y: number }
  | { type: 'DevSpawnElite'; defId: string; elite: string; x: number; y: number }
  /** Rebuild the current floor in another theme. */
  | { type: 'DevSetTheme'; id: string }
  /** Poke the theme's rule: 'tide', 'pressure', 'ticket', 'fire', 'rule <id>'. */
  | { type: 'DevTheme'; what: string; arg?: string };

export const DEV_PAUSE_REASON = 'dev';
