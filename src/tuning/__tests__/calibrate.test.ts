// Calibration report: CALIBRATE=1 [OVERRIDES='{"id":value}'] [SEEDS=5] npx vitest run src/tuning/__tests__/calibrate --disableConsoleIntercept
// Runs every campaign scenario with no player help, and a 6-year sandbox island, with the given tuning overrides.
import { it } from 'vitest';
import { SCENARIOS } from '../../campaign/scenarios';
import { createRun, stepDays } from '../../campaign/setup';
import { applyOverrides, resetAll } from '../registry';

const SEEDS = Number(process.env.SEEDS ?? 5);
const OVR = JSON.parse(process.env.OVERRIDES ?? '{}');
it.runIf(process.env.CALIBRATE)('calibration report', () => {
  const out: string[] = [`overrides ${JSON.stringify(OVR)}`];
  for (const def of SCENARIOS.filter(s => !process.env.ONLY || s.id === process.env.ONLY)) {
    let wins = 0; const req: Record<string, number> = {}; const pops: number[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      resetAll(); applyOverrides(OVR);
      const r = createRun(seed, def); r.campaign!.begin(); stepDays(r, def.durationDays + 1);
      const v = r.campaign!.view(); if (v.status === 'won') wins++;
      pops.push(r.sim.population);
      for (const o of v.objectives) req[o.id] = (req[o.id] ?? 0) + (o.done ? 1 : 0);
    }
    out.push(`${def.id.padEnd(15)} won ${wins}/${SEEDS} | ${Object.entries(req).map(([k, n]) => `${k} ${n}`).join(', ')} | end pops ${pops.join(' ')}`);
  }
  if (!process.env.ONLY) for (let seed = 1; seed <= Math.min(3, SEEDS); seed++) {
    resetAll(); applyOverrides(OVR);
    const r = createRun(100 + seed, null); const years: number[] = [];
    const f0 = { ...r.sim.stats[0].alleleFreq };
    for (let y = 0; y < 6; y++) { stepDays(r, 120); years.push(r.sim.population); }
    const pop = r.sim.stats.map(s => s.population);
    const f = r.sim.stats.at(-1)!.alleleFreq;
    const gen = Math.max(...r.sim.organisms.map(o => o.generation));
    out.push(`sandbox ${seed}: yearly ${years.join(' ')} min ${Math.min(...pop)} max ${Math.max(...pop)} gen ${gen} | deaths ${JSON.stringify(r.log.deathsByCause)} | G ${f0.G?.toFixed(2)}→${f.G?.toFixed(2)} L ${f0.L?.toFixed(2)}→${f.L?.toFixed(2)} T ${f0.T?.toFixed(2)}→${f.T?.toFixed(2)}`);
  }
  resetAll();
  console.log(out.join('\n'));
}, 900_000);
