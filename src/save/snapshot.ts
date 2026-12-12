/** Turns a live run into a SaveFile and back. Headless: no DOM, no storage. */
import { environmentFitness, restoreEnvironment } from '../environment';
import { Simulation } from '../simulation/simulation';
import { CampaignRun, RunLog, scenarioById, type RunParts } from '../campaign';
import { ResearchLog } from '../research/log';
import { Journal } from '../research/journal';
import type { GameMode } from '../core/controls';
import { migrate, SAVE_APP, SAVE_VERSION, SaveError, type SaveFile, type SavedView } from './schema';

/** One run: the simulation and everything that watches it. */
export interface RunState extends RunParts { research: ResearchLog }

export const DEFAULT_VIEW: SavedView = { speed: 1, camera: { x: 800, y: 500, z: 0 }, selectedId: null, follow: false, firstHatchShown: false };

export function captureRun(r: RunState, mode: GameMode, view: SavedView = DEFAULT_VIEW, savedAt = new Date(0).toISOString()): SaveFile {
  return {
    app: SAVE_APP, version: SAVE_VERSION, savedAt, mode,
    sim: r.sim.toJSON(), env: r.env.toJSON(), log: r.log.toJSON(), research: r.research.toJSON(),
    campaign: r.campaign?.toJSON() ?? null,
    journal: r.research.journal.toJSON(),
    view: structuredClone(view),
  };
}

/** Rebuilds a run from a save (any supported version). Throws SaveError if the save cannot be used. */
export function restoreRun(raw: unknown): { run: RunState; file: SaveFile } {
  const f = migrate(raw);
  try {
    const env = restoreEnvironment(f.env);
    const sim = new Simulation({}, { env, fitness: environmentFitness, saved: f.sim });
    const log = new RunLog(sim, env); log.load(f.log);
    let campaign: CampaignRun | null = null;
    if (f.campaign) {
      const def = scenarioById(f.campaign.scenarioId);
      if (!def) throw new SaveError('corrupt', `Unknown scenario ${f.campaign.scenarioId}`);
      campaign = new CampaignRun(def, sim, env, log); campaign.load(f.campaign);
    }
    const research = ResearchLog.fromJSON(f.research);
    // a save from before the journal existed has none: it starts fresh
    research.journal = Journal.fromJSON(structuredClone(f.journal));
    return { run: { sim, env, log, campaign, research }, file: f };
  } catch (e) {
    if (e instanceof SaveError) throw e;
    throw new SaveError('corrupt', `Save could not be restored: ${(e as Error).message}`);
  }
}
