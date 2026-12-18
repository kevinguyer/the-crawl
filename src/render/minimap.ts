import { TIER_COLORS } from '../content/items';
import { keyDef } from '../content/keys';
import { themeById } from '../content/themes';
import { Tile, WALKABLE } from '../core/tiles';
import { inSafeRoom, leaderOf, type GameState } from '../core/types';
import { CLUTTER_FG, CREDITS_FG, dim, DOOR_FG, MOB_FG, SAFE_FG, STAIRS_FG, VOID_COLOR } from './colors';

/**
 * Draw the whole floor, as far as it has been explored, onto a small canvas:
 * one coloured block per tile. Used by the Map panel.
 */
export function drawMinimap(canvas: HTMLCanvasElement, state: GameState, maxWidth: number, maxHeight: number): void {
  const f = state.floor;
  const scale = Math.max(2, Math.floor(Math.min(maxWidth / f.width, maxHeight / f.height)));
  const dpr = window.devicePixelRatio || 1;
  const px = Math.max(1, Math.round(scale * dpr));
  canvas.width = f.width * px;
  canvas.height = f.height * px;
  canvas.style.width = `${f.width * scale}px`;
  canvas.style.height = `${f.height * scale}px`;

  const ctx = canvas.getContext('2d')!;
  const palette = themeById(f.themeId).palette;
  ctx.fillStyle = VOID_COLOR;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const block = (x: number, y: number, color: string, grow = 0) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * px - grow, y * px - grow, px + grow * 2, px + grow * 2);
  };

  for (let y = 0; y < f.height; y++) {
    for (let x = 0; x < f.width; x++) {
      const i = y * f.width + x;
      if (!f.explored[i]) continue;
      let color: string;
      switch (f.tiles[i]) {
        case Tile.Wall:
          color = dim(palette.wallFg);
          break;
        case Tile.Floor:
          color = inSafeRoom(f, x, y) ? SAFE_FG : palette.floorFg;
          break;
        case Tile.Clutter:
          color = dim(CLUTTER_FG);
          break;
        case Tile.DoorClosed:
        case Tile.DoorOpen:
          color = DOOR_FG;
          break;
        case Tile.DoorLocked:
          color = keyDef(f.locks[i]).color;
          break;
        case Tile.StairsDown:
          color = STAIRS_FG;
          break;
        case Tile.TideHigh:
          color = '#2f6ea8';
          break;
        case Tile.Valve:
        case Tile.Dispenser:
          color = dim(CLUTTER_FG);
          break;
        default:
          // The themes' own walkable tiles read as floor from this far out.
          if (!WALKABLE[f.tiles[i]!]) continue;
          color = inSafeRoom(f, x, y) ? SAFE_FG : palette.floorFg;
      }
      block(x, y, color);
    }
  }

  for (const p of f.pickups) {
    if (!f.explored[p.pos.y * f.width + p.pos.x]) continue;
    block(p.pos.x, p.pos.y, p.kind === 'key' ? keyDef(p.keyId).color : p.kind === 'item' ? TIER_COLORS[p.item.tier] : CREDITS_FG);
  }
  // Only what is in view right now: the map does not track things you cannot see.
  for (const id in state.actors) {
    const a = state.actors[id]!;
    if (a.faction === 'dungeon' && a.hp > 0 && f.visible[a.pos.y * f.width + a.pos.x]) {
      block(a.pos.x, a.pos.y, MOB_FG);
    }
  }
  // Stairwells and the crawler are drawn a little larger so they stand out.
  for (const s of f.stairs) {
    if (f.explored[s.y * f.width + s.x] && f.tiles[s.y * f.width + s.x] === Tile.StairsDown) {
      block(s.x, s.y, STAIRS_FG, px);
    }
  }
  const leader = leaderOf(state);
  block(leader.pos.x, leader.pos.y, '#ffffff', px);
}
