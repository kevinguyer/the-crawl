import { effect } from '@preact/signals';
import type { Game } from '../core/game';
import { leaderOf, type GameState, type Vec2 } from '../core/types';
import { chebyshev } from '../sim/actors';
import { hotbar } from '../sim/gear';
import { rebrandPending } from '../sim/rebrand';
import { useAbilityOrAim } from './BuildPanels';
import { useOrAim } from './InventoryPanel';
import { activePanel, adBreak, aiming, consoleOpen, hoverTile, lookCursor, paused, screen, type PanelId } from './signals';
import { dismissTip, tipQueue } from './tips';

/** Keyboard codes (physical keys) that move the crawler. */
const MOVE_KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  KeyW: [0, -1],
  KeyS: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
  Numpad8: [0, -1],
  Numpad2: [0, 1],
  Numpad4: [-1, 0],
  Numpad6: [1, 0],
  Numpad7: [-1, -1],
  Numpad9: [1, -1],
  Numpad1: [-1, 1],
  Numpad3: [1, 1],
};

export const PANEL_KEYS: Record<string, PanelId> = {
  KeyI: 'inventory',
  KeyC: 'character',
  KeyK: 'abilities',
  KeyB: 'boxes',
  KeyE: 'services',
  KeyR: 'keyring',
  KeyT: 'achievements',
  KeyM: 'map',
  KeyH: 'companion',
  KeyV: 'vote',
  KeyF: 'feed',
  KeyL: 'log',
  KeyO: 'options',
};

/** Do with a tile what a click on it does: fire whatever is being aimed, attack, or walk there. */
export function confirmTile(game: Game, tile: Vec2): void {
  const actorId = game.state.party.leader;
  const aim = aiming.peek();
  if (aim) {
    aiming.value = null;
    if (aim.ability) game.dispatch({ type: 'UseAbility', actorId, id: aim.ability, x: tile.x, y: tile.y });
    else game.dispatch({ type: 'UseItem', actorId, uid: aim.uid, x: tile.x, y: tile.y });
    return;
  }
  if (game.state.mode === 'combat') game.dispatch({ type: 'CombatClick', actorId, x: tile.x, y: tile.y });
  else if (game.state.mode === 'explore') game.dispatch({ type: 'TravelTo', actorId, x: tile.x, y: tile.y });
}

/** What Tab steps through in look mode: hostiles in view nearest first, then things on the floor, then the ways down. */
export function lookTargets(s: GameState): Vec2[] {
  const f = s.floor;
  const me = leaderOf(s);
  const seen = (p: Vec2) => f.visible[p.y * f.width + p.x] === 1;
  const near = (a: Vec2, b: Vec2) => chebyshev(a, me.pos) - chebyshev(b, me.pos);
  const mobs = Object.values(s.actors)
    .filter((a) => !s.party.members.includes(a.id) && a.hp > 0 && !a.hidden && seen(a.pos))
    .map((a) => a.pos)
    .sort(near);
  const things = f.pickups.filter((p) => seen(p.pos)).map((p) => p.pos).sort(near);
  const stairs = f.stairs.filter((p) => f.explored[p.y * f.width + p.x]).sort(near);
  return [...mobs, ...things, ...stairs].map((p) => ({ x: p.x, y: p.y }));
}

export function setLook(at: Vec2 | null): void {
  lookCursor.value = at;
  hoverTile.value = at;
}

export function randomSeed(): string {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  return (buf[0]!.toString(36) + buf[1]!.toString(36)).slice(0, 10);
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

/**
 * An ad break lasts until the player does something: any command ends it, except the two
 * that only say a key was let go or a walk was called off.
 */
export function attachAdBreak(game: Game): void {
  const dispatch = game.dispatch.bind(game);
  game.dispatch = (cmd) => {
    if (adBreak.peek() && cmd.type !== 'ClearMoveIntent' && cmd.type !== 'CancelTravel') adBreak.value = false;
    dispatch(cmd);
  };
}

export function attachInput(game: Game, opts: { devEnabled: boolean }): () => void {
  const held = new Set<string>();
  let lastDx = 0;
  let lastDy = 0;

  const syncIntent = () => {
    let dx = 0;
    let dy = 0;
    for (const code of held) {
      const v = MOVE_KEYS[code]!;
      dx += v[0];
      dy += v[1];
    }
    dx = Math.sign(dx);
    dy = Math.sign(dy);
    if (dx === lastDx && dy === lastDy) return;
    lastDx = dx;
    lastDy = dy;
    const actorId = game.state.party.leader;
    if (dx === 0 && dy === 0) game.dispatch({ type: 'ClearMoveIntent', actorId });
    else game.dispatch({ type: 'SetMoveIntent', actorId, dx, dy });
  };

  const releaseAll = () => {
    held.clear();
    syncIntent();
  };

  /** Put the look cursor on the nearest thing worth looking at, or on the crawler. */
  const startLook = () => {
    releaseAll();
    const s = game.state;
    const me = leaderOf(s);
    const aim = aiming.peek();
    const targets = lookTargets(s);
    const inRange = aim ? targets.find((t) => chebyshev(t, me.pos) <= aim.range && !!Object.values(s.actors).find((a) => a.pos.x === t.x && a.pos.y === t.y && a.id !== me.id)) : targets[0];
    setLook(inRange ?? { ...me.pos });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // Match the character as well as the physical key, for non-US layouts.
    if (opts.devEnabled && (e.code === 'Backquote' || e.key === '`')) {
      e.preventDefault();
      consoleOpen.value = !consoleOpen.value;
      return;
    }
    if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    // The title screen has its own keys.
    if (screen.value === 'title') return;

    if (e.code === 'Escape') {
      const live = game.state.mode === 'explore' || game.state.mode === 'combat' || game.state.mode === 'intermission';
      if (paused.value) paused.value = false;
      else if (aiming.value || lookCursor.value) {
        aiming.value = null;
        setLook(null);
      } else if (activePanel.value) activePanel.value = null;
      else if (consoleOpen.value) consoleOpen.value = false;
      else if (leaderOf(game.state).path) game.dispatch({ type: 'CancelTravel', actorId: game.state.party.leader });
      else if (live && !e.repeat) paused.value = true;
      return;
    }
    // Nothing else happens while the pause menu is up.
    if (paused.value) return;
    if (e.code === 'KeyG' && tipQueue.value.length > 0) {
      if (!e.repeat) dismissTip();
      return;
    }

    const panel = e.key === '?' ? 'help' : PANEL_KEYS[e.code];
    if (panel) {
      e.preventDefault();
      activePanel.value = activePanel.value === panel ? null : panel;
      return;
    }
    // The ballot: 1, 2 and 3 put your followers behind an option.
    if (activePanel.value === 'vote' && /^Digit[123]$/.test(e.code)) {
      const option = game.state.poll?.options[Number(e.code.slice(5)) - 1];
      if (option && !e.repeat) game.dispatch({ type: 'PollLean', optionId: option.id });
      return;
    }
    // Panels sit over the map; movement waits until they are closed.
    if (activePanel.value) return;

    const mode = game.state.mode;
    // Look mode: the keyboard's mouse. X starts and stops it, move keys move the cursor, Tab jumps between
    // things worth looking at, Enter does what a click there would do.
    if (mode === 'explore' || mode === 'combat') {
      const look = lookCursor.value;
      if (e.code === 'KeyX') {
        e.preventDefault();
        if (e.repeat) return;
        if (look) setLook(null);
        else startLook();
        return;
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        const targets = lookTargets(game.state);
        if (targets.length === 0) {
          if (!look) startLook();
          return;
        }
        releaseAll();
        const at = look ? targets.findIndex((t) => t.x === look.x && t.y === look.y) : -1;
        const next = e.shiftKey ? (at <= 0 ? targets.length - 1 : at - 1) : (at + 1) % targets.length;
        setLook(targets[next]!);
        return;
      }
      if (look) {
        const step = MOVE_KEYS[e.code];
        if (step) {
          e.preventDefault();
          const f = game.state.floor;
          setLook({ x: Math.max(0, Math.min(f.width - 1, look.x + step[0])), y: Math.max(0, Math.min(f.height - 1, look.y + step[1])) });
          return;
        }
        if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
          e.preventDefault();
          if (e.repeat) return;
          setLook(null);
          confirmTile(game, look);
          return;
        }
      }
    } else if (lookCursor.value) setLook(null);
    if (mode === 'intermission') {
      // Between floors there is only the vote, the bids (both on the screen itself) and the way down.
      // The Rebrand takes Enter for itself until it is done.
      if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === '>') && !rebrandPending(game.state)) {
        e.preventDefault();
        if (!e.repeat) game.dispatch({ type: 'Continue' });
      }
      return;
    }
    if (e.code === 'KeyN' && (mode === 'dead' || mode === 'ended')) {
      // Back to the title screen: the next crawler gets a kit, and whatever this one left.
      screen.value = 'title';
      return;
    }
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === '>') {
      e.preventDefault();
      game.dispatch({ type: 'Descend', actorId: game.state.party.leader });
      return;
    }
    if (e.code === 'KeyZ') {
      if (!e.repeat) game.dispatch({ type: 'ToggleSneak', actorId: game.state.party.leader });
      return;
    }
    if (e.code === 'KeyP') {
      if (!e.repeat) game.dispatch({ type: 'PickLock', actorId: game.state.party.leader });
      return;
    }
    // Abilities: Shift and a number, in the order they were learned. Aimed ones wait for a click on the map.
    const slot = e.shiftKey ? /^Digit([1-9])$/.exec(e.code) : null;
    if (slot && (mode === 'explore' || mode === 'combat')) {
      e.preventDefault();
      if (e.repeat) return;
      const me = leaderOf(game.state);
      const known = me.abilities[Number(slot[1]) - 1];
      if (known) {
        if (aiming.value?.ability === known.id) aiming.value = null;
        else useAbilityOrAim(game, me.id, known.id);
        // Aimed from the keyboard: put a cursor on the likeliest target, so Enter can finish the job.
        if (aiming.value) startLook();
        else setLook(null);
      }
      return;
    }
    // Hotbar: keys 1 to 6 use the consumable in that place. Thrown ones wait for a click on the map.
    const digit = /^Digit([1-6])$/.exec(e.code);
    if (digit && (mode === 'explore' || mode === 'combat')) {
      e.preventDefault();
      if (e.repeat) return;
      const me = leaderOf(game.state);
      const item = hotbar(me)[Number(digit[1]) - 1];
      if (item) {
        if (aiming.value?.uid === item.uid) aiming.value = null;
        else useOrAim(game, me.id, item);
        if (aiming.value) startLook();
        else setLook(null);
      }
      return;
    }
    if (mode === 'combat') {
      // One press, one action. A held key never spends action points by itself.
      const step = MOVE_KEYS[e.code];
      if (step || e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      if (step || e.code === 'Space') {
        aiming.value = null;
        setLook(null);
      }
      const actorId = game.state.party.leader;
      if (step) game.dispatch({ type: 'CombatStep', actorId, dx: step[0], dy: step[1] });
      else if (e.code === 'Space') game.dispatch({ type: 'EndTurn', actorId });
      return;
    }
    if (MOVE_KEYS[e.code]) {
      e.preventDefault();
      aiming.value = null;
      if (!e.repeat) {
        held.add(e.code);
        syncIntent();
      }
      return;
    }
    // Out of a fight Space calls an ad break, or ends one. (In a fight it ends the turn, above.)
    if (e.code === 'Space' && mode === 'explore') {
      e.preventDefault();
      if (!e.repeat) adBreak.value = !adBreak.value;
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (held.delete(e.code)) syncIntent();
  };

  // Stop walking when a panel or the console takes over the keyboard.
  const stopEffect = effect(() => {
    if (activePanel.value || consoleOpen.value || paused.value || adBreak.value) releaseAll();
    // A panel over the map has the keyboard; the cursor under it would only be in the way.
    if ((activePanel.value || paused.value) && lookCursor.peek()) setLook(null);
  });

  // A fight takes the controls away; whatever was held has to be pressed again afterwards.
  const stopCombatWatch = game.events.on('CombatStarted', releaseAll);
  const stopLookReset = game.events.onAny((e) => {
    if (e.type === 'FloorEntered' || e.type === 'CrawlerDied' || e.type === 'RunStarted' || e.type === 'IntermissionStarted') {
      if (lookCursor.peek()) setLook(null);
      paused.value = false;
      adBreak.value = false;
    }
  });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', releaseAll);
  return () => {
    stopCombatWatch();
    stopLookReset();
    stopEffect();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', releaseAll);
  };
}
