import { isDominant, locusClass, phenotypeKey, phenotypeOf, genotypeToString } from "./genotype";
import { LOCI, type Genotype, type Locus, type LocusGenotypeClass } from "./types";

export interface LocusStats {
  /** Frequency of the dominant allele (p). */
  readonly p: number;
  /** Frequency of the recessive allele (q = 1 - p). */
  readonly q: number;
  readonly alleleCounts: { readonly dominant: number; readonly recessive: number };
  readonly genotypeCounts: Readonly<Record<LocusGenotypeClass, number>>;
  readonly genotypeFrequencies: Readonly<Record<LocusGenotypeClass, number>>;
  /** Hardy-Weinberg expected frequencies p^2, 2pq, q^2. */
  readonly hardyWeinberg: Readonly<Record<LocusGenotypeClass, number>>;
  /** Observed heterozygosity (share of heterozygotes). */
  readonly observedHeterozygosity: number;
  /** Expected heterozygosity 2pq (gene diversity). */
  readonly expectedHeterozygosity: number;
  /** Inbreeding coefficient F = 1 - Ho/He (0 when He = 0). */
  readonly fixationIndex: number;
  /** One allele has been lost. */
  readonly fixed: boolean;
}

export interface PopulationStats {
  readonly size: number;
  readonly loci: Readonly<Record<Locus, LocusStats>>;
  /** Counts of each visible trait value. */
  readonly traits: {
    readonly colour: { readonly green: number; readonly brown: number };
    readonly size: { readonly large: number; readonly small: number };
    readonly tail: { readonly long: number; readonly short: number };
  };
  /** Counts of each full phenotype, keyed "green/large/long". */
  readonly phenotypeCounts: ReadonlyMap<string, number>;
  /** Counts of each multi-locus genotype, keyed "GgLlTt". */
  readonly genotypeCounts: ReadonlyMap<string, number>;
  /** Mean observed heterozygosity across loci. */
  readonly meanObservedHeterozygosity: number;
  /** Mean expected heterozygosity (2pq) across loci: the headline diversity score, 0 to 0.5. */
  readonly meanExpectedHeterozygosity: number;
  /** Loci where both alleles are still present. */
  readonly polymorphicLoci: number;
  /** Distinct multi-locus genotypes present (max 27). */
  readonly distinctGenotypes: number;
}

const ZERO_CLASSES = (): Record<LocusGenotypeClass, number> => ({
  homozygousDominant: 0,
  heterozygous: 0,
  homozygousRecessive: 0,
});

function locusStats(pop: readonly Genotype[], locus: Locus): LocusStats {
  const counts = ZERO_CLASSES();
  let dom = 0;
  for (const g of pop) {
    counts[locusClass(g, locus)]++;
    dom += Number(isDominant(g[locus][0])) + Number(isDominant(g[locus][1]));
  }
  const n = pop.length;
  const total = 2 * n;
  const p = total ? dom / total : 0;
  const q = total ? 1 - p : 0;
  const freq = (c: number) => (n ? c / n : 0);
  const ho = freq(counts.heterozygous);
  const he = 2 * p * q;
  return {
    p,
    q,
    alleleCounts: { dominant: dom, recessive: total - dom },
    genotypeCounts: counts,
    genotypeFrequencies: {
      homozygousDominant: freq(counts.homozygousDominant),
      heterozygous: ho,
      homozygousRecessive: freq(counts.homozygousRecessive),
    },
    hardyWeinberg: { homozygousDominant: p * p, heterozygous: he, homozygousRecessive: q * q },
    observedHeterozygosity: ho,
    expectedHeterozygosity: he,
    fixationIndex: he > 0 ? 1 - ho / he : 0,
    fixed: n > 0 && (dom === 0 || dom === total),
  };
}

/** Allele, genotype and phenotype frequencies plus diversity measures. */
export function populationStats(pop: readonly Genotype[]): PopulationStats {
  const loci = {
    G: locusStats(pop, "G"),
    L: locusStats(pop, "L"),
    T: locusStats(pop, "T"),
  };
  const traits = {
    colour: { green: 0, brown: 0 },
    size: { large: 0, small: 0 },
    tail: { long: 0, short: 0 },
  };
  const phenotypeCounts = new Map<string, number>();
  const genotypeCounts = new Map<string, number>();
  for (const g of pop) {
    const ph = phenotypeOf(g);
    traits.colour[ph.colour]++;
    traits.size[ph.size]++;
    traits.tail[ph.tail]++;
    const pk = phenotypeKey(ph);
    phenotypeCounts.set(pk, (phenotypeCounts.get(pk) ?? 0) + 1);
    const gk = genotypeToString(g);
    genotypeCounts.set(gk, (genotypeCounts.get(gk) ?? 0) + 1);
  }
  const mean = (f: (s: LocusStats) => number) => LOCI.reduce((a, l) => a + f(loci[l]), 0) / LOCI.length;
  return {
    size: pop.length,
    loci,
    traits,
    phenotypeCounts,
    genotypeCounts,
    meanObservedHeterozygosity: mean((s) => s.observedHeterozygosity),
    meanExpectedHeterozygosity: mean((s) => s.expectedHeterozygosity),
    polymorphicLoci: LOCI.filter((l) => pop.length > 0 && !loci[l].fixed).length,
    distinctGenotypes: genotypeCounts.size,
  };
}

/**
 * Pearson chi-square of observed genotype counts at a locus against
 * Hardy-Weinberg expectation (1 degree of freedom). Useful for the
 * "Is this population in Hardy-Weinberg equilibrium?" lesson.
 */
export function hardyWeinbergChiSquare(stats: LocusStats, n: number): number {
  let chi = 0;
  for (const k of Object.keys(stats.hardyWeinberg) as LocusGenotypeClass[]) {
    const expected = stats.hardyWeinberg[k] * n;
    if (expected > 0) chi += (stats.genotypeCounts[k] - expected) ** 2 / expected;
  }
  return chi;
}
