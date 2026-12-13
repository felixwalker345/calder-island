import { nextGeneration, populationStats, randomGenotype } from '../../genetics';
import { camouflageFactor, environmentFitness, tailFactor, allPhenotypes, computeModifiers, type FitnessContext } from '../selection';
import type { IslandEnvironment } from '..';
import type { TraitView } from '../types';
import { quietEnv, rngOf, runDays } from './helpers';

type Scenario = { name: string; ctx: FitnessContext };

/** Real contexts taken from the running environment, not made-up numbers. */
function scenarios(): Scenario[] {
  const out: Scenario[] = [];
  const at = (name: string, env: IslandEnvironment, h: 'grassland' | 'woodland' | 'uplands' | 'wetland') => out.push({ name, ctx: env.fitnessContextIn(h) });

  const spring = quietEnv({ startDay: 15 });
  runDays(spring, rngOf(1), 5);
  at('lush grassland', spring, 'grassland');
  at('woodland', spring, 'woodland');
  at('wetland', spring, 'wetland');
  at('uplands', spring, 'uplands');

  const drought = quietEnv({ startDay: 30 });
  const r = rngOf(2);
  drought.triggerEvent('drought', r, { severity: 0.9, durationDays: 40 });
  runDays(drought, r, 35);
  at('drought grassland', drought, 'grassland');

  const heat = quietEnv({ startDay: 40 });
  const rh = rngOf(3);
  heat.triggerEvent('heatwave', rh, { severity: 1, durationDays: 10 });
  runDays(heat, rh, 4);
  at('heatwave grassland', heat, 'grassland');
  at('heatwave uplands', heat, 'uplands');

  const cold = quietEnv({ startDay: 100 });
  const rc = rngOf(4);
  cold.triggerEvent('coldSnap', rc, { severity: 1, durationDays: 10 });
  runDays(cold, rc, 4);
  at('cold snap grassland', cold, 'grassland');
  at('cold snap uplands', cold, 'uplands');

  const fire = quietEnv({ startDay: 40 });
  const rf = rngOf(5);
  const e = fire.triggerEvent('wildfire', rf, { severity: 0.8 })!;
  out.push({ name: 'burning grassland', ctx: fire.fitnessContextAt(e.area!.x, e.area!.y) });
  runDays(fire, rf, 3);
  out.push({ name: 'burnt grassland', ctx: fire.fitnessContextAt(e.area!.x, e.area!.y) });
  return out;
}

const REF: TraitView = { colour: 'green', size: 'small', tail: 'long' };
const hazard = (p: TraitView, c: FitnessContext) => computeModifiers(p, c).totalHazard;

describe('camouflage and tail building blocks', () => {
  it('each colour hides best on its own ground', () => {
    expect(camouflageFactor('green', 0.1)).toBeLessThan(camouflageFactor('brown', 0.1));
    expect(camouflageFactor('brown', 0.85)).toBeLessThan(camouflageFactor('green', 0.85));
  });
  it('long tails are safer in complex ground and riskier in the open', () => {
    expect(tailFactor('long', 0.9)).toBeLessThan(tailFactor('short', 0.9));
    expect(tailFactor('long', 0.1)).toBeGreaterThan(tailFactor('short', 0.1));
  });
});

describe('selection pressures from the live environment', () => {
  const sc = scenarios();
  const find = (n: string) => sc.find(s => s.name === n)!.ctx;

  it('bird predation favours green on lush grass and brown once drought turns it to straw', () => {
    const g = { ...REF, colour: 'green' } as const, b = { ...REF, colour: 'brown' } as const;
    const lush = find('lush grassland'), dry = find('drought grassland');
    expect(computeModifiers(g, lush).predationHazard).toBeLessThan(computeModifiers(b, lush).predationHazard * 0.6);
    expect(computeModifiers(b, dry).predationHazard).toBeLessThan(computeModifiers(g, dry).predationHazard);
    expect(computeModifiers(b, find('uplands')).predationHazard).toBeLessThan(computeModifiers(g, find('uplands')).predationHazard);
    expect(computeModifiers(b, find('burnt grassland')).predationHazard).toBeLessThan(computeModifiers(g, find('burnt grassland')).predationHazard);
  });

  it('birds are a bigger threat in open grassland than under the woodland canopy', () => {
    expect(computeModifiers(REF, find('lush grassland')).predationHazard).toBeGreaterThan(computeModifiers(REF, find('woodland')).predationHazard * 2);
  });

  it('large survives cold better, small survives heat better', () => {
    const L = { ...REF, size: 'large' } as const, S = { ...REF, size: 'small' } as const;
    expect(computeModifiers(L, find('cold snap uplands')).thermalHazard).toBeLessThan(computeModifiers(S, find('cold snap uplands')).thermalHazard);
    expect(computeModifiers(S, find('heatwave uplands')).thermalHazard).toBeLessThan(computeModifiers(L, find('heatwave uplands')).thermalHazard);
  });

  it('brown skinks stay active when it is cool but overheat in a heatwave', () => {
    const g = { ...REF, colour: 'green' } as const, b = { ...REF, colour: 'brown' } as const;
    const cool = find('lush grassland'); // spring, about 15 C
    expect(computeModifiers(b, cool).foodIntakeMultiplier).toBeGreaterThan(computeModifiers(g, cool).foodIntakeMultiplier);
    const hot = find('heatwave uplands');
    expect(computeModifiers(b, hot).thermalHazard).toBeGreaterThan(computeModifiers(g, hot).thermalHazard);
  });

  it('no trait value is universally advantageous', () => {
    const axes: [keyof TraitView, string, string][] = [['colour', 'green', 'brown'], ['size', 'large', 'small'], ['tail', 'long', 'short']];
    for (const [trait, a, b] of axes) {
      const pa = { ...REF, [trait]: a } as TraitView, pb = { ...REF, [trait]: b } as TraitView;
      const aWins = sc.filter(s => hazard(pa, s.ctx) < hazard(pb, s.ctx) * 0.98).map(s => s.name);
      const bWins = sc.filter(s => hazard(pb, s.ctx) < hazard(pa, s.ctx) * 0.98).map(s => s.name);
      expect(aWins.length, `${a} should win somewhere`).toBeGreaterThan(0);
      expect(bWins.length, `${b} should win somewhere`).toBeGreaterThan(0);
    }
  });

  it('no single phenotype is the safest everywhere', () => {
    const best = new Set(sc.map(s => {
      let top = allPhenotypes()[0];
      for (const p of allPhenotypes()) if (hazard(p, s.ctx) < hazard(top, s.ctx)) top = p;
      return `${top.colour}/${top.size}/${top.tail}`;
    }));
    expect(best.size).toBeGreaterThanOrEqual(3);
  });

  it('ordinary weather is survivable: no phenotype faces extreme daily risk outside events', () => {
    for (const n of ['lush grassland', 'woodland', 'wetland', 'uplands'])
      for (const p of allPhenotypes()) expect(hazard(p, find(n))).toBeLessThan(0.01);
  });

  it('breeding only happens in spring and summer', () => {
    const winter = find('cold snap grassland');
    expect(computeModifiers(REF, winter).breedingMultiplier).toBe(0);
    expect(computeModifiers(REF, find('lush grassland')).breedingMultiplier).toBeGreaterThan(0.3);
  });
});

describe('FitnessModel for the genetics engine', () => {
  const sc = scenarios();

  it('a dangerous day or place kills more skinks overall, not just different ones', () => {
    const avg = (ctx: FitnessContext) => allPhenotypes().reduce((a, p) => a + 1 / environmentFitness.survival(p as never, ctx), 0) / 8;
    const calm = sc.find(s => s.name === 'lush grassland')!.ctx;
    expect(avg({ ...calm, temperature: 40 })).toBeGreaterThan(avg(calm) * 1.2);
    expect(avg({ ...calm, birdPressure: 3 })).toBeGreaterThan(avg(calm) * 1.2);
    expect(avg({ ...calm, shelter: 1 })).toBeLessThan(avg({ ...calm, shelter: 0 }));
    expect(avg({ ...calm, burning: true })).toBeGreaterThan(50 * avg(calm));
  });

  it('survival multipliers rank phenotypes like the hazards do', () => {
    for (const s of sc) {
      const vals = allPhenotypes().map(p => environmentFitness.survival(p as never, s.ctx));
      for (const v of vals) expect(v).toBeGreaterThan(0);
      const ps = allPhenotypes();
      for (let i = 0; i < ps.length; i++) for (let j = 0; j < ps.length; j++)
        if (hazard(ps[i], s.ctx) < hazard(ps[j], s.ctx)) expect(vals[i]).toBeGreaterThan(vals[j]);
    }
  });

  it('drives allele frequencies in opposite directions on lush and dry grass', () => {
    const lush = sc.find(s => s.name === 'lush grassland')!.ctx;
    const dry = sc.find(s => s.name === 'drought grassland')!.ctx;
    const runG = (ctx: FitnessContext, seed: number) => {
      const rng = rngOf(seed);
      let pop = Array.from({ length: 400 }, () => randomGenotype(rng));
      for (let g = 0; g < 15; g++) pop = nextGeneration(pop, rng, { fitness: environmentFitness, ctx, mutationRate: 0 }).offspring;
      return populationStats(pop).loci.G.p;
    };
    let lushUp = 0, dryDown = 0;
    for (let seed = 1; seed <= 5; seed++) {
      if (runG(lush, seed) > 0.5) lushUp++;
      if (runG(dry, seed) < 0.5) dryDown++;
    }
    expect(lushUp).toBeGreaterThanOrEqual(4);
    expect(dryDown).toBeGreaterThanOrEqual(4);
  });
});
