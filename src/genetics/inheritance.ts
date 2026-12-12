import { makeGenotype, otherAllele } from "./genotype";
import { chance, randInt, type RandomSource } from "./rng";
import { LOCI, type AlleleOf, type Gamete, type Genotype, type Locus, type MutationEvent } from "./types";

/**
 * Chance that any single allele mutates when passed to an offspring.
 * Real rates are far lower (around 1e-8 per base); this is exaggerated so
 * players can see mutation happen within a session.
 */
export const DEFAULT_MUTATION_RATE = 1e-3;

export interface BreedOptions {
  /** Per-allele, per-birth mutation probability. Default 1e-3. */
  mutationRate?: number;
}

export interface BreedResult {
  readonly genotype: Genotype;
  /** Mutations that occurred in this birth (usually none). */
  readonly mutations: readonly MutationEvent[];
}

/**
 * Meiosis: pick one of the parent's two alleles at each locus, independently
 * (the three genes are treated as unlinked, so they assort independently).
 * Each transmitted allele may then mutate to the other allele. Mutation is
 * symmetric (G->g as likely as g->G), so it has no preferred direction.
 */
export function makeGamete(
  parent: Genotype,
  rng: RandomSource,
  mutationRate: number,
  who: "mother" | "father",
  mutations: MutationEvent[],
): Gamete {
  const pick = <L extends Locus>(locus: L): AlleleOf<L> => {
    const allele = parent[locus][randInt(rng, 2)] as AlleleOf<L>;
    if (mutationRate > 0 && chance(rng, mutationRate)) {
      const to = otherAllele(locus, allele);
      mutations.push({ locus, from: allele, to, parent: who });
      return to;
    }
    return allele;
  };
  // Explicit order keeps RNG consumption stable.
  const G = pick("G");
  const L = pick("L");
  const T = pick("T");
  return { G, L, T };
}

/** Fuse two gametes. Allele order is [maternal, paternal]. */
export function fertilise(egg: Gamete, sperm: Gamete): Genotype {
  return makeGenotype({
    G: [egg.G, sperm.G],
    L: [egg.L, sperm.L],
    T: [egg.T, sperm.T],
  });
}

/** Produce one offspring: one allele from each parent at every locus. */
export function breed(
  mother: Genotype,
  father: Genotype,
  rng: RandomSource,
  options: BreedOptions = {},
): BreedResult {
  const rate = options.mutationRate ?? DEFAULT_MUTATION_RATE;
  if (rate < 0 || rate > 1) throw new Error(`mutationRate must be in [0, 1], got ${rate}`);
  const mutations: MutationEvent[] = [];
  const egg = makeGamete(mother, rng, rate, "mother", mutations);
  const sperm = makeGamete(father, rng, rate, "father", mutations);
  return { genotype: fertilise(egg, sperm), mutations };
}

/**
 * Exact Mendelian expectation for a cross (no mutation): probability of each
 * offspring genotype string. Handy for the in-game Punnett square view.
 */
export function crossProbabilities(mother: Genotype, father: Genotype): Map<string, number> {
  let dist = new Map<string, number>([["", 1]]);
  for (const locus of LOCI) {
    const next = new Map<string, number>();
    for (const [prefix, p] of dist) {
      for (const a of mother[locus]) {
        for (const b of father[locus]) {
          const pair = a === a.toUpperCase() || b !== b.toUpperCase() ? a + b : b + a;
          const key = prefix + pair;
          next.set(key, (next.get(key) ?? 0) + p / 4);
        }
      }
    }
    dist = next;
  }
  return dist;
}
