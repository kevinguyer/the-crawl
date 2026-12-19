import { signal } from '@preact/signals';
import type { Game } from '../core/game';
import { leaderOf } from '../core/types';
import { settings } from './settings';

/**
 * First-run onboarding (docs/PRD.md section 7): BARKER explains the job, once,
 * to somebody it plainly thinks should not need telling. Each tip waits for
 * the moment it is about. Tips are screen furniture only: they never touch the
 * game, so a seed is the same run with them on or off.
 */

export interface Tip {
  id: string;
  text: string;
}

interface TipDef {
  id: string;
  text: string;
}

/** In the order a first floor usually asks for them. */
export const TIPS: TipDef[] = [
  {
    id: 'move',
    text: "Orientation, because legal insists. You are the @. Arrows or WASD walk; clicking a tile walks there for you. Somewhere on this floor is a stairwell, marked >. Be standing on it before the clock up top runs out, or go down with the floor. That is the entire job.",
  },
  {
    id: 'look',
    text: "Point the mouse at anything, or press X and move the cursor, and the panel on the right says what it is. M is the map. ? is the whole manual, which you will not read.",
  },
  {
    id: 'break',
    text: "Need a minute to read? Space calls an ad break: the clock stops, the audience goes for a piss and nothing moves until you do. Opening any panel does the same, so read your loot, read the log (L), read me. I am worth reading.",
  },
  {
    id: 'spotted',
    text: "That is a mob, and it has not noticed you. A z means it is asleep, a ! means it is coming. Z makes you sneak. Hit something that has not seen you and you get the first round free. I recommend it. So does it not.",
  },
  {
    id: 'combat',
    text: "A fight. The clock stops, so think for once. You have action points: a step costs 1, hitting costs more. Walk into a thing or click it to hit it. Space ends your turn, and AP you did not spend blocks a little damage. X then Tab picks targets if you have lost your mouse.",
  },
  {
    id: 'telegraph',
    text: "See the hatched tiles? Something large is about to land on them. Be standing somewhere else when your turn ends. I should not have to say this.",
  },
  {
    id: 'hurt',
    text: "You are leaking. Keys 1 to 6 use what is on your hotbar, bottom right; anything that mends you is worth the action points. Or step into a safe room: a fight cannot follow you in.",
  },
  {
    id: 'box',
    text: "You have been awarded a box. Boxes only open in a safe room, the one with the outlined floor, and if you die holding them they are void. B, once you are in there, and take your time: nothing moves while a panel is open.",
  },
  {
    id: 'pickup',
    text: "You picked something up. I opens the bag: Enter puts a thing on or uses it. Gear you are not wearing is doing nothing for you. Rather like you, for my numbers.",
  },
  {
    id: 'level',
    text: "A level. C, and spend the points; they do nothing sitting there. Every third level there is a perk to pick as well.",
  },
  {
    id: 'safe',
    text: "A safe room. The clock stops, nothing can come in, B opens your boxes, and E has a shop, a workbench and one rest on the bed. The audience hates it in here, so do not move in.",
  },
  {
    id: 'stairs',
    text: "A stairwell. Stand on it and press Enter to go down. Going early leaves loot behind. Going late leaves you behind. The stairs do not care which.",
  },
  {
    id: 'locked',
    text: "Locked. It wants the key with the same shape and colour, which is lying about on this floor somewhere. Or stand next to it and press P and try your luck with the lock.",
  },
  {
    id: 'timer',
    text: "The floor is closing. The edges go first and they are not slow. Stairwell, now. M shows where you have been; yellow is a way down.",
  },
];

const BY_ID = new Map(TIPS.map((t) => [t.id, t]));

/** Which side of the map the card sits on: whichever one the crawler is not. */
export const tipSide = signal<'left' | 'right'>('left');

/** The tip on screen, and the ones waiting behind it. */
export const tipQueue = signal<Tip[]>([]);

const shown = new Set<string>();

function offer(id: string): void {
  if (!settings.peek().tips || shown.has(id)) return;
  const def = BY_ID.get(id);
  if (!def) return;
  shown.add(id);
  tipQueue.value = [...tipQueue.peek(), { id, text: def.text }];
}

/** Close the tip on screen. */
export function dismissTip(): void {
  tipQueue.value = tipQueue.peek().slice(1);
}

/** No more tips, now or later. They can be turned back on in the options. */
export function stopTips(): void {
  tipQueue.value = [];
  settings.value = { ...settings.peek(), tips: false };
}

/** Start the tips over, for somebody who turned them back on. */
export function resetTips(): void {
  shown.clear();
  tipQueue.value = [];
}

export function attachTips(game: Game, hooks: { say?: (text: string) => void } = {}): () => void {
  const tell = (id: string) => {
    const before = tipQueue.peek().length;
    offer(id);
    if (tipQueue.peek().length > before) hooks.say?.(BY_ID.get(id)!.text);
  };
  return game.events.onAny((e) => {
    if (!settings.peek().tips) return;
    switch (e.type) {
      case 'RunStarted':
        resetTips();
        tell('move');
        tell('look');
        tell('break');
        break;
      case 'MobSpotted':
        if (game.state.mode === 'explore') tell('spotted');
        break;
      case 'CombatStarted':
        tell('combat');
        break;
      case 'TelegraphStarted':
        tell('telegraph');
        break;
      case 'AttackHit':
      case 'ActorDamaged': {
        const me = leaderOf(game.state);
        if (e.targetIsParty && me.hp > 0 && me.hp < me.hpMax * 0.5) tell('hurt');
        break;
      }
      case 'BoxAwarded':
        tell('box');
        break;
      case 'PickedUp':
        if (e.pickup.kind === 'item') tell('pickup');
        break;
      case 'LevelUp':
        tell('level');
        break;
      case 'SafeRoomEntered':
        tell('safe');
        break;
      case 'StairsReached':
        tell('stairs');
        break;
      case 'DoorLockedBump':
        tell('locked');
        break;
      case 'TimerWarning':
        tell('timer');
        break;
      case 'RunSummary':
        // One run of being told is enough for anybody. Options turns them back on.
        tipQueue.value = [];
        settings.value = { ...settings.peek(), tips: false };
        break;
      default:
    }
  });
}
