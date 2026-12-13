/**
 * Shared simulation types. Owned by the "living island" thread.
 *
 * Ownership of the code base:
 *   src/genetics/     genetics thread: Allele, Genotype, Phenotype, phenotypeOf, breed, createRng, FitnessModel
 *   src/environment/  environment thread: implements EnvironmentModel below
 *   src/world/        living island thread: fixed island geometry and habitat raster (no DOM)
 *   src/simulation/   living island thread: Simulation, organisms, tick loop
 *   src/rendering/, src/ui/   living island thread
 *
 * Rules: simulation, genetics, environment and world code must not touch the DOM,
 * must not use Math.random or Date.now, and must take randomness from an Rng.
 */
import type { Genotype, Phenotype } from '../genetics';

export type { Genotype, Phenotype };

/** Seeded random source. All simulation randomness flows through one instance. */
export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
}

/** Game time. One game-day is TICKS_PER_DAY fixed simulation steps. */
export const TICKS_PER_DAY = 20;
export const DAYS_PER_SEASON = 30;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * 4;
/** Real seconds per game-day at normal (1x) speed. */
export const SECONDS_PER_DAY = 2;

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** World units: the island map is WORLD_WIDTH x WORLD_HEIGHT; 1 unit is roughly 1 cm of lizard scale. */
export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 1000;

export type HabitatId = 'sea' | 'beach' | 'grassland' | 'woodland' | 'uplands' | 'wetland';
export const LAND_HABITATS: readonly HabitatId[] = ['beach', 'grassland', 'woodland', 'uplands', 'wetland'];

export interface Vec2 { x: number; y: number }

// ---------------------------------------------------------------- organisms

export type Sex = 'female' | 'male';
export type LifeStage = 'egg' | 'hatchling' | 'juvenile' | 'adult' | 'elder';
export type BehaviourState =
  | 'wander' | 'seekFood' | 'eat' | 'rest' | 'bask' | 'seekShelter' | 'seekMate' | 'court' | 'nest';
export type DeathCause = 'starvation' | 'oldAge' | 'exposure' | 'predation' | 'cold' | 'heat' | 'fire' | 'eggFailed' | 'event';

export interface Organism {
  readonly id: number;
  readonly sex: Sex;
  /** Absolute game-day (fractional) of laying (eggs) or hatching. */
  readonly bornDay: number;
  readonly motherId: number | null;
  readonly fatherId: number | null;
  readonly genotype: Genotype;
  /** Always phenotypeOf(genotype); cached, never set independently. */
  readonly phenotype: Phenotype;
  /** Generation number: founders are 0, offspring are max(parents) + 1. */
  readonly generation: number;

  stage: LifeStage;
  /** Age in game-days. */
  ageDays: number;
  /** Energy reserve, 0..1. Zero means starving. */
  energy: number;
  /** Overall condition, 0..1. Drops when starving or stressed, recovers when fed. */
  health: number;

  pos: Vec2;
  /** Where it hatched; hatchlings stay close to it. */
  home: Vec2;
  heading: number;
  speed: number;
  habitat: HabitatId;
  state: BehaviourState;
  /** Seconds of game time left in the current state, or target info. */
  stateTimer: number;
  target: Vec2 | null;
  targetId: number | null;

  offspringIds: number[];
  /** Game-day of the last clutch (females) or mating (males). */
  lastBreedDay: number | null;
  /** Females carrying fertilised eggs: the father's id, until laid. */
  gravidBy: number | null;

  alive: boolean;
  deathDay?: number;
  deathCause?: DeathCause;
  /** Why, in a sentence that ties the death to the skink's traits ("Green skink on brown, dry ground..."). */
  deathNote?: string;
}

// ---------------------------------------------------------------- environment contract

/** Local conditions an organism experiences. All 0..1 unless stated. */
export interface HabitatConditions {
  habitat: HabitatId;
  /** Air temperature in degrees C at this place and time. */
  temperature: number;
  /** Plant cover and health. */
  vegetation: number;
  /** Food available in the local food cell, 0..1 of its capacity. */
  food: number;
  /** Available shelter (canopy, crevices). */
  shelter: number;
  /** Openness to aerial predators. */
  exposure: number;
  /** Ground colour: 0 = lush green, 1 = brown/straw/bare rock. Drives camouflage selection. */
  groundColour: number;
  /** Surface water and wetness. */
  moisture: number;
}

export type EnvEventKind = 'drought' | 'heavyRain' | 'coldSnap' | 'heatwave' | 'wildfire' | 'foodBoom' | 'foodCrash';

export interface EnvEvent {
  id: number;
  kind: EnvEventKind;
  startDay: number;
  endDay: number;
  /** 0..1 */
  severity: number;
  /** Optional affected area (wildfire). */
  area?: { x: number; y: number; r: number };
}

/** Island-wide state the renderer and UI read. */
export interface EnvironmentSnapshot {
  day: number;
  season: Season;
  /** Island mean air temperature, degrees C. */
  temperature: number;
  /** 0..1 rainfall intensity right now. */
  rainfall: number;
  /** True while it is visibly raining. */
  raining: boolean;
  /** Per-habitat summary, 0..1. */
  habitats: Record<Exclude<HabitatId, 'sea'>, { vegetation: number; food: number; groundColour: number; moisture: number }>;
  activeEvents: EnvEvent[];
  interventionPoints: number;
}

/**
 * Implemented by src/environment. The simulation calls step() once per tick and
 * the query methods from organism behaviour. Must be deterministic given the Rng.
 */
export interface EnvironmentModel {
  /** Advance weather, seasons, events and food regrowth by dtDays (= 1 / TICKS_PER_DAY per tick). Returns events that started this step. */
  step(dtDays: number, rng: Rng): EnvEvent[];
  snapshot(): EnvironmentSnapshot;
  conditionsAt(x: number, y: number): HabitatConditions;
  /** Remove up to `amount` (0..1 of a cell's capacity) of food at (x, y); returns the amount actually eaten. */
  consumeFood(x: number, y: number, amount: number): number;
  /** Nearest point within `radius` that has at least `minFood`, or null. Used by seekFood. */
  findFood(x: number, y: number, radius: number, minFood: number): Vec2 | null;
  /** Optional: handle player commands that target the environment (addFood, setWeather). Return true if handled. */
  applyCommand?(cmd: SimCommand): boolean;
  /** Serialise and restore for saves (Phase 5). */
  toJSON(): unknown;
}

// ---------------------------------------------------------------- simulation

export interface SimConfig {
  seed: number;
  founders: number;
  /** Per-allele, per-birth mutation probability. */
  mutationRate: number;
  /** Soft cap: crowding hazard rises above this. */
  softCap: number;
  /** Optional dominant-allele frequencies for the founders (campaign scenarios). Default 0.5 at each locus. */
  founderFreqs?: Partial<Record<'G' | 'L' | 'T', number>>;
}

export type SimEvent =
  | { kind: 'birth'; day: number; id: number; motherId: number; fatherId: number }
  | { kind: 'death'; day: number; id: number; cause: DeathCause; note?: string }
  | { kind: 'mutation'; day: number; id: number; locus: string; from: string; to: string }
  | { kind: 'env'; day: number; event: EnvEvent }
  | { kind: 'extinction'; day: number }
  /** A random catastrophe (the campaign cyclone): emitted after its deaths, with the hatched count before and after. */
  | { kind: 'catastrophe'; day: number; cause: CatastropheCause; before: number; survivors: number };

export type CatastropheCause = 'cyclone';

export interface DailyStats {
  day: number;
  population: number;
  births: number;
  deaths: number;
  /** Frequency of the dominant allele at each locus among living non-egg organisms, keyed by locus letter (G, L, T). */
  alleleFreq: Record<string, number>;
}

/** Player actions reach the simulation only as queued commands, applied at the next tick. */
export type SimCommand =
  | { kind: 'addFood'; x: number; y: number; r: number; amount: number }
  /** Sandbox and debugging only until the environment controls land. */
  | { kind: 'setWeather'; raining: boolean };

/** Read-only view the renderer and UI use each frame. */
export interface SimSnapshot {
  tick: number;
  day: number;
  organisms: readonly Organism[];
  env: EnvironmentSnapshot;
  stats: readonly DailyStats[];
}
