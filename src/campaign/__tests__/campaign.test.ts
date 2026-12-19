import { describe, expect, it } from 'vitest';
import { CYCLONE, SCENARIOS, scenarioById } from '../scenarios';
import { ResearchLog } from '../../research/log';
import { createRun, stepDays } from '../setup';
import { isUnlocked, loadProgress, recordResult, type KeyValueStore } from '../progress';
import { readPopulation } from '../campaign';
import { buildSummary, duration, type DayLike } from '../summary';
import type { ScenarioDef } from '../types';

const mem = (): KeyValueStore => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };

/** A tiny scenario for fast tests. */
const tiny = (over: Partial<ScenarioDef> = {}): ScenarioDef => ({
  ...SCENARIOS[0], id: 'newBeginning', durationDays: 6, script: [], setup: { founders: 20 },
  objectives: [
    { id: 'survive', label: 'Survive', kind: 'required', mode: 'hold', check: c => ({ done: c.day >= 6 && c.now.population > 0, progress: c.day / 6 }) },
    { id: 'big', label: 'Reach 999', kind: 'bonus', mode: 'latch', check: c => ({ done: c.now.population >= 999, progress: 0 }) },
  ],
  ...over,
});

describe('campaign run', () => {
  it('waits in the briefing until begin()', () => {
    const r = createRun(1, tiny());
    stepDays(r, 2);
    expect(r.campaign!.status).toBe('briefing');
    r.campaign!.begin();
    expect(r.campaign!.status).toBe('playing');
  });

  it('wins at the deadline when required objectives hold, and counts stars', () => {
    const r = createRun(2, tiny());
    r.campaign!.begin();
    stepDays(r, 7);
    const c = r.campaign!;
    expect(c.status).toBe('won');
    expect(c.stars()).toEqual({ survived: true, bonus: false, quiz: null });
    c.answerQuiz(c.def.quiz.answer);
    expect(c.starCount()).toBe(2);
    c.answerQuiz(3); // first answer stands
    expect(c.stars().quiz).toBe(true);
  });

  it('fails at the deadline when a required objective is missed', () => {
    const def = tiny({ objectives: [{ id: 'x', label: 'Reach 999 skinks', kind: 'required', mode: 'latch', check: () => ({ done: false, progress: 0 }) }] });
    const r = createRun(3, def);
    r.campaign!.begin();
    stepDays(r, 7);
    expect(r.campaign!.status).toBe('failed');
    expect(r.campaign!.failure).toMatch(/reach 999 skinks/);
    // the closing question can still be answered, but a loss earns no leaf and opens nothing
    const c = r.campaign!;
    c.answerQuiz(c.def.quiz.answer);
    expect(c.quizAnswer).toBe(c.def.quiz.answer);
    expect(c.stars()).toEqual({ survived: false, bonus: false, quiz: null });
    expect(c.starCount()).toBe(0);
  });

  it('scenario 1 pauses for the first hatchlings so the player can inspect one', () => {
    const r = createRun(5, scenarioById('newBeginning')!);
    r.campaign!.begin();
    let paused: { title: string } | undefined;
    for (let d = 0; d < 120 && !paused; d++) { stepDays(r, 1); paused = r.campaign!.drainNotices().find(n => n.pause); }
    expect(paused?.title).toBe('The first hatchlings');
  });

  it('runs scripted steps on their day and reports extinction', () => {
    const def = tiny({ durationDays: 50, script: [{ day: 3, run: a => { a.mark('before'); a.sim.cull(0, 0); a.announce('Gone', 'Everything died.'); } }] });
    const r = createRun(4, def);
    r.campaign!.begin();
    stepDays(r, 2);
    expect(r.campaign!.marks.before).toBeUndefined();
    stepDays(r, 3);
    expect(r.campaign!.marks.before.population).toBeGreaterThan(0);
    expect(r.campaign!.drainNotices()).toEqual([{ title: 'Gone', text: 'Everything died.' }]);
    expect(r.sim.extinct).toBe(true);
    expect(r.campaign!.status).toBe('extinct');
    expect(r.log.deathsByCause.event).toBeGreaterThan(0);
  });

  it('flags inspecting an island-born hatchling and a hidden recessive trait', () => {
    const r = createRun(5, SCENARIOS[0]);
    r.campaign!.begin();
    const founder = r.sim.organisms[0];
    r.campaign!.inspected(founder);
    expect(r.campaign!.flags.has('inspectedHatchling')).toBe(false);
    stepDays(r, 60);
    const young = r.sim.organisms.filter(o => o.motherId != null && o.stage !== 'egg');
    expect(young.length).toBeGreaterThan(0);
    for (const o of young) r.campaign!.inspected(o);
    expect(r.campaign!.flags.has('inspectedHatchling')).toBe(true);
    const hidden = young.some(o => { const m = r.sim.get(o.motherId)!, f = r.sim.get(o.fatherId)!; return (['colour', 'size', 'tail'] as const).some(k => o.phenotype[k] !== m.phenotype[k] && o.phenotype[k] !== f.phenotype[k]); });
    expect(r.campaign!.flags.has('hiddenTrait')).toBe(hidden);
  });

  it('the bottleneck cyclone leaves exactly 12 hatched skinks, chosen at random', () => {
    const r = createRun(6, scenarioById('bottleneck')!);
    r.campaign!.begin();
    stepDays(r, 24);
    expect(r.campaign!.marks.before.population).toBeGreaterThan(12);
    const after = readPopulation(r.sim).population;
    expect(after).toBeLessThanOrEqual(12 + 3); // eggs that survived may have hatched since
    expect(r.log.scripted.map(s => s.title)).toContain('The cyclone strikes');
  });

  it('the cyclone tells the renderer and the research timeline what happened', () => {
    const r = createRun(6, scenarioById('bottleneck')!);
    r.campaign!.begin();
    const research = new ResearchLog();
    for (let d = 0; d < 25; d++) { stepDays(r, 1); research.observe(r.sim); }
    const ev = r.sim.events.find(e => e.kind === 'catastrophe');
    expect(ev).toMatchObject({ kind: 'catastrophe', cause: 'cyclone', survivors: 12 });
    expect(Math.floor(ev!.day)).toBe(CYCLONE.strikeDay);
    // the cyclone's deaths come before it, so the renderer knows whom to sweep away
    const i = r.sim.events.indexOf(ev!);
    expect(r.sim.events.slice(0, i).filter(e => e.kind === 'death' && e.cause === 'event').length).toBeGreaterThan(0);
    const m = research.moments.find(x => x.kind === 'bottleneck')!;
    expect(m.title).toMatch(/down to 12$/);
    expect(m.detail).toMatch(/Genetic diversity went from 0\.\d\d to 0\.\d\d/);
  });

  it('a changing island warms gradually', () => {
    const r = createRun(7, scenarioById('changingIsland')!);
    r.campaign!.begin();
    stepDays(r, 90);
    const b = r.env.climateBias;
    expect(b.temp).toBeGreaterThan(1.2); expect(b.temp).toBeLessThan(1.8);
    expect(b.rain).toBeLessThan(0);
  });

  it('the first scenario keeps a hands-off player alive: only the inspect goals need the player', () => {
    for (const seed of [1, 2, 3]) {
      const r = createRun(seed, scenarioById('newBeginning')!);
      r.campaign!.begin();
      stepDays(r, 121);
      const v = r.campaign!.view();
      expect(r.sim.population, `seed ${seed}`).toBeGreaterThanOrEqual(20);
      expect(v.objectives.find(o => o.id === 'reach')!.done, `seed ${seed}`).toBe(true);
      expect(v.objectives.find(o => o.id === 'survive')!.done, `seed ${seed}`).toBe(true);
      expect(v.objectives.find(o => o.id === 'inspect')!.detail).toMatch(/young skink/);
    }
  }, 60_000);

  it('every scenario has a briefing, objectives of both kinds and a sound quiz', () => {
    for (const s of SCENARIOS) {
      expect(s.intro.length).toBeGreaterThan(0);
      expect(s.objectives.some(o => o.kind === 'required')).toBe(true);
      expect(s.objectives.some(o => o.kind === 'bonus')).toBe(true);
      expect(s.quiz.answer).toBeLessThan(s.quiz.options.length);
    }
    expect(SCENARIOS.map(s => s.title)).toEqual(['A New Beginning', 'The Long Dry Season', 'Population Bottleneck', 'A Changing Island']);
  });
});

describe('progress', () => {
  it('opens scenarios in order and keeps the best stars', () => {
    const s = mem();
    let p = loadProgress(s);
    expect(isUnlocked(p, 'newBeginning')).toBe(true);
    expect(isUnlocked(p, 'longDry')).toBe(false);
    p = recordResult('newBeginning', 2, s);
    recordResult('newBeginning', 1, s);
    p = loadProgress(s);
    expect(p.best.newBeginning).toBe(2);
    expect(isUnlocked(p, 'longDry')).toBe(true);
    expect(isUnlocked(p, 'bottleneck')).toBe(false);
  });
  it('survives corrupt storage', () => {
    const s = mem(); s.setItem('island-evolution.campaign', '{nope');
    expect(loadProgress(s).best).toEqual({});
  });
});

describe('extinction summary', () => {
  it('explains a run that died out', () => {
    const r = createRun(8, null);
    const days: DayLike[] = [];
    const sample = () => {
      const n = readPopulation(r.sim);
      const gs = r.sim.organisms.filter(o => o.stage !== 'egg').map(o => o.genotype);
      const p = (l: 'G' | 'L' | 'T') => gs.length ? gs.reduce((a, g) => a + (g[l][0] === l ? 1 : 0) + (g[l][1] === l ? 1 : 0), 0) / (2 * gs.length) : null;
      days.push({ day: Math.round(r.sim.day), population: n.population, he: n.diversity, p: { G: p('G'), L: p('L'), T: p('T') }, dominantTrait: { G: gs.length ? n.green : null, L: gs.length ? n.large : null, T: gs.length ? n.long : null } });
    };
    sample();
    r.env.triggerEvent('drought', r.sim.rng, { severity: 1, durationDays: 40 });
    stepDays(r, 30, sample);
    r.log.note('Test catastrophe', 'Almost everyone died.');
    r.sim.cull(3, 0);
    stepDays(r, 400, sample);
    if (!r.sim.extinct) { r.sim.cull(0, 0); stepDays(r, 2, sample); }
    expect(r.sim.extinct).toBe(true);
    const s = buildSummary(days, r.log);
    expect(s.headline).toMatch(/lasted/);
    expect(s.story[0]).toMatch(/peaked at \d+/);
    expect(s.factors.length).toBeGreaterThan(0);
    const share = s.factors.reduce((a, f) => a + f.share, 0); expect(share).toBeGreaterThan(0.5); expect(share).toBeLessThanOrEqual(1.0001);
    if (process.env.SHOW) console.log(JSON.stringify({ ...s, series: s.series.length }, null, 1));
    expect(s.events.some(e => e.kind === 'drought')).toBe(true);
    expect(s.diversity.text).toMatch(/diversity/);
    expect(s.traits.changes).toHaveLength(3);
    expect(s.series.length).toBeLessThanOrEqual(161);
  });
  it('calls a one-day wipe-out sudden, even when the last sample still had skinks', () => {
    const d = (day: number, population: number): DayLike => ({ day, population, he: 0.5, p: { G: 0.5, L: 0.5, T: 0.5 }, dominantTrait: { G: 0.7, L: 0.7, T: 0.7 } });
    const log = { deathsBetween: () => ({}), days: [], events: [], scripted: [], deathsByCause: {} } as unknown as Parameters<typeof buildSummary>[1];
    const s = buildSummary([d(0, 40), d(60, 80), d(120, 91), d(121, 89)], log);
    expect(s.story.join(' ')).not.toMatch(/gradual/);
    expect(s.story.join(' ')).toMatch(/91 skinks were lost/);
  });
  it('formats durations', () => {
    expect(duration(5)).toBe('5 days');
    expect(duration(120)).toBe('1 year');
    expect(duration(194)).toBe('1 year and 74 days');
  });
});
