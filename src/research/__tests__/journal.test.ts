import { describe, expect, it } from 'vitest';
import { parseGenotype } from '../../genetics';
import { Simulation } from '../../simulation/simulation';
import { createEnvironment, environmentFitness } from '../../environment';
import { DAYS_PER_SEASON, DAYS_PER_YEAR, TICKS_PER_DAY, type Organism } from '../../simulation/types';
import { CONCEPTS, Journal, type JournalSim } from '../journal';
import { GLOSSARY, TERM } from '../glossary';
import { ResearchLog, type DaySample } from '../log';

/** Just enough of an organism for the journal. */
function skink(id: number, g: string, extra: Partial<Organism> = {}): Organism {
  return { id, genotype: parseGenotype(g), alive: true, stage: 'adult', motherId: null, fatherId: null, generation: 0, ...extra } as unknown as Organism;
}
function world(list: Organism[]): JournalSim & { list: Organism[] } {
  const w = { list, get organisms() { return w.list.filter(o => o.alive); }, get: (id: number | null | undefined) => w.list.find(o => o.id === id) };
  return w;
}
function sample(day: number, population: number, p: Partial<Record<'G' | 'L' | 'T', number>> = {}, extra: Partial<DaySample> = {}): DaySample {
  const shares = { homozygousDominant: 0.25, heterozygous: 0.5, homozygousRecessive: 0.25 };
  return {
    day, population, births: 0, deaths: 0, eggs: 0, generation: 0,
    p: { G: 0.5, L: 0.5, T: 0.5, ...p }, genotypes: { G: shares, L: shares, T: shares },
    dominantTrait: { G: 0.75, L: 0.75, T: 0.75 }, he: 0.5, ho: 0.5, distinct: 10, ...extra,
  };
}

describe('Journal: individual discoveries', () => {
  it('explains inheritance with the alleles each parent actually passed on', () => {
    const mum = skink(1, 'GGLLTT'), dad = skink(2, 'ggLLTT');
    const kid = skink(3, 'GgLLTT', { motherId: 1, fatherId: 2, stage: 'hatchling', generation: 1 });
    const j = new Journal();
    j.onEvent({ kind: 'birth', day: 20, id: 3, motherId: 1, fatherId: 2 }, world([mum, dad, kid]), undefined);
    const e = j.entries.find(x => x.id === 'inheritance')!;
    expect(e.evidence).toContain('mother (No. 1) is GG');
    expect(e.evidence).toContain('father (No. 2) is gg');
    expect(e.evidence).toContain('inherited G from its mother and g from its father');
    expect(j.has('dominance')).toBe(false);
    expect(j.unseen).toBe(1);
  });

  it('picks a gene where the hatchling visibly got a different allele from each parent', () => {
    // colour: GG x Gg gave GG (no visible mix); size: LL x ll gave Ll (one from each)
    const mum = skink(1, 'GGLLTT'), dad = skink(2, 'GgllTT');
    const kid = skink(3, 'GGLlTT', { motherId: 1, fatherId: 2, stage: 'hatchling', generation: 1 });
    const j = new Journal();
    j.onEvent({ kind: 'birth', day: 20, id: 3, motherId: 1, fatherId: 2 }, world([mum, dad, kid]), undefined);
    expect(j.entries.find(x => x.id === 'inheritance')!.evidence).toContain('inherited L from its mother and l from its father');
  });

  it('only shows dominance when two parents showing the dominant form have a recessive hatchling', () => {
    const j = new Journal();
    const mum = skink(1, 'GgLLTT'), dad = skink(2, 'GgLLTT');
    j.onEvent({ kind: 'birth', day: 20, id: 3, motherId: 1, fatherId: 2 }, world([mum, dad, skink(3, 'GgLLTT', { motherId: 1, fatherId: 2 })]), undefined);
    expect(j.has('dominance')).toBe(false);
    j.onEvent({ kind: 'birth', day: 21, id: 4, motherId: 1, fatherId: 2 }, world([mum, dad, skink(4, 'ggLLTT', { motherId: 1, fatherId: 2 })]), undefined);
    const e = j.entries.find(x => x.id === 'dominance')!;
    expect(e.title).toBe('Two green parents had a brown hatchling');
    expect(e.evidence).toContain('both Gg');
  });

  it('ignores a hatchling whose alleles did not come from its parents (a mutation)', () => {
    const j = new Journal();
    const mum = skink(1, 'GGLLTT'), dad = skink(2, 'GGLLTT');
    j.onEvent({ kind: 'birth', day: 20, id: 3, motherId: 1, fatherId: 2 }, world([mum, dad, skink(3, 'gGLLTT', { motherId: 1, fatherId: 2 })]), undefined);
    expect(j.entries).toHaveLength(0);
  });

  it('records the first mutation once, without claiming it was needed', () => {
    const j = new Journal(), w = world([skink(1, 'GgLLTT'), skink(9, 'GgLLTT', { motherId: 1, stage: 'egg' })]);
    j.onEvent({ kind: 'mutation', day: 5, id: 9, locus: 'G', from: 'G', to: 'g' }, w, undefined);
    j.onEvent({ kind: 'mutation', day: 6, id: 9, locus: 'L', from: 'L', to: 'l' }, w, undefined);
    expect(j.entries.filter(e => e.id === 'mutation')).toHaveLength(1);
    expect(j.entries[0].evidence).toContain('egg No. 9 carries g');
    expect(j.entries[0].meaning).toMatch(/do not happen because a skink needs them/);
  });

  it('finds natural selection when one form dies far more often, and quotes the counts', () => {
    // 20 green and 20 brown alive when a drought starts; 12 brown and 2 green die
    const list = [...Array.from({ length: 20 }, (_, i) => skink(i + 1, 'GgLlTt')), ...Array.from({ length: 20 }, (_, i) => skink(i + 21, 'ggLlTt'))];
    const w = world(list), j = new Journal();
    j.onEvent({ kind: 'env', day: 40, event: { id: 1, kind: 'drought', startDay: 40, endDay: 50, severity: 0.8 } }, w, sample(40, 40, { G: 0.25 }));
    const dead = [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 1, 2];
    for (const id of dead) { list.find(o => o.id === id)!.alive = false; j.onEvent({ kind: 'death', day: 45, id, cause: 'starvation' }, w, undefined); }
    j.onDay(sample(59, 26, { G: 0.33 }), [], w);
    expect(j.has('selection')).toBe(false); // still inside the aftermath
    j.onDay(sample(60, 26, { G: 0.33 }), [], w);
    const e = j.entries.find(x => x.id === 'selection')!;
    expect(e.title).toMatch(/drought .* favoured green skinks/);
    expect(e.evidence).toContain('12 of 20 brown skinks died (60%)');
    expect(e.evidence).toContain('only 2 of 20 green skinks (10%)');
    expect(e.meaning).toMatch(/did not change any skink/);
  });

  it('follows the skinks living where the player applied pressure, and reports who coped', () => {
    // 20 green and 20 brown in the grassland, plus 20 in the woodland the perches do not touch
    const list = [
      ...Array.from({ length: 20 }, (_, i) => skink(i + 1, 'GgLlTt', { habitat: 'grassland' })),
      ...Array.from({ length: 20 }, (_, i) => skink(i + 21, 'ggLlTt', { habitat: 'grassland' })),
      ...Array.from({ length: 20 }, (_, i) => skink(i + 41, 'ggLlTt', { habitat: 'woodland' })),
    ];
    const w = world(list), j = new Journal();
    j.onAction({ kind: 'hawkPerches', day: 40, endDay: 100, habitat: 'grassland', habitatName: 'Grassland' }, w, sample(40, 60));
    for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 21, 22]) j.onEvent({ kind: 'death', day: 60, id, cause: 'predation' }, w, undefined);
    for (const id of [41, 42, 43]) j.onEvent({ kind: 'death', day: 60, id, cause: 'predation' }, w, undefined); // outside the habitat: not counted
    j.onDay(sample(109, 46), [], w);
    expect(j.takeVerdicts()).toEqual([]);
    j.onDay(sample(110, 46), [], w);
    const [v] = j.takeVerdicts();
    expect(v).toMatchObject({ kind: 'hawkPerches', day: 40 });
    expect(v.text).toMatch(/in the grassland, 90% of brown skinks survived it, against 40% of green ones/);
    const e = j.entries.find(x => x.id === 'selection')!;
    expect(e.title).toBe('The hawk perches you put up in the grassland favoured brown skinks');
    expect(e.evidence).toContain('living in the grassland');
    expect(e.meaning).toMatch(/applied this pressure yourself/);
  });

  it('says so plainly when a stressor shows no clear winner', () => {
    const list = Array.from({ length: 6 }, (_, i) => skink(i + 1, 'GgLlTt', { habitat: 'uplands' }));
    const w = world(list), j = new Journal();
    j.onAction({ kind: 'graze', day: 10, endDay: 40, habitat: 'uplands', habitatName: 'Rocky uplands' }, w, sample(10, 6));
    j.onDay(sample(50, 6), [], w);
    expect(j.takeVerdicts()[0].text).toMatch(/only 6 skinks were living in the rocky uplands/);
  });

  it('does not call a small, noisy gap natural selection', () => {
    const list = [...Array.from({ length: 20 }, (_, i) => skink(i + 1, 'GgLlTt')), ...Array.from({ length: 20 }, (_, i) => skink(i + 21, 'ggLlTt'))];
    const w = world(list), j = new Journal();
    j.onEvent({ kind: 'env', day: 40, event: { id: 1, kind: 'drought', startDay: 40, endDay: 50, severity: 0.8 } }, w, sample(40, 40));
    for (const id of [21, 22, 23, 24, 1, 2]) j.onEvent({ kind: 'death', day: 45, id, cause: 'starvation' }, w, undefined);
    j.onDay(sample(60, 34), [], w);
    expect(j.has('selection')).toBe(false);
  });

  it('finds a bottleneck when a large population crashes, and says how much diversity is left', () => {
    const j = new Journal(), w = world([skink(1, 'GgLlTt'), skink(2, 'GgLlTt')]);
    const days: DaySample[] = [];
    for (let d = 1; d <= 100; d++) {
      const pop = d < 60 ? 120 : 25;
      days.push(sample(d, pop, d < 60 ? {} : { T: 1 }, { he: d < 60 ? 0.45 : 0.2 }));
      j.onDay(days[days.length - 1], days, w);
    }
    const e = j.entries.find(x => x.id === 'bottleneck')!;
    expect(e.title).toBe('The population crashed to 25');
    expect(e.evidence).toContain('There were 120 skinks');
    expect(e.evidence).toContain('from 90% to 40%');
    expect(e.evidence).toContain('Lost completely: t (short)');
  });

  it('calls a swing drift only in a small population where neither form survived better', () => {
    const run = (biasedDeaths: boolean) => {
      const list = [...Array.from({ length: 15 }, (_, i) => skink(i + 1, 'GgLlTt')), ...Array.from({ length: 15 }, (_, i) => skink(i + 16, 'ggLlTt'))];
      const w = world(list), j = new Journal(), days: DaySample[] = [];
      for (let d = 1; d <= 3 * DAYS_PER_SEASON; d++) {
        if (biasedDeaths && d === DAYS_PER_SEASON + 5) for (let id = 16; id <= 25; id++) j.onEvent({ kind: 'death', day: d, id, cause: 'cold' }, w, undefined);
        days.push(sample(d, 30, { G: d <= DAYS_PER_SEASON ? 0.3 : 0.3 + 0.2 * Math.min(1, (d - DAYS_PER_SEASON) / (2 * DAYS_PER_SEASON)) }));
        j.onDay(days[days.length - 1], days, w);
      }
      return j;
    };
    const fair = run(false).entries.find(x => x.id === 'drift');
    expect(fair?.evidence).toMatch(/the green allele \(G\) went from 30% to (40|50)%/);
    expect(run(true).has('drift')).toBe(false);
  });
});

describe('Journal: in a real run', () => {
  const sim = new Simulation({ seed: 42 }, { env: createEnvironment(), fitness: environmentFitness });
  const log = new ResearchLog();
  log.observe(sim);
  for (let i = 0; i < 3 * DAYS_PER_YEAR * TICKS_PER_DAY; i++) { sim.step(); if (i % 7 === 0) log.observe(sim); }
  log.observe(sim);
  const j = log.journal;

  it('unlocks the early concepts from what happens, in order, each once', () => {
    for (const id of ['variation', 'inheritance', 'dominance', 'selection'] as const) expect(j.has(id)).toBe(true);
    const ids = j.entries.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < j.entries.length; i++) expect(j.entries[i].day).toBeGreaterThanOrEqual(j.entries[i - 1].day);
  });

  it('only quotes numbers that are real percentages and links to a real tab', () => {
    for (const e of j.entries) {
      for (const m of `${e.evidence} ${e.meaning}`.matchAll(/(\d+)%/g)) expect(Number(m[1])).toBeLessThanOrEqual(100);
      expect(e.evidence).not.toMatch(/NaN|undefined|null/);
      expect(e.link.day).toBeLessThanOrEqual(log.latest!.day);
    }
  });
});

describe('Journal wording', () => {
  it('has a concept card for all eight discoveries and a definition for every linked term', () => {
    expect(CONCEPTS.map(c => c.id).sort()).toEqual(['adaptation', 'bottleneck', 'dominance', 'drift', 'inheritance', 'mutation', 'selection', 'variation']);
    for (const t of GLOSSARY) expect(TERM[t.id].def.length).toBeGreaterThan(20);
  });

  it('never says organisms evolve because they need or want to', () => {
    const text = GLOSSARY.map(t => t.def).join(' ');
    expect(text).not.toMatch(/\b(in order to|so that they can|so they could|wants? to|decided)\b/i);
  });
});


describe('Journal save data', () => {
  it('round-trips through JSON mid-run and carries on exactly as before', () => {
    const make = () => new Simulation({ seed: 7 }, { env: createEnvironment(), fitness: environmentFitness });
    const a = make(), logA = new ResearchLog(); logA.observe(a);
    const b = make(), logB = new ResearchLog(); logB.observe(b);
    const half = DAYS_PER_YEAR * TICKS_PER_DAY;
    for (let i = 0; i < half; i++) { a.step(); b.step(); if (i % 7 === 0) { logA.observe(a); logB.observe(b); } }
    const text = JSON.stringify(logB.journal);
    expect(text).not.toMatch(/Infinity|NaN/);
    logB.journal = Journal.fromJSON(JSON.parse(text));
    expect(logB.journal.toJSON()).toEqual(logA.journal.toJSON());
    for (let i = 0; i < half; i++) { a.step(); b.step(); if (i % 7 === 0) { logA.observe(a); logB.observe(b); } }
    expect(logB.journal.toJSON()).toEqual(logA.journal.toJSON());
  });

  it('starts fresh from missing or old data', () => {
    expect(Journal.fromJSON(undefined).entries).toEqual([]);
    expect(Journal.fromJSON({ v: 99 }).entries).toEqual([]);
  });
});
