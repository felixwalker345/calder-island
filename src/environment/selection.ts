/**
 * Selection pressures. Everything here turns "where the skink is and what the
 * weather is doing" into survival and breeding effects for a phenotype.
 * Nothing here reads or changes genes.
 *
 * Each trait has a cost and a benefit, so none wins everywhere:
 *  - Green hides on green ground; brown hides on rock, straw and ash.
 *    Brown also warms faster (good in cold, bad in heat).
 *  - Large holds heat (survives cold, suffers in heat) and is easier to spot.
 *    Its 1.5x food need is intrinsic (TRAIT_LIFE_HISTORY).
 *  - Long tails help climb and escape in woodland and rocks, but are easier to
 *    catch in open grass; short tails are the mirror image.
 */
import type { FitnessModel } from '../genetics';
import type { HabitatConditions } from '../simulation/types';
import type { FitnessModifiers, LandHabitat, PressureContribution, Season, TraitView } from './types';
import { HABITATS, SELECTION as S } from './config';
import { clamp, clamp01, smoothstep } from './util';

/**
 * Everything selection needs to know about a place at a moment: the contract's
 * HabitatConditions plus a few extras. IslandEnvironment.conditionsAt() returns
 * this full shape, so its result can be passed straight to the fitness model.
 */
export interface FitnessContext extends HabitatConditions {
  /** Climbing and hiding structure (0..1). */
  complexity: number;
  /** Standing flood water (0..1). */
  flood: number;
  /** A wildfire is burning here right now. */
  burning: boolean;
  season: Season;
  /** Extra bird pressure from player-built hawk perches (1 = none). Optional so plain contexts still work. */
  birdPressure?: number;
}

/** Fill in the extras when only plain HabitatConditions are available. */
export function asFitnessContext(c: HabitatConditions | FitnessContext): FitnessContext {
  if ('complexity' in c && 'season' in c) return c;
  const profile = c.habitat === 'sea' ? undefined : HABITATS[c.habitat as LandHabitat];
  return { ...c, complexity: profile?.complexity ?? 0.5, flood: 0, burning: false, season: 'spring' };
}

const ALL_PHENOTYPES: readonly TraitView[] = (() => {
  const out: TraitView[] = [];
  for (const colour of ['green', 'brown'] as const)
    for (const size of ['large', 'small'] as const)
      for (const tail of ['long', 'short'] as const) out.push({ colour, size, tail });
  return out;
})();

export function allPhenotypes(): readonly TraitView[] {
  return ALL_PHENOTYPES;
}

/** How visible this skin is on this ground: ~0.35 (blends in) to ~2 (stands out). */
export function camouflageFactor(colour: TraitView['colour'], groundColour: number): number {
  return S.camouflageMin + S.camouflageSpan * Math.abs(S.skinTone[colour] - groundColour);
}

/** Long tails: safer in complex ground, riskier in the open. Short tails: the reverse. */
export function tailFactor(tail: TraitView['tail'], complexity: number): number {
  const lean = (0.5 - complexity) * 2; // +1 open ground, -1 complex ground
  return tail === 'long' ? 1 + S.tailEffect * lean : 1 - S.tailEffect * lean;
}

export function predationHazard(p: TraitView, c: FitnessContext): number {
  const size = p.size === 'large' ? S.largeVisibility : S.smallVisibility;
  const cover = 1 - S.shelterPredationCut * clamp01(c.shelter);
  return S.predationBase * (c.birdPressure ?? 1) * c.exposure * camouflageFactor(p.colour, c.groundColour) * tailFactor(p.tail, c.complexity) * size * cover;
}

function thermalParts(p: TraitView, c: FitnessContext): { heat: number; cold: number } {
  const buffer = S.shelterThermalBuffer * clamp01(c.shelter);
  const excess = Math.max(0, c.temperature - buffer - S.comfortHigh) / 5;
  const deficit = Math.max(0, S.comfortLow - (c.temperature + buffer)) / 5;
  const heat = S.thermalCoefficient * excess * excess * S.heatSensitivity[p.size] * S.heatSensitivity[p.colour];
  const cold = S.thermalCoefficient * deficit * deficit * S.coldSensitivity[p.size] * S.coldSensitivity[p.colour];
  return { heat, cold };
}

function fireHazard(p: TraitView, c: FitnessContext): number {
  if (!c.burning) return 0;
  return S.fireHazard * (p.tail === 'long' ? S.fireLongTail : 1) * (p.size === 'small' ? S.fireSmall : 1);
}

/** Effective body temperature for activity: brown basks warmer, large warms slowly. */
function activityTemperature(p: TraitView, c: FitnessContext): number {
  const sun = 1 - 0.6 * clamp01(c.shelter);
  let t = c.temperature;
  if (p.colour === 'brown') t += S.brownBaskBonus * sun;
  if (p.size === 'large' && c.temperature < 20) t -= S.largeWarmupPenalty;
  return t;
}

/** Foraging activity from body temperature: sluggish when cold, hides when very hot. */
export function activity(p: TraitView, c: FitnessContext): number {
  const t = activityTemperature(p, c);
  if (t <= 32) return 0.1 + 0.9 * smoothstep(5, 21, t);
  return clamp(1 - (t - 32) * 0.08, 0.3, 1);
}

function breedingMultiplier(c: FitnessContext): number {
  const season = c.season === 'spring' ? 1 : c.season === 'summer' ? 0.8 : 0;
  return season * smoothstep(9, 16, c.temperature);
}

export function nestFailureHazard(c: FitnessContext): number {
  if (c.burning) return 2;
  let h = 0;
  if (c.moisture < 0.15) h += 0.04 * (0.15 - c.moisture) / 0.15;
  h += 0.25 * c.flood;
  if (c.temperature < 6) h += 0.02 * (6 - c.temperature) / 6;
  return h;
}

/** Absolute effects of the environment on one phenotype at one place. */
export function computeModifiers(p: TraitView, c: FitnessContext): FitnessModifiers {
  const predation = predationHazard(p, c);
  const { heat, cold } = thermalParts(p, c);
  const fire = fireHazard(p, c);
  const breakdown: PressureContribution[] = [];
  if (predation > 0) breakdown.push({ source: 'birds', hazard: predation, note: birdNote(p, c) });
  if (heat > 1e-6) breakdown.push({ source: 'heat', hazard: heat, note: p.size === 'large' ? 'Large bodies hold heat and overheat sooner.' : 'Small bodies shed heat quickly.' });
  if (cold > 1e-6) breakdown.push({ source: 'cold', hazard: cold, note: p.size === 'small' ? 'Small bodies lose heat fast in the cold.' : 'Large bodies keep warm longer.' });
  if (fire > 0) breakdown.push({ source: 'fire', hazard: fire, note: p.tail === 'long' ? 'A long tail helps climb clear of the flames.' : 'Fire is sweeping through.' });
  breakdown.sort((a, b) => b.hazard - a.hazard);
  const q10 = Math.pow(2, (c.temperature - 20) / 10);
  return {
    predationHazard: predation,
    thermalHazard: heat + cold,
    fireHazard: fire,
    totalHazard: predation + heat + cold + fire,
    nestFailureHazard: nestFailureHazard(c),
    foodIntakeMultiplier: activity(p, c),
    energyCostMultiplier: clamp(q10, 0.5, 1.8),
    breedingMultiplier: breedingMultiplier(c),
    breakdown,
  };
}

function birdNote(p: TraitView, c: FitnessContext): string {
  const ground = c.groundColour < 0.35 ? 'green ground' : c.groundColour < 0.65 ? 'mixed ground' : c.habitat === 'uplands' ? 'grey-brown rock' : 'brown, dry ground';
  const match = camouflageFactor(p.colour, c.groundColour) < 1 ? 'blends in with' : 'stands out against';
  return `${p.colour === 'green' ? 'Green' : 'Brown'} skin ${match} ${ground}.`;
}

/**
 * The same pressures as a FitnessModel for the genetics engine.
 * survival = (background + average phenotype's hazard) / (background + this phenotype's hazard),
 * so values centre on 1 in every context and only the differences between
 * phenotypes matter. reproduction = this phenotype's activity relative to average.
 */
export const environmentFitness: FitnessModel<HabitatConditions> = {
  survival(p, cond) {
    const c = asFitnessContext(cond);
    const bg = S.backgroundHazard;
    let mean = 0;
    for (const q of ALL_PHENOTYPES) mean += totalHazard(q, c);
    mean /= ALL_PHENOTYPES.length;
    return (bg + mean) / (bg + totalHazard(p, c));
  },
  reproduction(p, cond) {
    const c = asFitnessContext(cond);
    let mean = 0;
    for (const q of ALL_PHENOTYPES) mean += activity(q, c);
    mean /= ALL_PHENOTYPES.length;
    return mean > 0 ? activity(p, c) / mean : 1;
  },
};

function totalHazard(p: TraitView, c: FitnessContext): number {
  const { heat, cold } = thermalParts(p, c);
  return predationHazard(p, c) + heat + cold + fireHazard(p, c);
}
