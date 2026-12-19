/**
 * Runs one campaign scenario alongside the simulation: applies its script on
 * the right days, tracks objectives, and decides success or failure.
 * Headless and deterministic: call observe() after simulation steps.
 */
import { populationStats } from '../genetics';
import type { IslandEnvironment } from '../environment';
import type { Simulation } from '../simulation/simulation';
import type { Organism } from '../simulation/types';
import { RunLog } from './runLog';
import type {
  CampaignStatus, CampaignView, ObjectiveStatus, ObjectiveView, PopulationReading, ScenarioActions, ScenarioContext, ScenarioDef,
} from './types';

export function readPopulation(sim: Simulation): PopulationReading {
  const gs = [];
  let gen = 0;
  for (const o of sim.organisms) if (o.alive && o.stage !== 'egg') { gs.push(o.genotype); if (o.generation > gen) gen = o.generation; }
  const s = populationStats(gs), n = gs.length || 1;
  return {
    population: gs.length, green: s.traits.colour.green / n, large: s.traits.size.large / n, long: s.traits.tail.long / n,
    diversity: s.meanExpectedHeterozygosity, variableGenes: s.polymorphicLoci, generation: gen,
  };
}

export interface CampaignNotice { title: string; text: string; pause?: boolean }

/** JSON-safe CampaignRun state for saves. The scenario itself is looked up again by id. */
export interface SavedCampaignRun {
  scenarioId: ScenarioDef['id'];
  status: CampaignStatus;
  failure: string | null;
  quizAnswer: number | null;
  flags: string[];
  marks: Record<string, PopulationReading>;
  notices: CampaignNotice[];
  latched: [string, ObjectiveStatus][];
  current: [string, ObjectiveStatus][];
  stepsRun: number;
  lastDay: number;
  pops: number[];
  reading: PopulationReading;
}

export class CampaignRun {
  status: CampaignStatus = 'briefing';
  failure: string | null = null;
  quizAnswer: number | null = null;
  readonly flags = new Set<string>();
  readonly marks: Record<string, PopulationReading> = {};
  private notices: CampaignNotice[] = [];
  private latched = new Map<string, ObjectiveStatus>();
  private current = new Map<string, ObjectiveStatus>();
  private stepsRun = 0;
  private lastDay = -1;
  /** Population at the start of each whole day. */
  private pops: number[] = [];
  private reading: PopulationReading;

  constructor(readonly def: ScenarioDef, readonly sim: Simulation, readonly env: IslandEnvironment, readonly log: RunLog) {
    this.reading = readPopulation(sim);
  }

  get day(): number { return Math.floor(this.sim.day); }
  get daysLeft(): number { return Math.max(0, this.def.durationDays - this.day); }
  get playing(): boolean { return this.status === 'playing'; }

  /** Leave the briefing and start the clock. Runs day-0 script steps. */
  begin(): void {
    if (this.status !== 'briefing') return;
    this.status = 'playing';
    this.advance();
  }

  /** Call after each simulation step. */
  observe(): void {
    if (this.status === 'briefing') return;
    if (this.sim.extinct && this.status === 'playing') {
      this.status = 'extinct';
      this.failure = `The last skink died on day ${this.day}.`;
      return;
    }
    if (this.day !== this.lastDay) this.advance();
  }

  /** A player action or discovery the objectives may care about. */
  setFlag(f: string): void {
    if (this.flags.has(f)) return;
    this.flags.add(f);
    if (this.playing) this.evaluate();
  }

  /** The player inspected a skink: hatched on the island? showing a trait neither parent shows? */
  inspected(o: Organism): void {
    if (!this.playing || o.stage === 'egg') return;
    if (o.motherId != null) this.setFlag('inspectedHatchling');
    const m = this.sim.get(o.motherId), f = this.sim.get(o.fatherId);
    if (m && f) {
      const p = o.phenotype;
      if ((['colour', 'size', 'tail'] as const).some(k => p[k] !== m.phenotype[k] && p[k] !== f.phenotype[k])) this.setFlag('hiddenTrait');
    }
  }

  /** The player opened the research notes (scenario 3 asks for it after the cyclone). */
  researchOpened(): void {
    this.setFlag('researchOpened');
    if (this.marks.after) this.setFlag('researchAfterCyclone');
  }

  /** The closing question can be answered after a win or a loss; only a win earns its leaf. */
  answerQuiz(i: number): void { if (this.quizAnswer == null && (this.status === 'won' || this.status === 'failed')) this.quizAnswer = i; }

  drainNotices(): CampaignNotice[] { const n = this.notices; this.notices = []; return n; }

  stars(): { survived: boolean; bonus: boolean; quiz: boolean | null } {
    const bonus = this.def.objectives.filter(o => o.kind === 'bonus').every(o => this.status_(o.id)?.done);
    return { survived: this.status === 'won', bonus: this.status === 'won' && bonus, quiz: this.quizAnswer == null || this.status !== 'won' ? null : this.quizAnswer === this.def.quiz.answer };
  }

  starCount(): number { const s = this.stars(); return (s.survived ? 1 : 0) + (s.bonus ? 1 : 0) + (s.quiz ? 1 : 0); }

  view(): CampaignView {
    const objectives: ObjectiveView[] = this.def.objectives.map(o => {
      const st = this.status_(o.id) ?? { done: false, progress: 0 };
      return { id: o.id, label: o.label, kind: o.kind, hint: o.hint, mode: o.mode, ...st };
    });
    return {
      scenario: this.def, status: this.status, day: Math.min(this.day, this.def.durationDays), daysLeft: this.daysLeft,
      objectives, stars: this.stars(), quizAnswer: this.quizAnswer, failure: this.failure,
    };
  }

  toJSON(): SavedCampaignRun {
    return structuredClone({
      scenarioId: this.def.id, status: this.status, failure: this.failure, quizAnswer: this.quizAnswer,
      flags: [...this.flags], marks: this.marks, notices: this.notices,
      latched: [...this.latched], current: [...this.current],
      stepsRun: this.stepsRun, lastDay: this.lastDay, pops: this.pops, reading: this.reading,
    });
  }

  /** Replace this run's progress with a saved one (same scenario, restored sim, env and log). */
  load(s: SavedCampaignRun): void {
    if (s.scenarioId !== this.def.id) throw new Error(`Saved campaign is for ${s.scenarioId}, not ${this.def.id}`);
    const c = structuredClone(s);
    this.status = c.status; this.failure = c.failure; this.quizAnswer = c.quizAnswer;
    this.flags.clear(); for (const f of c.flags) this.flags.add(f);
    for (const k of Object.keys(this.marks)) delete this.marks[k];
    Object.assign(this.marks, c.marks);
    this.notices = c.notices;
    this.latched = new Map(c.latched); this.current = new Map(c.current);
    this.stepsRun = c.stepsRun; this.lastDay = c.lastDay; this.pops = c.pops; this.reading = c.reading;
  }

  // ------------------------------------------------------------------ internals

  private status_(id: string): ObjectiveStatus | undefined { return this.latched.get(id) ?? this.current.get(id); }

  private context(): ScenarioActions {
    const self = this;
    const ctx: ScenarioActions = {
      sim: this.sim, env: this.env, log: this.log,
      get day() { return self.day; },
      get now() { return self.reading; },
      marks: this.marks, flags: this.flags,
      peakSince: d => Math.max(self.reading.population, ...self.pops.slice(Math.max(0, d))),
      lowSince: d => Math.min(self.reading.population, ...self.pops.slice(Math.max(0, d))),
      mark: name => { self.marks[name] = { ...self.reading }; },
      announce: (title, text, opts) => { self.notices.push({ title, text, ...(opts?.pause ? { pause: true } : {}) }); self.log.note(title, text); },
    };
    return ctx;
  }

  /** Once per new game-day: script, gradual change, objectives, verdict. */
  private advance(): void {
    const day = this.day;
    this.lastDay = day;
    this.reading = readPopulation(this.sim);
    while (this.pops.length <= day) this.pops.push(this.reading.population);
    const a = this.context();
    const steps = this.def.script;
    while (this.stepsRun < steps.length && steps[this.stepsRun].day <= day) {
      steps[this.stepsRun++].run(a);
      this.reading = readPopulation(this.sim);
    }
    this.def.daily?.(a);
    this.evaluate();
  }

  private evaluate(): void {
    const ctx: ScenarioContext = this.context();
    for (const o of this.def.objectives) {
      if (this.latched.has(o.id)) continue;
      const st = o.check(ctx);
      this.current.set(o.id, st);
      if (st.done && o.mode === 'latch') this.latched.set(o.id, st);
    }
    if (this.status !== 'playing' || this.day < this.def.durationDays) return;
    // the deadline: everything required must be met now
    const missed = this.def.objectives.filter(o => o.kind === 'required' && !this.status_(o.id)?.done);
    for (const o of this.def.objectives) if (o.mode === 'hold') { const st = this.current.get(o.id); if (st) this.latched.set(o.id, st); }
    if (missed.length) { this.status = 'failed'; this.failure = `Not achieved: ${missed.map(o => o.label.toLowerCase()).join('; ')}.`; }
    else this.status = 'won';
  }
}
