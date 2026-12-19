/**
 * The picture behind the splash page: a crawler going down through an endless dungeon drawn in
 * glyphs, killing what is in the way, with the floors falling in behind. It is made up as it goes
 * from a seed and has nothing to do with the game's own floors.
 */
export interface SceneEvents {
  onKill?(viewers: number): void;
}

interface Band {
  cells: string[][];
  /** Glyph colours for the things in the rooms, by "x,y". */
  tint: Map<string, string>;
  /** The way through, top to bottom, as cells. */
  path: [number, number][];
  exitX: number;
}

interface Pop {
  x: number;
  y: number;
  text: string;
  age: number;
  color: string;
}

const BAND_ROWS = 18;
const MOBS: [string, string][] = [['r', '#ff8a5c'], ['g', '#c9e265'], ['S', '#d9a3ff'], ['k', '#ff5a48'], ['B', '#ff5a48'], ['w', '#8fd0ff'], ['z', '#b9c7bd']];
const RUBBLE = '▓▒░#%&';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBand(index: number, cols: number, entryX: number): Band {
  const rand = rng(index * 7919 + cols * 31 + 17);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const cells = Array.from({ length: BAND_ROWS }, () => Array<string>(cols).fill(' '));
  const tint = new Map<string, string>();
  const count = Math.max(2, Math.min(7, Math.floor(cols / 20)));
  const slot = cols / count;
  const rooms: { x: number; y: number; w: number; h: number; cx: number; cy: number }[] = [];
  for (let i = 0; i < count; i++) {
    const w = int(7, Math.max(8, Math.floor(slot) - 4));
    const h = int(4, 8);
    const x = Math.floor(i * slot) + int(1, Math.max(1, Math.floor(slot) - w - 2));
    const y = int(2, BAND_ROWS - h - 3);
    rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w && xx < cols - 1; xx++) cells[yy]![xx] = '.';
  }
  // Go through them from whichever end the way in is nearer, and always downwards between rooms.
  const order = entryX < cols / 2 ? rooms : [...rooms].reverse();
  order.sort((a, b) => a.cy - b.cy || 0);
  const path: [number, number][] = [];
  let x = Math.max(1, Math.min(cols - 2, entryX));
  let y = 0;
  const walk = (tx: number, ty: number, verticalFirst: boolean) => {
    const legs: ('x' | 'y')[] = verticalFirst ? ['y', 'x'] : ['x', 'y'];
    for (const leg of legs) {
      while (leg === 'x' ? x !== tx : y !== ty) {
        if (leg === 'x') x += Math.sign(tx - x);
        else y += Math.sign(ty - y);
        if (cells[y]![x] === ' ') cells[y]![x] = '.';
        path.push([x, y]);
      }
    }
  };
  cells[0]![x] = '.';
  path.push([x, 0]);
  order.forEach((r, i) => walk(r.cx, r.cy, i === 0));
  const last = order[order.length - 1]!;
  walk(last.cx, BAND_ROWS - 1, true);
  cells[BAND_ROWS - 2]![last.cx] = '>';
  // Furniture. Nothing goes on the way through.
  const onPath = new Set(path.map(([px, py]) => `${px},${py}`));
  for (const r of rooms) {
    for (let n = int(1, 3); n > 0; n--) {
      const mx = int(r.x, r.x + r.w - 1);
      const my = int(r.y, r.y + r.h - 1);
      if (mx >= cols - 1 || onPath.has(`${mx},${my}`) || cells[my]![mx] !== '.') continue;
      const roll = rand();
      if (roll < 0.62) {
        const [glyph, color] = MOBS[int(0, MOBS.length - 1)]!;
        cells[my]![mx] = glyph;
        tint.set(`${mx},${my}`, color);
      } else {
        cells[my]![mx] = roll < 0.82 ? '$' : '!';
        tint.set(`${mx},${my}`, roll < 0.82 ? '#ffc24a' : '#8fd0ff');
      }
    }
  }
  // Walls: any nothing that touches floor.
  for (let yy = 0; yy < BAND_ROWS; yy++) {
    for (let xx = 0; xx < cols; xx++) {
      if (cells[yy]![xx] !== ' ') continue;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const c = cells[yy + dy]?.[xx + dx];
          if (c !== undefined && c !== ' ' && c !== '#') {
            near = true;
            break;
          }
        }
      }
      if (near) cells[yy]![xx] = '#';
    }
  }
  return { cells, tint, path, exitX: last.cx };
}

export interface Scene {
  resize(): void;
  /** Draw one frame. `dt` in seconds; 0 draws without moving anything. */
  frame(dt: number): void;
}

export function createScene(canvas: HTMLCanvasElement, events: SceneEvents = {}): Scene {
  const ctx = canvas.getContext('2d')!;
  let cw = 11;
  let ch = 19;
  let cols = 80;
  let rows = 40;
  let width = 0;
  let height = 0;
  const bands = new Map<number, Band>();
  let bandAt = 0;
  let step = 0;
  let stepClock = 0;
  let camera = -8;
  let collapse = -40;
  let time = 0;
  const pops: Pop[] = [];
  const dead = new Set<string>();

  const band = (i: number): Band => {
    let b = bands.get(i);
    if (!b) {
      b = makeBand(i, cols, i === 0 ? Math.floor(cols / 2) : band(i - 1).exitX);
      bands.set(i, b);
      for (const k of bands.keys()) if (k < i - 6) bands.delete(k);
    }
    return b;
  };

  const resize = () => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const size = width < 700 ? 13 : 16;
    ctx.font = `${size}px 'Cascadia Mono', Consolas, Menlo, monospace`;
    cw = Math.max(7, Math.round(ctx.measureText('M').width));
    ch = Math.round(size * 1.18);
    const nextCols = Math.ceil(width / cw) + 1;
    rows = Math.ceil(height / ch) + 2;
    if (nextCols !== cols) {
      // The dungeon is as wide as the window, so a new width is a new dungeon.
      cols = nextCols;
      bands.clear();
      bandAt = 0;
      step = 0;
      camera = -8;
      collapse = -40;
      dead.clear();
      pops.length = 0;
    }
  };

  const hero = (): [number, number] => {
    const b = band(bandAt);
    const [x, y] = b.path[Math.min(step, b.path.length - 1)]!;
    return [x, bandAt * BAND_ROWS + y];
  };

  const advance = () => {
    const b = band(bandAt);
    step++;
    if (step >= b.path.length) {
      bandAt++;
      step = 0;
      band(bandAt);
    }
    const [hx, hy] = hero();
    // Anything within arm's reach of the way through does not survive it.
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const wy = hy + dy;
        const bi = Math.floor(wy / BAND_ROWS);
        if (bi < 0) continue;
        const bb = band(bi);
        const ly = wy - bi * BAND_ROWS;
        const c = bb.cells[ly]?.[hx + dx];
        const key = `${hx + dx},${wy}`;
        if (!c || dead.has(key)) continue;
        if (c === '$' || c === '!') {
          dead.add(key);
          bb.cells[ly]![hx + dx] = '.';
          pops.push({ x: hx + dx, y: wy, text: c === '$' ? '+credits' : 'BOX!', age: 0, color: c === '$' ? '#ffc24a' : '#8fd0ff' });
        } else if (/[a-zA-Z]/.test(c)) {
          dead.add(key);
          bb.cells[ly]![hx + dx] = '%';
          bb.tint.set(`${hx + dx},${ly}`, '#7a2f28');
          const viewers = 400 + Math.floor(Math.random() * 9000);
          pops.push({ x: hx + dx, y: wy, text: `+${viewers.toLocaleString('en-US')} viewers`, age: 0, color: '#6dffa0' });
          events.onKill?.(viewers);
        }
      }
    }
  };

  const frame = (dt: number) => {
    time += dt;
    stepClock += dt;
    const pace = 1 / 9;
    while (stepClock >= pace) {
      stepClock -= pace;
      advance();
    }
    const [hx, hy] = hero();
    // The camera keeps the crawler a little above the middle, and never goes back up.
    const want = hy - rows * 0.56;
    camera += (want - camera) * Math.min(1, dt * 2.2);
    collapse = Math.max(collapse, camera + rows * 0.27) + dt * 0.4;
    for (const p of pops) p.age += dt;
    while (pops.length > 0 && pops[0]!.age > 1.6) pops.shift();

    ctx.fillStyle = '#07090b';
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = 'top';
    const top = Math.floor(camera);
    const offset = (camera - top) * ch;
    for (let r = -1; r <= rows; r++) {
      const wy = top + r;
      if (wy < 0) continue;
      const bi = Math.floor(wy / BAND_ROWS);
      const b = band(bi);
      const ly = wy - bi * BAND_ROWS;
      const line = b.cells[ly]!;
      const py = r * ch - offset;
      const gone = collapse - wy;
      for (let x = 0; x < cols; x++) {
        let c = line[x]!;
        if (c === ' ') continue;
        const d = Math.hypot((x - hx) * 0.55, wy - hy);
        let alpha = d < 8 ? 1 : Math.max(0.5, 1 - (d - 8) / 22);
        let color = c === '#' ? '#4f8468' : c === '.' ? '#35574a' : c === '>' ? '#ffc24a' : (b.tint.get(`${x},${ly}`) ?? '#b9c7bd');
        if (gone > 0) {
          // Falling in: the floor turns to rubble, then to nothing.
          if (gone > 10) continue;
          const flick = (x * 13 + wy * 7 + Math.floor(time * 9)) % RUBBLE.length;
          c = RUBBLE[flick]!;
          color = gone < 1.5 ? '#ffc24a' : '#ff5a48';
          alpha = Math.max(0, 1 - gone / 10) * (0.6 + 0.4 * Math.sin(time * 11 + x));
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.fillText(c, x * cw, py);
      }
    }
    // The crawler, and the light it carries.
    const sx = hx * cw;
    const sy = (hy - camera) * ch;
    const glow = ctx.createRadialGradient(sx + cw / 2, sy + ch / 2, 2, sx + cw / 2, sy + ch / 2, ch * 9);
    glow.addColorStop(0, 'rgba(109,255,160,0.16)');
    glow.addColorStop(1, 'rgba(109,255,160,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = glow;
    ctx.fillRect(sx - ch * 9, sy - ch * 9, ch * 18, ch * 18);
    ctx.fillStyle = '#eafff1';
    ctx.shadowColor = '#6dffa0';
    ctx.shadowBlur = 12;
    ctx.fillText('@', sx, sy);
    ctx.shadowBlur = 0;
    for (const p of pops) {
      ctx.globalAlpha = Math.max(0, 1 - p.age / 1.6);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x * cw + cw, (p.y - camera) * ch - p.age * 26);
    }
    ctx.globalAlpha = 1;
  };

  resize();
  return { resize, frame };
}
