import type { Game } from '../core/game';
import { serialize } from '../core/save';

/**
 * Autosave (docs/PRD.md section 9). A run is saved at its checkpoints: on
 * arriving at a floor, on walking into a safe room and at the intermission.
 * Closing the tab and coming back resumes from the last of those. A crawler
 * that dies, or finishes, has nothing left to resume.
 */
export interface SaveSlot {
  save(text: string): void;
  clear(): void;
}

export function attachAutosave(game: Game, slot: SaveSlot): () => void {
  let due = false;
  const stopEvents = game.events.onAny((e) => {
    if (e.type === 'FloorEntered' || e.type === 'SafeRoomEntered' || e.type === 'IntermissionStarted') due = true;
    else if (e.type === 'CrawlerDied' || e.type === 'RunCompleted') {
      due = false;
      slot.clear();
    }
  });
  // Written once the step has finished, so the save never catches the game halfway through something.
  const stopSettled = game.onSettled(() => {
    if (!due) return;
    due = false;
    const mode = game.state.mode;
    if (mode === 'explore' || mode === 'intermission') slot.save(serialize(game.state));
  });
  return () => {
    stopEvents();
    stopSettled();
  };
}
