import { type RandomSource } from "./rng";
import type { Phenotype, Trait } from "./types";

/**
 * Fitness hooks.
 *
 * Selection in this game acts ONLY through survival and reproduction:
 * the environment makes some phenotypes more or less likely to die or to
 * breed. Nothing here (or anywhere) edits an organism's genes.
 *
 * The environment module owns the context type (temperature, rainfall,
 * habitat, season, ...) and supplies a FitnessModel for it. Multipliers are
 * relative: 1 = neutral, >1 = better than average, <1 = worse, 0 = cannot.
 */
export interface FitnessModel<Ctx = unknown> {
  /** Relative survival. Death hazard is divided by this. */
  survival(phenotype: Phenotype, ctx: Ctx): number;
  /** Relative reproductive success (mating / fecundity weight). */
  reproduction(phenotype: Phenotype, ctx: Ctx): number;
}

export const neutralFitness: FitnessModel<unknown> = {
  survival: () => 1,
  reproduction: () => 1,
};

/** Multiplier for one trait value under a given context. */
export type TraitEffect<Ctx> = (ctx: Ctx) => number;

/**
 * Per-trait effects, e.g.
 *   { colour: { green: c => c.habitat === 'woodland' ? 1.2 : 0.9, brown: ... } }
 * Missing entries count as 1 (neutral). Effects of different traits multiply.
 */
export type TraitEffects<Ctx> = {
  [T in Trait]?: { [V in Phenotype[T]]?: TraitEffect<Ctx> };
};

function traitProduct<Ctx>(effects: TraitEffects<Ctx>, phenotype: Phenotype, ctx: Ctx): number {
  let m = 1;
  for (const trait of Object.keys(effects) as Trait[]) {
    const byValue = effects[trait] as Record<string, TraitEffect<Ctx> | undefined> | undefined;
    const fn = byValue?.[phenotype[trait]];
    if (fn) m *= Math.max(0, fn(ctx));
  }
  return m;
}

/** Build a FitnessModel from per-trait effect tables. */
export function traitFitness<Ctx>(spec: {
  survival?: TraitEffects<Ctx>;
  reproduction?: TraitEffects<Ctx>;
}): FitnessModel<Ctx> {
  return {
    survival: (p, c) => (spec.survival ? traitProduct(spec.survival, p, c) : 1),
    reproduction: (p, c) => (spec.reproduction ? traitProduct(spec.reproduction, p, c) : 1),
  };
}

/** Multiply several models together (e.g. climate x predation x habitat). */
export function combineFitness<Ctx>(...models: FitnessModel<Ctx>[]): FitnessModel<Ctx> {
  return {
    survival: (p, c) => models.reduce((m, f) => m * Math.max(0, f.survival(p, c)), 1),
    reproduction: (p, c) => models.reduce((m, f) => m * Math.max(0, f.reproduction(p, c)), 1),
  };
}

/**
 * Probability of dying in one time step. The base hazard (age, starvation,
 * etc., decided by the simulation) is scaled by phenotype survival fitness.
 */
export function deathProbability(baseHazard: number, survivalMultiplier: number): number {
  if (baseHazard <= 0) return 0;
  if (survivalMultiplier <= 0) return 1;
  return Math.min(1, baseHazard / survivalMultiplier);
}

/** Roll whether an organism survives this step. */
export function survives<Ctx>(
  phenotype: Phenotype,
  ctx: Ctx,
  model: FitnessModel<Ctx>,
  baseHazard: number,
  rng: RandomSource,
): boolean {
  return !(rng.next() < deathProbability(baseHazard, model.survival(phenotype, ctx)));
}

/** Pick an index with probability proportional to its weight. -1 if all zero. */
export function weightedIndex(weights: readonly number[], rng: RandomSource): number {
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  if (total <= 0) return -1;
  let r = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i]);
    if (r < 0) return i;
  }
  return weights.length - 1;
}
