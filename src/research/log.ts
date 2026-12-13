/**
 * Research log: the record behind the research screen.
 *
 * Samples the living population once per game-day (allele, genotype and trait
 * frequencies, diversity) and keeps a timeline of notable moments (events,
 * mutations, new generations, alleles lost). It also keeps one row per
 * generation: the allele frequencies among every skink that hatched into it.
 *
 * Pure data, no DOM, so it can be tested headlessly and saved later.
 */
import { LOCI, LOCUS_INFO, populationStats, type Genotype, type Locus, type LocusGenotypeClass } from '../genetics';
import type { EnvEventKind, Organism, SimEvent } from '../simulation/types';
import { Journal } from './journal';
import { SelectionStats, type SavedSelectionStats } from './selectionStats';

export type LocusRecord<T> = Record<Locus, T>;
export type GenotypeShares = Record<LocusGenotypeClass, number>;

export interface DaySample {
  day: number;
  population: number;
  births: number;
  deaths: number;
  eggs: number;
  /** Highest generation alive (founders are 0). */
  generation: number;
  /** Dominant-allele frequency p per locus; null when nobody is alive. */
  p: LocusRecord<number | null>;
  /** Genotype class shares per locus. */
  genotypes: LocusRecord<GenotypeShares>;
  /** Share of skinks showing the dominant form of each trait (green, large, long). */
  dominantTrait: LocusRecord<number | null>;
  /** Mean expected heterozygosity (2pq averaged over loci), 0 to 0.5. */
  he: number;
  /** Mean observed heterozygosity, 0 to 1. */
  ho: number;
  /** Distinct multi-locus genotypes present, out of 27. */
  distinct: number;
}

export interface GenerationRow {
  generation: number;
  /** Game-day the first member hatched (founders: 0). */
  firstDay: number;
  /** Skinks counted into this generation so far. */
  count: number;
  /** Dominant-allele frequency per locus among them. */
  p: LocusRecord<number>;
}

export type MomentKind = 'event' | 'mutation' | 'generation' | 'lost' | 'extinction' | 'bottleneck' | 'action';
export interface Moment {
  day: number;
  kind: MomentKind;
  title: string;
  detail: string;
  /** Environment event kind, for icons and colour. */
  env?: EnvEventKind;
  /** For 'action': which intervention, and whether it made life harder (a stressor) or easier. */
  action?: string;
  harsh?: boolean;
}

/** A player intervention as the research log records it. */
export interface PlayerAction {
  day: number;
  kind: string;
  label: string;
  harsh: boolean;
  /** Null for island-wide actions. */
  habitat: string | null;
  habitatName: string | null;
  durationDays: number;
}

const ENV_TITLE: Record<EnvEventKind, string> = {
  drought: 'Drought', heavyRain: 'Heavy rain', coldSnap: 'Cold snap', heatwave: 'Heatwave',
  wildfire: 'Wildfire', foodBoom: 'Insect boom', foodCrash: 'Food crash',
};

/** What the log needs from the simulation. */
export interface ObservedSim {
  readonly organisms: readonly Organism[];
  get(id: number | null | undefined): Organism | undefined;
  readonly stats: readonly { day: number; births: number; deaths: number }[];
  readonly events: readonly SimEvent[];
  readonly eventCount: number;
}

/** JSON-safe ResearchLog state for saves. */
export interface SavedResearchLog {
  days: DaySample[];
  generations: GenerationRow[];
  moments: Moment[];
  statsSeen: number;
  eventsSeen: number;
  /** Ids already counted into a generation row, run-length encoded as [start, length] pairs (ids are mostly consecutive). */
  counted: [number, number][];
  genDom: { dom: LocusRecord<number>; n: number }[];
  lostAnnounced: string[];
  maxGen: number;
  /** Survival and breeding by trait and habitat. Missing in saves from before it existed. */
  selection?: SavedSelectionStats;
}

const zeroP = (): LocusRecord<number> => ({ G: 0, L: 0, T: 0 });

export class ResearchLog {
  readonly days: DaySample[] = [];
  readonly generations: GenerationRow[] = [];
  readonly moments: Moment[] = [];
  /** Discoveries unlocked by what happens, with the evidence behind each. Replace via fromJSON when loading a save. */
  journal = new Journal();
  /** Survival and breeding by trait form and habitat: the measured selection. */
  selection = new SelectionStats();
  /** Bumped on every change so React can re-render cheaply. */
  version = 0;

  private statsSeen = 0;
  private eventsSeen = 0;
  private counted = new Set<number>();
  private genDom: { dom: LocusRecord<number>; n: number }[] = [];
  private lostAnnounced = new Set<string>();
  private maxGen = 0;
  /** A crash waiting for the next daily sample, to add the diversity after it. Not saved: losing it only shortens the note. */
  private pendingCrash: { moment: Moment; heBefore: number } | null = null;
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;

  /** Call after simulation steps. Cheap when nothing new has happened. */
  observe(sim: ObservedSim): void {
    let changed = false;
    if (sim.eventCount > this.eventsSeen) {
      const fresh = Math.min(sim.eventCount - this.eventsSeen, sim.events.length);
      for (const e of sim.events.slice(sim.events.length - fresh)) this.readEvent(e, sim);
      this.eventsSeen = sim.eventCount;
      changed = true;
    }
    if (this.statsSeen === 0 && this.days.length === 0) { this.sample(sim, 0, 0, 0); changed = true; }
    while (this.statsSeen < sim.stats.length) {
      const d = sim.stats[this.statsSeen++];
      this.sample(sim, d.day, d.births, d.deaths);
      changed = true;
    }
    if (changed) { this.version++; for (const l of this.listeners) l(); }
  }

  toJSON(): SavedResearchLog {
    return structuredClone({
      days: this.days, generations: this.generations, moments: this.moments,
      statsSeen: this.statsSeen, eventsSeen: this.eventsSeen, counted: runs(this.counted),
      genDom: this.genDom, lostAnnounced: [...this.lostAnnounced], maxGen: this.maxGen,
      selection: this.selection.toJSON(),
    });
  }

  /** A log carrying on from a save. Listeners are not carried over. */
  static fromJSON(s: SavedResearchLog): ResearchLog {
    const c = structuredClone(s), log = new ResearchLog();
    log.days.push(...c.days); log.generations.push(...c.generations); log.moments.push(...c.moments);
    log.statsSeen = c.statsSeen; log.eventsSeen = c.eventsSeen;
    for (const [a, n] of c.counted) for (let i = 0; i < n; i++) log.counted.add(a + i);
    log.genDom = c.genDom; log.lostAnnounced = new Set(c.lostAnnounced); log.maxGen = c.maxGen;
    log.selection = SelectionStats.fromJSON(c.selection);
    return log;
  }

  get latest(): DaySample | undefined { return this.days[this.days.length - 1]; }

  /**
   * Record something the player did to the island on the timeline. Harsh actions also start a
   * journal comparison of the skinks living in that habitat; its result is added to the moment later.
   */
  noteAction(a: PlayerAction, sim: ObservedSim): void {
    const where = a.habitatName ? ` in the ${a.habitatName.toLowerCase()}` : '';
    this.moments.push({
      day: a.day, kind: 'action', action: a.kind, harsh: a.harsh, title: `${a.label}${where}`,
      detail: a.harsh
        ? `You hindered the skinks${where} for ${a.durationDays} days. The field notes will compare who survived it.`
        : `You helped the skinks${where} for ${a.durationDays} day${a.durationDays === 1 ? '' : 's'}.`,
    });
    if (a.harsh && a.habitat && a.habitatName) this.journal.onAction({ kind: a.kind, day: a.day, endDay: a.day + a.durationDays, habitat: a.habitat, habitatName: a.habitatName }, sim, this.latest);
    this.version++; for (const l of this.listeners) l();
  }

  private readEvent(e: SimEvent, sim: ObservedSim) {
    this.journal.onEvent(e, sim, this.latest);
    this.selection.onEvent(e, id => sim.get(id));
    if (e.kind === 'env') {
      const k = e.event.kind;
      const days = Math.max(1, Math.round(e.event.endDay - e.event.startDay));
      this.moments.push({ day: e.day, kind: 'event', env: k, title: ENV_TITLE[k] ?? k, detail: `Lasted about ${days} day${days === 1 ? '' : 's'}.` });
    } else if (e.kind === 'mutation') {
      const parent = sim.organisms.find(o => o.id === e.id);
      this.moments.push({
        day: e.day, kind: 'mutation', title: `Mutation: ${e.from} to ${e.to}`,
        detail: `An egg${parent?.motherId != null ? ` of skink No. ${parent.motherId}` : ''} carries a new ${e.to} allele (${LOCUS_INFO[e.locus as Locus]?.gene.toLowerCase() ?? e.locus} gene).`,
      });
    } else if (e.kind === 'catastrophe') {
      const heBefore = this.latest?.he ?? 0;
      const moment: Moment = {
        day: e.day, kind: 'bottleneck', title: `Cyclone: ${e.before} skinks down to ${e.survivors}`,
        detail: `Only ${e.survivors} of ${e.before} hatched skinks survived, picked by chance rather than by their traits.`,
      };
      this.moments.push(moment);
      this.pendingCrash = { moment, heBefore };
    } else if (e.kind === 'extinction') {
      this.moments.push({ day: e.day, kind: 'extinction', title: 'Extinction', detail: 'The last skink on Calder Island died.' });
    }
  }

  private sample(sim: ObservedSim, day: number, births: number, deaths: number) {
    this.selection.sampleDay(day, sim.organisms);
    const living: Genotype[] = [];
    let eggs = 0, gen = 0;
    for (const o of sim.organisms) {
      if (!o.alive) continue;
      if (o.stage === 'egg') { eggs++; continue; }
      living.push(o.genotype);
      if (o.generation > gen) gen = o.generation;
      if (!this.counted.has(o.id)) { this.counted.add(o.id); this.countIntoGeneration(o, day); }
    }
    const s = populationStats(living);
    const n = living.length;
    const p = {} as LocusRecord<number | null>, genotypes = {} as LocusRecord<GenotypeShares>, dominantTrait = {} as LocusRecord<number | null>;
    for (const l of LOCI) {
      const ls = s.loci[l];
      p[l] = n ? ls.p : null;
      genotypes[l] = { ...ls.genotypeFrequencies };
      dominantTrait[l] = n ? ls.genotypeFrequencies.homozygousDominant + ls.genotypeFrequencies.heterozygous : null;
    }
    this.days.push({
      day, population: n, births, deaths, eggs, generation: gen, p, genotypes, dominantTrait,
      he: s.meanExpectedHeterozygosity, ho: s.meanObservedHeterozygosity, distinct: s.distinctGenotypes,
    });
    this.journal.onDay(this.days[this.days.length - 1], this.days, sim);
    for (const v of this.journal.takeVerdicts()) {
      const m = this.moments.find(x => x.kind === 'action' && x.action === v.kind && x.day === v.day);
      if (m) m.detail = `${m.detail.replace(/ The field notes will compare who survived it\.$/, '')} ${v.text}`;
    }
    if (this.pendingCrash) {
      const { moment, heBefore } = this.pendingCrash; this.pendingCrash = null;
      moment.detail += ` Genetic diversity went from ${heBefore.toFixed(2)} to ${s.meanExpectedHeterozygosity.toFixed(2)}, with ${s.distinctGenotypes} of 27 genotype combinations left.`;
    }

    if (gen > this.maxGen) {
      for (let g = this.maxGen + 1; g <= gen; g++) this.moments.push({ day, kind: 'generation', title: `Generation ${g}`, detail: `The first skink of generation ${g} has hatched.` });
      this.maxGen = gen;
    }
    if (n > 0) for (const l of LOCI) {
      const pl = s.loci[l].p, info = LOCUS_INFO[l];
      const lost = pl === 0 ? l : pl === 1 ? l.toLowerCase() : null;
      if (lost && !this.lostAnnounced.has(lost)) {
        this.lostAnnounced.add(lost);
        const trait = pl === 0 ? info.dominant : info.recessive;
        this.moments.push({ day, kind: 'lost', title: `Allele ${lost} lost`, detail: `No living skink carries ${lost} any more, so ${trait} skinks cannot hatch unless it reappears by mutation. The other allele is fixed.` });
      } else if (!lost) { this.lostAnnounced.delete(l); this.lostAnnounced.delete(l.toLowerCase()); }
    }
  }

  private countIntoGeneration(o: Organism, day: number) {
    const g = o.generation;
    while (this.genDom.length <= g) { this.genDom.push({ dom: zeroP(), n: 0 }); }
    const acc = this.genDom[g];
    for (const l of LOCI) for (const a of o.genotype[l]) if (a === l) acc.dom[l]++;
    acc.n++;
    let row = this.generations[g];
    if (!row) {
      for (let i = this.generations.length; i <= g; i++) this.generations[i] = { generation: i, firstDay: i === g ? (g === 0 ? 0 : day) : day, count: 0, p: zeroP() };
      row = this.generations[g];
    }
    row.count = acc.n;
    for (const l of LOCI) row.p[l] = acc.dom[l] / (2 * acc.n);
  }
}

/** Sorted ids as [start, length] runs. */
function runs(ids: Set<number>): [number, number][] {
  const out: [number, number][] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && last[0] + last[1] === id) last[1]++; else out.push([id, 1]);
  }
  return out;
}
