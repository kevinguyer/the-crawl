import type { RngState, RngStream } from './rng';

export type ActorId = string;

export interface Vec2 {
  x: number;
  y: number;
}

export type DamageType = 'physical' | 'fire' | 'cold' | 'shock' | 'toxic' | 'arcane';
export type StatusId = 'bleed' | 'burning' | 'chilled' | 'stunned' | 'poisoned' | 'hexed' | 'weakened' | 'feared' | 'marked' | 'warded';

/** The five attributes (docs/PRD.md section 5.5). Everybody starts on 5 in each. */
export type AttrId = 'might' | 'finesse' | 'wits' | 'grit' | 'swagger';
export const ATTR_IDS: AttrId[] = ['might', 'finesse', 'wits', 'grit', 'swagger'];
export type Attrs = Record<AttrId, number>;

/** Skills improve by doing the thing. Ids in content/skills.ts. */
export type SkillId =
  | 'blades' | 'bludgeons' | 'polearms' | 'unarmed' | 'ranged'
  | 'explosives' | 'gadgetry'
  | 'pyre' | 'rime' | 'hex' | 'bodge'
  | 'stealth' | 'lockpicking' | 'showmanship';
export interface SkillState {
  level: number;
  xp: number;
}

/** A spell, gadget or class ability somebody can use. What it does is in content/abilities.ts. */
export interface KnownAbility {
  id: string;
  /** Spells level with use, 1 to 5. Everything else stays at 1. */
  level: number;
  uses: number;
  /** Turns until it can be used again. Counts down in real time outside a fight. */
  cooldown: number;
  usedFight?: boolean;
  /** For once-per-floor abilities: the floor it was last used on. */
  usedOnFloor?: number;
  /** It comes from a gadget being carried, and goes when the gadget does. */
  gadget?: boolean;
  /** Just picked up, and not yet announced. */
  fresh?: boolean;
}
export type MobRole = 'fodder' | 'bruiser' | 'skirmisher' | 'ranged' | 'caster' | 'ambusher' | 'boss';
/** 'neutral' is another crawler who is not (yet) trying to kill the party: nothing attacks it and it attacks nothing. */
export type Faction = 'party' | 'dungeon' | 'neutral';
/** What a mob does outside combat. 'none' is for crawlers. */
/** 'lurk' is an ambusher lying in wait: it cannot be seen until it springs or is spotted. */
export type Behavior = 'none' | 'asleep' | 'guard' | 'wander' | 'lurk';

/** Box tiers, which are also item rarities (docs/PRD.md section 5.9). Worst first. */
export type Tier = 'scrap' | 'stock' | 'select' | 'prime' | 'marquee' | 'apex';
export const TIERS: Tier[] = ['scrap', 'stock', 'select', 'prime', 'marquee', 'apex'];

export type EquipSlot = 'mainHand' | 'offHand' | 'head' | 'body' | 'hands' | 'feet' | 'ring1' | 'ring2' | 'amulet' | 'back';
export const EQUIP_SLOTS: EquipSlot[] = ['mainHand', 'offHand', 'head', 'body', 'hands', 'feet', 'ring1', 'ring2', 'amulet', 'back'];

/** One item somebody owns or that lies on the floor. What it is and does comes from content/items.ts. */
export interface ItemInstance {
  uid: number;
  defId: string;
  tier: Tier;
  /** The floor it was made for. Weapon damage and some bonuses grow with it. */
  level: number;
  /** Ids in content/affixes.ts. */
  affixes: string[];
  /** Stack size. Only consumables stack. */
  qty: number;
  /** For once-per-floor effects: the floor it last went off on. */
  usedOnFloor?: number;
  /** Nobody has looked at it properly yet: its name, affixes and any rule it bends are hidden until it is worn or identified. */
  unidentified?: boolean;
}

export type BoxSource = 'crawler' | 'boss' | 'fan' | 'sponsor' | 'estate' | 'apology';

export interface Box {
  id: number;
  source: BoxSource;
  tier: Tier;
  /** Why it was awarded, for the box list. */
  reason: string;
  /** The floor it was earned on. Contents are rolled for that floor when it is opened. */
  depth: number;
  /** Sponsor boxes: whose it is, and how many that sponsor had paid before it. */
  sponsorId?: string;
  nth?: number;
  /** Estate boxes: whose estate, and the one thing in it that was theirs. They open anywhere. */
  from?: string;
  heirloom?: ItemInstance;
}

/** What the last crawler left behind for the next one (docs/PRD.md section 5.14). */
export interface EstateSpec {
  tier: Tier;
  /** Whose estate it is. */
  from: string;
  fame: number;
  /** Something they owned. Its uid is replaced when the box is handed over. */
  heirloom: ItemInstance | null;
  /** The heirloom lost something on the way. */
  damaged: boolean;
}

/** What a new run inherits from the runs before it. Everything is optional: with none of it, nothing is locked. */
export interface RunLegacy {
  /** Id in content/kits.ts. */
  kit?: string;
  estate?: EstateSpec | null;
  /** Unlock ids (content/unlocks.ts) this player has not earned yet. */
  locked?: string[];
}

/** A crawler's own numbers, before anything worn or carried is added on. */
export interface BaseStats {
  hpMax: number;
  apMax: number;
  dodge: number;
  armor: number;
  initiative: number;
  speed: number;
  /** Flat damage added to every attack. Grows with level. */
  damage: number;
}

export interface AttackDef {
  id: string;
  name: string;
  /** Third-person verb for the log: "punches", "bites". */
  verb: string;
  kind: 'melee' | 'ranged';
  /** Reach in tiles. Melee is 1 and includes diagonals. */
  range: number;
  apCost: number;
  damage: [number, number];
  /** Base chance to hit, in percent, before the target's dodge and cover. */
  accuracy: number;
  damageType: DamageType;
  status?: { id: StatusId; chance: number; turns: number };
  /** A rule-bending effect that comes with the weapon this attack belongs to. */
  sig?: string;
  /** The skill this attack uses and trains. */
  skill?: SkillId;
}

export interface SlamDef {
  name: string;
  damage: [number, number];
  damageType: DamageType;
}

/** An area attack that has been announced and lands at the start of its owner's next turn. */
export interface Telegraph extends SlamDef {
  tiles: Vec2[];
}

export interface StatusInstance {
  id: StatusId;
  turns: number;
}

/**
 * Anything that stands on the map and acts: crawlers and mobs.
 * Inventory, skills, perks, species and class will hang off the actor,
 * not off "the player", so party members are just more actors.
 */
export interface Actor {
  id: ActorId;
  kind: 'crawler' | 'mob';
  name: string;
  glyph: string;
  color: string;
  pos: Vec2;
  /** True for party members the player gives orders to. */
  controllable: boolean;
  faction: Faction;
  /** Id in content/mobs.ts, or null for crawlers. */
  defId: string | null;
  role: MobRole | null;
  /** Mobs placed together share a group and join a fight together. */
  group: number;
  /** Elite affix, an id in content/elites.ts. */
  elite?: string;
  /** Bosses: which kind, the id in content/bosses.ts, and the phase it is in. */
  boss?: 'district' | 'floor';
  bossId?: string;
  phase?: number;
  /** Lying in wait, or camera-shy: not drawn and not targetable until it shows itself. */
  hidden?: boolean;
  /** Another crawler: the id in content/rivals.ts. */
  rival?: string;
  /** A companion, or a stray that could be one: the id in content/companions.ts. A stray is neutral; a companion is in the party. */
  companion?: string;

  level: number;
  xp: number;
  hp: number;
  hpMax: number;
  mana: number;
  manaMax: number;
  charge: number;
  chargeMax: number;

  /** Exploration speed in tiles per second. */
  speed: number;
  /** Direction currently held, or null. */
  moveIntent: Vec2 | null;
  /** One buffered step, so a quick tap between ticks is never lost. */
  queuedStep: Vec2 | null;
  /** Remaining tiles of a click-to-travel route, next step first. */
  path: Vec2[] | null;
  moveCooldownMs: number;
  /** Set once a locked door has been reported, so holding a key does not repeat it. */
  blockedNotified: boolean;
  /** Moving quietly: half speed, and harder to notice. */
  sneaking: boolean;

  // --- Combat ---
  apMax: number;
  ap: number;
  initiative: number;
  /** Percentage points taken off attacks against this actor. */
  dodge: number;
  /** Flat damage taken off every hit. */
  armor: number;
  attacks: AttackDef[];
  slam: SlamDef | null;
  /** Damage multipliers by type: under 1 resists, over 1 is weak to it. */
  resist: Partial<Record<DamageType, number>>;
  statuses: StatusInstance[];
  /** Share of incoming damage ignored until this actor's next turn, from guarding. */
  guard: number;
  telegraph: Telegraph | null;
  xpValue: number;

  // --- Mob behaviour outside combat ---
  behavior: Behavior;
  /** Knows the party is there. Aware mobs are the ones in a fight. */
  aware: boolean;
  /** How far it notices a crawler, in tiles. */
  perception: number;
  /** While above zero the mob cannot notice anyone (after losing track of the party). */
  noticeCooldownMs: number;
  wanderWaitMs: number;
  home: Vec2;
  /** The party has seen this mob at least once. */
  spotted: boolean;
  /** The party could see this mob on the last tick. */
  inView: boolean;

  // --- Gear (docs/PRD.md section 5.8). Belongs to the actor, not to "the player". ---
  base: BaseStats;
  inventory: ItemInstance[];
  equipment: Partial<Record<EquipSlot, ItemInstance>>;
  /** Tiles taken off the distance at which mobs notice this actor. */
  stealth: number;
  /** Bag slots gained along the way: two for every floor survived, and whatever a safe room has sewn on. */
  bagExtra?: number;
  /** Rule-bending effects in force, from what is worn and carried. Rebuilt whenever gear changes. */
  sigs: string[];
  /** Extra action points owed at the start of the next turn. */
  bonusAp: number;
  /** Steps this turn that cost no action points. */
  freeSteps: number;

  // --- The build (docs/PRD.md sections 5.5 to 5.7 and 5.13). Mobs carry the same fields, empty. ---
  attrs: Attrs;
  /** Attribute points not yet spent. */
  attrPoints: number;
  skills: Partial<Record<SkillId, SkillState>>;
  /** Ids in content/perks.ts. */
  perks: string[];
  /** Perk picks owed, and the three on offer for the next one. */
  perkPicks: number;
  perkOffer: string[] | null;
  abilities: KnownAbility[];
  /** Ids in content/species.ts and content/classes.ts. Null until the Rebrand. */
  species: string | null;
  cls: string | null;
  /** The level the class was taken at. Its later abilities unlock relative to this. */
  clsLevel: number;
  /** Scratch tallies for the fight in progress. Keys starting "turn:" are wiped each turn. */
  fight: Record<string, number>;
  /** Claims Adjuster: the next hit on this actor lands on that one instead. */
  redirectTo: ActorId | null;
  /** Understudy: the damage type and status of the last thing it killed. */
  mimic: { damageType: DamageType; status?: { id: StatusId; chance: number; turns: number } } | null;
}

/** A deal with a sponsor (docs/PRD.md section 5.11). */
export interface SponsorDeal {
  /** Id in content/sponsors.ts. */
  id: string;
  /** Tier of the boxes it pays, fixed when the deal was signed. */
  tier: Tier;
  /** Progress toward the next box. */
  progress: number;
  /** Boxes paid so far. */
  boxes: number;
}

/** The floor's set piece, while it is running (docs/PRD.md section 5.19). */
export interface SegmentState {
  /** By id in content/segments.ts. */
  id: string;
  leftMs: number;
  /** Kills made under it, or things bought in a sale. */
  kills: number;
  /** The bounty's head. */
  targetId?: ActorId;
  targetName?: string;
  /** Where the crate landed. */
  pos?: Vec2;
}

/** A vote the audience is holding right now (docs/PRD.md section 5.18). */
export interface PollState {
  /** One kind thing, one cruel thing and one to do with the clock, by id in content/polls.ts. */
  options: { id: string; points: number }[];
  /** Floor time until the lines close. */
  leftMs: number;
  /** The option the crawler's followers were put behind, once it has been done. */
  leaned: string | null;
  /** Points those followers are worth. */
  lean: number;
}

/** The party's companion. Its actor comes and goes (it can be knocked out); this is what lasts. */
export interface CompanionState {
  defId: string;
  name: string;
  actorId: ActorId | null;
  /** Out cold. It is back on its feet after a rest, or on the next floor. */
  down: boolean;
  /** Its own following, and how many boxes they have sent. */
  fans: number;
  boxes: number;
  /** Each box its fans send makes it a little better at everything. */
  bond: number;
  kills: number;
  /** Something of the leader's it wears round its neck. */
  collar: ItemInstance | null;
}

/** One of the other crawlers in this season (docs/PRD.md section 5.16). What it is like is in content/rivals.ts. */
export interface RivalState {
  id: string;
  alive: boolean;
  followers: number;
  kills: number;
  /** Its actor, while it is on the party's floor. */
  actorId: ActorId | null;
  /** The party has laid eyes on it on this floor. */
  met: boolean;
  /** It is trying to kill the party, or the party it. */
  hostile: boolean;
  /** The party started it. Killing somebody who was minding their own business is remembered. */
  wronged: boolean;
  /** A predator that has been paid to look the other way this floor. */
  paid: boolean;
  /** A racer: credits the party has staked on reaching the stairwell first. */
  bet: number;
  /** It has gone down the stairs from this floor. */
  left: boolean;
  /** Share of the floor's clock that has gone by when a racer makes its run. */
  leaveAt: number;
  /** It has told the party what it knows about this floor. */
  tipped: boolean;
  /** A trader's pockets, filled the first time the party asks. */
  stock: ShopEntry[] | null;
  /** How long a predator has been watching the party. */
  watchMs: number;
  /** Until it picks somewhere new to walk to. */
  waitMs: number;
  /** How it died, for the standings. */
  cause?: string;
  diedOn?: number;
  byParty?: boolean;
}

/** Things owned by the group, not by one actor. V1 caps members at 1. */
export interface Party {
  members: ActorId[];
  leader: ActorId;
  viewers: number;
  followers: number;
  credits: number;
  /** Unopened boxes, oldest first. They only open in a safe room. */
  boxes: Box[];
  /** Key ids held for the current floor. Weightless, separate from inventory. */
  keyRing: string[];
  sponsor: SponsorDeal | null;
  /** What follows the leader about (docs/PRD.md section 5.17). */
  companion?: CompanionState | null;
  /** Rivals killed who had done nothing to deserve it. The ones who sell things have seen the replay. */
  heel?: number;
  /** Out of a box and too much for the bag: held until taken, sold or scrapped (sim/pile.ts). */
  pile?: ItemInstance[];
  /** Times a workbench has let the bag out. Each one costs more than the last. */
  bagUpgrades?: number;
  /** Salvage, spent at workbenches. */
  scrap: number;
  /** Things the party knows how to build, by id in content/recipes.ts. */
  recipes: string[];
}

/** One line of a shop's stock. `item.qty` is how many are left. */
export interface ShopEntry {
  item: ItemInstance;
  /** List price for one, before anything changes it. */
  price: number;
}

/** A safe room's shop. Stock is made the first time the room is entered and never refreshes. */
export interface ShopState {
  /** Id in content/vendors.ts. */
  vendor: string;
  stock: ShopEntry[];
  /** The party has looked at the stock on this visit. */
  browsed: boolean;
  /** Things bought on this visit. */
  bought: number;
  /** Things bought in this room, ever, for Loss Leader. */
  freebies: number;
}

export type RoomKind = 'normal' | 'entry' | 'stairs' | 'vault' | 'safe';

export interface RoomInfo {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  district: number;
  kind: RoomKind;
  /** Key id needed to get in, if the room's only door is locked. */
  lockedBy?: string;
  /** The party has walked into it. */
  seen?: boolean;
  /** Safe rooms: the one rest it allows has been taken. */
  rested?: boolean;
  /** Safe rooms: the shop, once someone has been in. */
  shop?: ShopState;
  /** The floor boss lives here. */
  arena?: boolean;
}

/** One steam valve (The Boiler Cathedral). */
export interface ValveState {
  /** Tile index. */
  i: number;
  dx: number;
  dy: number;
  /** Milliseconds of pressure built up. */
  pressure: number;
  warned?: boolean;
}

/**
 * Whatever the floor's theme keeps track of for its signature rule
 * (docs/PRD.md section 5.1). Every field is optional: a floor only has the
 * ones its theme uses.
 */
export interface ThemeState {
  /** Time banked toward the next slow tick of the theme's rule, and toward the next shunt of the conveyors. */
  tickMs?: number;
  beltMs?: number;
  /** Things the rule has done during this step that have not been announced yet. */
  notes?: { what: string; text: string; tone: 'good' | 'hurt' | 'system'; count?: number }[];
  /** Intake: time left on the ticket the party is holding. */
  ticketMs?: number;
  /** The Overgrowth: where the spore clouds are, and how long each fire has left (by tile index). */
  clouds?: Vec2[];
  fires?: Record<number, number>;
  /** Low Tide: the tiles the tide covers, whether it is in, and how long until it turns. */
  tide?: { tiles: number[]; high: boolean; ms: number; warned: boolean; heldRounds?: number };
  /** Foreclosure Row: the house rule (content/themes.ts), and when it was last broken. */
  houseRule?: string;
  breaches?: number;
  /** What the party just did that is against the rule, until the street reacts. */
  breachPending?: string;
  breachAtMs?: number;
  /** The Boiler Cathedral. */
  valves?: ValveState[];
}

export type DistrictStyle = 'halls' | 'warren' | 'blocks';

export interface DistrictInfo {
  x: number;
  y: number;
  w: number;
  h: number;
  style: DistrictStyle;
}

export type Pickup =
  | { id: number; pos: Vec2; kind: 'key'; keyId: string }
  | { id: number; pos: Vec2; kind: 'credits'; amount: number }
  | { id: number; pos: Vec2; kind: 'item'; item: ItemInstance };

export interface FloorState {
  depth: number;
  themeId: string;
  themeName: string;
  width: number;
  height: number;
  /** Row-major tile ids, length width * height. */
  tiles: Uint8Array;
  /** 1 where the party can see right now. */
  visible: Uint8Array;
  /** 1 where the party has ever seen. */
  explored: Uint8Array;
  entry: Vec2;
  stairs: Vec2[];
  rooms: RoomInfo[];
  districts: DistrictInfo[];
  /** Tile index of each locked door to the key id that opens it. */
  locks: Record<number, string>;
  pickups: Pickup[];
  /** Steps to the nearest stairwell for every tile; NEVER_COLLAPSES for solid rock. */
  collapseDist: Uint16Array;
  /** Largest finite value in collapseDist. */
  collapseMax: number;
  /** Tiles farther from a stairwell than this have fallen. Starts at NEVER_COLLAPSES. */
  collapseLimit: number;
  /** How many candidates the generator built before one passed validation. */
  genAttempts: number;
  /** Scanner Pulse: until this game time, everything living on explored ground shows through walls. */
  scanUntilMs?: number;
  /** A lock has been tried on this floor (Master Key works on the first). */
  lockTried?: boolean;
  /** The theme's signature rule. */
  theme: ThemeState;
}

export type ClockStage = 'normal' | 'warning' | 'liquidation' | 'expired';

export interface ClockState {
  totalMs: number;
  remainingMs: number;
  /** Reasons the clock is currently held. Runs only when this is empty. */
  pausedBy: string[];
  stage: ClockStage;
  /** Union Break: time left during which the clock does not run. */
  breakMs: number;
}

export type GameMode = 'explore' | 'combat' | 'safe' | 'intermission' | 'dead' | 'ended';

export interface CombatState {
  round: number;
  /** Everyone in the fight, in turn order. */
  order: ActorId[];
  /** Index into order of the actor whose turn it is. */
  turn: number;
  active: ActorId;
  /** The party struck first: the other side loses round 1. */
  ambush: boolean;
  /** Time until the next paced action (a mob's move, or a step along a queued route). */
  actionDelayMs: number;
  /** A route the active party member is walking. */
  path: Vec2[] | null;
  /** Rounds in a row with no enemy able to see or reach the party. */
  fleeRounds: number;
  /** Someone attacked this round. Fights are loud, and loud brings company. */
  noisy: boolean;
  /** What the active mob has done so far this turn. */
  memo: { attacks: number; retreats: number; actions: number };
  /** Everybody's hit points added up at the end of the last round, and how many rounds that has not changed. */
  tally?: number;
  quietRounds?: number;
}

export interface RunStats {
  kills: number;
  fights: number;
  damageDealt: number;
  damageTaken: number;
  boxesOpened: number;
  itemsUsed: number;
  causeOfDeath: string | null;
  /** District and floor bosses killed, and elites. */
  bosses: number;
  floorBosses: number;
  elites: number;
  /** The most followers the party has had at once. */
  peakFollowers: number;
  /** Floors cleared. */
  floors: number;
}

export interface AchievementState {
  /** Ids earned this run, in order. */
  earned: string[];
  /** Running tallies the triggers read. "floor:", "fight:" and "turn:" keys reset on their own. */
  counters: Record<string, number>;
  /** Earned during the current step and not yet announced. */
  pending: string[];
}

/** What the narrator remembers of this run, so lines are not repeated and he does not talk over himself. */
export interface NarratorState {
  used: string[];
  /** How many times each line has been said this run. Absent in saves from before it was counted. */
  counts?: Record<string, number>;
  lastAmbientMs: number;
}

/** Things the show has decided and not yet announced. They go out once the current step has finished. */
export type ShowNotice =
  | { type: 'fanBox'; tier: Tier; reason: string }
  | { type: 'newRequest' }
  | { type: 'requestDone'; id: string }
  | { type: 'requestFailed'; id: string; why: string }
  | { type: 'sponsorBox' }
  | { type: 'sponsorBreach'; why: string }
  | { type: 'bored'; why: 'idle' | 'safe' | 'stale'; detail: string };

/** The audience (docs/PRD.md section 5.11). Viewer and follower counts themselves are on the party. */
export interface ShowState {
  /** Momentum: multiplies viewer gains, and fades while nothing happens. 1 or more. */
  hype: number;
  /** Part of a follower carried over between gains. */
  followerCarry: number;
  /** Viewers when the floor started. Boredom never takes the count below half of this. */
  baseline: number;
  peakViewers: number;
  /** How many follower thresholds have paid out a Fan Box. */
  fanBoxes: number;
  /** What the fans are asking for on this floor, by id in content/requests.ts. */
  request: { id: string; progress: number } | null;
  /** Requests already made this run. */
  requestsMade: string[];
  /** The audience-voted rule in force on this floor, by id in content/mutators.ts. */
  mutator: string | null;
  /** Running tallies. "floor:", "fight:" and "turn:" keys reset on their own. */
  counters: Record<string, number>;
  /** How many kills in a row were made the same way. The audience gets tired of it. */
  streak: { via: string; count: number };
  /** Time since the leader last did anything, with the clock running. */
  idleMs: number;
  /** Time spent in the current safe room. */
  safeMs: number;
  secondMs: number;
  /** Viewers gained or lost during the current step, and the biggest reason why. */
  delta: number;
  reason: string;
  best: number;
  notices: ShowNotice[];
  /** Something was bought for nothing with The Fine Print. The shop collects at the next intermission. */
  finePrintOwed: boolean;
}

export interface VoteOption {
  /** Id in content/mutators.ts. */
  id: string;
  /** Share of the audience vote, in percent. */
  share: number;
}

export interface SponsorOffer {
  id: string;
  tier: Tier;
  /** Credits paid on signing. */
  bonus: number;
}

/** Between floors (docs/PRD.md section 5.16): the recap, the vote and the sponsors. */
export interface IntermissionState {
  fromDepth: number;
  remainingMs: number;
  /** Credits paid for the time left on the clock. */
  timeBonus: number;
  viewers: number;
  followersBefore: number;
  followersAfter: number;
  recap: { kills: number; fights: number; boxes: number; achievements: number; damageTaken: number };
  options: VoteOption[];
  /** Points of the vote the crawler's followers can move. 0 if nobody listens yet. */
  nudge: number;
  nudged: string | null;
  offers: SponsorOffer[];
  /** The sponsor signed during this intermission. */
  signed: string | null;
  nextThemeId: string;
  /** What The Fine Print took back, if anything. */
  taken: string | null;
  /** The Rebrand (floor 3): what marketing is offering, and what has been picked. */
  rebrand: RebrandState | null;
  /** What became of the other crawlers on the floor just left. */
  rivalNews?: string[];
}

export interface RebrandOffer {
  id: string;
  /** The off-profile slot. */
  wildcard: boolean;
  /** Why marketing thinks it suits you. */
  why: string;
}

export interface RebrandState {
  species: RebrandOffer[];
  classes: RebrandOffer[];
  pickedSpecies: string | null;
  pickedClass: string | null;
}

export interface GameState {
  /** Save format version. See core/save.ts. */
  version: number;
  runSeed: string;
  tick: number;
  timeMs: number;
  mode: GameMode;
  /** Theme id for each depth of this run, index 0 = floor 1. */
  themeOrder: string[];
  /** What this run inherited: its starting kit, whose estate it opened, and what is still locked. */
  legacy: { kit: string; estateFrom: string | null; locked: string[] };
  floor: FloorState;
  actors: Record<ActorId, Actor>;
  party: Party;
  clock: ClockState;
  /** The fight in progress, or null. */
  combat: CombatState | null;
  stats: RunStats;
  achievements: AchievementState;
  narrator: NarratorState;
  show: ShowState;
  /** How this crawler has been playing, for the Rebrand. Keys are listed in sim/telemetry.ts. */
  telemetry: Record<string, number>;
  /** Skill levels gained during the current step and not yet announced. */
  buildNotices: { type: 'skillUp'; actorId: ActorId; skill: SkillId; level: number }[];
  /** Set between floors, while mode is 'intermission'. */
  intermission: IntermissionState | null;
  /** The leader is standing in a safe room: clock held, nothing hostile comes in, boxes open. */
  inSafeRoom: boolean;
  nextActorId: number;
  nextItemUid: number;
  nextBoxId: number;
  rng: Record<RngStream, RngState>;
  /** The other crawlers in this season, and the dice that decide what happens to them. */
  rivals?: RivalState[];
  segment?: SegmentState | null;
  /** Floor time until this floor's segment starts. Negative once it has. */
  segmentInMs?: number;
  poll?: PollState | null;
  /** Floor time until the next vote opens, and how many this floor has had. */
  pollInMs?: number;
  pollsRun?: number;
  /** The audience has had the lights turned off: time left. */
  blackoutMs?: number;
  rivalRng?: RngState;
}

export function tileIndex(floor: { width: number }, x: number, y: number): number {
  return y * floor.width + x;
}

export function inBounds(floor: { width: number; height: number }, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < floor.width && y < floor.height;
}

export function tileAt(floor: FloorState, x: number, y: number): number {
  return inBounds(floor, x, y) ? floor.tiles[y * floor.width + x]! : 0;
}

export function leaderOf(state: GameState): Actor {
  return state.actors[state.party.leader]!;
}

export function actorAt(state: GameState, x: number, y: number): Actor | null {
  for (const id in state.actors) {
    const a = state.actors[id]!;
    if (a.hp > 0 && a.pos.x === x && a.pos.y === y) return a;
  }
  return null;
}

/** The safe room this tile is in, if any. */
export function safeRoomAt(floor: FloorState, x: number, y: number): RoomInfo | null {
  for (const r of floor.rooms) {
    if (r.kind === 'safe' && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) return r;
  }
  return null;
}

/** Is this tile inside a safe room? */
export function inSafeRoom(floor: FloorState, x: number, y: number): boolean {
  return safeRoomAt(floor, x, y) !== null;
}
