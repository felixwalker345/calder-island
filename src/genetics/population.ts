import { breed, DEFAULT_MUTATION_RATE } from "./inheritance";
import { neutralFitness, weightedIndex, type FitnessModel } from "./fitness";
import { phenotypeOf } from "./genotype";
import { randInt, type RandomSource } from "./rng";
import type { Genotype, MutationEvent } from "./types";

export interface GenerationOptions<Ctx> {
  /** Size of the next generation. Defaults to the current size. */
  size?: number;
  fitness?: FitnessModel<Ctx>;
  ctx?: Ctx;
  mutationRate?: number;
}

export interface GenerationResult {
  readonly offspring: Genotype[];
  readonly mutations: MutationEvent[];
}

/**
 * One discrete generation of a Wright-Fisher style population: parents are
 * drawn with probability proportional to survival x reproduction fitness,
 * mate at random (no selfing), and each pair produces one offspring.
 *
 * The real-time game uses individual agents instead; this helper exists for
 * tests, quick "what if" forecasts and teaching panels. It uses exactly the
 * same breed() and fitness hooks as the live simulation.
 */
export function nextGeneration<Ctx>(
  parents: readonly Genotype[],
  rng: RandomSource,
  options: GenerationOptions<Ctx> = {},
): GenerationResult {
  const size = options.size ?? parents.length;
  const fitness = (options.fitness ?? neutralFitness) as FitnessModel<Ctx>;
  const ctx = options.ctx as Ctx;
  const mutationRate = options.mutationRate ?? DEFAULT_MUTATION_RATE;
  const offspring: Genotype[] = [];
  const mutations: MutationEvent[] = [];
  if (parents.length < 2 || size <= 0) return { offspring, mutations };

  const neutral = fitness === neutralFitness;
  const weights = neutral
    ? null
    : parents.map((g) => {
        const ph = phenotypeOf(g);
        return fitness.survival(ph, ctx) * fitness.reproduction(ph, ctx);
      });
  const draw = (): number => (weights ? weightedIndex(weights, rng) : randInt(rng, parents.length));

  for (let i = 0; i < size; i++) {
    const m = draw();
    if (m < 0) break; // nobody can reproduce
    let f = draw();
    let guard = 0;
    while (f === m && guard++ < 50) f = draw();
    if (f === m) break; // only one viable parent
    const child = breed(parents[m], parents[f], rng, { mutationRate });
    offspring.push(child.genotype);
    mutations.push(...child.mutations);
  }
  return { offspring, mutations };
}
