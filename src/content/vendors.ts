/**
 * Safe-room shopkeepers (docs/PRD.md section 5.15): one per theme, each with
 * a few things to say. They are not BARKER and they do not like him either.
 *
 * All original to The Crawl.
 */
export interface VendorDef {
  id: string;
  name: string;
  /** What they are, for the shop header. */
  title: string;
  greeting: string;
  /** Said when something is bought. */
  bought: string[];
  /** Said when something is sold to them. */
  sold: string[];
  /** Said when the shelves are bare. */
  empty: string;
}

export const VENDORS: VendorDef[] = [
  {
    id: 'intake', name: 'Window Nine', title: 'a service window with a clerk-shaped shadow behind the glass',
    greeting: 'Next. Take a form, fill it in, pay in credits. No, there is no window eight.',
    bought: ['Stamped. Approved. Go away.', 'Sign here. And here. Keep the pink copy.'],
    sold: ['We will file it under "junk". It is a large file.', 'Accepted. Your refund is being processed. It will always be being processed.'],
    empty: 'Window Nine is out of everything. Please take a number and never come back.',
  },
  {
    id: 'overgrowth', name: 'Mulch', title: 'a compost heap with a cash drawer and strong opinions',
    greeting: 'Everything here was somebody once. Prices are firm. I am not.',
    bought: ['Good choice. It grew on the last owner.', 'Take it before it roots.'],
    sold: ['I will plant it and see what comes up.', 'That will rot down nicely. Here.'],
    empty: 'Picked clean. Come back in a season. You will not be here in a season.',
  },
  {
    id: 'backlot', name: 'Props', title: 'a prop master who has not left the cage since season two',
    greeting: 'Everything is real unless it is foam. Check before you rely on it. I never do.',
    bought: ['That was in a death scene. Several.', 'Sign it out. Nobody ever signs it back in.'],
    sold: ['I can use that. Background dressing for a corpse.', 'Continuity will hate this. Sold.'],
    empty: 'The cage is empty. That is a wrap on shopping.',
  },
  {
    id: 'coldchain', name: 'Returns', title: 'a parcel locker that has developed a personality, and it is not a nice one',
    greeting: 'All items are undeliverable. That is why they are here. Scan a credit to open a door.',
    bought: ['Dispensed. Do not contact the sender.', 'Door seven. Mind your fingers. I do not.'],
    sold: ['Received. Recipient unknown. Perfect.', 'Label printed. It says "why".'],
    empty: 'All lockers empty. You have been returned to sender.',
  },
  {
    id: 'lowtide', name: 'The Claw', title: 'a prize machine that learned to haggle',
    greeting: 'Every play wins a prize. Every prize costs more than the play. Step up.',
    bought: ['Winner, winner. Barely.', 'It grabbed it on the first try. I let it.'],
    sold: ['Back in the pit it goes. Somebody will win it and be disappointed.', 'I will put it at the bottom, under the bears.'],
    empty: 'The pit is empty. The house still wins.',
  },
  {
    id: 'foreclosure', name: 'Estate Sale', title: 'a folding table on a dead lawn, staffed by a neighbour who is enjoying this',
    greeting: 'Everything must go. They certainly did. Cash only, no questions, no ghosts.',
    bought: ['They would have wanted you to have it. They did not, but they would have.', 'Sold. It still smells like their house.'],
    sold: ['I will put it out with the rest. It will fit right in with the tragedy.', 'Here. Do not tell the bank.'],
    empty: 'Nothing left but the table, and I am sitting on that.',
  },
  {
    id: 'boiler', name: 'The Collection', title: 'a brass offertory box with a grille that breathes steam',
    greeting: 'Give, and it shall be given unto you, at a reasonable markup. The furnace provides.',
    bought: ['Blessed and oiled. Go in pressure.', 'The furnace thanks you. The furnace is watching.'],
    sold: ['An offering. It will be melted down with love.', 'Received. The valves sing your name. Badly.'],
    empty: 'The Collection is empty. Faith is all that is left, and that is not for sale.',
  },
];

const BY_ID = new Map(VENDORS.map((v) => [v.id, v]));

/** The shopkeeper for a theme. */
export function vendorDef(id: string): VendorDef {
  return BY_ID.get(id) ?? VENDORS[0]!;
}
