/**
 * The end-of-run summary shown when the skinks die out: what happened, which
 * environmental factors contributed, how genetic diversity changed and which
 * traits became more or less common. Pure: built from the research log's daily
 * samples and the run log's death causes, climate and events.
 */
import { CLIMATE } from '../environment';
import type { DeathCause, EnvEventKind } from '../simulation/types';
import type { LoggedEvent, RunLog } from './runLog';

/** The fields of the research log's DaySample this summary reads. */
export interface DayLike {
  day: number;
  population: number;
  he: number;
  p: { G: number | null; L: number | null; T: number | null };
  dominantTrait: { G: number | null; L: number | null; T: number | null };
}

export interface Factor { title: string; detail: string; share: number }
export interface TraitChange { trait: string; from: number; to: number; rising: string; text: string }

export interface EndSummary {
  headline: string;
  story: string[];
  factors: Factor[];
  diversity: { start: number; peak: number; end: number; text: string; lost: string[] };
  traits: { changes: TraitChange[]; note: string };
  series: { day: number; population: number; he: number }[];
  events: (LoggedEvent & { label: string })[];
  stats: { days: number; peak: number; peakDay: number; lastDay: number };
}

const EVENT_LABEL: Record<EnvEventKind, string> = {
  drought: 'Drought', heavyRain: 'Heavy rain', coldSnap: 'Cold snap', heatwave: 'Heatwave', wildfire: 'Wildfire', foodBoom: 'Insect boom', foodCrash: 'Insect crash',
};

const CAUSE: Record<DeathCause, { title: string; detail: string }> = {
  starvation: { title: 'Hunger', detail: 'Skinks could not find enough insects to eat.' },
  exposure: { title: 'Accidents and disease', detail: 'Everyday dangers that strike skinks whatever their traits, more often when they are crowded or weak.' },
  predation: { title: 'Birds of prey', detail: 'Skinks that stood out against the ground were easier to spot.' },
  fire: { title: 'Wildfire', detail: 'Fire swept through; long-tailed skinks climbed clear more often.' },
  cold: { title: 'Cold', detail: 'Cold weather slowed and killed skinks without shelter.' },
  heat: { title: 'Heat', detail: 'Hot, exposed ground overheated skinks.' },
  oldAge: { title: 'Old age', detail: 'Older skinks died and too few young hatched to replace them.' },
  event: { title: 'Natural disaster', detail: 'A sudden catastrophe killed skinks regardless of their traits.' },
  eggFailed: { title: 'Failed eggs', detail: 'Eggs failed before hatching.' },
};

const TRAITS = [
  { l: 'G', dom: 'green', rec: 'brown', name: 'Colour', allele: ['G', 'g'] },
  { l: 'L', dom: 'large', rec: 'small', name: 'Size', allele: ['L', 'l'] },
  { l: 'T', dom: 'long-tailed', rec: 'short-tailed', name: 'Tail', allele: ['T', 't'] },
] as const;

const pct = (v: number) => `${Math.round(v * 100)}%`;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** "1 year and 74 days" style duration. */
export function duration(days: number): string {
  const y = Math.floor(days / 120), d = Math.round(days - y * 120);
  if (!y) return plural(d, 'day');
  return d ? `${plural(y, 'year')} and ${plural(d, 'day')}` : plural(y, 'year');
}

function downsample<T>(xs: T[], max: number): T[] {
  if (xs.length <= max) return xs;
  const step = xs.length / max, out: T[] = [];
  for (let i = 0; i < max; i++) out.push(xs[Math.floor(i * step)]);
  out.push(xs[xs.length - 1]);
  return out;
}

export function buildSummary(days: readonly DayLike[], log: Pick<RunLog, 'deathsBetween' | 'days' | 'events' | 'scripted' | 'deathsByCause'>): EndSummary {
  const first = days[0];
  const last = days[days.length - 1];
  const lastDay = last?.day ?? 0;
  let peak = first, peakIdx = 0;
  days.forEach((d, i) => { if (d.population >= peak.population) { peak = d; peakIdx = i; } });
  // a reference point near the end with enough skinks for shares to mean something
  const alive = days.filter(d => d.population > 0);
  const ref = [...alive].reverse().find(d => d.population >= 5) ?? alive[alive.length - 1] ?? first;
  const lastAlive = alive[alive.length - 1] ?? first;
  const lastPair = [...alive].reverse().find(d => d.population >= 2) ?? lastAlive;

  // ---------------------------------------------------------------- what happened
  const story: string[] = [];
  story.push(`${first.population} skinks began the run. The population peaked at ${peak.population} on day ${peak.day}, then fell to zero by day ${lastDay}.`);
  const declineDays = lastDay - peak.day;
  if (declineDays > 0) {
    // the samples can stop before the last death: count the fall to zero at the end too
    const tail = days.slice(peakIdx);
    if ((tail[tail.length - 1]?.population ?? 0) > 0) tail.push({ ...tail[tail.length - 1], day: lastDay, population: 0 });
    const crashes = tail.reduce((worst, d, i, a) => {
      const prev = a[Math.max(0, i - 10)];
      const drop = prev.population - d.population;
      return drop > worst.drop ? { drop, day: d.day } : worst;
    }, { drop: 0, day: 0 });
    story.push(crashes.drop >= Math.max(6, peak.population * 0.3)
      ? `The worst of it came around day ${crashes.day}, when ${crashes.drop} skinks were lost in ten days.`
      : `The decline was gradual, over ${duration(declineDays)}.`);
  }
  for (const s of log.scripted.filter(s => s.day >= peak.day - 30)) story.push(`Day ${s.day}: ${s.title.toLowerCase()}. ${s.text}`);

  // ---------------------------------------------------------------- environmental factors
  const from = Math.max(0, peak.day - 10);
  const deaths = log.deathsBetween(from, lastDay + 1);
  const total = Object.values(deaths).reduce((a, b) => a + (b ?? 0), 0) || 1;
  const window = log.days.filter(d => d.day >= from);
  const meanRain = window.length ? window.reduce((a, d) => a + d.rainfallMm, 0) / window.length : CLIMATE.meanRain;
  const meanTemp = window.length ? window.reduce((a, d) => a + d.temperature, 0) / window.length : CLIMATE.meanTemp;
  const during = log.events.filter(e => e.endDay >= from && e.startDay <= lastDay + 1);
  const factors: Factor[] = Object.entries(deaths)
    .filter(([, n]) => (n ?? 0) > 0)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .slice(0, 3)
    .map(([cause, n]) => {
      const c = CAUSE[cause as DeathCause];
      let detail = c.detail;
      if (cause === 'starvation') {
        const dry = during.filter(e => e.kind === 'drought' || e.kind === 'foodCrash' || e.kind === 'wildfire').map(e => EVENT_LABEL[e.kind].toLowerCase());
        if (meanRain < CLIMATE.meanRain * 0.7) detail += ` Rain averaged ${meanRain.toFixed(1)} mm a day while numbers fell, well below the normal ${CLIMATE.meanRain.toFixed(1)}, so less grew.`;
        if (dry.length) detail += ` A ${[...new Set(dry)].join(' and ')} cut the food supply.`;
      }
      if ((cause === 'heat' || cause === 'cold') && (meanTemp > CLIMATE.meanTemp + 3 || meanTemp < CLIMATE.meanTemp - 3)) detail += ` It averaged ${meanTemp.toFixed(0)} °C, ${meanTemp > CLIMATE.meanTemp ? 'hotter' : 'colder'} than usual.`;
      return { title: c.title, detail, share: (n ?? 0) / total };
    });
  const evNames = during.filter(e => e.kind !== 'foodBoom').map(e => `${EVENT_LABEL[e.kind].toLowerCase()} (from day ${Math.round(e.startDay)})`);
  if (evNames.length) factors.push({ title: 'Events during the decline', detail: cap([...new Set(evNames)].slice(0, 4).join(', ')) + '.', share: 0 });

  // ---------------------------------------------------------------- diversity
  const lost: string[] = [];
  for (const t of TRAITS) {
    const p = lastPair.p[t.l];
    if (p === 0) lost.push(`${t.allele[0]} (${t.dom})`);
    else if (p === 1) lost.push(`${t.allele[1]} (${t.rec})`);
  }
  const dStart = first.he, dEnd = lastPair.he;
  let dText = dEnd < dStart - 0.03
    ? `Genetic diversity fell from ${dStart.toFixed(2)} to ${dEnd.toFixed(2)} (the scale runs from 0 to 0.5). `
    : `Genetic diversity held at about ${dEnd.toFixed(2)} (the scale runs from 0 to 0.5) until the very end. `;
  dText += lastPair.population < 15
    ? `As numbers dwindled, chance decided which alleles were passed on. This is genetic drift, and it is strongest in small populations.`
    : `Diversity changes slowly while a population is large.`;
  if (lost.length) dText += ` By day ${lastPair.day}, with ${plural(lastPair.population, 'skink')} left, the ${lost.length === 1 ? 'allele' : 'alleles'} ${lost.join(', ')} had been lost.`;

  // ---------------------------------------------------------------- traits
  const changes: TraitChange[] = [];
  for (const t of TRAITS) {
    const a = first.dominantTrait[t.l], b = ref.dominantTrait[t.l];
    if (a == null || b == null) continue;
    const up = b >= a;
    const rising = up ? t.dom : t.rec, fromS = up ? a : 1 - a, toS = up ? b : 1 - b;
    const moved = Math.abs(b - a) >= 0.05;
    changes.push({
      trait: t.name, from: fromS, to: toS, rising,
      text: moved ? `${cap(rising)} skinks became more common: ${pct(fromS)} to ${pct(toS)}.` : `${cap(t.dom)} and ${t.rec} skinks stayed in about the same proportions (${pct(a)} ${t.dom}).`,
    });
  }
  changes.sort((x, y) => Math.abs(y.to - y.from) - Math.abs(x.to - x.from));
  const note = ref.population < 15
    ? `Compared with the start and day ${ref.day}, when ${ref.population} were left. With so few skinks, some of these changes may be chance rather than selection.`
    : `Compared with the start and day ${ref.day}, when ${ref.population} skinks were alive. Changes that match the conditions (like brown skinks on dry, brown ground) suggest natural selection.`;

  return {
    headline: `The skinks of Calder Island lasted ${duration(lastDay)}`,
    story, factors,
    diversity: { start: dStart, peak: peak.he, end: dEnd, text: dText, lost },
    traits: { changes, note },
    series: downsample(days.map(d => ({ day: d.day, population: d.population, he: d.he })), 160),
    events: log.events.filter(e => e.kind !== 'foodBoom').map(e => ({ ...e, label: EVENT_LABEL[e.kind] })),
    stats: { days: lastDay, peak: peak.population, peakDay: peak.day, lastDay },
  };
}
