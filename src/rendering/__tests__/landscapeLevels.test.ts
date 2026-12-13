import { describe, expect, it } from 'vitest';
import { quietEnv, rngOf, runDays } from '../../environment/__tests__/helpers';
import type { IslandEnvironment } from '../../environment';
import type { InterventionKind } from '../../environment/types';
import { MAIN, REFERENCE, activeActions, habitatLevels, type MainHabitat } from '../landscapeLevels';

const levels = (env: IslandEnvironment, h: MainHabitat) => habitatLevels(h, env.habitatReport(h));
/** A quiet island in early summer with points to spend. */
function summerIsland() {
  const env = quietEnv({ interventionPoints: 100 }); const rng = rngOf(3);
  runDays(env, rng, 150);
  return { env, rng };
}
function act(kind: InterventionKind, h: MainHabitat, days: number) {
  const { env, rng } = summerIsland();
  const before = levels(env, h);
  expect(env.applyIntervention({ kind, habitat: h }).ok).toBe(true);
  runDays(env, rng, days);
  return { env, rng, before, after: levels(env, h) };
}

describe('island view levels follow the environment', () => {
  it('reference year matches the default island', () => {
    const env = quietEnv(); const rng = rngOf(3);
    runDays(env, rng, 120);
    const sum: Record<string, number[]> = {};
    runDays(env, rng, 720, () => { for (const h of MAIN) { const r = env.habitatReport(h); const s = (sum[h] ??= [0, 0, 0, 0, 0]); s[0] += r.vegetation; s[1] += r.moisture; s[2] += r.groundColour; s[3] += r.meanFood; s[4]++; } });
    for (const h of MAIN) {
      const [v, m, g, f, n] = sum[h], ref = REFERENCE[h];
      expect(Math.abs(v / n - ref.vegetation)).toBeLessThan(0.05);
      expect(Math.abs(m / n - ref.moisture)).toBeLessThan(0.06);
      expect(Math.abs(g / n - ref.groundColour)).toBeLessThan(0.05);
      expect(Math.abs(f / n - ref.food) / ref.food).toBeLessThan(0.1);
    }
  });

  it('a normal island shows almost nothing', () => {
    const { env } = summerIsland();
    for (const h of MAIN) { const l = levels(env, h); expect(l.brown).toBeLessThan(0.15); expect(l.dry).toBeLessThan(0.3); expect(l.flood).toBe(0); expect(l.plants).toBeGreaterThan(0.85); }
  });

  it('goats thin and brown the grass, and it recovers after they leave', () => {
    const { env, rng, after } = act('graze', 'grassland', 25);
    expect(after.brown).toBeGreaterThan(0.5);
    expect(after.plants).toBeLessThan(0.5);
    runDays(env, rng, 70);
    const later = levels(env, 'grassland');
    expect(later.brown).toBeLessThan(0.25);
    expect(later.plants).toBeGreaterThan(0.75);
  });

  it('a dam dries the wetland out', () => {
    const { after } = act('drain', 'wetland', 15);
    expect(after.dry).toBeGreaterThan(0.9);
    expect(after.brown).toBeGreaterThan(0.6);
  });

  it('trapping clears the insects and scattering food brings more', () => {
    expect(act('cullInsects', 'woodland', 2).after.insects).toBeLessThan(0.6);
    expect(act('supplementFood', 'woodland', 2).after.insects).toBeGreaterThan(1.3);
  });

  it('a much drier climate in the sandbox browns and dries the island', () => {
    const { env, rng } = summerIsland();
    env.setClimateBias({ rain: -0.8 });
    runDays(env, rng, 40);
    const l = levels(env, 'grassland');
    expect(l.dry).toBeGreaterThan(0.5);
    expect(l.brown).toBeGreaterThan(0.3);
  });

  it('a much colder climate frosts the uplands in winter', () => {
    const env = quietEnv(); const rng = rngOf(3);
    env.setClimateBias({ temp: -6 });
    runDays(env, rng, 105);
    expect(env.season).toBe('winter');
    expect(levels(env, 'uplands').frost).toBeGreaterThan(0.5);
  });

  it('lists the actions under way with how far through they are', () => {
    const { env, rng } = summerIsland();
    env.applyIntervention({ kind: 'restoreVegetation', habitat: 'grassland' });
    env.applyIntervention({ kind: 'firebreak' });
    runDays(env, rng, 10);
    const a = activeActions(env);
    expect(a.find(x => x.kind === 'restoreVegetation')).toMatchObject({ habitat: 'grassland' });
    expect(a.find(x => x.kind === 'restoreVegetation')!.elapsed).toBeCloseTo(0.5, 1);
    expect(a.find(x => x.kind === 'firebreak')).toMatchObject({ habitat: null });
    runDays(env, rng, 15);
    expect(activeActions(env).some(x => x.kind === 'restoreVegetation')).toBe(false);
  });
});
