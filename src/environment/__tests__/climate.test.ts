import { baselineRainfall, baselineTemperature, gaussian, ouStep, seasonOf } from '../climate';
import { createEnvironment } from '..';
import { mean, rngOf, runDays } from './helpers';

describe('seasons', () => {
  it('cycles spring, summer, autumn, winter every 30 days', () => {
    expect(seasonOf(0)).toBe('spring');
    expect(seasonOf(30)).toBe('summer');
    expect(seasonOf(65)).toBe('autumn');
    expect(seasonOf(119.9)).toBe('winter');
    expect(seasonOf(120)).toBe('spring');
  });

  it('summer is warm and dry, winter cool and wet', () => {
    expect(baselineTemperature(45)).toBeGreaterThan(baselineTemperature(105) + 12);
    expect(baselineRainfall(105)).toBeGreaterThan(baselineRainfall(45) * 2);
  });

  it('announces season changes', () => {
    const env = createEnvironment({ randomEvents: false });
    runDays(env, rngOf(3), 31);
    const seasons = env.drainNotices().filter(n => n.type === 'seasonChanged');
    expect(seasons).toHaveLength(1);
  });
});

describe('weather drift', () => {
  it('OU steps keep the stationary spread and pull back to zero', () => {
    const rng = rngOf(4);
    let x = 0;
    const xs: number[] = [];
    for (let i = 0; i < 200_000; i++) { x = ouStep(x, 0.05, 5, 2, gaussian(rng)); xs.push(x); }
    const m = mean(xs);
    const sd = Math.sqrt(mean(xs.map(v => (v - m) ** 2)));
    expect(Math.abs(m)).toBeLessThan(0.3);
    expect(sd).toBeGreaterThan(1.7);
    expect(sd).toBeLessThan(2.3);
  });

  it('changes gradually: day-to-day weather is strongly correlated', () => {
    const env = createEnvironment({ randomEvents: false });
    const temps: number[] = [];
    runDays(env, rngOf(5), 360, () => temps.push(env.weatherAnomaly.temp));
    const a = temps.slice(0, -1), b = temps.slice(1);
    const ma = mean(a), mb = mean(b);
    const cov = mean(a.map((v, i) => (v - ma) * (b[i] - mb)));
    const r = cov / Math.sqrt(mean(a.map(v => (v - ma) ** 2)) * mean(b.map(v => (v - mb) ** 2)));
    expect(r).toBeGreaterThan(0.7);
    // and the biggest single-day jump is small
    const jumps = a.map((v, i) => Math.abs(b[i] - v));
    expect(Math.max(...jumps)).toBeLessThan(4);
  });

  it('climate drift wanders slowly over years and stays bounded', () => {
    const env = createEnvironment({ randomEvents: false });
    const drift: number[] = [];
    runDays(env, rngOf(6), 120 * 10, () => drift.push(env.climateDrift.temp));
    expect(Math.max(...drift.map(Math.abs))).toBeLessThan(5);
    expect(Math.max(...drift) - Math.min(...drift)).toBeGreaterThan(0.5);
  });
});
