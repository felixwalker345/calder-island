import { attributeDeath, compareTraits, computeModifiers, type FitnessContext } from '../selection';
import { SELECTION } from '../config';
import type { IslandEnvironment } from '..';
import { quietEnv, rngOf, runDays } from './helpers';
import { createRun, stepDays } from '../../campaign/setup';

const at = (env: IslandEnvironment, h: 'grassland' | 'woodland' | 'uplands' | 'wetland'): FitnessContext => env.fitnessContextIn(h);
const spring = () => { const e = quietEnv({ startDay: 15 }); runDays(e, rngOf(1), 5); return e; };
const verdict = (c: FitnessContext, i: number) => { const v = compareTraits(c)[i]; return v.favoured == null ? 'even' : v.forms[v.favoured]; };

describe('attributeDeath', () => {
  it('splits deaths between background and each pressure in proportion to its hazard', () => {
    const c = at(spring(), 'grassland');
    const p = { colour: 'brown', size: 'large', tail: 'long' } as const;
    const m = computeModifiers(p, c);
    const n = 20000, counts: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const a = attributeDeath(p, c, (i + 0.5) / n); const k = a?.cause ?? 'background'; counts[k] = (counts[k] ?? 0) + 1; }
    const total = SELECTION.backgroundHazard + m.totalHazard;
    expect(counts.predation / n).toBeCloseTo(m.predationHazard / total, 2);
    expect(counts.background / n).toBeCloseTo(SELECTION.backgroundHazard / total, 2);
  });

  it('ties a bird death to how the skin matches the ground', () => {
    const c = at(spring(), 'grassland');
    const a = attributeDeath({ colour: 'brown', size: 'small', tail: 'short' }, c, 0);
    expect(a?.cause).toBe('predation');
    expect(a?.note).toMatch(/^Brown skink on .*green.*stood out/);
  });

  it('names causes without changing the run (same draws, same deaths)', () => {
    const plain = createRun(11, null), named = createRun(11, null);
    plain.sim.fitness = { survival: plain.sim.fitness.survival, reproduction: plain.sim.fitness.reproduction };
    stepDays(plain, 90); stepDays(named, 90);
    const deaths = (r: typeof plain) => r.sim.events.filter(e => e.kind === 'death').map(e => e.kind === 'death' && e.id);
    expect(deaths(named)).toEqual(deaths(plain));
    const causes = new Set(named.sim.events.flatMap(e => (e.kind === 'death' ? [e.cause] : [])));
    expect(causes.has('predation')).toBe(true);
  });
});

describe('compareTraits', () => {
  it('favours camouflage: green on lush grass, brown on rock', () => {
    const e = spring();
    expect(verdict(at(e, 'grassland'), 0)).toBe('green');
    expect(verdict(at(e, 'uplands'), 0)).toBe('brown');
    expect(compareTraits(at(e, 'uplands'))[0].reason).toMatch(/Camouflage: brown skin blends in/);
  });

  it('favours long tails among trees and rocks and short tails in open grass', () => {
    const e = spring();
    expect(verdict(at(e, 'woodland'), 2)).toBe('long');
    expect(verdict(at(e, 'uplands'), 2)).toBe('long');
    expect(verdict(at(e, 'grassland'), 2)).toBe('short');
  });

  it('favours large bodies in a cold snap and small ones in a heatwave', () => {
    const cold = quietEnv({ startDay: 100 }), rc = rngOf(4);
    cold.triggerEvent('coldSnap', rc, { severity: 1, durationDays: 10 }); runDays(cold, rc, 4);
    const heat = quietEnv({ startDay: 40 }), rh = rngOf(3);
    heat.triggerEvent('heatwave', rh, { severity: 1, durationDays: 10 }); runDays(heat, rh, 4);
    expect(verdict(at(cold, 'uplands'), 1)).toBe('large');
    expect(verdict(at(heat, 'grassland'), 1)).toBe('small');
  });

  it('says why in plain words for every verdict', () => {
    for (const h of ['grassland', 'woodland', 'uplands', 'wetland'] as const)
      for (const v of compareTraits(at(spring(), h))) expect(v.reason.length).toBeGreaterThan(20);
  });
});
