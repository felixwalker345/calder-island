import { INTERVENTIONS, POINTS } from '../config';
import { quietEnv, rngOf, runDays } from './helpers';

describe('intervention points', () => {
  it('start at the configured amount and replenish slowly up to a cap', () => {
    const env = quietEnv({ interventionPoints: 0 });
    runDays(env, rngOf(1), 10);
    expect(env.interventionPoints).toBeCloseTo(10 * POINTS.regenPerDay, 3);
    runDays(env, rngOf(1), 400);
    expect(env.interventionPoints).toBe(POINTS.max);
  });

  it('interventions cost points, and major ones cost more than minor ones', () => {
    const tiers = Object.values(INTERVENTIONS);
    const maxMinor = Math.max(...tiers.filter(t => t.tier === 'minor').map(t => t.cost));
    const minMajor = Math.min(...tiers.filter(t => t.tier === 'major').map(t => t.cost));
    expect(minMajor).toBeGreaterThan(maxMinor * 2);

    const env = quietEnv({ interventionPoints: 50 });
    const r = env.applyIntervention({ kind: 'supplementFood', habitat: 'grassland' });
    expect(r.ok).toBe(true);
    expect(env.interventionPoints).toBe(50 - INTERVENTIONS.supplementFood.cost);
  });

  it('refuses when points are short, on cooldown, or a habitat is missing', () => {
    const env = quietEnv({ interventionPoints: 30 });
    expect(env.applyIntervention({ kind: 'seedClouds' })).toMatchObject({ ok: false, reason: 'notEnoughPoints' });
    expect(env.applyIntervention({ kind: 'irrigate' })).toMatchObject({ ok: false, reason: 'needsHabitat' });
    expect(env.applyIntervention({ kind: 'irrigate', habitat: 'grassland' }).ok).toBe(true);
    expect(env.applyIntervention({ kind: 'irrigate', habitat: 'woodland' })).toMatchObject({ ok: false, reason: 'onCooldown' });
    expect(env.interventionPoints).toBe(30 - INTERVENTIONS.irrigate.cost);
    const opts = env.interventionOptions();
    expect(opts.find(o => o.kind === 'irrigate')!.available).toBe(false);
    expect(opts.find(o => o.kind === 'irrigate')!.cooldownDaysLeft).toBeGreaterThan(0);
  });

  it('cannot keep up with unlimited use: points run out within a season', () => {
    const env = quietEnv({ interventionPoints: POINTS.max });
    const rng = rngOf(2);
    let ok = 0, refused = 0;
    for (let d = 0; d < 30; d++) {
      const r = env.applyIntervention({ kind: 'supplementFood', habitat: 'grassland' });
      r.ok ? ok++ : refused++;
      runDays(env, rng, 1);
    }
    expect(refused).toBeGreaterThan(0);
    expect(ok).toBeLessThan(15);
  });
});

describe('intervention effects', () => {
  it('scattering food raises food in that habitat only', () => {
    const env = quietEnv({ interventionPoints: 50 });
    const g0 = env.habitatReport('grassland').meanFood, w0 = env.habitatReport('woodland').meanFood;
    env.applyIntervention({ kind: 'supplementFood', habitat: 'grassland' });
    expect(env.habitatReport('grassland').meanFood).toBeGreaterThan(g0 + 0.2);
    expect(env.habitatReport('woodland').meanFood).toBeCloseTo(w0, 6);
  });

  it('diverting the stream softens a drought locally but does not stop it', () => {
    const env = quietEnv({ startDay: 30, interventionPoints: 50 });
    const ctl = quietEnv({ startDay: 30 });
    const r1 = rngOf(3), r2 = rngOf(3);
    env.triggerEvent('drought', r1, { severity: 0.8, durationDays: 30 });
    ctl.triggerEvent('drought', r2, { severity: 0.8, durationDays: 30 });
    runDays(env, r1, 15); runDays(ctl, r2, 15);
    env.applyIntervention({ kind: 'irrigate', habitat: 'grassland' });
    runDays(env, r1, 10); runDays(ctl, r2, 10);
    expect(env.habitatReport('grassland').moisture).toBeGreaterThan(ctl.habitatReport('grassland').moisture + 0.15);
    expect(env.habitatReport('uplands').moisture).toBeCloseTo(ctl.habitatReport('uplands').moisture, 6);
    expect(env.activeEvents.some(e => e.kind === 'drought')).toBe(true);
  });

  it('shelter lowers bird and cold risk for everyone in that habitat', () => {
    const env = quietEnv({ startDay: 100, interventionPoints: 50 });
    const p = { colour: 'brown', size: 'small', tail: 'short' } as const;
    const rng = rngOf(4);
    env.triggerEvent('coldSnap', rng, { severity: 1, durationDays: 10 });
    runDays(env, rng, 2);
    const before = env.modifiersIn('grassland', p);
    env.applyIntervention({ kind: 'buildShelter', habitat: 'grassland' });
    const after = env.modifiersIn('grassland', p);
    expect(after.predationHazard).toBeLessThan(before.predationHazard * 0.95);
    expect(after.thermalHazard).toBeLessThan(before.thermalHazard);
  });

  it('replanting speeds recovery after fire', () => {
    const a = quietEnv({ startDay: 40, interventionPoints: 50 });
    const b = quietEnv({ startDay: 40 });
    const ra = rngOf(5), rb = rngOf(5);
    a.triggerEvent('wildfire', ra, { severity: 1 });
    b.triggerEvent('wildfire', rb, { severity: 1 });
    a.applyIntervention({ kind: 'restoreVegetation', habitat: 'grassland' });
    runDays(a, ra, 20); runDays(b, rb, 20);
    expect(a.habitatReport('grassland').burnScar).toBeLessThan(b.habitatReport('grassland').burnScar);
  });

  it('seeding clouds adds rain over the whole island', () => {
    const a = quietEnv({ startDay: 40, interventionPoints: 60 });
    const b = quietEnv({ startDay: 40 });
    expect(a.applyIntervention({ kind: 'seedClouds' }).ok).toBe(true);
    runDays(a, rngOf(6), 3); runDays(b, rngOf(6), 3);
    expect(a.rainfallMm).toBeGreaterThan(b.rainfallMm + 2);
  });

  it('firebreaks make wildfires rarer during a drought', () => {
    let withBreak = 0, without = 0;
    for (let seed = 1; seed <= 12; seed++) {
      for (const fb of [true, false]) {
        const env = quietEnv({ startDay: 30, randomEvents: true, interventionPoints: 100 });
        const rng = rngOf(seed);
        env.triggerEvent('drought', rng, { severity: 1, durationDays: 60 });
        if (fb) env.applyIntervention({ kind: 'firebreak' });
        runDays(env, rng, 60);
        const fires = [...env.eventLog, ...env.activeEvents].filter(e => e.kind === 'wildfire').length;
        fb ? (withBreak += fires) : (without += fires);
      }
    }
    expect(withBreak).toBeLessThan(without);
  });
});
