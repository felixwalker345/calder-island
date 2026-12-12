/**
 * The one save slot in localStorage. Writing never throws: a full or blocked
 * store leaves the previous save in place and reports why, so the game can say so.
 */
import { decode, encode } from './codec';
import { SaveError, summarise, type SaveFile, type SaveSummary } from './schema';

export const SAVE_KEY = 'island-evolution.save';

export interface SaveStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export type WriteResult =
  | { ok: true; chars: number; compacted: boolean }
  | { ok: false; reason: 'quota' | 'unavailable' | 'error'; message: string };

export function browserStore(): SaveStore | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    // Safari private mode and blocked storage can expose localStorage but refuse writes
    const probe = SAVE_KEY + '.probe';
    localStorage.setItem(probe, '1'); localStorage.removeItem(probe);
    return localStorage;
  } catch { return null; }
}

/** Browsers name a full store differently (Chrome and Safari: QuotaExceededError, old Firefox: NS_ERROR_DOM_QUOTA_REACHED). */
export function isQuotaError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const { name, code } = e as { name?: string; code?: number };
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014;
}

/**
 * Writes the save. If the store is full, tries again with a slimmer save
 * (older research history thinned out); if that is still too big, the
 * previous save is left as it was.
 */
export function writeSave(file: SaveFile, store: SaveStore | null): WriteResult {
  if (!store) return { ok: false, reason: 'unavailable', message: 'This browser is not letting the game store data.' };
  let text = encode(file);
  for (let attempt = 0; ; attempt++) {
    try {
      store.setItem(SAVE_KEY, text);
      return { ok: true, chars: text.length, compacted: attempt > 0 };
    } catch (e) {
      if (!isQuotaError(e)) return { ok: false, reason: 'error', message: (e as Error)?.message ?? String(e) };
      const slimmer = attempt < 3 ? compact(file, attempt) : null;
      if (!slimmer) return { ok: false, reason: 'quota', message: 'Browser storage is full.' };
      file = slimmer; text = encode(file);
    }
  }
}

export type ReadResult =
  | { ok: true; file: unknown; summary: SaveSummary }
  | { ok: false; reason: 'none' | 'corrupt' | 'newer' | 'unknown'; message: string };

/** Reads and checks the save without restoring the run (for the title screen). */
export function readSave(store: SaveStore | null, check: (raw: unknown) => SaveFile): ReadResult {
  let text: string | null = null;
  try { text = store?.getItem(SAVE_KEY) ?? null; } catch { /* blocked storage */ }
  if (!text) return { ok: false, reason: 'none', message: 'No saved island.' };
  try {
    const raw = decode(text);
    return { ok: true, file: raw, summary: summarise(check(raw)) };
  } catch (e) {
    if (e instanceof SaveError) return { ok: false, reason: e.reason, message: e.message };
    return { ok: false, reason: 'corrupt', message: 'The saved island could not be read.' };
  }
}

export function clearSave(store: SaveStore | null): void {
  try { store?.removeItem(SAVE_KEY); } catch { /* nothing to do */ }
}

/**
 * Slimmer copies of a save for a full store. Only history the player reads
 * back in charts is thinned; nothing the simulation needs to carry on is touched,
 * so a compacted save still continues exactly like the full one.
 *   level 0: keep every other research day older than the last year
 *   level 1: keep one research day in four older than the last year, and drop old event history
 *   level 2: keep one research day in eight overall, plus the last 30 days
 */
export function compact(file: SaveFile, level: number): SaveFile | null {
  const days = file.research.days;
  const keepTail = level >= 2 ? 30 : 120;
  const every = [2, 4, 8][level];
  if (!every) return null;
  const cut = Math.max(0, days.length - keepTail);
  const thinned = days.filter((_d, i) => i >= cut || i === 0 || i % every === 0);
  const out: SaveFile = { ...file, research: { ...file.research, days: thinned } };
  if (level >= 1) out.sim = { ...file.sim, events: file.sim.events.slice(-50) };
  return out;
}
