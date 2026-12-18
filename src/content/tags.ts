/**
 * Play-style tags. The game keeps score of how a crawler has been playing
 * (src/sim/telemetry.ts), and species, classes and perks carry the same tags,
 * so the Rebrand and the perk offers can lean toward what the player does.
 */
export type Tag = 'melee' | 'ranged' | 'caster' | 'tech' | 'stealth' | 'tank' | 'showman' | 'explosive' | 'trader';

export const TAGS: Tag[] = ['melee', 'ranged', 'caster', 'tech', 'stealth', 'tank', 'showman', 'explosive', 'trader'];

export const TAG_NAMES: Record<Tag, string> = {
  melee: 'Brawler',
  ranged: 'Shooter',
  caster: 'Caster',
  tech: 'Tinkerer',
  stealth: 'Sneak',
  tank: 'Punchbag',
  showman: 'Show-off',
  explosive: 'Bomber',
  trader: 'Shopper',
};

/** Why marketing thinks an option suits you, by the tag that matched. {n} is the share of your play, in percent. */
export const TAG_PITCHES: Record<Tag, string[]> = {
  melee: [
    'You solve {n}% of your problems by hitting them. Marketing calls that "a brand".',
    'Focus groups describe your style as "a fist with a mortgage".',
  ],
  ranged: [
    '{n}% of what you do happens from across the room. Viewers respect a coward with good aim.',
    'You like your violence at a distance. So do our advertisers.',
  ],
  caster: [
    'You wave your hands and things die, {n}% of the time. Marketing wants more of the hands.',
    'The magic is testing well. Your personality is not, so we are leaning on the magic.',
  ],
  tech: [
    'You keep pressing buttons on things you do not understand. {n}% of your show is that. It is working.',
    'You fix it, you break it, you fix it again. Viewers find it soothing.',
  ],
  stealth: [
    '{n}% of your show is you creeping about in the dark. There is, regrettably, an audience for that.',
    'You hit things that are not looking. Marketing calls it "initiative".',
  ],
  tank: [
    'You get hit a lot. {n}% of your screen time is you being hit. People love it.',
    'Your main talent is not falling over. We can build on that.',
  ],
  showman: [
    'The camera likes you. I do not, but the camera does, and the camera pays.',
    'You play to the crowd {n}% of the time. The rest you spend checking they noticed.',
  ],
  explosive: [
    '{n}% of your contribution arrives by air and goes off. The pyro department sends its love.',
    'You throw things and they explode. It is not subtle. Nor are you.',
  ],
  trader: [
    'You shop. Under fire, on a clock, you shop. {n}% of you is a customer and marketing adores it.',
    'Nobody has ever haggled this hard with this little dignity.',
  ],
};

export const WILDCARD_PITCHES = [
  'Nothing in your numbers supports this. Somebody in marketing lost a bet.',
  'The wildcard. Statistically wrong for you. Statistically, so is everything.',
  'This one tested terribly. We are offering it anyway, out of spite.',
];
