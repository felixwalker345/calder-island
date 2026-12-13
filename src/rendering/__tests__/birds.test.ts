import { createEnvironment } from '../../environment';
import { birdCount, habitatBirdRisk, BIRD_HABITATS } from '../birdRisk';
import { Raptors } from '../birds';
import type { SkinkRig } from '../skinkRig';

const env = createEnvironment({ randomEvents: false, weatherNoise: false });
const ctx = (h: (typeof BIRD_HABITATS)[number]) => env.fitnessContextIn(h);

describe('bird risk per habitat', () => {
  it('puts more birds over open grass than sheltered woodland', () => {
    const r = habitatBirdRisk(ctx, []);
    expect(r.grassland).toBeGreaterThan(r.uplands);
    expect(r.grassland).toBeGreaterThan(r.woodland * 2);
    expect(birdCount(r.grassland)).toBeGreaterThan(birdCount(r.woodland));
    expect(birdCount(r.grassland)).toBeGreaterThanOrEqual(2);
  });

  it('follows the skinks actually living there: badly camouflaged ones draw more birds', () => {
    const green = { colour: 'green', size: 'small', tail: 'short' } as const;
    const brown = { colour: 'brown', size: 'small', tail: 'short' } as const;
    const hidden = habitatBirdRisk(ctx, Array.from({ length: 10 }, () => ({ habitat: 'grassland', phenotype: green })));
    const seen = habitatBirdRisk(ctx, Array.from({ length: 10 }, () => ({ habitat: 'grassland', phenotype: brown })));
    expect(seen.grassland).toBeGreaterThan(hidden.grassland * 1.3);
  });

  it('caps the count', () => {
    expect(birdCount(0)).toBe(0);
    expect(birdCount(50)).toBe(4);
  });
});

describe('raptor stoops', () => {
  const rig = (id: number, x: number, y: number) =>
    ({ id, pts: Array.from({ length: 8 }, (_, i) => ({ x: x - i * 3, y })), prey: false, carried: false, fade: 1 }) as unknown as SkinkRig;
  const run = (b: Raptors, rigs: Map<number, SkinkRig>, secs: number) => { for (let t = 0; t < secs; t += 1 / 30) b.update(1 / 30, t, rigs); };

  it('fades birds in to match the risk, then a bird takes the skink and the rig goes', () => {
    const b = new Raptors();
    b.setRisk({ woodland: 0, grassland: 1, uplands: 0, wetland: 0 });
    const rigs = new Map<number, SkinkRig>();
    run(b, rigs, 12);
    expect(b.visible).toBe(3);
    const r = rig(7, 880, 640); rigs.set(7, r);
    expect(b.strike(r, 'grassland')).toBe(true);
    expect(r.prey).toBe(true);
    run(b, rigs, 1.1);
    expect(r.carried).toBe(true);
    run(b, rigs, 3);
    expect(rigs.has(7)).toBe(false);
  });

  it('sends a visitor when no bird circles nearby, and limits stoops at once', () => {
    const b = new Raptors();
    const rigs = new Map<number, SkinkRig>();
    const results = [1, 2, 3, 4].map(i => { const r = rig(i, 1100 + i * 10, 400); rigs.set(i, r); return b.strike(r, 'woodland'); });
    expect(results).toEqual([true, true, true, false]);
    run(b, rigs, 5);
    expect(rigs.size).toBe(1);
  });
});
