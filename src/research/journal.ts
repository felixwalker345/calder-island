/**
 * Research journal: discoveries unlocked by what actually happens on the island.
 *
 * Each of the eight concepts unlocks once, the first time the simulation shows clear evidence of it,
 * and its entry quotes the real numbers (who hatched from whom, how many of each kind died during a
 * drought, how far an allele moved). The journal only watches; it never steers the simulation.
 *
 * Pure data, no DOM. Fed by ResearchLog: every simulation event, then every daily sample.
 */
import { LOCI, LOCUS_INFO, locusToString, type Genotype, type Locus } from '../genetics';
import { DAYS_PER_SEASON, DAYS_PER_YEAR, type EnvEventKind, type Organism, type SimEvent } from '../simulation/types';
import type { TermId } from './glossary';
import type { DaySample } from './log';

export type ConceptId =
  | 'variation' | 'inheritance' | 'dominance' | 'mutation'
  | 'selection' | 'adaptation' | 'drift' | 'bottleneck';

/** Where in the notebook the evidence can be seen. */
export interface EvidenceLink { tab: 'population' | 'alleles' | 'genotypes' | 'traits' | 'diversity' | 'timeline'; locus?: Locus; day: number }

export interface Discovery {
  id: ConceptId;
  day: number;
  /** The concept, e.g. "Natural selection". */
  concept: string;
  /** What was seen, e.g. "The drought favoured brown skinks". */
  title: string;
  /** The real numbers, one or two sentences. */
  evidence: string;
  /** What it means, one or two sentences. */
  meaning: string;
  terms: TermId[];
  link: EvidenceLink;
}

/** The order concepts appear in the journal, with a hint for the ones not seen yet. */
export const CONCEPTS: readonly { id: ConceptId; concept: string; hint: string }[] = [
  { id: 'variation', concept: 'Variation', hint: 'Look closely at the founders.' },
  { id: 'inheritance', concept: 'Inheritance', hint: 'Wait for the first eggs to hatch.' },
  { id: 'dominance', concept: 'Dominant and recessive', hint: 'Watch for a hatchling that looks unlike both its parents.' },
  { id: 'mutation', concept: 'Mutation', hint: 'Rare. Keep the population breeding and one will turn up.' },
  { id: 'selection', concept: 'Natural selection', hint: 'Hard times show it best: a drought, cold snap or harsh winter.' },
  { id: 'adaptation', concept: 'Adaptation', hint: 'Follows natural selection, but only after a generation or more.' },
  { id: 'drift', concept: 'Genetic drift', hint: 'Easiest to see when the population is small.' },
  { id: 'bottleneck', concept: 'Bottleneck', hint: 'Seen when a large population crashes.' },
];

const CONCEPT_NAME = Object.fromEntries(CONCEPTS.map(c => [c.id, c.concept])) as Record<ConceptId, string>;

// ------------------------------------------------------------------ wording helpers
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const yearOf = (d: number) => Math.floor(d / DAYS_PER_YEAR) + 1;
const seasonOf = (d: number) => SEASONS[Math.floor((d % DAYS_PER_YEAR) / DAYS_PER_SEASON)];
const pct = (v: number) => `${Math.round(v * 100)}%`;
/** "green skinks", "short-tailed skinks". */
const LOOK: Record<Locus, [string, string]> = { G: ['green', 'brown'], L: ['large', 'small'], T: ['long-tailed', 'short-tailed'] };
const look = (l: Locus, dominant: boolean) => LOOK[l][dominant ? 0 : 1];
/** "the brown allele (g)". */
const alleleName = (l: Locus, dominant: boolean) => `the ${dominant ? LOCUS_INFO[l].dominant : LOCUS_INFO[l].recessive} allele (${dominant ? l : l.toLowerCase()})`;
const shows = (g: Genotype, l: Locus) => g[l][0] === l || g[l][1] === l;
const no = (id: number) => `No. ${id}`;
const ENV_NAME: Record<EnvEventKind, string> = {
  drought: 'drought', heavyRain: 'heavy rain', coldSnap: 'cold snap', heatwave: 'heatwave',
  wildfire: 'wildfire', foodBoom: 'insect boom', foodCrash: 'food crash',
};

// ------------------------------------------------------------------ tuning
/** Selection: smallest group compared, and how clear the survival gap must be. */
/** z 2.4, not 2: three genes are tested in every stretch, so chance alone must clear about 1 in 60, not 1 in 20 per gene. */
const SEL_MIN_GROUP = 8, SEL_MIN_DEATHS = 4, SEL_MIN_GAP = 0.1, SEL_MIN_Z = 2.4;
/** Deaths are still counted this many days after an event ends (starvation lags). */
const EVENT_AFTERMATH = 10;
/** Adaptation: rise of the favoured allele, at least one generation later. */
const ADAPT_MIN_RISE = 0.12, ADAPT_MIN_DAYS = 30;
/** Drift: a swing this large, over two seasons, in a population this small, while deaths showed no clear bias at that gene. */
const DRIFT_SWING = 0.1, DRIFT_DAYS = 2 * DAYS_PER_SEASON, DRIFT_MAX_POP = 80, DRIFT_MAX_Z = 1.5;
/** Bottleneck: a crash to this share of the recent peak, from a peak at least this big. */
const BOTTLE_SHARE = 0.4, BOTTLE_MIN_PEAK = 50, BOTTLE_MAX_LEFT = 40;

/** A stretch of time whose survivors are compared by phenotype. */
interface Window {
  label: string;
  env?: EnvEventKind;
  startDay: number;
  /** Deaths are counted until this day, then the window is judged. */
  judgeDay: number;
  endDay: number;
  /** Skinks (not eggs) alive at the start, by id. */
  cohort: Map<number, Genotype>;
  died: Set<number>;
  startP: Record<Locus, number>;
  startGen: number;
  /** Set when the window follows a harsh action by the player: the cohort is the skinks living in that habitat. */
  action?: { kind: string; day: number; habitatName: string };
}

/** How the journal describes each stressor the player can apply, with the habitat filled in. */
const ACTION_PHRASE: Record<string, (h: string) => string> = {
  graze: h => `the goats you let into the ${h}`,
  drain: h => `damming the stream to the ${h}`,
  clearCover: h => `clearing the cover in the ${h}`,
  cullInsects: h => `trapping out the insects in the ${h}`,
  hawkPerches: h => `the hawk perches you put up in the ${h}`,
};

/** The outcome of a player's harsh action, once the journal has judged who survived it. */
export interface ActionVerdict { kind: string; day: number; text: string }

interface AdaptCandidate { locus: Locus; dominant: boolean; label: string; startP: number; startGen: number; afterDay: number; survival: string }

/** What the journal needs from the simulation. */
export interface JournalSim {
  readonly organisms: readonly Organism[];
  get(id: number | null | undefined): Organism | undefined;
}

/** Plain JSON form of the journal, for save files. */
export interface JournalData {
  v: 1;
  entries: Discovery[];
  unseen: number;
  season: number;
  windows: (Omit<Window, 'cohort' | 'died'> & { cohort: [number, Genotype][]; died: number[] })[];
  judged: { start: number; end: number; z: Record<Locus, number> }[];
  adapt: AdaptCandidate[];
}

export class Journal {
  readonly entries: Discovery[] = [];
  /** Entries the player has not opened yet. */
  unseen = 0;

  private windows: Window[] = [];
  /** Survival z-score per gene for every stretch already judged. */
  private judged: { start: number; end: number; z: Record<Locus, number> }[] = [];
  private adapt: AdaptCandidate[] = [];
  private season = 0;
  /** Outcomes judged since ResearchLog last collected them. Not saved: they are collected the same day. */
  private verdicts: ActionVerdict[] = [];

  /** Outcomes of harsh actions judged since the last call. */
  takeVerdicts(): ActionVerdict[] { const v = this.verdicts; this.verdicts = []; return v; }

  /**
   * The player made conditions harsher in one habitat. Follow the skinks living there for the
   * length of the action plus the aftermath, then compare who survived by look, as for a drought.
   */
  onAction(a: { kind: string; day: number; endDay: number; habitat: string; habitatName: string }, sim: JournalSim, latest: DaySample | undefined) {
    const phrase = ACTION_PHRASE[a.kind]; if (!phrase) return;
    this.openWindow(sim, latest, a.day, a.endDay, a.endDay + EVENT_AFTERMATH, phrase(a.habitatName.toLowerCase()), undefined,
      { habitat: a.habitat, action: { kind: a.kind, day: a.day, habitatName: a.habitatName.toLowerCase() } });
  }

  /** JSON-safe snapshot. Uses no RNG and caches nothing from sim.events, so this is the whole state. */
  toJSON(): JournalData {
    return {
      v: 1, entries: this.entries.map(e => ({ ...e, terms: [...e.terms], link: { ...e.link } })), unseen: this.unseen, season: this.season,
      windows: this.windows.map(w => ({ ...w, startP: { ...w.startP }, cohort: [...w.cohort], died: [...w.died] })),
      judged: this.judged.map(j => ({ ...j, z: { ...j.z } })), adapt: this.adapt.map(a => ({ ...a })),
    };
  }

  /** Rebuild from toJSON() output. Missing or unreadable data gives a fresh journal. */
  static fromJSON(data: unknown): Journal {
    const j = new Journal(), d = data as Partial<JournalData> | null | undefined;
    if (!d || d.v !== 1 || !Array.isArray(d.entries)) return j;
    j.entries.push(...d.entries);
    j.unseen = d.unseen ?? 0; j.season = d.season ?? 0;
    j.windows = (d.windows ?? []).map(w => ({ ...w, cohort: new Map(w.cohort), died: new Set(w.died) }));
    j.judged = d.judged ?? []; j.adapt = d.adapt ?? [];
    return j;
  }

  has(id: ConceptId) { return this.entries.some(e => e.id === id); }
  markSeen() { this.unseen = 0; }

  private add(d: Omit<Discovery, 'concept'>) {
    if (this.has(d.id)) return;
    this.entries.push({ ...d, concept: CONCEPT_NAME[d.id] });
    this.unseen++;
  }

  // ------------------------------------------------------------------ events
  onEvent(e: SimEvent, sim: JournalSim, latest: DaySample | undefined) {
    if (e.kind === 'birth') this.onBirth(e.id, sim, e.day);
    else if (e.kind === 'mutation') this.onMutation(e, sim);
    else if (e.kind === 'death') { for (const w of this.windows) if (w.cohort.has(e.id)) w.died.add(e.id); }
    else if (e.kind === 'env') {
      const ev = e.event;
      this.openWindow(sim, latest, ev.startDay, ev.endDay, ev.endDay + EVENT_AFTERMATH, `the ${ENV_NAME[ev.kind]} of ${seasonOf(ev.startDay)}, year ${yearOf(ev.startDay)}`, ev.kind);
    }
  }

  private onBirth(id: number, sim: JournalSim, day: number) {
    if (this.has('inheritance') && this.has('dominance')) return;
    const kid = sim.get(id), mum = sim.get(kid?.motherId), dad = sim.get(kid?.fatherId);
    if (!kid || !mum || !dad) return;
    // each allele pair is [from mother, from father]; skip if a mutation changed what was passed on
    const fromParents = (l: Locus) => (mum.genotype[l] as readonly string[]).includes(kid.genotype[l][0]) && (dad.genotype[l] as readonly string[]).includes(kid.genotype[l][1]);
    if (!LOCI.every(fromParents)) return;

    if (!this.has('inheritance')) {
      // prefer a gene where the parents differ and the hatchling got a different allele from each, so the mix is visible
      const differ = (x: Locus) => locusToString(mum.genotype, x) !== locusToString(dad.genotype, x);
      const l = LOCI.find(x => differ(x) && kid.genotype[x][0] !== kid.genotype[x][1]) ?? LOCI.find(differ) ?? 'G';
      const [m, f] = kid.genotype[l];
      this.add({
        id: 'inheritance', day, title: `Skink ${no(kid.id)} got one allele from each parent`,
        evidence: `For the ${LOCUS_INFO[l].gene.toLowerCase()} gene, its mother (${no(mum.id)}) is ${locusToString(mum.genotype, l)} and its father (${no(dad.id)}) is ${locusToString(dad.genotype, l)}. It inherited ${m} from its mother and ${f} from its father, so it is ${locusToString(kid.genotype, l)}.`,
        meaning: 'Each parent passes on one of its two copies of every gene, picked at random. That is why brothers and sisters can turn out different.',
        terms: ['inheritance', 'allele', 'genotype', 'gene'], link: { tab: 'genotypes', locus: l, day },
      });
    }
    if (!this.has('dominance')) {
      const l = LOCI.find(x => shows(mum.genotype, x) && shows(dad.genotype, x) && !shows(kid.genotype, x));
      if (!l) return;
      const d = LOCUS_INFO[l].dominant, r = LOCUS_INFO[l].recessive, L = l, s = l.toLowerCase();
      this.add({
        id: 'dominance', day, title: `Two ${look(l, true)} parents had a ${look(l, false)} hatchling`,
        evidence: `Skink ${no(kid.id)} is ${r} (${s}${s}), yet both its parents are ${d}: ${no(mum.id)} and ${no(dad.id)} are both ${L}${s}. Each passed on its hidden ${s}.`,
        meaning: `${cap(d)} is dominant: one ${L} is enough to look ${d}. ${cap(r)} is recessive and only shows with two copies, so carriers can pass it on without showing it.`,
        terms: ['dominant', 'recessive', 'carrier', 'heterozygous', 'phenotype'], link: { tab: 'traits', locus: l, day },
      });
    }
  }

  private onMutation(e: Extract<SimEvent, { kind: 'mutation' }>, sim: JournalSim) {
    if (this.has('mutation')) return;
    const egg = sim.get(e.id), l = e.locus as Locus;
    if (!LOCUS_INFO[l]) return;
    const toDominant = e.to === l;
    this.add({
      id: 'mutation', day: e.day, title: `A copying error turned ${e.from} into ${e.to}`,
      evidence: `When ${egg?.motherId != null ? `skink ${no(egg.motherId)}` : 'a female'} laid her eggs, one ${LOCUS_INFO[l].gene.toLowerCase()} allele was miscopied, so egg ${no(e.id)} carries ${e.to} (${toDominant ? LOCUS_INFO[l].dominant : LOCUS_INFO[l].recessive}) where its parent had ${e.from}.`,
      meaning: 'Mutations are random copying mistakes. They do not happen because a skink needs them, and most are not helpful. Here they are much more common than in real animals so that you can see one.',
      terms: ['mutation', 'allele', 'variation'], link: { tab: 'timeline', day: e.day },
    });
  }

  // ------------------------------------------------------------------ daily
  onDay(s: DaySample, all: readonly DaySample[], sim: JournalSim) {
    if (s.population === 0) return;
    if (!this.has('variation') && s.day >= 1) this.variation(s, sim);

    const season = Math.floor(s.day / DAYS_PER_SEASON);
    if (season !== this.season) {
      this.season = season;
      const start = season * DAYS_PER_SEASON;
      this.openWindow(sim, s, start, start + DAYS_PER_SEASON, start + DAYS_PER_SEASON, `${seasonOf(start)} of year ${yearOf(start)}`);
    }
    const due = this.windows.filter(w => s.day >= w.judgeDay);
    for (const w of due) this.judge(w, s);
    this.windows = this.windows.filter(w => s.day < w.judgeDay);

    this.checkAdaptation(s);
    if (due.some(w => !w.env)) this.checkDrift(s, all);
    this.checkBottleneck(s, all);
  }

  private variation(s: DaySample, sim: JournalSim) {
    const counts = new Map<string, number>();
    let green = 0, n = 0;
    for (const o of sim.organisms) {
      if (!o.alive || o.stage === 'egg') continue;
      n++; if (shows(o.genotype, 'G')) green++;
      const k = LOCI.map(l => look(l, shows(o.genotype, l))).join(', ');
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    if (n < 2) return;
    this.add({
      id: 'variation', day: s.day, title: `No two skinks are quite alike`,
      evidence: `The ${n} skinks on the island come in ${counts.size} of the 8 possible combinations of colour, size and tail. ${green} are green and ${n - green} are brown, and ${s.distinct} different genotypes are present.`,
      meaning: 'These differences are partly in their genes, so they can be passed on. Natural selection can only work on variation that is already there.',
      terms: ['variation', 'phenotype', 'genotype', 'population'], link: { tab: 'traits', locus: 'G', day: s.day },
    });
  }

  private openWindow(sim: JournalSim, s: DaySample | undefined, startDay: number, endDay: number, judgeDay: number, label: string, env?: EnvEventKind,
    extra: { habitat?: string; action?: Window['action'] } = {}) {
    if (!s || s.population === 0) return;
    const cohort = new Map<number, Genotype>();
    for (const o of sim.organisms) if (o.alive && o.stage !== 'egg' && (!extra.habitat || o.habitat === extra.habitat)) cohort.set(o.id, o.genotype);
    this.windows.push({ label, env, startDay, endDay, judgeDay, cohort, died: new Set(), startP: { G: s.p.G ?? 0, L: s.p.L ?? 0, T: s.p.T ?? 0 }, startGen: s.generation, ...(extra.action ? { action: extra.action } : {}) });
  }

  /** Compare death rates of the two looks at each gene with a two-proportion z-test. */
  private judge(w: Window, s: DaySample) {
    let best: { l: Locus; z: number; nD: number; dD: number; nR: number; dR: number } | null = null;
    const zs: Record<Locus, number> = { G: 0, L: 0, T: 0 };
    this.judged.push({ start: w.startDay, end: w.judgeDay, z: zs });
    for (const l of LOCI) {
      let nD = 0, dD = 0, nR = 0, dR = 0;
      for (const [id, g] of w.cohort) {
        const dead = w.died.has(id) ? 1 : 0;
        if (shows(g, l)) { nD++; dD += dead; } else { nR++; dR += dead; }
      }
      if (nD < SEL_MIN_GROUP || nR < SEL_MIN_GROUP) continue;
      const rD = dD / nD, rR = dR / nR, pool = (dD + dR) / (nD + nR);
      const se = Math.sqrt(pool * (1 - pool) * (1 / nD + 1 / nR));
      if (se === 0) continue;
      const z = (rD - rR) / se;
      zs[l] = z;
      if (Math.abs(rD - rR) < SEL_MIN_GAP || Math.max(dD, dR) < SEL_MIN_DEATHS) continue;
      if (Math.abs(z) >= SEL_MIN_Z && (!best || Math.abs(z) > Math.abs(best.z))) best = { l, z, nD, dD, nR, dR };
    }
    const act = w.action;
    if (!best) {
      if (act) {
        const n = w.cohort.size, dead = [...w.cohort.keys()].filter(id => w.died.has(id)).length;
        this.verdicts.push({ kind: act.kind, day: act.day, text: n < 2 * SEL_MIN_GROUP
          ? `Result: only ${n} skink${n === 1 ? ' was' : 's were'} living in the ${act.habitatName} when it began, too few to compare.`
          : `Result: ${dead} of the ${n} skinks living in the ${act.habitatName} died, but no look survived clearly better than another.` });
      }
      return;
    }
    const { l, nD, dD, nR, dR } = best;
    const favDominant = dD / nD < dR / nR;
    const [fav, unfav] = [look(l, favDominant), look(l, !favDominant)];
    const [nF, dF, nU, dU] = favDominant ? [nD, dD, nR, dR] : [nR, dR, nD, dD];
    const survival = `${pct(1 - dF / nF)} of ${fav} skinks survived it, against ${pct(1 - dU / nU)} of ${unfav} ones`;
    if (act) this.verdicts.push({ kind: act.kind, day: act.day, text: `Result: in the ${act.habitatName}, ${survival}. Watch whether ${alleleName(l, favDominant)} now rises.` });
    this.adapt.push({ locus: l, dominant: favDominant, label: w.label, startP: favDominant ? w.startP[l] : 1 - w.startP[l], startGen: w.startGen, afterDay: w.endDay, survival });
    if (this.has('selection')) return;
    this.add({
      id: 'selection', day: s.day, title: `${cap(w.label)} favoured ${fav} skinks`,
      evidence: `Of the skinks ${act ? `living in the ${act.habitatName}` : 'alive'} when it began, ${dU} of ${nU} ${unfav} skinks died (${pct(dU / nU)}), but only ${dF} of ${nF} ${fav} skinks (${pct(dF / nF)}). A gap this big is unlikely to be luck alone.`,
      meaning: `In these conditions ${fav} skinks were more likely to survive, so they will leave more offspring, and ${alleleName(l, favDominant)} should become more common. The environment did not change any skink; it changed who survived.${act ? ' You applied this pressure yourself: that is an experiment in selection.' : ''}`,
      terms: ['naturalSelection', 'fitness', 'phenotype', 'alleleFrequency'], link: { tab: 'traits', locus: l, day: w.startDay },
    });
  }

  private checkAdaptation(s: DaySample) {
    if (this.has('adaptation')) { this.adapt.length = 0; return; }
    for (const c of this.adapt) {
      const p = s.p[c.locus]; if (p == null) continue;
      const now = c.dominant ? p : 1 - p;
      if (s.day < c.afterDay + ADAPT_MIN_DAYS || s.generation < c.startGen + 1 || now - c.startP < ADAPT_MIN_RISE) continue;
      const fav = look(c.locus, c.dominant);
      this.add({
        id: 'adaptation', day: s.day, title: `The island is now more ${fav}`,
        evidence: `In ${c.label}, ${c.survival}. Since then ${alleleName(c.locus, c.dominant)} has risen from ${pct(c.startP)} to ${pct(now)} of all copies of the gene, across at least one new generation.`,
        meaning: `This fits natural selection: ${fav} skinks survived and bred more often, and their offspring inherited the allele. No skink changed or tried to; the population changed. If conditions change, the same trait may stop being an advantage.`,
        terms: ['adaptation', 'naturalSelection', 'evolution', 'generation'], link: { tab: 'alleles', locus: c.locus, day: s.day },
      });
      return;
    }
  }

  /** Run when a season has just been judged, so every stretch in the last two seasons has a verdict. */
  private checkDrift(s: DaySample, all: readonly DaySample[]) {
    if (this.has('drift') || s.population > DRIFT_MAX_POP) return;
    const from = s.day - DRIFT_DAYS;
    if (from < 0 || this.windows.some(w => w.startDay < s.day && w.judgeDay > from && (w.env || w.action))) return;
    let then: DaySample | undefined;
    for (let i = all.length - 1; i >= 0; i--) {
      const d = all[i];
      if (d.day < from) break;
      if (d.population === 0 || d.population > DRIFT_MAX_POP) return;
      then = d;
    }
    if (!then) return;
    const overlapping = this.judged.filter(j => j.start < s.day && j.end > from);
    for (const l of LOCI) {
      const a = then.p[l], b = s.p[l]; if (a == null || b == null) continue;
      if (Math.abs(b - a) < DRIFT_SWING || overlapping.some(j => Math.abs(j.z[l]) >= DRIFT_MAX_Z)) continue;
      const dom = b > a; // describe the allele that rose
      const [pa, pb] = dom ? [a, b] : [1 - a, 1 - b];
      this.add({
        id: 'drift', day: s.day, title: `${cap(alleleName(l, dom))} rose by chance`,
        evidence: `Over the last two seasons ${alleleName(l, dom)} went from ${pct(pa)} to ${pct(pb)}, with only ${s.population} skinks on the island. Yet ${look(l, true)} and ${look(l, false)} skinks died at about the same rate.`,
        meaning: 'With survival giving neither form a clear edge, the change most likely comes from luck: which skinks happened to find mates and whose eggs hatched. That random change is genetic drift. It has no direction, and it matters most in small populations.',
        terms: ['geneticDrift', 'alleleFrequency', 'population'], link: { tab: 'alleles', locus: l, day: s.day },
      });
      return;
    }
  }

  private checkBottleneck(s: DaySample, all: readonly DaySample[]) {
    if (this.has('bottleneck')) return;
    // peak over the last year, so a slow decline from the start does not count
    let peak = s;
    for (let i = all.length - 1; i >= 0 && all[i].day >= s.day - DAYS_PER_YEAR; i--) if (all[i].population > peak.population) peak = all[i];
    const { population: pop, day, he } = peak;
    if (pop < BOTTLE_MIN_PEAK || s.population > BOTTLE_MAX_LEFT || s.population > pop * BOTTLE_SHARE) return;
    const lost = LOCI.flatMap(l => (s.p[l] === 0 ? [`${l} (${LOCUS_INFO[l].dominant})`] : s.p[l] === 1 ? [`${l.toLowerCase()} (${LOCUS_INFO[l].recessive})`] : []));
    this.add({
      id: 'bottleneck', day: s.day, title: `The population crashed to ${s.population}`,
      evidence: `There were ${pop} skinks ${Math.round(s.day - day)} days ago; now there are ${s.population}. Genetic diversity went from ${pct(he / 0.5)} to ${pct(s.he / 0.5)} of the maximum.${lost.length ? ` Lost completely: ${lost.join(', ')}.` : ''}`,
      meaning: 'Only the survivors’ alleles can reach the next generation. Even if numbers recover, variety lost in a crash comes back only slowly, through rare mutations.',
      terms: ['bottleneck', 'geneticDiversity', 'geneticDrift', 'fixed'], link: { tab: 'diversity', day: s.day },
    });
  }
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
