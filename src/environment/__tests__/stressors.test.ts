import { allPhenotypes, computeModifiers, createEnvironment, INTERVENTIONS, restoreEnvironment } from '..';
import { INTERVENTION_EFFECTS } from '../config';
import { buildControls } from '../../core/controls';
import { quietEnv, rngOf, runDays } from './helpers';

const STRESSORS = ['graze', 'drain', 'clearCover', 'cullInsects', 'hawkPerches'] as const;
const meanPredation = (env: ReturnType<typeof quietEnv>, h: 'grassland' | 'woodland') =>
  allPhenotypes().reduce((a, p) => a + env.modifiersIn(h, p).predationHazard, 0) / allPhenotypes().length;

describe('stressors: making conditions harder', () => {
  it('are habitat actions marked as harm, cheaper than the big helpful ones, with cooldowns', () => {
    for (const k of STRESSORS) {
      const s = INTERVENTIONS[k];
      expect(s.effect).toBe('harm');
      expect(s.targetsHabitat).toBe(true);
      expect(s.cost).toBeGreaterThanOrEqual(10);
      expect(s.cost).toBeLessThanOrEqual(20);
      expect(s.cooldownDays).toBeGreaterThan(0);
    }
    expect(Object.values(INTERVENTIONS).filter(s => s.effect === 'help')).toHaveLength(6);
  });

  it('cost points like any other action', () => {
    const env = quietEnv({ interventionPoints: 50 });
    expect(env.applyIntervention({ kind: 'hawkPerches', habitat: 'grassland' }).ok).toBe(true);
    expect(env.interventionPoints).toBe(50 - INTERVENTIONS.hawkPerches.cost);
    expect(env.applyIntervention({ kind: 'hawkPerches', habitat: 'woodland' })).toMatchObject({ ok: false, reason: 'onCooldown' });
  });

  it('grazing strips plants, food and cover in that habitat only, and they recover afterwards', () => {
    const env = quietEnv({ interventionPoints: 50 }), rng = rngOf(3);
    runDays(env, rng, 5);
    const g0 = env.habitatReport('grassland'), w0 = env.habitatReport('woodland');
    env.applyIntervention({ kind: 'graze', habitat: 'grassland' });
    runDays(env, rng, 25);
    const g1 = env.habitatReport('grassland'), w1 = env.habitatReport('woodland');
    expect(g1.vegetation).toBeLessThan(g0.vegetation * 0.6);
    expect(g1.meanFood).toBeLessThan(g0.meanFood * 0.8);
    expect(g1.groundColour).toBeGreaterThan(g0.groundColour + 0.1);
    expect(w1.vegetation).toBeGreaterThan(w0.vegetation * 0.9);
    runDays(env, rng, 80);
    expect(env.habitatReport('grassland').vegetation).toBeGreaterThan(g1.vegetation + 0.15);
  });

  it('damming the stream dries even the wetland, past its stream-fed floor, and raises nest failure', () => {
    const env = quietEnv({ interventionPoints: 50 }), rng = rngOf(4);
    const nest0 = computeModifiers({ colour: 'green', size: 'small', tail: 'long' }, env.fitnessContextIn('wetland')).nestFailureHazard;
    env.applyIntervention({ kind: 'drain', habitat: 'wetland' });
    runDays(env, rng, 28);
    const r = env.habitatReport('wetland');
    expect(r.drained).toBe(true);
    expect(r.moisture).toBeLessThan(0.2);
    const nest1 = computeModifiers({ colour: 'green', size: 'small', tail: 'long' }, env.fitnessContextIn('wetland')).nestFailureHazard;
    expect(nest1).toBeGreaterThan(nest0);
  });

  it('clearing cover and hawk perches raise bird risk; perches triple it', () => {
    const env = quietEnv({ interventionPoints: 100 });
    const p0 = meanPredation(env, 'grassland'), w0 = meanPredation(env, 'woodland');
    env.applyIntervention({ kind: 'hawkPerches', habitat: 'grassland' });
    expect(meanPredation(env, 'grassland') / p0).toBeCloseTo(INTERVENTION_EFFECTS.perchPredation, 5);
    expect(env.habitatReport('grassland').birdPressure).toBe(INTERVENTION_EFFECTS.perchPredation);
    env.applyIntervention({ kind: 'clearCover', habitat: 'woodland' });
    expect(meanPredation(env, 'woodland')).toBeGreaterThan(w0 * 1.15);
    // local conditions carry the perches too, not only the habitat average
    const ctx = env.fitnessContextIn('grassland');
    expect(ctx.birdPressure).toBe(INTERVENTION_EFFECTS.perchPredation);
  });

  it('perches make the selection between colours sharper, not different in direction', () => {
    const env = quietEnv({ interventionPoints: 100 });
    const ratio = () => {
      const c = env.fitnessContextIn('grassland');
      return computeModifiers({ colour: 'brown', size: 'small', tail: 'short' }, c).predationHazard
        - computeModifiers({ colour: 'green', size: 'small', tail: 'short' }, c).predationHazard;
    };
    const before = ratio();
    env.applyIntervention({ kind: 'hawkPerches', habitat: 'grassland' });
    expect(Math.sign(ratio())).toBe(Math.sign(before));
    expect(Math.abs(ratio())).toBeCloseTo(INTERVENTION_EFFECTS.perchPredation * Math.abs(before), 8);
  });

  it('trapping insects takes food now and slows its return', () => {
    const env = quietEnv({ interventionPoints: 50 }), rng = rngOf(5);
    const f0 = env.habitatReport('woodland').meanFood;
    env.applyIntervention({ kind: 'cullInsects', habitat: 'woodland' });
    expect(env.habitatReport('woodland').meanFood).toBeLessThan(f0 * 0.4);
    runDays(env, rng, 10);
    expect(env.habitatReport('woodland').meanFood).toBeLessThan(f0 * 0.75);
  });

  it('a stressor ends its helpful opposite in that habitat, and the other way round', () => {
    const env = quietEnv({ interventionPoints: 100 });
    env.applyIntervention({ kind: 'buildShelter', habitat: 'grassland' });
    expect(env.habitatReport('grassland').shelterBonus).toBeGreaterThan(0);
    env.applyIntervention({ kind: 'clearCover', habitat: 'grassland' });
    expect(env.activeInterventions.map(a => a.kind)).toEqual(['clearCover']);
    expect(env.habitatReport('grassland').shelterBonus).toBeLessThan(0);
    env.applyIntervention({ kind: 'irrigate', habitat: 'wetland' });
    env.applyIntervention({ kind: 'drain', habitat: 'uplands' });
    expect(env.activeInterventions.map(a => a.kind).sort()).toEqual(['clearCover', 'drain', 'irrigate']);
  });

  it('can be switched off for a run (campaign scenario 1)', () => {
    const env = createEnvironment({ randomEvents: false, stressors: false, interventionPoints: 100 });
    expect(env.interventionOptions().map(o => o.kind)).not.toContain('graze');
    expect(env.applyIntervention({ kind: 'graze', habitat: 'grassland' })).toMatchObject({ ok: false, reason: 'notAllowed' });
    expect(env.interventionPoints).toBe(100);
    const v = buildControls(env);
    expect(v.stressors).toBe(false);
    expect(v.interventions.every(i => i.effect === 'help')).toBe(true);
    expect(buildControls(quietEnv()).interventions.filter(i => i.effect === 'harm')).toHaveLength(5);
  });

  it('loads saves made before the stressors existed', () => {
    const env = quietEnv({ interventionPoints: 60 });
    const saved = env.toJSON();
    for (const k of STRESSORS) delete (saved.state.interventionCooldownUntil as Record<string, number>)[k];
    delete (saved.options as Partial<typeof saved.options>).stressors;
    const back = restoreEnvironment(saved);
    const o = back.interventionOptions().find(x => x.kind === 'drain')!;
    expect(o.cooldownDaysLeft).toBe(0);
    expect(o.available).toBe(true);
    expect(back.applyIntervention({ kind: 'drain', habitat: 'grassland' }).ok).toBe(true);
  });
});
