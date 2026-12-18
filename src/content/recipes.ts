/**
 * Workbench recipes (docs/PRD.md section 5.6). A recipe turns scrap into an
 * item. A few are known from the start; the rest come from schematics, or
 * from experimenting at the bench and seeing what happens.
 */
export interface RecipeDef {
  /** Also the id of the item it makes, in content/items.ts. */
  id: string;
  scrap: number;
  /** Known to every crawler from the start. */
  start?: boolean;
}

export const RECIPES: RecipeDef[] = [
  { id: 'stim_patch', scrap: 6, start: true },
  { id: 'molotov_mocktail', scrap: 8, start: true },
  { id: 'battery_pack', scrap: 7, start: true },
  { id: 'gauze', scrap: 3 },
  { id: 'purge_tab', scrap: 4 },
  { id: 'glitter_bomb', scrap: 4 },
  { id: 'mana_tonic', scrap: 7 },
  { id: 'freezer_pop', scrap: 8 },
  { id: 'shock_puck', scrap: 8 },
  { id: 'energy_sludge', scrap: 10 },
  { id: 'nail_bomb', scrap: 11 },
  { id: 'pipe_bomb', scrap: 14 },
  { id: 'smoke_sachet', scrap: 14 },
  { id: 'overtime_slip', scrap: 18 },
  { id: 'gadget_shock_baton', scrap: 28 },
  { id: 'gadget_riot_screen', scrap: 28 },
  { id: 'gadget_grapnel', scrap: 32 },
];

const BY_ID = new Map(RECIPES.map((r) => [r.id, r]));

export function recipeDef(id: string): RecipeDef | undefined {
  return BY_ID.get(id);
}

export const START_RECIPES = RECIPES.filter((r) => r.start).map((r) => r.id);
/** What an experiment at the bench costs, whether or not it works. */
export const EXPERIMENT_SCRAP = 8;
export const EXPERIMENT_CHANCE = 0.5;
