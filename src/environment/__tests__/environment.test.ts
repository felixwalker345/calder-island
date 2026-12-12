import { createEnvironment, restoreEnvironment } from '..';
import { getIsland } from '../../world/island';
import { DT, rngOf, runDays } from './helpers';

describe('determinism and saves', () => {
  it('same seed gives the same environment, step by step', () => {
    const a = createEnvironment(), b = createEnvironment();
    const ra = rngOf(42), rb = rngOf(42);
    runDays(a, ra, 360);
    runDays(b, rb, 360);
    expect(JSON.stringify(a.toJSON())).toBe(JSON.stringify(b.toJSON()));
  });

  it('different seeds give different weather', () => {
    const a = createEnvironment(), b = createEnvironment();
    runDays(a, rngOf(1), 60);
    runDays(b, rngOf(2), 60);
    expect(a.temperature).not.toBe(b.temperature);
  });

  it('a restored save continues exactly like the original', () => {
    const a = createEnvironment();
    const rng = rngOf(7);
    runDays(a, rng, 200);
    const saved = JSON.parse(JSON.stringify(a.toJSON()));
    const b = restoreEnvironment(saved);
    const rb = rngOf(0);
    rb.setState(rng.getState());
    runDays(a, rng, 100);
    runDays(b, rb, 100);
    expect(JSON.stringify(b.toJSON())).toBe(JSON.stringify(a.toJSON()));
  });

  it('runs fast: a game year in well under a second', () => {
    const env = createEnvironment();
    const rng = rngOf(9);
    const t = performance.now();
    runDays(env, rng, 120);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe('EnvironmentModel contract', () => {
  const island = getIsland();
  const landPoint = (habitat: string) => {
    for (let y = 20; y < island.height; y += 17) for (let x = 20; x < island.width; x += 17)
      if (island.isWalkable(x, y) && island.habitatAt(x, y) === habitat) return { x, y };
    throw new Error('no point');
  };

  it('conditionsAt reports the habitat and sane values', () => {
    const env = createEnvironment();
    for (const h of ['grassland', 'woodland', 'uplands', 'wetland'] as const) {
      const p = landPoint(h);
      const c = env.conditionsAt(p.x, p.y);
      expect(c.habitat).toBe(h);
      expect(c.food).toBeGreaterThanOrEqual(0);
      expect(c.food).toBeLessThanOrEqual(env.options.foodScale);
      for (const k of ['vegetation', 'shelter', 'exposure', 'groundColour', 'moisture'] as const) {
        expect(c[k]).toBeGreaterThanOrEqual(0);
        expect(c[k]).toBeLessThanOrEqual(1);
      }
    }
    expect(env.conditionsAt(5, 5).habitat).toBe('sea');
    expect(env.conditionsAt(5, 5).food).toBe(0);
  });

  it('consumeFood never gives more than is there, and food regrows', () => {
    const env = createEnvironment({ randomEvents: false });
    const p = landPoint('wetland');
    const before = env.conditionsAt(p.x, p.y).food;
    expect(before).toBeGreaterThan(0.2);
    const eaten = env.consumeFood(p.x, p.y, 5);
    expect(eaten).toBeCloseTo(before, 6);
    expect(env.conditionsAt(p.x, p.y).food).toBe(0);
    expect(env.consumeFood(p.x, p.y, 0.5)).toBe(0);
    runDays(env, rngOf(1), 5);
    expect(env.conditionsAt(p.x, p.y).food).toBeGreaterThan(0.1);
  });

  it('findFood returns a walkable point in range with enough food', () => {
    const env = createEnvironment();
    const p = landPoint('grassland');
    const f = env.findFood(p.x, p.y, 120, 0.2)!;
    expect(f).not.toBeNull();
    expect(Math.hypot(f.x - p.x, f.y - p.y)).toBeLessThanOrEqual(120);
    expect(island.isWalkable(f.x, f.y)).toBe(true);
    expect(env.conditionsAt(f.x, f.y).food).toBeGreaterThanOrEqual(0.2);
    expect(env.findFood(p.x, p.y, 120, 2)).toBeNull();
  });

  it('snapshot has every land habitat and values in range', () => {
    const env = createEnvironment();
    env.step(DT, rngOf(1));
    const s = env.snapshot();
    expect(Object.keys(s.habitats).sort()).toEqual(['beach', 'grassland', 'uplands', 'wetland', 'woodland']);
    expect(s.rainfall).toBeGreaterThanOrEqual(0);
    expect(s.rainfall).toBeLessThanOrEqual(1);
    expect(typeof s.raining).toBe('boolean');
    expect(s.interventionPoints).toBeGreaterThan(0);
  });

  it('step returns the events that started in that step', () => {
    const env = createEnvironment();
    const rng = rngOf(11);
    let started = 0;
    for (let i = 0; i < 20 * 600; i++) started += env.step(DT, rng).length;
    expect(started).toBe(env.eventLog.length + env.activeEvents.length);
    expect(started).toBeGreaterThan(0);
  });
});
