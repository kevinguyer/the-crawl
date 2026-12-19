import type { GameEvent } from '../core/events';
import { TIMER_LIQUIDATION_MS } from '../core/rules';
import { bagSize } from '../sim/traits';
import { Tile } from '../core/tiles';
import type { Actor, GameState, Tier } from '../core/types';
import { abilityDef } from './abilities';
import { findItemDef } from './items';

/**
 * Achievements (docs/PRD.md section 5.10). Each is data: a name, what it asks
 * for, the box it pays, three ways for BARKER to announce it, and a trigger
 * that looks at one game event at a time.
 *
 * Triggers read running tallies kept by sim/achievements.ts (see the list of
 * keys there). All names and lines are original to The Crawl.
 */

export interface AchievementContext {
  s: GameState;
  leader: Actor;
  /** A running tally, 0 if nothing has been counted yet. */
  n(key: string): number;
  /** Did a party member do this? */
  mine(actorId: string | null): boolean;
}

export interface AchievementDef {
  id: string;
  name: string;
  /** What it takes, shown once earned (and before, unless hidden). */
  desc: string;
  tier: Tier;
  /** Not listed until earned. */
  hidden?: boolean;
  /** BARKER's announcement. The director picks one it has not used. `{crawler}` is filled in. */
  lines: [string, string, string];
  on(e: GameEvent, c: AchievementContext): boolean;
}

function exploredShare(s: GameState): number {
  const f = s.floor;
  let seen = 0;
  let total = 0;
  for (let i = 0; i < f.tiles.length; i++) {
    const t = f.tiles[i];
    if (t === Tile.Wall || t === Tile.Void || t === Tile.Collapsed) continue;
    total++;
    if (f.explored[i]) seen++;
  }
  return total > 0 ? seen / total : 0;
}

function mobsLeft(s: GameState): number {
  let n = 0;
  for (const id in s.actors) if (s.actors[id]!.faction === 'dungeon' && s.actors[id]!.hp > 0) n++;
  return n;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  // ------------------------------------------------------------ fighting
  {
    id: 'first_blood', name: 'First Blood', desc: 'Kill something.', tier: 'scrap',
    lines: [
      'New achievement! First Blood! You ended a life, {crawler}. It was small and stupid, but so are you. Have a Scrap box.',
      'New achievement: First Blood! Somewhere, a tiny monster family is getting a very awkward call. Scrap box for the murderer.',
      'First Blood! The first one is always special. The next forty are just paperwork. Enjoy your box of garbage.',
    ],
    on: (e) => e.type === 'MobKilled' && e.byParty,
  },
  {
    id: 'sucker_punch', name: 'Sucker Punch', desc: 'Kill something before it gets a turn, in a fight you started.', tier: 'stock',
    lines: [
      'New achievement! Sucker Punch! It never saw you coming, and now it never sees anything. Dishonourable as hell. Stock box.',
      'Sucker Punch! Killed before it could even turn around. That is not combat, {crawler}, that is a mugging. I love it.',
      'New achievement: Sucker Punch! Fair fights are for people with health insurance. Take a box, you sneaky little shit.',
    ],
    on: (e, c) => e.type === 'MobKilled' && e.byParty && !!c.s.combat?.ambush && c.s.combat.round === 1,
  },
  {
    id: 'hands_on', name: 'Hands-On Management', desc: 'Punch 8 things to death.', tier: 'select',
    lines: [
      'New achievement! Hands-On Management! Eight dead by bare fist. There are weapons in this dungeon, {crawler}. Just so you know.',
      'Hands-On Management! Eight things punched to death. Wash those hands. No, seriously. I can smell them from the booth.',
      'New achievement: Hands-On Management! You have beaten eight creatures to death personally. Select box. Maybe it has a weapon in it, you animal.',
    ],
    on: (e, c) => e.type === 'MobKilled' && c.n('run:punchKills') >= 8,
  },
  {
    id: 'junk_mail', name: 'Junk Mail', desc: 'Kill something by throwing junk at it.', tier: 'stock',
    lines: [
      'New achievement! Junk Mail! Killed by a thrown piece of trash. What a way to go. What a thing to be proud of.',
      'Junk Mail! You threw garbage at it until it died. That is not a strategy, that is a tantrum that worked.',
      'New achievement: Junk Mail! Death by airborne rubbish. Its last thought was "is that a stapler?" It was.',
    ],
    on: (e) => e.type === 'MobKilled' && e.byParty && e.via === 'throw_junk',
  },
  {
    id: 'workplace_accident', name: 'Workplace Accident', desc: 'Have one mob kill another.', tier: 'select',
    lines: [
      'New achievement! Workplace Accident! One of my mobs just killed another one of my mobs. Do you know what those cost? Take your box and stop smirking.',
      'Workplace Accident! You stood still and let them do it for you. Lazy. Effective. Deeply fucking funny.',
      'New achievement: Workplace Accident! Zero days since the last one. You get the credit, the box and none of the guilt.',
    ],
    on: (e) => e.type === 'MobKilled' && !e.byParty && e.killerId !== null && e.xp > 0,
  },
  {
    id: 'read_the_memo', name: 'Read the Memo', desc: 'Be somewhere else when a telegraphed attack lands, 3 times.', tier: 'stock',
    lines: [
      'New achievement! Read the Memo! Three wind-ups, three whiffs. The glowing tiles mean move, and you moved. I am almost proud.',
      'Read the Memo! You have now dodged three attacks that were announced a full turn ahead. The bar was on the floor and you stepped over it.',
      'New achievement: Read the Memo! Basic pattern recognition, {crawler}. Rats can do it. Have a box anyway.',
    ],
    on: (e, c) => e.type === 'TelegraphResolved' && c.n('run:slamsDodged') >= 3,
  },
  {
    id: 'did_not_read', name: 'Did Not Read the Memo', desc: 'Get hit by 3 telegraphed attacks.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Did Not Read the Memo! Three times now it has told you exactly where it was going to hit, and three times you stood there. Incredible.',
      'Did Not Read the Memo! The tiles were glowing, {crawler}. Glowing. What did you think that was, mood lighting?',
      'New achievement: Did Not Read the Memo! You have been flattened by three attacks with a one-turn warning. Scrap box. It suits you.',
    ],
    on: (e, c) => e.type === 'ActorDamaged' && c.n('run:slamsEaten') >= 3,
  },
  {
    id: 'swing_miss', name: 'Swing and a Miss', desc: 'Miss 3 attacks in a row.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Swing and a Miss! Three in a row. The enemy is right there, {crawler}. It is not even moving.',
      'Swing and a Miss! Three whiffs running. At this point it is less a fight and more an interpretive dance.',
      'New achievement: Swing and a Miss! Three misses in a row. I have seen better aim in a urinal. Scrap box.',
    ],
    on: (e, c) => e.type === 'AttackMissed' && c.n('run:missStreak') >= 3,
  },
  {
    id: 'unlikely', name: 'Statistically Unlikely', desc: 'Land an attack you had a 35% chance or worse to hit.', tier: 'select',
    lines: [
      'New achievement! Statistically Unlikely! That shot had no business landing. Do not get used to it. The dice hate you and they will be back.',
      'Statistically Unlikely! You hit that? You? The odds people in the booth are throwing chairs.',
      'New achievement: Statistically Unlikely! A bad idea with a good outcome. The most dangerous thing a moron can learn. Select box.',
    ],
    on: (e, c) => e.type === 'AttackHit' && c.mine(e.attackerId) && e.chance <= 35,
  },
  {
    id: 'house_wins', name: 'The House Always Wins', desc: 'Miss an attack you had a 90% chance or better to hit.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! The House Always Wins! Ninety percent is not a hundred, {crawler}. Welcome to probability. It fucking sucks here.',
      'The House Always Wins! A sure thing, and you still blew it. That is not bad luck, that is a gift.',
      'New achievement: The House Always Wins! I did not rig that. I did not need to. Scrap box for the unluckiest dipshit on the feed.',
    ],
    on: (e, c) => e.type === 'AttackMissed' && c.mine(e.attackerId) && e.chance >= 90,
  },
  {
    id: 'bulk_discount', name: 'Bulk Discount', desc: 'Kill 2 things in one turn.', tier: 'select',
    lines: [
      'New achievement! Bulk Discount! Two corpses, one turn. Now that is efficiency. Somebody get this crawler a spreadsheet.',
      'Bulk Discount! Two for the price of one turn. The audience loves a bargain almost as much as a bloodbath.',
      'New achievement: Bulk Discount! A double kill. I would say "save some for the others" but there are no others. It is just you. Select box.',
    ],
    on: (e, c) => e.type === 'MobKilled' && e.byParty && c.n('turn:kills') >= 2,
  },
  {
    id: 'company_picnic', name: 'Company Picnic', desc: 'Win a fight against 5 or more.', tier: 'prime',
    lines: [
      'New achievement! Company Picnic! Five or more of them showed up, and you are the only one walking home. Prime box. You earned that one, and I hate saying it.',
      'Company Picnic! That was a whole department, {crawler}. You just laid off the entire team, personally, with violence.',
      'New achievement: Company Picnic! Outnumbered five to one and you won. Either you are good or my mobs are shit. I am ordering an audit.',
    ],
    on: (e, c) => e.type === 'CombatEnded' && e.outcome === 'victory' && c.n('fight:enemies') >= 5,
  },
  {
    id: 'not_a_scratch', name: 'Not a Scratch', desc: 'Win a fight against 3 or more without taking damage.', tier: 'prime',
    lines: [
      'New achievement! Not a Scratch! Three of them, none of your blood. Disgusting. People tune in to see you bleed, {crawler}.',
      'Not a Scratch! A clean fight. A boring, flawless, clean fight. Take your Prime box and try to get hurt next time.',
      'New achievement: Not a Scratch! They did not lay a claw on you. I am docking their pay. They are dead, but it is the principle.',
    ],
    on: (e, c) => e.type === 'CombatEnded' && e.outcome === 'victory' && c.n('fight:enemies') >= 3 && c.n('fight:damageTaken') === 0,
  },
  {
    id: 'clinically_interesting', name: 'Clinically Interesting', desc: 'Win a fight with 10 hit points or fewer left.', tier: 'select',
    lines: [
      'New achievement! Clinically Interesting! You won that with single-digit blood. A doctor would call you a miracle. I call you content.',
      'Clinically Interesting! Still standing, technically. Most of you is on the floor, but the important bits are upright.',
      'New achievement: Clinically Interesting! That was the closest you have come to dying, and I was so fucking excited. Select box. Go find a stim patch.',
    ],
    on: (e, c) => e.type === 'CombatEnded' && e.outcome === 'victory' && c.leader.hp > 0 && c.leader.hp <= 10,
  },
  {
    id: 'tactical_repositioning', name: 'Tactical Repositioning', desc: 'Run away from 3 fights.', tier: 'scrap',
    lines: [
      'New achievement! Tactical Repositioning! Three fights, three retreats. You are not a coward, {crawler}. You are a coward with a pattern.',
      'Tactical Repositioning! That is the third time you have run. Your cardio is fantastic. Your spine is missing.',
      'New achievement: Tactical Repositioning! Run away three times and I give you a box. That is not a reward. It is a participation fee.',
    ],
    on: (e, c) => e.type === 'CombatEnded' && e.outcome === 'fled' && c.n('run:fled') >= 3,
  },
  {
    id: 'exit_pursued', name: 'Exit, Pursued', desc: 'Leave a fight by taking a stairwell.', tier: 'stock',
    lines: [
      'New achievement! Exit, Pursued! Mid-fight, you just left. Down the stairs. Like someone ducking out of a party they started.',
      'Exit, Pursued! The stairs were right there and so was your dignity. You picked the stairs.',
      'New achievement: Exit, Pursued! They are still up there, you know. Swinging at the air. Wondering what they did wrong. Stock box.',
    ],
    on: (e) => e.type === 'CombatEnded' && e.outcome === 'left',
  },
  {
    id: 'safe_word', name: 'Safe Word', desc: 'End a fight by ducking into a safe room.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Safe Word! You ran into the safe room mid-fight and slammed the door. They are just standing out there. Staring.',
      'Safe Word! Sanctuary! The one room they cannot follow you into. Enjoy it. They will wait.',
      'New achievement: Safe Word! Hiding in the safe room is allowed, {crawler}. It is also pathetic. Both things are true. Stock box.',
    ],
    on: (e) => e.type === 'CombatEnded' && e.outcome === 'safe',
  },
  {
    id: 'full_benefits', name: 'Full Benefits Package', desc: 'Suffer 3 status effects at once.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Full Benefits Package! Three different things are wrong with you at the same time. That is called coverage.',
      'Full Benefits Package! You are a walking list of symptoms, {crawler}. A medical student would pay to look at you.',
      'New achievement: Full Benefits Package! Three status effects at once. Collect them all! Oh wait. You nearly have. Stock box.',
    ],
    on: (e, c) => e.type === 'StatusApplied' && c.mine(e.actorId) && (c.s.actors[e.actorId]?.statuses.length ?? 0) >= 3,
  },
  {
    id: 'well_done', name: 'Well Done', desc: 'Have something burn to death.', tier: 'stock',
    lines: [
      'New achievement! Well Done! It burned to death while you watched. The smell is going to stay in your hair for days.',
      'Well Done! Crispy. You did not even have to finish it off. Fire is the hardest-working employee I have.',
      'New achievement: Well Done! Cooked all the way through. I prefer mine a little pinker, but a kill is a kill. Stock box.',
    ],
    on: (e) => e.type === 'MobKilled' && e.via === 'burning' && e.xp > 0,
  },
  {
    id: 'conscientious_objector', name: 'Conscientious Objector', desc: 'End 5 turns without spending a single action point.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Conscientious Objector! Five whole turns of doing absolutely nothing. In a fight. To the death.',
      'Conscientious Objector! You stood there, {crawler}. Five times. I have had furniture with more initiative.',
      'New achievement: Conscientious Objector! Five turns spent bracing. It is called a fight, not a flinch. Scrap box.',
    ],
    on: (e, c) => e.type === 'TurnEnded' && c.n('run:fullGuard') >= 5,
  },
  {
    id: 'clean_desk', name: 'Clean Desk Policy', desc: 'Leave a floor with nothing left alive on it.', tier: 'prime',
    lines: [
      'New achievement! Clean Desk Policy! Nothing left alive on the whole floor. Not one. You went into every room for that, you thorough fucking psychopath.',
      'Clean Desk Policy! The floor is silent. You killed all of it. Housekeeping thanks you and is also frightened of you.',
      'New achievement: Clean Desk Policy! A full clear. Every single thing dead before you took the stairs. Prime box, and a note in your file.',
    ],
    on: (e, c) => e.type === 'FloorCleared' && c.n('floor:kills') > 0 && mobsLeft(c.s) === 0,
  },
  {
    id: 'conflict_avoidant', name: 'Conflict Avoidant', desc: 'Leave a floor without killing anything.', tier: 'select', hidden: true,
    lines: [
      'New achievement! Conflict Avoidant! A whole floor and you killed nothing. This is a death game, {crawler}. Read the fucking title card.',
      'Conflict Avoidant! Zero kills. You tiptoed through my entire floor like it was a library. The sponsors are furious.',
      'New achievement: Conflict Avoidant! Nothing died. Nothing! I built all those monsters for you. Select box, you ungrateful pacifist.',
    ],
    on: (e, c) => e.type === 'FloorCleared' && c.n('floor:kills') === 0,
  },
  {
    id: 'never_here', name: 'Never Here', desc: 'Leave a floor without getting into a single fight.', tier: 'prime',
    lines: [
      'New achievement! Never Here! Not one fight on the entire floor. They never even knew. That is either mastery or an hour of crouching. Prime box.',
      'Never Here! In and out without a single fight. I had nine cameras on you and nothing to show. Impressive. Infuriating.',
      'New achievement: Never Here! A ghost run. The mobs on that floor will tell their children nothing, because nothing happened.',
    ],
    on: (e, c) => e.type === 'FloorCleared' && c.n('floor:fights') === 0,
  },
  {
    id: 'middle_management', name: 'Middle Management', desc: 'Kill 25 things.', tier: 'select',
    lines: [
      'New achievement! Middle Management! Twenty-five kills. You are now responsible for more deaths than most plagues get in a first week.',
      'Middle Management! Twenty-five down. It stops feeling like anything around fifteen, does it not? Yeah. Select box.',
      'New achievement: Middle Management! A quarter of a hundred corpses, {crawler}. Somebody is going to have to restock all of those, and it is not you.',
    ],
    on: (e, c) => e.type === 'MobKilled' && c.n('run:kills') >= 25,
  },
  {
    id: 'regional_manager', name: 'Regional Manager', desc: 'Kill 60 things.', tier: 'prime',
    lines: [
      'New achievement! Regional Manager! Sixty kills. Sixty! You are a one-idiot extinction event. Prime box.',
      'Regional Manager! That is sixty of my employees, {crawler}. I am going to have to print new ones. Do you know the lead time on a Bruiser?',
      'New achievement: Regional Manager! Sixty dead. The viewers have stopped counting. I have not. I count everything.',
    ],
    on: (e, c) => e.type === 'MobKilled' && c.n('run:kills') >= 60,
  },
  {
    id: 'performance_review', name: 'Performance Review', desc: 'Kill a bruiser.', tier: 'stock',
    lines: [
      'New achievement! Performance Review! You put down one of the big ones. It did not meet expectations. Neither do you, but you are alive.',
      'Performance Review! The big bastard is dead. It had one move and it told you about it every time. Stock box.',
      'New achievement: Performance Review! A bruiser, slain. Three times your size and half your brains, and that is a low fucking bar.',
    ],
    on: (e) => e.type === 'MobKilled' && e.byParty && e.role === 'bruiser',
  },
  {
    id: 'probation_over', name: 'Probation Over', desc: 'Reach level 3.', tier: 'stock',
    lines: [
      'New achievement! Probation Over! Level three. You have officially lasted longer than the legal department bet you would.',
      'Probation Over! Level three, {crawler}. You may now use the good bathroom. There is no good bathroom.',
      'New achievement: Probation Over! Three whole levels. Somebody in the office pool just lost a lot of money. Stock box.',
    ],
    on: (e) => e.type === 'LevelUp' && e.level >= 3,
  },
  {
    id: 'tenured', name: 'Tenured', desc: 'Reach level 6.', tier: 'select',
    lines: [
      'New achievement! Tenured! Level six. At this point killing you would be a whole thing. We are still going to do it.',
      'Tenured! Level six. You are getting good at this, {crawler}, and that should worry you more than it does.',
      'New achievement: Tenured! Six levels in. The audience has started learning your name. That never ends well for anybody. Select box.',
    ],
    on: (e) => e.type === 'LevelUp' && e.level >= 6,
  },

  // ------------------------------------------------------------ getting about
  {
    id: 'speedrun', name: 'Speedrun Any%', desc: 'Reach a stairwell with over 70% of the timer left.', tier: 'select',
    lines: [
      'New achievement! Speedrun Any%! You found the stairs with most of the clock left. We built a whole floor, {crawler}. You saw a corridor.',
      'Speedrun Any%! Straight to the exit. No sightseeing, no looting, no fun. The set designers are in tears.',
      'New achievement: Speedrun Any%! Stairs already? Fine. Select box. You could go back and die somewhere interesting, you know.',
    ],
    on: (e, c) => e.type === 'StairsReached' && c.mine(e.actorId) && c.s.clock.totalMs > 0 && c.s.clock.remainingMs / c.s.clock.totalMs > 0.7,
  },
  {
    id: 'cutting_it_fine', name: 'Cutting It Fine', desc: 'Take a stairwell with under 5 seconds left.', tier: 'prime',
    lines: [
      'New achievement! Cutting It Fine! Under five seconds. FIVE. The whole booth was on its feet. Prime box, you magnificent dumbass.',
      'Cutting It Fine! The floor was already gone, {crawler}. You were running on the idea of a floor. That is television.',
      'New achievement: Cutting It Fine! You left with seconds to spare and shit in your pants. Ratings gold. Do it again.',
    ],
    on: (e) => e.type === 'FloorCleared' && e.remainingMs < 5000,
  },
  {
    id: 'clearance_sale', name: 'Clearance Sale', desc: 'Take a stairwell during liquidation.', tier: 'stock',
    lines: [
      'New achievement! Clearance Sale! Out the door while the floor was falling apart behind you. Everything must go, including you.',
      'Clearance Sale! You left it until liquidation. Brave, greedy or lost. I know which one my money is on.',
      'New achievement: Clearance Sale! Down the stairs with the ceiling coming in. Stock box. Next time maybe leave before the building does.',
    ],
    on: (e) => e.type === 'FloorCleared' && e.remainingMs <= TIMER_LIQUIDATION_MS && e.remainingMs >= 5000,
  },
  {
    id: 'breaking_and_entering', name: 'Breaking and Entering', desc: 'Unlock a locked door.', tier: 'scrap',
    lines: [
      'New achievement! Breaking and Entering! You found a key and put it in a lock. Fine motor skills! We are all very impressed.',
      'Breaking and Entering! Technically just "entering", since you had the key. I do not write the names. I do. I do write the names.',
      'New achievement: Breaking and Entering! Shape goes in matching hole, {crawler}. A toddler could do it. A toddler would not get a box.',
    ],
    on: (e) => e.type === 'DoorOpened' && e.unlockedWith !== undefined,
  },
  {
    id: 'loose_change', name: 'Loose Change', desc: 'Hold 250 credits.', tier: 'stock',
    lines: [
      'New achievement! Loose Change! Two hundred and fifty credits. You cannot spend them anywhere yet. Hilarious, right?',
      'Loose Change! A whole 250 credits, {crawler}. Do not spend it all in one place. You cannot. There are no places.',
      'New achievement: Loose Change! You picked money up off the floor two hundred and fifty times. Stock box. Buy yourself some dignity.',
    ],
    on: (e, c) => (e.type === 'PickedUp' || e.type === 'BoxOpened') && c.s.party.credits >= 250,
  },
  {
    id: 'petty_cash', name: 'Petty Cash', desc: 'Hold 1,000 credits.', tier: 'select',
    lines: [
      'New achievement! Petty Cash! A thousand credits. You are now rich by the standards of people who live in a hole.',
      'Petty Cash! One thousand credits, all of it technically the property of the estate of whoever you looted. Select box.',
      'New achievement: Petty Cash! A thousand, {crawler}. The accountants have noticed you. That is never, ever a good thing.',
    ],
    on: (e, c) => (e.type === 'PickedUp' || e.type === 'BoxOpened') && c.s.party.credits >= 1000,
  },
  {
    id: 'thorough', name: 'Thorough', desc: 'See 90% of a floor before leaving it.', tier: 'stock',
    lines: [
      'New achievement! Thorough! You looked at ninety percent of the floor. Every sad little room. Did you find what you were looking for? No. Nobody does.',
      'Thorough! Nearly the whole map, {crawler}. The set designers thank you. Somebody finally saw the east wing.',
      'New achievement: Thorough! Every corner poked, every closet opened. You are not exploring, you are stalling. Stock box.',
    ],
    on: (e, c) => e.type === 'FloorCleared' && exploredShare(c.s) >= 0.9,
  },
  {
    id: 'scenic_route', name: 'Scenic Route', desc: 'Reach liquidation without having found a stairwell.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Scenic Route! Ninety seconds left and you have not even SEEN a stairwell. Oh, this is going to be so good.',
      'Scenic Route! The floor is collapsing and you do not know where the exit is. I do. I am not telling. Scrap box. Run.',
      'New achievement: Scenic Route! Lost, with the floor falling in. {crawler}, I want you to know the viewer count just doubled.',
    ],
    on: (e, c) =>
      e.type === 'TimerWarning' && e.stage === 'liquidation' && !c.s.floor.stairs.some((p) => c.s.floor.explored[p.y * c.s.floor.width + p.x]),
  },
  {
    id: 'tiptoe', name: 'Tiptoe Through the Bullshit', desc: 'Take 150 steps while sneaking.', tier: 'scrap',
    lines: [
      'New achievement! Tiptoe Through the Bullshit! A hundred and fifty steps on your tippy-toes. Adorable. Slow. Adorable.',
      'Tiptoe Through the Bullshit! You have been creeping about for ages, {crawler}. The clock does not sneak. Just saying.',
      'New achievement: Tiptoe Through the Bullshit! All that sneaking. Half speed, full cowardice. Scrap box.',
    ],
    on: (e, c) => e.type === 'ActorMoved' && c.n('run:sneakSteps') >= 150,
  },
  {
    id: 'open_door_policy', name: 'Open Door Policy', desc: 'Open 30 doors.', tier: 'scrap',
    lines: [
      'New achievement! Open Door Policy! Thirty doors. You did not close a single one behind you. Were you raised in a barn? Were you raised at all?',
      'Open Door Policy! Thirty doors opened. Most of them had nothing behind them. A lesson there, {crawler}, if you were the type.',
      'New achievement: Open Door Policy! Door number thirty. The heating bill for this dungeon is going to be fucking outrageous.',
    ],
    on: (e, c) => e.type === 'DoorOpened' && c.n('run:doors') >= 30,
  },
  {
    id: 'second_floor', name: 'Renewed for a Second Floor', desc: 'Reach floor 2.', tier: 'scrap',
    lines: [
      'New achievement! Renewed for a Second Floor! You survived floor one. So does about half of everybody. Do not make it weird.',
      'Renewed for a Second Floor! One down. The tutorial is over, {crawler}. Things have teeth now.',
      'New achievement: Renewed for a Second Floor! Congratulations on clearing the floor we built for children. Scrap box.',
    ],
    on: (e) => e.type === 'FloorEntered' && e.depth === 2,
  },
  {
    id: 'mid_season', name: 'Mid-Season', desc: 'Reach floor 3.', tier: 'stock',
    lines: [
      'New achievement! Mid-Season! Floor three. This is where the writers usually kill off someone the audience likes. Good news: nobody likes you.',
      'Mid-Season! Floor three, {crawler}. Deeper than most. Still nowhere near the bottom.',
      'New achievement: Mid-Season! Halfway down. Statistically, you have already used up all your luck. Stock box.',
    ],
    on: (e) => e.type === 'FloorEntered' && e.depth === 3,
  },
  {
    id: 'sweeps_week', name: 'Sweeps Week', desc: 'Reach floor 4.', tier: 'select',
    lines: [
      'New achievement! Sweeps Week! Floor four. The budget goes up from here, and so does the body count. Mostly yours.',
      'Sweeps Week! Floor four, {crawler}. People are watching on purpose now. Try to die in good lighting.',
      'New achievement: Sweeps Week! You made it to the expensive floors. Everything down here cost more than you did. Select box.',
    ],
    on: (e) => e.type === 'FloorEntered' && e.depth === 4,
  },
  {
    id: 'season_finale', name: 'Season Finale', desc: 'Reach floor 5.', tier: 'prime',
    lines: [
      'New achievement! Season Finale! Floor five. The last one we have built. Whatever happens next, {crawler}, it is going in the highlight reel.',
      'Season Finale! Floor five. I did not think you would get here. I had a whole speech ready for floor two.',
      'New achievement: Season Finale! The bottom of the dungeon, for now. Prime box. Open it somewhere safe. You will want what is in it.',
    ],
    on: (e) => e.type === 'FloorEntered' && e.depth === 5,
  },
  {
    id: 'to_be_continued', name: 'To Be Continued', desc: 'Clear the last floor.', tier: 'marquee',
    lines: [
      'New achievement! To Be Continued! You cleared it. All of it. I am... look, I am not going to say impressed. I am going to say "surprised" and you can read into it.',
      'To Be Continued! Every floor, {crawler}. Top to bottom. You absolute fucking legend. Do not tell anyone I said that.',
      'New achievement: To Be Continued! The whole season, survived. Marquee box. There is nowhere left to open it, which is the funniest thing I have done all week.',
    ],
    on: (e) => e.type === 'RunCompleted',
  },
  {
    id: 'dead_air', name: 'Dead Air', desc: 'Stand around doing nothing for a full minute while the clock runs.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Dead Air! One full minute of you standing there. I have had to fill sixty seconds with nothing. Do you know how hard that is? I am a professional.',
      'Dead Air! A whole minute, {crawler}. Not moving. The floor is on a timer and you are admiring the wall.',
      'New achievement: Dead Air! You did nothing for a minute and I am paying you for it. Scrap box. Now fucking move.',
    ],
    on: (e, c) => e.type === 'ClockSecond' && c.n('run:idleSec') >= 60,
  },

  // ------------------------------------------------------------ loot
  {
    id: 'unboxing', name: 'Unboxing Video', desc: 'Open a box.', tier: 'scrap',
    lines: [
      'New achievement! Unboxing Video! You opened a box. For that, you get... another box. Do you see how this works? Do you see what we are doing to you?',
      'Unboxing Video! Your first box, {crawler}. They get better. They also get worse. Mostly worse.',
      'New achievement: Unboxing Video! Box opened. Have a Scrap box for your trouble. It is boxes all the way down.',
    ],
    on: (e) => e.type === 'BoxOpened',
  },
  {
    id: 'hoarder', name: 'Hoarder', desc: 'Hold 5 unopened boxes.', tier: 'stock',
    lines: [
      'New achievement! Hoarder! Five unopened boxes. They only open in a safe room, {crawler}, and they do not open at all if you are dead.',
      'Hoarder! Five boxes, all sealed. That is five good reasons not to die and you are ignoring every one of them.',
      'New achievement: Hoarder! You are carrying five boxes and using none of them. Here is a sixth. I am enabling you. Stock box.',
    ],
    on: (e, c) => e.type === 'BoxAwarded' && c.s.party.boxes.length >= 5,
  },
  {
    id: 'pants_optional', name: 'Pants Optional', desc: 'Equip something. Anything.', tier: 'scrap',
    lines: [
      'New achievement! Pants Optional! You put something on. The viewers who liked it better before are filing complaints.',
      'Pants Optional! Look at you, {crawler}, wearing a thing. Equipment! It is the difference between a crawler and a snack.',
      'New achievement: Pants Optional! Your very first piece of gear. It does not match anything. Nothing ever will. Scrap box.',
    ],
    on: (e) => e.type === 'ItemEquipped',
  },
  {
    id: 'dressed_by_committee', name: 'Dressed by Committee', desc: 'Fill every equipment slot.', tier: 'select',
    lines: [
      'New achievement! Dressed by Committee! Every slot filled. Nothing matches. You look like a lost-property box grew legs.',
      'Dressed by Committee! Head to toe in dead people\'s things, {crawler}. Fashion! Select box.',
      'New achievement: Dressed by Committee! Fully equipped. Two hands, two rings, one neck, no taste whatsoever.',
    ],
    on: (e, c) => e.type === 'ItemEquipped' && Object.keys(c.s.actors[e.actorId]?.equipment ?? {}).length >= 9,
  },
  {
    id: 'terms_and_conditions', name: 'Terms and Conditions', desc: 'Equip an item that bends the rules.', tier: 'stock',
    lines: [
      'New achievement! Terms and Conditions! That one has small print, {crawler}. You did not read it. Nobody reads it. That is how I get you.',
      'Terms and Conditions! A signature item. It does something wonderful and something awful. Guess which one happens first.',
      'New achievement: Terms and Conditions! You are now bound by rules you do not understand. So, a normal day for you. Stock box.',
    ],
    on: (e) => e.type === 'ItemEquipped' && !!findItemDef(e.item.defId)?.sig,
  },
  {
    id: 'self_medicating', name: 'Self-Medicating', desc: 'Use 10 consumables.', tier: 'stock',
    lines: [
      'New achievement! Self-Medicating! Ten consumables down the hatch. Your blood is mostly stims and floor donut at this point.',
      'Self-Medicating! That is your tenth, {crawler}. I am not a doctor, but I play one when the real one is dead.',
      'New achievement: Self-Medicating! Ten items used. Some of them were even the right ones. Stock box.',
    ],
    on: (e, c) => e.type === 'ItemUsed' && c.n('run:consumables') >= 10,
  },
  {
    id: 'friendly_fire', name: 'Friendly Fire Isn\'t', desc: 'Catch yourself in your own blast 3 times on one floor.', tier: 'scrap',
    lines: [
      'New achievement! Friendly Fire Isn\'t! Three times this floor you have blown yourself up. You are your own most dangerous enemy and I say that with all the other ones right there.',
      'Friendly Fire Isn\'t! The throwing arm works, {crawler}. It is the standing-somewhere-else part you keep fucking up.',
      'New achievement: Friendly Fire Isn\'t! Thrice exploded by your own hand. Scrap box. Maybe there is a helmet in it.',
    ],
    on: (e, c) => e.type === 'ActorDamaged' && c.n('floor:selfBlast') >= 3,
  },
  {
    id: 'carrying_the_team', name: 'Carrying the Team', desc: 'Fill your bag.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Carrying the Team! Your bag is full. Of what? Garbage. Lovingly curated garbage.',
      'Carrying the Team! Not one more thing fits, {crawler}. You will have to make a decision. I know. I am sorry.',
      'New achievement: Carrying the Team! A full bag. Half of it you will never use and all of it you will die holding. Scrap box. Good luck fitting it.',
    ],
    on: (e, c) => (e.type === 'PickedUp' || e.type === 'BoxOpened' || e.type === 'ItemUnequipped') && c.leader.inventory.length >= bagSize(c.leader),
  },
  {
    id: 'hypochondriac', name: 'Hypochondriac', desc: 'Use a healing item at full health.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Hypochondriac! You were at full health. FULL. And you used a healing item anyway. That was medicine, {crawler}. It is gone now.',
      'Hypochondriac! Nothing was wrong with you. Physically. Scrap box.',
      'New achievement: Hypochondriac! Healed zero hit points. Zero! A perfect waste. I could not have scripted it better.',
    ],
    on: (e, c) => e.type === 'Healed' && c.mine(e.actorId) && e.amount === 0,
  },
  {
    id: 'understudy_goes_on', name: 'The Understudy Goes On', desc: 'Let something else die your death.', tier: 'prime', hidden: true,
    lines: [
      'New achievement! The Understudy Goes On! That was your death, {crawler}, and you handed it to somebody else. It looked very surprised. Prime box.',
      'The Understudy Goes On! You were dead. I had the eulogy up on the prompter. Then the mask did its thing and now I have to keep looking at you.',
      'New achievement: The Understudy Goes On! Swapped places with a mob at the last second. It died as you. Honestly it was a better you.',
    ],
    on: (e) => e.type === 'SignatureTriggered' && e.sig === 'understudy',
  },
  {
    id: 'void_where_prohibited', name: 'Void Where Prohibited', desc: 'Void 3 or more boxes with a Pocket Stairwell.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Void Where Prohibited! You just threw away three boxes or more for a staircase. I told you it was in the small print. Here is one box back. I am not a monster.',
      'Void Where Prohibited! All those boxes, gone, {crawler}. Poof. I hope the stairs were worth it. They were not.',
      'New achievement: Void Where Prohibited! A pocket stairwell and a pile of voided boxes. That is the most expensive exit anyone has taken this season.',
    ],
    on: (e) => e.type === 'BoxesVoided' && e.count >= 3,
  },
  // ------------------------------------------------------------ the show
  {
    id: 'trending', name: 'Trending', desc: 'Have 1,000 viewers at once.', tier: 'stock',
    lines: [
      'New achievement! Trending! A thousand viewers, {crawler}. A thousand beings with nothing better to do, and they picked you. Stock box.',
      'Trending! One thousand watching. Most of them are waiting for you to die, but a view is a view.',
      'New achievement: Trending! You have cracked a thousand viewers. Somewhere a marketing intern just said your name out loud and felt nothing.',
    ],
    on: (e, c) => e.type === 'ViewersChanged' && c.s.party.viewers >= 1000,
  },
  {
    id: 'viral', name: 'Viral', desc: 'Have 5,000 viewers at once.', tier: 'select',
    lines: [
      'New achievement! Viral! Five thousand viewers. You are spreading, {crawler}, and I use that word with full medical intent. Select box.',
      'Viral! Five thousand of them, glued to you. I have had hit shows open softer than this and I am furious about it.',
      'New achievement: Viral! Five thousand sets of eyes, or whatever they have. Do something disgusting. They will stay.',
    ],
    on: (e, c) => e.type === 'ViewersChanged' && c.s.party.viewers >= 5000,
  },
  {
    id: 'appointment_viewing', name: 'Appointment Viewing', desc: 'Have 12,000 viewers at once.', tier: 'prime',
    lines: [
      'New achievement! Appointment Viewing! Twelve thousand. They are cancelling plans for you, {crawler}. They are missing funerals. Prime box.',
      'Appointment Viewing! Twelve thousand viewers. I would say do not let it go to your head but there is plenty of room in there.',
      'New achievement: Appointment Viewing! Twelve thousand watching live. If you die now it will be the best thing I ever broadcast. No pressure.',
    ],
    on: (e, c) => e.type === 'ViewersChanged' && c.s.party.viewers >= 12000,
  },
  {
    id: 'on_a_roll', name: 'On a Roll', desc: 'Push the hype multiplier to 2.5.', tier: 'select',
    lines: [
      'New achievement! On a Roll! The hype is at two and a half and climbing. Do not stop. If you stop they remember they have lives.',
      'On a Roll! Look at that multiplier, {crawler}. The audience is foaming. Some of that is rabies but most of it is you.',
      'New achievement: On a Roll! One thing after another after another. This is what television is supposed to be. Select box, keep fucking going.',
    ],
    on: (e, c) => e.type === 'ViewersChanged' && c.s.show.hype >= 2.5,
  },
  {
    id: 'fan_mail', name: 'Fan Mail', desc: 'Be sent a Fan Box.', tier: 'scrap',
    lines: [
      'New achievement! Fan Mail! Somebody out there likes you enough to post you a box. I have checked it for teeth. Mostly.',
      'Fan Mail! Your first Fan Box, {crawler}. A stranger spent money on you. They will regret it and so will you.',
      'New achievement: Fan Mail! You have fans. Actual fans. I have seen their usernames and I would not open that box near your face.',
    ],
    on: (e) => e.type === 'BoxAwarded' && e.box.source === 'fan',
  },
  {
    id: 'fan_service', name: 'Fan Service', desc: 'Do what the fans asked for.', tier: 'stock',
    lines: [
      'New achievement! Fan Service! They asked, you performed. Like a trained animal, {crawler}, except animals get union breaks. Stock box.',
      'Fan Service! Request honoured. They said jump and you did not even ask how high, you just started killing. Beautiful.',
      'New achievement: Fan Service! You gave the people what they wanted. They wanted something stupid, and you did it stupidly. Perfect.',
    ],
    on: (e) => e.type === 'FanRequestDone',
  },
  {
    id: 'peoples_champion', name: "People's Champion", desc: 'Do what the fans asked for, 3 times in one run.', tier: 'prime',
    lines: [
      "New achievement! People's Champion! Three requests, three deliveries. You have no will of your own left, {crawler}, and they love you for it. Prime box.",
      "People's Champion! That is the third thing you have done because a stranger with a stupid username told you to. This is how cults start.",
      "New achievement: People's Champion! Three for three. The fans own you now. I used to own you. I am not jealous. Shut up.",
    ],
    on: (e, c) => e.type === 'FanRequestDone' && c.n('run:requests') >= 3,
  },
  {
    id: 'sellout', name: 'Sellout', desc: 'Sign with a sponsor.', tier: 'stock',
    lines: [
      'New achievement! Sellout! You signed. Your face belongs to a brand now, {crawler}. It was not much of a face, so honestly they overpaid.',
      'Sellout! Integrity: sold. Dignity: also sold, as part of a bundle. Enjoy the merchandise.',
      'New achievement: Sellout! Corporate sponsorship! Every artist says they never will, and every artist has a price. Yours was a box and a free hat.',
    ],
    on: (e) => e.type === 'SponsorSigned',
  },
  {
    id: 'breach_of_contract', name: 'Breach of Contract', desc: 'Break a sponsor\'s clause.', tier: 'select', hidden: true,
    lines: [
      'New achievement! Breach of Contract! There was ONE rule, {crawler}. One. It was written down. They read it to you. Select box, you unemployable fuck.',
      'Breach of Contract! The sponsor is gone, the followers are leaving and their lawyers are warming up. I have not been this happy all season.',
      'New achievement: Breach of Contract! You broke the clause. They took the gear back. They would take the box back too, but I hid it.',
    ],
    on: (e) => e.type === 'SponsorLost' && e.reason === 'breach',
  },
  {
    id: 'brand_ambassador', name: 'Brand Ambassador', desc: 'Earn 2 Sponsor Boxes in one run.', tier: 'prime',
    lines: [
      'New achievement! Brand Ambassador! Two Sponsor Boxes earned. You are officially a walking advert, {crawler}. Smile. No. Less. Never mind.',
      'Brand Ambassador! Two boxes from the people who own you. They are thrilled with your numbers. They have not watched a second of the footage.',
      'New achievement: Brand Ambassador! The sponsor is delighted. I have seen the email. It says "synergy" four times. Prime box.',
    ],
    on: (e, c) => e.type === 'BoxAwarded' && e.box.source === 'sponsor' && c.n('run:sponsorBoxes') >= 2,
  },
  {
    id: 'voter_fraud', name: 'Voter Fraud', desc: 'Lean on the audience vote and change the result.', tier: 'select',
    lines: [
      'New achievement! Voter Fraud! The audience had made its choice, and then you told your followers what to think. Democracy! Select box.',
      'Voter Fraud! You flipped the vote, {crawler}. I am not angry. I rig these all the time. I am angry that you did it better.',
      'New achievement: Voter Fraud! One nudge and the result changed. The will of the people is a wet paper bag and you just put your fist through it.',
    ],
    on: (e) => e.type === 'VoteNudged' && e.changed,
  },
  // ------------------------------------------------------------ safe rooms
  {
    id: 'window_shopper', name: 'Window Shopper', desc: 'Leave a safe-room shop without buying anything, 5 times.', tier: 'scrap',
    lines: [
      'New achievement! Window Shopper! Five shops browsed, nothing bought. The shopkeepers have a group chat, {crawler}. You are in it. As a picture.',
      'Window Shopper! That is five times you have looked at everything, touched most of it and left. Scrap box. Buy something with it. Anything.',
      'New achievement: Window Shopper! You have wasted the time of five separate retail professionals. One of them is a compost heap, and even it was insulted.',
    ],
    on: (e, c) => e.type === 'SafeRoomLeft' && c.n('run:windowShop') >= 5,
  },
  {
    id: 'retail_therapy', name: 'Retail Therapy', desc: 'Spend 300 credits in shops.', tier: 'stock',
    lines: [
      'New achievement! Retail Therapy! Three hundred credits gone. Do you feel better, {crawler}? No? Buy more. That is how it works.',
      'Retail Therapy! Three hundred spent. The economy of this dungeon is you, a shopkeeper and a hole in the floor, and you are keeping it alive.',
      'New achievement: Retail Therapy! You cannot take it with you, and you are going soon, so fair enough. Stock box.',
    ],
    on: (e, c) => e.type === 'ItemBought' && c.n('run:spent') >= 300,
  },
  {
    id: 'everything_must_go', name: 'Everything Must Go', desc: 'Sell 8 things.', tier: 'stock',
    lines: [
      'New achievement! Everything Must Go! Eight items sold. You have the soul of a pawnbroker, {crawler}, and the face of what gets pawned.',
      'Everything Must Go! Eight sales. You carried that shit across a whole floor to get a quarter of what it is worth. Business genius.',
      'New achievement: Everything Must Go! Sold eight things. Some of them were good. The shopkeeper could not believe it either.',
    ],
    on: (e, c) => e.type === 'ItemSold' && c.n('run:sold') >= 8,
  },
  {
    id: 'power_nap', name: 'Power Nap', desc: 'Rest in a safe room at full health.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Power Nap! You were at full health and you used the only rest in the room. On what? Vibes? Scrap box, you dozy prick.',
      'Power Nap! One rest per safe room, {crawler}, and you spent it on nothing. I watched you lie down. I watched you get up. Riveting.',
      'New achievement: Power Nap! Rested at full hit points. That bed is single-use and you just used it to feel a feeling.',
    ],
    on: (e) => e.type === 'Rested' && e.amount === 0,
  },
  {
    id: 'blind_date', name: 'Blind Date', desc: 'Put on something without knowing what it is.', tier: 'scrap',
    lines: [
      'New achievement! Blind Date! You put it on without knowing what it was. There is a workbench for that, {crawler}. It is free. It is right there.',
      'Blind Date! Unidentified gear, straight on the body. That is how you get cursed, or itchy, or both. Scrap box.',
      'New achievement: Blind Date! Wore the mystery item. Bold. Stupid. The two things my audience pays for.',
    ],
    on: (e) => e.type === 'ItemIdentified' && e.how === 'worn',
  },
  {
    id: 'buyer_beware', name: 'Buyer Beware', desc: 'Find out the hard way that something is flawed.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Buyer Beware! You put it on, and it was a dud. Recalled, dented, wrong. Like looking in a mirror, {crawler}. Stock box.',
      'Buyer Beware! There was something wrong with it and you found out with your own body. The workbench is crying.',
      'New achievement: Buyer Beware! Flawed goods, proudly worn. You can take it off. You cannot take back that I saw it.',
    ],
    on: (e) => e.type === 'ItemIdentified' && e.how === 'worn' && e.flawed,
  },
  {
    id: 'aftermarket', name: 'Aftermarket Parts', desc: 'Refit or tinker with gear at a workbench, 3 times.', tier: 'stock',
    lines: [
      'New achievement! Aftermarket Parts! Three jobs on the workbench. None of it is up to code, {crawler}. Neither are you.',
      'Aftermarket Parts! You have paid three times to mess with your own gear. The warranty was void when you picked it up, so go nuts.',
      'New achievement: Aftermarket Parts! Three modifications. If it explodes now that is between you and the workbench. Stock box.',
    ],
    on: (e, c) => (e.type === 'ItemRefitted' || e.type === 'ItemTinkered') && c.n('run:bench') >= 3,
  },
  {
    id: 'read_the_back', name: 'Read the Back', desc: 'Have a shop collect on The Fine Print.', tier: 'select', hidden: true,
    lines: [
      'New achievement! Read the Back! Free shopping, they said. Then the shop came and took something back. It is called The Fine Print, {crawler}. The clue was the whole name.',
      'Read the Back! Everything was free and then one thing was very, very not. Select box. The shop does not get to take that. I checked.',
      'New achievement: Read the Back! The Fine Print collected. Nothing is free. I thought you of all people would know what being owned feels like.',
    ],
    on: (e) => e.type === 'ItemRepossessed' && e.by === 'The Fine Print',
  },
  {
    id: 'standing_ovation', name: 'Standing Ovation', desc: 'Hit the Applause Sign with 5 or more things in earshot.', tier: 'select', hidden: true,
    lines: [
      'New achievement! Standing Ovation! Five or more of them, all looking right at you, and you lit the sign on purpose. The audience is on its feet. So is everything else.',
      'Standing Ovation! You wanted attention, {crawler}. You have all of it. Every bit. It has claws.',
      'New achievement: Standing Ovation! Biggest crowd of your career and every one of them wants to eat you. Select box. Good show.',
    ],
    on: (e) => e.type === 'SignatureTriggered' && e.sig === 'applause' && (e.count ?? 0) >= 5,
  },
  {
    id: 'chain_reaction', name: 'It Was Like That When I Got Here', desc: 'Have 3 things die in one blast or chain of explosions.', tier: 'prime', hidden: true,
    lines: [
      'New achievement! It Was Like That When I Got Here! Three dead in one go and you are standing there like you did not do it. You did it, {crawler}. Prime box.',
      'It Was Like That When I Got Here! One bang, then another, then another. Three corpses and a crawler pretending to check their nails.',
      'New achievement: It Was Like That When I Got Here! A three-death chain reaction. I am going to replay that at my own funeral.',
    ],
    on: (e, c) => e.type === 'MobKilled' && (e.via === 'burst' || e.via === 'item') && c.n('turn:blastKills') >= 3,
  },
  // ------------------------------------------------------------ the build
  {
    id: 'self_improvement', name: 'Self-Improvement', desc: 'Spend an attribute point.', tier: 'scrap',
    lines: [
      'New achievement! Self-Improvement! You made a number go up, {crawler}. That is the whole of personal growth. Books lie about the rest.',
      'Self-Improvement! One point, spent. You are now one better at something. The something is still attached to you, which limits it.',
      'New achievement: Self-Improvement! You invested in yourself. Worst stock on the market, but it is the only one you can afford. Scrap box.',
    ],
    on: (e, c) => e.type === 'AttrRaised' && c.mine(e.actorId),
  },
  {
    id: 'perk_of_the_job', name: 'Perk of the Job', desc: 'Pick a perk.', tier: 'stock',
    lines: [
      'New achievement! Perk of the Job! Three options, and you picked that one. Bold. Wrong, but bold. Stock box.',
      'Perk of the Job! The only perk of this job, {crawler}. There is no dental. There is barely a you.',
      'New achievement: Perk of the Job! A rule just bent in your favour. Enjoy it. The other rules have noticed and they are jealous.',
    ],
    on: (e, c) => e.type === 'PerkChosen' && c.mine(e.actorId),
  },
  {
    id: 'literate_allegedly', name: 'Literate, Allegedly', desc: 'Learn a spell from a tome.', tier: 'stock',
    lines: [
      'New achievement! Literate, Allegedly! {crawler} read a whole book. It had eleven pages and one of them was a warning. Stock box.',
      'Literate, Allegedly! You can do magic now. Badly. The book said "practise" and you skipped that page, I watched you.',
      'New achievement: Literate, Allegedly! A spell! In that head! It must be so lonely in there. Have a box.',
    ],
    on: (e, c) => e.type === 'AbilityLearned' && e.kind === 'spell' && e.source === 'tome' && c.mine(e.actorId),
  },
  {
    id: 'liberal_arts', name: 'Liberal Arts', desc: 'Know a spell from each of the four schools.', tier: 'prime',
    lines: [
      'New achievement! Liberal Arts! Fire, ice, spite and whatever the fuck Bodge is. A rounded education, {crawler}. No job at the end of it, as usual. Prime box.',
      'Liberal Arts! All four schools. You are now qualified to be mediocre at everything. Prime box, and my genuine surprise.',
      'New achievement: Liberal Arts! One of each. You did not specialise and you will pay for that, but not today. Today there is a box.',
    ],
    on: (e, c) =>
      e.type === 'AbilityLearned' &&
      e.kind === 'spell' &&
      new Set(c.leader.abilities.map((k) => abilityDef(k.id)?.school).filter(Boolean)).size >= 4,
  },
  {
    id: 'practice_makes_adequate', name: 'Practice Makes Adequate', desc: 'Get a spell to level 3.', tier: 'select',
    lines: [
      'New achievement! Practice Makes Adequate! You have cast that enough times that it has started to work properly. Select box.',
      'Practice Makes Adequate! Level 3. The spell does a new thing now. You did not read what. Go on, {crawler}, find out the fun way.',
      'New achievement: Practice Makes Adequate! Repetition! The audience hates it, the magic loves it. Nobody said this job was fair.',
    ],
    on: (e, c) => e.type === 'AbilityLevelUp' && e.level >= 3 && c.mine(e.actorId),
  },
  {
    id: 'hands_free', name: 'Hands Free', desc: 'Kill something with a spell.', tier: 'stock',
    lines: [
      'New achievement! Hands Free! You killed it without touching it, {crawler}. Hygienic. Cowardly, but hygienic.',
      'Hands Free! Dead by magic. It never even got to smell you. Luckiest thing on this floor. Stock box.',
      'New achievement: Hands Free! One corpse, no fingerprints. The wizards are going to be insufferable about this.',
    ],
    on: (e) => e.type === 'MobKilled' && e.byParty && abilityDef(e.via)?.kind === 'spell',
  },
  {
    id: 'batteries_not_included', name: 'Batteries Not Included', desc: 'Run a gadget until your Charge is gone.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Batteries Not Included! That was the last of your Charge, {crawler}. It is a paperweight now. A lovely one. Stock box.',
      'Batteries Not Included! Flat. Dead. Empty. And the gadget is out of power too.',
      'New achievement: Batteries Not Included! You ran it dry. There is a workbench somewhere that would love your money.',
    ],
    on: (e, c) => e.type === 'AbilityUsed' && e.kind === 'gadget' && c.leader.charge === 0 && c.leader.chargeMax > 0,
  },
  {
    id: 'technically', name: 'Technically', desc: 'Unlock a skill technique.', tier: 'stock',
    lines: [
      'New achievement! Technically! You have done one thing so many times that you got good at it. Technically. Stock box.',
      'Technically! A technique! It only took, what, a few dozen goes? Most things learn faster than that, {crawler}. Most moulds.',
      'New achievement: Technically! Skill level 5 and a new trick to go with it. The dog is old. The trick is new. Science is baffled.',
    ],
    on: (e, c) => e.type === 'SkillUp' && e.technique !== null && c.mine(e.actorId),
  },
  {
    id: 'ten_thousand_hours', name: 'Ten Thousand Hours', desc: 'Get any skill to level 10.', tier: 'prime',
    lines: [
      'New achievement! Ten Thousand Hours! Level 10. You are, and I cannot believe I am reading this off the card, an expert. Prime box.',
      'Ten Thousand Hours! Mastery, {crawler}! Of one thing! Everything else about you remains a fucking shambles, but that one thing: chef\'s kiss.',
      'New achievement: Ten Thousand Hours! It was more like forty minutes, but the dungeon grades on a curve. Prime box.',
    ],
    on: (e, c) => e.type === 'SkillUp' && e.level >= 10 && c.mine(e.actorId),
  },
  {
    id: 'jiggery_pokery', name: 'Jiggery-Pokery', desc: 'Pick a lock.', tier: 'stock',
    lines: [
      'New achievement! Jiggery-Pokery! There was a key for that, {crawler}. Somebody put it somewhere on purpose. You have hurt their feelings.',
      'Jiggery-Pokery! The lock gave up. Honestly, same. Stock box.',
      'New achievement: Jiggery-Pokery! No key, no problem, no respect for the level designer. I like it.',
    ],
    on: (e, c) => e.type === 'LockPicked' && e.success && c.mine(e.actorId),
  },
  {
    id: 'butterfingers', name: 'Butterfingers', desc: 'Fumble three locks in one run.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Butterfingers! Three fumbles. The lock is not even trying, {crawler}. It is a lock. It just sits there.',
      'Butterfingers! That is three times you have lost a fight with a door. The door is 3 and 0. The door has a fan page now.',
      'New achievement: Butterfingers! Forty-five seconds of your life spent poking a hole and getting nowhere. Tell me about it. Stock box.',
    ],
    on: (e, c) => e.type === 'LockPicked' && !e.success && c.n('run:lockFails') >= 3,
  },
  {
    id: 'handmade', name: 'Handmade', desc: 'Build something at a workbench.', tier: 'stock',
    lines: [
      'New achievement! Handmade! You built that yourself out of bits of dead things. Artisanal. People pay extra for that upstairs.',
      'Handmade! It is ugly and it probably works. That is two more nice things than I can say about you, {crawler}. Stock box.',
      'New achievement: Handmade! Scrap goes in, product comes out. You are a small, sad factory. The union will be in touch.',
    ],
    on: (e, c) => e.type === 'ItemCrafted' && c.mine(e.actorId),
  },
  {
    id: 'peer_review', name: 'Peer Review', desc: 'Discover a recipe by experimenting.', tier: 'select',
    lines: [
      'New achievement! Peer Review! You mashed scrap together until it did something, and wrote it down. That is science, {crawler}. That is literally all science is.',
      'Peer Review! A new recipe, discovered by fucking about. Your peers have reviewed it. Your peers are me. I give it a six.',
      'New achievement: Peer Review! The experiment worked! Do not ask what the control group was. It was your other hand. Select box.',
    ],
    on: (e) => e.type === 'RecipeLearned' && e.source === 'experiment',
  },
  {
    id: 'lab_accident', name: 'Lab Accident', desc: 'Have an experiment blow up in your face.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Lab Accident! No goggles, no gloves, no eyebrows. Stock box, {crawler}. Put some ice on that.',
      'Lab Accident! It went bang. In fairness, you did learn something. You learned what bang feels like.',
      'New achievement: Lab Accident! That is how you get superpowers, in stories. Here it is how you get a rash.',
    ],
    on: (e) => e.type === 'ExperimentDone' && e.hurt > 0,
  },
  {
    id: 'bits_and_bobs', name: 'Bits and Bobs', desc: 'Be carrying 60 scrap.', tier: 'select',
    lines: [
      'New achievement! Bits and Bobs! Sixty scrap. You rattle when you walk, {crawler}. Everything can hear you coming and it sounds like a cutlery drawer.',
      'Bits and Bobs! That is a lot of garbage for one person. Build something. Or do not, and die rich in washers. Select box.',
      'New achievement: Bits and Bobs! Sixty bits. Some bobs. There is a workbench crying out for all that.',
    ],
    on: (e, c) => (e.type === 'ScrapGained' || e.type === 'ItemDismantled') && c.s.party.scrap >= 60,
  },
  {
    id: 'new_look', name: 'New Look, Same Great Taste', desc: 'Go through the Rebrand.', tier: 'select',
    lines: [
      'New achievement! New Look, Same Great Taste! {crawler} has been rebuilt from the ground up. The focus groups are cautiously not sick.',
      'New Look, Same Great Taste! New body, new job, same face you make when you are about to die. Select box.',
      'New achievement: New Look, Same Great Taste! The Rebrand is complete. Merchandise of the old you is now half price. Nobody is buying that either.',
    ],
    on: (e) => e.type === 'ClassChosen',
  },
  {
    id: 'focus_group_of_one', name: 'Focus Group of One', desc: 'Take a wildcard at the Rebrand.', tier: 'prime', hidden: true,
    lines: [
      'New achievement! Focus Group of One! Marketing put that option in as a joke, {crawler}. You picked the joke. You ARE the joke. Prime box.',
      'Focus Group of One! Every number we have said not to offer you that, and you took it anyway. The data team is weeping. I am delighted.',
      'New achievement: Focus Group of One! The wildcard! Nobody picks the wildcard! Somebody get a camera on this idiot, this is going to be amazing.',
    ],
    on: (e) => (e.type === 'SpeciesChosen' || e.type === 'ClassChosen') && e.wildcard,
  },
  // ------------------------------------------------------------ bosses, elites and the floors' own rules (M6)
  {
    id: 'management_material', name: 'Management Material', desc: 'Kill a boss.', tier: 'select',
    lines: [
      'New achievement! Management Material! You killed somebody with a title, {crawler}. That makes it a restructuring. Select box.',
      'Management Material! There is a vacancy at the top of this district, and you made it with your hands. Have a Select box.',
      'New achievement: Management Material! The org chart has a hole in it the exact shape of a boot. Yours. Select box.',
    ],
    on: (e) => e.type === 'BossKilled',
  },
  {
    id: 'stairs_are_free', name: 'The Stairs Are Free Now', desc: 'Kill a floor boss.', tier: 'prime',
    lines: [
      'New achievement! The Stairs Are Free Now! It stood on them for years, {crawler}, and you moved it. Mostly sideways. Prime box.',
      'The Stairs Are Free Now! One floor boss, deceased. The stairs would like to thank you. The boss would not. Prime box.',
      'New achievement: The Stairs Are Free Now! You went through it instead of round it. I respect that, and I do not respect anything. Prime box.',
    ],
    on: (e) => e.type === 'BossKilled' && e.tier === 'floor',
  },
  {
    id: 'not_a_glove', name: 'Did Not Lay a Glove', desc: 'Kill a boss that never managed to hurt you.', tier: 'prime', hidden: true,
    lines: [
      'New achievement! Did Not Lay a Glove! A whole boss, and it never touched you. Its agent is on the phone, {crawler}. Crying. Prime box.',
      'Did Not Lay a Glove! It swung, it missed, it died. That is the entire biography. Prime box.',
      'New achievement: Did Not Lay a Glove! Not a scratch! I had a montage of your injuries ready and everything. Prime box, you selfish prick.',
    ],
    on: (e) => e.type === 'BossKilled' && e.flawless,
  },
  {
    id: 'cold_open', name: 'Cold Open', desc: 'Kill a boss inside three rounds.', tier: 'prime',
    lines: [
      'New achievement! Cold Open! The boss was dead before the title card finished. We had a whole fight scheduled, {crawler}. Prime box.',
      'Cold Open! Three rounds! The audience had not even sat down! Prime box, and an apology to the people still queueing for snacks.',
      'New achievement: Cold Open! Fast, ugly and over. Like everything else you do, but for once it worked. Prime box.',
    ],
    on: (e) => e.type === 'BossKilled' && e.rounds <= 3,
  },
  {
    id: 'hostile_takeover', name: 'Hostile Takeover', desc: 'Kill four bosses in one run.', tier: 'marquee',
    lines: [
      'New achievement! HOSTILE TAKEOVER! Four bosses, {crawler}. Four! There is nobody left to complain to. Marquee box!',
      'Hostile Takeover! You have killed more management than the last three recessions. MARQUEE box, you beautiful lunatic.',
      'New achievement: Hostile Takeover! Four of them. I am starting to worry about my own job. Marquee box. Please do not look at me like that.',
    ],
    on: (e, c) => e.type === 'BossKilled' && c.n('run:bosses') >= 4,
  },
  {
    id: 'second_act', name: 'Second Act Problems', desc: 'Push a floor boss into its second act.', tier: 'stock',
    lines: [
      'New achievement! Second Act Problems! You have made it angry, {crawler}. That was the easy half. Stock box, for the funeral.',
      'Second Act Problems! Half its hit points are gone and it has just remembered what it is for. Stock box.',
      'New achievement: Second Act Problems! This is the bit where the music changes. Have a Stock box. Hold it in front of your face.',
    ],
    on: (e) => e.type === 'BossPhase',
  },
  {
    id: 'brand_recognition', name: 'Brand Recognition', desc: 'Kill an elite.', tier: 'stock',
    lines: [
      'New achievement! Brand Recognition! That one had features, {crawler}. It had a ring round it and everything. Stock box.',
      'Brand Recognition! You killed the deluxe model. It came apart just like the cheap ones. Stock box.',
      'New achievement: Brand Recognition! An elite, dead. Somebody in props spent a whole weekend on that. Stock box.',
    ],
    on: (e) => e.type === 'MobKilled' && e.byParty && !!e.elite && !e.boss,
  },
  {
    id: 'premium_content', name: 'Premium Content', desc: 'Kill five elites in one run.', tier: 'select',
    lines: [
      'New achievement! Premium Content! Five elites, {crawler}. The premium subscribers are getting their money\'s worth for once. Select box.',
      'Premium Content! That is five of the expensive ones. Props has stopped speaking to me. Select box.',
      'New achievement: Premium Content! Five elites down. You are a one-idiot quality control department. Select box.',
    ],
    on: (e, c) => e.type === 'MobKilled' && e.byParty && !!e.elite && !e.boss && c.n('run:elites') >= 5,
  },
  {
    id: 'not_furniture', name: 'That Was Not Furniture', desc: 'Walk into an ambush.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! That Was Not Furniture! It was right there, {crawler}. It had teeth. You walked up to it like it owed you money. Scrap box.',
      'That Was Not Furniture! Lesson of the day: some of the scenery is hungry. Scrap box, for the stitches.',
      'New achievement: That Was Not Furniture! Ambushed! By an object! I am going to watch that again in slow motion. Scrap box.',
    ],
    on: (e) => e.type === 'AmbusherSprung' && !e.spotted,
  },
  {
    id: 'i_saw_that', name: 'I Saw That', desc: 'Spot something lying in wait before it pounces.', tier: 'stock',
    lines: [
      'New achievement! I Saw That! {crawler} crept up on the thing that was creeping up on {crawler}. There is a word for that. It is not a nice word. Stock box.',
      'I Saw That! Sneaking pays, apparently. The ambusher has been ambushed and is very embarrassed. Stock box.',
      'New achievement: I Saw That! You spotted it first. I honestly did not think your eyes worked. Stock box.',
    ],
    on: (e) => e.type === 'AmbusherSprung' && e.spotted,
  },
  {
    id: 'now_serving', name: 'Now Serving', desc: 'Take a number.', tier: 'scrap',
    lines: [
      'New achievement! Now Serving! {crawler} has joined a queue, of its own free will, in a death maze. Scrap box.',
      'Now Serving! You took a ticket. Somewhere a clerk felt a strange warmth and did not know why. Scrap box.',
      'New achievement: Now Serving! Forty seconds of being nobody\'s problem. Most people would kill for that. You will kill straight after. Scrap box.',
    ],
    on: (e) => e.type === 'ThemeEvent' && e.what === 'ticketTaken',
  },
  {
    id: 'queue_jumper', name: 'Queue Jumper', desc: 'Void your own ticket by hitting something.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Queue Jumper! You had a ticket, {crawler}. You had peace. You punched it away. Stock box.',
      'Queue Jumper! There is a system, and you hit it. In the face. While holding a number. Stock box.',
      'New achievement: Queue Jumper! Nobody likes a queue jumper. Fortunately nobody liked you already. Stock box.',
    ],
    on: (e) => e.type === 'ThemeEvent' && e.what === 'ticketVoid',
  },
  {
    id: 'controlled_burn', name: 'Controlled Burn', desc: 'Set the undergrowth alight.', tier: 'stock',
    lines: [
      'New achievement! Controlled Burn! It is not controlled, {crawler}. It has never been controlled. Stock box. Run.',
      'Controlled Burn! You set fire to a garden while standing in the garden. Bold. Stock box.',
      'New achievement: Controlled Burn! The Overgrowth took nine hundred years to grow and you have fixed that in one afternoon. Stock box.',
    ],
    on: (e) => e.type === 'ThemeEvent' && e.what === 'fireStarted',
  },
  {
    id: 'pressure_cooker', name: 'Pressure Cooker', desc: 'Scald two things with one valve.', tier: 'select',
    lines: [
      'New achievement! Pressure Cooker! Two of them in one blast, {crawler}. Steamed. Like vegetables. Angry vegetables. Select box.',
      'Pressure Cooker! One valve, two victims. That is the first efficient thing you have done all night. Select box.',
      'New achievement: Pressure Cooker! You read the arrow, you lined them up, you turned the wheel. I am filing that under "thought". Select box.',
    ],
    on: (e) => e.type === 'ThemeEvent' && e.what === 'valveVented' && (e.count ?? 0) >= 2,
  },
  {
    id: 'relief_valve', name: 'Health and Safety', desc: 'Vent five valves in one run.', tier: 'stock',
    lines: [
      'New achievement! Health and Safety! Five valves vented, {crawler}. You are the only one in this cathedral doing any maintenance. Stock box.',
      'Health and Safety! Five! The boilers have never been safer and the congregation has never been more cooked. Stock box.',
      'New achievement: Health and Safety! You have been turning those like a man with a clipboard. Stock box. Sign here.',
    ],
    on: (e, c) => e.type === 'ThemeEvent' && e.what === 'valveVented' && c.n('run:vents') >= 5,
  },
  {
    id: 'neighbourhood_watch', name: 'Neighbourhood Watch', desc: 'Break a house rule.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Neighbourhood Watch! They were watching, {crawler}. They are always watching. Now they are running. Scrap box.',
      'Neighbourhood Watch! One rule. On a sign. In capital letters. Scrap box, and my sincere thanks.',
      'New achievement: Neighbourhood Watch! You have lowered property values just by behaving like yourself. Scrap box.',
    ],
    on: (e) => e.type === 'ThemeEvent' && e.what === 'ruleBroken',
  },
  {
    id: 'model_resident', name: 'Model Resident', desc: 'Leave a Foreclosure Row floor without breaking its house rule.', tier: 'select',
    lines: [
      'New achievement! Model Resident! A whole street, {crawler}, and not one complaint. They are putting you forward for the committee. Select box.',
      'Model Resident! You kept to the rule. All that murder, and not a single by-law broken. Select box.',
      'New achievement: Model Resident! Spotless. The neighbours will remember you fondly, the ones you left. Select box.',
    ],
    on: (e, c) => e.type === 'FloorCleared' && c.s.floor.themeId === 'foreclosure' && c.n('floor:breaches') === 0,
  },
  {
    id: 'high_and_dry', name: 'Tide Tables', desc: 'Be somewhere else when the tide washes something out.', tier: 'stock',
    lines: [
      'New achievement! Tide Tables! The sea did your job for you, {crawler}. It is better at it. Stock box.',
      'Tide Tables! Something was standing on the sand at the wrong moment, and for once it was not you. Stock box.',
      'New achievement: Tide Tables! Washed out! You read a timetable. In this economy. Stock box.',
    ],
    on: (e) => e.type === 'ThemeEvent' && e.what === 'sweptAway' && e.tone !== 'hurt',
  },
  {
    id: 'magic_hour', name: 'Magic Hour', desc: 'Kill three things under the stage lights on one floor.', tier: 'select',
    lines: [
      'New achievement! Magic Hour! Three kills, all in the light, {crawler}. Every one of them is in the trailer. Select box.',
      'Magic Hour! You found your light and then you found three throats. That is show business. Select box.',
      'New achievement: Magic Hour! Three under the lamps. The lighting director wants to marry you. Select box.',
    ],
    on: (e, c) => e.type === 'MobKilled' && e.byParty && c.n('floor:litKills') >= 3,
  },
  {
    id: 'inheritance', name: 'Dead Man\'s Shoes', desc: 'Open an Estate Box.', tier: 'scrap',
    lines: [
      'New achievement! Dead Man\'s Shoes! Somebody died so you could have that, {crawler}. Somebody quite like you. Scrap box, to go with it.',
      'Dead Man\'s Shoes! You are wearing a corpse\'s luck. It did not work for them either. Scrap box.',
      'New achievement: Dead Man\'s Shoes! An inheritance! The only one you will ever get, and it smells of the last crawler. Scrap box.',
    ],
    on: (e) => e.type === 'BoxOpened' && e.box.source === 'estate',
  },
  // ------------------------------------------------------------ the other crawlers
  {
    id: 'networking', name: 'Networking', desc: 'Buy something from another crawler.', tier: 'scrap',
    lines: [
      'New achievement! Networking! You bought something out of a stranger\'s pockets in a murder basement. It is probably fine. Scrap box.',
      'Networking! Commerce between contestants, {crawler}. Heart-warming. They marked it up, by the way. They always mark it up.',
      'New achievement: Networking! You made a friend. A friend who sells. That is the only kind you can afford down here.',
    ],
    on: (e) => e.type === 'RivalDeal' && e.deal === 'buy',
  },
  {
    id: 'photo_finish', name: 'Photo Finish', desc: 'Win a bet with a racer: reach the stairwell first.', tier: 'stock',
    lines: [
      'New achievement! Photo Finish! You beat a professional runner down a hole. They are furious. The bookies are furious. I am delighted. Stock box.',
      'Photo Finish! First to the stairs, {crawler}, and paid double for it. Turns out you can move when there is money in it.',
      'New achievement: Photo Finish! You won the race. Do not get cocky. They were carrying an injury, and by injury I mean a hangover.',
    ],
    on: (e) => e.type === 'RaceWon',
  },
  {
    id: 'protection_racket', name: 'Protection Racket', desc: 'Pay another crawler to leave you alone.', tier: 'scrap',
    lines: [
      'New achievement! Protection Racket! You paid them not to kill you. That is not a deal, {crawler}, that is a subscription.',
      'Protection Racket! Money changed hands and nobody got stabbed. Very grown-up. Very boring. Scrap box, you coward.',
      'New achievement: Protection Racket! Paid up like a good little victim. They will be back next floor, and the price goes up.',
    ],
    on: (e) => e.type === 'RivalDeal' && e.deal === 'pay',
  },
  {
    id: 'colleague_down', name: 'Creative Differences', desc: 'Kill another crawler.', tier: 'stock',
    lines: [
      'New achievement! Creative Differences! You killed a colleague. Their followers are yours now. Well, some of them. The ones without taste. Stock box.',
      'Creative Differences! One fewer contestant, {crawler}. Their agent is on the phone already. Not crying. Renegotiating.',
      'New achievement: Creative Differences! You murdered a fellow crawler on live television and the ratings went UP. What a business. What a fucking business.',
    ],
    on: (e) => e.type === 'RivalKilled',
  },
  {
    id: 'unprovoked', name: 'Unprovoked', desc: 'Kill another crawler who had done nothing to you.', tier: 'stock', hidden: true,
    lines: [
      'New achievement! Unprovoked! They had done nothing, {crawler}. Nothing! They were just standing there. Word gets around, you know. Prices are going up.',
      'Unprovoked! Cold blood. No warning. No reason. The traders have all heard, and they have all added fifty percent.',
      'New achievement: Unprovoked! You killed somebody for the crime of being nearby. The audience loved it. Everybody else you meet will not.',
    ],
    on: (e) => e.type === 'RivalKilled' && e.wronged,
  },
  {
    id: 'downsizing', name: 'Downsizing', desc: 'Kill 3 other crawlers in one run.', tier: 'select',
    lines: [
      'New achievement! Downsizing! Three contestants dead by your hand. We only cast six! You are eating the show, {crawler}. Select box.',
      'Downsizing! That is the third. Casting has asked me to ask you, politely, to stop fucking doing that.',
      'New achievement: Downsizing! Three of your colleagues, gone. The season was meant to have a storyline. Now it just has you.',
    ],
    on: (e, c) => e.type === 'RivalKilled' && c.n('run:rivalKills') >= 3,
  },
  // ------------------------------------------------------------ the companion
  {
    id: 'finders_keepers', name: 'Finders Keepers', desc: 'Take on a stray.', tier: 'stock',
    lines: [
      'New achievement! Finders Keepers! You have a pet. The audience has a new favourite, and I will give you one guess which of you it is. Stock box.',
      'Finders Keepers! It followed you home, {crawler}, and home is a death maze. Congratulations to you both.',
      'New achievement: Finders Keepers! A stray no more. It has you now. God help it.',
    ],
    on: (e) => e.type === 'CompanionAdopted',
  },
  {
    id: 'accessorise', name: 'Accessorise', desc: 'Put a necklace on your companion.', tier: 'scrap',
    lines: [
      'New achievement! Accessorise! You put jewellery on an animal. It looks better on them than it ever did on you. Scrap box.',
      'Accessorise! A little something round the neck. Chat is screaming. Chat wants a hat next. There is no hat, chat.',
      'New achievement: Accessorise! Dressed up your pet, {crawler}. That is the most care I have seen you take over anything.',
    ],
    on: (e) => e.type === 'CompanionCollar' && e.item !== null,
  },
  {
    id: 'second_billing', name: 'Second Billing', desc: 'Have your companion\'s fan club send a box.', tier: 'stock',
    lines: [
      'New achievement! Second Billing! Your pet has its own fan club, and they have sent a box. Read the label, {crawler}. Your name is not on it.',
      'Second Billing! The pet gets fan mail now. Real mail. From real fans. You are the opening act in your own show.',
      'New achievement: Second Billing! Out-earned by your own sidekick. It happens to the best of us. It has also happened to you.',
    ],
    on: (e) => e.type === 'CompanionFans',
  },
  {
    id: 'star_of_the_show', name: 'Star of the Show', desc: 'Reach bond 3 with your companion.', tier: 'select',
    lines: [
      'New achievement! Star of the Show! Three boxes from the fan club. Your pet is a bigger name than you are, {crawler}. Select box. For the pet.',
      'Star of the Show! Bond three. It is tougher, it is meaner, and it has a merchandise deal. You have a box. Enjoy your box.',
      'New achievement: Star of the Show! The network would like to discuss a spin-off. You are not in it.',
    ],
    on: (e) => e.type === 'CompanionFans' && e.bond >= 3,
  },
  {
    id: 'bad_owner', name: 'Bad Owner', desc: 'Let your companion get knocked out.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Bad Owner! Your pet is out cold and it is your fault. Everybody saw. Everybody. Here is a Scrap box. I hope it is empty.',
      'Bad Owner! One job, {crawler}. One. Keep the small one alive. And look at it. Look at what you did.',
      'New achievement: Bad Owner! It took a beating that was meant for you. It will forgive you. I will not.',
    ],
    on: (e) => e.type === 'CompanionDown',
  },
  {
    id: 'not_a_pet_person', name: 'Not a Pet Person', desc: 'Reach floor 4 without taking on a stray.', tier: 'scrap', hidden: true,
    lines: [
      'New achievement! Not a Pet Person! Two floors of strays, and you walked past both. They looked right at you, {crawler}. You monster.',
      'Not a Pet Person! No pet. Still no pet. The audience keeps asking and I keep having to tell them you are just like this.',
      'New achievement: Not a Pet Person! Alone by choice. Scrap box. Nobody to share it with. Just how you like it, apparently.',
    ],
    on: (e, c) => e.type === 'FloorEntered' && e.depth >= 4 && !c.s.party.companion,
  },
];

const BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

export function achievementDef(id: string): AchievementDef | undefined {
  return BY_ID.get(id);
}
