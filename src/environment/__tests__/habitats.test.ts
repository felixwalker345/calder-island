import { HABITATS } from '../config';
import { MAIN_HABITATS } from '../types';
import { quietEnv, rngOf, runDays } from './helpers';

describe('habitats', () => {
  it('has four main habitats with distinct properties', () => {
    expect(MAIN_HABITATS).toEqual(['woodland', 'grassland', 'uplands', 'wetland']);
    const keys = ['baseFood', 'shelter', 'exposure', 'complexity', 'tempAmplitude'] as const;
    for (let i = 0; i < MAIN_HABITATS.length; i++)
      for (let j = i + 1; j < MAIN_HABITATS.length; j++) {
        const a = HABITATS[MAIN_HABITATS[i]], b = HABITATS[MAIN_HABITATS[j]];
        expect(keys.some(k => Math.abs(a[k] - b[k]) > 0.1)).toBe(true);
      }
  });

  it('matches the design: wetland richest, woodland best shelter, grassland most exposed', () => {
    const max = (k: 'baseFood' | 'shelter' | 'exposure') =>
      MAIN_HABITATS.reduce((best, h) => (HABITATS[h][k] > HABITATS[best][k] ? h : best));
    expect(max('baseFood')).toBe('wetland');
    expect(max('shelter')).toBe('woodland');
    expect(max('exposure')).toBe('grassland');
  });

  it('every main habitat has food cells on the island map', () => {
    const env = quietEnv();
    for (const h of MAIN_HABITATS) expect(env.grid.cellsOf[h].length).toBeGreaterThan(50);
  });

  it('uplands have the most extreme temperatures, woodland the mildest', () => {
    const env = quietEnv();
    const rng = rngOf(1);
    const lo: Record<string, number> = {}, hi: Record<string, number> = {};
    runDays(env, rng, 120, () => {
      for (const h of MAIN_HABITATS) {
        const t = env.habitatReport(h).temperature;
        lo[h] = Math.min(lo[h] ?? Infinity, t);
        hi[h] = Math.max(hi[h] ?? -Infinity, t);
      }
    });
    const range = (h: string) => hi[h] - lo[h];
    for (const h of ['woodland', 'grassland', 'wetland']) expect(range('uplands')).toBeGreaterThan(range(h));
    for (const h of ['grassland', 'uplands', 'wetland']) expect(range('woodland')).toBeLessThan(range(h));
  });

  it('wetland stays wetter and greener than grassland through summer', () => {
    const env = quietEnv({ startDay: 30 });
    runDays(env, rngOf(2), 30);
    const w = env.habitatReport('wetland'), g = env.habitatReport('grassland');
    expect(w.moisture).toBeGreaterThan(g.moisture);
    expect(w.meanFood).toBeGreaterThan(g.meanFood);
  });
});
