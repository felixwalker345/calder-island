/** Life-cycle and physiology constants for the Calder Island skink. Times in game-days (120 per year). */
import type { LifeStage, Organism, Phenotype } from '../simulation/types';

export const LIFE = {
  incubationDays: 12,
  hatchlingUntil: 48,        // 0.4 years
  juvenileUntil: 120,        // 1.0 year
  matureSmall: 90,           // small skinks breed from 0.75 years
  matureLarge: 120,
  elderFrom: 420,            // 3.5 years
  maxAge: 660,               // 5.5 years
  gestationDays: 6,
  clutchIntervalDays: 40,
  breedSeasons: ['spring', 'summer'] as const,
};

/** Daily background death hazard by stage (before starvation, crowding and selection). */
export function baseHazard(o: Organism): number {
  switch (o.stage) {
    case 'egg': return 0.004;
    case 'hatchling': return 0.006;
    case 'juvenile': return 0.003;
    case 'adult': return 0.0015;
    case 'elder': { const t = (o.ageDays - LIFE.elderFrom) / 120; return 0.0015 + 0.02 * t * t; }
  }
}

export function stageForAge(o: Organism): LifeStage {
  if (o.stage === 'egg') return 'egg';
  if (o.ageDays < LIFE.hatchlingUntil) return 'hatchling';
  if (o.ageDays < LIFE.juvenileUntil) return 'juvenile';
  if (o.ageDays < LIFE.elderFrom) return 'adult';
  return 'elder';
}

export const isMature = (o: Organism) =>
  o.stage !== 'egg' && o.ageDays >= (o.phenotype.size === 'large' ? LIFE.matureLarge : LIFE.matureSmall);

/** Body length (head and trunk) in world units, growing smoothly with age. */
export function bodyLength(p: Phenotype, ageDays: number, stage: LifeStage): number {
  const adult = p.size === 'large' ? 22 : 16.5;
  if (stage === 'egg') return adult * 0.3;
  const g = Math.min(1, 0.45 + 0.55 * Math.pow(Math.min(ageDays, LIFE.juvenileUntil) / LIFE.juvenileUntil, 0.8));
  return adult * g;
}

/** Energy spent per game-day at rest (fraction of the reserve). Large skinks need more (about mass^0.75). */
export function metabolicCost(o: Organism): number {
  const size = o.phenotype.size === 'large' ? 1.45 : 1;
  const stage = o.stage === 'hatchling' ? 0.55 : o.stage === 'juvenile' ? 0.8 : o.stage === 'elder' ? 0.9 : 1;
  return 0.13 * size * stage;
}

/** Walking speed in world units per game-day. */
export function walkSpeed(o: Organism): number {
  const base = o.stage === 'hatchling' ? 56 : o.stage === 'elder' ? 36 : 48;
  return base * (o.phenotype.size === 'large' ? 1.05 : 1);
}

export const STATE_LABEL: Record<string, string> = {
  wander: 'Exploring', seekFood: 'Looking for food', eat: 'Feeding', rest: 'Resting', bask: 'Basking in the sun',
  seekShelter: 'Seeking shelter', seekMate: 'Looking for a mate', court: 'Courting', nest: 'Laying eggs',
};
