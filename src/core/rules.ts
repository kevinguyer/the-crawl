/** Numbers that several systems need to agree on. */

/** Fixed simulation step. The frame rate never changes game outcomes. */
export const TICK_MS = 50;
/** V1 ends after this floor (docs/PRD.md section 12, question 1). */
export const MAX_DEPTH = 5;
export const TIMER_WARNING_MS = 180_000;
export const TIMER_LIQUIDATION_MS = 90_000;
/** Crawler exploration speed, in tiles per second. */
export const BASE_SPEED = 8;
/** How far a crawler can see, in tiles. */
export const FOV_RADIUS = 10;
/** "Never" in the collapse distance field: solid rock that no stairwell can reach. */
export const NEVER_COLLAPSES = 0xffff;

/** 11:00 on floor 1 rising to 13:00 on floor 5. */
export function floorTimerMs(depth: number): number {
  return (660 + (depth - 1) * 30) * 1000;
}

// --- Combat (docs/PRD.md section 5.4) ---

export const AP_MAX = 6;
/** Each unspent action point at the end of a turn cuts incoming damage by this share. */
export const GUARD_PER_AP = 0.08;
/** Percentage points off a ranged attack against a target in cover. */
export const COVER_HALF = 25;
export const COVER_FULL = 45;
/** A telegraphed slam uses up this much of the turn it lands in. */
export const SLAM_AP = 4;
/** Pacing, so that mob turns and queued movement can be followed by eye. */
export const MOB_ACTION_DELAY_MS = 250;
export const PARTY_STEP_DELAY_MS = 80;
/** A fight ends if, for this many rounds, no enemy can see the party or is within reach of it. */
export const FLEE_ROUNDS = 2;
export const FLEE_DISTANCE = 8;
/** Unaware mobs this close to a fight hear it and join at the end of the round. */
export const HEARING_RADIUS = 9;
export const HEARING_RADIUS_ASLEEP = 5;
export const SNEAK_SPEED = 0.5;
export const SNEAK_PERCEPTION = 0.6;
/** Mob hit points, damage and XP grow by this share per floor below the first. */
/** Armour takes a flat amount off a hit, but never more than this share of it: a crowd of small hits still adds up. */
export const ARMOR_MAX_SHARE = 0.5;
/** Points of accuracy mobs gain per floor below the first, to keep pace with what a crawler picks up in dodge. */
export const MOB_ACCURACY_PER_FLOOR = 4;
export const DEPTH_SCALING = 0.3;
/** And by this much more for every floor squared, so the bottom floors outrun a crawler's levels and loot. */
export const DEPTH_CURVE = 0.115;
/** What a kill is worth grows in a straight line, so the deep floors do not also hand out levels faster. */
export const XP_DEPTH_SCALING = 0.3;
/** Guarding never blocks more than this share of a hit. */
export const GUARD_MAX = 0.5;
/** Mobs placed together join a fight together if they are within this many tiles. */
export const GROUP_RADIUS = 12;
/** A sleeping mob only wakes for someone this close, and never for someone sneaking. */
export const ASLEEP_NOTICE_RADIUS = 2;
/** After losing track of the party a mob cannot notice anyone for this long. */
export const LOST_TRACK_MS = 4000;

/**
 * Tuned in M7 against a few hundred bot runs: a crawler who clears most of
 * every floor ends floor 5 at about level 13 (docs/PRD.md section 5.5).
 */
export function xpToNextLevel(level: number): number {
  return 20 + 25 * level + 4 * level * level;
}
export const LEVEL_HP = 10;
export const LEVEL_HEAL = 30;
/** Attribute points to spend each level, and how often a level brings a perk pick. */
export const ATTR_POINTS_PER_LEVEL = 2;
export const PERK_EVERY = 3;
/** The Rebrand happens at the intermission after this floor. */
export const REBRAND_DEPTH = 3;

// --- Gear and boxes (docs/PRD.md sections 5.8 and 5.9) ---

/** Bag slots to start with. A stack of consumables takes one. Roomy on purpose: loot is the fun part. */
export const BAG_SLOTS = 40;
/** Bag slots for every floor survived. */
export const BAG_PER_FLOOR = 2;
/** Points of Might over the starting five that carry one more bag slot. */
export const BAG_MIGHT_STEP = 2;
/** A workbench lets the bag out by this many slots a time, for this many credits times the number of times it has been done (counting this one). */
export const BAG_UPGRADE_SLOTS = 2;
export const BAG_UPGRADE_PRICE = 40;
export const STACK_MAX = 9;
/** Consumable stacks shown on the hotbar, on keys 1 to 6. */
export const HOTBAR_SLOTS = 6;
/** Changing gear in the middle of a fight takes this much of a turn. */
export const EQUIP_AP = 2;
/** Weapon damage and hit-point bonuses grow by this share per floor the item was made for. */
export const ITEM_LEVEL_SCALING = 0.15;
export const SAFE_PAUSE_REASON = 'safe';

// --- The show (docs/PRD.md section 5.11). First guesses; tuning is M7. ---

/** Nobody has heard of a new crawler. */
export const START_VIEWERS = 100;
/** People who drop in at the start of a floor, per floor of depth, on top of followers. */
export const DROP_INS_PER_FLOOR = 100;
/** Viewer gains grow by this share per floor below the first. */
export const VIEWER_DEPTH_SCALING = 0.5;
/** Share of every viewer gained who follows on the spot. */
export const FOLLOW_SHARE = 0.1;
/** Share of the viewers who are not yet followers that follow when a floor is cleared. */
export const STICKY_SHARE = 0.25;
export const HYPE_MAX = 3;
/** A gain worth this many viewers (before multipliers) adds 1 to hype. */
export const HYPE_PER = 250;
/** Hype lost per second while nothing is happening. */
export const HYPE_DECAY = 0.015;
/** Standing about this long with the clock running is dead air. */
export const IDLE_GRACE_MS = 20_000;
export const IDLE_LOSS = 0.01;
/** A safe room is safe, not free: after this long the audience starts to leave. */
export const SAFE_GRACE_MS = 90_000;
export const SAFE_LOSS = 0.004;
/** Kills in a row made the same way before the audience has seen enough of it. */
export const STALE_AFTER = 6;
/** Follower counts that pay a Fan Box, and the tier of each. Past the end: one more every FAN_STEP. */
export const FAN_THRESHOLDS = [150, 400, 800, 1400, 2200, 3200, 4500, 6000, 8000, 10000];
export const FAN_STEP = 2500;
/** Sponsors start bidding at the intermission after this floor (the Rebrand floor). */
export const SPONSOR_FROM_DEPTH = 3;
/** Share of followers lost when a sponsor's clause is broken. */
export const BREACH_FOLLOWER_LOSS = 0.25;
/** Followers per point of the audience vote that a nudge moves, and the most it can move. */
export const NUDGE_FOLLOWERS_PER_POINT = 60;
export const NUDGE_MAX = 45;
/** Seconds left on the clock per credit of time bonus at intermission, before depth. */
export const TIME_BONUS_SECONDS = 10;
/** Share of an item's value a shop pays for it. */
export const SELL_SHARE = 0.25;
