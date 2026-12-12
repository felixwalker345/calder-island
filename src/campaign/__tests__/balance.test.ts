// Campaign balance report: BALANCE=1 npx vitest run campaign/__tests__/balance
import { it } from 'vitest';
import { SCENARIOS } from '../scenarios';
import { createRun, stepDays } from '../setup';

const SEEDS = Number(process.env.SEEDS ?? 5);
it.runIf(process.env.BALANCE)('scenarios are winnable without help but not trivially', () => {
  const rows: string[] = [];
  for (const def of SCENARIOS.filter(s => !process.env.ONLY || s.id === process.env.ONLY)) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = createRun(seed, def);
      r.campaign!.begin();
      stepDays(r, def.durationDays + 1);
      const v = r.campaign!.view();
      rows.push(`${def.id} seed ${seed}: ${v.status} day ${v.day} pop ${r.sim.population} | ${v.objectives.map(o => `${o.id}:${o.done ? 'Y' : 'n'}(${o.detail ?? ''})`).join(' ')} | ${JSON.stringify(r.log.deathsByCause)}`);
    }
  }
  console.log(rows.join('\n'));
}, 900_000);
