import { chance, type RandomSource } from "./rng";
import {
  LOCI,
  LOCUS_INFO,
  type AlleleOf,
  type Genotype,
  type Locus,
  type LocusGenotypeClass,
  type Phenotype,
} from "./types";

export function isDominant(allele: string): boolean {
  return allele === allele.toUpperCase();
}

export function dominantOf<L extends Locus>(locus: L): AlleleOf<L> {
  return locus;
}

export function recessiveOf<L extends Locus>(locus: L): AlleleOf<L> {
  return locus.toLowerCase() as AlleleOf<L>;
}

/** The other allele at the same locus (used by mutation). */
export function otherAllele<L extends Locus>(locus: L, allele: AlleleOf<L>): AlleleOf<L> {
  return isDominant(allele) ? recessiveOf(locus) : dominantOf(locus);
}

export function locusClass(genotype: Genotype, locus: Locus): LocusGenotypeClass {
  const [a, b] = genotype[locus];
  const dom = Number(isDominant(a)) + Number(isDominant(b));
  return dom === 2 ? "homozygousDominant" : dom === 1 ? "heterozygous" : "homozygousRecessive";
}

/** Complete dominance: one dominant allele is enough to show the dominant trait. */
export function phenotypeOf(genotype: Genotype): Phenotype {
  const shows = (locus: Locus) => genotype[locus].some(isDominant);
  return {
    colour: shows("G") ? LOCUS_INFO.G.dominant : LOCUS_INFO.G.recessive,
    size: shows("L") ? LOCUS_INFO.L.dominant : LOCUS_INFO.L.recessive,
    tail: shows("T") ? LOCUS_INFO.T.dominant : LOCUS_INFO.T.recessive,
  };
}

/** Canonical text form with the dominant allele first, e.g. "GgllTT". */
export function genotypeToString(genotype: Genotype): string {
  return LOCI.map((l) => locusToString(genotype, l)).join("");
}

export function locusToString(genotype: Genotype, locus: Locus): string {
  const [a, b] = genotype[locus];
  return isDominant(b) && !isDominant(a) ? b + a : a + b;
}

/** Short label for a phenotype, e.g. "green, small, long-tailed". */
export function phenotypeKey(p: Phenotype): string {
  return `${p.colour}/${p.size}/${p.tail}`;
}

/** Parse "GgLlTt" (any order within a pair) into a frozen genotype. */
export function parseGenotype(text: string): Genotype {
  if (!/^[Gg]{2}[Ll]{2}[Tt]{2}$/.test(text)) {
    throw new Error(`Invalid genotype "${text}". Expected six letters like "GgLlTt".`);
  }
  return makeGenotype({
    G: [text[0], text[1]] as [AlleleOf<"G">, AlleleOf<"G">],
    L: [text[2], text[3]] as [AlleleOf<"L">, AlleleOf<"L">],
    T: [text[4], text[5]] as [AlleleOf<"T">, AlleleOf<"T">],
  });
}

/** Build a deeply frozen genotype so nothing can rewrite genes after birth. */
export function makeGenotype(g: { [L in Locus]: readonly [AlleleOf<L>, AlleleOf<L>] }): Genotype {
  return Object.freeze({
    G: Object.freeze([g.G[0], g.G[1]] as const),
    L: Object.freeze([g.L[0], g.L[1]] as const),
    T: Object.freeze([g.T[0], g.T[1]] as const),
  });
}

/** Frequency of the dominant allele at each locus, used to seed founders. */
export type DominantAlleleFrequencies = { readonly [L in Locus]: number };

export const EVEN_FREQUENCIES: DominantAlleleFrequencies = { G: 0.5, L: 0.5, T: 0.5 };

/**
 * Random founder genotype: each allele drawn independently, so a founder
 * population starts in Hardy-Weinberg proportions.
 */
export function randomGenotype(
  rng: RandomSource,
  freqs: DominantAlleleFrequencies = EVEN_FREQUENCIES,
): Genotype {
  const draw = <L extends Locus>(l: L): AlleleOf<L> =>
    chance(rng, freqs[l]) ? dominantOf(l) : recessiveOf(l);
  return makeGenotype({
    G: [draw("G"), draw("G")],
    L: [draw("L"), draw("L")],
    T: [draw("T"), draw("T")],
  });
}
