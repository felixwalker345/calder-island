/**
 * Campaign progress kept in localStorage: best stars per scenario and which
 * scenarios are open. The first scenario is always open; each success opens the next.
 */
import { SCENARIOS } from './scenarios';
import type { ScenarioId } from './types';

export interface CampaignProgress { version: 1; best: Partial<Record<ScenarioId, number>> }

export interface KeyValueStore { getItem(k: string): string | null; setItem(k: string, v: string): void }

const KEY = 'island-evolution.campaign';

function store(): KeyValueStore | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export function loadProgress(s: KeyValueStore | null = store()): CampaignProgress {
  try {
    const raw = s?.getItem(KEY);
    const p = raw ? JSON.parse(raw) : null;
    if (p && p.version === 1 && typeof p.best === 'object') return p;
  } catch { /* corrupt or blocked storage: start fresh */ }
  return { version: 1, best: {} };
}

/** Records a finished scenario; keeps the best star count. Returns the new progress. */
export function recordResult(id: ScenarioId, stars: number, s: KeyValueStore | null = store()): CampaignProgress {
  const p = loadProgress(s);
  if (stars > (p.best[id] ?? 0)) p.best[id] = stars;
  try { s?.setItem(KEY, JSON.stringify(p)); } catch { /* private mode: progress lasts the session only */ }
  return p;
}

export function isUnlocked(p: CampaignProgress, id: ScenarioId): boolean {
  const i = SCENARIOS.findIndex(x => x.id === id);
  return i <= 0 || (p.best[SCENARIOS[i - 1].id] ?? 0) > 0;
}

export const totalStars = (p: CampaignProgress) => Object.values(p.best).reduce((a, b) => a + (b ?? 0), 0);
