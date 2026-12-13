import { createEnvironment } from '../../environment';
import { birdCount, habitatBirdRisk, BIRD_HABITATS } from '../birdRisk';
import { Raptors, strikeCaption, TIMING, type BirdHooks } from '../birds';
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
    ({ id, pts: Array.from({ length: 8 }, (_, i) => ({ x: x - i * 3, y })), prey: false, carried: false, dead: true, fade: 1, colour: 'brown', sweep: null }) as unknown as SkinkRig;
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
    expect(r.dead).toBe(false);
    expect(b.drainCries()).toBe(1);
    run(b, rigs, TIMING.lock + TIMING.dive + 0.1);
    expect(r.carried).toBe(true);
    run(b, rigs, TIMING.grab + TIMING.carry + 0.2);
    expect(rigs.has(7)).toBe(false);
  });

  it('sends a visitor when no bird circles nearby, and limits stoops at once', () => {
    const b = new Raptors();
    const rigs = new Map<number, SkinkRig>();
    const results = [1, 2, 3, 4].map(i => { const r = rig(i, 1100 + i * 10, 400); rigs.set(i, r); return b.strike(r, 'woodland'); });
    expect(results).toEqual([true, true, true, false]);
    run(b, rigs, 8);
    expect(rigs.size).toBe(1);
  });

  it('stoops on a hidden skink and misses it: nothing is removed, and the caption says why', () => {
    const b = new Raptors();
    b.setRisk({ woodland: 0, grassland: 1, uplands: 0, wetland: 0 });
    const rigs = new Map<number, SkinkRig>();
    const hidden = rig(9, 880, 640); (hidden as unknown as { colour: string; dead: boolean }).colour = 'green'; (hidden as unknown as { dead: boolean }).dead = false;
    rigs.set(9, hidden);
    const hooks: BirdHooks = {
      hiddenNear: () => ({ rig: hidden, match: 0.1, ground: 0.25 }),
      matchOf: () => ({ match: 0.1, ground: 0.25 }),
      puff: () => {},
    };
    b.hooks = hooks;
    run(b, rigs, 30);
    expect(b.drainCries()).toBeGreaterThan(0);
    expect(rigs.has(9)).toBe(true);
    expect(hidden.prey).toBe(false);
  });

  it('starts no near misses while paused', () => {
    const b = new Raptors();
    b.setRisk({ woodland: 0, grassland: 1, uplands: 0, wetland: 0 });
    b.hooks = { hiddenNear: () => { throw new Error('should not look'); }, matchOf: () => ({ match: 0, ground: 0 }), puff: () => {} };
    for (let t = 0; t < 30; t += 1 / 30) b.update(1 / 30, t, new Map(), false);
    expect(b.drainCries()).toBe(0);
  });
});

describe('strike captions', () => {
  it('names the mismatch on a catch and the camouflage on a miss', () => {
    expect(strikeCaption({ caught: true, colour: 'brown', match: 0.6, ground: 0.25 })).toBe('Caught: brown skink on green ground');
    expect(strikeCaption({ caught: true, colour: 'green', match: 0.6, ground: 0.8 })).toBe('Caught: green skink on brown ground');
    expect(strikeCaption({ caught: true, colour: 'green', match: 0.05, ground: 0.2 })).toBe('Caught, though it blended in');
    expect(strikeCaption({ caught: false, colour: 'green', match: 0.05, ground: 0.2 })).toBe('Missed: the green skink blended in');
  });
});
