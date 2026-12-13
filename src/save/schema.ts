/**
 * The save file. One run (sandbox or scenario) at a time, in localStorage.
 *
 * Bump SAVE_VERSION whenever a saved shape changes, and add a step to
 * MIGRATIONS that upgrades the previous version, so older saves keep loading.
 */
import type { SavedEnvironment } from '../environment';
import type { SavedSimulation } from '../simulation/simulation';
import type { SavedRunLog } from '../campaign/runLog';
import type { SavedCampaignRun } from '../campaign/campaign';
import type { SavedResearchLog } from '../research/log';
import type { JournalData } from '../research/journal';
import type { GameMode } from '../core/controls';
import type { ScenarioId } from '../campaign';
import { TICKS_PER_DAY } from '../simulation/types';

export const SAVE_VERSION = 1;
export const SAVE_APP = 'island-evolution';

/** What the player was looking at, so Continue drops them back in the same place. */
export interface SavedView {
  speed: number;
  camera: { x: number; y: number; z: number };
  selectedId: number | null;
  follow: boolean;
  firstHatchShown: boolean;
}

export interface SaveFileV1 {
  app: typeof SAVE_APP;
  version: 1;
  /** ISO time of writing (from the browser clock, for display only). */
  savedAt: string;
  mode: GameMode;
  sim: SavedSimulation;
  env: SavedEnvironment;
  log: SavedRunLog;
  research: SavedResearchLog;
  campaign: SavedCampaignRun | null;
  /** Research journal (JournalData). Optional so a save without one still loads: the journal starts fresh. */
  journal?: JournalData;
  view: SavedView;
}

export type SaveFile = SaveFileV1;

/** A few facts for the title screen's Continue button, readable without restoring the run. */
export interface SaveSummary {
  mode: GameMode;
  scenarioId: ScenarioId | null;
  day: number;
  population: number;
  extinct: boolean;
  savedAt: string;
}

export function summarise(f: SaveFile): SaveSummary {
  const last = f.sim.stats[f.sim.stats.length - 1];
  return {
    mode: f.mode, scenarioId: f.campaign?.scenarioId ?? null,
    day: Math.floor(f.sim.tick / TICKS_PER_DAY), population: last?.population ?? 0, extinct: f.sim.extinct, savedAt: f.savedAt,
  };
}

export class SaveError extends Error {
  constructor(readonly reason: 'corrupt' | 'newer' | 'unknown', message: string) { super(message); }
}

/** Upgrades from version n to n + 1, keyed by n. Empty while there is only version 1. */
const MIGRATIONS: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {};

/** Checks a parsed save and upgrades it to the current version. Throws SaveError if it cannot be used. */
export function migrate(raw: unknown): SaveFile {
  if (!raw || typeof raw !== 'object') throw new SaveError('corrupt', 'Save is not an object');
  let f = raw as Record<string, unknown>;
  if (f.app !== SAVE_APP) throw new SaveError('corrupt', 'Not an Island Evolution save');
  let v = f.version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new SaveError('corrupt', 'Save has no version');
  if (v > SAVE_VERSION) throw new SaveError('newer', `Save is version ${v}; this game reads up to ${SAVE_VERSION}`);
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) throw new SaveError('unknown', `No upgrade from save version ${v}`);
    f = { ...step(f), version: v + 1 };
    v++;
  }
  for (const k of ['sim', 'env', 'log', 'research', 'view'] as const) {
    if (!f[k] || typeof f[k] !== 'object') throw new SaveError('corrupt', `Save is missing ${k}`);
  }
  renameIsland(f);
  return f as unknown as SaveFile;
}

/** The island's name before it was renamed (December 2026). */
const OLD_ISLAND_NAME = 'Wren Island';
const ISLAND_NAME = 'Calder Island';

/**
 * Saves written before the rename keep the old island name in their timeline
 * text. Swap it on load. This changes text only, not the save's shape, so it
 * needs no version bump and runs for every version.
 */
function renameIsland(f: Record<string, unknown>): void {
  const moments = (f.research as { moments?: unknown }).moments;
  if (!Array.isArray(moments)) return;
  for (const m of moments as { title?: unknown; detail?: unknown }[]) {
    if (!m || typeof m !== 'object') continue;
    if (typeof m.title === 'string') m.title = m.title.replaceAll(OLD_ISLAND_NAME, ISLAND_NAME);
    if (typeof m.detail === 'string') m.detail = m.detail.replaceAll(OLD_ISLAND_NAME, ISLAND_NAME);
  }
}
