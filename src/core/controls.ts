/**
 * Headless view-model for the environment controls: what the field kit and
 * the sandbox panel show, built from the environment each UI refresh.
 * No DOM, so it can be tested without a canvas.
 */
import {
  CLIMATE_BIAS_LIMITS, HABITATS, INTERVENTIONS, MAIN_HABITATS, POINTS,
  type ClimateBias, type InterventionKind, type IslandEnvironment, type LandHabitat,
} from '../environment';
import type { EnvEventKind } from '../simulation/types';

/** Campaign keeps to the intervention budget; sandbox adds climate dials and events on demand. */
export type GameMode = 'sandbox' | 'campaign';

export interface InterventionView {
  kind: InterventionKind;
  label: string;
  description: string;
  cost: number;
  tier: 'minor' | 'moderate' | 'major';
  /** help makes life easier; harm is a stressor the player applies on purpose. */
  effect: 'help' | 'harm';
  durationDays: number;
  cooldownDays: number;
  targetsHabitat: boolean;
  affordable: boolean;
  cooldownDaysLeft: number;
  /** 0..1 of the cooldown still to run, for the sweep on the button. */
  cooldownFraction: number;
  available: boolean;
  /** Why it cannot be used right now, in words for the tooltip. */
  blocked: string | null;
}

export interface ActiveEffectView { kind: InterventionKind; effect: 'help' | 'harm'; label: string; habitat: LandHabitat | null; habitatName: string | null; daysLeft: number }

export interface HabitatChip { id: LandHabitat; name: string; food: number; moisture: number; vegetation: number; shelter: number; irrigated: boolean; drained: boolean; birdPressure: number }

/** Player-facing event names in the order the sandbox lists them. */
export const SANDBOX_EVENTS: { kind: EnvEventKind; label: string; hint: string }[] = [
  { kind: 'drought', label: 'Drought', hint: 'Weeks without rain. Grass turns to straw.' },
  { kind: 'heavyRain', label: 'Heavy rain', hint: 'Storms flood low ground and drown nests.' },
  { kind: 'heatwave', label: 'Heatwave', hint: 'Open ground and rock get dangerously hot.' },
  { kind: 'coldSnap', label: 'Cold snap', hint: 'A sharp frost, worst in the uplands.' },
  { kind: 'wildfire', label: 'Wildfire', hint: 'Burns a patch of grassland and blackens it for months.' },
  { kind: 'foodBoom', label: 'Insect boom', hint: 'Food swarms in one habitat for months.' },
  { kind: 'foodCrash', label: 'Insect crash', hint: 'Food in one habitat dwindles for months.' },
];

const CLASH: Partial<Record<EnvEventKind, EnvEventKind[]>> = {
  drought: ['heavyRain'], heavyRain: ['drought'], heatwave: ['coldSnap'], coldSnap: ['heatwave'],
  foodBoom: ['foodBoom', 'foodCrash'], foodCrash: ['foodBoom', 'foodCrash'],
};

export interface SandboxEventView { kind: EnvEventKind; label: string; hint: string; running: boolean; daysLeft: number; blocked: string | null }

export interface ControlsView {
  points: number;
  pointsMax: number;
  regenPerDay: number;
  interventions: InterventionView[];
  /** Whether the harsh actions are offered (off in the first campaign scenario). */
  stressors: boolean;
  active: ActiveEffectView[];
  habitats: HabitatChip[];
  /** Island-wide readings for the sandbox dials. */
  temperature: number;
  rainfallMm: number;
  bias: ClimateBias;
  biasLimits: typeof CLIMATE_BIAS_LIMITS;
  events: SandboxEventView[];
}

const names: Record<string, string> = Object.fromEntries(Object.values(HABITATS).map(h => [h.id, h.name]));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function buildControls(env: IslandEnvironment): ControlsView {
  const points = env.interventionPoints;
  const interventions: InterventionView[] = env.interventionOptions().map(o => {
    const spec = INTERVENTIONS[o.kind];
    const left = Math.ceil(o.cooldownDaysLeft - 1e-6);
    const affordable = points >= o.cost;
    const blocked = left > 0 ? `Ready again in ${plural(left, 'day')}` : !affordable ? `Needs ${Math.ceil(o.cost - points)} more points` : null;
    return {
      kind: o.kind, label: spec.label, description: spec.description, cost: spec.cost, tier: spec.tier, effect: spec.effect,
      durationDays: spec.durationDays, cooldownDays: spec.cooldownDays, targetsHabitat: spec.targetsHabitat,
      affordable, cooldownDaysLeft: left, cooldownFraction: spec.cooldownDays ? Math.min(1, o.cooldownDaysLeft / spec.cooldownDays) : 0,
      available: o.available, blocked,
    };
  });
  const day = env.day;
  const active = env.activeInterventions
    .filter(a => a.endDay > day)
    .map(a => ({ kind: a.kind, effect: INTERVENTIONS[a.kind].effect, label: INTERVENTIONS[a.kind].label, habitat: a.habitat, habitatName: a.habitat ? names[a.habitat] : null, daysLeft: Math.max(1, Math.ceil(a.endDay - day)) }));
  const habitats = env.habitatReports().map(r => ({
    id: r.id, name: r.name, food: r.meanFood / env.options.foodScale, moisture: r.moisture,
    vegetation: r.vegetation / HABITATS[r.id].maxVegetation,
    shelter: Math.max(0, Math.min(1, HABITATS[r.id].shelter + r.shelterBonus)), irrigated: r.irrigated,
    drained: r.drained, birdPressure: r.birdPressure,
  }));
  const running = env.activeEvents;
  const events = SANDBOX_EVENTS.map(e => {
    const mine = running.find(r => r.kind === e.kind);
    const clash = running.find(r => r.kind !== e.kind && (CLASH[e.kind] ?? []).includes(r.kind));
    const blocked = mine ? 'Already happening' : clash ? `Not during ${SANDBOX_EVENTS.find(s => s.kind === clash.kind)?.label.toLowerCase() ?? 'another event'}` : null;
    return { ...e, running: !!mine, daysLeft: mine ? Math.max(1, Math.ceil(mine.endDay - day)) : 0, blocked };
  });
  return {
    points, pointsMax: POINTS.max, regenPerDay: POINTS.regenPerDay, interventions, stressors: env.stressorsAllowed, active, habitats,
    temperature: env.temperature, rainfallMm: env.rainfallMm, bias: env.climateBias, biasLimits: CLIMATE_BIAS_LIMITS, events,
  };
}

/** Plain-words reason for a refused intervention. */
export function refusalText(reason: string | undefined, label: string): string {
  if (reason === 'notEnoughPoints') return `Not enough points for ${label.toLowerCase()} yet.`;
  if (reason === 'onCooldown') return `${label} needs time before it can be used again.`;
  if (reason === 'needsHabitat') return `Choose a habitat for ${label.toLowerCase()}.`;
  if (reason === 'notAllowed') return `${label} is not part of this scenario.`;
  return `${label} could not be used.`;
}

/** What a player sees after using an intervention. */
export function appliedText(kind: InterventionKind, habitat: LandHabitat | null): string {
  const where = habitat ? names[habitat].toLowerCase() : 'island';
  switch (kind) {
    case 'supplementFood': return `Food scattered across the ${where}.`;
    case 'irrigate': return `The stream now runs through the ${where}. It will stay damp for ${INTERVENTIONS.irrigate.durationDays} days.`;
    case 'buildShelter': return `Logs and stones piled in the ${where}: more places to hide and shelter.`;
    case 'restoreVegetation': return `Seedlings planted in the ${where}. Plants will regrow faster there.`;
    case 'firebreak': return `Firebreaks cut. Wildfires are less likely and will spread less for ${INTERVENTIONS.firebreak.durationDays} days.`;
    case 'seedClouds': return 'Clouds seeded. Expect extra rain across the island for the next week.';
    case 'graze': return `Goats let into the ${where}. Plants will thin out there for ${INTERVENTIONS.graze.durationDays} days.`;
    case 'drain': return `The stream to the ${where} is dammed. It will dry out over the coming weeks.`;
    case 'clearCover': return `Logs and brush cleared from the ${where}: fewer places to hide.`;
    case 'cullInsects': return `Insects trapped out of the ${where}. Food there is scarce for a while.`;
    case 'hawkPerches': return `Hawk perches put up in the ${where}. Watch which skinks the birds catch.`;
  }
}

export const TARGET_HABITATS = MAIN_HABITATS;
export const HABITAT_NAME = names as Record<LandHabitat, string>;