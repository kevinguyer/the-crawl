import type { ActorId, AttrId, Box, DamageType, EquipSlot, EstateSpec, ItemInstance, MobRole, Pickup, SkillId, StatusId, Tier, Vec2 } from './types';

/**
 * Everything meaningful that happens in the simulation is announced as one of
 * these. The log, the narrator, achievements, viewers and telemetry are all
 * listeners; none of them is called directly by game logic.
 */
export type GameEvent =
  | { type: 'RunStarted'; runSeed: string; crawlerName: string; kit: string; estateFrom: string | null }
  /**
   * The run is over, one way or the other: what it was worth, what it leaves
   * the next crawler, and the entry for the Memorial Wall.
   */
  | { type: 'RunSummary'; outcome: 'died' | 'finished'; fame: number; parts: { label: string; value: number }[]; estate: EstateSpec; memorial: MemorialEntry }
  /** A theme's signature rule did something worth a line. `what` says which. */
  | { type: 'ThemeEvent'; what: ThemeEventKind; text: string; tone: 'good' | 'hurt' | 'system'; at?: Vec2; count?: number }
  | { type: 'BossRevealed'; actorId: ActorId; bossId: string; name: string; title: string; tier: 'district' | 'floor' }
  | { type: 'BossPhase'; actorId: ActorId; bossId: string; name: string; phaseName: string; text: string }
  | { type: 'BossKilled'; bossId: string; name: string; tier: 'district' | 'floor'; depth: number; rounds: number; flawless: boolean }
  | { type: 'EliteSpotted'; actorId: ActorId; name: string; elite: string }
  | { type: 'MobSummoned'; byName: string; names: string[] }
  | { type: 'AmbusherSprung'; actorId: ActorId; name: string; spotted: boolean }
  | { type: 'FloorEntered'; depth: number; themeId: string; themeName: string }
  | { type: 'FloorCleared'; depth: number; remainingMs: number }
  | { type: 'ActorMoved'; actorId: ActorId; from: Vec2; to: Vec2 }
  | { type: 'StairsReached'; actorId: ActorId }
  | { type: 'DoorOpened'; actorId: ActorId; at: Vec2; unlockedWith?: string }
  | { type: 'DoorLockedBump'; actorId: ActorId; at: Vec2; keyId: string }
  | { type: 'PickedUp'; actorId: ActorId; pickup: Pickup }
  | { type: 'ClockSecond'; remainingMs: number }
  | { type: 'ClockPauseChanged'; pausedBy: string[] }
  | { type: 'TimerWarning'; stage: 'warning' | 'liquidation'; remainingMs: number }
  | { type: 'TilesCollapsed'; count: number }
  | { type: 'TimerExpired' }
  | { type: 'CrawlerDied'; actorId: ActorId; name: string; cause: string }
  | { type: 'RunCompleted'; depth: number; crawlerName: string }
  | { type: 'SneakChanged'; actorId: ActorId; sneaking: boolean }
  | { type: 'MobSpotted'; actorId: ActorId; defId: string | null; name: string }
  /** `points` attribute points came with it, and `perk` says whether a perk pick did. */
  | { type: 'LevelUp'; actorId: ActorId; name: string; level: number; points: number; perk: boolean }
  | { type: 'XpGained'; amount: number; reason: string }
  | { type: 'AttrRaised'; actorId: ActorId; attr: AttrId; value: number }
  | { type: 'PerkOffered'; actorId: ActorId; options: string[] }
  | { type: 'PerkChosen'; actorId: ActorId; id: string; name: string; desc: string }
  /** `technique` is set when the level unlocked one (levels 5 and 10). */
  | { type: 'SkillUp'; actorId: ActorId; skill: SkillId; name: string; level: number; technique: string | null; text: string | null }
  | {
      type: 'AbilityLearned';
      actorId: ActorId;
      id: string;
      name: string;
      kind: 'spell' | 'gadget' | 'class' | 'perk';
      school: string | null;
      source: 'tome' | 'class' | 'perk' | 'dev' | 'gadget';
    }
  | { type: 'AbilityLevelUp'; actorId: ActorId; id: string; name: string; level: number; upgrade: string | null }
  | {
      type: 'AbilityUsed';
      actorId: ActorId;
      id: string;
      name: string;
      kind: 'spell' | 'gadget' | 'class' | 'perk';
      school: string | null;
      at: Vec2 | null;
      /** How many hostile things it caught. */
      hits: number;
    }
  /** A perk, trait or technique did something worth a line in the log. */
  | { type: 'BuildNote'; actorId: ActorId; text: string; tone: 'good' | 'hurt' | 'system' }
  | { type: 'ScrapGained'; amount: number; reason: string }
  | { type: 'ItemCrafted'; actorId: ActorId; item: ItemInstance; scrap: number }
  | { type: 'ItemDismantled'; actorId: ActorId; item: ItemInstance; scrap: number }
  | { type: 'RecipeLearned'; id: string; name: string; source: 'schematic' | 'experiment' }
  /** `hurt` is what a failed experiment did to whoever was standing over it. */
  | { type: 'ExperimentDone'; actorId: ActorId; success: boolean; name: string | null; hurt: number }
  | { type: 'Recharged'; actorId: ActorId; amount: number; cost: number }
  | { type: 'LockPicked'; actorId: ActorId; success: boolean; chance: number; at: Vec2; lostMs: number }
  | { type: 'ClockBreak'; ms: number }
  | { type: 'RebrandOffered'; species: string[]; classes: string[] }
  | { type: 'SpeciesChosen'; actorId: ActorId; id: string; name: string; wildcard: boolean }
  | { type: 'ClassChosen'; actorId: ActorId; id: string; name: string; wildcard: boolean }
  | { type: 'Healed'; actorId: ActorId; amount: number; at: Vec2 }
  | { type: 'CombatStarted'; ambush: boolean; enemies: { id: ActorId; name: string }[] }
  /** 'safe' is a fight ended by stepping into a safe room. */
  | { type: 'CombatEnded'; outcome: 'victory' | 'fled' | 'left' | 'safe'; rounds: number }
  | { type: 'TurnStarted'; actorId: ActorId; name: string; round: number; party: boolean; skipped?: 'stunned' | 'surprised' }
  | { type: 'TurnEnded'; actorId: ActorId; guard: number }
  | {
      type: 'AttackHit';
      attackerId: ActorId;
      targetId: ActorId;
      attackerName: string;
      targetName: string;
      attackName: string;
      attackId: string;
      /** The chance to hit that was shown, in percent. */
      chance: number;
      verb: string;
      damage: number;
      damageType: DamageType;
      targetIsParty: boolean;
      at: Vec2;
      killed: boolean;
    }
  | {
      type: 'AttackMissed';
      attackerId: ActorId;
      targetId: ActorId;
      attackerName: string;
      targetName: string;
      attackName: string;
      attackId: string;
      chance: number;
      targetIsParty: boolean;
      at: Vec2;
    }
  /** Damage that did not come from an attack roll: statuses, area attacks and thrown items. */
  | {
      type: 'ActorDamaged';
      actorId: ActorId;
      name: string;
      amount: number;
      damageType: DamageType;
      source: string;
      /** 'burst' is something exploding as it died. 'hazard' is the floor itself: fire, steam, the tide. */
      kind: 'status' | 'area' | 'item' | 'burst' | 'ability' | 'hazard';
      byId: ActorId | null;
      targetIsParty: boolean;
      at: Vec2;
    }
  | { type: 'StatusApplied'; actorId: ActorId; name: string; statusId: StatusId; turns: number }
  | {
      type: 'MobKilled';
      actorId: ActorId;
      defId: string | null;
      name: string;
      role: MobRole | null;
      elite?: string;
      boss?: 'district' | 'floor';
      bossId?: string;
      killerId: ActorId | null;
      /** The party did it, as opposed to another mob or the floor. */
      byParty: boolean;
      /** What finished it: an attack id, a status id, 'area', 'item' or 'burst'. */
      via: string;
      /** Status effects it was suffering when it died. */
      statuses: StatusId[];
      xp: number;
      at: Vec2;
    }
  | { type: 'TelegraphStarted'; actorId: ActorId; name: string; attackName: string; tiles: Vec2[] }
  | { type: 'TelegraphResolved'; actorId: ActorId; name: string; attackName: string; hits: number }
  | { type: 'ReinforcementsArrived'; names: string[] }
  | { type: 'ItemEquipped'; actorId: ActorId; item: ItemInstance; slot: EquipSlot }
  | { type: 'ItemUnequipped'; actorId: ActorId; item: ItemInstance; slot: EquipSlot }
  | { type: 'ItemDropped'; actorId: ActorId; item: ItemInstance }
  | { type: 'ItemUsed'; actorId: ActorId; item: ItemInstance; at: Vec2 | null }
  /** Something left an item on the floor when it died. */
  | { type: 'LootDropped'; item: ItemInstance; at: Vec2 }
  /** A rule-bending item did its thing. `text` is ready for the log. */
  | { type: 'SignatureTriggered'; actorId: ActorId; sig: string; text: string; count?: number }
  | { type: 'ClockAdjusted'; deltaMs: number; reason: string }
  | { type: 'StairwellPlaced'; at: Vec2 }
  | { type: 'BoxAwarded'; box: Box }
  /** `piled` is how many of the items did not fit in the bag and went on the pile. */
  | { type: 'BoxOpened'; box: Box; items: ItemInstance[]; credits: number; remaining: number; piled?: number }
  // --- The other crawlers (sim/rivals.ts) ---
  | { type: 'RivalSpotted'; rivalId: string; name: string; kind: 'trader' | 'racer' | 'predator' }
  /** The party walked into one: time to talk. */
  | { type: 'RivalBumped'; rivalId: string }
  /** Something happened to one on somebody else's feed. */
  | { type: 'RivalNews'; rivalId: string; text: string }
  | { type: 'RivalStalking'; rivalId: string; name: string }
  | { type: 'RivalTurned'; rivalId: string; name: string; by: 'them' | 'party'; taunt: string }
  | { type: 'RivalKilled'; rivalId: string; name: string; followers: number; credits: number; wronged: boolean }
  | { type: 'RivalDied'; rivalId: string; name: string; text: string }
  | { type: 'RivalDescended'; rivalId: string; name: string; first: boolean; bet: number }
  | { type: 'RaceWon'; rivalId: string; name: string; winnings: number }
  | { type: 'RivalDeal'; rivalId: string; name: string; deal: 'buy' | 'tip' | 'bet' | 'pay'; text: string }
  // --- Segments (sim/segments.ts) ---
  | { type: 'SegmentStarted'; id: string; name: string; text: string; seconds: number }
  | { type: 'SegmentEnded'; id: string; name: string; outcome: 'won' | 'lost' | 'over'; text: string }
  // --- The phone-in (sim/polls.ts) ---
  | { type: 'PollOpened'; options: string[] }
  | { type: 'PollLeaned'; id: string; name: string; points: number; changed: boolean }
  | { type: 'PollClosed'; id: string; kind: 'gift' | 'nasty' | 'clock'; name: string; share: number; leaned: boolean; text: string }
  | { type: 'PollEffectOver'; id: string }
  // --- The companion (sim/companion.ts) ---
  | { type: 'StrayBumped'; actorId: ActorId }
  | { type: 'StraySpotted'; actorId: ActorId; kind: string }
  | { type: 'CompanionAdopted'; actorId: ActorId; name: string; kind: string }
  | { type: 'CompanionDown'; name: string; cause: string }
  | { type: 'CompanionBack'; name: string; why: 'rest' | 'floor' }
  | { type: 'CompanionFans'; name: string; fans: number; bond: number }
  | { type: 'CompanionCollar'; name: string; item: ItemInstance | null }
  | { type: 'PileTaken'; actorId: ActorId; item: ItemInstance }
  /** Everything on the pile went for credits: because the player said so, or because the party left the floor. */
  | { type: 'PileSold'; count: number; credits: number; why: 'asked' | 'left' }
  | { type: 'BoxesVoided'; count: number; reason: string }
  | { type: 'AchievementEarned'; id: string; name: string; desc: string; tier: Tier }
  | { type: 'SafeRoomEntered'; actorId: ActorId }
  /** `windowShopped`: the shop was looked at and nothing was bought. */
  | { type: 'SafeRoomLeft'; actorId: ActorId; windowShopped: boolean }
  /** The audience changed size during the last step. `reason` is the biggest single cause. */
  | { type: 'ViewersChanged'; delta: number; reason: string; viewers: number }
  /** The audience is losing interest. 'stale' is the same kind of kill too many times running. */
  | { type: 'AudienceBored'; why: 'idle' | 'safe' | 'stale'; detail: string }
  | { type: 'FanRequestMade'; id: string; fan: string; text: string }
  | { type: 'FanRequestDone'; id: string; fan: string; text: string }
  | { type: 'FanRequestFailed'; id: string; fan: string; text: string; why: string }
  | { type: 'Rested'; actorId: ActorId; amount: number }
  | { type: 'ShopVisited'; vendor: string; first: boolean; items: number }
  | { type: 'ItemBought'; actorId: ActorId; item: ItemInstance; price: number; vendor: string }
  | { type: 'ItemSold'; actorId: ActorId; item: ItemInstance; price: number; vendor: string }
  /** 'worn' is finding out the hard way. `flawed` items have something wrong with them. */
  | { type: 'ItemIdentified'; actorId: ActorId; item: ItemInstance; how: 'workbench' | 'worn'; flawed: boolean }
  | { type: 'ItemRefitted'; actorId: ActorId; item: ItemInstance; cost: number }
  /** The bag got bigger: for surviving a floor, or for money at a workbench. */
  | { type: 'BagGrew'; actorId: ActorId; slots: number; size: number; why: 'floor' | 'bought'; cost?: number }
  | { type: 'ItemTinkered'; actorId: ActorId; item: ItemInstance; cost: number }
  /** Something was taken back: by a shop collecting on The Fine Print, or by a sponsor. */
  | { type: 'ItemRepossessed'; item: ItemInstance; by: string }
  | {
      type: 'IntermissionStarted';
      depth: number;
      timeBonus: number;
      viewers: number;
      followers: number;
      followersDelta: number;
    }
  | { type: 'VoteNudged'; mutatorId: string; name: string; points: number; changed: boolean }
  /** The rule the audience picked for the floor about to start. */
  | { type: 'MutatorChosen'; id: string; name: string; desc: string; nudged: boolean }
  | { type: 'SponsorSigned'; id: string; name: string; tier: Tier; bonus: number }
  /** 'breach' is a broken clause; 'replaced' is signing with somebody else. */
  | { type: 'SponsorLost'; id: string; name: string; reason: 'breach' | 'replaced'; why: string; followersLost: number }
  /** The player asked for something the rules do not allow right now. */
  | { type: 'ActionRefused'; reason: string }
  /** `major` lines also go up as a banner. `moment` says what he was talking about. */
  /** `line` names the template the text came from, whatever was slotted into it. */
  | { type: 'NarratorSpoke'; text: string; major: boolean; moment: string; line?: string; depth?: number }
  | { type: 'StateLoaded' }
  /** Generic "something changed" for dev pokes that have no event of their own. */
  | { type: 'StateChanged' };

export type GameEventType = GameEvent['type'];
export type EventOf<T extends GameEventType> = Extract<GameEvent, { type: T }>;

type AnyHandler = (event: GameEvent) => void;

export class EventBus {
  private handlers = new Map<GameEventType, Set<AnyHandler>>();
  private anyHandlers = new Set<AnyHandler>();

  /** Listen for one event type. Returns a function that removes the listener. */
  on<T extends GameEventType>(type: T, handler: (event: EventOf<T>) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    const h = handler as AnyHandler;
    set.add(h);
    return () => set.delete(h);
  }

  /** Listen for every event. Returns a function that removes the listener. */
  onAny(handler: AnyHandler): () => void {
    this.anyHandlers.add(handler);
    return () => this.anyHandlers.delete(handler);
  }

  emit(event: GameEvent): void {
    const set = this.handlers.get(event.type);
    if (set) for (const h of [...set]) h(event);
    for (const h of [...this.anyHandlers]) h(event);
  }
}

export type ThemeEventKind =
  | 'ticketTaken' | 'ticketCalled' | 'ticketVoid'
  | 'fireStarted' | 'fireOut' | 'spores'
  | 'tideWarning' | 'tideIn' | 'tideOut' | 'sweptAway'
  | 'houseRule' | 'ruleBroken'
  | 'valveVented' | 'valveWarning' | 'valveBurst'
  | 'slide' | 'lights';

/** One line on the Memorial Wall (docs/PRD.md section 5.14). The app adds the date. */
export interface MemorialEntry {
  name: string;
  /** "Carry-on Prop Master", or "Human, no class". */
  title: string;
  level: number;
  depth: number;
  theme: string;
  outcome: 'died' | 'finished';
  cause: string;
  obituary: string;
  fame: number;
  followers: number;
  kills: number;
  bosses: number;
  seed: string;
  at?: number;
}
