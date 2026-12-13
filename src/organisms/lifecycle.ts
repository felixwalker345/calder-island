/** Life-cycle and physiology constants for the Calder Island skink. Times in game-days (120 per year). */
import type { LifeStage, Organism, Phenotype } from '../simulation/types';

/**
 * Life-cycle timings. Every number here can be changed live from the sandbox
 * editor (src/tuning), so read it at use, never copy it at start-up.
 * 120 game-days make a year; a skink is roughly a small temperate skink
 * (Lampropholis / Oligosoma-like) sped up so a generation takes about 6 minutes at 1x.
 */
export const LIFE = {
  /** 12 game-days is about 5 weeks of a 52-week year scaled to 120 days: the short end for small skinks, whose eggs take roughly 4 to 10 weeks depending on temperature. */
  incubationDays: 12,
  hatchlingUntil: 48,        // 0.4 years
  juvenileUntil: 120,        // 1.0 year
  /** Small skinks breed from 0.75 years, large from 1 year (bigger bodies take longer to grow). */
  matureSmall: 90,
  matureLarge: 120,
  elderFrom: 420,            // 3.5 years
  /** Hard lifespan limit. Small wild skinks live 4 to 8 years; 5.5 keeps three or four breeding seasons per skink. */
  maxAge: 660,
  /** Days between mating and laying. */
  gestationDays: 6,
  /** Minimum days between a female's clutches: at most two clutches in the spring-summer breeding window. */
  clutchIntervalDays: 40,
  breedSeasons: ['spring', 'summer'] as readonly string[],
};

/**
 * Breeding and physiology numbers that used to be hard-coded in the tick loop.
 * Clutch size = base + well-fed bonus + large bonus - crowding penalty, clamped to [min, max].
 */
export const BREEDING = {
  /** Eggs in a normal clutch. Many small skinks lay 2 to 4. */
  baseClutch: 2,
  minClutch: 1,
  maxClutch: 4,
  /** A female above this energy when she lays adds wellFedBonus eggs. */
  wellFedEnergy: 0.7,
  wellFedBonus: 1,
  /** Large females carry one more egg (fecundity rises with body size in lizards). */
  largeClutchBonus: 1,
  /** Eggs dropped per clutch while the population is above the crowding threshold. */
  crowdedClutchPenalty: 1,
  /** Females only seek a mate above this energy and this health. */
  minMateEnergy: 0.55,
  minMateHealth: 0.5,
  /** Energy a female spends mating, and per egg laid. */
  courtshipCost: 0.08,
  eggCost: 0.06,
  /** Extra daily death hazard per unit of overcrowding (population / threshold - 1). */
  crowdingHazard: 0.05,
  /**
   * How much a mother's foraging activity (from body temperature: basking colour,
   * warm-up time with size, hiding in a heatwave) scales her clutch. 0 = no effect,
   * 1 = a mother 20% more active than average lays 20% more eggs. This is the
   * "reproductive success" half of selection; the hazards are the survival half.
   */
  activityOnClutch: 1,
};

/** Daily background death hazards by stage, and metabolism. */
export const PHYSIOLOGY = {
  eggHazard: 0.004,
  /** Eggs fail this many times faster in very dry or flooded ground. */
  eggBadGroundFactor: 4,
  hatchlingHazard: 0.006,
  juvenileHazard: 0.003,
  /** About 17% a year from background causes alone; birds, heat and cold add to it. */
  adultHazard: 0.0015,
  /** Elder hazard grows with the square of years past elderFrom. */
  elderHazardGrowth: 0.02,
  /** Energy used per day at rest, as a fraction of a full reserve. */
  metabolism: 0.13,
  /** Large skinks burn this much more (roughly mass^0.75 for a 1.6x heavier body). */
  largeMetabolism: 1.45,
  /** Health lost per day while starving: small skinks run out faster. */
  starveSmall: 0.5,
  starveLarge: 0.35,
  /** Health regained per day when fed. */
  recovery: 0.08,
};

/** Daily background death hazard by stage (before starvation, crowding and selection). */
export function baseHazard(o: Organism): number {
  const P = PHYSIOLOGY;
  switch (o.stage) {
    case 'egg': return P.eggHazard;
    case 'hatchling': return P.hatchlingHazard;
    case 'juvenile': return P.juvenileHazard;
    case 'adult': return P.adultHazard;
    case 'elder': { const t = (o.ageDays - LIFE.elderFrom) / 120; return P.adultHazard + P.elderHazardGrowth * t * t; }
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
  const size = o.phenotype.size === 'large' ? PHYSIOLOGY.largeMetabolism : 1;
  const stage = o.stage === 'hatchling' ? 0.55 : o.stage === 'juvenile' ? 0.8 : o.stage === 'elder' ? 0.9 : 1;
  return PHYSIOLOGY.metabolism * size * stage;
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
