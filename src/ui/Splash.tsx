import { useEffect, useRef, useState } from 'preact/hooks';
import { ACHIEVEMENTS } from '../content/achievements';
import { settings } from './settings';
import { screen, splashNext } from './signals';
import { createSplashAudio, type SplashAudio } from './splashAudio';
import { createScene } from './splashScene';
import { fetchManifest, voiceClips } from './voice';

/**
 * The front door: what somebody sees before they have decided to play. A crawler going down
 * through the dungeon behind the name of the show, what the show is, and one big button. PLAY NOW
 * goes to the title screen, where a run is actually set up.
 */

const QUOTES = [
  'Welcome back, you beautiful degenerates. We have a fresh one.',
  'This one will not make floor two. I have money on it.',
  'Remember: the audience can see you. All of you. Especially that.',
  'Sponsors! If you can hear me, lower your standards.',
  'Chat wants to know if the new crawler can die faster. Patience, chat.',
  'The floor is leaving in fifteen minutes. With or without you.',
];

const CHAT = [
  'gravel_lord: THEY PICKED THE FERN',
  'mumsy_44: is the dog ok',
  'nine_legs: kill the trader. kill the trader',
  'AD: THIS FLOOR BROUGHT TO YOU BY DEBT',
  'viewer_8112004: boooooo',
  'tentacle_dad: vote lights off vote lights off',
  'xo_moist_xo: first',
  'the_real_BARKER: I can see chat, you animals',
  'coupon_fan: SHE HAS STOCK AGAIN',
  'audit_me: 40 credits says they die on the stairs',
  'AD: BOXES. YOU WANT THEM. WE HAVE THEM',
  'small_god: this is the best one since the last one',
];

const FEATURES: { glyph: string; color: string; title: string; text: string }[] = [
  { glyph: '>', color: '#ffc24a', title: 'THE FLOOR IS LEAVING', text: 'Fifteen minutes a floor, and then it falls in. Find the stairwell, or go down the quick way.' },
  { glyph: '☻', color: '#6dffa0', title: 'EVERYONE IS WATCHING', text: 'Kill with some style and they send boxes. Bore them and they phone in to have things dropped on you.' },
  { glyph: '!', color: '#8fd0ff', title: 'BOXES. SO MANY BOXES', text: 'Scrap to Apex. From fans, sponsors and achievements you did not want. Open them in a safe room. Read the small print.' },
  { glyph: 'B', color: '#ff9b3d', title: 'YOUR HOST, BARKER', text: 'He narrates. He heckles. He has money on your death. Hundreds of recorded lines, none of them kind.' },
  { glyph: 'd', color: '#e3b27a', title: 'A PET, AND SOME ENEMIES', text: 'Rival crawlers who trade, race and mug you. A stray that fights beside you and gets better fan mail.' },
  { glyph: '%', color: '#ff5a48', title: 'YOU WILL DIE', text: 'For good. What you leave behind goes to the next idiot: an Estate, a few unlocks, and your name on the wall.' },
];

export function Splash() {
  const shown = screen.value === 'splash';
  const canvas = useRef<HTMLCanvasElement>(null);
  const audio = useRef<SplashAudio | null>(null);
  const [muted, setMuted] = useState(false);
  const [heard, setHeard] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [viewers, setViewers] = useState(11_203_442_118);
  const [quote, setQuote] = useState(0);
  const [typed, setTyped] = useState(0);
  const [clips, setClips] = useState<string[]>([]);
  const sample = useRef<HTMLAudioElement | null>(null);
  const still = settings.value.motion === 'reduced';
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const wake = () => {
    if (!audio.current) audio.current = createSplashAudio();
    audio.current.setMuted(mutedRef.current);
    audio.current.start(settings.peek().volume);
    if (audio.current.running) setHeard(true);
  };

  const play = () => {
    if (leaving) return;
    wake();
    audio.current?.sting();
    sample.current?.pause();
    setLeaving(true);
    window.setTimeout(
      () => {
        audio.current?.stop();
        audio.current = null;
        screen.value = splashNext.peek();
      },
      still ? 0 : 650,
    );
  };
  const playRef = useRef(play);
  playRef.current = play;

  // The picture behind.
  useEffect(() => {
    if (!shown || !canvas.current) return;
    const scene = createScene(canvas.current, {
      onKill: (n) => {
        setViewers((v) => v + n * 37);
        audio.current?.blip();
      },
    });
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      // Thirty frames a second is plenty for letters.
      if (dt >= 1 / 32) {
        last = now;
        scene.frame(dt);
      }
      raf = requestAnimationFrame(loop);
    };
    if (still) {
      // No movement: wind it on to somewhere with something in it and leave it there.
      for (let n = 0; n < 240; n++) scene.frame(1 / 30);
    } else {
      raf = requestAnimationFrame(loop);
    }
    const onResize = () => {
      scene.resize();
      if (still) for (let n = 0; n < 240; n++) scene.frame(1 / 30);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [shown, still]);

  // Keys, the first noise, and the numbers that tick.
  useEffect(() => {
    if (!shown) return;
    setLeaving(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
        e.preventDefault();
        playRef.current();
      } else if (e.code === 'KeyM') {
        setMuted((m) => !m);
      } else wake();
    };
    window.addEventListener('keydown', onKey);
    const tick = still ? 0 : window.setInterval(() => setViewers((v) => v + 1000 + Math.floor(Math.random() * 90_000)), 140);
    void fetchManifest().then((m) => {
      if (m) setClips(Object.entries(m.clips).filter(([key]) => key.startsWith('runStart#')).map(([, file]) => file));
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      if (tick) window.clearInterval(tick);
      audio.current?.stop();
      audio.current = null;
      sample.current?.pause();
    };
  }, [shown, still]);

  // BARKER, typed out a letter at a time.
  useEffect(() => {
    if (!shown) return;
    const line = QUOTES[quote % QUOTES.length]!;
    if (still) {
      setTyped(line.length);
      return;
    }
    if (typed < line.length) {
      const t = window.setTimeout(() => setTyped(typed + 1), 28);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => {
      setTyped(0);
      setQuote(quote + 1);
    }, 3200);
    return () => window.clearTimeout(t);
  }, [shown, quote, typed, still]);

  useEffect(() => {
    audio.current?.setMuted(muted);
    if (sample.current) sample.current.muted = muted;
  }, [muted]);

  if (!shown) return null;
  const line = QUOTES[quote % QUOTES.length]!;
  const voiced = voiceClips.value;
  const hearBarker = () => {
    wake();
    if (clips.length === 0) return;
    sample.current?.pause();
    const clip = new Audio(`voice/${clips[Math.floor(Math.random() * clips.length)]}`);
    clip.volume = settings.peek().volume;
    clip.muted = mutedRef.current;
    sample.current = clip;
    void clip.play().catch(() => undefined);
  };

  return (
    <div class={`splash${leaving ? ' leaving' : ''}${still ? ' still' : ''}`} onPointerDown={wake}>
      <canvas ref={canvas} class="splash-scene" />
      <div class="splash-shade" />
      <div class="splash-scan" />

      <div class="splash-bar">
        <span class="splash-live">
          <span class="splash-dot" /> LIVE
        </span>
        <span class="splash-viewers">{viewers.toLocaleString('en-US')} WATCHING</span>
        <span class="splash-spacer" />
        <button class="splash-sound" onClick={() => setMuted(!muted)} title="M">
          {muted ? 'SOUND OFF' : heard ? 'SOUND ON' : 'CLICK ANYWHERE FOR SOUND'}
        </button>
      </div>

      <div class="splash-scroll">
        <section class="splash-hero">
          <div class="splash-kicker">THE GAME SHOW AT THE BOTTOM OF EVERYTHING</div>
          <h1 class="splash-logo" data-text="THE CRAWL">
            THE CRAWL
          </h1>
          <div class="splash-tag">FIVE FLOORS DOWN. ALL OF THEM FALLING IN. EVERYONE IS WATCHING.</div>
          <p class="splash-sub">
            A roguelike you play in your browser. You are the contestant. The floor is collapsing, the audience wants blood, and the host hates you
            personally.
          </p>
          <button class="splash-play" onClick={play}>
            <span class="splash-play-glyph">@</span> PLAY NOW
          </button>
          <div class="splash-keys">
            <span class="key">Enter</span> to play · free · no account · nothing to install
          </div>
          <div class="splash-barker">
            <span class="log-speaker">BARKER</span> <span class="splash-typed">{line.slice(0, typed)}</span>
            <span class="splash-caret">▌</span>
          </div>
          {clips.length > 0 && (
            <button class="splash-hear" onClick={hearBarker}>
              ▶ HEAR HIM SAY SOMETHING
            </button>
          )}
        </section>

        <div class="splash-ticker" aria-hidden="true">
          <div class="splash-ticker-run">
            {[...CHAT, ...CHAT].map((c, i) => (
              <span key={i}>{c}</span>
            ))}
          </div>
        </div>

        <section class="splash-numbers">
          <div>
            <b>5</b>
            <span>floors, each one worse</span>
          </div>
          <div>
            <b>{ACHIEVEMENTS.length}</b>
            <span>achievements, mostly insults</span>
          </div>
          {voiced > 0 && (
            <div>
              <b>{voiced}</b>
              <span>lines BARKER says out loud</span>
            </div>
          )}
          <div>
            <b>1</b>
            <span>life. Yours. Briefly</span>
          </div>
        </section>

        <section class="splash-features">
          {FEATURES.map((f) => (
            <div key={f.title} class="splash-feature">
              <div class="splash-feature-glyph" style={{ color: f.color }}>
                {f.glyph}
              </div>
              <div>
                <h3 style={{ color: f.color }}>{f.title}</h3>
                <p>{f.text}</p>
              </div>
            </div>
          ))}
        </section>

        <section class="splash-close">
          <div class="splash-close-line">The lights are on. The stairs are that way. Somebody has to go down there.</div>
          <button class="splash-play" onClick={play}>
            <span class="splash-play-glyph">@</span> PLAY NOW
          </button>
          <p class="splash-small">
            Crude, loud and R-rated: not one for children. Keyboard and mouse, on a screen with some room. Your progress is kept in this browser and
            nowhere else.
          </p>
        </section>
      </div>
    </div>
  );
}
