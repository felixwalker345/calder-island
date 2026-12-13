/**
 * How many hunting birds to paint over each habitat. Purely visual: it reads the same bird
 * hazard the simulation uses (environment/selection.ts) and never feeds back into the rules.
 */
import { allPhenotypes, computeModifiers, SELECTION, type FitnessContext, type TraitView } from '../environment';

export const BIRD_HABITATS = ['woodland', 'grassland', 'uplands', 'wetland'] as const;
export type BirdHabitat = typeof BIRD_HABITATS[number];
export type BirdRisk = Record<BirdHabitat, number>;

/** Most birds painted over one habitat. */
export const MAX_BIRDS = 4;

/**
 * Mean bird hazard for the skinks living in each habitat, relative to the base rate
 * (1 = an average skink on fully open ground). With no skinks there, the mean over every
 * phenotype stands in, so empty habitats still show how dangerous they are.
 */
export function habitatBirdRisk(
  contextIn: (h: BirdHabitat) => FitnessContext,
  skinks: Iterable<{ habitat: string; phenotype: TraitView }>,
): BirdRisk {
  const sum: BirdRisk = { woodland: 0, grassland: 0, uplands: 0, wetland: 0 };
  const n: BirdRisk = { woodland: 0, grassland: 0, uplands: 0, wetland: 0 };
  const ctx = {} as Record<BirdHabitat, FitnessContext>;
  for (const h of BIRD_HABITATS) ctx[h] = contextIn(h);
  for (const s of skinks) {
    const h = s.habitat as BirdHabitat; if (!(h in ctx)) continue;
    sum[h] += computeModifiers(s.phenotype, ctx[h]).predationHazard; n[h]++;
  }
  const out = {} as BirdRisk;
  for (const h of BIRD_HABITATS) {
    let r: number;
    if (n[h] > 0) r = sum[h] / n[h];
    else { const all = allPhenotypes(); r = all.reduce((a, p) => a + computeModifiers(p, ctx[h]).predationHazard, 0) / all.length; }
    out[h] = r / SELECTION.predationBase;
  }
  return out;
}

/** Relative risk to a number of birds: sheltered woodland gets none or one, open grass up to four. */
export function birdCount(risk: number): number {
  return Math.max(0, Math.min(MAX_BIRDS, Math.round(risk * 3)));
}
