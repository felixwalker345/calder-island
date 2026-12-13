/**
 * Every tuning number for the environment layer, so balance passes change one
 * file. Units: game-days, deg C, mm of rain per day, world units.
 */
import { DAYS_PER_SEASON, DAYS_PER_YEAR, TICKS_PER_DAY } from '../simulation/types';
import type { EnvEventKind } from '../simulation/types';
import type { HabitatProfile, InterventionKind, LandHabitat } from './types';

export { DAYS_PER_SEASON, DAYS_PER_YEAR, TICKS_PER_DAY };
export const STEP_DAYS = 1 / TICKS_PER_DAY;

export const HABITATS: Record<LandHabitat, HabitatProfile> = {
  woodland: {
    id: 'woodland', name: 'Woodland',
    baseFood: 0.65, maxVegetation: 1.0, shelter: 0.8, exposure: 0.3, complexity: 0.9,
    substrateTone: 0.7, tempOffset: -1.0, tempAmplitude: -0.35,
    infiltration: 0.8, evaporation: 0.6, moistureFloor: 0.05, flammability: 0.45,
  },
  grassland: {
    id: 'grassland', name: 'Grassland',
    baseFood: 0.7, maxVegetation: 0.9, shelter: 0.15, exposure: 1.0, complexity: 0.1,
    substrateTone: 0.7, tempOffset: 0.5, tempAmplitude: 0.15,
    infiltration: 0.7, evaporation: 1.0, moistureFloor: 0.0, flammability: 1.0,
  },
  uplands: {
    id: 'uplands', name: 'Rocky uplands',
    baseFood: 0.35, maxVegetation: 0.35, shelter: 0.5, exposure: 0.75, complexity: 0.8,
    substrateTone: 0.85, tempOffset: -2.0, tempAmplitude: 0.3,
    infiltration: 0.35, evaporation: 1.2, moistureFloor: 0.0, flammability: 0.1,
  },
  wetland: {
    id: 'wetland', name: 'Wetlands',
    baseFood: 1.0, maxVegetation: 1.0, shelter: 0.45, exposure: 0.6, complexity: 0.35,
    substrateTone: 0.6, tempOffset: -0.5, tempAmplitude: -0.2,
    infiltration: 1.0, evaporation: 0.45, moistureFloor: 0.35, flammability: 0.05,
  },
  beach: {
    id: 'beach', name: 'Beach',
    baseFood: 0.1, maxVegetation: 0.15, shelter: 0.1, exposure: 1.0, complexity: 0.1,
    substrateTone: 0.8, tempOffset: 1.0, tempAmplitude: 0.1,
    infiltration: 0.9, evaporation: 1.1, moistureFloor: 0.0, flammability: 0.0,
  },
};

export const CLIMATE = {
  meanTemp: 17.5,
  /** Half the summer-winter difference; warmest mid-summer. */
  seasonalTempSwing: 8.5,
  /** Mean rainfall (mm/day) and swing; wettest mid-winter. */
  meanRain: 3.2,
  seasonalRainSwing: 1.6,
  /** Fast weather: Ornstein-Uhlenbeck anomalies. */
  weatherTau: 5,
  weatherTempSigma: 2.2,
  weatherRainSigma: 0.45,
  /** Slow climate drift over years. */
  climateTau: 2 * DAYS_PER_YEAR,
  climateTempSigma: 1.2,
  climateRainSigma: 0.15,
  /** Rainfall above this (mm/day) shows as rain on screen. */
  visibleRain: 4.2,
  /** Rainfall that maps to full rain intensity in the snapshot. */
  fullRain: 14,
};

export const ECOLOGY = {
  /** Moisture gain per day at 4 mm/day of rain into dry ground. */
  moistureInflow: 0.12,
  /** Moisture loss per day per unit of evaporation demand. */
  moistureOutflow: 0.05,
  vegGrowthRate: 0.035,
  vegDeclineRate: 0.03,
  /** Food regrowth per day (fraction of the gap) at full vegetation. */
  foodRegrowthBase: 0.2,
  burnScarFadePerDay: 1 / 120,
  floodDrainPerDay: 0.2,
  /** Extra shelter per tree within reach of a food cell. */
  treeShelter: 0.12,
  rockShelter: 0.1,
};

export const SELECTION = {
  /** Bird hazard per day in fully exposed ground for a skink of average match. */
  predationBase: 0.0015,
  /**
   * Camouflage factor = min + span * |skin tone - ground tone|.
   * Calibrated 2026-12-13 from 1.9 to 2.4: a skink on the wrong ground is now
   * about 3.5x as likely to be taken as one that matches (field studies of
   * mismatched lizards and painted models typically find 2x to 4x more attacks).
   * Colour change becomes visible within a scenario without swamping drift.
   */
  camouflageMin: 0.35,
  camouflageSpan: 2.4,
  /** Skin tone the birds see (0 = green, 1 = brown). */
  skinTone: { green: 0.12, brown: 0.82 },
  /** Tail: hazard swing between open (complexity 0) and complex (1) ground. */
  tailEffect: 0.35,
  largeVisibility: 1.12,
  smallVisibility: 0.95,
  /** Full shelter cuts bird risk by this fraction. */
  shelterPredationCut: 0.55,
  comfortLow: 6,
  comfortHigh: 31,
  thermalCoefficient: 0.004,
  heatSensitivity: { large: 1.5, small: 0.7, brown: 1.35, green: 1.0 },
  coldSensitivity: { large: 0.55, small: 1.5, brown: 0.75, green: 1.0 },
  /** Brown skins absorb sun: warmer effective body temperature for activity. */
  brownBaskBonus: 1.5,
  /** Large bodies warm slowly in the morning. */
  largeWarmupPenalty: 1.0,
  /** Full shelter shaves this many degrees off heat and cold. */
  shelterThermalBuffer: 4,
  fireHazard: 1.2,
  fireLongTail: 0.75,
  fireSmall: 1.1,
  /** Background hazard used to turn hazards into relative survival multipliers. */
  backgroundHazard: 1 / 500,
  /**
   * The environmental hazard a typical skink meets on an ordinary day (birds, heat, cold).
   * Survival is measured against it, so places and days above it kill more skinks than
   * usual and places below it fewer. 0.001 is the average measured over three sandbox years.
   */
  referenceHazard: 0.001,
};

/**
 * Intrinsic effects of each trait that do not depend on the environment.
 * A summary for reading only: the simulation applies these through LIFE,
 * BREEDING and PHYSIOLOGY in src/organisms/lifecycle.ts (largeMetabolism,
 * largeClutchBonus, matureSmall/matureLarge, starveSmall/starveLarge), which
 * the sandbox editor can change. Tail length has no intrinsic cost or benefit:
 * it only matters through selection (selection.ts).
 */
export const TRAIT_LIFE_HISTORY = {
  size: {
    large: { foodNeed: 1.45, extraEggsPerClutch: 1, maturityYears: 1.0, starvationHealthLossPerDay: 0.35 },
    small: { foodNeed: 1.0, extraEggsPerClutch: 0, maturityYears: 0.75, starvationHealthLossPerDay: 0.5 },
  },
} as const;

export type InternalEventKind = 'drought' | 'heavyRain' | 'coldSnap' | 'heatwave' | 'wildfire' | 'foodChange';

export interface EventSpec {
  /** Chance per day before season and condition factors. */
  baseRate: number;
  seasonFactor: { spring: number; summer: number; autumn: number; winter: number };
  durationDays: [number, number];
  cooldownDays: number;
  lasting: boolean;
}

export const EVENTS: Record<InternalEventKind, EventSpec> = {
  drought: { baseRate: 0.0035, seasonFactor: { spring: 0.6, summer: 2.5, autumn: 0.8, winter: 0.1 }, durationDays: [25, 45], cooldownDays: 60, lasting: true },
  heavyRain: { baseRate: 0.007, seasonFactor: { spring: 1.0, summer: 0.4, autumn: 1.8, winter: 1.5 }, durationDays: [3, 6], cooldownDays: 15, lasting: false },
  coldSnap: { baseRate: 0.008, seasonFactor: { spring: 0.4, summer: 0, autumn: 0.6, winter: 2.0 }, durationDays: [5, 10], cooldownDays: 20, lasting: false },
  heatwave: { baseRate: 0.008, seasonFactor: { spring: 0.3, summer: 2.0, autumn: 0.3, winter: 0 }, durationDays: [6, 12], cooldownDays: 20, lasting: false },
  /** Scaled further by dryness and heat (events.ts). */
  wildfire: { baseRate: 0.04, seasonFactor: { spring: 0.3, summer: 1.5, autumn: 0.8, winter: 0.1 }, durationDays: [1, 1], cooldownDays: 45, lasting: true },
  foodChange: { baseRate: 0.0015, seasonFactor: { spring: 1, summer: 1, autumn: 1, winter: 1 }, durationDays: [120, 240], cooldownDays: 90, lasting: true },
};

export const EVENT_EFFECTS = {
  droughtRainMultiplier: 0.12,
  droughtTemp: 2,
  /** After a drought the soil stays parched: rain soaks in at half rate. */
  droughtAftermathDays: 40,
  heavyRainMultiplier: 5,
  heavyRainTemp: -1.5,
  coldSnapTemp: -7,
  heatwaveTemp: 7,
  /** Vegetation left in a burnt cell. */
  fireVegetationLeft: 0.15,
  fireRadius: [110, 220] as [number, number],
  fireSpreadToWoodland: 0.5,
  boomMultiplier: 1.5,
  crashMultiplier: 0.55,
};

export interface InterventionSpec {
  cost: number;
  tier: 'minor' | 'moderate' | 'major';
  /** help: makes life easier. harm: a stressor the player applies to create selection pressure. */
  effect: 'help' | 'harm';
  durationDays: number;
  cooldownDays: number;
  targetsHabitat: boolean;
  label: string;
  description: string;
}

export const INTERVENTIONS: Record<InterventionKind, InterventionSpec> = {
  supplementFood: {
    cost: 10, tier: 'minor', effect: 'help', durationDays: 5, cooldownDays: 2, targetsHabitat: true,
    label: 'Scatter food', description: 'Adds food to one habitat now, and a little extra for five days.',
  },
  irrigate: {
    cost: 15, tier: 'minor', effect: 'help', durationDays: 15, cooldownDays: 5, targetsHabitat: true,
    label: 'Divert the stream', description: 'Keeps one habitat damp for fifteen days. Softens a drought there.',
  },
  buildShelter: {
    cost: 20, tier: 'moderate', effect: 'help', durationDays: 60, cooldownDays: 10, targetsHabitat: true,
    label: 'Pile logs and stones', description: 'More cover in one habitat for sixty days: less heat, cold and bird risk for every skink there.',
  },
  restoreVegetation: {
    cost: 25, tier: 'moderate', effect: 'help', durationDays: 20, cooldownDays: 10, targetsHabitat: true,
    label: 'Replant', description: 'Speeds plant regrowth in one habitat for twenty days. Helps after fire or drought.',
  },
  firebreak: {
    cost: 30, tier: 'moderate', effect: 'help', durationDays: 90, cooldownDays: 30, targetsHabitat: false,
    label: 'Cut firebreaks', description: 'Lowers the chance and spread of wildfire for ninety days.',
  },
  seedClouds: {
    cost: 45, tier: 'major', effect: 'help', durationDays: 8, cooldownDays: 40, targetsHabitat: false,
    label: 'Seed clouds', description: 'Extra rain over the whole island for eight days. Expensive.',
  },
  // ---- stressors. They change the island, never the skinks: survival and breeding shift, genes do not.
  graze: {
    cost: 15, tier: 'moderate', effect: 'harm', durationDays: 30, cooldownDays: 10, targetsHabitat: true,
    label: 'Let goats graze', description: 'Goats strip the plants in one habitat for thirty days: less food and cover, and browner, barer ground.',
  },
  drain: {
    cost: 15, tier: 'moderate', effect: 'harm', durationDays: 30, cooldownDays: 10, targetsHabitat: true,
    label: 'Dam the stream', description: 'Cuts the water to one habitat for thirty days. It dries out, plants wilt and eggs in dry nests fail.',
  },
  clearCover: {
    cost: 15, tier: 'moderate', effect: 'harm', durationDays: 60, cooldownDays: 10, targetsHabitat: true,
    label: 'Clear logs and brush', description: 'Removes hiding places in one habitat for sixty days: more bird attacks, and no shade or shelter from heat and cold.',
  },
  cullInsects: {
    cost: 10, tier: 'minor', effect: 'harm', durationDays: 15, cooldownDays: 5, targetsHabitat: true,
    label: 'Trap out insects', description: 'Takes most of the food from one habitat now, and it grows back slowly for fifteen days. Hungry skinks lay fewer eggs.',
  },
  hawkPerches: {
    cost: 20, tier: 'moderate', effect: 'harm', durationDays: 60, cooldownDays: 15, targetsHabitat: true,
    label: 'Put up hawk perches', description: 'Posts for birds of prey to hunt from in one habitat for sixty days. Skinks that stand out are caught far more often.',
  },
};

/** Each helpful action and the stressor that undoes it. Using one ends the other in that habitat. */
export const OPPOSITE: Partial<Record<InterventionKind, InterventionKind>> = {
  supplementFood: 'cullInsects', cullInsects: 'supplementFood',
  irrigate: 'drain', drain: 'irrigate',
  buildShelter: 'clearCover', clearCover: 'buildShelter',
  restoreVegetation: 'graze', graze: 'restoreVegetation',
};

export const INTERVENTION_EFFECTS = {
  foodDrop: 0.35,
  foodCapacityBoost: 0.2,
  irrigateMoistureFloor: 0.45,
  shelterBonus: 0.25,
  replantInstant: 0.06,
  replantGrowthMultiplier: 3,
  firebreakRateMultiplier: 0.3,
  firebreakSpreadMultiplier: 0.2,
  seedCloudsRain: 3,
  /** Grazing: plant cover lost at once (share of the habitat's max), and the share of its normal target plants can reach while goats are in. */
  grazeInstant: 0.25,
  grazeTarget: 0.3,
  /** Goats eat fast: plant cover falls at this rate (per day, share of the gap) instead of the slow natural decline. */
  grazeDeclineRate: 0.1,
  /** Damming: moisture is pulled down towards this ceiling (per day, share of the gap) and the habitat's stream-fed floor is ignored. */
  drainMoistureCap: 0.06,
  drainRate: 0.25,
  /** Share of rain that still soaks in once the water is diverted away. */
  drainInfiltration: 0.3,
  /** Clearing: shelter taken away (the reverse of piling logs and stones). */
  clearCoverLoss: 0.3,
  /** Trapping: share of food left at once, and capacity while it lasts. */
  cullFoodLeft: 0.35,
  cullCapacity: 0.6,
  /** Hawk perches: bird hazard multiplier in the habitat. Raised from 2 to 3 (Dec 2026) so a 20-point stressor visibly thins the skinks that stand out. */
  perchPredation: 3,
};

export const POINTS = {
  start: 40,
  max: 100,
  /** Per game-day. 0.5 a day is 60 a year: about two moderate actions a season. */
  regenPerDay: 0.5,
};

export const EVENT_LOG_LIMIT = 200;
export const DEFAULT_FOOD_CELL = 20;

export type { EnvEventKind };
