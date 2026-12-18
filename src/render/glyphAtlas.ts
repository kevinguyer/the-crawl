/**
 * Pre-rendered glyphs. Drawing text every frame is slow; each glyph-and-colour
 * pair is drawn once into an off-screen sheet and then copied from there.
 */

const COLS = 32;
const ROWS = 16;

export const GLYPH_FONT_STACK =
  '"Cascadia Mono", "Cascadia Code", Consolas, "DejaVu Sans Mono", Menlo, monospace';

export class GlyphAtlas {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private slots = new Map<string, number>();

  /** @param cell Cell size in device pixels. */
  constructor(readonly cell: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = cell * COLS;
    this.canvas.height = cell * ROWS;
    this.ctx = this.canvas.getContext('2d')!;
    this.prepare();
  }

  private prepare(): void {
    const ctx = this.ctx;
    ctx.font = `${Math.floor(this.cell * 0.86)}px ${GLYPH_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  }

  /** Top-left corner of the glyph on the sheet, drawing it first if needed. */
  get(glyph: string, color: string): { sx: number; sy: number } {
    const key = `${glyph}\u0000${color}`;
    let slot = this.slots.get(key);
    if (slot === undefined) {
      if (this.slots.size >= COLS * ROWS) {
        // Sheet is full: start over. Rare, and only costs a few redraws.
        this.slots.clear();
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
      slot = this.slots.size;
      this.slots.set(key, slot);
      const x = (slot % COLS) * this.cell;
      const y = Math.floor(slot / COLS) * this.cell;
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.rect(x, y, this.cell, this.cell);
      this.ctx.clip();
      this.ctx.fillStyle = color;
      this.ctx.fillText(glyph, x + this.cell / 2, y + this.cell / 2 + this.cell * 0.04);
      this.ctx.restore();
    }
    return { sx: (slot % COLS) * this.cell, sy: Math.floor(slot / COLS) * this.cell };
  }
}
