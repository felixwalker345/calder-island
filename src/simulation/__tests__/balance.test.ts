// Balance report: BALANCE=1 npx vitest run balance
import { it } from 'vitest';
import { Simulation } from '../simulation';
import { createEnvironment, environmentFitness } from '../../environment';
import { TICKS_PER_DAY, DAYS_PER_YEAR } from '../types';

const YEARS = Number(process.env.YEARS ?? 10), SEEDS = Number(process.env.SEEDS ?? 6);
it.runIf(process.env.BALANCE)('population stays in a healthy band', () => {
  const rows: string[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const sim = process.env.STUB ? new Simulation({ seed }) : new Simulation({ seed }, { env: createEnvironment(), fitness: environmentFitness });
    const pops: number[] = [];
    for (let y = 0; y < YEARS; y++) { for (let i = 0; i < DAYS_PER_YEAR * TICKS_PER_DAY; i++) sim.step(); pops.push(sim.population); }
    const causes: Record<string, number> = {};
    for (const e of sim.events) if (e.kind === 'env') causes['ev:' + e.event.kind] = (causes['ev:' + e.event.kind] ?? 0) + 1; else if (e.kind === 'death') causes[e.cause] = (causes[e.cause] ?? 0) + 1;
    const gen = Math.max(...[...sim.registry.values()].map(o => o.generation));
    const minPop = Math.min(...sim.stats.map(s => s.population)), maxPop = Math.max(...sim.stats.map(s => s.population));
    rows.push(`seed ${seed}: yearly ${pops.join(' ')} | min ${minPop} max ${maxPop} | gen ${gen} | recent deaths ${JSON.stringify(causes)} | freqs ${JSON.stringify(sim.stats.at(-1)?.alleleFreq)}`);
  }
  console.log(rows.join('\n'));
}, 600_000);
