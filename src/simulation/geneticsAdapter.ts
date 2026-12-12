/**
 * The simulation's only door into src/genetics. If the genetics API changes, update this file.
 */
import { breed, phenotypeOf as gPhenotypeOf, randomGenotype, type DominantAlleleFrequencies, type MutationEvent } from '../genetics';
import type { Genotype, Phenotype, Rng } from './types';

export type Mutation = MutationEvent;

export const phenotypeOf = (g: Genotype): Phenotype => gPhenotypeOf(g);

export function randomFounder(rng: Rng, freqs?: Partial<DominantAlleleFrequencies>): Genotype {
  return randomGenotype(rng, { G: 0.5, L: 0.5, T: 0.5, ...freqs });
}

/** Offspring genotype from two parents, plus any mutations made. */
export function inherit(mother: Genotype, father: Genotype, rng: Rng, mutationRate: number): { genotype: Genotype; mutations: readonly Mutation[] } {
  return breed(mother, father, rng, { mutationRate });
}

/** Dominant-allele frequency per locus (G, L, T) among the given genotypes. */
export function dominantFrequencies(gs: readonly Genotype[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!gs.length) return out;
  for (const locus of ['G', 'L', 'T'] as const) {
    let dom = 0;
    for (const g of gs) for (const a of g[locus]) if (a === locus) dom++;
    out[locus] = dom / (gs.length * 2);
  }
  return out;
}
