/**
 * Types local to the environment layer. The contract types (EnvironmentModel,
 * HabitatConditions, EnvironmentSnapshot, EnvEvent, Rng, HabitatId) come from
 * src/simulation/types.ts; this file adds what the environment needs on top.
 */
import type { EnvEvent, EnvEventKind, HabitatId, Phenotype, Season } from '../simulation/types';

export type { EnvEvent, EnvEventKind, HabitatId, Phenotype, Season };

/** Land habitats: everything the environment tracks. The sea has no state. */
export type LandHabitat = Exclude<HabitatId, 'sea'>;
export const LAND: readonly LandHabitat[] = ['beach', 'grassland', 'woodland', 'uplands', 'wetland'];
/** The four player-facing habitats. The beach is a thin coastal fringe. */
export const MAIN_HABITATS: readonly LandHabitat[] = ['woodland', 'grassland', 'uplands', 'wetland'];

/**
 * The phenotype fields this module reads. Kept minimal and structural so it
 * stays compatible with the genetics engine's Phenotype.
 */
export interface TraitView {
  colour: 'green' | 'brown';
  size: 'large' | 'small';
  tail: 'long' | 'short';
}

/** Fixed properties of a habitat. Never change during a run. */
export interface HabitatProfile {
  id: LandHabitat;
  name: string;
  /** Peak food per cell on an absolute 0..1 scale (1 = the richest cell on the island). */
  baseFood: number;
  /** Max vegetation cover the habitat can hold (0..1). */
  maxVegetation: number;
  /** Cover from crevices, logs and canopy (0..1). Buffers heat, cold and birds. */
  shelter: number;
  /** How open the ground is to birds overhead (0..1). */
  exposure: number;
  /** Climbing and hiding structure: trunks, boulders (0..1). Favours long tails. */
  complexity: number;
  /** Ground tone when bare: 0 = green, 1 = brown. Rock and sand are pale brown-grey. */
  substrateTone: number;
  /** Constant temperature offset from the island mean (deg C). */
  tempOffset: number;
  /** Amplifies (+) or damps (-) departures from the mean. Uplands swing hardest. */
  tempAmplitude: number;
  /** How readily rain soaks in (0..1). */
  infiltration: number;
  /** Relative evaporation (wetland holds water, rock sheds it). */
  evaporation: number;
  /** Moisture never drops below this (stream-fed wetland). */
  moistureFloor: number;
  /** How readily it burns (0..1). */
  flammability: number;
}

/** Mutable per-habitat condition. Plain numbers so it serialises cleanly. */
export interface HabitatState {
  vegetation: number;
  moisture: number;
  /** 0 = lush green, 1 = brown/straw/charred. Habitat average, before local burn scars. */
  groundColour: number;
  temperature: number;
  /** Food a cell of this habitat can hold now (absolute 0..1). */
  foodCapacity: number;
  /** Fraction of the gap to capacity regrown per game-day. */
  foodRegrowth: number;
  /** Lasting multiplier from food boom or crash. */
  foodMultiplier: number;
  /** Mean burn scar over the habitat's cells (0..1). */
  burnScar: number;
  /** Standing water above normal (0..1). Drowns nests. */
  flood: number;
  /** Days of parched soil left after a drought. */
  parchedDays: number;
}

/** Internal event record. A superset of the contract's EnvEvent. */
export interface ActiveEvent extends EnvEvent {
  habitats: LandHabitat[];
  /** Lasting events leave changes behind after they end. */
  lasting: boolean;
}

export type InterventionKind =
  | 'supplementFood'
  | 'irrigate'
  | 'buildShelter'
  | 'restoreVegetation'
  | 'firebreak'
  | 'seedClouds'
  // stressors: the player makes conditions harsher to apply selection on purpose
  | 'graze'
  | 'drain'
  | 'clearCover'
  | 'cullInsects'
  | 'hawkPerches';

export interface InterventionCommand {
  kind: InterventionKind;
  /** Required for habitat-targeted interventions; ignored for island-wide ones. */
  habitat?: LandHabitat;
}

export interface ActiveIntervention {
  kind: InterventionKind;
  habitat: LandHabitat | null;
  startDay: number;
  endDay: number;
}

export interface InterventionResult {
  ok: boolean;
  cost: number;
  reason?: 'notEnoughPoints' | 'onCooldown' | 'needsHabitat' | 'notAllowed';
  pointsLeft: number;
}

export type EnvNotice =
  | { type: 'seasonChanged'; day: number; season: Season }
  | { type: 'eventStarted'; day: number; event: ActiveEvent; title: string; message: string }
  | { type: 'eventEnded'; day: number; event: ActiveEvent; title: string; message: string }
  | { type: 'interventionApplied'; day: number; intervention: ActiveIntervention; cost: number };

/** One named piece of a hazard, for the inspector and journal. */
export interface PressureContribution {
  source: 'birds' | 'heat' | 'cold' | 'fire';
  /** Per game-day hazard this source adds for this phenotype. */
  hazard: number;
  note: string;
}

/**
 * Environment-dependent effects of a phenotype at a place, right now.
 * Hazards are per game-day rates: P(die within dt days) = 1 - exp(-hazard * dt).
 * Multipliers are 1 when neutral. Intrinsic trait costs that do not depend on
 * the environment (large skinks need 1.5x food) are in TRAIT_LIFE_HISTORY.
 */
export interface FitnessModifiers {
  predationHazard: number;
  /** Heat plus cold stress. */
  thermalHazard: number;
  fireHazard: number;
  totalHazard: number;
  /** Daily failure hazard for eggs laid here (drought, flood, cold). */
  nestFailureHazard: number;
  /** Foraging success from temperature-limited activity (0.1..1). */
  foodIntakeMultiplier: number;
  /** Metabolic cost from temperature, on top of intrinsic size cost. */
  energyCostMultiplier: number;
  /** 0 outside the breeding season; reduced by cold. */
  breedingMultiplier: number;
  breakdown: PressureContribution[];
}

export interface EnvironmentOptions {
  /** Absolute game-day to start on (0 = first day of spring). */
  startDay?: number;
  /** Intervention points to start with. */
  interventionPoints?: number;
  /** Turn off random events (tests and the tutorial). Events can still be triggered. */
  randomEvents?: boolean;
  /** Turn off weather and climate noise (tests). */
  weatherNoise?: boolean;
  /** Food grid cell size in world units. */
  foodCellSize?: number;
  /** Multiplies every habitat's food capacity (balance knob). Cells then hold up to this much. */
  foodScale?: number;
  /** Let the player use the harsh actions (stressors). Off for the first campaign scenario. */
  stressors?: boolean;
}
