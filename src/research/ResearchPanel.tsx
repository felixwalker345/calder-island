/**
 * The research screen: a field notebook that slides in over the island while it keeps running.
 */
import { useMemo, useState, useSyncExternalStore } from 'react';
import { LOCI, LOCUS_INFO, type Locus } from '../genetics';
import { DAYS_PER_SEASON, DAYS_PER_YEAR } from '../simulation/types';
import { BirthDeathBars, CompareBars, Legend, TimeChart, pct, thin, type Marker, type Series } from './charts';
import type { DaySample, GenerationRow, Moment, ResearchLog } from './log';
import { Icon } from '../ui/icons';
import { JournalTab } from './JournalTab';
import type { EvidenceLink } from './journal';
import { SelectionTab, type IslandView } from './SelectionTab';
import type { SelectionHabitat } from './selectionStats';

export type ResearchTab = 'journal' | 'population' | 'alleles' | 'genotypes' | 'traits' | 'selection' | 'diversity' | 'timeline';
const TABS: { id: ResearchTab; label: string }[] = [
  { id: 'journal', label: 'Journal' },
  { id: 'population', label: 'Population' },
  { id: 'alleles', label: 'Alleles' },
  { id: 'genotypes', label: 'Genotypes' },
  { id: 'traits', label: 'Traits' },
  { id: 'selection', label: 'Selection' },
  { id: 'diversity', label: 'Diversity' },
  { id: 'timeline', label: 'Timeline' },
];

/** Allele colours follow the skinks themselves: green and brown for colour, and so on. */
export const ALLELE_COLOR: Record<Locus, { dom: string; rec: string; het: string }> = {
  G: { dom: '#4E8A36', rec: '#9A6A43', het: '#A9B865' },
  L: { dom: '#2F5F86', rec: '#D29B3A', het: '#93B4C4' },
  T: { dom: '#23767D', rec: '#B4576A', het: '#9CC3BE' },
};
const LOCUS_NAME: Record<Locus, string> = { G: 'Colour', L: 'Size', T: 'Tail' };

const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const yearOf = (d: number) => Math.floor(d / DAYS_PER_YEAR) + 1;
const readDay = (d: number) => {
  const day = Math.floor(d);
  return `Year ${yearOf(day)}, ${SEASONS[Math.floor((day % DAYS_PER_YEAR) / DAYS_PER_SEASON)].toLowerCase()} day ${(day % DAYS_PER_SEASON) + 1}`;
};
function dayTicks(lo: number, hi: number): number[] {
  const span = hi - lo;
  const step = span <= 160 ? DAYS_PER_SEASON : DAYS_PER_YEAR * Math.max(1, Math.ceil(span / DAYS_PER_YEAR / 6));
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(t);
  return out;
}
const dayLabel = (span: number) => (d: number) => span <= 160
  ? (d % DAYS_PER_YEAR === 0 ? `Year ${yearOf(d)}` : SEASONS[Math.floor((d % DAYS_PER_YEAR) / DAYS_PER_SEASON)])
  : `Year ${yearOf(d)}`;

export function ResearchPanel({ log, onClose, tab, setTab, island, habitat, setHabitat }: {
  log: ResearchLog; onClose: () => void; tab: ResearchTab; setTab: (t: ResearchTab) => void;
  /** Live island, for the Selection tab. */
  island: IslandView; habitat: SelectionHabitat; setHabitat: (h: SelectionHabitat) => void;
}) {
  useSyncExternalStore(log.subscribe, log.getVersion);
  const [range, setRange] = useState<'all' | 'year'>('all');
  const [locus, setLocus] = useState<Locus>('G');
  const [hoverX, setHoverX] = useState<number | null>(null);

  const all = log.days;
  const last = all[all.length - 1];
  const lastDay = last?.day ?? 0;
  const days = useMemo(() => {
    const from = range === 'year' ? lastDay - DAYS_PER_YEAR : -Infinity;
    return thin(all.filter(d => d.day >= from));
  }, [all.length, range, lastDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const lo = days[0]?.day ?? 0, hi = days[days.length - 1]?.day ?? 0;
  const markers: Marker[] = log.moments.filter(m => (m.kind === 'event' || m.kind === 'generation' || m.kind === 'bottleneck' || (m.kind === 'action' && m.harsh)) && m.day >= lo && m.day <= hi)
    .map(m => ({ x: m.day, kind: m.kind === 'event' ? 'env' : m.kind === 'bottleneck' ? 'crash' : m.kind === 'action' ? 'stress' : 'gen', title: m.title }));
  const showEvidence = (l: EvidenceLink) => {
    setRange('all'); setTab(l.tab);
    if (l.locus) setLocus(l.locus);
    setHoverX(l.day);
  };
  const unseen = tab === 'journal' ? 0 : log.journal.unseen;
  const common = {
    x: (d: DaySample) => d.day, xTicks: dayTicks, xFormat: dayLabel(hi - lo), xReadout: readDay,
    hoverX, onHoverX: setHoverX, markers,
  };

  return (
    <section className="card" id="research" aria-label="Research notebook">
      <header className="r-head">
        <div>
          <h2>Research notebook</h2>
          <p className="r-count"><b>Generation {last?.generation ?? 0}</b> · {readDay(lastDay)} · {last?.population ?? 0} skinks</p>
        </div>
        <button className="r-close" aria-label="Close research notebook" title="Close (R)" onClick={onClose}><Icon.close /></button>
      </header>
      <nav className="r-tabs" role="tablist" aria-label="Research topics">
        {TABS.map(t => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}{t.id === 'journal' && unseen > 0 && <span className="j-dot" aria-label={`${unseen} new`} />}</button>)}
      </nav>
      {tab !== 'timeline' && tab !== 'journal' && (
        <div className="r-filters">
          <div className="r-seg" role="group" aria-label="Time range">
            <button aria-pressed={range === 'all'} onClick={() => setRange('all')}>All time</button>
            <button aria-pressed={range === 'year'} onClick={() => setRange('year')}>Last year</button>
          </div>
          {(tab === 'alleles' || tab === 'genotypes' || tab === 'traits') && (
            <div className="r-seg" role="group" aria-label="Gene">
              {LOCI.map(l => <button key={l} aria-pressed={locus === l} onClick={() => setLocus(l)}>{LOCUS_NAME[l]} <span className="r-al">{l}/{l.toLowerCase()}</span></button>)}
            </div>
          )}
        </div>
      )}
      <div className="r-body" role="tabpanel">
        {!last ? <p className="r-empty">Records start on day one.</p> : <>
          {tab === 'journal' && <JournalTab log={log} onShow={showEvidence} />}
          {tab === 'population' && <PopulationTab days={days} common={common} all={all} />}
          {tab === 'alleles' && <AllelesTab days={days} common={common} locus={locus} gens={log.generations} />}
          {tab === 'genotypes' && <GenotypesTab days={days} common={common} locus={locus} last={last} />}
          {tab === 'traits' && <TraitsTab days={days} common={common} locus={locus} last={last} />}
          {tab === 'selection' && <SelectionTab stats={log.selection} island={island} habitat={habitat} setHabitat={setHabitat} range={range} lastDay={lastDay} />}
          {tab === 'diversity' && <DiversityTab days={days} common={common} last={last} moments={log.moments} />}
          {tab === 'timeline' && <TimelineTab moments={log.moments} gens={log.generations} lastDay={lastDay} onPick={d => { setHoverX(d); setRange('all'); setTab('population'); }} />}
        </>}
      </div>
    </section>
  );
}

type Common = Omit<Parameters<typeof TimeChart<DaySample>>[0], 'data' | 'series' | 'yFormat' | 'ariaLabel'>;

function Explain({ children }: { children: React.ReactNode }) {
  return <details className="r-explain"><summary>What does this show?</summary><div>{children}</div></details>;
}

// ------------------------------------------------------------------ population
function PopulationTab({ days, common, all }: { days: readonly DaySample[]; common: Common; all: readonly DaySample[] }) {
  const last = days[days.length - 1];
  const peak = all.reduce((a, d) => (d.population > a.population ? d : a), all[0]);
  const span = (days[days.length - 1]?.day ?? 0) - (days[0]?.day ?? 0);
  const bin = span > 2 * DAYS_PER_YEAR ? DAYS_PER_SEASON : 10;
  const from = days[0]?.day ?? 0;
  const bins: { x: number; births: number; deaths: number }[] = [];
  for (const d of all) {
    if (d.day < from) continue;
    const i = Math.floor((d.day - from) / bin);
    (bins[i] ??= { x: from + i * bin, births: 0, deaths: 0 });
    bins[i].births += d.births; bins[i].deaths += d.deaths;
  }
  const series: Series<DaySample>[] = [{ key: 'pop', label: 'Skinks', color: 'var(--c-pop)', get: d => d.population }];
  return <>
    <p className="r-read"><b>{last.population}</b> skinks alive{last.eggs ? <>, <b>{last.eggs}</b> eggs waiting to hatch</> : null}. The biggest the population has been is <b>{peak.population}</b>, in year {yearOf(peak.day)}.</p>
    <h3>Population size</h3>
    <TimeChart {...common} data={days} series={series} yFormat={v => String(Math.round(v))} ariaLabel={`Population over time, now ${last.population}`} />
    <MarkerKey crash={common.markers?.some(m => m.kind === 'crash')} stress={common.markers?.some(m => m.kind === 'stress')} />
    <h3>Hatched and died, per {bin === 10 ? '10 days' : 'season'}</h3>
    <BirthDeathBars bins={bins.filter(Boolean)} binLabel={bin === 10 ? '10 days' : 'Season'} xFormat={readDay} ariaLabel="Births above the line and deaths below it over time" />
    <Explain>
      <p>The top chart counts every skink that has hatched and is still alive (eggs are not counted). The bars underneath show how many hatched (above the line) and died (below it).</p>
      <p>When more hatch than die, the population grows. Look for dips after droughts, cold snaps and fires: these are the moments when natural selection is strongest, because only some skinks survive.</p>
    </Explain>
  </>;
}

function MarkerKey({ crash, stress }: { crash?: boolean; stress?: boolean }) {
  return <p className="r-key"><span className="k gen" /> new generation <span className="k env" /> weather or food event{crash && <> <span className="k crash" /> cyclone</>}{stress && <> <span className="k stress" /> pressure you applied</>}</p>;
}

// ------------------------------------------------------------------ alleles
function AllelesTab({ days, common, locus, gens }: { days: readonly DaySample[]; common: Common; locus: Locus; gens: readonly GenerationRow[] }) {
  const [by, setBy] = useState<'day' | 'gen'>('day');
  const c = ALLELE_COLOR[locus], info = LOCUS_INFO[locus], rec = locus.toLowerCase();
  const p = days[days.length - 1].p[locus];
  const series: Series<DaySample>[] = [
    { key: 'p', label: `${locus} ${info.dominant}`, color: c.dom, get: d => d.p[locus] },
    { key: 'q', label: `${rec} ${info.recessive}`, color: c.rec, get: d => (d.p[locus] == null ? null : 1 - d.p[locus]!), dash: true },
  ];
  const g = gens.filter(r => r.count > 0);
  const gSeries: Series<GenerationRow>[] = [
    { key: 'p', label: `${locus} ${info.dominant}`, color: c.dom, get: r => r.p[locus] },
    { key: 'q', label: `${rec} ${info.recessive}`, color: c.rec, get: r => 1 - r.p[locus], dash: true },
  ];
  const g0 = g[0]?.p[locus], gn = g[g.length - 1]?.p[locus];
  return <>
    <p className="r-read">{p == null ? 'No skinks are alive.' : <>Of all the {info.gene.toLowerCase()} alleles on the island, <b>{pct(p)}</b> are <Al c={c.dom}>{locus}</Al> ({info.dominant}) and <b>{pct(1 - p)}</b> are <Al c={c.rec}>{rec}</Al> ({info.recessive}).</>}</p>
    <div className="r-subhead">
      <h3>Allele frequency</h3>
      <div className="r-seg small" role="group" aria-label="Plot against">
        <button aria-pressed={by === 'day'} onClick={() => setBy('day')}>By day</button>
        <button aria-pressed={by === 'gen'} onClick={() => setBy('gen')}>By generation</button>
      </div>
    </div>
    {by === 'day'
      ? <TimeChart {...common} data={days} series={series} yMax={1} yTicks={[0, 0.25, 0.5, 0.75, 1]} yFormat={pct} endLabels reference={{ y: 0.5, label: '' }} ariaLabel={`Frequency of ${locus} and ${rec} over time`} />
      : g.length < 2
        ? <p className="r-empty">This view fills in once the founders' grandchildren hatch.</p>
        : <TimeChart data={g} x={r => r.generation} series={gSeries} yMax={1} yTicks={[0, 0.25, 0.5, 0.75, 1]} yFormat={pct} endLabels dots
            xTicks={(a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i).filter((_, i, arr) => arr.length <= 12 || i % Math.ceil(arr.length / 10) === 0)}
            xFormat={v => (v === 0 ? 'Founders' : `Gen ${v}`)} xReadout={v => (v === 0 ? 'Founders' : `Generation ${v}, ${g.find(r => r.generation === v)?.count ?? 0} skinks`)}
            hoverX={common.hoverX} onHoverX={common.onHoverX} reference={{ y: 0.5, label: '' }} ariaLabel={`Frequency of ${locus} in each generation`} />}
    {by === 'day' ? <MarkerKey crash={common.markers?.some(m => m.kind === 'crash')} stress={common.markers?.some(m => m.kind === 'stress')} /> : g.length >= 2 && <p className="r-key">Each point is every skink that hatched into that generation. {locus} went from {pct(g0!)} in the founders to {pct(gn!)} in generation {g[g.length - 1].generation}.</p>}
    <Explain>
      <p>Every skink carries two copies of the {info.gene.toLowerCase()} gene, one from each parent. The versions of a gene are called <b>alleles</b>. Here they are <b>{locus}</b> ({info.dominant}) and <b>{rec}</b> ({info.recessive}).</p>
      <p>The <b>allele frequency</b> is the share of all those copies on the island that are one version. The two lines always add up to 100%.</p>
      <p>A change in allele frequency from one generation to the next is what biologists mean by <b>evolution</b>. A steady trend suggests natural selection; small random wobbles are <b>genetic drift</b>, which is stronger when the population is small.</p>
    </Explain>
  </>;
}

const Al = ({ c, children }: { c: string; children: React.ReactNode }) => <b className="r-allele" style={{ borderColor: c }}>{children}</b>;

// ------------------------------------------------------------------ genotypes
function GenotypesTab({ days, common, locus, last }: { days: readonly DaySample[]; common: Common; locus: Locus; last: DaySample }) {
  const c = ALLELE_COLOR[locus], r = locus.toLowerCase();
  const names = { homozygousDominant: locus + locus, heterozygous: locus + r, homozygousRecessive: r + r };
  const series: Series<DaySample>[] = [
    { key: 'dd', label: names.homozygousDominant, color: c.dom, get: d => (d.population ? d.genotypes[locus].homozygousDominant : null), stack: true },
    { key: 'dr', label: names.heterozygous, color: c.het, get: d => (d.population ? d.genotypes[locus].heterozygous : null), stack: true },
    { key: 'rr', label: names.homozygousRecessive, color: c.rec, get: d => (d.population ? d.genotypes[locus].homozygousRecessive : null), stack: true },
  ];
  const gf = last.genotypes[locus], p = last.p[locus] ?? 0, q = 1 - p;
  const exp = { homozygousDominant: p * p, heterozygous: 2 * p * q, homozygousRecessive: q * q };
  const hetGap = gf.heterozygous - exp.heterozygous;
  const verdict = last.population < 10 ? 'There are too few skinks to compare fairly.'
    : Math.abs(hetGap) < 0.08 ? 'The island is close to Hardy-Weinberg balance for this gene.'
      : hetGap < 0 ? 'There are fewer mixed (heterozygous) skinks than expected. This can happen when relatives mate, or when parts of the island are isolated from each other.'
        : 'There are more mixed (heterozygous) skinks than expected. Selection may be favouring them, or the population was recently mixed.';
  return <>
    <p className="r-read">Right now <b>{pct(gf.homozygousDominant)}</b> are {names.homozygousDominant}, <b>{pct(gf.heterozygous)}</b> are {names.heterozygous} and <b>{pct(gf.homozygousRecessive)}</b> are {names.homozygousRecessive}.</p>
    <h3>Genotype shares over time</h3>
    <TimeChart {...common} data={days} series={series} yMax={1} yTicks={[0, 0.25, 0.5, 0.75, 1]} yFormat={pct} ariaLabel={`Shares of ${names.homozygousDominant}, ${names.heterozygous} and ${names.homozygousRecessive} skinks over time`} />
    <Legend items={series.map(s => ({ label: s.label, color: s.color, area: true }))} />
    <h3>Seen now vs Hardy-Weinberg</h3>
    <CompareBars rows={(['homozygousDominant', 'heterozygous', 'homozygousRecessive'] as const).map(k => ({
      label: names[k], color: k === 'homozygousDominant' ? c.dom : k === 'heterozygous' ? c.het : c.rec, observed: gf[k], expected: exp[k],
    }))} />
    <p className="r-key">{verdict}</p>
    <Explain>
      <p>A <b>genotype</b> is the pair of alleles a skink carries: two the same (<b>homozygous</b>, like {names.homozygousDominant} or {names.homozygousRecessive}) or one of each (<b>heterozygous</b>, {names.heterozygous}).</p>
      <p>The <b>Hardy-Weinberg principle</b> says that if mating is random and nothing else is acting, the shares should be p², 2pq and q², where p and q are the allele frequencies ({pct(p)} and {pct(q)} now). The outlined bars show those expected shares.</p>
      <p>A big gap between what we see and what we expect is a clue that something is going on: selection, inbreeding, or skinks only meeting their neighbours.</p>
    </Explain>
  </>;
}

// ------------------------------------------------------------------ traits
function TraitsTab({ days, common, locus, last }: { days: readonly DaySample[]; common: Common; locus: Locus; last: DaySample }) {
  const c = ALLELE_COLOR[locus], info = LOCUS_INFO[locus];
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  const series: Series<DaySample>[] = [
    { key: 'd', label: cap(info.dominant), color: c.dom, get: d => d.dominantTrait[locus], stack: true },
    { key: 'r', label: cap(info.recessive), color: c.rec, get: d => (d.dominantTrait[locus] == null ? null : 1 - d.dominantTrait[locus]!), stack: true },
  ];
  const shown = last.dominantTrait[locus] ?? 0, p = last.p[locus] ?? 0;
  const hidden = last.genotypes[locus].heterozygous;
  return <>
    <p className="r-read"><b>{pct(shown)}</b> of skinks look {info.dominant} and <b>{pct(1 - shown)}</b> look {info.recessive}. But only {pct(p)} of the alleles are {locus}: <b>{pct(hidden)}</b> of skinks look {info.dominant} while secretly carrying {locus.toLowerCase()}.</p>
    <h3>What the skinks look like</h3>
    <TimeChart {...common} data={days} series={series} yMax={1} yTicks={[0, 0.25, 0.5, 0.75, 1]} yFormat={pct} ariaLabel={`Share of ${info.dominant} and ${info.recessive} skinks over time`} />
    <Legend items={series.map(s => ({ label: s.label, color: s.color, area: true }))} />
    <h3>Looks vs genes, today</h3>
    <div className="r-split" role="img" aria-label={`${pct(shown)} look ${info.dominant}; ${pct(p)} of alleles are ${locus}`}>
      <div><span>Skinks that look {info.dominant}</span><span className="r-sbar"><i style={{ width: pct(shown), background: c.dom }} /><b>{pct(shown)}</b></span></div>
      <div><span>Alleles that are {locus}</span><span className="r-sbar"><i style={{ width: pct(p), background: c.dom }} /><b>{pct(p)}</b></span></div>
    </div>
    <Explain>
      <p>The <b>phenotype</b> is what a skink looks like. {cap(info.dominant)} is <b>dominant</b>: one {locus} allele is enough to make a skink {info.dominant}. {cap(info.recessive)} is <b>recessive</b>: a skink is only {info.recessive} if it has two {locus.toLowerCase()} alleles.</p>
      <p>That is why the {info.recessive} look can vanish for a while and then come back: {locus}{locus.toLowerCase()} carriers pass {locus.toLowerCase()} on without showing it. Selection can only act on what it can see, so recessive alleles can hide from it.</p>
    </Explain>
  </>;
}

// ------------------------------------------------------------------ diversity
function DiversityTab({ days, common, last, moments }: { days: readonly DaySample[]; common: Common; last: DaySample; moments: readonly Moment[] }) {
  const series: Series<DaySample>[] = [
    { key: 'he', label: 'Expected', color: 'var(--c-div)', get: d => (d.population ? d.he : null) },
    { key: 'ho', label: 'Observed', color: 'var(--ink2)', get: d => (d.population ? d.ho : null), dash: true },
  ];
  const poly = LOCI.filter(l => { const p = last.p[l]; return p != null && p > 0 && p < 1; }).length;
  const lost = moments.filter(m => m.kind === 'lost');
  const score = Math.round((last.he / 0.5) * 100);
  return <>
    <div className="r-tiles">
      <div><b>{score}%</b><span>diversity score</span></div>
      <div><b>{last.distinct}<small>/27</small></b><span>genotype combinations</span></div>
      <div><b>{poly}<small>/3</small></b><span>genes with both alleles</span></div>
    </div>
    <h3>Heterozygosity</h3>
    <TimeChart {...common} data={days} series={series} yMax={0.6} yTicks={[0, 0.1, 0.2, 0.3, 0.4, 0.5]} yFormat={v => v.toFixed(2)} endLabels reference={{ y: 0.5, label: '' }} ariaLabel={`Genetic diversity over time, now ${last.he.toFixed(2)}`} />
    <MarkerKey crash={common.markers?.some(m => m.kind === 'crash')} stress={common.markers?.some(m => m.kind === 'stress')} />
    {lost.length > 0 && <p className="r-key">Lost so far: {lost.map(m => m.title.replace('Allele ', '').replace(' lost', '')).join(', ')} (year {lost.map(m => yearOf(m.day)).join(', ')}).</p>}
    <Explain>
      <p><b>Genetic diversity</b> is how much variety there is in the population's genes. It is the raw material evolution works with: if a new danger arrives, a varied population is more likely to include some skinks that cope.</p>
      <p>The solid line is the <b>expected heterozygosity</b> (2pq, averaged over the three genes). It is highest, 0.5, when both alleles of every gene are equally common, and zero when every gene has only one allele left. The diversity score is this as a percentage of the maximum.</p>
      <p>The dashed line is the share of skinks that actually carry two different alleles. When a population crashes to a few survivors (a <b>bottleneck</b>), alleles can be lost by pure chance.</p>
    </Explain>
  </>;
}

// ------------------------------------------------------------------ timeline
const KIND_LABEL: Record<string, string> = { event: 'Event', mutation: 'Mutation', generation: 'Generation', lost: 'Allele lost', extinction: 'Extinction', bottleneck: 'Bottleneck', action: 'Your action' };
function TimelineTab({ moments, gens, lastDay, onPick }: { moments: readonly Moment[]; gens: readonly GenerationRow[]; lastDay: number; onPick: (day: number) => void }) {
  const span = Math.max(lastDay, DAYS_PER_YEAR);
  const years = Array.from({ length: Math.floor(span / DAYS_PER_YEAR) + 1 }, (_, i) => i * DAYS_PER_YEAR);
  const list = [...moments].reverse();
  const g = gens.filter(r => r.count > 0);
  return <>
    <p className="r-read">Day {Math.floor(lastDay) + 1}. {g.length - 1 === 1 ? <><b>1</b> generation has</> : <><b>{Math.max(0, g.length - 1)}</b> generations have</>} hatched since the founders arrived.</p>
    <div className="r-strip" role="img" aria-label={`Timeline of ${moments.length} moments over ${yearOf(lastDay)} years`}>
      <div className="r-strip-track">
        {years.map(y => <span key={y} className={'r-yr' + (y === 0 ? ' first' : '')} style={{ left: `${(y / span) * 100}%` }}>Year {yearOf(y)}</span>)}
        {moments.map((m, i) => (
          <button key={i} className={'r-pin ' + m.kind + (m.harsh ? ' harsh' : '')} style={{ left: `${(m.day / span) * 100}%` }} title={`${m.title}, ${readDay(m.day)}`} aria-label={`${m.title}, ${readDay(m.day)}`} onClick={() => onPick(m.day)} />
        ))}
        <span className="r-now" style={{ left: `${(lastDay / span) * 100}%` }} />
      </div>
    </div>
    <p className="r-key"><span className="k pin gen" /> generation <span className="k pin event" /> weather or food event <span className="k pin mutation" /> mutation <span className="k pin lost" /> allele lost{moments.some(m => m.kind === 'bottleneck') && <> <span className="k pin bottleneck" /> bottleneck</>}{moments.some(m => m.kind === 'action') && <> <span className="k pin action" /> you helped <span className="k pin action harsh" /> you made it harder</>}</p>
    <h3>Field notes</h3>
    {list.length === 0 ? <p className="r-empty">Nothing notable yet. Keep watching.</p> : (
      <ol className="r-notes">
        {list.map((m, i) => (
          <li key={i} className={m.kind + (m.harsh ? ' harsh' : '')}>
            <button onClick={() => onPick(m.day)} title="Show this moment on the population chart">
              <span className="r-when">{readDay(m.day)}</span>
              <span className="r-what"><b>{m.title}</b> <em>{KIND_LABEL[m.kind]}</em></span>
              <span className="r-det">{m.detail}</span>
            </button>
          </li>
        ))}
      </ol>
    )}
  </>;
}
