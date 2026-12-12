import { describe, expect, it } from "vitest";
import { breed, createRng, crossProbabilities, locusClass, parseGenotype, phenotypeOf, type Genotype } from "..";
import { CHI2_CRIT_001, chiSquare } from "./helpers";

const N = 40000;

function offspring(m: string, f: string, seed: number): Genotype[] {
  const rng = createRng(seed);
  const mother = parseGenotype(m);
  const father = parseGenotype(f);
  return Array.from({ length: N }, () => breed(mother, father, rng, { mutationRate: 0 }).genotype);
}

describe("Mendelian inheritance", () => {
  it("every offspring gets exactly one allele from each parent at every locus", () => {
    const rng = createRng(3);
    const mother = parseGenotype("GGllTt");
    const father = parseGenotype("ggLLtt");
    for (let i = 0; i < 1000; i++) {
      const { genotype } = breed(mother, father, rng, { mutationRate: 0 });
      expect(mother.G).toContain(genotype.G[0]);
      expect(father.G).toContain(genotype.G[1]);
      expect(mother.L).toContain(genotype.L[0]);
      expect(father.L).toContain(genotype.L[1]);
      expect(mother.T).toContain(genotype.T[0]);
      expect(father.T).toContain(genotype.T[1]);
    }
  });

  it("true-breeding cross GG x gg gives all Gg (green)", () => {
    const kids = offspring("GGLLTT", "ggLLTT", 11).slice(0, 2000);
    expect(kids.every((k) => locusClass(k, "G") === "heterozygous")).toBe(true);
    expect(kids.every((k) => phenotypeOf(k).colour === "green")).toBe(true);
  });

  it("monohybrid Gg x Gg gives a 3:1 phenotype ratio", () => {
    const kids = offspring("GgLLTT", "GgLLTT", 1);
    const green = kids.filter((k) => phenotypeOf(k).colour === "green").length;
    const chi = chiSquare([green, N - green], [3, 1]);
    expect(chi).toBeLessThan(CHI2_CRIT_001[1]);
    expect(green / N).toBeCloseTo(0.75, 2);
  });

  it("monohybrid Gg x Gg gives a 1:2:1 genotype ratio", () => {
    const kids = offspring("GgLLTT", "GgLLTT", 2);
    const c = { homozygousDominant: 0, heterozygous: 0, homozygousRecessive: 0 };
    for (const k of kids) c[locusClass(k, "G")]++;
    const chi = chiSquare([c.homozygousDominant, c.heterozygous, c.homozygousRecessive], [1, 2, 1]);
    expect(chi).toBeLessThan(CHI2_CRIT_001[2]);
  });

  it("test cross Gg x gg gives 1:1", () => {
    const kids = offspring("GgLLTT", "ggLLTT", 5);
    const green = kids.filter((k) => phenotypeOf(k).colour === "green").length;
    expect(chiSquare([green, N - green], [1, 1])).toBeLessThan(CHI2_CRIT_001[1]);
  });

  it("dihybrid GgLl x GgLl gives 9:3:3:1 (independent assortment)", () => {
    const kids = offspring("GgLlTT", "GgLlTT", 4);
    const counts = { "green/large": 0, "green/small": 0, "brown/large": 0, "brown/small": 0 };
    for (const k of kids) {
      const p = phenotypeOf(k);
      counts[`${p.colour}/${p.size}` as keyof typeof counts]++;
    }
    const obs = [counts["green/large"], counts["green/small"], counts["brown/large"], counts["brown/small"]];
    expect(chiSquare(obs, [9, 3, 3, 1])).toBeLessThan(CHI2_CRIT_001[3]);
  });

  it("crossProbabilities gives the exact Punnett square", () => {
    const probs = crossProbabilities(parseGenotype("GgLLTT"), parseGenotype("GgLLTT"));
    expect(probs.get("GGLLTT")).toBeCloseTo(0.25);
    expect(probs.get("GgLLTT")).toBeCloseTo(0.5);
    expect(probs.get("ggLLTT")).toBeCloseTo(0.25);
    const tri = crossProbabilities(parseGenotype("GgLlTt"), parseGenotype("GgLlTt"));
    expect(tri.size).toBe(27);
    expect([...tri.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
});
