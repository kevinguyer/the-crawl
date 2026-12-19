/**
 * The splash page's sound: a small synthesised theme, made on the spot with Web Audio so there is
 * nothing to download. A browser only lets a page make noise after it has been clicked on or a key
 * pressed, so nothing starts until `start` is called from one of those.
 */
export interface SplashAudio {
  /** Begin the theme. Safe to call again. */
  start(volume: number): void;
  setMuted(muted: boolean): void;
  /** A small tick, for a kill on the screen behind. */
  blip(): void;
  /** The noise the PLAY NOW button makes. */
  sting(): void;
  /** Fade out and let go of everything. */
  stop(): void;
  readonly running: boolean;
}

type Ctx = AudioContext;

// D minor, low. Each bar: bass note, then the arpeggio that sits over it.
const BARS: { bass: number; arp: number[] }[] = [
  { bass: 38, arp: [62, 65, 69, 72, 69, 65, 62, 65] },
  { bass: 38, arp: [62, 65, 69, 74, 69, 65, 62, 65] },
  { bass: 34, arp: [58, 62, 65, 70, 65, 62, 58, 62] },
  { bass: 36, arp: [60, 64, 67, 72, 67, 64, 60, 67] },
];
const BPM = 104;
const STEP = 60 / BPM / 2;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export function createSplashAudio(): SplashAudio {
  let ctx: Ctx | null = null;
  let master: GainNode | null = null;
  let timer: number | null = null;
  let nextAt = 0;
  let step = 0;
  let level = 0.4;
  let muted = false;
  let noise: AudioBuffer | null = null;

  const env = (g: GainNode, at: number, peak: number, attack: number, release: number) => {
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + release);
  };

  const tone = (type: OscillatorType, freq: number, at: number, peak: number, attack: number, release: number, cutoff?: number, glideTo?: number) => {
    if (!ctx || !master) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + attack + release);
    env(g, at, peak, attack, release);
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      o.connect(f).connect(g);
    } else {
      o.connect(g);
    }
    g.connect(master);
    o.start(at);
    o.stop(at + attack + release + 0.05);
  };

  const hiss = (at: number, peak: number, release: number, freq: number) => {
    if (!ctx || !master || !noise) return;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    env(g, at, peak, 0.002, release);
    src.connect(f).connect(g).connect(master);
    src.start(at);
    src.stop(at + release + 0.05);
  };

  const schedule = () => {
    if (!ctx) return;
    while (nextAt < ctx.currentTime + 0.25) {
      const bar = BARS[Math.floor(step / 8) % BARS.length]!;
      const n = step % 8;
      // Kick on the beat, a thinner one before the bar turns over.
      if (n % 2 === 0) tone('sine', 130, nextAt, 0.9, 0.004, 0.22, undefined, 38);
      if (n === 7) tone('sine', 110, nextAt, 0.4, 0.004, 0.12, undefined, 45);
      // Bass: a saw with the top taken off, on the off-beats so it pumps against the kick.
      if (n % 2 === 1 || n === 0) tone('sawtooth', hz(bar.bass), nextAt, 0.32, 0.01, STEP * 0.9, 420);
      // The arpeggio, and its echo a dotted step later.
      tone('square', hz(bar.arp[n]!), nextAt, 0.07, 0.005, STEP * 0.8, 2400);
      tone('square', hz(bar.arp[n]!), nextAt + STEP * 1.5, 0.025, 0.005, STEP * 0.8, 1600);
      hiss(nextAt, n % 2 === 1 ? 0.09 : 0.04, 0.04, 7000);
      // Something like a crowd, once every four bars.
      if (step % 32 === 28) hiss(nextAt, 0.12, STEP * 4, 1200);
      nextAt += STEP;
      step++;
    }
  };

  return {
    get running() {
      return ctx !== null && timer !== null;
    },
    start(volume) {
      level = Math.max(0, Math.min(1, volume)) * 0.5;
      try {
        if (!ctx) {
          const Make = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!Make) return;
          ctx = new Make();
          master = ctx.createGain();
          master.gain.value = 0.0001;
          const squash = ctx.createDynamicsCompressor();
          master.connect(squash).connect(ctx.destination);
          noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        void ctx.resume();
        if (timer === null) {
          nextAt = ctx.currentTime + 0.08;
          step = 0;
          timer = window.setInterval(schedule, 60);
          schedule();
        }
        master!.gain.cancelScheduledValues(ctx.currentTime);
        master!.gain.setTargetAtTime(muted ? 0.0001 : level, ctx.currentTime, 0.4);
      } catch {
        // No sound, then. The page works without it.
      }
    },
    setMuted(value) {
      muted = value;
      if (ctx && master) master.gain.setTargetAtTime(muted ? 0.0001 : level, ctx.currentTime, 0.08);
    },
    blip() {
      if (!ctx || muted || timer === null) return;
      tone('triangle', 880, ctx.currentTime, 0.06, 0.003, 0.09, undefined, 220);
    },
    sting() {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      hiss(t, 0.25, 0.5, 900);
      for (const [i, m] of [50, 57, 62, 65, 69].entries()) tone('sawtooth', hz(m), t + i * 0.035, 0.16, 0.01, 0.7, 3000);
      tone('sine', 160, t, 1, 0.005, 0.5, undefined, 30);
    },
    stop() {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      const old = ctx;
      const out = master;
      ctx = null;
      master = null;
      if (!old || !out) return;
      try {
        out.gain.cancelScheduledValues(old.currentTime);
        out.gain.setTargetAtTime(0.0001, old.currentTime, 0.25);
        window.setTimeout(() => void old.close().catch(() => undefined), 1400);
      } catch {
        // Already gone.
      }
    },
  };
}
