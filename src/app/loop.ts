import { TICK_MS, type Game } from '../core/game';

/**
 * Drives the simulation at a fixed step and draws once per display frame.
 * A slow or backgrounded tab falls behind by at most a quarter second; it
 * never fast-forwards the floor timer to catch up.
 */
/** How the last second or so of frames went, for the developer console's `perf` and for anybody tuning. */
export const perf = { frames: 0, simMs: 0, drawMs: 0, worstGapMs: 0, drawn: 0 };
const window_ = { frames: 0, sim: 0, draw: 0, gap: 0, since: 0, drawn: 0 };

export function startLoop(game: Game, onFrame: () => boolean | void, held: () => boolean = () => false): () => void {
  let last = performance.now();
  let accumulator = 0;
  let raf = 0;

  const frame = (now: number) => {
    const gap = now - last;
    accumulator += Math.min(250, gap);
    last = now;
    // Nothing moves while the title screen or the pause menu is up.
    if (held()) accumulator = 0;
    const t0 = performance.now();
    while (accumulator >= TICK_MS) {
      game.tick(TICK_MS);
      accumulator -= TICK_MS;
    }
    const t1 = performance.now();
    const drew = onFrame();
    const t2 = performance.now();

    window_.frames++;
    window_.sim += t1 - t0;
    window_.draw += t2 - t1;
    window_.gap = Math.max(window_.gap, gap);
    if (drew !== false) window_.drawn++;
    if (now - window_.since >= 1000) {
      perf.frames = window_.frames;
      perf.simMs = window_.sim / window_.frames;
      perf.drawMs = window_.draw / window_.frames;
      perf.worstGapMs = window_.gap;
      perf.drawn = window_.drawn;
      window_.frames = window_.sim = window_.draw = window_.gap = window_.drawn = 0;
      window_.since = now;
    }
    raf = requestAnimationFrame(frame);
  };

  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
