/**
 * BARKER's line library (docs/PRD.md section 6). Lines are keyed by the kind of
 * moment they are for and by context tags; the director (systems/narrator.ts)
 * picks the most specific line it has not used yet this run.
 *
 * Slots in braces are filled in by the director: {crawler} {enemy} {item}
 * {count} {cause} {depth} {theme} {tier} {level} {credits} {lastCrawler}
 * {lastCause} {deaths} {viewers} {followers} {fan} {request} {sponsor}
 * {mutator} {vendor} {attack} {perk} {skill} {technique} {spell} {species}
 * {cls} {title}. A line is only used when every slot it has can be filled.
 *
 * All of it is original to The Crawl. Achievement announcements live with
 * the achievements, in content/achievements.ts.
 */

import { CLASSES } from './classes';
import { MORE_LINES } from './narratorLinesMore';
import { SPECIES } from './species';

export type NarratorMoment =
  | 'runStart'
  | 'floorEnter'
  | 'timerWarning'
  | 'liquidation'
  | 'death'
  | 'runComplete'
  | 'levelUp'
  | 'combatStart'
  | 'ambush'
  | 'kill'
  | 'fled'
  | 'sanctuary'
  | 'slamWarning'
  | 'slamHit'
  | 'lowHp'
  | 'bigHit'
  | 'miss'
  | 'reinforcements'
  | 'safeEnter'
  | 'safeLeave'
  | 'boxOpened'
  | 'itemFound'
  | 'equip'
  | 'lockedDoor'
  | 'idle'
  | 'boxesVoided'
  | 'signature'
  | 'selfBlast'
  | 'bagFull'
  | 'stairs'
  | 'spotted'
  | 'lootDrop'
  | 'rest'
  | 'shop'
  | 'shopBuy'
  | 'shopSell'
  | 'identify'
  | 'bench'
  | 'fanBox'
  | 'fanRequest'
  | 'requestDone'
  | 'requestFailed'
  | 'bored'
  | 'crowd'
  | 'intermission'
  | 'voteNudged'
  | 'mutator'
  | 'sponsorSigned'
  | 'sponsorLost'
  | 'sponsorBox'
  | 'repossessed'
  | 'perk'
  | 'technique'
  | 'spellLearned'
  | 'spellLevel'
  | 'gadget'
  | 'firstCast'
  | 'crafted'
  | 'recipe'
  | 'experimentFailed'
  | 'lockPicked'
  | 'rebrand'
  | 'species'
  | 'class'
  | 'bossReveal'
  | 'bossPhase'
  | 'bossKill'
  | 'elite'
  | 'eliteKill'
  | 'ambushed'
  | 'summoned'
  | 'themeRule'
  | 'estate'
  | 'rivalSpotted'
  | 'rivalStalking'
  | 'rivalTurned'
  | 'rivalKilled'
  | 'rivalDied'
  | 'rivalDescended'
  | 'raceWon'
  | 'strayFound'
  | 'petAdopted'
  | 'petDown'
  | 'petFans'
  | 'pollOpen'
  | 'pollGift'
  | 'pollNasty'
  | 'pollClock'
  | 'pollLeaned'
  | 'segFlashSale'
  | 'segBounty'
  | 'segSweeps'
  | 'segAirdrop'
  | 'segNight'
  | 'segWon'
  | 'segLost';

export interface NarratorLine {
  moment: NarratorMoment;
  /** Every tag must be present in the moment's context for the line to be used. */
  tags: string[];
  text: string;
}

const lines: NarratorLine[] = [];
function add(moment: NarratorMoment, tags: string[], ...texts: string[]): void {
  for (const text of texts) lines.push({ moment, tags, text });
}

// ------------------------------------------------------------------ the run

add('runStart', [],
  'Fresh print, fresh meat. Say hello to {crawler}, everybody. Do not get attached.',
  'Please welcome {crawler}, recently deceased and already a disappointment.',
  'And here comes {crawler}, straight off the printer and still warm. Somebody wipe that off.',
  'Live from the bottom of everything, it is The Crawl! Tonight\'s contestant: {crawler}. Tonight\'s forecast: organs.',
  'New crawler on the floor! {crawler}! No weapons, no clothes worth the name, no fucking clue. My favourite kind.',
  'We are rolling. {crawler} has just been printed and is already looking for the exit. That instinct will not help you, sweetheart.',
);
add('runStart', ['hasPast'],
  'Our last crawler, {lastCrawler}, is no longer with us. Cause: {lastCause}. Please welcome the replacement, {crawler}. Same model. Lower expectations.',
  '{lastCrawler} died of {lastCause}, and the mop is still wet. Never mind! Here is {crawler}. Try to last longer than the stain.',
  'In memory of {lastCrawler} ({lastCause}), we now present: {crawler}. The memorial is this sentence. It is over now.',
  'Previously on The Crawl: {lastCrawler}, {lastCause}, very funny, we all laughed. Tonight: {crawler}. Places, everyone.',
);
add('runStart', ['veteran'],
  'That is {deaths} dead crawlers now, for those keeping score at home. I am. Number {count} is called {crawler}. Hello, {crawler}. Goodbye, {crawler}.',
  '{deaths} of you so far. {deaths}! At this point the printer has more combat experience than you do. Welcome, {crawler}.',
);

add('floorEnter', [],
  'Welcome to floor {depth}: {theme}. Try not to die in the first thirty seconds. The last one did, and the ratings were dogshit.',
  'Floor {depth}, {theme}. The stairs are somewhere. I know where. I am not telling you, because fuck you, that is why.',
  'We are live on floor {depth}! {theme}! Look alive, meat. Or do not. Dead also tests well.',
  'Floor {depth}: {theme}. Clock is running. Somewhere on this floor is a safe room, and somewhere else is everything that wants you dead. Have fun telling them apart.',
  '{theme}. Floor {depth}. New floor, new smells, same idiot. Go on, {crawler}. The cameras are hungry.',
  'And we are back, on floor {depth}. Tonight\'s set: {theme}. Everything you see was built by the lowest bidder, and so were you.',
);
add('floorEnter', ['depth1'],
  'Floor one: {theme}. This is the easy one, {crawler}. If you die here I am legally allowed to laugh for a full minute.',
);
add('floorEnter', ['depth2'],
  'Floor two: {theme}. The training wheels are off. Things down here hit back, and some of them brought friends.',
);
add('floorEnter', ['depth3'],
  'Floor three: {theme}. Halfway down. This is where the ones who got lucky find out that is all it was.',
);
add('floorEnter', ['depth4'],
  'Floor four: {theme}. We spent real money on this one. Please die somewhere the cameras can see.',
);
add('floorEnter', ['depth5'],
  'Floor five: {theme}. The bottom, for now. Everything you have done so far was the warm-up, {crawler}. Smile.',
);
add('floorEnter', ['intake'], 'Floor {depth}: {theme}. Take a number, {crawler}. Your number is "next".');
add('floorEnter', ['overgrowth'], 'Floor {depth}: {theme}. Everything here is alive, hungry, and photosynthesising out of pure spite.');
add('floorEnter', ['backlot'], 'Floor {depth}: {theme}. Nothing on this set is real except the injuries.');
add('floorEnter', ['coldchain'], 'Floor {depth}: {theme}. It is four degrees in here, {crawler}, and that is the warmest thing about it.');
add('floorEnter', ['lowtide'], 'Floor {depth}: {theme}. Mind the smell. That is the sea. What is left of it.');
add('floorEnter', ['foreclosure'], 'Floor {depth}: {theme}. Lovely neighbourhood. Great schools. Everybody on this street wants you off their lawn and in the ground.');
add('floorEnter', ['boiler'], 'Floor {depth}: {theme}. Hot, loud and holy. Try not to touch anything that glows. So, do not touch anything.');

add('timerWarning', [],
  'Three minutes, crawler. Maybe stop sightseeing and find the goddamn stairs.',
  'Three minutes left. This floor is about to fold like a cheap lawn chair, and you are the ass sitting in it.',
  'Three minutes on the clock. That is a warning, {crawler}. I do not give many. I do not like giving this one.',
  'Three minutes! The audience is leaning forward. They can smell a collapse. Do not disappoint them. Actually, do. Run.',
  'Three minutes until this floor stops being a floor. If you know where the stairs are, now is good. If you do not, oh dear.',
);
add('liquidation', [],
  'Ninety seconds! Liquidation has begun. That rumbling is not your stomach, dipshit.',
  'Ninety seconds. Legal requires me to tell you to run. Marketing would rather you did not.',
  'Liquidation! Everything must go! The floor is coming apart from the edges in, and the stairs are the only thing staying. MOVE.',
  'Ninety seconds, {crawler}. The far end of the floor just fell into nothing. The rest is following it. So should you. To the stairs, I mean.',
  'And there goes the floor. Ninety seconds of it left, give or take a crawler. Red tiles are next. Do not stand on red tiles.',
);

add('death', [],
  'And that is a wrap on {crawler}. Cause of death: {cause}. Somebody hose down the set.',
  '{crawler} is dead. Cause: {cause}. Honestly, I am amazed they found the floor at all.',
  'Ladies, gentlemen and things: {crawler}, killed by {cause}. Legal says I have to pass their stuff to the next idiot. Legal can eat my entire ass.',
  'Dead! {crawler} is dead! {cause}! Roll the slow-motion. No, the other angle. The one with the face.',
  'That is the end of {crawler}. {cause} did it. I would say they will be missed, but I have already forgotten the name.',
  'Rest in pieces, {crawler}. Taken from us by {cause}, far too late.',
  'And {crawler} is off the show. Cause of death: {cause}. Cause of everything before that: being a fucking idiot.',
  'Flatline! {crawler}, by way of {cause}. Somebody warm up the printer. We go again.',
);
add('death', ['collapse'],
  '{crawler} went down with the floor. I told them. Three minutes, I said. Ninety seconds, I said. Nobody listens to the narrator.',
  'And the floor takes {crawler} with it. Out of time. They had a clock, a warning and legs, and still. Still!',
  'Timer: zero. Floor: gone. {crawler}: also gone. That is what the big numbers at the top of the screen were for, you absolute walnut.',
);
add('death', ['self'],
  '{crawler} has killed {crawler}. Cause: {cause}. I did not have to lift a finger. I do not have fingers, but still.',
  'Self-inflicted! {crawler}, dead by {cause}. Of all the things down here that wanted you dead, you got there first.',
);
add('death', ['status'],
  '{crawler} is dead: {cause}. Slowly. On camera. I could have watched that all day, and nearly did.',
  'And {crawler} finally drops. {cause}. There were items for that, you know. They were in your bag. I checked.',
);
add('death', ['boxes'],
  '{crawler} is dead. {cause}. They died holding {count} unopened boxes. {count}! Sealed forever. That is my favourite part.',
);

add('runComplete', [],
  'Floor {depth} cleared, and that is all the dungeon we have built. Congratulations, {crawler}: you survived a budget shortfall. To be continued.',
  'That is the last floor, {crawler}. You did it. The audience is on its feet, the sponsors are confused, and I have nothing left to throw at you. Yet.',
  'End of the season! {crawler} walks out the bottom of the dungeon alive. I am told this was not supposed to be possible. Someone is getting fired. To be continued.',
);

add('levelUp', [],
  'Level {level}. You are now marginally less likely to die of a stiff breeze.',
  'Level {level}! The viewers at home are told this matters. It mostly does not.',
  'Ding. Level {level}. More hit points to lose, {crawler}. Hits a little harder, too. Do not let it go to your head. Something else is going there.',
  'Level {level}! You grew as a person. Specifically, you grew ten hit points. That is all the growth there is down here.',
  'That is level {level}. Experience: the thing you get right after you needed it.',
  'Level {level}, {crawler}. Every monster you kill makes you stronger. Every monster knows it. Awkward for everybody.',
);

// ------------------------------------------------------------------ fighting

add('combatStart', [],
  'Oh good, {enemy} has seen you. Smile, {crawler}, this is the part people actually tune in for.',
  '{enemy} wants a word. The word is "ow". Clock is stopped, cameras are not.',
  'Contact! {enemy}! Places, everybody. Somebody is about to get hurt and I have a strong feeling about who.',
  'And {enemy} has noticed the idiot. Fight! The floor clock holds its breath. Nobody else does.',
  'Here we go. {enemy}. Remember, {crawler}: unspent action points turn into guard. Or just swing wildly. See if I care.',
  '{enemy} is coming for you. I would say good luck, but I have seen you fight.',
  'We have a fight! {enemy} versus {crawler}. The betting is open and it is not kind.',
  'Spotted. {enemy} is on you now. You could have sneaked, {crawler}. There is a whole button for it.',
);
add('combatStart', ['unarmed'],
  'Contact! {enemy} versus a naked idiot with no weapons. I know where my money is.',
  '{enemy} has found you, and you are still fighting with your bare hands. Bold. Stupid, but bold.',
);
add('combatStart', ['crowd'],
  '{enemy}. That is {count} of them and one of you. I like those numbers. You should not.',
  'Oh, this is a party. {count} hostiles, one crawler. Somebody count the pieces afterwards.',
  '{count} of them, {crawler}. {count}. Maybe think about cover. Maybe think about anything, for once.',
);
add('ambush', [],
  'A sucker punch on {enemy}. Cheap. Dirty. The audience fucking loves it.',
  '{crawler} jumps {enemy} from behind. No honour whatsoever. You will go far.',
  'Surprise! {enemy} loses the whole first round. Use it, {crawler}. You do not get many gifts down here.',
  'And {crawler} strikes first. {enemy} did not even get to finish its thought. It was not a good thought, but still.',
  'Ambush! That is how you do it. Hit them while they are looking the other way. Just like I do with your contract.',
  'The jump is on. {enemy} is flat-footed for a round. If you cannot win from here, {crawler}, I cannot help you. I was not going to anyway.',
);
add('kill', [],
  'And {enemy} is paste. Somebody get a mop.',
  '{enemy}, deceased. It had a family, probably. Do not think about it.',
  'That is {enemy} off my payroll. Do you know what those cost to print?',
  '{enemy} is down and it is not getting up. Next!',
  'Dead. {enemy}. Very dead. You can stop hitting it, {crawler}. No? Okay.',
  'And {enemy} leaves the show. No box for it. No funeral either.',
  'Scratch one. {enemy} goes in the bin with the others.',
  'That is {enemy} finished. Efficient. Ugly, but efficient.',
  '{enemy} has been cancelled. Mid-season. No reruns.',
  'Splat. {enemy}. The cleaners are going to want hazard pay for this floor.',
);
add('kill', ['punch'],
  '{crawler} beats {enemy} to death with their bare fucking hands. Classy.',
  'Punched to death. {enemy} died the way it lived: being hit by an idiot.',
  'Fists! Still with the fists! {enemy} is dead and your knuckles look like dropped fruit.',
);
add('kill', ['bruiser'],
  'The big one is down! {enemy} hits the floor and the floor complains. Good kill, {crawler}. I said it. Do not make it weird.',
  '{enemy}, dead. That was the expensive one. Accounting is going to scream.',
  'Timber! {enemy} drops. Three times your size and you still took it apart. The audience is making a noise I have not heard before.',
);
add('kill', ['ranged'],
  'Killed from across the room. {enemy} never got near you. Coward\'s work, {crawler}. Smart coward\'s work.',
  'And {enemy} drops at range. No mess on you at all. Where is the fun in that?',
);
add('kill', ['burning'],
  '{enemy} has burned to death. Smells like a barbecue at a landfill.',
);
add('kill', ['lastOne'],
  'And that is the last of them. {enemy} goes down and the room goes quiet. Clock is back on, by the way.',
  '{enemy} was the last one standing. Was. Loot the bodies, {crawler}, the meter is running.',
);
add('fled', [],
  'And {crawler} runs away. Bravely. Like a little bitch. The clock is back on, by the way.',
  'They have lost you. Congratulations on your successful cowardice. Clock is running again.',
  '{crawler} has left the fight. The fight is very confused. The fight will remember this.',
  'Gone! Outrun, outfoxed or just out of sight. Either way you are still alive and they are still angry.',
  'A tactical withdrawal. That is what we will call it in the highlights. In the booth we are calling it something else.',
);
add('sanctuary', [],
  'Into the safe room! And they just... stop at the door. Rules are rules. I hate that rule.',
  '{crawler} dives into the safe room mid-fight. Sanctuary! They will be right outside when you come out, you know.',
  'Safe. For now. Nothing hostile comes in here, {crawler}. Everything hostile waits outside. Enjoy your stay.',
);
add('slamWarning', [],
  'See those glowing tiles, {crawler}? That is what we in the business call a hint.',
  '{enemy} is winding up something big. The floor is literally lit up to tell you where. Move your ass.',
  'Big swing coming from {enemy}. Marked tiles, next turn. If one of its friends is standing there too, that is just good television.',
  'A telegraph! {enemy} is telling you exactly where it will hit. I asked them not to do that. Union thing.',
);
add('slamHit', [],
  'Flattened! It showed you where, {crawler}. It lit the floor up. And there you stood.',
  'That one was announced. A whole turn ahead. And you ate all of it. Beautiful.',
  'Oof. Right on the glowing tile. You are either very brave or you cannot see colours.',
);
add('lowHp', [],
  'You are very nearly dead, {crawler}. I am not complaining. I am just letting you know the cameras have all swung round.',
  'That is a lot of your blood on the outside. If you have a stim patch, now. If you do not, well. It has been fun.',
  'Low health! The audience can hear your heartbeat. So can everything else on this floor.',
  'One more good hit, {crawler}. One. The editors are already cutting the tribute. It is short.',
  'You look like shit. Medically. Number keys, {crawler}. The healing is on the number keys.',
);
add('bigHit', [],
  'OH. That one hurt from here. {enemy} just took a serious piece out of you.',
  'Big hit! {count} damage in one go. You felt that in your ancestors.',
  'Ooh, {count}. That is a number you want to see on them, not on you.',
  'And {enemy} absolutely launches one into {crawler}. {count} damage. Walk it off. Crawl it off.',
);
add('miss', [],
  'Missed. It was right there, {crawler}. It was the size of a door.',
  'A swing and a miss. The air is fine, thank you for checking.',
  'Whiff. I have seen better aim from a sprinkler.',
  'You missed. Do not look at me, the percentage was on the screen.',
  'Nothing. Not even close. {enemy} looks embarrassed for you.',
);
add('reinforcements', [],
  'Fights are loud, {crawler}. Loud brings company. Say hello to {enemy}.',
  'And here come the neighbours to see what the noise is. Joining the fight: {enemy}.',
  'More of them! {enemy} heard the racket. You could try fighting quietly. Nobody ever has.',
  'Company! {enemy}. The turn order just got longer and your odds just got shorter.',
);
add('selfBlast', [],
  'You were standing in that, {crawler}. You threw it, and then you stood in it.',
  'And {crawler} catches their own blast. The throw was fine. It was the being there that went wrong.',
  'Own goal! {count} damage to yourself. I could not have asked for more. I did not even ask.',
);
add('spotted', [],
  'There. {enemy}. It has not seen you yet. You could sneak. You could jump it. You could stand there gawping, which is what you are doing.',
  'Movement up ahead: {enemy}. Hover over it, {crawler}. Read the numbers. Then make a bad decision anyway.',
  'Something new for you: {enemy}. Ugly, is it not? We have a whole department for that.',
);

// ------------------------------------------------------------------ places and things

add('safeEnter', [],
  'A safe room. The clock stops, the monsters stay out, and your boxes will open. It is the nicest thing in this dungeon and I voted against it.',
  'Safe room! Sit down, {crawler}. Open your boxes. Have a little cry. Nothing can get you in here. I checked. Twice. Sadly.',
  'You found the safe room. Clock is held. Take your time. The viewers hate these bits, so I will be selling ad space while you sort your bag.',
  'In you go. Safe room. Nobody dies in here. It is in the contract. Page nine hundred and something.',
  'Ah, the safe room. Boxes open here and only here. Press B, {crawler}. Let us see what your suffering was worth.',
);
add('safeEnter', ['boxes'],
  'Safe room, and you are carrying {count} unopened boxes. Press B. Go on. I want to see your face.',
  'Finally, a safe room. You have {count} boxes burning a hole in your bag. Open them before something opens you.',
);
add('safeLeave', [],
  'And out of the safe room goes {crawler}. Clock is running again. Everything missed you.',
  'Break is over. Back to work. The floor has been waiting very patiently to kill you.',
  'Leaving so soon? The clock just started again, and so did everything with teeth.',
);
add('boxOpened', [],
  'Box open! Inside: {item}. You earned it for "{box}". You are welcome.',
  'And in the {tier} box: {item}. Do not say I never give you anything.',
  'Let us see... {item}. For "{box}". It is yours now. So are its problems.',
  'Crack it open! {item}. Could be worse, {crawler}. Has been worse.',
  'One {tier} box, contents as follows: {item}. Sign here. And here. And initial here.',
);
add('boxOpened', ['scrap'],
  'And inside your Scrap box... scrap! Holy shit, the system works.',
  'A Scrap box. You open it with such hope. Every time. It is {item}, {crawler}. It is always something like {item}.',
  'Scrap box: {item}. It is called "Scrap" on the front. I do not know what you were expecting.',
);
add('boxOpened', ['signature'],
  'Oh. Oh, now that is a good one. {item}. That thing bends the rules, {crawler}. Read the small print. Then ignore it, like everyone does.',
  '{item}! A signature piece! It does something lovely and something terrible. I will let you find out which is bigger.',
  'Well, well. {item}. The legal department begged me not to put those in boxes. So I put them in boxes.',
  'Jackpot, sort of. {item}. Every one of those comes with a catch. This one\'s catch is a beauty.',
);
add('boxOpened', ['good'],
  'A {tier} box! Now we are talking. {item}. Somebody up here must like you. It is not me.',
  'That is a proper box, {crawler}. {item}. Try not to die before you get to use any of it.',
  '{tier}! The good stuff. {item}. The audience actually gasped. They never gasp for you.',
);
add('itemFound', [],
  'Ooh, {item}. Finders keepers. The previous owner is in no position to argue.',
  'You found {item}. On the floor. Where all the best things are.',
  'Picked up: {item}. Press I and put it on, {crawler}. Or carry it around like a souvenir. Your call.',
  'There you go, {item}. It is not stealing if everyone who owned it is dead.',
  '{item}! Look at you, accumulating wealth. In a hole. On a timer.',
);
add('itemFound', ['signature'],
  'Hold on. Is that... {item}? Just lying there? Somebody in set dressing is getting fired. Take it, {crawler}. Quickly.',
  '{item}. That is a rule-bender, {crawler}. Read what it does before you put it on. Or do not. That is funnier.',
);
add('lootDrop', [],
  'It dropped something. {item}. Go on, loot the corpse. We are all thinking it.',
  'Ooh, a little parting gift: {item}. Death comes with door prizes down here.',
  'Something fell out of that one. {item}. Do not ask where it was keeping it.',
);
add('equip', [],
  '{item}, equipped. You look ridiculous. Stronger, but ridiculous.',
  'On it goes. {item}. A little less naked, a little more dangerous. Still mostly naked.',
  'Wearing {item} now, are we? Bold. I will let wardrobe know you are doing their job for them.',
  '{item}. It suits you, {crawler}. In that it is second-hand and slightly broken.',
);
add('equip', ['bound'],
  'And the {item} is on. For good. For ever. You did read that part? No? Oh, {crawler}. Oh, sweetheart.',
  '{item}, equipped, permanently. No refunds, no returns, no taking it off. I love this item so much.',
);
add('lockedDoor', [],
  'Locked. You need the key with the same shape on it. It is on this floor somewhere. Probably somewhere awful.',
  'That door is locked, {crawler}. Pushing harder will not help. I enjoy watching you try, though.',
  'Locked. The good stuff is always behind the locked door. So is the bad stuff. That is what makes it fun.',
  'A locked door! Find the key, or do not. The vault behind it will still be full when the floor falls in.',
);
add('idle', [],
  'Take your time. No, really. Eleven trillion viewers love watching a dumbass read tooltips.',
  'Still standing there, {crawler}. The clock is not. Just so we are clear on who is doing what.',
  'Are you lost? You look lost. The stairs are not in your inventory. I checked.',
  'Hello? {crawler}? We are live. You are meant to be doing something. Anything. Fall over, I do not care.',
  'This is the part of the show where you do nothing and I talk to fill the silence. I get paid by the word. Please, carry on.',
);
add('boxesVoided', [],
  'And there go {count} unopened boxes. Voided. Gone. For a staircase! Was it worth it? It was not worth it.',
  'Pocket Stairwell deployed! {count} boxes voided. I told you about the small print. I told everyone. It is the whole joke.',
  '{count} boxes, straight in the furnace. You will never know what was in them. I know. One of them was really good.',
);
add('bagFull', [],
  'Your bag is full, {crawler}. Full of crap. Drop some crap.',
  'No room! You are carrying too much and using too little. Story of your life.',
  'Bag is full. Press I, pick something you were never going to use, and let it go. It is called growth.',
);
add('stairs', [],
  'There are the stairs. You could leave right now. Or you could go back for all the things you missed. Greed is good television.',
  'Stairwell! Press Enter and this floor is somebody else\'s problem. No rush. The clock is doing the rushing.',
  'You found a way down, {crawler}. I am not saying take it. I am not saying do not. I am saying the floor has a time limit and you have boxes.',
  'Stairs. Good. Now you know where to run when it all goes to shit.',
);
add('signature', ['understudy'],
  'WAIT. No. That was the kill! That was {crawler}\'s death, I had it! And the mask just... handed it to a mob. Unbelievable. Roll it back. I want to see that again.',
);
add('signature', ['collapse_insurance'],
  'The floor is gone and {crawler} is... on the next one. Alive. Naked. The insurance paid out. I did not think they ever paid out.',
);
add('signature', ['golden_parachute'],
  'And the Golden Parachute opens! {crawler} lives, on one hit point and zero credits. That is the most expensive single hit point in the history of this show.',
);

// ------------------------------------------------------------------ safe-room services

add('rest', [],
  'And {crawler} has a little lie down. {count} hit points back. I have cut to an advert. Nobody wants to watch you dribble.',
  'Rest taken. That is the only one this room has, {crawler}, so I hope you enjoyed it. I did not. It was like watching meat defrost.',
  'Look at that. Good as new. Well. Good as you were, which was never good.',
  'Sleep tight! {count} hit points restored. The bed is now ruined, and I do not just mean for you.',
  'A full rest. You are welcome. We put that bed there so you could survive long enough to die somewhere better lit.',
);
add('rest', ['full'],
  'You were fine! You were completely fine and you used the bed anyway! That is one rest per room, {crawler}. You spent it on a mood.',
  'Zero hit points restored. Zero. You just had a nap on live television for no medical reason at all.',
);
add('shop', [],
  'And here is the shop. That is {vendor}. Be nice. Or do not, the prices are the same.',
  'Welcome to retail, {crawler}. {vendor} will be robbing you today. The stock does not refresh, so what you see is what there is.',
  'Shopping segment! My favourite. Nothing says "doomed" like a crawler counting coins. Say hello to {vendor}.',
  'That is {vendor}. Everything on those shelves fell off a previous contestant. Some of it has been wiped.',
);
add('shopBuy', [],
  'Sold! One {item}, {credits} credits. {vendor} is thrilled. You have been had.',
  '{credits} credits for {item}. I have seen people pay less for a kidney. I have seen you pay less for a kidney.',
  'A purchase! The economy lives. {crawler} now owns {item} and slightly less of a future.',
  'You bought {item}. Bold. I would have bought the healing, but I am not the one bleeding.',
  '{credits} credits, gone. Do not look at me, {crawler}. I do not do refunds. Nobody down here does refunds.',
);
add('shopBuy', ['free'],
  'Free! {item}, for nothing, thanks to that ring. Absolutely nothing. No catch at all. I am told to stop laughing.',
  'Zero credits for {item}. {vendor} is smiling. Have you ever seen {vendor} smile? No. Think about that.',
  'Another freebie. Keep going, {crawler}. Clear the shelves. I have read the back of that ring and I cannot wait.',
);
add('shopSell', [],
  'Sold your {item} for {credits} credits. It was worth four times that. {vendor} knows. You know. We all know.',
  '{credits} credits for {item}. That is the sound of a crawler getting mugged politely.',
  'And the {item} goes over the counter. Somebody died holding that, {crawler}. Somebody else will too. Circle of life.',
  'You hauled that thing across a whole floor for {credits} credits. I am not laughing. I am. I am laughing.',
);
add('identify', ['workbench'],
  'It is {item}. See? That is all it takes. A workbench and thirty seconds of not being a moron.',
  'Identified: {item}. Mystery solved. It was never much of a mystery, {crawler}, but you looked so proud.',
  'The workbench says: {item}. The workbench is never wrong. The workbench is the smartest thing in that room.',
);
add('identify', ['worn'],
  'You just put it on?! You did not even... fine. It is {item}. You got lucky. That is the only way you get anything.',
  'Straight on the body, no questions asked. It is {item}, since you clearly were not going to ask.',
  'And {crawler} finds out what it is the stupid way. {item}. There was a workbench, you know. It is free.',
);
add('identify', ['flawed'],
  'Oh, that one is fucked. {item}. There is something wrong with it, {crawler}, and now there is something wrong with you.',
  '{item}. Flawed. Dented, recalled, wrong. Somebody threw that away for a reason and you picked it up off the floor.',
  'There it is. {item}. I could have told you it was a dud. I knew. I always know. I just like watching.',
);
add('identify', ['signature'],
  'Wait. Hang on. That is {item}. That is a real one, {crawler}. That thing bends a rule. Read the card. READ THE CARD.',
  'Oh, hello. {item}. You have been carrying that around like it was a spare sock. That is the good stuff, you lucky idiot.',
);
add('bench', [],
  '{credits} credits on the workbench, and the {item} comes out different. Better? We will find out when something bites you.',
  'A little workbench magic on the {item}. None of that is under warranty, {crawler}. Nothing down here ever was.',
  'Sparks, swearing, {credits} credits, and one modified {item}. That is the most skilled thing I have seen you do.',
  'You paid {credits} credits to hit your own gear with a hammer. And it worked. I hate that it worked.',
);

// ------------------------------------------------------------------ the audience

add('fanBox', [],
  'Fan Box! {followers} followers and one of them has sent you a present. I have not opened it. It is ticking a bit. Probably fine.',
  'You have got mail, {crawler}! A Fan Box! Somebody out there in the dark loves you. Statistically, that somebody is a pervert.',
  'A Fan Box for {crawler}! {followers} followers. One of them had money, a stamp and extremely poor judgement.',
  'The fans have sent a box. A {tier} one. They are fickle little shits, so enjoy it before they find a prettier corpse.',
  'Fan Box incoming! Could be gear. Could be glitter. One of them once posted a crawler its own ear. Open it in a safe room.',
  '{followers} followers! That is a milestone, and milestones get a box. Do not thank me. I voted against it.',
);
add('fanRequest', [],
  'A request from the audience! {fan} writes: "{request}" Do it on this floor and there is a box in it. Ignore them and they will remember.',
  'Fan mail! {fan} says: "{request}" I do not make the rules. They make the rules. I just read them out and watch you squirm.',
  'This just in from {fan}: "{request}" That is what the people want, {crawler}. The people are sick. Give them what they want.',
  '{fan} has a request: "{request}" This floor only. There is a Fan Box riding on it, and their undying love, for about a minute.',
  'We have a viewer on the line. {fan}, you are on the air. "{request}" Thank you, {fan}. Seek help.',
  'Request time! "{request}" That comes from {fan}, who has been watching for nine hours straight and has not blinked.',
);
add('requestDone', [],
  'And that is the request! {fan} got exactly what they asked for. Somewhere, a very strange person is very happy. Fan Box!',
  'Request honoured! {fan} is losing their mind in the chat. All capitals. Several words I had to look up. Here is your box.',
  'You actually did it. "{request}" Done. {fan} says they love you. {fan} also says some other things, which I will not be reading.',
  '{fan} asked, {crawler} delivered. That is how you build an audience. Dance, monkey. Good monkey. Box.',
  'That one was for {fan}! The viewers are pouring in. Turns out doing what you are told is very good television.',
);
add('requestFailed', [],
  '{fan} asked for one thing. One. And you left the floor without doing it. They have unfollowed. They told their friends. The friends were bots, but still.',
  'The request from {fan} just expired. Unfulfilled. Like {fan}. Like all of us, really.',
  'No box for you. {fan} wanted "{request}" and got nothing. I have seen their reply. It is mostly the word "fraud".',
  'You ignored {fan}. Brave. Fans forgive a lot, {crawler}, but not being ignored. That is what their parents did.',
);
add('bored', ['idle'],
  'You are losing them, {crawler}. {viewers} viewers and falling. Every second you stand there, somebody goes to make a sandwich and does not come back.',
  'Dead air! The audience is leaving! Do something! Hit something! Hit yourself, I do not care, just MOVE.',
  'The viewer count is going down. I can watch it happen. It looks like your life expectancy.',
  'They are switching over, {crawler}. To the cooking channel. On this network that is the same show with better seasoning.',
);
add('bored', ['safe'],
  'You have been in that safe room a long time. The audience has noticed. Nobody ever tuned in to watch a coward sit on a cot.',
  'Still in there? {viewers} viewers and dropping. The clock stops in a safe room. The ratings do not.',
  'Hiding is not content, {crawler}. Get out there. The safe room is for patching up, not for moving in.',
  'The viewers are draining out of that safe room like blood out of... well. Like blood out of you, shortly. Out you come.',
);
add('bored', ['stale'],
  'The {attack}. Again. And again. The audience has seen it, {crawler}. They get it. Do something else before they find another channel.',
  'Another kill with the {attack}. Fewer viewers every time. You have one move and they are sick of it.',
  'Yes, the {attack}, very good, we have all seen the {attack}. Mix it up! Throw something! Punch something! Set fire to yourself!',
  'You know what killed more shows than cancellation? Repetition. The {attack} is getting old, {crawler}.',
  'Kill number whatever with the {attack}. The chat is just the word "again" now. Hundreds of them. Again. Again. Again.',
);
add('crowd', ['up'],
  '{count} new viewers just piled in! {viewers} watching now. They heard something was dying, and they came running.',
  'The numbers! Look at the fucking numbers! {viewers} viewers! Whatever that was, {crawler}, do it again, but wetter.',
  'There they come. {count} more of them. That is what happens when you actually put on a show.',
  'Up to {viewers} viewers. I would like to thank violence, for always being there for me.',
);
add('crowd', ['down'],
  'And there they go. {count} viewers, out the door. You could at least have died. That holds an audience.',
  'Down to {viewers} viewers. They saw that, {crawler}. They saw what you did, and they left.',
  'We just lost {count} of them. I could hear the remotes clicking from here.',
);

// ------------------------------------------------------------------ the intermission

add('intermission', [],
  'Floor {depth} is in the can! {crawler} is still breathing, {viewers} of you watched it happen, and {count} of you liked it enough to follow. Stay right there. We will be back after this.',
  'And that is floor {depth}! Roll the recap. {viewers} viewers at the bell and {followers} followers in the bank. Do not go anywhere. I cannot stress that enough.',
  'INTERMISSION! Stretch your legs, {crawler}. Count your fingers. The audience is about to decide what is wrong with the next floor.',
  'Floor {depth}, done. Not well, but done. While the crew mops up, the viewers get to vote on how to hurt you next. Democracy is beautiful.',
  'We are going to take a short break. {crawler} has earned it. I am lying, nobody here has earned anything, but the adverts pay for my legs.',
  'That is a wrap on floor {depth}. {followers} followers. The vote is open, the sponsors are circling, and you smell like a drain. Showbusiness!',
);
add('intermission', ['sponsors'],
  'Floor {depth} done, and look who has turned up with a chequebook. The sponsors want a word, {crawler}. Try to look like something a brand would stand next to.',
  'Break time, and we have bids! Actual companies want their name on you. I have seen what they make. You are a perfect fit.',
);
add('voteNudged', ['changed'],
  'And {crawler} leans on the vote! {count} points, and the result just flipped. That is your followers doing as they are told. Disgusting. Well done.',
  'The vote has changed! You pointed, they voted. That is not democracy, {crawler}. That is a fan club with a weapon.',
);
add('voteNudged', ['same'],
  '{crawler} throws {count} points at the vote and... nothing changes. Either it was winning already or nobody cares what you think.',
  'A nudge! {count} points. The result is exactly what it was. That is the only one you get, by the way.',
);
add('mutator', [],
  'The audience has spoken, and the audience has said: {mutator}. I just read these out. Take it up with them.',
  'This floor, by popular demand: {mutator}. They chose it. I only gave them the options. All the options were bad. That is my job.',
  'The votes are in. It is {mutator}. Somewhere a million strangers pressed a button to make your day worse, and they all giggled.',
);
add('mutator', ['nudged'],
  'This floor: {mutator}. Which is what {crawler} wanted. You picked your own poison, sweetheart. Drink up.',
  '{mutator}, hand-picked by the crawler. If this goes badly, and it will, I want everyone to remember whose idea it was.',
);
add('mutator', ['short_episode'], 'Short Episode! Less clock, double boxes. Run, {crawler}. Run like you have somewhere to be.');
add('mutator', ['volatile_cast'], 'Volatile Cast! Everything explodes when it dies. Everything. Stand back from your work, {crawler}, or become part of it.');
add('mutator', ['inventory_day'], 'Inventory Day! The shops are shut. No refunds, no purchases, no mercy. More viewers, though. They love it when you cannot buy bandages.');
add('mutator', ['ratings_grab'], 'Ratings Grab! Double the viewers. Everything is tougher. We have made the meat chewier and the audience hungrier.');
add('mutator', ['skeleton_crew'], 'Skeleton Crew! Fewer mobs, more experience each. The budget went on catering. It was not good catering.');
add('mutator', ['overbooked'], 'Overbooked! We have put far too many things on this floor. They are in the corridors. They are in each other. Enjoy.');
add('mutator', ['budget_cuts'], 'Budget Cuts! Somebody sold the lights. You can see about as far as you can spit, {crawler}, and they can smell you from further.');
add('mutator', ['double_espresso'], 'Double Espresso! Nothing on this floor is asleep. Nothing. We went round with a bucket and a horn.');
add('mutator', ['cash_prizes'], 'Cash Prizes! Triple credits on the floor! And the shops have seen you coming, so the prices went up. Funny how that works.');
add('mutator', ['happy_hour'], 'Happy Hour! Healing is two for one! And everything on the floor has had a few and wants a fight.');
add('mutator', ['early_demolition'], 'Early Demolition! The floor comes down with three minutes on the clock, not ninety seconds. Better boxes, though. If you live to open them.');
add('mutator', ['glass_cannons'], 'Glass Cannons! Everybody hits half as hard again. You, them, everybody. This is going to be short and it is going to be loud.');

// ------------------------------------------------------------------ sponsors

add('sponsorSigned', [],
  '{crawler} has signed with {sponsor}! Smile for the logo. That is your face now. It belongs to them. Check the contract.',
  'We have a deal! {sponsor} now sponsors this crawler. There is a clause. There is always a clause. Read it twice.',
  'Signed, sealed and sold. {sponsor}, everybody! They will send boxes while you behave, and lawyers the second you do not.',
);
add('sponsorSigned', ['brine'], 'Brine & Sons Pickling Concern! "If it holds still, we can pickle it." You are going to smell incredible, {crawler}. Not good. Incredible.');
add('sponsorSigned', ['hollowpoint'], 'Hollowpoint Ministries! "Reach out and touch someone. From over there." Praise be, and mind the recoil.');
add('sponsorSigned', ['organ'], 'The Gently Used Organ Exchange! "You were not using all of it." They are not sponsoring you so much as keeping an eye on the stock.');
add('sponsorSigned', ['mumblecore'], 'Mumblecore Mutual! "We would rather not say what is covered." It is not you. You are not covered. Nothing is covered.');
add('sponsorSigned', ['yell'], 'YELL! Brand Energy Gravel! "CHEW HARDER." I had some once. I could hear colours and I shat a tooth.');
add('sponsorSigned', ['quiet'], 'Quiet Please Mattress Outlet. "They never felt a thing." Shhh. That is the whole brand, {crawler}. Kill it before it wakes up.');
add('sponsorSigned', ['dermot'], 'Dermot\'s Discount Explosives! "Mostly fine." Dermot has six fingers. Total. He counts that as a win.');
add('sponsorSigned', ['knuckle'], 'Knuckle & Daughters Family Dentistry! "We will see you after." Get in close, {crawler}. They want to see teeth. On the floor.');
add('sponsorLost', ['breach'],
  'BREACH! {crawler} has broken the clause, and {sponsor} is OUT. They are taking the gear back, and {count} followers are leaving with them. One rule. You had one rule.',
  'Oh, that is a breach. {sponsor} has torn up the contract on live television. {count} followers gone. I have waited all season for this.',
  'And the sponsor walks! {sponsor} says you are "no longer aligned with the brand". That is corporate for "get fucked", {crawler}.',
  '{sponsor} has dropped you. Clause broken, gear repossessed, {count} followers out the door. The lawyers say hello.',
  'You broke the one thing they asked you not to break. {sponsor} is gone. Honestly, {crawler}, I am impressed. It usually takes longer.',
);
add('sponsorLost', ['replaced'],
  '{sponsor} has been dumped for a better offer. They are taking their things and they are not being nice about it.',
  'Out with the old! {sponsor} has cleared out their gear. Loyalty lasted one floor. I have had sandwiches longer than that.',
  'And {sponsor} is history. No hard feelings. That is a lie, there are lots of hard feelings. They sent an email.',
);
add('sponsorBox', [],
  'The sponsor is pleased! {sponsor} has sent a box. That is what you get for doing as you are told, {crawler}. Keep it up.',
  'A Sponsor Box from {sponsor}! You hit the target. They hit "send". Capitalism works, sometimes, for about a minute.',
  '{sponsor} says thank you, in the only language a brand speaks: a box with their logo on every single side.',
  'Target met! {sponsor} is delighted. There is a box. There is also a survey. Do not fill in the survey.',
  'Sponsor Box! {sponsor} will keep them coming for as long as you keep performing. Like a seal. A violent, sweaty seal.',
);
add('repossessed', ['sponsor'],
  'And there goes the {item}. {sponsor} wants it back. They are not waiting for you to take it off, either.',
  'Repossessed! The {item} goes back to {sponsor}. It was only ever a loan, {crawler}. Everything you have is a loan.',
  'The {item} has been collected by {sponsor}. They will clean it and give it to somebody who can follow instructions.',
);
add('repossessed', ['finePrint'],
  'And now, the small print. The shop has come to collect, and it has chosen... the {item}. Free shopping, {crawler}! Was it? WAS it?',
  'The Fine Print pays out, for the shop. They took your {item}. You took their whole shelf, so, you know. Fair.',
  'Here it comes. One item, shop\'s choice. And the shop chooses the {item}. I told you to read the back of the ring. I told everyone.',
);
add('signature', ['applause'],
  'The Applause Sign is ON! {count} things within earshot just turned round. Clap, you bastards! Clap! They are clapping. With their teeth.',
  'APPLAUSE! {crawler} has lit the sign. Everything on this part of the floor knows where you are now, and the audience is going wild.',
  'And {crawler} hits the sign! That is {count} hostiles, all at once, all for you. That is what a star does. A star, or a moron. We shall see.',
);

// ------------------------------------------------------------------ the build

add('perk', [],
  '{perk}. Out of three, you took {perk}. I had money on a different one. I always have money on a different one.',
  'A perk! {crawler} now has {perk}. One rule in this place just changed its mind about you. The rest still think you are a prick.',
  '{perk}! Good choice. I say that about all of them. It is in my contract.',
  'And {crawler} goes with {perk}. The other two will be recycled, like everything else you turn down. Like you, eventually.',
  '{perk}. Write that down, somebody. It will look good in the obituary.',
);
add('technique', [],
  '{skill}, level five or better, and a new trick: {technique}. You have done that so many times it finally stuck. Like a stain.',
  'New technique! {technique}. All that {skill} practice paid off, {crawler}. Imagine if you had practised something useful.',
  '{technique}! That is what happens when you do one thing over and over. The audience calls it "repetitive". The dungeon calls it "{skill}".',
  'Look at that. {skill} has taught you {technique}. You can be taught! We were not sure. There was a betting pool.',
);
add('spellLearned', [],
  '{crawler} can now cast {spell}. The book is gone. They burn up when you read them. It is a licensing thing.',
  '{spell}! A real spell, in a real idiot. Point it away from yourself, {crawler}. The pointy end is the end you are not.',
  'New spell: {spell}. It costs Mana, it gets better the more you use it, and it will absolutely not save you.',
  'You have learned {spell}. Somewhere a wizard spent forty years on that. You got it off the floor next to a dead thing.',
  '{spell}. Lovely. The magic channel has just picked us up, and those viewers tip like shit, so make it flashy.',
);
add('spellLevel', [],
  '{spell} is now level {level}. It hits harder. You are welcome, says the universe, for once.',
  'Level {level} {spell}! Practice. Who knew. Everyone. Everyone knew, {crawler}.',
  '{spell}, level {level}. Keep casting it and it keeps growing. Like a rash, but one that kills other people.',
);
add('spellLevel', ['upgrade'],
  '{spell} hits level {level} and learns a new trick of its own. The spell is developing faster than you are, {crawler}.',
  'Level {level}! {spell} just got its upgrade. Go and read what it does. Or do not, and find out with your face.',
);
add('firstCast', ['pyre'],
  'FIRE! {crawler} has discovered fire! Only took your species a couple of hundred thousand years the first time, too.',
  'Pyre magic. Things burn, the audience cheers, and the smell gets into everything. I do not have a nose and I can smell it.',
);
add('firstCast', ['rime'],
  'Rime magic! Cold, slow and bitter. {crawler} has finally found a school that matches the personality.',
  'Ooh, a chill in the air. That is Rime, that is. Slows them right down. Gives you longer to think about what you are doing wrong.',
);
add('firstCast', ['hex'],
  'A hex! Dirty, petty, vindictive little magic. {crawler} took to it like a natural. I am not even slightly surprised.',
  'Hex magic: it is not about killing them, it is about ruining their day first. I have always liked Hex people. Nobody else does.',
);
add('firstCast', ['bodge'],
  'And that was Bodge magic, which nobody can explain, least of all the people doing it. It worked! Probably! Do not look at it too closely.',
  'Bodge! The school of "that should not have worked". {crawler} is right at home. You should not have worked either.',
);
add('gadget', [],
  '{crawler} has got hold of {item}. It runs on Charge, it has no safety catch, and the manual was eaten by the last owner. Who was also eaten.',
  'A gadget! {item}. Carry it and it works. Drop it and it does not. Even you can manage that, {crawler}. I say "even".',
  'Ooh, {item}. Technology! The tech viewers have just woken up. All nine of them. They would like you to hold it the right way up.',
  '{item}. Somebody built that on purpose, signed it off, and shipped it. Nobody tested it. Congratulations: you are the test.',
);
add('crafted', [],
  '{crawler} has built {item} out of scrap and optimism. Mostly scrap.',
  'Fresh off the workbench: {item}. It is held together with spit. Not yours. Do not ask whose.',
  '{item}, handmade. You can tell it is handmade because it is shit. But it is YOUR shit, {crawler}, and that is called craft.',
  'One {item}, built to no standard whatsoever. If it goes wrong, the complaints department is the thing currently trying to kill you.',
);
add('recipe', [],
  'A new recipe: {item}. You know how to make that now. Knowing and doing are different things, as your whole life demonstrates.',
  '{crawler} has worked out how to build {item}. Any workbench, some scrap, and a total lack of supervision.',
  'Recipe learned! {item}. That is one more thing you can make, bringing the total of things you can make to "a few" and "a mess".',
);
add('experimentFailed', [],
  'And the experiment produces... nothing. Eight scrap, gone. That is science too, {crawler}. Mostly science is that.',
  'It did not work. It was never going to work. You put a spring in a tin and shook it. I watched you.',
  'No recipe. Just a noise, a smell, and a little less scrap. Write "do not do that again" in your notes. You do not have notes.',
);
add('experimentFailed', ['hurt'],
  'BANG. No recipe, minus some scrap, minus some face. That is what we in the business call a learning experience. What did you learn? Nothing. Correct.',
  'It exploded! Not much, just enough to be funny. The audience thanks you for your contribution to slapstick, {crawler}.',
  'And it goes off in your hand. On the bright side, you have now invented something: a new way to hurt yourself. No patent pending.',
);
add('lockPicked', ['success'],
  'Click. {crawler} has picked the lock. There was a key for that door. Someone hid it very carefully. They are crying now.',
  'The lock gives up. Smartest thing in the room, that lock. It knew when it was beaten.',
  'And the door is open, no key required. Breaking and entering! We do not have laws down here, but if we did, that would be one.',
);
add('lockPicked', ['fail'],
  'No. Fifteen seconds of jiggling and the door is still shut. The clock was running that whole time, by the way. It always is.',
  'The lock wins this round. {crawler} versus a small metal hole, and the hole takes it. Going to try again? Of course you are.',
  'Nope. Still locked. You are not so much picking it as annoying it.',
);
add('rebrand', [],
  'It is REBRAND time! Three floors in, the numbers are back, and marketing says {crawler} is not testing well as a human. So you are not going to be one any more. Pick a body. Then pick a job. No refunds.',
  'Stop everything! The Rebrand! We have watched how you fight, {crawler}, and we have notes. Four species, four classes, all chosen from your data. One of each is a joke. I am not saying which.',
  'Ladies, gentlemen, and things without either: THE REBRAND. {crawler} walked in here a human with no skills. One of those is about to change, and then the other one. Choose carefully. Or do not. It is funnier if you do not.',
);
add('species', [],
  '{crawler} is now a {species}. The old body has been recycled. Do not think about the paste.',
  'And we have a {species}! Look at that. Marketing loves it. The focus group loved it less, but they are easily replaced. So were you.',
  'A {species}. Right. Well. It is your funeral, and now it is a slightly different shape of funeral.',
);
add('species', ['wildcard'],
  'The WILDCARD! {crawler} picked the {species}! Nobody picks that! We only put it there to fill out the slide! Oh, this is the best night of my life.',
  'A {species}. On purpose. With all that data telling you not to. I have never been so proud of anybody so stupid.',
);
add('class', [],
  '{crawler}: {cls}. It is on the lanyard now, so it is official. Report to nobody. There is no orientation.',
  'And the job is {cls}. You start immediately. You started three floors ago, in fact, we just had not told you what you were doing.',
  '{cls}! A career at last, {crawler}. Your mother would be proud, if we had not deleted her along with the rest of your file.',
);
add('class', ['wildcard'],
  '{cls}! The wildcard! The data said anything but that, and {crawler} looked the data in the eye and spat. Magnificent. Doomed, but magnificent.',
  'You took the joke job. {cls}. I want everyone at home to remember this moment when it somehow works.',
);
// ------------------------------------------------------------------ bosses, elites and the floor's own rules (M6)

add('bossReveal', [],
  'Oh, here we go. {enemy}. {title}. I have been waiting all floor for you to walk in here, {crawler}.',
  'Cameras two and three, on the door! That is {enemy}, {title}, and that small damp thing in front of it is {crawler}.',
  'Everybody shut up. {enemy} is on. {title}. This is the part of the show the sponsors actually pay for.',
  'There it is. {enemy}. You could have walked past, {crawler}. Nobody made you come in here. I love that you came in here.',
);
add('bossReveal', ['floor'],
  'FLOOR BOSS! {enemy}! {title}! It is standing on your stairs, {crawler}, and it is not going to move because you asked nicely.',
  'Ladies, gentlemen and assorted orifices: the boss of floor {depth}. {enemy}. {title}. There are other stairs. They are further away, and you do not have the time. Do you?',
  'That is {enemy}, and those are the nearest stairs, and you will notice that one of them is on top of the other. Welcome to the meeting.',
);
add('bossReveal', ['the_registrar'],
  'The Registrar. Every form on this floor ends up on that desk, and so does everyone who filled one in wrong. You filled yours in wrong, {crawler}. Everybody does.',
  'Take a number, {crawler}. The Registrar will see you now. The Registrar has been seeing you since you walked in. The Registrar has a file.',
);
add('bossReveal', ['mother_culture'],
  'Mother Culture. Do not breathe in. She is the reason this floor is soft, and warm, and moving. Everything you have killed down here was her saying hello.',
  'That is not a room, {crawler}. That is Mother Culture, and you are standing in her. Try not to think about which part.',
);
add('bossReveal', ['the_showrunner'],
  'The Showrunner! My boss! Do not tell them what I said about the catering. They cancel things, {crawler}. Shows. Contracts. People. It is all the same pen.',
  'Quiet on set. The Showrunner has notes on your performance, {crawler}, and every single one of them is a blunt instrument.',
);
add('bossReveal', ['the_dispatcher'],
  'The Dispatcher. Nothing on this floor moves unless that thing says so, and it has just decided that you are freight. Fragile. This way up. Do not return to sender.',
  'Everything in this building is on its way somewhere, {crawler}. The Dispatcher knows where you are going. It is a short route with one stop.',
);
add('bossReveal', ['the_house'],
  'You know the saying, {crawler}. The House always wins. That is The House. It has heard the saying. It had it printed on the carpet.',
  'The House. It owns the pier, the machines, the sea and every bad decision ever made within the sound of them. And now it would like to see your cards.',
);
add('bossReveal', ['the_chairwoman'],
  'The Chairwoman of the Residents\' Association. She has seen your lawn, {crawler}. You do not have a lawn. That is, in her view, the problem.',
  'Stand up straight. The Chairwoman has called this meeting to order, and the only item on the agenda is what is left of you.',
);
add('bossReveal', ['stoker_pontiff'],
  'On your knees, meat! His Combustion, the Stoker Pontiff! That plate is two inches thick and blessed. Hit it all you like. Or find a valve, if you have had a single clever thought today.',
  'The Stoker Pontiff. Everything down here burns for him. The valves, {crawler}. I am not allowed to help. I am just saying the word "valves" for no reason.',
);
add('bossPhase', [],
  'Oh, you thought that was it? {enemy} was just being polite. Second act, everybody!',
  'Halfway dead and twice as angry. That is {enemy} deciding you are worth the effort, {crawler}. Congratulations. I am so sorry.',
  'And there is the turn! I told the writers it needed a turn. {enemy} is not done. You might be.',
  'Hold the adverts! {enemy} has got up again and it has changed. They always change. It is in the contract.',
);
add('bossKill', [],
  '{enemy} is DEAD! Somebody get a camera on that. Somebody get a mop on that. Somebody tell its mother. Not me.',
  'Down goes {enemy}! {crawler} did that! With those hands! Those stupid little hands!',
  'Well, shit. {enemy} is in several pieces and none of them are moving. The box is yours, {crawler}. You earned it, which I did not expect to say tonight.',
  'That was a boss, and now it is a stain. Clip it, title it, put it on the front page.',
);
add('bossKill', ['floor'],
  'The boss of floor {depth} is dead and the stairs are open. {enemy} had been doing this for years, {crawler}. Years. You have been alive for an afternoon.',
  '{enemy} is GONE, and the audience has lost its entire mind. Take your box. Take the stairs. Take a moment, if the clock lets you. It will not.',
  'And THAT is how a floor ends! {enemy}, dead on its own stairs. I have chills. I do not have skin, but I have chills.',
);
add('bossKill', ['flawless'],
  'It never touched you. {enemy} died without landing a single hit on {crawler}. I would call it skill. Legal says I have to call it an anomaly.',
);
add('elite', [],
  'See the one with the glow, {crawler}? That is an elite. Same arsehole, extra features. Worth double if you live.',
  'Ooh, an elite. Somebody in props got ambitious. That one bites differently, and it pays differently too.',
  'Heads up: {enemy} is not like its little friends. Read the label before you put your face in it.',
);
add('eliteKill', [],
  'Elite down! Double the points, double the mess. The audience likes you slightly more than it did a minute ago.',
  '{enemy} thought it was special. It was. It is also dead. Both things can be true.',
  'That was an elite, {crawler}. You are allowed to feel good about that for up to four seconds.',
);
add('ambushed', [],
  'SURPRISE! {enemy} has been sitting there the whole time. I watched you walk right up to it. I said nothing. It was beautiful.',
  'And that, {crawler}, was not furniture. {enemy} goes first, and it has been saving that one up.',
  'It was hiding! Of course it was hiding! Everything on this floor that is not trying to kill you is waiting to try!',
);
add('ambushed', ['spotted'],
  'Well, look at that. {crawler} saw it first. Creeping about like a pervert finally pays off: {enemy} has lost its jump.',
  'Spotted! {enemy} was all set to ruin your day, and you ruined its day instead. Sneaky little shit. I approve.',
);
add('summoned', [],
  '{enemy} is calling for backup! They come empty-handed, {crawler}. No loot, barely any points. They are only here to hold you still.',
  'More of them! {enemy} has friends, and unlike yours, they turn up.',
);
add('themeRule', ['ticketTaken'],
  'A ticket! {crawler} has taken a number and is waiting politely, and every clerk on the floor has stopped seeing it. That is bureaucracy, baby. It works on everyone.',
  'Now serving: nobody. {crawler} is in the queue, and nothing in this building will look at you until your number comes up. Do not touch anything.',
);
add('themeRule', ['ticketVoid'],
  'And the ticket is VOID! You hit something, {crawler}. You do not hit things in a queue. They are all looking at you now.',
  'Queue jumper! The ticket is torn up, the whole office has turned round, and I have never been happier.',
);
add('themeRule', ['ruleBroken'],
  'You broke the house rule! On THIS street! Curtains are twitching, {crawler}. Doors are opening. {count} of the neighbours are coming over to have a word.',
  'Oh, you absolute animal. There was a sign. The whole street heard that, and {count} of them are on their way with opinions.',
  'A complaint has been made. {count} complaints, actually, and they all have legs and they are all walking this way.',
);
add('themeRule', ['tideIn'],
  'Tide is in! Anything still standing on the sand is now standing in the sea. I hope that was not your way out, {crawler}.',
  'And here comes the water. It does this every single time, and every single time somebody is surprised.',
);
add('themeRule', ['sweptAway'],
  'WASHED OUT! The sea took {count} of them and spat them back, sandy and furious. Nature is a bastard. I love nature.',
  'Swept away! Tide tables, people! They are printed on the wall!',
);
add('themeRule', ['valveBurst'],
  'BANG! That valve had been screaming for a full minute, {crawler}. You could have turned it. You chose to be near it instead.',
  'A valve has burst! Nobody was looking after it. Somebody should have been. I am looking at you while I say that.',
);
add('themeRule', ['valveVented'],
  'Tsssss! {crawler} turns a valve and cooks {count} of the congregation in their own vestments. Smells like Sunday.',
  'Steam! Straight down the aisle! {count} of them got the full blessing. That is using the set, {crawler}. I am almost impressed.',
);
add('themeRule', ['fireStarted'],
  'And the undergrowth is ON FIRE. Well done, {crawler}. It spreads, you know. It does not care whose side anyone is on.',
  'Fire! In a room made of kindling! This is either a plan or a suicide, and frankly either one rates.',
);
add('estate', [],
  'Before we start: {lastCrawler} left you something, {crawler}. An Estate Box. Mostly it is guilt. Open it whenever you like. They would have wanted you to have it. They did not get a vote.',
  'The estate of {lastCrawler} has been settled. You get the box, {crawler}. The rest of {lastCrawler} went to the mop.',
  'One Estate Box, from the late {lastCrawler}. It is the only kind you can open anywhere. Grief does not wait for a safe room.',
);

for (const sp of SPECIES) add('species', [sp.id], sp.flavour);
for (const cl of CLASSES) add('class', [cl.id], cl.flavour);

// The second helping, written for M7 (content/narratorLinesMore.ts).
for (const [moment, tags, texts] of MORE_LINES) add(moment, tags, ...texts);

export const NARRATOR_LINES: readonly NarratorLine[] = lines;
