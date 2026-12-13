/**
 * Environment layer: habitats, climate, seasons, events, interventions and
 * the selection pressures they create. Headless and deterministic.
 *
 *   const env = createEnvironment();
 *   env.step(1 / TICKS_PER_DAY, rng);           // once per tick
 *   env.conditionsAt(x, y);                     // contract
 *   env.modifiersAt(x, y, phenotype);           // per-cause hazards for one skink
 *   env.applyIntervention({ kind: 'irrigate', habitat: 'grassland' });
 */
export { IslandEnvironment, createEnvironment, restoreEnvironment, CLIMATE_BIAS_LIMITS } from './environment';
export type { SavedEnvironment, HabitatReport, EnvState, ClimateBias } from './environment';
export { environmentFitness, asFitnessContext, computeModifiers, camouflageFactor, tailFactor, allPhenotypes, attributeDeath, compareTraits, groundWords, variantOf, EVEN_GAP } from './selection';
export type { FitnessContext, TraitVerdict, TraitLocus, PressureCause } from './selection';
export { seasonOf, baselineTemperature, baselineRainfall } from './climate';
export {
  HABITATS, INTERVENTIONS, EVENTS, POINTS, SELECTION, TRAIT_LIFE_HISTORY, CLIMATE, ECOLOGY,
} from './config';
export * from './types';
