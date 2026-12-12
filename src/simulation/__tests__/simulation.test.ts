import { describe, expect, it } from 'vitest';
import { Simulation } from '../simulation';
import { StubEnvironment } from '../envStub';
import { TICKS_PER_DAY, DAYS_PER_YEAR } from '../types';

const run = (sim: Simulation, days: number) => { for (let i = 0; i < days * TICKS_PER_DAY; i++) sim.step(); };

describe('Simulation', () => {
  it('is deterministic for a given seed', () => {
    const a = new Simulation({ seed: 7 }), b = new Simulation({ seed: 7 });
    run(a, 60); run(b, 60);
    const sig = (s: Simulation) => s.organisms.map(o => `${o.id}:${o.pos.x.toFixed(3)},${o.pos.y.toFixed(3)}:${o.genotype.G.join('')}${o.genotype.L.join('')}${o.genotype.T.join('')}:${o.stage}`).join('|');
    expect(sig(a)).toBe(sig(b));
    expect(a.rng.getState()).toBe(b.rng.getState());
  });

  it('breeds, hatches and only passes on parental alleles (apart from logged mutations)', () => {
    const sim = new Simulation({ seed: 11 });
    run(sim, DAYS_PER_YEAR);
    const kids = [...sim.registry.values()].filter(o => o.motherId != null);
    expect(kids.length).toBeGreaterThan(10);
    const mutated = new Set(sim.events.filter(e => e.kind === 'mutation').map(e => (e as { id: number }).id));
    for (const k of kids) {
      if (mutated.has(k.id)) continue;
      const m = sim.get(k.motherId)!, f = sim.get(k.fatherId)!;
      for (const locus of ['G', 'L', 'T'] as const) {
        expect(m.genotype[locus]).toContain(k.genotype[locus][0]);
        expect(f.genotype[locus]).toContain(k.genotype[locus][1]);
      }
      expect(k.generation).toBe(Math.max(m.generation, f.generation) + 1);
    }
    expect(sim.stats.some(s => s.births > 0)).toBe(true);
  });

  it('can go extinct when food is scarce', () => {
    const sim = new Simulation({ seed: 3 }, { env: new StubEnvironment({ foodScale: 0.03, regrowth: 0.02 }) });
    run(sim, DAYS_PER_YEAR * 3);
    expect(sim.extinct).toBe(true);
    expect(sim.events.some(e => e.kind === 'death' && e.cause === 'starvation')).toBe(true);
  });

  it('keeps phenotype in step with genotype', () => {
    const sim = new Simulation({ seed: 5 });
    run(sim, 30);
    for (const o of sim.organisms) expect(o.phenotype.colour).toBe(o.genotype.G.includes('G') ? 'green' : 'brown');
  });
});
