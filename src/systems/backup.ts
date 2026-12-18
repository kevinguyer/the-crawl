import { deserialize } from '../core/save';
import { emptyProfile, parseProfile, type Profile } from './profile';

/**
 * Export and import (docs/PRD.md sections 9 and 11). Everything this browser
 * remembers, in one file: lifetime progress, settings and the run in progress.
 * Browsers clear storage without asking; a file in the downloads folder is the
 * only copy that is really the player's.
 */
export const BACKUP_APP = 'the-crawl';
export const BACKUP_VERSION = 1;

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  savedAt: string;
  profile: Profile;
  /** Stored settings, as text, or null for the defaults. */
  settings: string | null;
  /** The autosaved run, as its own save text, or null if there is none. */
  run: string | null;
}

export function makeBackup(profile: Profile, settings: string | null, run: string | null, savedAt: string): string {
  const backup: Backup = { app: BACKUP_APP, version: BACKUP_VERSION, savedAt, profile: { ...profile, sinceBackup: 0 }, settings, run };
  return JSON.stringify(backup);
}

export type BackupResult = { ok: true; backup: Backup; runDropped: boolean } | { ok: false; reason: string };

/** Check a backup file before anything in the browser is overwritten with it. */
export function readBackup(text: string): BackupResult {
  let raw: Partial<Backup>;
  try {
    raw = JSON.parse(text) as Partial<Backup>;
  } catch {
    return { ok: false, reason: 'That file is not a backup: it could not be read at all.' };
  }
  if (!raw || typeof raw !== 'object' || raw.app !== BACKUP_APP) return { ok: false, reason: 'That file is not a backup of The Crawl.' };
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION) {
    return { ok: false, reason: 'That backup is from a newer version of the game than this one.' };
  }
  if (!raw.profile || typeof raw.profile !== 'object' || raw.profile.version !== 1) {
    return { ok: false, reason: 'That backup has no lifetime record in it.' };
  }
  const profile = { ...parseProfile(JSON.stringify(raw.profile)), sinceBackup: 0 };
  // A run that will not load is left out; the lifetime record is what matters.
  let run = typeof raw.run === 'string' ? raw.run : null;
  let runDropped = false;
  if (run !== null) {
    try {
      deserialize(run);
    } catch {
      run = null;
      runDropped = true;
    }
  }
  return {
    ok: true,
    runDropped,
    backup: {
      app: BACKUP_APP,
      version: BACKUP_VERSION,
      savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '',
      profile: { ...emptyProfile(), ...profile },
      settings: typeof raw.settings === 'string' ? raw.settings : null,
      run,
    },
  };
}

export function backupFileName(savedAt: string): string {
  return `the-crawl-backup-${savedAt.slice(0, 10)}.json`;
}
