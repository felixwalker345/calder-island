/**
 * IslandEnvironment: the headless environment layer. Implements the
 * EnvironmentModel contract from src/simulation/types.ts and adds
 * interventions, events and selection pressures.
 *
 * Deterministic: all randomness comes from the Rng passed to step() or
 * triggerEvent(), drawn in a fixed order. No DOM, Math.random or Date.now.
 */
import type {
  EnvEvent, EnvEventKind, EnvironmentModel, EnvironmentSnapshot, HabitatId, Rng, SimCommand, Vec2,
} from '../simulation/types';
import type {
  ActiveEvent, ActiveIntervention, EnvNotice, EnvironmentOptions, FitnessModifiers, HabitatState,
  InterventionCommand, InterventionKind, InterventionResult, LandHabitat, Season, TraitView,
} from './types';
import { LAND, MAIN_HABITATS } from './types';
import {
  CLIMATE, DEFAULT_FOOD_CELL, ECOLOGY, EVENTS, EVENT_EFFECTS, EVENT_LOG_LIMIT, HABITATS, INTERVENTIONS,
  INTERVENTION_EFFECTS, OPPOSITE, POINTS, STEP_DAYS, type InternalEventKind,
} from './config';
import { baselineRainfall, baselineTemperature, gaussian, ouStep, seasonOf } from './climate';
import { ALL_EVENT_KINDS, EXCLUSIVE, endText, internalKind, startText, strength } from './events';
import { getIsland } from '../world/island';
import { buildFoodGrid, cellIndex, NO_HABITAT, type FoodGrid } from './foodGrid';
import { computeModifiers, type FitnessContext } from './selection';
import { clamp, clamp01, lerp, smoothstep } from './util';

/** Everything that changes during a run. Plain data: this is what saves store. */
export interface EnvState {
  day: number;
  step: number;
  season: Season;
  temperature: number;
  rainfall: number;
  weather: { temp: number; rain: number };
  climate: { temp: number; rain: number };
  habitats: Record<LandHabitat, HabitatState>;
  events: ActiveEvent[];
  eventLog: ActiveEvent[];
  eventCooldownUntil: Record<InternalEventKind, number>;
  nextEventId: number;
  points: number;
  interventions: ActiveIntervention[];
  interventionCooldownUntil: Record<InterventionKind, number>;
  /** Cells set alight by each active wildfire, by event id. */
  burning: Record<number, number[]>;
  /**
   * Sandbox climate dial: degrees C added to the island temperature and a
   * fractional change in rainfall (-0.5 = half the rain). Optional so older
   * saves load; 0 when absent.
   */
  bias?: ClimateBias;
}

export interface ClimateBias { temp: number; rain: number }
export const CLIMATE_BIAS_LIMITS = { temp: [-6, 6] as [number, number], rain: [-0.8, 1.5] as [number, number] };

export interface SavedEnvironment {
  version: 1;
  options: Required<EnvironmentOptions>;
  state: EnvState;
  food: number[];
  scar: number[];
}

/** Detail view for the UI: per-habitat conditions with temperatures and food. */
export interface HabitatReport extends HabitatState {
  id: LandHabitat;
  name: string;
  meanFood: number;
  shelterBonus: number;
  irrigated: boolean;
  /** Stream dammed off by the player. */
  drained: boolean;
  /** Bird hazard multiplier from hawk perches (1 = none). */
  birdPressure: number;
}

/** Options for a new island. Exported so the sandbox editor (src/tuning) can change them. */
export const DEFAULTS: Required<EnvironmentOptions> = {
  startDay: 0,
  interventionPoints: POINTS.start,
  randomEvents: true,
  weatherNoise: true,
  foodCellSize: DEFAULT_FOOD_CELL,
  /** Tuned with the Phase 2 simulation: populations settle around 60 to 150 with events on. */
  foodScale: 1.5,
  stressors: true,
};

function freshHabitat(h: LandHabitat): HabitatState {
  const p = HABITATS[h];
  return {
    vegetation: p.maxVegetation * 0.85,
    moisture: Math.max(0.5, p.moistureFloor),
    groundColour: 0.3,
    temperature: CLIMATE.meanTemp + p.tempOffset,
    foodCapacity: p.baseFood,
    foodRegrowth: ECOLOGY.foodRegrowthBase,
    foodMultiplier: 1,
    burnScar: 0,
    flood: 0,
    parchedDays: 0,
  };
}

function record<K extends string, V>(keys: readonly K[], v: (k: K) => V): Record<K, V> {
  const out = {} as Record<K, V>;
  for (const k of keys) out[k] = v(k);
  return out;
}

export class IslandEnvironment implements EnvironmentModel {
  readonly options: Required<EnvironmentOptions>;
  readonly grid: FoodGrid;
  private readonly island = getIsland();
  private s: EnvState;
  private notices: EnvNotice[] = [];
  private meanFood: Record<LandHabitat, number>;

  constructor(options: EnvironmentOptions = {}, saved?: SavedEnvironment) {
    this.options = { ...DEFAULTS, ...(saved?.options ?? {}), ...options };
    this.grid = buildFoodGrid(this.options.foodCellSize);
    this.meanFood = record(LAND, () => 0);
    if (saved) {
      this.s = structuredClone(saved.state);
      // saves from before the stressors have no cooldowns for them
      for (const k of Object.keys(INTERVENTIONS) as InterventionKind[]) this.s.interventionCooldownUntil[k] ??= -Infinity;
      this.grid.food.set(saved.food);
      this.grid.scar.set(saved.scar);
    } else {
      const day = this.options.startDay;
      this.s = {
        day, step: 0, season: seasonOf(day),
        temperature: baselineTemperature(day), rainfall: baselineRainfall(day),
        weather: { temp: 0, rain: 0 }, climate: { temp: 0, rain: 0 },
        habitats: record(LAND, freshHabitat),
        events: [], eventLog: [],
        eventCooldownUntil: record(ALL_EVENT_KINDS, () => day + 10),
        nextEventId: 1,
        points: this.options.interventionPoints,
        interventions: [],
        interventionCooldownUntil: record(Object.keys(INTERVENTIONS) as InterventionKind[], () => -Infinity),
        burning: {},
        bias: { temp: 0, rain: 0 },
      };
      this.updateClimate();
      // settle habitats into the season so the first frame is not out of season
      for (let i = 0; i < 30 * 4; i++) this.updateHabitats(0.25);
      for (const h of LAND) for (const k of this.grid.cellsOf[h]) this.grid.food[k] = this.s.habitats[h].foodCapacity;
    }
    this.refreshMeanFood();
  }

  // ------------------------------------------------------------------ contract

  step(dtDays: number, rng: Rng): EnvEvent[] {
    const s = this.s;
    const dt = dtDays > 0 ? dtDays : STEP_DAYS;
    s.day += dt;
    s.step++;
    const season = seasonOf(s.day);
    if (season !== s.season) {
      s.season = season;
      this.notices.push({ type: 'seasonChanged', day: s.day, season });
    }

    if (this.options.weatherNoise) {
      s.weather.temp = ouStep(s.weather.temp, dt, CLIMATE.weatherTau, CLIMATE.weatherTempSigma, gaussian(rng));
      s.weather.rain = ouStep(s.weather.rain, dt, CLIMATE.weatherTau, CLIMATE.weatherRainSigma, gaussian(rng));
      s.climate.temp = ouStep(s.climate.temp, dt, CLIMATE.climateTau, CLIMATE.climateTempSigma, gaussian(rng));
      s.climate.rain = ouStep(s.climate.rain, dt, CLIMATE.climateTau, CLIMATE.climateRainSigma, gaussian(rng));
    }

    this.endExpired();
    const started: ActiveEvent[] = [];
    if (this.options.randomEvents) {
      for (const kind of ALL_EVENT_KINDS) {
        const u = rng.next();
        const rate = this.eventRate(kind);
        if (rate > 0 && u < 1 - Math.exp(-rate * dt)) {
          const e = this.startEvent(kind, rng);
          if (e) started.push(e);
        }
      }
    }

    this.updateClimate();
    this.updateHabitats(dt);
    this.regrowFood(dt);
    this.updateInterventions(dt);
    return started;
  }

  snapshot(): EnvironmentSnapshot {
    const s = this.s;
    const habitats = record(LAND, h => {
      const hs = s.habitats[h];
      return {
        vegetation: hs.vegetation * (1 - (1 - EVENT_EFFECTS.fireVegetationLeft) * hs.burnScar),
        food: this.meanFood[h],
        groundColour: lerp(hs.groundColour, 0.92, 0.9 * hs.burnScar),
        moisture: hs.moisture,
      };
    });
    return {
      day: s.day,
      season: s.season,
      temperature: s.temperature,
      rainfall: clamp01(s.rainfall / CLIMATE.fullRain),
      raining: s.rainfall > CLIMATE.visibleRain,
      habitats,
      activeEvents: s.events.map(e => ({ ...e, habitats: [...e.habitats] })),
      interventionPoints: s.points,
    };
  }

  /**
   * Local conditions at (x, y). Returns the contract's HabitatConditions plus
   * the extras selection uses (complexity, flood, burning, season), so the
   * result can go straight into environmentFitness or computeModifiers.
   */
  conditionsAt(x: number, y: number): FitnessContext {
    const g = this.grid;
    const k = cellIndex(g, x, y);
    const habitat = this.habitatAt(x, y, k);
    const season = this.s.season;
    if (habitat === 'sea') {
      return { habitat, temperature: this.s.temperature, vegetation: 0, food: 0, shelter: 0, exposure: 1, groundColour: 0.5, moisture: 1, complexity: 0, flood: 0, burning: false, season };
    }
    const hs = this.s.habitats[habitat];
    const p = HABITATS[habitat];
    const inCell = g.habitat[k] !== NO_HABITAT;
    const scar = inCell ? g.scar[k] : 0;
    const vegetation = hs.vegetation * (1 - (1 - EVENT_EFFECTS.fireVegetationLeft) * scar);
    return {
      habitat,
      temperature: hs.temperature,
      vegetation,
      food: inCell ? g.food[k] : 0,
      shelter: clamp01((inCell ? g.shelter[k] : p.shelter) * (0.6 + 0.4 * vegetation / Math.max(0.01, p.maxVegetation)) + this.shelterBonus(habitat)),
      exposure: p.exposure,
      groundColour: lerp(hs.groundColour, 0.92, 0.9 * scar),
      moisture: hs.moisture,
      complexity: p.complexity,
      flood: hs.flood,
      burning: this.isBurning(k),
      season,
      birdPressure: this.birdPressure(habitat),
    };
  }

  consumeFood(x: number, y: number, amount: number): number {
    const g = this.grid;
    const k = cellIndex(g, x, y);
    if (g.habitat[k] === NO_HABITAT || amount <= 0) return 0;
    const eaten = Math.min(g.food[k], amount);
    g.food[k] -= eaten;
    return eaten;
  }

  findFood(x: number, y: number, radius: number, minFood: number): Vec2 | null {
    const g = this.grid;
    const r = Math.ceil(radius / g.cell);
    const ci = Math.floor(x / g.cell), cj = Math.floor(y / g.cell);
    let best = -1, bestD = radius * radius;
    for (let j = Math.max(0, cj - r); j <= Math.min(g.h - 1, cj + r); j++) {
      for (let i = Math.max(0, ci - r); i <= Math.min(g.w - 1, ci + r); i++) {
        const k = j * g.w + i;
        if (g.habitat[k] === NO_HABITAT || g.food[k] < minFood) continue;
        const dx = g.px[k] - x, dy = g.py[k] - y, d = dx * dx + dy * dy;
        if (d <= bestD) { bestD = d; best = k; }
      }
    }
    return best < 0 ? null : { x: g.px[best], y: g.py[best] };
  }

  /**
   * Debug commands from SimCommand. addFood drops food for free (testing only;
   * the game UI should use applyIntervention so it costs points). setWeather is
   * ignored: the player cannot switch rain on and off directly.
   */
  applyCommand(c: SimCommand): boolean {
    if (c.kind !== 'addFood') return false;
    const g = this.grid;
    const r2 = c.r * c.r;
    const rc = Math.ceil(c.r / g.cell);
    const ci = Math.floor(c.x / g.cell), cj = Math.floor(c.y / g.cell);
    for (let j = Math.max(0, cj - rc); j <= Math.min(g.h - 1, cj + rc); j++)
      for (let i = Math.max(0, ci - rc); i <= Math.min(g.w - 1, ci + rc); i++) {
        const k = j * g.w + i;
        if (g.habitat[k] === NO_HABITAT) continue;
        if ((g.px[k] - c.x) ** 2 + (g.py[k] - c.y) ** 2 > r2) continue;
        g.food[k] = Math.min(this.options.foodScale, g.food[k] + c.amount);
      }
    this.refreshMeanFood();
    return true;
  }

  toJSON(): SavedEnvironment {
    return {
      version: 1,
      options: { ...this.options },
      state: structuredClone(this.s),
      food: Array.from(this.grid.food),
      scar: Array.from(this.grid.scar),
    };
  }

  // ------------------------------------------------------------------ selection

  /** Same as conditionsAt; named for readability at call sites about selection. */
  fitnessContextAt(x: number, y: number): FitnessContext {
    return this.conditionsAt(x, y);
  }

  /** Typical context for a habitat as a whole (no local trees, rocks or scars). */
  fitnessContextIn(habitat: LandHabitat): FitnessContext {
    const hs = this.s.habitats[habitat];
    const p = HABITATS[habitat];
    return {
      habitat,
      temperature: hs.temperature,
      groundColour: lerp(hs.groundColour, 0.92, 0.9 * hs.burnScar),
      exposure: p.exposure,
      shelter: clamp01(p.shelter * (0.6 + 0.4 * hs.vegetation / Math.max(0.01, p.maxVegetation)) + this.shelterBonus(habitat)),
      vegetation: hs.vegetation * (1 - (1 - EVENT_EFFECTS.fireVegetationLeft) * hs.burnScar),
      food: this.meanFood[habitat],
      complexity: p.complexity,
      moisture: hs.moisture,
      flood: hs.flood,
      burning: false,
      season: this.s.season,
      birdPressure: this.birdPressure(habitat),
    };
  }

  /** Per-cause hazards and multipliers for a phenotype standing at (x, y). */
  modifiersAt(x: number, y: number, phenotype: TraitView): FitnessModifiers {
    return computeModifiers(phenotype, this.fitnessContextAt(x, y));
  }

  /** The same for a habitat as a whole, for charts and the habitat card. */
  modifiersIn(habitat: LandHabitat, phenotype: TraitView): FitnessModifiers {
    return computeModifiers(phenotype, this.fitnessContextIn(habitat));
  }

  // ------------------------------------------------------------------ interventions

  /** What the player can do right now, with costs and whether it is affordable. */
  interventionOptions(): { kind: InterventionKind; cost: number; tier: string; label: string; description: string; targetsHabitat: boolean; available: boolean; cooldownDaysLeft: number }[] {
    return this.allowedKinds().map(kind => {
      const spec = INTERVENTIONS[kind];
      const cooldownDaysLeft = Math.max(0, this.s.interventionCooldownUntil[kind] - this.s.day);
      return {
        kind, cost: spec.cost, tier: spec.tier, label: spec.label, description: spec.description,
        targetsHabitat: spec.targetsHabitat,
        available: cooldownDaysLeft === 0 && this.s.points >= spec.cost,
        cooldownDaysLeft,
      };
    });
  }

  applyIntervention(cmd: InterventionCommand): InterventionResult {
    const s = this.s;
    const spec = INTERVENTIONS[cmd.kind];
    const fail = (reason: InterventionResult['reason']): InterventionResult => ({ ok: false, cost: spec.cost, reason, pointsLeft: s.points });
    if (!this.allowedKinds().includes(cmd.kind)) return fail('notAllowed');
    if (spec.targetsHabitat && !cmd.habitat) return fail('needsHabitat');
    if (s.day < s.interventionCooldownUntil[cmd.kind]) return fail('onCooldown');
    if (s.points < spec.cost) return fail('notEnoughPoints');

    s.points -= spec.cost;
    s.interventionCooldownUntil[cmd.kind] = s.day + spec.cooldownDays;
    const habitat = spec.targetsHabitat ? cmd.habitat! : null;
    // a stressor undoes its helpful opposite in that habitat, and the other way round
    const undo = OPPOSITE[cmd.kind];
    if (undo) s.interventions = s.interventions.filter(i => !(i.kind === undo && i.habitat === habitat));
    const active: ActiveIntervention = { kind: cmd.kind, habitat, startDay: s.day, endDay: s.day + spec.durationDays };
    s.interventions.push(active);

    if (cmd.kind === 'supplementFood' && habitat) {
      const cells = this.grid.cellsOf[habitat];
      for (const k of cells) this.grid.food[k] = Math.min(this.options.foodScale, this.grid.food[k] + INTERVENTION_EFFECTS.foodDrop * this.options.foodScale);
      this.refreshMeanFood();
    } else if (cmd.kind === 'restoreVegetation' && habitat) {
      const hs = s.habitats[habitat];
      hs.vegetation = Math.min(HABITATS[habitat].maxVegetation, hs.vegetation + INTERVENTION_EFFECTS.replantInstant);
    } else if (cmd.kind === 'graze' && habitat) {
      const hs = s.habitats[habitat], max = HABITATS[habitat].maxVegetation;
      hs.vegetation = Math.max(0.06 * max, hs.vegetation - INTERVENTION_EFFECTS.grazeInstant * max);
    } else if (cmd.kind === 'cullInsects' && habitat) {
      for (const k of this.grid.cellsOf[habitat]) this.grid.food[k] *= INTERVENTION_EFFECTS.cullFoodLeft;
      this.refreshMeanFood();
    }
    this.notices.push({ type: 'interventionApplied', day: s.day, intervention: { ...active }, cost: spec.cost });
    return { ok: true, cost: spec.cost, pointsLeft: s.points };
  }

  // ------------------------------------------------------------------ events

  /**
   * Start an event now (campaign scripts, tutorial, tests). Ignores rates and
   * cooldowns but not exclusivity: returns null if a clashing event is running.
   */
  triggerEvent(kind: EnvEventKind | 'foodChange', rng: Rng, opts: { severity?: number; habitat?: LandHabitat; durationDays?: number } = {}): ActiveEvent | null {
    const ik = kind === 'foodBoom' || kind === 'foodCrash' ? 'foodChange' : internalKind(kind as EnvEventKind);
    const direction = kind === 'foodBoom' ? 'boom' : kind === 'foodCrash' ? 'crash' : undefined;
    return this.startEvent(ik, rng, { ...opts, direction });
  }

  /** Journal notices since the last call (events, seasons, interventions). */
  drainNotices(): EnvNotice[] {
    const out = this.notices;
    this.notices = [];
    return out;
  }

  // ------------------------------------------------------------------ sandbox

  /** Sandbox only: shift the island's temperature (deg C) and rainfall (fraction). Clamped to CLIMATE_BIAS_LIMITS. */
  setClimateBias(b: Partial<ClimateBias>): ClimateBias {
    const cur = this.climateBias;
    const L = CLIMATE_BIAS_LIMITS;
    this.s.bias = {
      temp: clamp(b.temp ?? cur.temp, L.temp[0], L.temp[1]),
      rain: clamp(b.rain ?? cur.rain, L.rain[0], L.rain[1]),
    };
    this.updateClimate();
    return { ...this.s.bias };
  }

  get climateBias(): ClimateBias { return this.s.bias ?? { temp: 0, rain: 0 }; }

  /** Whether the harsh actions are offered in this run. */
  get stressorsAllowed(): boolean { return this.options.stressors !== false; }

  /** Sandbox only: set the intervention points directly (clamped to 0..max). */
  setInterventionPoints(n: number): void {
    this.s.points = clamp(n, 0, POINTS.max);
  }

  // ------------------------------------------------------------------ reads for UI and tests

  get day(): number { return this.s.day; }
  get season(): Season { return this.s.season; }
  get interventionPoints(): number { return this.s.points; }
  get activeEvents(): readonly ActiveEvent[] { return this.s.events; }
  get eventLog(): readonly ActiveEvent[] { return this.s.eventLog; }
  get activeInterventions(): readonly ActiveIntervention[] { return this.s.interventions; }
  /** Island rainfall in mm per day. */
  get rainfallMm(): number { return this.s.rainfall; }
  get temperature(): number { return this.s.temperature; }
  get weatherAnomaly(): { temp: number; rain: number } { return { ...this.s.weather }; }
  get climateDrift(): { temp: number; rain: number } { return { ...this.s.climate }; }

  habitatReport(h: LandHabitat): HabitatReport {
    return {
      ...this.s.habitats[h], id: h, name: HABITATS[h].name, meanFood: this.meanFood[h],
      shelterBonus: this.shelterBonus(h), irrigated: this.hasIntervention('irrigate', h),
      drained: this.hasIntervention('drain', h), birdPressure: this.birdPressure(h),
    };
  }

  habitatReports(): HabitatReport[] {
    return MAIN_HABITATS.map(h => this.habitatReport(h));
  }

  // ------------------------------------------------------------------ internals

  /** Habitat from the fine island raster, so borders match what is painted. */
  private habitatAt(x: number, y: number, k: number): HabitatId {
    const h = this.island.habitatAt(x, y);
    if (h !== 'sea') return h;
    // just off the painted coast but inside a land food cell: use the cell's habitat
    const li = this.grid.habitat[k];
    return li !== NO_HABITAT && this.island.isWalkable(x, y) ? LAND[li] : 'sea';
  }

  private burningCells: Set<number> | null = null;

  private isBurning(k: number): boolean {
    if (!this.burningCells) {
      this.burningCells = new Set();
      for (const id of Object.keys(this.s.burning)) for (const c of this.s.burning[Number(id)]) this.burningCells.add(c);
    }
    return this.burningCells.has(k);
  }

  private hasIntervention(kind: InterventionKind, habitat: LandHabitat | null): boolean {
    return this.s.interventions.some(i => i.kind === kind && (habitat === null || i.habitat === habitat || i.habitat === null));
  }

  /** Net change in shelter from player actions: logs and stones add, clearing takes away. */
  private shelterBonus(h: LandHabitat): number {
    return (this.hasIntervention('buildShelter', h) ? INTERVENTION_EFFECTS.shelterBonus : 0)
      - (this.hasIntervention('clearCover', h) ? INTERVENTION_EFFECTS.clearCoverLoss : 0);
  }

  private birdPressure(h: LandHabitat): number {
    return this.hasIntervention('hawkPerches', h) ? INTERVENTION_EFFECTS.perchPredation : 1;
  }

  private allowedKinds(): InterventionKind[] {
    const all = Object.keys(INTERVENTIONS) as InterventionKind[];
    return this.stressorsAllowed ? all : all.filter(k => INTERVENTIONS[k].effect === 'help');
  }

  private eventActive(kind: InternalEventKind): boolean {
    return this.s.events.some(e => internalKind(e.kind) === kind);
  }

  private eventRate(kind: InternalEventKind): number {
    const s = this.s;
    if (s.day < s.eventCooldownUntil[kind] || this.eventActive(kind)) return 0;
    const clash = EXCLUSIVE[kind];
    if (clash && this.eventActive(clash)) return 0;
    const spec = EVENTS[kind];
    let rate = spec.baseRate * spec.seasonFactor[s.season];
    // A drier or hotter island (drift or the sandbox dial) brings more of the matching extremes.
    const bias = this.climateBias;
    const wet = s.climate.rain + bias.rain * 0.5, warm = s.climate.temp + bias.temp;
    if (kind === 'drought') rate *= 1 + 4 * Math.max(0, -wet);
    if (kind === 'heavyRain') rate *= 1 + 4 * Math.max(0, wet);
    if (kind === 'heatwave') rate *= 1 + 0.5 * Math.max(0, warm);
    if (kind === 'coldSnap') rate *= 1 + 0.5 * Math.max(0, -warm);
    if (kind === 'wildfire') {
      const g = s.habitats.grassland;
      const dryness = 1 - smoothstep(0.1, 0.4, g.moisture);
      const heat = smoothstep(18, 32, g.temperature);
      rate *= dryness * dryness * heat * (g.vegetation / HABITATS.grassland.maxVegetation);
      if (this.hasIntervention('firebreak', null)) rate *= INTERVENTION_EFFECTS.firebreakRateMultiplier;
    }
    return rate;
  }

  private startEvent(kind: InternalEventKind, rng: Rng, opts: { severity?: number; habitat?: LandHabitat; durationDays?: number; direction?: 'boom' | 'crash' } = {}): ActiveEvent | null {
    const s = this.s;
    const clash = EXCLUSIVE[kind];
    if (this.eventActive(kind) || (clash && this.eventActive(clash))) return null;
    const spec = EVENTS[kind];
    const severity = opts.severity ?? 0.15 + 0.85 * rng.next();
    const duration = opts.durationDays ?? lerp(spec.durationDays[0], spec.durationDays[1], rng.next());
    let contractKind: EnvEventKind = kind === 'foodChange' ? 'foodBoom' : kind;
    let habitats: LandHabitat[] = [...LAND];
    let area: EnvEvent['area'];

    if (kind === 'foodChange') {
      const h = opts.habitat ?? MAIN_HABITATS[Math.floor(rng.next() * MAIN_HABITATS.length)];
      const dir = opts.direction ?? (rng.next() < 0.5 ? 'boom' : 'crash');
      contractKind = dir === 'boom' ? 'foodBoom' : 'foodCrash';
      habitats = [h];
    }

    const e: ActiveEvent = {
      id: s.nextEventId++, kind: contractKind, startDay: s.day, endDay: s.day + duration,
      severity: clamp01(severity), habitats, lasting: spec.lasting,
    };

    if (kind === 'wildfire') {
      const burnt = this.igniteFire(e, rng, opts.habitat);
      if (!burnt) { s.nextEventId--; return null; }
      area = burnt.area;
      e.area = area;
      e.habitats = burnt.habitats;
      s.burning[e.id] = burnt.cells;
      this.burningCells = null;
    }
    if (kind === 'foodChange') {
      const k = strength(e);
      const hs = s.habitats[e.habitats[0]];
      hs.foodMultiplier = e.kind === 'foodBoom'
        ? 1 + (EVENT_EFFECTS.boomMultiplier - 1) * k
        : 1 - (1 - EVENT_EFFECTS.crashMultiplier) * k;
    }

    s.events.push(e);
    s.eventCooldownUntil[kind] = e.endDay + spec.cooldownDays;
    this.notices.push({ type: 'eventStarted', day: s.day, event: { ...e }, ...startText(e) });
    return e;
  }

  private igniteFire(e: ActiveEvent, rng: Rng, preferred?: LandHabitat): { cells: number[]; habitats: LandHabitat[]; area: { x: number; y: number; r: number } } | null {
    const g = this.grid;
    const origin = g.cellsOf[preferred ?? 'grassland'];
    if (origin.length === 0) return null;
    const start = origin[Math.floor(rng.next() * origin.length)];
    const cx = g.px[start], cy = g.py[start];
    const r = lerp(EVENT_EFFECTS.fireRadius[0], EVENT_EFFECTS.fireRadius[1], e.severity);
    const spread = this.hasIntervention('firebreak', null) ? INTERVENTION_EFFECTS.firebreakSpreadMultiplier : 1;
    const cells: number[] = [];
    const touched = new Set<LandHabitat>();
    const rc = Math.ceil(r / g.cell);
    const ci = Math.floor(cx / g.cell), cj = Math.floor(cy / g.cell);
    for (let j = Math.max(0, cj - rc); j <= Math.min(g.h - 1, cj + rc); j++) {
      for (let i = Math.max(0, ci - rc); i <= Math.min(g.w - 1, ci + rc); i++) {
        const k = j * g.w + i;
        if (g.habitat[k] === NO_HABITAT) continue;
        const d = Math.hypot(g.px[k] - cx, g.py[k] - cy);
        if (d > r) continue;
        const h = LAND[g.habitat[k]];
        const dryness = 1 - smoothstep(0.15, 0.55, this.s.habitats[h].moisture);
        let p = HABITATS[h].flammability * (0.35 + 0.65 * dryness) * (1 - 0.5 * d / r);
        if (h === 'woodland') p *= EVENT_EFFECTS.fireSpreadToWoodland;
        if (k !== start) p *= spread;
        if (k === start || rng.next() < p * 2) {
          cells.push(k);
          touched.add(h);
          g.scar[k] = 1;
          g.food[k] = 0;
        }
      }
    }
    if (cells.length === 0) return null;
    this.refreshScar();
    this.refreshMeanFood();
    return { cells, habitats: LAND.filter(h => touched.has(h)), area: { x: cx, y: cy, r } };
  }

  private endExpired(): void {
    const s = this.s;
    const still: ActiveEvent[] = [];
    for (const e of s.events) {
      if (s.day < e.endDay) { still.push(e); continue; }
      if (e.kind === 'drought') for (const h of e.habitats) s.habitats[h].parchedDays = EVENT_EFFECTS.droughtAftermathDays;
      if (e.kind === 'foodBoom' || e.kind === 'foodCrash') for (const h of e.habitats) s.habitats[h].foodMultiplier = 1;
      if (e.kind === 'wildfire') { delete s.burning[e.id]; this.burningCells = null; }
      s.eventLog.push(e);
      if (s.eventLog.length > EVENT_LOG_LIMIT) s.eventLog.shift();
      this.notices.push({ type: 'eventEnded', day: s.day, event: { ...e }, ...endText(e) });
    }
    s.events = still;
  }

  /** Island temperature and rainfall from season, weather, drift, events and cloud seeding. */
  private updateClimate(): void {
    const s = this.s;
    const bias = this.climateBias;
    let temp = baselineTemperature(s.day) + s.weather.temp + s.climate.temp + bias.temp;
    let rain = baselineRainfall(s.day) * Math.max(0, 1 + s.weather.rain + s.climate.rain) * (1 + bias.rain);
    for (const e of s.events) {
      const k = strength(e);
      if (e.kind === 'drought') { rain *= Math.pow(EVENT_EFFECTS.droughtRainMultiplier, k); temp += EVENT_EFFECTS.droughtTemp * k; }
      if (e.kind === 'heavyRain') { rain *= 1 + (EVENT_EFFECTS.heavyRainMultiplier - 1) * k; temp += EVENT_EFFECTS.heavyRainTemp * k; }
      if (e.kind === 'coldSnap') temp += EVENT_EFFECTS.coldSnapTemp * k;
      if (e.kind === 'heatwave') temp += EVENT_EFFECTS.heatwaveTemp * k;
    }
    if (this.hasIntervention('seedClouds', null)) {
      // Seeding needs clouds: half as effective during a drought.
      rain += INTERVENTION_EFFECTS.seedCloudsRain * (this.eventActive('drought') ? 0.5 : 1);
    }
    s.temperature = temp;
    s.rainfall = Math.max(0, rain);
  }

  private updateHabitats(dt: number): void {
    const s = this.s;
    const mean = CLIMATE.meanTemp;
    for (const h of LAND) {
      const p = HABITATS[h];
      const hs = s.habitats[h];
      hs.temperature = s.temperature + p.tempOffset + p.tempAmplitude * (s.temperature - mean);

      // moisture
      const parched = hs.parchedDays > 0 ? 0.5 : 1;
      const drained = this.hasIntervention('drain', h);
      const soak = drained ? INTERVENTION_EFFECTS.drainInfiltration : 1;
      const inflow = ECOLOGY.moistureInflow * (s.rainfall / 4) * p.infiltration * parched * soak * (1 - hs.moisture);
      const demand = clamp((hs.temperature - 2) / 18, 0.1, 2);
      const outflow = ECOLOGY.moistureOutflow * demand * p.evaporation * hs.moisture;
      hs.moisture = clamp01(hs.moisture + (inflow - outflow) * dt);
      let floor = p.moistureFloor;
      if (this.hasIntervention('irrigate', h)) floor = Math.max(floor, INTERVENTION_EFFECTS.irrigateMoistureFloor);
      if (drained) {
        // dammed: no stream-fed floor, and the ground dries towards the cap whatever the rain does
        const cap = INTERVENTION_EFFECTS.drainMoistureCap;
        if (hs.moisture > cap) hs.moisture -= (hs.moisture - cap) * Math.min(1, INTERVENTION_EFFECTS.drainRate * dt);
      } else if (hs.moisture < floor) hs.moisture = Math.min(floor, hs.moisture + 2 * dt);
      hs.parchedDays = Math.max(0, hs.parchedDays - dt);

      // floods: heavy rain fills low ground; it drains over days
      const lowGround = h === 'wetland' ? 1 : h === 'grassland' ? 0.4 : h === 'beach' ? 0.3 : 0.1;
      const surplus = Math.max(0, s.rainfall - 9) / 10;
      hs.flood = clamp01(hs.flood + (surplus * 0.6 * lowGround - ECOLOGY.floodDrainPerDay * hs.flood) * dt);

      // vegetation follows a target set by moisture and temperature
      const suit = smoothstep(0.08, 0.45, hs.moisture) * smoothstep(2, 12, hs.temperature) * (1 - smoothstep(33, 42, hs.temperature));
      const grazing = this.hasIntervention('graze', h);
      const grazed = grazing ? INTERVENTION_EFFECTS.grazeTarget : 1;
      const target = p.maxVegetation * Math.max(0.06, suit * grazed) * (1 - 0.5 * hs.flood * (h === 'wetland' ? 0 : 1));
      const replant = this.hasIntervention('restoreVegetation', h) ? INTERVENTION_EFFECTS.replantGrowthMultiplier : 1;
      const rate = target > hs.vegetation ? ECOLOGY.vegGrowthRate * replant : grazing ? INTERVENTION_EFFECTS.grazeDeclineRate : ECOLOGY.vegDeclineRate;
      hs.vegetation = clamp(hs.vegetation + rate * (target - hs.vegetation) * dt, 0, p.maxVegetation);

      // ground colour: green when lush and damp, straw when dry, substrate when bare
      const rel = hs.vegetation / p.maxVegetation;
      const cover = hs.vegetation;
      const green = smoothstep(0.12, 0.4, hs.moisture);
      hs.groundColour = clamp01(cover * (green * 0.08 + (1 - green) * 0.74) + (1 - cover) * p.substrateTone);

      // food the habitat can support and how fast it comes back
      const warmth = 0.3 + 0.7 * smoothstep(4, 16, hs.temperature);
      const boost = (this.hasIntervention('supplementFood', h) ? 1 + INTERVENTION_EFFECTS.foodCapacityBoost : 1)
        * (this.hasIntervention('cullInsects', h) ? INTERVENTION_EFFECTS.cullCapacity : 1);
      hs.foodCapacity = Math.min(1, p.baseFood * (0.25 + 0.75 * rel) * warmth * hs.foodMultiplier * boost) * this.options.foodScale;
      hs.foodRegrowth = ECOLOGY.foodRegrowthBase * (0.3 + 0.7 * rel) * (0.3 + 0.7 * smoothstep(0.05, 0.3, hs.moisture));
    }
  }

  private regrowFood(dt: number): void {
    const g = this.grid;
    const s = this.s;
    let scarChanged = false;
    for (const h of LAND) {
      const hs = s.habitats[h];
      const fade = ECOLOGY.burnScarFadePerDay * (this.hasIntervention('restoreVegetation', h) ? INTERVENTION_EFFECTS.replantGrowthMultiplier : 1) * dt;
      const cells = g.cellsOf[h];
      let sum = 0;
      for (let n = 0; n < cells.length; n++) {
        const k = cells[n];
        let scar = g.scar[k];
        if (scar > 0) {
          scar = Math.max(0, scar - fade);
          g.scar[k] = scar;
          scarChanged = true;
        }
        const cap = hs.foodCapacity * (1 - (1 - EVENT_EFFECTS.fireVegetationLeft) * scar);
        const f = g.food[k];
        // below capacity: regrow; above (left-over scattered food, a crash): spoil slowly
        g.food[k] = f < cap ? f + (cap - f) * Math.min(1, hs.foodRegrowth * dt) : f - (f - cap) * Math.min(1, 0.1 * dt);
        sum += g.food[k];
      }
      this.meanFood[h] = cells.length ? sum / cells.length : 0;
    }
    if (scarChanged) this.refreshScar();
  }

  private updateInterventions(dt: number): void {
    const s = this.s;
    s.points = Math.min(POINTS.max, s.points + POINTS.regenPerDay * dt);
    s.interventions = s.interventions.filter(i => s.day < i.endDay);
  }

  private refreshScar(): void {
    for (const h of LAND) {
      const cells = this.grid.cellsOf[h];
      let sum = 0;
      for (let n = 0; n < cells.length; n++) sum += this.grid.scar[cells[n]];
      this.s.habitats[h].burnScar = cells.length ? sum / cells.length : 0;
    }
  }

  private refreshMeanFood(): void {
    for (const h of LAND) {
      const cells = this.grid.cellsOf[h];
      let sum = 0;
      for (let n = 0; n < cells.length; n++) sum += this.grid.food[cells[n]];
      this.meanFood[h] = cells.length ? sum / cells.length : 0;
    }
  }
}

/** Factory used by the simulation. */
export function createEnvironment(options: EnvironmentOptions = {}): IslandEnvironment {
  return new IslandEnvironment(options);
}

/** Restore from IslandEnvironment.toJSON(). */
export function restoreEnvironment(saved: SavedEnvironment): IslandEnvironment {
  return new IslandEnvironment({}, saved);
}
