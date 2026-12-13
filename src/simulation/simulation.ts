/**
 * The headless simulation: organisms, behaviour, life cycle and statistics on a fixed timestep.
 * No DOM, no Math.random, no wall-clock time. Same seed and commands give the same result.
 */
import { neutralFitness, deathProbability, type FitnessModel } from '../genetics';
import { SimRng, angleDiff, clamp } from '../core/rng';
import { BREEDING, LIFE, PHYSIOLOGY, baseHazard, isMature, metabolicCost, stageForAge, walkSpeed } from '../organisms/lifecycle';
import { getIsland } from '../world/island';
import { StubEnvironment } from './envStub';
import { dominantFrequencies, inherit, phenotypeOf, randomFounder } from './geneticsAdapter';
import type {
  CatastropheCause, DailyStats, DeathCause, EnvironmentModel, Genotype, HabitatConditions, Organism, Season, Sex, SimCommand, SimConfig, SimEvent, SimSnapshot, Vec2,
} from './types';
import { DAYS_PER_SEASON, TICKS_PER_DAY } from './types';

export const DEFAULT_CONFIG: SimConfig = { seed: 20261212, founders: 40, mutationRate: 0.001, softCap: 170 };
const DT = 1 / TICKS_PER_DAY;
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export interface SimulationOptions {
  env?: EnvironmentModel;
  /** Selection model. Neutral (no selection) in Phase 2; environment-driven later. */
  fitness?: ExplainedFitness;
  /** Resume from Simulation.toJSON() instead of seeding founders. */
  saved?: SavedSimulation;
}

/** Everything the simulation needs to carry on exactly where it stopped. JSON-safe. */
export interface SavedSimulation {
  config: SimConfig;
  rngState: number;
  tick: number;
  nextId: number;
  extinct: boolean;
  eventCount: number;
  birthsToday: number;
  deathsToday: number;
  rainingNow: boolean;
  commands: SimCommand[];
  /** Living organisms, in update order. */
  organisms: Organism[];
  /** Dead organisms still referenced by the living (parents, mates, fathers of unlaid eggs). */
  kin: Organism[];
  stats: DailyStats[];
  events: SimEvent[];
}

/**
 * A fitness model that can also name what killed a skink. `attribute` gets the
 * uniform draw that decided the death (rescaled to [0, 1)) so naming a cause
 * never uses up random numbers or changes a run. Null means a background death.
 */
export interface ExplainedFitness extends FitnessModel<HabitatConditions> {
  attribute?(p: Organism['phenotype'], cond: HabitatConditions, u: number): { cause: DeathCause; note?: string } | null;
}

export class Simulation {
  readonly config: SimConfig;
  readonly rng: SimRng;
  readonly env: EnvironmentModel;
  fitness: ExplainedFitness;
  tick = 0;
  /** Living organisms, including eggs. */
  organisms: Organism[] = [];
  /** Every organism ever, by id (for parents and family trees). */
  readonly registry = new Map<number, Organism>();
  readonly stats: DailyStats[] = [];
  readonly events: SimEvent[] = [];
  /** Total events ever emitted; events[] keeps the latest 500. */
  eventCount = 0;
  extinct = false;
  private nextId = 1;
  private commands: SimCommand[] = [];
  private birthsToday = 0;
  private rainingNow = false;
  private deathsToday = 0;

  constructor(config: Partial<SimConfig> = {}, opts: SimulationOptions = {}) {
    this.config = { ...DEFAULT_CONFIG, ...(opts.saved?.config ?? {}), ...config };
    this.rng = new SimRng(this.config.seed);
    this.env = opts.env ?? new StubEnvironment();
    this.fitness = (opts.fitness ?? neutralFitness) as ExplainedFitness;
    if (opts.saved) { this.load(opts.saved); return; }
    this.seedFounders();
    this.recordDay();
  }

  // ------------------------------------------------------------ saving

  /**
   * Snapshot for saves. Keeps the living plus the dead they still point at
   * (parents for the inspector, mates and fathers the behaviour code looks up);
   * the rest of the dead are dropped to keep saves small. They never affect the future.
   */
  toJSON(): SavedSimulation {
    const kin = new Map<number, Organism>();
    const keep = (id: number | null | undefined) => {
      const o = this.get(id);
      if (o && !o.alive && !kin.has(o.id)) kin.set(o.id, o);
    };
    for (const o of this.organisms) { keep(o.motherId); keep(o.fatherId); keep(o.gravidBy); keep(o.targetId); }
    const copy = <T>(v: T): T => structuredClone(v);
    return {
      config: copy(this.config), rngState: this.rng.getState(), tick: this.tick, nextId: this.nextId,
      extinct: this.extinct, eventCount: this.eventCount, birthsToday: this.birthsToday, deathsToday: this.deathsToday,
      rainingNow: this.rainingNow, commands: copy(this.commands),
      organisms: copy(this.organisms), kin: copy([...kin.values()]), stats: copy(this.stats), events: copy(this.events),
    };
  }

  private load(s: SavedSimulation): void {
    this.rng.setState(s.rngState);
    this.tick = s.tick; this.nextId = s.nextId; this.extinct = s.extinct; this.eventCount = s.eventCount;
    this.birthsToday = s.birthsToday; this.deathsToday = s.deathsToday; this.rainingNow = s.rainingNow;
    this.commands = structuredClone(s.commands);
    this.organisms = structuredClone(s.organisms);
    for (const o of structuredClone(s.kin)) this.registry.set(o.id, o);
    for (const o of this.organisms) this.registry.set(o.id, o);
    this.stats.push(...structuredClone(s.stats));
    this.events.push(...structuredClone(s.events));
  }

  get day(): number { return this.tick / TICKS_PER_DAY; }
  get season(): Season { return SEASONS[Math.floor(this.day / DAYS_PER_SEASON) % 4]; }
  get population(): number { let n = 0; for (const o of this.organisms) if (o.stage !== 'egg') n++; return n; }
  get(id: number | null | undefined): Organism | undefined { return id == null ? undefined : this.registry.get(id); }

  enqueue(cmd: SimCommand): void { this.commands.push(cmd); }

  snapshot(): SimSnapshot {
    return { tick: this.tick, day: this.day, organisms: this.organisms, env: this.env.snapshot(), stats: this.stats };
  }

  // ------------------------------------------------------------ setup

  private makeOrganism(o: { sex: Sex; genotype: Genotype; pos: Vec2; ageDays: number; stage: Organism['stage']; motherId: number | null; fatherId: number | null; generation: number; energy?: number }): Organism {
    const org: Organism = {
      id: this.nextId++, sex: o.sex, bornDay: this.day - (o.stage === 'egg' ? 0 : o.ageDays), motherId: o.motherId, fatherId: o.fatherId,
      genotype: o.genotype, phenotype: phenotypeOf(o.genotype), generation: o.generation,
      stage: o.stage, ageDays: o.ageDays, energy: o.energy ?? this.rng.range(0.65, 0.9), health: 1,
      pos: { ...o.pos }, home: { ...o.pos }, heading: this.rng.range(0, Math.PI * 2), speed: 0,
      habitat: getIsland().habitatAt(o.pos.x, o.pos.y), state: 'rest', stateTimer: this.rng.range(0, 1), target: null, targetId: null,
      offspringIds: [], lastBreedDay: null, gravidBy: null, alive: true,
    };
    if (org.stage !== 'egg') org.stage = stageForAge(org);
    this.registry.set(org.id, org);
    this.organisms.push(org);
    return org;
  }

  private seedFounders(): void {
    const isl = getIsland();
    for (let i = 0; i < this.config.founders; i++) {
      let p: Vec2 = { x: 800, y: 560 };
      for (let t = 0; t < 200; t++) {
        const x = this.rng.range(200, 1400), y = this.rng.range(150, 850);
        if (isl.isWalkable(x, y) && isl.habitatAt(x, y) !== 'beach') { p = { x, y }; break; }
      }
      const juvenile = this.rng.chance(0.2);
      this.makeOrganism({
        sex: i % 2 ? 'male' : 'female', genotype: randomFounder(this.rng, this.config.founderFreqs), pos: p,
        ageDays: juvenile ? this.rng.range(60, 110) : this.rng.range(125, 360), stage: 'adult', motherId: null, fatherId: null, generation: 0,
      });
    }
  }

  /**
   * A catastrophe that kills at random, regardless of traits (campaign bottleneck).
   * Keeps `survivors` hatched skinks, chosen by lottery, plus a share of eggs; returns how many died.
   * Random survival is the point: what is left is a chance sample of the gene pool.
   */
  cull(survivors: number, eggSurvival = 0.15, cause: CatastropheCause = 'cyclone'): number {
    const hatched = this.organisms.filter(o => o.alive && o.stage !== 'egg');
    // keep both sexes when possible so the island is not doomed by the lottery alone
    const order = hatched.map(o => ({ o, k: this.rng.next() })).sort((a, b) => a.k - b.k).map(x => x.o);
    const keep = new Set<Organism>();
    const firstF = order.find(o => o.sex === 'female' && isMature(o)), firstM = order.find(o => o.sex === 'male' && isMature(o));
    if (survivors >= 2 && firstF && firstM) { keep.add(firstF); keep.add(firstM); }
    for (const o of order) { if (keep.size >= survivors) break; keep.add(o); }
    let killed = 0;
    for (const o of this.organisms) {
      if (!o.alive) continue;
      if (o.stage === 'egg') { if (!this.rng.chance(eggSurvival)) this.die(o, 'event'); continue; }
      if (!keep.has(o)) { this.die(o, 'event'); killed++; }
    }
    this.organisms = this.organisms.filter(o => o.alive);
    // after the deaths, so readers see who died before they hear what happened (draws no random numbers)
    this.emit({ kind: 'catastrophe', day: this.day, cause, before: hatched.length, survivors: hatched.length - killed });
    return killed;
  }

  // ------------------------------------------------------------ main step

  step(): void {
    for (const c of this.commands.splice(0)) this.env.applyCommand?.(c);
    for (const e of this.env.step(DT, this.rng)) this.emit({ kind: 'env', day: this.day, event: e });
    if (this.tick % 5 === 0) this.rainingNow = this.env.snapshot().raining;
    const pop = this.population;
    const crowd = pop > this.config.softCap ? BREEDING.crowdingHazard * (pop / this.config.softCap - 1) : 0;
    const list = this.organisms;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (!o.alive) continue;
      if (o.stage === 'egg') this.updateEgg(o); else this.updateOrganism(o, crowd);
    }
    if (list.some(o => !o.alive)) this.organisms = list.filter(o => o.alive);
    this.tick++;
    if (this.tick % TICKS_PER_DAY === 0) this.recordDay();
    if (!this.extinct && this.organisms.length === 0) { this.extinct = true; this.emit({ kind: 'extinction', day: this.day }); }
  }

  private emit(e: SimEvent): void {
    this.events.push(e); this.eventCount++;
    if (this.events.length > 500) this.events.splice(0, this.events.length - 500);
  }

  private recordDay(): void {
    const living = this.organisms.filter(o => o.stage !== 'egg');
    this.stats.push({
      day: Math.round(this.day), population: living.length, births: this.birthsToday, deaths: this.deathsToday,
      alleleFreq: dominantFrequencies(living.map(o => o.genotype)),
    });
    this.birthsToday = 0; this.deathsToday = 0;
  }

  private die(o: Organism, cause: DeathCause, note?: string): void {
    o.alive = false; o.deathDay = this.day; o.deathCause = cause; o.speed = 0;
    if (note) o.deathNote = note;
    if (o.stage !== 'egg') this.deathsToday++;
    this.emit(note ? { kind: 'death', day: this.day, id: o.id, cause, note } : { kind: 'death', day: this.day, id: o.id, cause });
  }

  private updateEgg(o: Organism): void {
    o.ageDays += DT;
    const cond = this.env.conditionsAt(o.pos.x, o.pos.y);
    // eggs fail more in very dry or flooded ground
    const h = baseHazard(o) * (cond.moisture < 0.15 || cond.moisture > 0.95 ? PHYSIOLOGY.eggBadGroundFactor : 1);
    if (this.rng.chance(h * DT)) { this.die(o, 'eggFailed'); return; }
    if (o.ageDays >= LIFE.incubationDays) {
      o.stage = 'hatchling'; o.ageDays = 0; o.state = 'rest'; o.stateTimer = this.rng.range(0.2, 0.6);
      (o as { bornDay: number }).bornDay = this.day;
      this.birthsToday++;
      this.emit({ kind: 'birth', day: this.day, id: o.id, motherId: o.motherId ?? 0, fatherId: o.fatherId ?? 0 });
    }
  }

  private updateOrganism(o: Organism, crowd: number): void {
    o.ageDays += DT;
    o.stage = stageForAge(o);
    const cond = this.env.conditionsAt(o.pos.x, o.pos.y);
    o.habitat = cond.habitat;

    // energy and condition
    const cold = cond.temperature < 12 ? 0.75 : 1; // sluggish and thrifty in the cold
    const moving = o.speed > 1 ? 1.4 : o.state === 'bask' ? 0.75 : 1;
    o.energy -= metabolicCost(o) * cold * moving * DT;
    if (o.energy <= 0) { o.energy = 0; o.health -= (o.phenotype.size === 'large' ? PHYSIOLOGY.starveLarge : PHYSIOLOGY.starveSmall) * DT; } // bigger reserves last longer
    else if (o.energy > 0.3) o.health = Math.min(1, o.health + PHYSIOLOGY.recovery * DT);

    this.behave(o, cond);

    // mortality
    if (o.health <= 0) { this.die(o, 'starvation', o.phenotype.size === 'large' ? 'Large skinks need about 1.5 times the food.' : undefined); return; }
    if (o.ageDays > LIFE.maxAge) { this.die(o, 'oldAge'); return; }
    const hazard = baseHazard(o) + crowd + (o.health < 0.35 ? (0.35 - o.health) * 0.12 : 0);
    const p = deathProbability(hazard * DT, this.fitness.survival(o.phenotype, cond));
    const u = this.rng.next();
    if (u < p) {
      const named = this.fitness.attribute?.(o.phenotype, cond, u / p) ?? null;
      if (named) this.die(o, named.cause, named.note);
      else this.die(o, o.stage === 'elder' ? 'oldAge' : o.health < 0.35 ? 'starvation' : 'exposure', o.health < 0.35 && o.phenotype.size === 'large' ? 'Large skinks need about 1.5 times the food.' : undefined);
    }
  }

  // ------------------------------------------------------------ behaviour

  private canBreed(o: Organism): boolean {
    // isMature sets the breeding age by body size (small skinks breed younger), so a juvenile past it can breed.
    return o.alive && isMature(o) && o.stage !== 'hatchling' &&
      LIFE.breedSeasons.includes(this.season) && o.health > BREEDING.minMateHealth &&
      (o.sex === 'male' || o.lastBreedDay == null || this.day - o.lastBreedDay >= LIFE.clutchIntervalDays);
  }

  private behave(o: Organism, cond: HabitatConditions): void {
    const busy = o.state === 'court' || o.state === 'nest';
    o.stateTimer -= DT;

    // A hungry skink keeps foraging in the rain instead of starving under a tree;
    // once feeding it eats its fill before going back to shelter.
    const hungry = o.energy < 0.12 || ((o.state === 'eat' || o.state === 'seekFood') && o.energy < 0.4);

    // interrupts, highest priority first
    if (o.gravidBy != null && o.state !== 'nest' && o.lastBreedDay != null && this.day - o.lastBreedDay >= LIFE.gestationDays && o.habitat !== 'beach') {
      this.setState(o, 'nest', 0.5);
    } else if (!busy && !hungry && this.isRaining() && cond.shelter < 0.6 && o.state !== 'seekShelter' && !(o.state === 'rest' && o.target === null && o.stateTimer > 0 && cond.shelter >= 0.5)) {
      const t = this.nearestTree(o.pos, 320);
      if (t) { this.setState(o, 'seekShelter', 3); o.target = t; }
    } else if (!busy && o.energy < 0.45 && o.state !== 'seekFood' && o.state !== 'eat') {
      const f = this.env.findFood(o.pos.x, o.pos.y, o.stage === 'hatchling' ? 120 : 220, 0.12);
      this.setState(o, 'seekFood', 4);
      o.target = f ? this.jitter(f, 9) : this.randomTarget(o, 120, 260);
    } else if (o.sex === 'female' && o.gravidBy == null && (o.state === 'wander' || o.state === 'rest' || o.state === 'bask') && o.energy > BREEDING.minMateEnergy && this.canBreed(o)) {
      const m = this.findMate(o);
      if (m) { this.setState(o, 'seekMate', 4); o.targetId = m.id; }
    }

    switch (o.state) {
      case 'wander': case 'seekFood': case 'seekShelter': {
        if (!o.target) { this.chooseIdle(o, cond); break; }
        if (this.moveToward(o, o.target)) {
          if (o.state === 'seekFood') this.setState(o, 'eat', this.rng.range(1.2, 2.2));
          else if (o.state === 'seekShelter') this.setState(o, 'rest', 1.5);
          else this.chooseIdle(o, cond);
        } else if (o.stateTimer <= 0) this.chooseIdle(o, cond);
        break;
      }
      case 'seekMate': {
        const m = this.get(o.targetId);
        if (!m || !m.alive || m.state === 'court' || o.stateTimer <= 0) { this.chooseIdle(o, cond); break; }
        if (this.moveToward(o, m.pos, 7)) {
          this.setState(o, 'court', 0.5); this.setState(m, 'court', 0.5);
          o.targetId = m.id; m.targetId = o.id; m.target = null;
          m.heading = Math.atan2(o.pos.y - m.pos.y, o.pos.x - m.pos.x);
        }
        break;
      }
      case 'court': {
        o.speed = 0;
        if (o.stateTimer <= 0) {
          const partner = this.get(o.targetId);
          if (o.sex === 'female' && partner && partner.alive) {
            o.gravidBy = partner.id; o.lastBreedDay = this.day; partner.lastBreedDay = this.day; o.energy -= BREEDING.courtshipCost;
          }
          o.targetId = null; this.setState(o, 'wander', 0); o.target = this.randomTarget(o, 40, 120);
        }
        break;
      }
      case 'nest': {
        o.speed = 0;
        if (o.stateTimer <= 0) { this.layClutch(o); this.chooseIdle(o, cond); }
        break;
      }
      case 'eat': {
        o.speed *= 0.5;
        const eaten = this.env.consumeFood(o.pos.x, o.pos.y, 0.5 * DT);
        o.energy = Math.min(1, o.energy + eaten * 1.1);
        if (o.stateTimer <= 0 || o.energy > 0.97 || eaten < 0.15 * DT) this.chooseIdle(o, cond);
        break;
      }
      case 'rest': case 'bask': {
        o.speed *= 0.5;
        if (o.stateTimer <= 0) this.chooseIdle(o, cond);
        break;
      }
    }
  }

  private setState(o: Organism, s: Organism['state'], timer: number): void {
    o.state = s; o.stateTimer = timer; o.target = null; if (s !== 'seekMate' && s !== 'court') o.targetId = null;
  }

  private chooseIdle(o: Organism, cond: HabitatConditions): void {
    const isl = getIsland();
    const r = this.rng.next();
    const warm = cond.temperature > 14 && !this.isRaining();
    const onRock = isl.rocks.some(k => Math.hypot(k.x - o.pos.x, k.y - o.pos.y) < k.r + 4);
    if (warm && (onRock || o.habitat === 'uplands') && r < 0.55) this.setState(o, 'bask', this.rng.range(0.6, 1.6));
    else if (cond.food > 0.25 && o.energy < 0.85 && r < 0.6) this.setState(o, 'eat', this.rng.range(0.4, 1));
    else if (r < 0.72) this.setState(o, 'rest', this.rng.range(0.25, 1.1));
    else {
      this.setState(o, 'wander', 4);
      // basking lizards head for rocks now and then
      if (warm && this.rng.chance(0.25)) { const k = this.nearestRock(o.pos, 220); if (k) { o.target = k; return; } }
      o.target = this.randomTarget(o, 50, 190);
    }
  }

  private layClutch(o: Organism): void {
    const father = this.get(o.gravidBy);
    o.gravidBy = null;
    if (!father) return;
    const B = BREEDING;
    let clutch = B.baseClutch + (o.energy > B.wellFedEnergy ? B.wellFedBonus : 0) +
      (o.phenotype.size === 'large' ? B.largeClutchBonus : 0) - (this.population > this.config.softCap ? B.crowdedClutchPenalty : 0);
    // A mother whose body temperature let her forage more than average this season lays more (brown basks warmer,
    // large warms slowly, everyone hides in a heatwave). Fractions of an egg are settled by chance.
    if (B.activityOnClutch > 0) {
      const rel = Math.min(1.5, Math.max(0.5, this.fitness.reproduction(o.phenotype, this.env.conditionsAt(o.pos.x, o.pos.y))));
      clutch *= 1 + B.activityOnClutch * (rel - 1);
      clutch = Math.floor(clutch) + (this.rng.next() < clutch - Math.floor(clutch) ? 1 : 0);
    }
    const n = Math.round(Math.max(B.minClutch, Math.min(B.maxClutch, clutch)));
    for (let i = 0; i < n; i++) {
      const { genotype, mutations } = inherit(o.genotype, father.genotype, this.rng, this.config.mutationRate);
      const pos = this.jitter(o.pos, 4);
      if (!getIsland().isWalkable(pos.x, pos.y)) { pos.x = o.pos.x; pos.y = o.pos.y; }
      const egg = this.makeOrganism({
        sex: this.rng.chance(0.5) ? 'female' : 'male', genotype, pos, ageDays: 0, stage: 'egg',
        motherId: o.id, fatherId: father.id, generation: Math.max(o.generation, father.generation) + 1, energy: 0.7,
      });
      o.offspringIds.push(egg.id); father.offspringIds.push(egg.id);
      o.energy = Math.max(0.05, o.energy - B.eggCost);
      for (const m of mutations) this.emit({ kind: 'mutation', day: this.day, id: egg.id, locus: m.locus, from: m.from, to: m.to });
    }
  }

  /** Steer toward a point. Returns true on arrival. */
  private moveToward(o: Organism, t: Vec2, arriveDist = 5): boolean {
    const dx = t.x - o.pos.x, dy = t.y - o.pos.y, d = Math.hypot(dx, dy);
    if (d < arriveDist) { o.speed = 0; return true; }
    const want = Math.atan2(dy, dx), diff = angleDiff(want, o.heading);
    o.heading += clamp(diff, -7 * DT, 7 * DT);
    const v = walkSpeed(o) * (Math.abs(diff) > 1.2 ? 0.35 : 1) * (o.state === 'seekShelter' ? 1.3 : 1);
    o.speed += (v - o.speed) * 0.3;
    const step = Math.min(o.speed * DT, d);
    const nx = o.pos.x + Math.cos(o.heading) * step, ny = o.pos.y + Math.sin(o.heading) * step;
    if (getIsland().isWalkable(nx, ny)) { o.pos.x = nx; o.pos.y = ny; }
    else { o.heading += this.rng.range(1.5, 3); o.speed *= 0.3; if (o.state === 'wander') o.target = this.randomTarget(o, 50, 190); }
    return false;
  }

  private randomTarget(o: Organism, dMin: number, dMax: number): Vec2 {
    const isl = getIsland();
    for (let n = 0; n < 25; n++) {
      let x: number, y: number;
      if (o.stage === 'hatchling') { x = o.home.x + this.rng.range(-80, 80); y = o.home.y + this.rng.range(-60, 60); }
      else { const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(dMin, dMax); x = o.pos.x + Math.cos(a) * d; y = o.pos.y + Math.sin(a) * d; }
      if (!isl.isWalkable(x, y)) continue;
      if (n < 15 && isl.habitatAt(x, y) !== o.habitat && this.rng.chance(0.55)) continue;
      return { x, y };
    }
    return { ...o.pos };
  }

  private findMate(f: Organism): Organism | null {
    let best: Organism | null = null, bd = 260;
    for (const m of this.organisms) {
      if (m.sex !== 'male' || m.state === 'court' || !this.canBreed(m)) continue;
      const d = Math.hypot(m.pos.x - f.pos.x, m.pos.y - f.pos.y);
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }

  private nearestTree(p: Vec2, maxD: number): Vec2 | null {
    let best: Vec2 | null = null, bd = maxD;
    for (const t of getIsland().trees) { const d = Math.hypot(t.x - p.x, t.y - p.y); if (d < bd) { bd = d; best = { x: t.x + this.rng.range(-8, 8), y: t.y + this.rng.range(2, 9) }; } }
    return best;
  }
  private nearestRock(p: Vec2, maxD: number): Vec2 | null {
    let best: Vec2 | null = null, bd = maxD;
    for (const k of getIsland().rocks) { const d = Math.hypot(k.x - p.x, k.y - p.y); if (d < bd && d > 10) { bd = d; best = { x: k.x, y: k.y }; } }
    return best;
  }
  private jitter(p: Vec2, r: number): Vec2 { return { x: p.x + this.rng.range(-r, r), y: p.y + this.rng.range(-r, r) }; }
  private isRaining(): boolean { return this.rainingNow; }
}
