import { describe, expect, it } from 'vitest';
import { Simulation } from '../../simulation/simulation';
import { createEnvironment, environmentFitness } from '../../environment';
import { DAYS_PER_YEAR, TICKS_PER_DAY } from '../../simulation/types';
import { ResearchLog } from '../log';
import { niceCeil, niceTicks, thin } from '../charts';

function run(days: number, seed = 7) {
  const sim = new Simulation({ seed }, { env: createEnvironment(), fitness: environmentFitness });
  const log = new ResearchLog();
  log.observe(sim);
  for (let i = 0; i < days * TICKS_PER_DAY; i++) { sim.step(); if (i % 7 === 0) log.observe(sim); }
  log.observe(sim);
  return { sim, log };
}

describe('ResearchLog', () => {
  const { sim, log } = run(DAYS_PER_YEAR * 2);

  it('keeps one sample per game-day plus the starting state', () => {
    expect(log.days.length).toBe(sim.stats.length + 1);
    expect(log.days[0].day).toBe(0);
    expect(log.days.at(-1)!.population).toBe(sim.population);
  });

  it('agrees with the simulation on allele frequencies', () => {
    const last = log.days.at(-1)!, simFreq = sim.stats.at(-1)!.alleleFreq;
    for (const l of ['G', 'L', 'T'] as const) expect(last.p[l]).toBeCloseTo(simFreq[l], 10);
  });

  it('stores shares that add up and stay in range', () => {
    for (const d of log.days) {
      if (!d.population) continue;
      for (const l of ['G', 'L', 'T'] as const) {
        const g = d.genotypes[l];
        expect(g.homozygousDominant + g.heterozygous + g.homozygousRecessive).toBeCloseTo(1, 10);
        expect(d.dominantTrait[l]!).toBeGreaterThanOrEqual(d.p[l]! ** 2 - 1e-9);
      }
      expect(d.he).toBeGreaterThanOrEqual(0); expect(d.he).toBeLessThanOrEqual(0.5);
      expect(d.distinct).toBeLessThanOrEqual(27);
    }
  });

  it('builds a row for each generation that has hatched, with founders first', () => {
    const maxGen = Math.max(...log.days.map(d => d.generation));
    expect(maxGen).toBeGreaterThan(0);
    expect(log.generations.length).toBe(maxGen + 1);
    expect(log.generations[0].firstDay).toBe(0);
    for (const r of log.generations.filter(r => r.count)) for (const l of ['G', 'L', 'T'] as const) {
      expect(r.p[l]).toBeGreaterThanOrEqual(0); expect(r.p[l]).toBeLessThanOrEqual(1);
    }
    expect(log.moments.filter(m => m.kind === 'generation').length).toBe(maxGen);
  });

  it('notes environment events and keeps moments in time order', () => {
    const envEvents = sim.events.filter(e => e.kind === 'env').length;
    expect(log.moments.filter(m => m.kind === 'event').length).toBeGreaterThanOrEqual(Math.min(envEvents, 1) ? 1 : 0);
    for (let i = 1; i < log.moments.length; i++) expect(log.moments[i].day).toBeGreaterThanOrEqual(log.moments[i - 1].day - 1);
  });

  it('bumps its version and notifies subscribers only when something changed', () => {
    let calls = 0; const off = log.subscribe(() => calls++);
    const v = log.version; log.observe(sim);
    expect(log.version).toBe(v); expect(calls).toBe(0);
    for (let i = 0; i < TICKS_PER_DAY; i++) sim.step();
    log.observe(sim);
    expect(log.version).toBeGreaterThan(v); expect(calls).toBe(1);
    off();
  });
});

describe('chart helpers', () => {
  it('thins long series but keeps the ends', () => {
    const a = Array.from({ length: 5000 }, (_, i) => i);
    const t = thin(a, 300);
    expect(t.length).toBe(300); expect(t[0]).toBe(0); expect(t.at(-1)).toBe(4999);
    expect(thin([1, 2, 3])).toEqual([1, 2, 3]);
  });
  it('picks round axis values', () => {
    expect(niceCeil(173)).toBe(200); expect(niceCeil(41)).toBe(50); expect(niceCeil(1)).toBe(1);
    expect(niceTicks(0, 200, 4)).toEqual([0, 50, 100, 150, 200]);
  });
});

describe('ResearchLog: player actions', () => {
  it('puts actions on the timeline and adds the outcome of a stressor once it is judged', () => {
    const env = createEnvironment({ interventionPoints: 100 });
    const sim = new Simulation({ seed: 11 }, { env, fitness: environmentFitness });
    const log = new ResearchLog();
    log.observe(sim);
    for (let i = 0; i < 10 * TICKS_PER_DAY; i++) sim.step();
    log.observe(sim);
    expect(env.applyIntervention({ kind: 'supplementFood', habitat: 'woodland' }).ok).toBe(true);
    log.noteAction({ day: sim.day, kind: 'supplementFood', label: 'Scatter food', harsh: false, habitat: 'woodland', habitatName: 'Woodland', durationDays: 5 }, sim);
    expect(env.applyIntervention({ kind: 'hawkPerches', habitat: 'grassland' }).ok).toBe(true);
    log.noteAction({ day: sim.day, kind: 'hawkPerches', label: 'Put up hawk perches', harsh: true, habitat: 'grassland', habitatName: 'Grassland', durationDays: 60 }, sim);
    const acts = log.moments.filter(m => m.kind === 'action');
    expect(acts.map(m => [m.title, m.harsh])).toEqual([['Scatter food in the woodland', false], ['Put up hawk perches in the grassland', true]]);
    expect(acts[1].detail).toMatch(/will compare who survived/);
    for (let i = 0; i < 75 * TICKS_PER_DAY; i++) { sim.step(); if (i % 7 === 0) log.observe(sim); }
    log.observe(sim);
    expect(acts[1].detail).toMatch(/Result: /);
    expect(acts[1].detail).not.toMatch(/will compare/);
    // survives a save
    expect(ResearchLog.fromJSON(log.toJSON()).moments.filter(m => m.kind === 'action')).toHaveLength(2);
  });
});
