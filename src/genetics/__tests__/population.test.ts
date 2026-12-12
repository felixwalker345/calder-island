import { describe, expect, it } from "vitest";
import {
  breed,
  createRng,
  hardyWeinbergChiSquare,
  makeGenotype,
  nextGeneration,
  parseGenotype,
  populationStats,
  randomGenotype,
  traitFitness,
  type Genotype,
} from "..";
import { CHI2_CRIT_001, mean, variance } from "./helpers";

function homozygousOnly(n: number, p: number): Genotype[] {
  // A population of only GG and gg: right allele frequency, but far from Hardy-Weinberg.
  const nG = Math.round(n * p);
  return Array.from({ length: n }, (_, i) => parseGenotype(i < nG ? "GGLLTT" : "ggLLTT"));
}

describe("Hardy-Weinberg equilibrium (no selection, no mutation, large population)", () => {
  it("one round of random mating restores p^2 : 2pq : q^2", () => {
    const rng = createRng(10);
    const start = homozygousOnly(20000, 0.7);
    expect(populationStats(start).loci.G.observedHeterozygosity).toBe(0);
    const { offspring } = nextGeneration(start, rng, { mutationRate: 0 });
    const s = populationStats(offspring);
    expect(s.loci.G.genotypeFrequencies.homozygousDominant).toBeCloseTo(0.49, 1);
    expect(s.loci.G.genotypeFrequencies.heterozygous).toBeCloseTo(0.42, 1);
    expect(s.loci.G.genotypeFrequencies.homozygousRecessive).toBeCloseTo(0.09, 1);
    expect(hardyWeinbergChiSquare(s.loci.G, s.size)).toBeLessThan(CHI2_CRIT_001[1]);
  });

  it("allele frequencies stay stable across 30 generations", () => {
    const rng = createRng(11);
    const N = 20000;
    const GENS = 30;
    let pop = Array.from({ length: N }, () => randomGenotype(rng, { G: 0.7, L: 0.4, T: 0.5 }));
    const start = populationStats(pop);
    for (let gen = 0; gen < GENS; gen++) pop = nextGeneration(pop, rng, { mutationRate: 0 }).offspring;
    const s = populationStats(pop);
    for (const locus of ["G", "L", "T"] as const) {
      const p0 = start.loci[locus].p;
      // Only drift is acting; allow 4 standard deviations of drift: sqrt(p q t / 2N).
      const sd = Math.sqrt((p0 * (1 - p0) * GENS) / (2 * N));
      expect(Math.abs(s.loci[locus].p - p0)).toBeLessThan(4 * sd);
      expect(hardyWeinbergChiSquare(s.loci[locus], s.size)).toBeLessThan(CHI2_CRIT_001[1]);
    }
  });
});

describe("genetic drift", () => {
  function driftRun(n: number, generations: number, seed: number) {
    const rng = createRng(seed);
    let pop = Array.from({ length: n }, () => randomGenotype(rng, { G: 0.5, L: 0.5, T: 0.5 }));
    const p0 = populationStats(pop).loci.G.p;
    for (let g = 0; g < generations; g++) pop = nextGeneration(pop, rng, { mutationRate: 0 }).offspring;
    const s = populationStats(pop).loci.G;
    return { change: s.p - p0, fixed: s.fixed, he: s.expectedHeterozygosity };
  }

  const REPS = 200;
  const GENS = 20;
  const small = Array.from({ length: REPS }, (_, i) => driftRun(20, GENS, 1000 + i));
  const large = Array.from({ length: REPS }, (_, i) => driftRun(500, GENS, 5000 + i));

  it("allele frequencies wander much more in small populations", () => {
    const vs = variance(small.map((r) => r.change));
    const vl = variance(large.map((r) => r.change));
    expect(vs).toBeGreaterThan(5 * vl);
    // Theory: Var = p q (1 - (1 - 1/2N)^t). N=20, t=20 -> ~0.10; N=500 -> ~0.005.
    expect(vs).toBeGreaterThan(0.05);
    expect(vl).toBeLessThan(0.01);
  });

  it("drift has no preferred direction", () => {
    expect(Math.abs(mean(small.map((r) => r.change)))).toBeLessThan(0.06);
    expect(Math.abs(mean(large.map((r) => r.change)))).toBeLessThan(0.02);
  });

  it("small populations lose alleles (fixation) and diversity faster", () => {
    const fixedSmall = small.filter((r) => r.fixed).length;
    const fixedLarge = large.filter((r) => r.fixed).length;
    expect(fixedSmall).toBeGreaterThan(20);
    expect(fixedLarge).toBe(0);
    expect(mean(small.map((r) => r.he))).toBeLessThan(mean(large.map((r) => r.he)));
  });
});

describe("mutation", () => {
  it("happens at about the default rate of 1e-3 per allele per birth", () => {
    const rng = createRng(20);
    const parent = parseGenotype("GgLlTt");
    let mutations = 0;
    const births = 100000;
    for (let i = 0; i < births; i++) mutations += breed(parent, parent, rng).mutations.length;
    const rate = mutations / (births * 6); // 6 transmitted alleles per birth
    expect(rate).toBeGreaterThan(0.0008);
    expect(rate).toBeLessThan(0.0012);
  });

  it("is reported with locus, direction and parent", () => {
    const rng = createRng(21);
    const { genotype, mutations } = breed(parseGenotype("GGLLTT"), parseGenotype("GGLLTT"), rng, {
      mutationRate: 1,
    });
    expect(genotype).toEqual(parseGenotype("gglltt"));
    expect(mutations).toHaveLength(6);
    expect(mutations[0]).toMatchObject({ locus: "G", from: "G", to: "g", parent: "mother" });
  });

  it("is not directional: G->g and g->G are equally likely", () => {
    const rng = createRng(22);
    const parent = parseGenotype("GgLlTt");
    let toRecessive = 0;
    let toDominant = 0;
    for (let i = 0; i < 20000; i++) {
      for (const m of breed(parent, parent, rng, { mutationRate: 0.05 }).mutations) {
        if (m.to === m.to.toLowerCase()) toRecessive++;
        else toDominant++;
      }
    }
    const total = toRecessive + toDominant;
    expect(Math.abs(toRecessive / total - 0.5)).toBeLessThan(0.02);
  });

  it("can create the recessive allele from a population that lacks it, and pushes towards 50:50, not to fixation", () => {
    const rng = createRng(23);
    let pop = Array.from({ length: 2000 }, () => parseGenotype("GGLLTT"));
    for (let g = 0; g < 60; g++) pop = nextGeneration(pop, rng, { mutationRate: 0.02 }).offspring;
    const p = populationStats(pop).loci.G.p;
    // Symmetric mutation equilibrium is p = 0.5; after 60 gens at u = 0.02, p ~ 0.5 + 0.5(1-2u)^60 ~ 0.65
    expect(p).toBeLessThan(0.8);
    expect(p).toBeGreaterThan(0.5);
  });

  it("is off when mutationRate is 0", () => {
    const rng = createRng(24);
    const parent = parseGenotype("GGLLTT");
    for (let i = 0; i < 5000; i++) expect(breed(parent, parent, rng, { mutationRate: 0 }).mutations).toHaveLength(0);
  });
});

describe("natural selection through fitness hooks", () => {
  type Ctx = { habitat: "woodland" | "grassland" };
  // Green blends into woodland; brown blends into dry grassland. Neither is always better.
  const camouflage = traitFitness<Ctx>({
    survival: {
      colour: {
        green: (c) => (c.habitat === "woodland" ? 1.3 : 0.8),
        brown: (c) => (c.habitat === "woodland" ? 0.8 : 1.3),
      },
    },
  });

  function evolve(habitat: Ctx["habitat"], seed: number) {
    const rng = createRng(seed);
    let pop = Array.from({ length: 1000 }, () => randomGenotype(rng));
    for (let g = 0; g < 25; g++) {
      pop = nextGeneration(pop, rng, { fitness: camouflage, ctx: { habitat }, mutationRate: 0 }).offspring;
    }
    return populationStats(pop).loci.G.p;
  }

  it("the favoured colour rises, and which colour is favoured depends on the environment", () => {
    expect(evolve("woodland", 30)).toBeGreaterThan(0.7);
    expect(evolve("grassland", 31)).toBeLessThan(0.3);
  });

  it("selection never edits the parents' genes", () => {
    const rng = createRng(32);
    const parents = Array.from({ length: 200 }, () => randomGenotype(rng));
    const before = parents.map((g) => JSON.stringify(g));
    nextGeneration(parents, rng, { fitness: camouflage, ctx: { habitat: "woodland" } });
    expect(parents.map((g) => JSON.stringify(g))).toEqual(before);
    expect(parents.every((g) => Object.isFrozen(g))).toBe(true);
  });

  it("every offspring is a genuine product of two parents", () => {
    const rng = createRng(33);
    const parents = [parseGenotype("GGLLTT"), parseGenotype("gglltt")];
    const { offspring } = nextGeneration(parents, rng, { size: 100, mutationRate: 0 });
    expect(offspring.every((k) => JSON.stringify(k) === JSON.stringify(makeGenotype({ G: ["G", "g"], L: ["L", "l"], T: ["T", "t"] })) || JSON.stringify(k) === JSON.stringify(makeGenotype({ G: ["g", "G"], L: ["l", "L"], T: ["t", "T"] })))).toBe(true);
  });
});

describe("population stats", () => {
  it("reports allele, genotype and phenotype frequencies and diversity", () => {
    const pop = ["GGLLTT", "GgLlTt", "gglltt", "GgLLtt"].map(parseGenotype);
    const s = populationStats(pop);
    expect(s.size).toBe(4);
    expect(s.loci.G.p).toBeCloseTo(4 / 8);
    expect(s.loci.G.genotypeCounts).toEqual({ homozygousDominant: 1, heterozygous: 2, homozygousRecessive: 1 });
    expect(s.loci.G.observedHeterozygosity).toBeCloseTo(0.5);
    expect(s.loci.G.expectedHeterozygosity).toBeCloseTo(0.5);
    expect(s.traits.colour).toEqual({ green: 3, brown: 1 });
    expect(s.traits.tail).toEqual({ long: 2, short: 2 });
    expect(s.phenotypeCounts.get("green/large/long")).toBe(2);
    expect(s.distinctGenotypes).toBe(4);
    expect(s.polymorphicLoci).toBe(3);
  });

  it("handles an empty population", () => {
    const s = populationStats([]);
    expect(s.size).toBe(0);
    expect(s.loci.G.p).toBe(0);
    expect(s.polymorphicLoci).toBe(0);
  });

  it("flags fixed loci", () => {
    const s = populationStats(["GGLlTT", "GGllTT"].map(parseGenotype));
    expect(s.loci.G.fixed).toBe(true);
    expect(s.loci.L.fixed).toBe(false);
    expect(s.polymorphicLoci).toBe(1);
  });
});
