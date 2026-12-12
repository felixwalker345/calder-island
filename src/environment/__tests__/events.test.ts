import { createEnvironment } from '..';
import { DT, mean, quietEnv, rngOf, runDays } from './helpers';

describe('events', () => {
  it('heatwave and cold snap are temporary: temperature returns afterwards', () => {
    for (const kind of ['heatwave', 'coldSnap'] as const) {
      const env = quietEnv({ startDay: 40 });
      const ctl = quietEnv({ startDay: 40 });
      const rng = rngOf(1);
      const e = env.triggerEvent(kind, rng, { severity: 0.8, durationDays: 6 })!;
      expect(e.lasting).toBe(false);
      runDays(env, rng, 3); runDays(ctl, rngOf(1), 3);
      const diff = env.temperature - ctl.temperature;
      if (kind === 'heatwave') expect(diff).toBeGreaterThan(5); else expect(diff).toBeLessThan(-5);
      runDays(env, rng, 5); runDays(ctl, rngOf(1), 5);
      expect(env.activeEvents).toHaveLength(0);
      expect(Math.abs(env.temperature - ctl.temperature)).toBeLessThan(0.01);
    }
  });

  it('heavy rain floods the wetland and raises nest failure there', () => {
    const env = quietEnv({ startDay: 70 });
    const rng = rngOf(2);
    const before = env.modifiersIn('wetland', { colour: 'green', size: 'small', tail: 'long' }).nestFailureHazard;
    env.triggerEvent('heavyRain', rng, { severity: 1, durationDays: 5 });
    runDays(env, rng, 4);
    expect(env.snapshot().raining).toBe(true);
    expect(env.habitatReport('wetland').flood).toBeGreaterThan(0.2);
    expect(env.habitatReport('wetland').flood).toBeGreaterThan(env.habitatReport('uplands').flood);
    expect(env.modifiersIn('wetland', { colour: 'green', size: 'small', tail: 'long' }).nestFailureHazard).toBeGreaterThan(before + 0.05);
    runDays(env, rng, 20);
    expect(env.habitatReport('wetland').flood).toBeLessThan(0.05);
  });

  it('drought dries the grassland to straw and leaves lasting parched soil', () => {
    const env = quietEnv({ startDay: 30 });
    const ctl = quietEnv({ startDay: 30 });
    const rng = rngOf(3);
    const e = env.triggerEvent('drought', rng, { severity: 0.8, durationDays: 35 })!;
    expect(e.lasting).toBe(true);
    runDays(env, rng, 34); runDays(ctl, rngOf(3), 34);
    const g = env.habitatReport('grassland'), gc = ctl.habitatReport('grassland');
    expect(env.rainfallMm).toBeLessThan(ctl.rainfallMm * 0.3);
    expect(g.moisture).toBeLessThan(gc.moisture - 0.15);
    expect(g.groundColour).toBeGreaterThan(gc.groundColour + 0.2);
    expect(g.groundColour).toBeGreaterThan(0.55);
    runDays(env, rng, 2); runDays(ctl, rngOf(3), 2);
    expect(env.activeEvents).toHaveLength(0);
    // lasting: weeks later the grassland is still behind the control
    expect(env.habitatReport('grassland').parchedDays).toBeGreaterThan(30);
    runDays(env, rng, 20); runDays(ctl, rngOf(3), 20);
    expect(env.habitatReport('grassland').vegetation).toBeLessThan(ctl.habitatReport('grassland').vegetation - 0.05);
  });

  it('wildfire burns ground that stays scarred long after the fire is out', () => {
    const env = quietEnv({ startDay: 40 });
    const rng = rngOf(4);
    const e = env.triggerEvent('wildfire', rng, { severity: 0.7 })!;
    expect(e).not.toBeNull();
    expect(e.area).toBeDefined();
    expect(e.habitats).toContain('grassland');
    const scar0 = env.habitatReport('grassland').burnScar;
    expect(scar0).toBeGreaterThan(0.02);
    const { x, y } = e.area!;
    const burnt = env.conditionsAt(x, y);
    expect(burnt.food).toBe(0);
    expect(burnt.groundColour).toBeGreaterThan(0.75);
    expect(env.fitnessContextAt(x, y).burning).toBe(true);
    runDays(env, rng, 2);
    expect(env.activeEvents).toHaveLength(0);
    expect(env.fitnessContextAt(x, y).burning).toBe(false);
    runDays(env, rng, 30);
    expect(env.habitatReport('grassland').burnScar).toBeGreaterThan(scar0 * 0.6);
    expect(env.conditionsAt(x, y).groundColour).toBeGreaterThan(0.6);
    runDays(env, rng, 120);
    expect(env.habitatReport('grassland').burnScar).toBe(0);
  });

  it('food boom and crash change one habitat for a long time, then revert', () => {
    for (const kind of ['foodBoom', 'foodCrash'] as const) {
      const env = quietEnv({ startDay: 10 });
      const ctl = quietEnv({ startDay: 10 });
      const rng = rngOf(5);
      const e = env.triggerEvent(kind, rng, { habitat: 'wetland', severity: 0.7, durationDays: 150 })!;
      expect(e.kind).toBe(kind);
      expect(e.habitats).toEqual(['wetland']);
      runDays(env, rng, 30); runDays(ctl, rngOf(5), 30);
      const ratio = env.habitatReport('wetland').foodCapacity / ctl.habitatReport('wetland').foodCapacity;
      if (kind === 'foodBoom') expect(ratio).toBeGreaterThan(1.0); else expect(ratio).toBeLessThan(0.7);
      expect(env.habitatReport('grassland').foodCapacity).toBeCloseTo(ctl.habitatReport('grassland').foodCapacity, 6);
      runDays(env, rng, 125); runDays(ctl, rngOf(5), 125);
      expect(env.habitatReport('wetland').foodMultiplier).toBe(1);
    }
  });

  it('clashing events cannot run together', () => {
    const env = quietEnv();
    const rng = rngOf(6);
    expect(env.triggerEvent('drought', rng)).not.toBeNull();
    expect(env.triggerEvent('heavyRain', rng)).toBeNull();
    expect(env.triggerEvent('heatwave', rng)).not.toBeNull();
    expect(env.triggerEvent('coldSnap', rng)).toBeNull();
  });

  it('writes journal notices with plain text when events start and end', () => {
    const env = quietEnv();
    const rng = rngOf(7);
    env.triggerEvent('coldSnap', rng, { durationDays: 2 });
    runDays(env, rng, 3);
    const n = env.drainNotices();
    const started = n.find(x => x.type === 'eventStarted');
    const ended = n.find(x => x.type === 'eventEnded');
    expect(started && 'title' in started && started.title).toBe('Cold snap');
    expect(ended).toBeDefined();
    expect(env.drainNotices()).toHaveLength(0);
  });

  it('random events happen at a playable rate, every kind turns up, and none is permanent', () => {
    const counts: Record<string, number> = {};
    const perYear: number[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const env = createEnvironment();
      const rng = rngOf(seed);
      const years = 10;
      for (let i = 0; i < years * 120 / DT; i++) env.step(DT, rng);
      const all = [...env.eventLog, ...env.activeEvents];
      perYear.push(all.length / years);
      for (const e of all) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
      for (const e of env.eventLog) expect(e.endDay).toBeGreaterThan(e.startDay);
    }
    for (const k of ['drought', 'heavyRain', 'coldSnap', 'heatwave', 'wildfire']) expect(counts[k] ?? 0).toBeGreaterThan(0);
    expect((counts.foodBoom ?? 0) + (counts.foodCrash ?? 0)).toBeGreaterThan(0);
    expect(mean(perYear)).toBeGreaterThan(1.5);
    expect(mean(perYear)).toBeLessThan(6);
  });

  it('wildfires mostly follow dry spells', () => {
    let wet = 0, dry = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const a = quietEnv({ startDay: 30, randomEvents: true });
      const ra = rngOf(seed);
      runDays(a, ra, 60);
      wet += [...a.eventLog, ...a.activeEvents].filter(e => e.kind === 'wildfire').length;
      const b = quietEnv({ startDay: 30, randomEvents: true });
      const rb = rngOf(seed);
      b.triggerEvent('drought', rb, { severity: 1, durationDays: 60 });
      runDays(b, rb, 60);
      dry += [...b.eventLog, ...b.activeEvents].filter(e => e.kind === 'wildfire').length;
    }
    expect(dry).toBeGreaterThan(wet);
    expect(dry).toBeGreaterThanOrEqual(3);
  });
});
