import { registerProperName } from '../core/names';

/**
 * The other crawlers (docs/PRD.md section 5.16). The Crawl is a show with a cast, and the player is
 * not the only one in it. Six of these are printed for every season (run). Up to three share the
 * player's floor at a time; the rest are on somebody else's feed, where things still happen to them.
 *
 * What a rival wants decides how it behaves: a trader sells out of its pockets, a racer is going
 * for the stairwell and will take a bet on it, and a predator is going for you.
 *
 * Everything here is original to The Crawl.
 */

export type RivalKind = 'trader' | 'racer' | 'predator';
/** How it fights if it comes to that. */
export type RivalStyle = 'brawler' | 'duelist' | 'shooter';

export interface RivalDef {
  id: string;
  /** Full billing: first name, the name the audience gave it, surname. */
  name: string;
  /** The audience's name for it by itself, for headlines. */
  handle: string;
  kind: RivalKind;
  style: RivalStyle;
  color: string;
  weapon: string;
  verb: string;
  /** One line for whoever looks at it. */
  blurb: string;
  /** What it says when the player walks up. */
  hello: string[];
  /** What it says when it turns on the player, or the player on it. */
  taunt: string;
  /** What the feed says when it dies somewhere else. */
  obit: string;
}

export const RIVALS: RivalDef[] = [
  {
    id: 'coupon', name: 'Dolores "Coupon" Vance', handle: 'Coupon', kind: 'trader', style: 'brawler', color: '#e8c95a',
    weapon: 'Loaded Handbag', verb: 'handbags',
    blurb: 'Clipped coupons for forty years. Now clips crawlers. Everything she owns is for sale, including some of what you own.',
    hello: [
      'Buy something or fuck off, love. I have a floor to get off and a bad hip.',
      'Everything is twenty percent off. Off what? Off what I would charge if I liked you less.',
    ],
    taunt: 'Forty years of Black Fridays, sweetheart. I have killed for a toaster.',
    obit: 'Dolores "Coupon" Vance has expired. Terms and conditions applied.',
  },
  {
    id: 'receipts', name: 'Milo "Receipts" Okafor', handle: 'Receipts', kind: 'trader', style: 'duelist', color: '#f0a35e',
    weapon: 'Itemised Shiv', verb: 'itemises',
    blurb: 'Keeps a record of every transaction and every grudge, in the same notebook, in the same handwriting.',
    hello: [
      'I have what you need. I also have a note of what you paid for the last one, so do not try it on.',
      'Cash only. Credits are cash. Blood is not cash, whatever the last guy thought.',
    ],
    taunt: 'I am writing this down. "Attacked by an idiot." Dated and signed.',
    obit: 'Milo "Receipts" Okafor is dead. His notebook has been recovered. Several of you are in it.',
  },
  {
    id: 'swapmeet', name: 'Bex "Swap Meet" Tarrant', handle: 'Swap Meet', kind: 'trader', style: 'shooter', color: '#d9b36a',
    weapon: 'Staple Gun', verb: 'staples',
    blurb: 'Has a coat full of other people\'s property and a very relaxed attitude to where it came from.',
    hello: [
      'Fell off a dead guy, all of it. Nearly new. One careful owner, one careless one.',
      'Do not ask where I got it. Ask how much. That is the only question I answer sober.',
    ],
    taunt: 'Oh good. More stock.',
    obit: 'Bex "Swap Meet" Tarrant has been liquidated. Her coat is still twitching.',
  },
  {
    id: 'cardio', name: 'Brandt "Cardio" Lindqvist', handle: 'Cardio', kind: 'racer', style: 'duelist', color: '#7fd4f0',
    weapon: 'Sharpened Selfie Stick', verb: 'jabs',
    blurb: 'Ran marathons for fun, before. Runs for the stairwell now and has not looked behind him once.',
    hello: [
      'Cannot stop. Heart rate. Stairwell. You are standing in my racing line, mate.',
      'Fancy a wager? First down the stairs. I should tell you I have never once stopped to fight anything.',
    ],
    taunt: 'I do not have time for this. I will make time. Briefly.',
    obit: 'Brandt "Cardio" Lindqvist finally stopped running. Something caught up. His splits were excellent.',
  },
  {
    id: 'shortcut', name: 'Tamsin "Shortcut" Reyes', handle: 'Shortcut', kind: 'racer', style: 'shooter', color: '#8fe0c8',
    weapon: 'Nail Gun', verb: 'nails',
    blurb: 'Knows a quicker way. Always. The last four people who followed her down one are no longer available for comment.',
    hello: [
      'I know a shortcut. No, you cannot come. Last one who came is still in the wall.',
      'Bet you I am down the stairs before you. Go on. I like money and I like being right.',
    ],
    taunt: 'Shortest route to the stairs goes straight through you, as it happens.',
    obit: 'Tamsin "Shortcut" Reyes took a shortcut. It was shorter than expected. So was she, afterwards.',
  },
  {
    id: 'deadline', name: 'Hollis "Deadline" Crane', handle: 'Deadline', kind: 'racer', style: 'brawler', color: '#a9c7f5',
    weapon: 'Office Chair Leg', verb: 'clubs',
    blurb: 'A project manager. Has the floor on a spreadsheet and is four minutes ahead of it, which he will tell you about.',
    hello: [
      'I am tracking four minutes ahead of plan. Talking to you has cost me nine seconds. Ten.',
      'Put money on it if you are so confident. I have a contingency for you losing. It is called my wallet.',
    ],
    taunt: 'You are now a blocker. I escalate blockers.',
    obit: 'Hollis "Deadline" Crane missed one. The post-mortem will be a literal one.',
  },
  {
    id: 'liability', name: 'Gus "Liability" Morrow', handle: 'Liability', kind: 'predator', style: 'brawler', color: '#f0705e',
    weapon: 'Fire Extinguisher', verb: 'brains',
    blurb: 'Worked out early that crawlers carry better loot than monsters and die easier. Has not looked back, only behind you.',
    hello: [
      'Nice bag. Heavy, is it? I could take some of that weight off you. All of it, say.',
      'Twenty-five a floor and I never saw you. Call it insurance. Call it what you like, just pay it.',
    ],
    taunt: 'Nothing personal. Actually, bit personal. I have seen your stream.',
    obit: 'Gus "Liability" Morrow picked on somebody his own size at last. It went how you would think.',
  },
  {
    id: 'clickbait', name: 'Priya "Clickbait" Anand', handle: 'Clickbait', kind: 'predator', style: 'shooter', color: '#f58fb0',
    weapon: 'Ring Light Crossbow', verb: 'bolts',
    blurb: 'Kills crawlers for the thumbnail. "I MURDERED A STRANGER (GONE WRONG)" did numbers. You are the sequel.',
    hello: [
      'Stand there. No, in the light. Lovely. This is going to look amazing when you fall over.',
      'I could not kill you this floor. For a fee. Sponsored content, basically.',
    ],
    taunt: 'Smash that like button. I am about to smash everything else.',
    obit: 'Priya "Clickbait" Anand has died on camera. Her final video is her most watched. She would be thrilled.',
  },
  {
    id: 'writeoff', name: 'Yuri "Write-Off" Belov', handle: 'Write-Off', kind: 'predator', style: 'duelist', color: '#e08a5a',
    weapon: 'Letter Opener', verb: 'opens',
    blurb: 'An accountant. To him you are an asset, currently held by the wrong party, and he is here to correct the books.',
    hello: [
      'You are carrying roughly four hundred credits of equipment. I have depreciated you already.',
      'A small fee and you are off my books this floor. I do take that seriously. It is the only thing I do.',
    ],
    taunt: 'I am writing you off. It is a technical term. It is also going to hurt.',
    obit: 'Yuri "Write-Off" Belov has been written off. Nobody is claiming the loss.',
  },
];

for (const r of RIVALS) registerProperName(r.name);

const BY_ID = new Map(RIVALS.map((r) => [r.id, r]));

export function rivalDef(id: string | undefined | null): RivalDef | undefined {
  return id ? BY_ID.get(id) : undefined;
}

export const RIVAL_KIND_NAMES: Record<RivalKind, string> = {
  trader: 'Trader',
  racer: 'Racer',
  predator: 'Predator',
};

/**
 * What a rival is up to on somebody else's feed. {name} is the rival, {mob} something that lives on
 * this floor, {n} a number of followers.
 */
export const RIVAL_NEWS: { text: string; followers: [number, number]; kill?: boolean }[] = [
  { text: '{name} just put down {mob}. The chat went feral.', followers: [20, 60], kill: true },
  { text: '{name} killed {mob} with something that was not a weapon until today.', followers: [25, 70], kill: true },
  { text: '{name} walked out of a room that had {mob} in it. The room is empty now.', followers: [15, 50], kill: true },
  { text: '{name} opened a box on stream and cried. Unclear which kind of crying.', followers: [10, 40] },
  { text: '{name} is trending. Nobody will say what for. {n} new followers.', followers: [30, 90] },
  { text: '{name} lost a fight with a door and gained {n} followers. The audience is sick.', followers: [15, 45] },
  { text: '{name} found a safe room and is doing a Q&A. Mostly Q. Mostly "why are you like this".', followers: [5, 25] },
  { text: '{name} ate something off the floor of this floor. Viewers up {n}.', followers: [20, 55] },
  { text: '{name} got a sponsor shout-out and read it like a hostage. It tested well.', followers: [25, 60] },
  { text: '{name} ran from {mob} for a full minute. The highlight reel writes itself.', followers: [10, 35] },
  { text: '{name} is bleeding from somewhere new. The clip has {n} likes.', followers: [15, 40] },
  { text: '{name} gave a speech to camera about never giving up, then gave up on a locked door.', followers: [5, 30] },
];

/** How a rival dies when nobody the player knows is watching. {mob} is something from the floor. */
export const RIVAL_DEATHS: string[] = [
  'was eaten by {mob}, most of the way',
  'did not find the stairwell in time and went down with the floor',
  'lost an argument with {mob}',
  'opened the wrong door with total confidence',
  'was killed by another crawler for a pair of boots',
  'died of something the medics are calling "all of it"',
  'tried to pet {mob}',
  'was found in three rooms',
];
