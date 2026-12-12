import { describe, expect, it } from "vitest";
import {
  createRng,
  genotypeToString,
  locusClass,
  parseGenotype,
  phenotypeOf,
  randomGenotype,
  populationStats,
} from "..";

describe("genotype to phenotype (complete dominance)", () => {
  it.each([
    ["GGLLTT", { colour: "green", size: "large", tail: "long" }],
    ["GgLlTt", { colour: "green", size: "large", tail: "long" }],
    ["ggllTT", { colour: "brown", size: "small", tail: "long" }],
    ["gGlLtt", { colour: "green", size: "large", tail: "short" }],
    ["gglltt", { colour: "brown", size: "small", tail: "short" }],
  ])("%s", (text, expected) => {
    expect(phenotypeOf(parseGenotype(text))).toEqual(expected);
  });

  it("distinguishes genotype from phenotype: GG and Gg look the same but are different genotypes", () => {
    const a = parseGenotype("GGllTT");
    const b = parseGenotype("GgllTT");
    expect(phenotypeOf(a)).toEqual(phenotypeOf(b));
    expect(locusClass(a, "G")).toBe("homozygousDominant");
    expect(locusClass(b, "G")).toBe("heterozygous");
  });

  it("writes genotypes with the dominant allele first", () => {
    expect(genotypeToString(parseGenotype("gGlLtT"))).toBe("GgLlTt");
  });

  it("rejects malformed genotypes", () => {
    expect(() => parseGenotype("GgLl")).toThrow();
    expect(() => parseGenotype("GLgLTt")).toThrow();
  });

  it("genotypes are frozen so nothing can rewrite genes", () => {
    const g = parseGenotype("GgLlTt");
    expect(Object.isFrozen(g)).toBe(true);
    expect(Object.isFrozen(g.G)).toBe(true);
    expect(() => {
      (g.G as unknown as string[])[0] = "g";
    }).toThrow();
  });
});

describe("seeded RNG", () => {
  it("replays exactly from the same seed", () => {
    const a = createRng("wren");
    const b = createRng("wren");
    const sa = Array.from({ length: 50 }, () => genotypeToString(randomGenotype(a)));
    const sb = Array.from({ length: 50 }, () => genotypeToString(randomGenotype(b)));
    expect(sa).toEqual(sb);
  });

  it("differs between seeds", () => {
    const a = createRng(1);
    const b = createRng(2);
    expect(a.next()).not.toBe(b.next());
  });

  it("founders follow the requested allele frequencies", () => {
    const rng = createRng(7);
    const pop = Array.from({ length: 20000 }, () => randomGenotype(rng, { G: 0.8, L: 0.3, T: 0.5 }));
    const s = populationStats(pop);
    expect(s.loci.G.p).toBeCloseTo(0.8, 1);
    expect(s.loci.L.p).toBeCloseTo(0.3, 1);
    expect(s.loci.T.p).toBeCloseTo(0.5, 1);
  });
});
