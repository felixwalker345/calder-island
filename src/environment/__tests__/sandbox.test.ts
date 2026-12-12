import { CLIMATE_BIAS_LIMITS, POINTS, restoreEnvironment } from '..';
import { mean, quietEnv, rngOf, runDays } from './helpers';

describe('sandbox climate dial', () => {
  it('starts neutral and shifts temperature and rainfall directly', () => {
    const base = quietEnv();
    const hot = quietEnv();
    expect(hot.climateBias).toEqual({ temp: 0, rain: 0 });
    hot.setClimateBias({ temp: 4, rain: -0.5 });
    expect(hot.temperature - base.temperature).toBeCloseTo(4, 5);
    expect(hot.rainfallMm / base.rainfallMm).toBeCloseTo(0.5, 5);
  });

  it('clamps to the limits', () => {
    const env = quietEnv();
    expect(env.setClimateBias({ temp: 99, rain: -9 })).toEqual({ temp: CLIMATE_BIAS_LIMITS.temp[1], rain: CLIMATE_BIAS_LIMITS.rain[0] });
  });

  it('a dry dial dries the grassland out over a season', () => {
    const dry = quietEnv(), wet = quietEnv();
    dry.setClimateBias({ rain: -0.8 });
    wet.setClimateBias({ rain: 1 });
    const d: number[] = [], w: number[] = [];
    const r1 = rngOf(3), r2 = rngOf(3);
    runDays(dry, r1, 60, () => d.push(dry.habitatReport('grassland').moisture));
    runDays(wet, r2, 60, () => w.push(wet.habitatReport('grassland').moisture));
    expect(mean(d.slice(-10))).toBeLessThan(mean(w.slice(-10)) - 0.1);
  });

  it('survives a save and load, and older saves without a dial load as neutral', () => {
    const env = quietEnv();
    env.setClimateBias({ temp: -3 });
    expect(restoreEnvironment(env.toJSON()).climateBias).toEqual({ temp: -3, rain: 0 });
    const old = env.toJSON();
    delete old.state.bias;
    expect(restoreEnvironment(old).climateBias).toEqual({ temp: 0, rain: 0 });
  });

  it('can set intervention points within range', () => {
    const env = quietEnv();
    env.setInterventionPoints(1000);
    expect(env.interventionPoints).toBe(POINTS.max);
    env.setInterventionPoints(-5);
    expect(env.interventionPoints).toBe(0);
  });
});
