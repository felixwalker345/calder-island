/**
 * The tuning registry: every number that shapes the island, the selection on
 * the skinks and their breeding, described once with a plain-English label, a
 * sensible range and its default. The sandbox editor reads this list.
 *
 * The values themselves stay where the code reads them (environment/config.ts,
 * organisms/lifecycle.ts, the simulation and environment option defaults). Each
 * parameter here is a typed handle onto one of those numbers: `get` reads the
 * live value and `set` writes it in place, so a change takes effect on the
 * next tick without rebuilding anything. Defaults are captured when this module
 * loads, before anything can change them.
 *
 * A number added later to one of the tuned objects without an entry here still
 * shows up in the editor (see `extras` below), under a name made from its key.
 */
import {
  CLIMATE, ECOLOGY, EVENTS, EVENT_EFFECTS, HABITATS, INTERVENTIONS, INTERVENTION_EFFECTS, POINTS, SELECTION,
} from '../environment/config';
import { DEFAULTS as ENV_DEFAULTS } from '../environment/environment';
import type { LandHabitat } from '../environment/types';
import { BREEDING, LIFE, PHYSIOLOGY } from '../organisms/lifecycle';
import { DEFAULT_CONFIG } from '../simulation/simulation';

export type GroupId = 'breeding' | 'life' | 'habitats' | 'climate' | 'selection' | 'events' | 'interventions' | 'ecology';

export const GROUPS: { id: GroupId; label: string; blurb: string }[] = [
  { id: 'breeding', label: 'Breeding', blurb: 'Clutch size, when skinks breed, crowding and mutation.' },
  { id: 'life', label: 'Life cycle and body', blurb: 'Growing up, growing old, hunger and background deaths.' },
  { id: 'selection', label: 'Selection on traits', blurb: 'How strongly birds, heat and cold favour each colour, size and tail.' },
  { id: 'habitats', label: 'Habitats', blurb: 'What each part of the island is like: food, cover, ground colour, warmth.' },
  { id: 'climate', label: 'Climate and weather', blurb: 'Average temperature and rain, seasons, and how much the weather wanders.' },
  { id: 'events', label: 'Events', blurb: 'How often droughts, storms, fires and food changes happen, and how hard they hit.' },
  { id: 'interventions', label: 'Player actions', blurb: 'What each action costs, how long it lasts and how strong it is.' },
  { id: 'ecology', label: 'Plants and food', blurb: 'How fast plants, food and soil water recover.' },
];

export interface Param {
  /** Stable id, used in presets and saved overrides. */
  id: string;
  group: GroupId;
  /** Sub-heading inside the group (a habitat, an event, an action). */
  section?: string;
  label: string;
  help?: string;
  min: number;
  max: number;
  step: number;
  /** Shown after the value: 'days', '°C', '%'... */
  unit?: string;
  /** Integer values only. */
  integer?: boolean;
  /** Only takes effect on a new island (the value is read once when the island is built). */
  newIslandOnly?: boolean;
  default: number;
  get(): number;
  set(v: number): void;
}

type Obj = Record<string, unknown>;

interface Spec {
  label: string; help?: string; min: number; max: number; step?: number; unit?: string; integer?: boolean; newIslandOnly?: boolean;
}

const params: Param[] = [];
/** Paths already covered by a hand-written entry, so `extras` can skip them. */
const covered = new Set<object>();
const coveredKeys = new Map<object, Set<string>>();

function cover(obj: object, key: string) {
  covered.add(obj);
  if (!coveredKeys.has(obj)) coveredKeys.set(obj, new Set());
  coveredKeys.get(obj)!.add(key);
}

function autoStep(min: number, max: number, integer?: boolean): number {
  if (integer) return 1;
  const span = max - min;
  const raw = span / 200;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map(m => m * p).find(s => s >= raw) ?? p * 10;
}

function add(id: string, group: GroupId, section: string | undefined, get: () => number, set: (v: number) => void, s: Spec) {
  params.push({
    id, group, section, label: s.label, help: s.help, min: s.min, max: s.max, unit: s.unit, integer: s.integer,
    newIslandOnly: s.newIslandOnly, step: s.step ?? autoStep(s.min, s.max, s.integer), default: get(), get, set,
  });
}

/** A number stored at obj[key]. */
function field(id: string, group: GroupId, section: string | undefined, obj: Obj, key: string, s: Spec) {
  cover(obj, key);
  add(id, group, section, () => obj[key] as number, v => { obj[key] = v; }, s);
}

/** A [min, max] pair stored at obj[key]: one entry per end. */
function pair(id: string, group: GroupId, section: string | undefined, obj: Obj, key: string, lo: Spec, hi: Spec) {
  cover(obj, key);
  const arr = () => obj[key] as [number, number];
  add(id + '.min', group, section, () => arr()[0], v => { arr()[0] = v; if (arr()[1] < v) arr()[1] = v; }, lo);
  add(id + '.max', group, section, () => arr()[1], v => { arr()[1] = v; if (arr()[0] > v) arr()[0] = v; }, hi);
}

// ================================================================== breeding

const B = BREEDING as unknown as Obj;
field('breeding.baseClutch', 'breeding', 'Clutch size', B, 'baseClutch', { label: 'Eggs in a normal clutch', min: 1, max: 6, integer: true, help: 'Before the bonuses below. Many small skinks lay 2 to 4 eggs.' });
field('breeding.wellFedBonus', 'breeding', 'Clutch size', B, 'wellFedBonus', { label: 'Extra eggs when well fed', min: 0, max: 3, integer: true });
field('breeding.wellFedEnergy', 'breeding', 'Clutch size', B, 'wellFedEnergy', { label: 'Energy needed to count as well fed', min: 0.3, max: 1, help: 'A full energy reserve is 1.' });
field('breeding.largeClutchBonus', 'breeding', 'Clutch size', B, 'largeClutchBonus', { label: 'Extra eggs for a large mother', min: 0, max: 3, integer: true, help: 'Bigger lizards carry more eggs. This is what pays large skinks back for eating more.' });
field('breeding.crowdedClutchPenalty', 'breeding', 'Clutch size', B, 'crowdedClutchPenalty', { label: 'Fewer eggs when crowded', min: 0, max: 3, integer: true });
field('breeding.activityOnClutch', 'breeding', 'Clutch size', B, 'activityOnClutch', { label: 'Warm, active mothers lay more', min: 0, max: 2, help: 'Links clutch size to how active the mother\'s colour and size let her be at that temperature. 0 turns it off.' });
field('breeding.minClutch', 'breeding', 'Clutch size', B, 'minClutch', { label: 'Smallest clutch', min: 1, max: 4, integer: true });
field('breeding.maxClutch', 'breeding', 'Clutch size', B, 'maxClutch', { label: 'Largest clutch', min: 1, max: 8, integer: true });

const L = LIFE as unknown as Obj;
field('life.clutchIntervalDays', 'breeding', 'Timing', L, 'clutchIntervalDays', { label: 'Days between clutches', min: 10, max: 120, integer: true, unit: 'days', help: 'A female waits this long before mating again. Breeding runs through spring and summer (60 days).' });
field('life.gestationDays', 'breeding', 'Timing', L, 'gestationDays', { label: 'Mating to laying', min: 1, max: 30, integer: true, unit: 'days' });
field('life.incubationDays', 'breeding', 'Timing', L, 'incubationDays', { label: 'Egg incubation', min: 4, max: 40, integer: true, unit: 'days' });
field('breeding.minMateEnergy', 'breeding', 'Condition to breed', B, 'minMateEnergy', { label: 'Energy a female needs to look for a mate', min: 0.2, max: 0.95 });
field('breeding.minMateHealth', 'breeding', 'Condition to breed', B, 'minMateHealth', { label: 'Health needed to breed', min: 0.1, max: 0.95 });
field('breeding.courtshipCost', 'breeding', 'Condition to breed', B, 'courtshipCost', { label: 'Energy a female spends mating', min: 0, max: 0.4 });
field('breeding.eggCost', 'breeding', 'Condition to breed', B, 'eggCost', { label: 'Energy per egg laid', min: 0, max: 0.25 });

const SIM = DEFAULT_CONFIG as unknown as Obj;
field('sim.softCap', 'breeding', 'Crowding', SIM, 'softCap', { label: 'Crowding starts above', min: 40, max: 400, integer: true, unit: 'skinks', help: 'Above this many skinks, deaths rise and clutches shrink. The island\'s food usually holds the population below it.' });
field('breeding.crowdingHazard', 'breeding', 'Crowding', B, 'crowdingHazard', { label: 'Extra deaths when crowded', min: 0, max: 0.3, help: 'Extra daily death risk for each 100% over the crowding level.' });
field('sim.mutationRate', 'breeding', 'Genetics', SIM, 'mutationRate', { label: 'Mutation rate (per gene copy, per egg)', min: 0, max: 0.02, step: 0.0001, help: 'Real rates are around 1 in 100,000 or less. 1 in 1,000 is exaggerated so a class can see a new allele appear within a few generations.' });
field('sim.founders', 'breeding', 'Genetics', SIM, 'founders', { label: 'Founding skinks', min: 4, max: 150, integer: true, newIslandOnly: true, help: 'Skinks on a new sandbox island. Fewer founders means more genetic drift.' });

// ================================================================== life cycle and body

field('life.matureSmall', 'life', 'Growing up', L, 'matureSmall', { label: 'Small skinks can breed from', min: 30, max: 240, integer: true, unit: 'days' });
field('life.matureLarge', 'life', 'Growing up', L, 'matureLarge', { label: 'Large skinks can breed from', min: 30, max: 240, integer: true, unit: 'days', help: 'Large bodies take longer to grow, so large skinks start breeding later.' });
field('life.hatchlingUntil', 'life', 'Growing up', L, 'hatchlingUntil', { label: 'Hatchling stage lasts', min: 10, max: 100, integer: true, unit: 'days' });
field('life.juvenileUntil', 'life', 'Growing up', L, 'juvenileUntil', { label: 'Adult size reached at', min: 60, max: 240, integer: true, unit: 'days' });
field('life.elderFrom', 'life', 'Growing old', L, 'elderFrom', { label: 'Old age starts at', min: 120, max: 900, integer: true, unit: 'days', help: '120 days is one year.' });
field('life.maxAge', 'life', 'Growing old', L, 'maxAge', { label: 'Longest possible life', min: 180, max: 1200, integer: true, unit: 'days' });
const P = PHYSIOLOGY as unknown as Obj;
field('phys.elderHazardGrowth', 'life', 'Growing old', P, 'elderHazardGrowth', { label: 'How fast old age kills', min: 0, max: 0.1 });
field('phys.adultHazard', 'life', 'Background deaths (per day)', P, 'adultHazard', { label: 'Adults', min: 0, max: 0.01, step: 0.0001, help: '0.0015 a day is about 1 in 6 a year from disease and accidents, before birds, heat and cold.' });
field('phys.juvenileHazard', 'life', 'Background deaths (per day)', P, 'juvenileHazard', { label: 'Juveniles', min: 0, max: 0.02, step: 0.0001 });
field('phys.hatchlingHazard', 'life', 'Background deaths (per day)', P, 'hatchlingHazard', { label: 'Hatchlings', min: 0, max: 0.03, step: 0.0001 });
field('phys.eggHazard', 'life', 'Background deaths (per day)', P, 'eggHazard', { label: 'Eggs', min: 0, max: 0.03, step: 0.0001 });
field('phys.eggBadGroundFactor', 'life', 'Background deaths (per day)', P, 'eggBadGroundFactor', { label: 'Egg losses in parched or flooded ground', min: 1, max: 10, unit: '×' });
field('phys.metabolism', 'life', 'Energy', P, 'metabolism', { label: 'Energy used per day', min: 0.03, max: 0.4, help: 'Fraction of a full reserve burnt each day at rest.' });
field('phys.largeMetabolism', 'life', 'Energy', P, 'largeMetabolism', { label: 'Large skinks burn', min: 1, max: 2.5, unit: '×', help: 'The cost of being big. About mass to the power 0.75 for a body 1.6 times heavier.' });
field('phys.starveSmall', 'life', 'Energy', P, 'starveSmall', { label: 'Health lost per starving day (small)', min: 0.05, max: 2 });
field('phys.starveLarge', 'life', 'Energy', P, 'starveLarge', { label: 'Health lost per starving day (large)', min: 0.05, max: 2, help: 'Lower than for small skinks: bigger fat reserves last longer.' });
field('phys.recovery', 'life', 'Energy', P, 'recovery', { label: 'Health regained per fed day', min: 0, max: 0.5 });

// ================================================================== selection

const S = SELECTION as unknown as Obj;
field('sel.predationBase', 'selection', 'Birds', S, 'predationBase', { label: 'Bird attacks in open ground', min: 0, max: 0.01, step: 0.0001, help: 'Daily risk for an average skink in fully exposed ground.' });
field('sel.camouflageMin', 'selection', 'Birds', S, 'camouflageMin', { label: 'Bird risk for a perfect colour match', min: 0, max: 1.5, unit: '×' });
field('sel.camouflageSpan', 'selection', 'Birds', S, 'camouflageSpan', { label: 'Extra bird risk for a total mismatch', min: 0, max: 5, unit: '×', help: 'The main colour selection. Higher means skinks that do not match the ground are picked off faster.' });
const tone = SELECTION.skinTone as unknown as Obj;
field('sel.skinTone.green', 'selection', 'Birds', tone, 'green', { label: 'How green skin looks to birds', min: 0, max: 1, help: '0 is leaf green, 1 is earth brown.' });
field('sel.skinTone.brown', 'selection', 'Birds', tone, 'brown', { label: 'How brown skin looks to birds', min: 0, max: 1 });
field('sel.tailEffect', 'selection', 'Birds', S, 'tailEffect', { label: 'Tail effect on escaping birds', min: 0, max: 1, help: 'Long tails help in cluttered ground (woods, rocks) and hinder in open ground.' });
field('sel.largeVisibility', 'selection', 'Birds', S, 'largeVisibility', { label: 'Large skinks seen by birds', min: 0.5, max: 2, unit: '×' });
field('sel.smallVisibility', 'selection', 'Birds', S, 'smallVisibility', { label: 'Small skinks seen by birds', min: 0.5, max: 2, unit: '×' });
field('sel.shelterPredationCut', 'selection', 'Birds', S, 'shelterPredationCut', { label: 'Bird risk removed by full cover', min: 0, max: 1, unit: '×' });
field('sel.comfortLow', 'selection', 'Heat and cold', S, 'comfortLow', { label: 'Cold stress below', min: -5, max: 20, unit: '°C' });
field('sel.comfortHigh', 'selection', 'Heat and cold', S, 'comfortHigh', { label: 'Heat stress above', min: 20, max: 45, unit: '°C' });
field('sel.thermalCoefficient', 'selection', 'Heat and cold', S, 'thermalCoefficient', { label: 'Deaths per degree outside comfort', min: 0, max: 0.02, step: 0.0001 });
for (const [k, label] of [['heatSensitivity', 'Heat'], ['coldSensitivity', 'Cold']] as const) {
  const o = SELECTION[k] as unknown as Obj;
  for (const t of ['large', 'small', 'brown', 'green'] as const) {
    field(`sel.${k}.${t}`, 'selection', 'Heat and cold', o, t, { label: `${label} sensitivity: ${t}`, min: 0, max: 3, unit: '×' });
  }
}
field('sel.brownBaskBonus', 'selection', 'Heat and cold', S, 'brownBaskBonus', { label: 'Brown skin warms up by', min: 0, max: 5, unit: '°C', help: 'Dark skin absorbs more sun: good in the cold, bad in a heatwave.' });
field('sel.largeWarmupPenalty', 'selection', 'Heat and cold', S, 'largeWarmupPenalty', { label: 'Large bodies warm up slower by', min: 0, max: 5, unit: '°C' });
field('sel.shelterThermalBuffer', 'selection', 'Heat and cold', S, 'shelterThermalBuffer', { label: 'Full cover shields from', min: 0, max: 10, unit: '°C' });
field('sel.fireHazard', 'selection', 'Fire', S, 'fireHazard', { label: 'Death risk in a burning area', min: 0, max: 3 });
field('sel.fireLongTail', 'selection', 'Fire', S, 'fireLongTail', { label: 'Fire risk for long tails', min: 0.2, max: 1.5, unit: '×', help: 'Long-tailed skinks climb and scatter faster.' });
field('sel.fireSmall', 'selection', 'Fire', S, 'fireSmall', { label: 'Fire risk for small skinks', min: 0.5, max: 2, unit: '×' });
field('sel.referenceHazard', 'selection', 'Fire', S, 'referenceHazard', { label: 'Ordinary daily risk (yardstick)', min: 0, max: 0.005, step: 0.0001, help: 'Technical: the bird, heat and cold risk of an ordinary day. Places or days riskier than this kill more skinks than usual; safer ones fewer.' });
field('sel.backgroundHazard', 'selection', 'Fire', S, 'backgroundHazard', { label: 'Reference hazard (for converting risks)', min: 0.0005, max: 0.01, step: 0.0001, help: 'Technical: the yardstick used to turn hazards into survival multipliers. Lower makes every pressure bite harder.' });

// ================================================================== habitats

const HAB_FIELDS: [keyof typeof HABITATS.woodland, Spec][] = [
  ['baseFood', { label: 'Food', min: 0, max: 1.5, help: '1 is the richest ground on the island.' }],
  ['maxVegetation', { label: 'Plant cover it can hold', min: 0, max: 1 }],
  ['shelter', { label: 'Cover (logs, cracks, canopy)', min: 0, max: 1, newIslandOnly: true }],
  ['exposure', { label: 'Open to birds', min: 0, max: 1 }],
  ['complexity', { label: 'Clutter to climb and hide in', min: 0, max: 1, help: 'High favours long tails.' }],
  ['substrateTone', { label: 'Bare ground colour', min: 0, max: 1, help: '0 green, 1 brown. Plants paint the ground greener.' }],
  ['tempOffset', { label: 'Warmer or cooler than average', min: -6, max: 6, unit: '°C' }],
  ['tempAmplitude', { label: 'Temperature swings', min: -0.8, max: 0.8, help: 'Positive exaggerates hot and cold days, negative evens them out.' }],
  ['infiltration', { label: 'Rain soaking in', min: 0, max: 1 }],
  ['evaporation', { label: 'Drying out', min: 0, max: 2, unit: '×' }],
  ['moistureFloor', { label: 'Never drier than', min: 0, max: 0.8 }],
  ['flammability', { label: 'How readily it burns', min: 0, max: 1.5 }],
];
for (const h of ['woodland', 'grassland', 'uplands', 'wetland', 'beach'] as LandHabitat[]) {
  const o = HABITATS[h] as unknown as Obj;
  for (const [k, spec] of HAB_FIELDS) field(`hab.${h}.${k}`, 'habitats', HABITATS[h].name, o, k, spec);
}

// ================================================================== climate

const C = CLIMATE as unknown as Obj;
field('climate.meanTemp', 'climate', 'Averages and seasons', C, 'meanTemp', { label: 'Average temperature', min: 5, max: 30, unit: '°C' });
field('climate.seasonalTempSwing', 'climate', 'Averages and seasons', C, 'seasonalTempSwing', { label: 'Summer is warmer than average by', min: 0, max: 15, unit: '°C' });
field('climate.meanRain', 'climate', 'Averages and seasons', C, 'meanRain', { label: 'Average rain', min: 0.5, max: 10, unit: 'mm/day' });
field('climate.seasonalRainSwing', 'climate', 'Averages and seasons', C, 'seasonalRainSwing', { label: 'Winter is wetter than average by', min: 0, max: 5, unit: 'mm/day' });
field('climate.weatherTau', 'climate', 'Weather', C, 'weatherTau', { label: 'Weather spells last about', min: 1, max: 20, unit: 'days' });
field('climate.weatherTempSigma', 'climate', 'Weather', C, 'weatherTempSigma', { label: 'Day-to-day temperature wander', min: 0, max: 6, unit: '°C' });
field('climate.weatherRainSigma', 'climate', 'Weather', C, 'weatherRainSigma', { label: 'Day-to-day rain wander', min: 0, max: 1.5 });
field('climate.climateTau', 'climate', 'Weather', C, 'climateTau', { label: 'Slow climate drift lasts about', min: 30, max: 1200, integer: true, unit: 'days' });
field('climate.climateTempSigma', 'climate', 'Weather', C, 'climateTempSigma', { label: 'Year-to-year temperature drift', min: 0, max: 4, unit: '°C' });
field('climate.climateRainSigma', 'climate', 'Weather', C, 'climateRainSigma', { label: 'Year-to-year rain drift', min: 0, max: 0.6 });
cover(C, 'visibleRain'); cover(C, 'fullRain'); // display only

// ================================================================== events

const EVENT_NAMES: Record<keyof typeof EVENTS, string> = {
  drought: 'Drought', heavyRain: 'Heavy rain', coldSnap: 'Cold snap', heatwave: 'Heatwave', wildfire: 'Wildfire', foodChange: 'Food boom or crash',
};
for (const k of Object.keys(EVENTS) as (keyof typeof EVENTS)[]) {
  const e = EVENTS[k] as unknown as Obj, name = EVENT_NAMES[k] ?? k;
  field(`event.${k}.baseRate`, 'events', name, e, 'baseRate', { label: 'Chance per day', min: 0, max: k === 'wildfire' ? 0.2 : 0.05, step: 0.0005, help: k === 'wildfire' ? 'Before dryness and heat: fires need dry, hot grass.' : 'Before the season multipliers below. 0.008 is roughly once a year.' });
  const sf = EVENTS[k].seasonFactor as unknown as Obj;
  for (const season of ['spring', 'summer', 'autumn', 'winter']) field(`event.${k}.season.${season}`, 'events', name, sf, season, { label: `More likely in ${season}`, min: 0, max: 4, unit: '×' });
  pair(`event.${k}.duration`, 'events', name, e, 'durationDays',
    { label: 'Shortest', min: 1, max: 365, integer: true, unit: 'days' }, { label: 'Longest', min: 1, max: 365, integer: true, unit: 'days' });
  field(`event.${k}.cooldownDays`, 'events', name, e, 'cooldownDays', { label: 'Quiet days before it can happen again', min: 0, max: 365, integer: true, unit: 'days' });
  cover(e, 'lasting');
}
const EE = EVENT_EFFECTS as unknown as Obj;
const EVENT_EFFECT_SPECS: Record<string, [string, Spec]> = {
  droughtRainMultiplier: ['Drought', { label: 'Rain left in a drought', min: 0, max: 1, unit: '×' }],
  droughtTemp: ['Drought', { label: 'Drought warms by', min: 0, max: 8, unit: '°C' }],
  droughtAftermathDays: ['Drought', { label: 'Parched soil after a drought', min: 0, max: 120, integer: true, unit: 'days' }],
  heavyRainMultiplier: ['Heavy rain', { label: 'Rain in a storm', min: 1, max: 12, unit: '×' }],
  heavyRainTemp: ['Heavy rain', { label: 'Storm cools by', min: -6, max: 0, unit: '°C' }],
  coldSnapTemp: ['Cold snap', { label: 'Cold snap temperature change', min: -20, max: 0, unit: '°C' }],
  heatwaveTemp: ['Heatwave', { label: 'Heatwave temperature change', min: 0, max: 20, unit: '°C' }],
  fireVegetationLeft: ['Wildfire', { label: 'Plants left after a fire', min: 0, max: 1 }],
  fireSpreadToWoodland: ['Wildfire', { label: 'Fire spreading into woodland', min: 0, max: 1, unit: '×' }],
  boomMultiplier: ['Food boom or crash', { label: 'Food in a boom', min: 1, max: 3, unit: '×' }],
  crashMultiplier: ['Food boom or crash', { label: 'Food in a crash', min: 0.05, max: 1, unit: '×' }],
};
for (const [k, [section, spec]] of Object.entries(EVENT_EFFECT_SPECS)) if (k in EE) field(`effect.${k}`, 'events', section, EE, k, spec);
if ('fireRadius' in EE) pair('effect.fireRadius', 'events', 'Wildfire', EE, 'fireRadius',
  { label: 'Smallest fire', min: 20, max: 600, integer: true, help: 'Radius in map units (the island is 1600 across).' }, { label: 'Largest fire', min: 20, max: 600, integer: true });

// ================================================================== player actions

const PT = POINTS as unknown as Obj, ED = ENV_DEFAULTS as unknown as Obj;
add('points.start', 'interventions', 'Action points', () => ED.interventionPoints as number,
  v => { ED.interventionPoints = v; PT.start = v; }, { label: 'Points on a new island', min: 0, max: 200, integer: true, newIslandOnly: true });
cover(PT, 'start');
field('points.max', 'interventions', 'Action points', PT, 'max', { label: 'Most points you can hold', min: 10, max: 400, integer: true });
field('points.regenPerDay', 'interventions', 'Action points', PT, 'regenPerDay', { label: 'Points earned per day', min: 0, max: 5, step: 0.05, help: '0.5 a day is 60 a year.' });

for (const k of Object.keys(INTERVENTIONS)) {
  const spec = (INTERVENTIONS as unknown as Record<string, Obj>)[k], name = String(spec.label ?? k);
  field(`action.${k}.cost`, 'interventions', name, spec, 'cost', { label: 'Cost', min: 0, max: 150, integer: true, unit: 'points' });
  field(`action.${k}.durationDays`, 'interventions', name, spec, 'durationDays', { label: 'Lasts', min: 1, max: 365, integer: true, unit: 'days' });
  field(`action.${k}.cooldownDays`, 'interventions', name, spec, 'cooldownDays', { label: 'Wait before using again', min: 0, max: 180, integer: true, unit: 'days' });
}
const IE = INTERVENTION_EFFECTS as unknown as Obj;
const ACTION_EFFECT_SPECS: Record<string, [string, Spec]> = {
  foodDrop: ['supplementFood', { label: 'Food scattered at once', min: 0, max: 1.5 }],
  foodCapacityBoost: ['supplementFood', { label: 'Extra food capacity while it lasts', min: 0, max: 1, unit: '×' }],
  irrigateMoistureFloor: ['irrigate', { label: 'Ground kept at least this damp', min: 0, max: 1 }],
  shelterBonus: ['buildShelter', { label: 'Extra cover', min: 0, max: 1 }],
  replantInstant: ['restoreVegetation', { label: 'Plants added at once', min: 0, max: 0.5 }],
  replantGrowthMultiplier: ['restoreVegetation', { label: 'Plants regrow faster by', min: 1, max: 10, unit: '×' }],
  firebreakRateMultiplier: ['firebreak', { label: 'Fire chance left', min: 0, max: 1, unit: '×' }],
  firebreakSpreadMultiplier: ['firebreak', { label: 'Fire spread left', min: 0, max: 1, unit: '×' }],
  seedCloudsRain: ['seedClouds', { label: 'Extra rain', min: 0, max: 15, unit: 'mm/day' }],
  grazeInstant: ['graze', { label: 'Plants eaten at once', min: 0, max: 1, help: 'Share of the habitat\'s full plant cover.' }],
  grazeTarget: ['graze', { label: 'Plants can regrow to at most', min: 0, max: 1, unit: '×', help: 'Share of the normal level while the goats are in.' }],
  grazeDeclineRate: ['graze', { label: 'Plants stripped per day', min: 0, max: 0.5 }],
  drainMoistureCap: ['drain', { label: 'Ground dried down to', min: 0, max: 0.5 }],
  drainRate: ['drain', { label: 'Drying speed per day', min: 0, max: 1 }],
  drainInfiltration: ['drain', { label: 'Rain that still soaks in', min: 0, max: 1, unit: '×' }],
  clearCoverLoss: ['clearCover', { label: 'Cover taken away', min: 0, max: 1 }],
  cullFoodLeft: ['cullInsects', { label: 'Food left at once', min: 0, max: 1, unit: '×' }],
  cullCapacity: ['cullInsects', { label: 'Food capacity while it lasts', min: 0, max: 1, unit: '×' }],
  perchPredation: ['hawkPerches', { label: 'Bird attacks near the perches', min: 1, max: 5, unit: '×' }],
};
const actionName = (k: string) => String((INTERVENTIONS as unknown as Record<string, Obj>)[k]?.label ?? k);
for (const [k, [action, spec]] of Object.entries(ACTION_EFFECT_SPECS)) if (k in IE) field(`effect.${k}`, 'interventions', actionName(action), IE, k, spec);

// ================================================================== plants and food

const EC = ECOLOGY as unknown as Obj;
field('env.foodScale', 'ecology', 'Food', ED, 'foodScale', { label: 'Food on the whole island', min: 0.3, max: 4, unit: '×', help: 'The biggest single lever on how many skinks the island can feed.' });
field('eco.foodRegrowthBase', 'ecology', 'Food', EC, 'foodRegrowthBase', { label: 'Food regrowth per day', min: 0, max: 1, help: 'Fraction of the eaten food that grows back each day in lush, damp ground.' });
field('eco.vegGrowthRate', 'ecology', 'Plants', EC, 'vegGrowthRate', { label: 'Plant growth per day', min: 0, max: 0.2 });
field('eco.vegDeclineRate', 'ecology', 'Plants', EC, 'vegDeclineRate', { label: 'Plant die-back per day', min: 0, max: 0.2 });
field('eco.burnScarFadePerDay', 'ecology', 'Plants', EC, 'burnScarFadePerDay', { label: 'Burn scars fade per day', min: 0, max: 0.05, step: 0.0005 });
field('eco.moistureInflow', 'ecology', 'Soil water', EC, 'moistureInflow', { label: 'Rain soaking in', min: 0, max: 0.5 });
field('eco.moistureOutflow', 'ecology', 'Soil water', EC, 'moistureOutflow', { label: 'Drying per day', min: 0, max: 0.3 });
field('eco.floodDrainPerDay', 'ecology', 'Soil water', EC, 'floodDrainPerDay', { label: 'Floods drain per day', min: 0, max: 1 });
field('eco.treeShelter', 'ecology', 'Cover', EC, 'treeShelter', { label: 'Cover from each nearby tree', min: 0, max: 0.5, newIslandOnly: true });
field('eco.rockShelter', 'ecology', 'Cover', EC, 'rockShelter', { label: 'Cover from each nearby rock', min: 0, max: 0.5, newIslandOnly: true });

// mark the non-tuning fields of these objects as covered
for (const k of ['seed', 'founderFreqs']) cover(SIM, k);
for (const k of ['startDay', 'randomEvents', 'weatherNoise', 'foodCellSize', 'stressors']) cover(ED, k);
cover(L, 'breedSeasons');

// ================================================================== extras

/** Numbers added to a tuned object after this file was written still get a slider. */
function extras(group: GroupId, prefix: string, section: string, obj: Obj) {
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v !== 'number' || coveredKeys.get(obj)?.has(k)) continue;
    const label = k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
    const lo = v < 0 ? v * 3 : 0, hi = v > 0 ? v * 3 : v < 0 ? 0 : 1;
    field(`${prefix}.${k}`, group, section, obj, k, { label, min: lo, max: hi });
  }
}
extras('breeding', 'breeding', 'Other', B);
extras('life', 'life', 'Other', L);
extras('life', 'phys', 'Other', P);
extras('selection', 'sel', 'Other', S);
extras('climate', 'climate', 'Other', C);
extras('events', 'effect', 'Other effects', EE);
extras('interventions', 'effect', 'Other effects', IE);
extras('interventions', 'points', 'Action points', PT);
extras('ecology', 'eco', 'Other', EC);

// ================================================================== api

export const PARAMS: readonly Param[] = params;
const byId = new Map(params.map(p => [p.id, p]));
export const param = (id: string) => byId.get(id);

/** Parameter id → value, holding only the values that differ from their defaults. */
export type Overrides = Record<string, number>;

export function clampTo(p: Param, v: number): number {
  if (!Number.isFinite(v)) return p.default;
  const c = Math.min(p.max, Math.max(p.min, v));
  return p.integer ? Math.round(c) : c;
}

/** Sets one value (clamped to its range). Returns the value actually set. */
export function setParam(id: string, v: number): number | null {
  const p = byId.get(id); if (!p) return null;
  const c = clampTo(p, v); p.set(c); return c;
}

/** Puts every value back to its default. */
export function resetAll(): void { for (const p of params) if (p.get() !== p.default) p.set(p.default); }

/** Resets everything, then applies the overrides. Unknown ids are ignored; values are clamped. */
export function applyOverrides(o: Overrides): void {
  resetAll();
  for (const [id, v] of Object.entries(o)) setParam(id, v);
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
export const isChanged = (p: Param) => !same(p.get(), p.default);

/** The current values that differ from the defaults. */
export function currentOverrides(): Overrides {
  const o: Overrides = {};
  for (const p of params) if (isChanged(p)) o[p.id] = p.get();
  return o;
}
