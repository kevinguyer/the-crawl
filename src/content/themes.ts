/**
 * Floor themes (docs/PRD.md section 5.1): a name, a depth band, a palette and
 * one signature rule that changes how the floor plays. The rules themselves
 * are in sim/themeRules.ts; the mobs are in content/mobs.ts and the bosses in
 * content/bosses.ts.
 */
export interface ThemeDef {
  id: string;
  name: string;
  /** One line for the intermission's "next floor" card. */
  blurb: string;
  minDepth: number;
  maxDepth: number;
  /** The signature rule, as the player is told it. */
  rule: { name: string; text: string };
  palette: {
    wallFg: string;
    wallBg: string;
    floorFg: string;
    floorBg: string;
  };
}

export const THEMES: ThemeDef[] = [
  {
    id: 'intake',
    rule: { name: 'Take a Number', text: 'Ticket dispensers (№) are dotted about. Walk into one to take a ticket: for 40 seconds nothing ordinary on this floor will notice you. Hit anything and the ticket is void.' },
    blurb: 'A dead bureaucracy: waiting rooms, filing golems and vending machines that bite.',
    name: 'Intake & Processing',
    minDepth: 1,
    maxDepth: 1,
    palette: { wallFg: '#8a909c', wallBg: '#1c1f25', floorFg: '#3b414b', floorBg: '#0d0f12' },
  },
  {
    id: 'overgrowth',
    rule: { name: 'Fire Hazard', text: 'Fire damage dealt to anything standing in undergrowth sets it alight, and the fire spreads. Spore clouds drift about and poison whoever they touch.' },
    blurb: 'A hydroponics deck that won. Fungus, vines and pollinators the size of dogs.',
    name: 'The Overgrowth',
    minDepth: 1,
    maxDepth: 2,
    palette: { wallFg: '#58993f', wallBg: '#13230f', floorFg: '#2f4d29', floorBg: '#0a110a' },
  },
  {
    id: 'backlot',
    rule: { name: 'Stage Lights', text: 'Some rooms are lit sets. Anything done under the lights is worth twice the viewers, and sneaking does nothing there.' },
    blurb: 'Abandoned studio sets from cancelled seasons. Props, stunt creatures and a director who will not yell cut.',
    name: 'Backlot',
    minDepth: 2,
    maxDepth: 3,
    palette: { wallFg: '#b8904c', wallBg: '#251c10', floorFg: '#4d3f29', floorBg: '#110e09' },
  },
  {
    id: 'coldchain',
    rule: { name: 'In Transit', text: 'Conveyor belts carry whatever stands on them, in a fight or out of one. Step onto ice and you slide until something stops you.' },
    blurb: 'A frozen logistics hub of conveyors and sorting drones. Everything is in transit. So are you.',
    name: 'Coldchain',
    minDepth: 2,
    maxDepth: 4,
    palette: { wallFg: '#74b8de', wallBg: '#0f1e28', floorFg: '#2d4858', floorBg: '#090f13' },
  },
  {
    id: 'lowtide',
    rule: { name: 'Tide Tables', text: 'The tide comes in and goes out. Wet sand is under water at high tide: it cannot be crossed, and anything caught on it is washed out and hurt.' },
    blurb: 'A flooded boardwalk and arcade. Rust, eels and prize machines that play back.',
    name: 'Low Tide',
    minDepth: 3,
    maxDepth: 5,
    palette: { wallFg: '#44a39c', wallBg: '#0d2221', floorFg: '#27524e', floorBg: '#081110' },
  },
  {
    id: 'foreclosure',
    rule: { name: 'House Rules', text: 'One rule is posted for the whole street. Break it and everything within earshot comes for you at once.' },
    blurb: 'Suburban cul-de-sacs being repossessed mid-occupancy. Lawn ornaments and enforcers with clipboards.',
    name: 'Foreclosure Row',
    minDepth: 3,
    maxDepth: 5,
    palette: { wallFg: '#cc7f6d', wallBg: '#26140f', floorFg: '#54352e', floorBg: '#120b09' },
  },
  {
    id: 'boiler',
    rule: { name: 'Pressure', text: 'Steam valves build pressure, and turn from grey to yellow to red as they do. Walk into one to vent it: steam scalds everything in a line the way its arrow points. Leave one too long and it bursts.' },
    blurb: 'An industrial steamworks worshipped as a church. Mind the valves. Mind the congregation.',
    name: 'The Boiler Cathedral',
    minDepth: 4,
    maxDepth: 5,
    palette: { wallFg: '#de862d', wallBg: '#281606', floorFg: '#5c3b1b', floorBg: '#130c06' },
  },
];

const BY_ID = new Map(THEMES.map((t) => [t.id, t]));

export function themeById(id: string): ThemeDef {
  return BY_ID.get(id) ?? THEMES[0]!;
}

/** Foreclosure Row: the rule posted on the street. One is drawn per floor. */
export interface HouseRule {
  id: string;
  /** As it reads on the sign. */
  sign: string;
  /** What it means in play. */
  text: string;
}

export const HOUSE_RULES: HouseRule[] = [
  { id: 'grass', sign: 'KEEP OFF THE GRASS', text: 'Do not step on a lawn.' },
  { id: 'ballgames', sign: 'NO BALL GAMES', text: 'Do not throw anything.' },
  { id: 'performances', sign: 'NO UNLICENSED PERFORMANCES', text: 'Do not cast a spell, fire a gadget or use a class ability.' },
  { id: 'quiet', sign: 'QUIET HOURS IN EFFECT', text: 'Do not let a fight go past its third round.' },
];

export function houseRule(id: string | undefined): HouseRule | undefined {
  return HOUSE_RULES.find((r) => r.id === id);
}
