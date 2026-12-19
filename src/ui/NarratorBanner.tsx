import { useEffect, useState } from 'preact/hooks';
import { settings } from './settings';
import { bannerEdge, banners, worldStopped } from './signals';
import { speaking } from './voice';

const CHARS_PER_TICK = 2;
const TICK_MS = 22;

/**
 * BARKER's big lines, typed out over the bottom of the map one at a time, or over
 * the top when the bottom is where the crawler or a fight is (App decides, bannerEdge)
 * (docs/PRD.md section 6). Every line is also in the log. Click to dismiss.
 */
export function NarratorBanner() {
  const current = banners.value[0];
  const [shown, setShown] = useState(0);

  useEffect(() => {
    setShown(0);
    if (!current) return;
    const length = current.text.length;
    // Reduced motion: the whole line at once.
    let count = settings.peek().motion === 'reduced' ? length : 0;
    let done: number | undefined;
    const drop = () => (banners.value = banners.value.filter((b) => b.id !== current.id));
    // A line stays up for as long as the world is stopped, and for a moment after: it was stopped so it could be read.
    let waited = false;
    const next = () => {
      if (worldStopped.peek() || speaking.peek() === current.text) {
        // Stopped, or he is still reading this one out.
        waited = true;
        done = window.setTimeout(next, 300);
      } else if (waited) {
        waited = false;
        done = window.setTimeout(next, worldStopped.peek() === null && speaking.peek() === null ? 1200 : 2500);
      } else drop();
    };
    const typing = window.setInterval(() => {
      count = Math.min(length, count + CHARS_PER_TICK);
      setShown(count);
      if (count >= length) {
        window.clearInterval(typing);
        // Long enough to read, shorter if more are waiting.
        const hold = Math.max(2200, length * 38) * (banners.value.length > 1 ? 0.6 : 1);
        done = window.setTimeout(next, hold);
      }
    }, TICK_MS);
    return () => {
      window.clearInterval(typing);
      if (done !== undefined) window.clearTimeout(done);
    };
  }, [current?.id]);

  if (!current) return null;
  const waiting = banners.value.length - 1;
  return (
    <div class={`narrator-banner${bannerEdge.value === 'top' ? ' at-top' : ''}`} onClick={() => (banners.value = banners.value.filter((b) => b.id !== current.id))} title="Click to dismiss">
      <span class="log-speaker">BARKER</span>
      <span class="narrator-text">
        {current.text.slice(0, shown)}
        <span class="narrator-rest">{current.text.slice(shown)}</span>
      </span>
      {waiting > 0 && <span class="dim small"> +{waiting}</span>}
    </div>
  );
}
