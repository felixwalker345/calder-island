/**
 * The four survival campaign scenarios. Each one teaches through what the
 * player sees happen, never by changing genes: scripts only change the island
 * (weather, climate, a random catastrophe) and selection does the rest.
 */
import type { ObjectiveDef, PopulationReading, ScenarioContext, ScenarioDef } from './types';

/** Scenario 3's cyclone: the warning and the strike day. The renderer reads these to show the storm coming in. */
export const CYCLONE = { warnDay: 8, strikeDay: 23 } as const;

const pct = (v: number) => `${Math.round(v * 100)}%`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ------------------------------------------------------------------ objective builders

function surviveUntil(days: number): ObjectiveDef {
  return {
    id: 'survive', label: `Keep the skinks alive for ${days >= 120 && days % 120 === 0 ? plural(days / 120, 'year') : plural(days, 'day')}`,
    kind: 'required', mode: 'hold',
    check: c => ({ done: c.day >= days && c.now.population > 0, progress: Math.min(1, c.day / days), detail: `Day ${Math.min(c.day, days)} of ${days}` }),
  };
}

function reach(n: number, opts: { after?: number; label?: string; id?: string; hint?: string } = {}): ObjectiveDef {
  const after = opts.after ?? 0;
  return {
    id: opts.id ?? 'reach', label: opts.label ?? `Grow the population to ${n} skinks`, kind: 'required', mode: 'latch', hint: opts.hint,
    check: c => {
      if (c.day < after) return { done: false, progress: 0, detail: `From day ${after}` };
      const best = c.peakSince(after);
      return { done: best >= n, progress: Math.min(1, c.now.population / n), detail: `${c.now.population} of ${n}` };
    },
  };
}

function endWith(n: number): ObjectiveDef {
  return {
    id: 'endWith', label: `Finish with at least ${n} skinks`, kind: 'required', mode: 'hold',
    hint: 'Checked on the last day.',
    check: c => ({ done: c.now.population >= n, progress: Math.min(1, c.now.population / n), detail: `${c.now.population} now` }),
  };
}

const TRAITS = [
  { k: 'green', up: 'Green', down: 'Brown' },
  { k: 'large', up: 'Large', down: 'Small' },
  { k: 'long', up: 'Long-tailed', down: 'Short-tailed' },
] as const;

/** The biggest change in a visible trait since a mark, in words. */
export function biggestTraitShift(from: PopulationReading, to: PopulationReading): { shift: number; text: string } {
  let best = { shift: 0, text: '' };
  for (const t of TRAITS) {
    const d = to[t.k] - from[t.k];
    if (Math.abs(d) > Math.abs(best.shift)) {
      const rising = d > 0 ? t.up : t.down, a = d > 0 ? from[t.k] : 1 - from[t.k], b = d > 0 ? to[t.k] : 1 - to[t.k];
      best = { shift: d, text: `${rising} skinks ${pct(a)} to ${pct(b)}` };
    }
  }
  return best;
}

function traitShift(id: string, mark: string, points: number, label: string, hint: string): ObjectiveDef {
  return {
    id, label, kind: 'bonus', mode: 'latch', hint,
    check: c => {
      const from = c.marks[mark];
      if (!from) return { done: false, progress: 0 };
      if (c.now.population < 6) return { done: false, progress: 0, detail: 'Too few skinks to tell' };
      const s = biggestTraitShift(from, c.now);
      return { done: Math.abs(s.shift) >= points, progress: Math.min(1, Math.abs(s.shift) / points), detail: s.text || 'No change yet' };
    },
  };
}

function flag(id: string, f: string, label: string, hint: string, kind: 'required' | 'bonus' = 'bonus'): ObjectiveDef {
  return { id, label, kind, mode: 'latch', hint, check: c => ({ done: c.flags.has(f), progress: c.flags.has(f) ? 1 : 0 }) };
}

/** Living skinks that hatched on the island (they have parents to compare with). */
function islandBorn(c: ScenarioContext): number {
  let n = 0;
  for (const o of c.sim.organisms) if (o.alive && o.stage !== 'egg' && o.motherId != null) n++;
  return n;
}

function inspectHatchling(): ObjectiveDef {
  return {
    id: 'inspect', label: 'Inspect a skink that hatched on the island', kind: 'required', mode: 'latch',
    hint: 'Click a small skink to open its card. It shows its parents and the alleles it inherited.',
    check: c => {
      if (c.flags.has('inspectedHatchling')) return { done: true, progress: 1 };
      const n = islandBorn(c);
      return { done: false, progress: 0, detail: n ? `${plural(n, 'young skink')} on the island now: click one` : 'No hatchlings yet. The first eggs hatch in early summer.' };
    },
  };
}

function neverBelow(n: number, after: number): ObjectiveDef {
  return {
    id: 'neverBelow', label: `Never let numbers fall below ${n}`, kind: 'bonus', mode: 'hold',
    hint: 'Small populations lose variation by chance.',
    check: (c: ScenarioContext) => { const low = c.lowSince(after); return { done: low >= n, progress: low >= n ? 1 : 0, detail: `Lowest so far: ${low}` }; },
  };
}

// ------------------------------------------------------------------ scenarios

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'newBeginning', number: 1, title: 'A New Beginning', tagline: 'Twenty skinks wash ashore on a raft of driftwood.',
    intro: [
      'A storm has carried a handful of skinks to Calder Island. There is food and shelter, but twenty animals is a fragile start.',
      'Help them settle in. Then look closely at their young: every hatchling inherits one allele of each gene from each parent.',
    ],
    concepts: ['Variation', 'Inheritance', 'Dominant and recessive alleles'],
    // The gentle first island: no random storms, droughts or heatwaves (scripted
    // events and the seasons still run), and enough founders that a first-time
    // player is not one bad winter from extinction. Hazards arrive in scenario 2.
    // The harsh actions are held back too: this scenario is about inheritance, and
    // twenty founders cannot take deliberate pressure. They unlock from scenario 2.
    setup: { founders: 20, points: 60, env: { randomEvents: false, stressors: false } },
    durationDays: 120,
    objectives: [
      reach(30, { hint: 'Skinks breed in spring and summer. Food drops near the skinks help mothers lay bigger clutches.' }),
      inspectHatchling(),
      { ...surviveUntil(120), hint: 'Winter is lean, but well-fed skinks can wait it out.' },
      { ...flag('hidden', 'hiddenTrait', 'Find a skink with a trait neither parent shows', 'Two green parents can have a brown baby. Open young skinks and compare them with their parents.'),
        check: c => ({ done: c.flags.has('hiddenTrait'), progress: c.flags.has('hiddenTrait') ? 1 : 0, detail: c.flags.has('hiddenTrait') ? undefined : `${plural(islandBorn(c), 'young skink')} to check` }) },
    ],
    script: [
      { day: 2, run: a => a.announce('Settling in', 'Skinks breed in spring and summer. Their eggs hatch after about twelve days.') },
    ],
    daily: a => {
      if (a.marks.firstHatch || islandBorn(a) === 0) return;
      a.mark('firstHatch');
      a.announce('The first hatchlings', 'Baby skinks have hatched on the island. Click one to see which parents it came from and which alleles it inherited.', { pause: true });
    },
    quiz: {
      question: 'Two green skinks have a brown hatchling. What does that tell you about the parents?',
      options: ['Both carry a hidden brown allele (Gg)', 'The hatchling changed colour to match the ground', 'One parent must be brown underneath', 'Brown is the dominant allele'],
      answer: 0,
      explain: 'Green (G) is dominant, so a Gg skink looks green but carries g. Two Gg parents have a 1 in 4 chance of each hatchling being gg, which is brown.',
    },
    reward: { title: 'Field note: hidden alleles', text: 'A recessive allele can hide in green skinks for generations and reappear when two carriers breed. Genotype is what an animal carries; phenotype is what you see.' },
  },
  {
    id: 'longDry', number: 2, title: 'The Long Dry Season', tagline: 'The rains are failing. The grass is turning to straw.',
    intro: [
      'Forecasters on the mainland warn of a dry year. Rainfall will fall well below normal, and a long drought is likely in summer.',
      'You cannot make it rain for long, but you can help the skinks through. As food runs short, watch which skinks survive best: compare the large ones with the small.',
    ],
    concepts: ['Natural selection', 'Body size and food', 'Changing trait frequencies'],
    setup: { founders: 30 },
    durationDays: 240,
    objectives: [
      surviveUntil(240),
      endWith(50),
      traitShift('shift', 'dry', 0.1, 'See a trait become 10 points more or less common', 'Compare the skinks now with when the rains failed. Body size is the trait to watch.'),
      neverBelow(20, 0),
    ],
    script: [
      { day: 0, run: a => a.mark('start') },
      { day: 15, run: a => { a.mark('dry'); a.env.setClimateBias({ rain: -0.9 }); a.announce('The rains are failing', 'Rainfall will stay far below normal for months. Food will grow more slowly.'); } },
      { day: 35, run: a => { a.env.triggerEvent('drought', a.sim.rng, { severity: 1, durationDays: 80 }); } },
      { day: 200, run: a => { a.env.setClimateBias({ rain: 0 }); a.announce('The rains return', 'Clouds roll in from the west. The island will slowly green again.'); } },
    ],
    quiz: {
      question: 'In a long drought, small skinks often become more common. What is the best explanation?',
      options: ['Skinks shrank so that they needed less food', 'Small skinks need less food, so more of them survived the hungry months to breed', 'The drought caused mutations to small', 'Large skinks chose not to breed'],
      answer: 1,
      explain: 'No skink changed its size. A large skink needs about half as much food again as a small one, so when food ran short, more large skinks starved. More small skinks lived to breed, so the small allele (l) became more common: that is natural selection.',
    },
    reward: { title: 'Field note: selection', text: 'Selection acts on what already exists. The environment changes which skinks survive and breed, and so which alleles are passed on. No trait is best everywhere: when food is plentiful, large skinks lay more eggs and can come out ahead. Colour matters too, as brown hides better on straw, but its effect is weaker here and does not show in every run.' },
  },
  {
    id: 'bottleneck', number: 3, title: 'Population Bottleneck', tagline: 'A cyclone is coming. Not everyone will make it.',
    intro: [
      'The population is thriving. But a cyclone is forming out at sea, and it will strike the island within weeks.',
      'Survivors will be a matter of luck, not fitness. Afterwards, nurse the few that remain back to a healthy population, and look at what happened to their genetic diversity.',
    ],
    concepts: ['Population bottlenecks', 'Genetic drift', 'Genetic diversity'],
    setup: { founders: 50 },
    durationDays: 300,
    objectives: [
      surviveUntil(300),
      reach(30, { after: 26, id: 'recover', label: 'Recover to 30 skinks after the cyclone', hint: 'Food and shelter help survivors breed.' }),
      flag('investigate', 'researchAfterCyclone', 'Check genetic diversity in the field notes after the cyclone', 'Open the field notes and compare diversity before and after.'),
      {
        id: 'variable', label: 'Still have both alleles of every gene at the end', kind: 'bonus', mode: 'hold',
        hint: 'Drift can wipe out an allele by chance in a small population.',
        check: c => ({ done: c.now.variableGenes === 3, progress: c.now.variableGenes / 3, detail: `${c.now.variableGenes} of 3 genes variable` }),
      },
    ],
    script: [
      { day: 0, run: a => a.mark('start') },
      { day: CYCLONE.warnDay, run: a => a.announce('Cyclone warning', 'A cyclone will reach the island in about two weeks. Nothing can stop it.') },
      { day: 22, run: a => { a.mark('before'); a.env.triggerEvent('heavyRain', a.sim.rng, { severity: 0.9, durationDays: 4 }); } },
      {
        day: CYCLONE.strikeDay, run: a => {
          const before = a.now.population;
          a.sim.cull(12);
          a.announce('The cyclone strikes', `Wind and floodwater sweep the island. Only 12 of ${before} skinks survived, chosen by chance alone.`);
        },
      },
      { day: 25, run: a => a.mark('after') },
    ],
    quiz: {
      question: 'A cyclone like this one usually leaves the island with less genetic diversity. Why?',
      options: ['The survivors had the best genes for storms', 'The few survivors carried only a random sample of the old gene pool', 'The cyclone damaged the skinks’ DNA', 'Diversity always falls in winter'],
      answer: 1,
      explain: 'The cyclone killed at random. A handful of survivors carry only some of the alleles the population had, by chance. That is a bottleneck, and in the small population that follows, drift keeps shuffling allele frequencies.',
    },
    reward: { title: 'Field note: bottlenecks and drift', text: 'When a population crashes, the survivors are a chance sample. Diversity drops, and in small populations allele frequencies wander randomly from generation to generation. Even a recovered population can stay less diverse for a long time.' },
  },
  {
    id: 'changingIsland', number: 4, title: 'A Changing Island', tagline: 'Year by year, the island grows warmer and drier.',
    intro: [
      'Over the next four years Calder Island will slowly warm by about six degrees and lose two thirds of its rain. Wildfires will become more common.',
      'Keep the skinks going through the change. Watch which traits rise and fall, and which changes are selection and which are just chance.',
    ],
    concepts: ['Adaptation', 'Natural selection', 'Genetic drift'],
    setup: { founders: 40 },
    durationDays: 480,
    objectives: [
      surviveUntil(480),
      endWith(125),
      traitShift('shift', 'start', 0.15, 'See a trait shift 15 points over the four years', 'Selection is slow: it takes generations.'),
      {
        id: 'generations', label: 'Reach generation 3', kind: 'bonus', mode: 'latch',
        hint: 'Each new generation is another round of selection.',
        check: c => ({ done: c.now.generation >= 3, progress: Math.min(1, c.now.generation / 3), detail: `Generation ${c.now.generation}` }),
      },
    ],
    script: [
      { day: 0, run: a => a.mark('start') },
      { day: 60, run: a => a.announce('A warming trend', 'Each year will be a little hotter and drier than the last.') },
      { day: 240, run: a => { a.mark('halfway'); a.announce('Halfway', 'Two years in. Compare the skinks with the ones you started with.'); } },
    ],
    daily: a => {
      const k = Math.min(1, a.day / 360);
      a.env.setClimateBias({ temp: +(6 * k).toFixed(2), rain: +(-0.65 * k).toFixed(3) });
    },
    quiz: {
      question: 'Which of these is evidence of natural selection rather than genetic drift?',
      options: ['A trait changes in the same direction every time the experiment is repeated', 'An allele disappears from a tiny population', 'Trait frequencies wander up and down at random', 'A rare mutation appears in one egg'],
      answer: 0,
      explain: 'Selection is directional: the same environment favours the same traits, so repeated runs change in the same way. Drift is random, so its direction differs between runs and is strongest in small populations.',
    },
    reward: { title: 'Field note: adaptation', text: 'A population adapts when selection, over many generations, makes helpful alleles more common. It cannot plan ahead: if the island changes faster than generations turn over, a population may not keep up.' },
  },
];

export const scenarioById = (id: string) => SCENARIOS.find(s => s.id === id);
