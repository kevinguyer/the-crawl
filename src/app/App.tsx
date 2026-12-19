import { effect } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { Game } from '../core/game';
import { MapRenderer } from '../render/mapRenderer';
import { DevConsole } from '../ui/DevConsole';
import { AdBreakCard, CombatStrip, LogPanel, MenuBar, PanelModal, SidePanels, StatusBanner, TopBar } from '../ui/Hud';
import { attachInput, confirmTile, setLook } from '../ui/input';
import { NarratorBanner } from '../ui/NarratorBanner';
import { PauseMenu, TipCard } from '../ui/Options';
import { settings } from '../ui/settings';
import { IntermissionScreen } from '../ui/ShowPanels';
import { tipQueue, tipSide } from '../ui/tips';
import { aiming, bannerEdge, banners, hoverTile, lookCursor, paused, screen, worldStopped } from '../ui/signals';
import { BossTitleCard, TitleScreen } from '../ui/TitleScreen';
import { Splash } from '../ui/Splash';
import type { DevContext } from './devCommands';
import { startLoop } from './loop';

/** The room BARKER's banner takes at an edge of the map, in CSS pixels: its tallest plus its margin, and where it starts at the top. */
const BANNER_BAND = 150;
const BANNER_TOP = 52;
const BANNER_ACROSS = 0.9;

export function App({ game, devEnabled }: { game: Game; devEnabled: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<MapRenderer | null>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = canvasRef.current!;
    const renderer = new MapRenderer(canvas);
    rendererRef.current = renderer;

    const fit = () => {
      const shown = host.getBoundingClientRect();
      renderer.resize(host.clientWidth, host.clientHeight, shown.width, shown.height);
    };
    // How the player wants it shown: sizes, palette, motion. None of it reaches the simulation.
    const stopSettings = effect(() => {
      const v = settings.value;
      document.documentElement.style.setProperty('--ui-zoom', String(v.scale));
      document.body.classList.toggle('cb', v.palette === 'colorblind');
      document.body.classList.toggle('calm', v.motion === 'reduced');
      renderer.setOptions({ colorBlind: v.palette === 'colorblind', calm: v.motion === 'reduced' });
      renderer.setCellSize(v.glyph);
      fit();
    });
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    fit();

    const onMouseMove = (e: MouseEvent) => {
      const tile = renderer.screenToTile(e.clientX, e.clientY, game.state);
      const prev = hoverTile.peek();
      if (tile?.x !== prev?.x || tile?.y !== prev?.y) {
        // The mouse has the cursor again.
        lookCursor.value = null;
        hoverTile.value = tile;
      }
    };
    // Right-click pins the look cursor on a tile, where the keyboard can take over (X, Tab, Enter).
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const tile = renderer.screenToTile(e.clientX, e.clientY, game.state);
      if (tile && (game.state.mode === 'explore' || game.state.mode === 'combat')) setLook(tile);
    };
    const onMouseLeave = () => (hoverTile.value = null);
    const onClick = (e: MouseEvent) => {
      const tile = renderer.screenToTile(e.clientX, e.clientY, game.state);
      if (!tile) return;
      lookCursor.value = null;
      confirmTile(game, tile);
    };

    // Numbers that float up off whatever just got hit, missed or patched up.
    const seen = (at: { x: number; y: number }) => game.state.floor.visible[at.y * game.state.floor.width + at.x] === 1;
    // Every event is a reason to draw the map again; a frame with none since the last is skipped.
    let version = 0;
    const stopFloaters = game.events.onAny((e) => {
      version++;
      if (e.type === 'AttackHit' && seen(e.at)) renderer.addFloater(e.at, `-${e.damage}`, e.targetIsParty ? '#ff5a48' : '#ffe9a8');
      else if (e.type === 'AttackMissed' && seen(e.at)) renderer.addFloater(e.at, 'miss', '#9fb0a6');
      else if (e.type === 'ActorDamaged' && seen(e.at)) renderer.addFloater(e.at, `-${e.amount}`, e.targetIsParty ? '#ff5a48' : '#ffb347');
      else if (e.type === 'Healed') renderer.addFloater(e.at, `+${e.amount}`, '#6dffa0');
    });
    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('click', onClick);
    canvas.addEventListener('contextmenu', onContextMenu);

    const detachInput = attachInput(game, { devEnabled });
    const stopLoop = startLoop(
      game,
      // Nothing to draw under the title screen or the pause menu: both cover the map.
      () => {
        if (screen.peek() !== 'game' || paused.peek()) return false;
        const drew = renderer.draw(game.state, hoverTile.peek(), aiming.peek(), version);
        // The tip card keeps to the half of the map the crawler is not in.
        if (drew && tipQueue.peek().length > 0) {
          const x = renderer.focusX(game.state);
          const side = x < 0.42 ? 'right' : x > 0.58 ? 'left' : tipSide.peek();
          if (side !== tipSide.peek()) tipSide.value = side;
        }
        // Nor does his banner sit on top of the crawler or a fight: it takes whichever edge has less going on.
        const host = hostRef.current;
        if (banners.peek().length > 0 && host && host.clientHeight > 0) {
          const h = host.clientHeight;
          const below = renderer.crowd(game.state, 1 - BANNER_BAND / h, 1, BANNER_ACROSS);
          const above = renderer.crowd(game.state, BANNER_TOP / h, (BANNER_TOP + BANNER_BAND) / h, BANNER_ACROSS);
          const edge = bannerEdge.peek();
          // A tip card has the top of the map while it is up.
          const want =
            tipQueue.peek().length > 0 ? 'bottom' : edge === 'bottom' ? (below > 0 && above < below ? 'top' : 'bottom') : above > 0 && below < above ? 'bottom' : 'top';
          if (want !== edge) bannerEdge.value = want;
        }
        return drew;
      },
      // Nor does anything move while a panel is open or an ad break is on, though the map is still drawn then.
      () => screen.peek() !== 'game' || worldStopped.peek() !== null,
    );
    // Whatever was being aimed stops making sense once the run or the floor changes.
    const stopAimReset = game.events.onAny((e) => {
      if (e.type === 'FloorEntered' || e.type === 'CrawlerDied' || e.type === 'RunStarted' || e.type === 'IntermissionStarted') aiming.value = null;
    });

    return () => {
      stopFloaters();
      stopSettings();
      stopAimReset();
      stopLoop();
      detachInput();
      observer.disconnect();
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mouseleave', onMouseLeave);
      canvas.removeEventListener('click', onClick);
      canvas.removeEventListener('contextmenu', onContextMenu);
      rendererRef.current = null;
    };
  }, [game, devEnabled]);

  const devContext = useMemo<DevContext>(
    () => ({
      game,
      setCellSize: (px) => {
        const r = rendererRef.current;
        if (!r) return px;
        r.setCellSize(px);
        return r.getCellSize();
      },
    }),
    [game],
  );

  return (
    <div class="frame">
      <TopBar game={game} />
      <div class="map" ref={hostRef}>
        <canvas ref={canvasRef} />
        <CombatStrip game={game} />
        <StatusBanner game={game} />
        <IntermissionScreen game={game} />
        <AdBreakCard game={game} />
        <NarratorBanner />
        <TipCard />
        <BossTitleCard />
        {devEnabled && <DevConsole ctx={devContext} />}
      </div>
      <SidePanels game={game} />
      <LogPanel />
      <MenuBar />
      <PanelModal game={game} devEnabled={devEnabled} />
      <PauseMenu game={game} />
      <TitleScreen />
      <Splash />
    </div>
  );
}
