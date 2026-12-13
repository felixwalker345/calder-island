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
 * survival = (background + reference hazard) / (background + this phenotype's hazard).
 * The reference is the hazard a typical skink meets on a normal day, so survival
 * is about 1 there, below 1 where the place is dangerous and above 1 where it is safe. reproduction = this phenotype's activity relative to average.
 */
export const environmentFitness: FitnessModel<HabitatConditions> & { attribute(p: TraitView, cond: HabitatConditions, u: number): { cause: PressureCause; note: string } | null } = {
  survival(p, cond) {
    const c = asFitnessContext(cond);
    const bg = S.backgroundHazard;
    // Measured against a fixed reference, not the local average: a heatwave, a fire, open ground or
    // hawk perches raise every skink's risk there (and cover lowers it), while the differences
    // between phenotypes still decide who is most at risk.
    return (bg + S.referenceHazard) / (bg + totalHazard(p, c));
  },
  reproduction(p, cond) {
    const c = asFitnessContext(cond);
    let mean = 0;
    for (const q of ALL_PHENOTYPES) mean += activity(q, c);
    mean /= ALL_PHENOTYPES.length;
    return mean > 0 ? activity(p, c) / mean : 1;
  },
  attribute: (p, cond, u) => attributeDeath(p, cond, u),
};

function totalHazard(p: TraitView, c: FitnessContext): number {
  const { heat, cold } = thermalParts(p, c);
  return predationHazard(p, c) + heat + cold + fireHazard(p, c);
}

// ------------------------------------------------------------------ explaining selection

/** Environmental causes of death the simulation can name. */
export type PressureCause = 'predation' | 'heat' | 'cold' | 'fire';
const CAUSE_OF: Record<PressureContribution['source'], PressureCause> = { birds: 'predation', heat: 'heat', cold: 'cold', fire: 'fire' };

/**
 * Names the cause of a hazard death. With survival = (bg + mean) / (bg + h),
 * a skink's death chance is base * (bg + h) / (bg + mean): a share bg / (bg + h)
 * of it is background (accidents, disease, age) and each pressure adds its own
 * hazard / (bg + h). `u` is a uniform draw in [0, 1) (the simulation reuses the
 * draw that decided the death, so naming causes never changes the run).
 * Returns null for a background death.
 */
export function attributeDeath(p: TraitView, cond: HabitatConditions, u: number): { cause: PressureCause; note: string } | null {
  const c = asFitnessContext(cond);
  const m = computeModifiers(p, c);
  const bg = S.backgroundHazard;
  let r = u * (bg + m.totalHazard);
  for (const part of m.breakdown) {
    r -= part.hazard;
    if (r < 0) return { cause: CAUSE_OF[part.source], note: deathNote(p, c, part.source) };
  }
  return null;
}

function deathNote(p: TraitView, c: FitnessContext, source: PressureContribution['source']): string {
  switch (source) {
    case 'birds': return `${cap(skinkWords(p))} on ${groundWords(c)}. ${camouflageFactor(p.colour, c.groundColour) < 1 ? 'It blended in, but birds still found it.' : 'It stood out to birds overhead.'}`;
    case 'heat': return p.size === 'large' ? 'A large body holds heat and overheated.' : 'Even a small body could not shed the heat.';
    case 'cold': return p.size === 'small' ? 'A small body loses heat fast in the cold.' : 'Even a large body could not hold its warmth.';
    case 'fire': return p.tail === 'long' ? 'Caught by the fire despite climbing.' : 'Caught by the fire; short tails climb less well.';
  }
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** "green skink", "large brown skink"... */
function skinkWords(p: TraitView): string { return `${p.colour} skink`; }

/** Plain words for the ground at a place, as the birds see it. */
export function groundWords(c: Pick<FitnessContext, 'groundColour' | 'habitat' | 'burning'>): string {
  if (c.groundColour >= 0.86) return 'burnt, ashy ground';
  if (c.groundColour < 0.35) return c.habitat === 'woodland' ? 'green leaf litter' : 'lush green ground';
  if (c.groundColour < 0.6) return 'patchy green and brown ground';
  if (c.habitat === 'uplands' || c.habitat === 'beach') return 'grey-brown rock and sand';
  return 'brown, dry ground';
}

export type TraitLocus = 'G' | 'L' | 'T';
const KEY: Record<TraitLocus, keyof TraitView> = { G: 'colour', L: 'size', T: 'tail' };
const PAIRS: Record<TraitLocus, [string, string]> = { G: ['green', 'brown'], L: ['large', 'small'], T: ['long', 'short'] };

/** One trait's verdict for a place right now: which form does better, by how much, and why. */
export interface TraitVerdict {
  locus: TraitLocus;
  /** The two forms, dominant first. */
  forms: [string, string];
  /** Relative fitness of each form (survival x breeding, averaged over the other traits), 1 = average. */
  fitness: [number, number];
  /** Daily chance of dying from the environment's pressures for each form (no background). */
  hazard: [number, number];
  /** Index into forms of the form that does better, or null when the gap is too small to matter. */
  favoured: 0 | 1 | null;
  /** Fitness of the favoured form relative to the other (1.12 = 12% better). */
  advantage: number;
  /** One or two plain sentences on why. */
  reason: string;
}

/**
 * Size has a trade-off that does not run through the hazards above: large
 * skinks lay an extra egg per clutch (simulation layClutch) but burn about 1.5
 * times the energy, so they can only make use of it where food is plentiful.
 * The explanations estimate that as a breeding factor for large skinks, from
 * the food on the ground: `edge` better at `even + span` food or more, `edge`
 * worse at `even - span` or less. Used only to explain; the simulation runs
 * the real clutch and energy rules.
 */
export const SIZE_FOOD = { even: 0.35, span: 0.35, edge: 0.35 };
export function largeBreedingFactor(food: number): number {
  return 1 + SIZE_FOOD.edge * clamp((food - SIZE_FOOD.even) / SIZE_FOOD.span, -1, 1);
}

/** Below this relative gap the two forms are called even. */
export const EVEN_GAP = 0.03;

/**
 * For each trait, compares its two forms at a place, averaging over the other
 * two traits, using the same fitness model the simulation uses. This explains
 * selection: it never changes anything.
 */
export function compareTraits(cond: HabitatConditions): TraitVerdict[] {
  const c = asFitnessContext(cond);
  const bg = S.backgroundHazard;
  let meanH = 0, meanA = 0;
  for (const q of ALL_PHENOTYPES) { meanH += totalHazard(q, c); meanA += activity(q, c); }
  meanH /= ALL_PHENOTYPES.length; meanA /= ALL_PHENOTYPES.length;
  return (['G', 'L', 'T'] as TraitLocus[]).map(locus => {
    const forms = PAIRS[locus];
    const parts = forms.map(f => {
      const qs = ALL_PHENOTYPES.filter(q => q[KEY[locus]] === f);
      let fit = 0, h = 0;
      const by = { birds: 0, heat: 0, cold: 0, fire: 0, act: 0, food: 1 };
      if (f === 'large') by.food = largeBreedingFactor(c.food);
      for (const q of qs) {
        const m = computeModifiers(q, c);
        const a = activity(q, c);
        fit += ((bg + meanH) / (bg + m.totalHazard)) * (meanA > 0 ? a / meanA : 1) * by.food;
        h += m.totalHazard;
        by.birds += m.predationHazard; by.fire += m.fireHazard; by.act += a;
        for (const b of m.breakdown) if (b.source === 'heat' || b.source === 'cold') by[b.source] += b.hazard;
      }
      const n = qs.length;
      return { fit: fit / n, h: h / n, by: { birds: by.birds / n, heat: by.heat / n, cold: by.cold / n, fire: by.fire / n, act: by.act / n, food: by.food } };
    });
    const [a, b] = parts;
    const hi = a.fit >= b.fit ? 0 : 1;
    const advantage = parts[hi].fit / Math.max(1e-9, parts[1 - hi].fit);
    const favoured = advantage - 1 < EVEN_GAP ? null : hi;
    return {
      locus, forms, fitness: [a.fit, b.fit], hazard: [a.h, b.h], favoured, advantage,
      reason: explain(locus, c, parts.map(p => p.by) as [Parts, Parts], favoured),
    };
  });
}

/** Size costs and benefits that do not depend on the place (food, eggs, reserves). */
const SIZE_TRADE = 'Large skinks need about 1.5 times the food, but they lay an extra egg per clutch.';

type Parts = { birds: number; heat: number; cold: number; fire: number; act: number; food: number };

function explain(locus: TraitLocus, c: FitnessContext, [a, b]: [Parts, Parts], favoured: 0 | 1 | null): string {
  // the pressure that separates the two forms the most (activity is a rate, scale it to compare with hazards)
  const bg = S.backgroundHazard;
  const gaps = {
    birds: (a.birds - b.birds) / bg, heat: (a.heat - b.heat) / bg, cold: (a.cold - b.cold) / bg,
    fire: (a.fire - b.fire) / bg, act: -(a.act - b.act) / Math.max(0.05, (a.act + b.act) / 2),
    food: -(a.food - b.food),
  };
  const ranked = (Object.keys(gaps) as (keyof typeof gaps)[]).filter(k => Math.abs(gaps[k]) > 0.02).sort((x, y) => Math.abs(gaps[y]) - Math.abs(gaps[x]));
  const ground = groundWords(c);
  if (favoured === null) {
    if (locus === 'G') return `On ${ground} neither colour hides much better than the other, so birds take both about equally.`;
    if (locus === 'L') return 'It is neither very hot nor very cold here, and food is middling, so body size makes little difference right now. ' + SIZE_TRADE;
    return 'This ground is neither very open nor very cluttered, so tail length makes little difference here.';
  }
  const why: string[] = [];
  for (const k of ranked.slice(0, 2)) why.push(sentence(locus, k, c, a, b, ground));
  if (!why.length) why.push('The difference here is small.');
  return why.filter(Boolean).join(' ');
}

function sentence(locus: TraitLocus, k: keyof Parts, c: FitnessContext, a: Parts, b: Parts, ground: string): string {
  if (k === 'birds') {
    const [more, less] = a.birds > b.birds ? [0, 1] : [1, 0];
    const ratio = Math.max(a.birds, b.birds) / Math.max(1e-9, Math.min(a.birds, b.birds));
    const f = PAIRS[locus];
    if (locus === 'G') return `Camouflage: ${f[less]} skin blends in with ${ground}, so birds spot ${f[more]} skinks about ${ratio.toFixed(1)} times as often.`;
    if (locus === 'L') return 'Small skinks are harder for birds to spot.';
    return c.complexity >= 0.5
      ? `Long tails help skinks climb and dodge among ${c.habitat === 'woodland' ? 'trunks and roots' : 'boulders'}, so birds catch short-tailed skinks more often.`
      : 'In open ground a long tail is easy for a bird to grab, so short-tailed skinks escape more often.';
  }
  if (k === 'heat') {
    if (locus === 'L') return 'Heat: large bodies hold heat and overheat sooner; small bodies shed it quickly.';
    if (locus === 'G') return 'Heat: brown skin soaks up more sun and overheats sooner.';
    return '';
  }
  if (k === 'cold') {
    if (locus === 'L') return 'Cold: large bodies keep warm longer; small bodies lose heat fast.';
    if (locus === 'G') return 'Cold: brown skin warms faster in the sun.';
    return '';
  }
  if (k === 'food') return a.food > b.food
    ? 'Food is plentiful here, so large skinks can feed their bigger appetite and their extra egg per clutch pays off.'
    : 'Food is scarce here, so large skinks struggle to find the 1.5 times more food they need, and breed less.';
  if (k === 'fire') return locus === 'T' ? 'Fire: long-tailed skinks climb clear of the flames more often.' : 'Fire: small skinks are caught by the flames a little more often.';
  // activity: affects feeding and breeding
  if (locus === 'G') return c.temperature < 21 ? 'Brown skin warms up faster in cool weather, so brown skinks are active for longer and feed and breed more.' : 'Brown skin overheats, so brown skinks shelter more and feed and breed less.';
  if (locus === 'L') return 'Large bodies warm up slowly in cool weather, so large skinks feed and breed less.';
  return '';
}

/** The form of one trait a skink shows: 'green', 'small', 'long'... */
export function variantOf(p: TraitView, locus: TraitLocus): string {
  return p[KEY[locus]];
}
