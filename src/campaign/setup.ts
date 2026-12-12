/** Builds the simulation, environment and logs for a new run (sandbox or a scenario). */
import { createEnvironment, environmentFitness, type IslandEnvironment } from '../environment';
import { Simulation } from '../simulation/simulation';
import { CampaignRun } from './campaign';
import { RunLog } from './runLog';
import type { ScenarioDef } from './types';

export interface RunParts { sim: Simulation; env: IslandEnvironment; log: RunLog; campaign: CampaignRun | null }

export function createRun(seed: number, scenario: ScenarioDef | null = null): RunParts {
  const { points, env: envSetup, ...simSetup } = scenario?.setup ?? {};
  const env = createEnvironment({ ...envSetup, ...(points != null ? { interventionPoints: points } : {}) });
  const sim = new Simulation({ seed, ...simSetup }, { env, fitness: environmentFitness });
  const log = new RunLog(sim, env);
  const campaign = scenario ? new CampaignRun(scenario, sim, env, log) : null;
  return { sim, env, log, campaign };
}

/** Steps a run headlessly (tests and balance reports). */
export function stepDays(r: RunParts, days: number, perDay?: (r: RunParts) => void): void {
  const ticks = 20;
  for (let d = 0; d < days; d++) {
    for (let i = 0; i < ticks; i++) { r.sim.step(); r.log.observe(); r.campaign?.observe(); }
    perDay?.(r);
    if (r.sim.extinct) return;
  }
}
