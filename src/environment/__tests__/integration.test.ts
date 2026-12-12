import { Simulation } from '../../simulation/simulation';
import { createEnvironment, environmentFitness } from '..';

describe('running inside the simulation', () => {
  it('drives a living population for a game year with selection switched on', () => {
    const env = createEnvironment();
    const sim = new Simulation({ seed: 5 }, { env, fitness: environmentFitness });
    for (let i = 0; i < 120 * 20; i++) sim.step();
    expect(sim.population).toBeGreaterThan(0);
    expect(sim.snapshot().env.habitats.grassland.vegetation).toBeGreaterThan(0);
  });
});
