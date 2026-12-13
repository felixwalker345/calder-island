/**
 * Keeps the sandbox editor's values and named presets in localStorage, and
 * turns presets into a file and back. Headless: the store is passed in.
 */
import type { SaveStore } from '../save/storage';
import { param, PARAMS, clampTo, type Overrides } from './registry';

export const TUNING_KEY = 'island-evolution.tuning';
const FILE_KIND = 'calder-island-tuning';

export interface TuningState {
  /** The values in use on sandbox islands (only those that differ from the defaults). */
  current: Overrides;
  presets: Record<string, Overrides>;
}

const empty = (): TuningState => ({ current: {}, presets: {} });

/** Keeps known ids with finite numbers, clamped to their range. */
export function cleanOverrides(raw: unknown): Overrides {
  const out: Overrides = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const p = param(id);
    if (p && typeof v === 'number' && Number.isFinite(v)) out[id] = clampTo(p, v);
  }
  return out;
}

export function loadTuning(store: SaveStore | null): TuningState {
  if (!store) return empty();
  try {
    const raw = store.getItem(TUNING_KEY);
    if (!raw) return empty();
    const j = JSON.parse(raw) as Partial<TuningState>;
    const presets: Record<string, Overrides> = {};
    for (const [name, o] of Object.entries(j.presets ?? {})) presets[name] = cleanOverrides(o);
    return { current: cleanOverrides(j.current), presets };
  } catch { return empty(); }
}

export function storeTuning(store: SaveStore | null, s: TuningState): boolean {
  if (!store) return false;
  try { store.setItem(TUNING_KEY, JSON.stringify(s)); return true; } catch { return false; }
}

/** A preset as a small, readable JSON file. Includes labels so a person can read it. */
export function presetToFile(name: string, o: Overrides): string {
  const values = Object.fromEntries(Object.entries(o).map(([id, v]) => [id, v]));
  const notes = Object.fromEntries(Object.keys(o).map(id => {
    const p = param(id)!;
    return [id, `${p.section ? p.section + ': ' : ''}${p.label} (default ${p.default})`];
  }));
  return JSON.stringify({ kind: FILE_KIND, version: 1, name, values, notes }, null, 2);
}

/** Reads a preset file. Throws with a readable message if it is not one. */
export function presetFromFile(text: string): { name: string; values: Overrides; skipped: number } {
  let j: { kind?: string; name?: unknown; values?: unknown };
  try { j = JSON.parse(text); } catch { throw new Error('That file is not a tuning preset (it is not valid JSON).'); }
  if (j?.kind !== FILE_KIND) throw new Error('That file is not a Calder Island tuning preset.');
  const values = cleanOverrides(j.values);
  const total = j.values && typeof j.values === 'object' ? Object.keys(j.values).length : 0;
  return { name: typeof j.name === 'string' && j.name.trim() ? j.name.trim().slice(0, 40) : 'Imported', values, skipped: total - Object.keys(values).length };
}

/** Every parameter id, for tests and tooling. */
export const ALL_IDS = PARAMS.map(p => p.id);
