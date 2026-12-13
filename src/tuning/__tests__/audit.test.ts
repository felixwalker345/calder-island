// Tuning audit report: AUDIT=scenarios|actions|genetics|traits [SEEDS=10] [OVERRIDES='{"id":v}'] npx vitest run src/tuning/__tests__/audit --disableConsoleIntercept
// A deeper companion to the calibration report. Nothing here runs in the normal test suite.
//  scenarios  every campaign scenario unaided, with per-trait shifts and the lowest population
//  actions    each player action used once, against the same seed without it, in a calm sandbox and mid-drought
//  genetics   Mendelian ratios, Hardy-Weinberg and drift inside the live simulation (no selection)
//  traits     which form of each trait the fitness model favours, habitat by habitat, over three sandbox years
import { it } from 'vitest';
import { SCENARIOS, scenarioById } from '../../campaign/scenarios';
import { createRun, stepDays, type RunParts } from '../../campaign/setup';
import { INTERVENTIONS } from '../../environment/config';
import { compareTraits } from '../../environment/selection';
import { createEnvironment } from '../../environment';
import { Simulation } from '../../simulation/simulation';
import type { InterventionKind, LandHabitat } from '../../environment/types';
import type { Organism } from '../../simulation/types';
import { applyOverrides, resetAll } from '../registry';

const SEEDS = Number(process.env.SEEDS ?? 10);
const OVR = JSON.parse(process.env.OVERRIDES ?? '{}');
const PART = process.env.AUDIT ?? '';
const LAND: LandHabitat[] = ['woodland', 'grassland', 'uplands', 'wetland', 'beach'];

const living = (r: RunParts) => r.sim.organisms.filter(o => o.alive && o.stage !== 'egg');
function shares(os: Organism[]) {
  const n = Math.max(1, os.length);
  return {
    brown: os.filter(o => o.phenotype.colour === 'brown').length / n,
    small: os.filter(o => o.phenotype.size === 'small').length / n,
    short: os.filter(o => o.phenotype.tail === 'short').length / n,
  };
}
const f2 = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(2);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map(x => (x - m) ** 2))); };

/**
 * A simple helpful player (HELP=1): in hot weather it piles logs and stones in the busiest habitat,
 * in a drought it diverts the stream there; otherwise it scatters food there in the breeding season and replants after fire.
 * It never uses a stressor.
 */
const HELP = !!process.env.HELP;
const helpLog: Record<string, number> = {};
function helper(r: RunParts) {
  const h = busiest(r);
  const env = r.env;
  const snap = env.snapshot();
  const dry = snap.activeEvents.some(e => e.kind === 'drought' || e.kind === 'heatwave') || snap.habitats[h].moisture < 0.2;
  const breeding = snap.season === 'spring' || snap.season === 'summer';
  const tryAct = (kind: InterventionKind, habitat?: LandHabitat) => {
    const res = env.applyIntervention({ kind, habitat } as never);
    if (process.env.HELP_LOG) helpLog[`${kind} ${res.ok ? 'ok' : res.reason}`] = (helpLog[`${kind} ${res.ok ? 'ok' : res.reason}`] ?? 0) + 1;
    return res.ok;
  };
  if (env.fitnessContextIn(h).temperature > 27 && tryAct('buildShelter', h)) return;
  if (dry && tryAct('irrigate', h)) return;
  if (snap.habitats[h].vegetation < 0.3 && tryAct('restoreVegetation', h)) return;
  // food is cheap and quick: keep enough points back for shelter and water
  if ((breeding || snap.habitats[h].food < 0.3) && snap.interventionPoints >= 40) tryAct('supplementFood', h);
}

it.runIf(PART === 'scenarios')('audit: scenarios', () => {
  const out: string[] = [`overrides ${JSON.stringify(OVR)}${HELP ? ' with a helpful player' : ''}`];
  for (const def of SCENARIOS.filter(s => !process.env.ONLY || s.id === process.env.ONLY)) {
    let wins = 0; const lows: number[] = [], ends: number[] = [];
    const d: Record<string, number[]> = { brown: [], small: [], short: [] };
    const markDay = def.id === 'longDry' ? 15 : def.id === 'bottleneck' ? 25 : 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      resetAll(); applyOverrides(OVR);
      const r = createRun(seed, def); r.campaign!.begin();
      let at = shares(living(r)), low = r.sim.population;
      stepDays(r, def.durationDays + 1, rr => {
        if (HELP) helper(rr);
        if (Math.round(rr.env.day) === markDay) at = shares(living(rr));
        if (rr.env.day > 2) low = Math.min(low, rr.sim.population);
      });
      const end = shares(living(r));
      for (const k of Object.keys(d) as (keyof typeof end)[]) d[k].push(end[k] - at[k]);
      const v = r.campaign!.view(); if (v.status === 'won') wins++;
      lows.push(low); ends.push(r.sim.population);
    }
    out.push(`${def.id.padEnd(15)} won ${wins}/${SEEDS} | end ${mean(ends).toFixed(0)}±${sd(ends).toFixed(0)} (min ${Math.min(...ends)}) | lowest ${mean(lows).toFixed(0)} | shift from day ${markDay}: ` +
      Object.entries(d).map(([k, xs]) => `${k} ${f2(mean(xs))}±${sd(xs).toFixed(2)}`).join(', '));
  }
  resetAll();
  if (process.env.HELP_LOG) out.push(JSON.stringify(helpLog));
  console.log(out.join('\n'));
}, 1_800_000);

/** Pick the habitat holding the most skinks (beach excluded). */
function busiest(r: RunParts): LandHabitat {
  const n: Record<string, number> = {};
  for (const o of living(r)) n[o.habitat] = (n[o.habitat] ?? 0) + 1;
  return (LAND.filter(h => h !== 'beach').sort((a, b) => (n[b] ?? 0) - (n[a] ?? 0))[0]);
}

it.runIf(PART === 'actions')('audit: player actions', () => {
  const ctx = process.env.CTX ?? 'calm';
  // calm: a settled sandbox island in its second spring. drought: The Long Dry, a week into its drought.
  const scenario = ctx === 'drought' ? scenarioById('longDry')! : null;
  const day0 = ctx === 'drought' ? 42 : 150;
  const horizon = 60;
  const kinds = (process.env.KINDS?.split(',') ?? ['none', ...Object.keys(INTERVENTIONS)]) as (InterventionKind | 'none')[];
  const out: string[] = [`context ${ctx}: action on day ${day0} in the busiest habitat, measured over ${horizon} days, ${SEEDS} seeds`];
  const base: Record<number, { pop: number[]; local: number[]; brown: number; food: number; veg: number; moist: number; shelter: number; ground: number }> = {};
  for (const kind of kinds) {
    const popD: number[] = [], localD: number[] = [], pop30: number[] = [];
    const m = { food: [] as number[], veg: [] as number[], moist: [] as number[], shelter: [] as number[], ground: [] as number[], brown: [] as number[] };
    for (let seed = 1; seed <= SEEDS; seed++) {
      resetAll(); applyOverrides(OVR);
      const r = createRun(seed, scenario); r.campaign?.begin();
      stepDays(r, day0);
      const h = busiest(r);
      if (kind !== 'none') {
        (r.env as unknown as { s: { points: number } }).s.points = 999;
        const res = r.env.applyIntervention({ kind, habitat: INTERVENTIONS[kind].targetsHabitat ? h : undefined } as never);
        if (!res.ok) throw new Error(`${kind}: ${res.reason}`);
      }
      const track = { food: 0, veg: 0, moist: 0, shelter: 0, ground: 0, n: 0 };
      // compare like with like: the baseline is averaged over the same days the action lasts
      const dur = Math.min(horizon, kind === 'none' ? Number(process.env.WINDOW ?? 30) : INTERVENTIONS[kind].durationDays);
      let p30 = 0, local = 0;
      stepDays(r, horizon, rr => {
        const t = Math.round(rr.env.day) - day0;
        if (t <= dur) {
          const c = rr.env.fitnessContextIn(h);
          track.food += c.food; track.veg += c.vegetation; track.moist += c.moisture; track.shelter += c.shelter; track.ground += c.groundColour; track.n++;
        }
        if (t === 30) p30 = rr.sim.population;
      });
      local = living(r).filter(o => o.habitat === h).length;
      const vals = { pop: r.sim.population, p30, local, food: track.food / track.n, veg: track.veg / track.n, moist: track.moist / track.n, shelter: track.shelter / track.n, ground: track.ground / track.n, brown: shares(living(r)).brown };
      if (kind === 'none') base[seed] = { pop: [vals.p30, vals.pop], local: [vals.local], brown: vals.brown, food: vals.food, veg: vals.veg, moist: vals.moist, shelter: vals.shelter, ground: vals.ground };
      else {
        const b = base[seed];
        if (!b) continue;
        pop30.push(vals.p30 - b.pop[0]); popD.push(vals.pop - b.pop[1]); localD.push(vals.local - b.local[0]);
        m.food.push(vals.food - b.food); m.veg.push(vals.veg - b.veg); m.moist.push(vals.moist - b.moist); m.shelter.push(vals.shelter - b.shelter); m.ground.push(vals.ground - b.ground); m.brown.push(vals.brown - b.brown);
      }
    }
    if (kind === 'none') {
      const bs = Object.values(base);
      out.push(`baseline: pop d+30 ${mean(bs.map(b => b.pop[0])).toFixed(0)} d+${horizon} ${mean(bs.map(b => b.pop[1])).toFixed(0)}±${sd(bs.map(b => b.pop[1])).toFixed(0)} | habitat food ${mean(bs.map(b => b.food)).toFixed(2)} veg ${mean(bs.map(b => b.veg)).toFixed(2)} moist ${mean(bs.map(b => b.moist)).toFixed(2)} shelter ${mean(bs.map(b => b.shelter)).toFixed(2)} ground ${mean(bs.map(b => b.ground)).toFixed(2)}`);
      continue;
    }
    const spec = INTERVENTIONS[kind];
    out.push(`${kind.padEnd(18)} ${spec.effect} ${String(spec.cost).padStart(3)}pt ${String(spec.durationDays).padStart(3)}d | pop d+30 ${f2(mean(pop30))} d+${horizon} ${f2(mean(popD))}±${sd(popD).toFixed(0)} local ${f2(mean(localD))} | Δ while on: food ${f2(mean(m.food))} veg ${f2(mean(m.veg))} moist ${f2(mean(m.moist))} shelter ${f2(mean(m.shelter))} ground ${f2(mean(m.ground))} | brown ${f2(mean(m.brown))}`);
  }
  resetAll();
  console.log(out.join('\n'));
}, 1_800_000);

it.runIf(PART === 'genetics')('audit: genetics in the live simulation', () => {
  const out: string[] = [];
  // Mendel and Hardy-Weinberg with no selection: neutral fitness, mutation off.
  let ggKids = 0, kids = 0, hetKids = 0;
  const hw: string[] = [];
  for (let seed = 1; seed <= Math.min(SEEDS, 6); seed++) {
    resetAll();
    const env = createEnvironment();
    const sim = new Simulation({ seed, mutationRate: 0 }, { env });
    for (let d = 0; d < 360; d++) for (let i = 0; i < 20; i++) sim.step();
    for (const o of sim.registry.values()) {
      if (o.motherId == null || o.fatherId == null) continue;
      const m = sim.registry.get(o.motherId)!, f = sim.registry.get(o.fatherId)!;
      const het = (g: Organism['genotype']) => g.G[0] !== g.G[1];
      if (het(m.genotype) && het(f.genotype)) {
        kids++;
        if (o.genotype.G[0] === 'g' && o.genotype.G[1] === 'g') ggKids++;
        if (het(o.genotype)) hetKids++;
      }
    }
    const adults = sim.organisms.filter(o => o.alive && o.stage !== 'egg');
    for (const L of ['G', 'L', 'T'] as const) {
      const n = adults.length;
      let AA = 0, Aa = 0;
      for (const o of adults) { const g = o.genotype[L]; const dom = g.filter(a => a === L).length; if (dom === 2) AA++; else if (dom === 1) Aa++; }
      const p = (2 * AA + Aa) / (2 * n);
      const exp = [p * p * n, 2 * p * (1 - p) * n, (1 - p) ** 2 * n], obs = [AA, Aa, n - AA - Aa];
      const chi = obs.reduce((s, o, i) => s + (exp[i] > 0 ? (o - exp[i]) ** 2 / exp[i] : 0), 0);
      hw.push(`seed ${seed} ${L}: n ${n} p ${p.toFixed(2)} obs ${obs.join('/')} exp ${exp.map(e => e.toFixed(0)).join('/')} chi2 ${chi.toFixed(2)}${chi > 3.84 ? ' (p<0.05)' : ''}`);
    }
  }
  out.push(`Gg x Gg offspring: ${kids}, gg ${(ggKids / kids).toFixed(3)} (expect 0.25), Gg ${(hetKids / kids).toFixed(3)} (expect 0.5)`);
  out.push('Hardy-Weinberg after 3 neutral years:', ...hw);
  // Drift: neutral islands, small vs large. Spread of allele frequency change over 3 years.
  for (const [label, cfg] of [['small (cap 30, 12 founders)', { softCap: 30, founders: 12 }], ['large (cap 300, 120 founders)', { softCap: 300, founders: 120 }]] as const) {
    const changes: number[] = []; let lost = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      resetAll();
      const env = createEnvironment({ foodScale: label.startsWith('large') ? 3 : 1.5 });
      const sim = new Simulation({ seed, mutationRate: 0, ...cfg }, { env });
      for (let d = 0; d < 360; d++) { for (let i = 0; i < 20; i++) sim.step(); if (sim.extinct) break; }
      const a = sim.stats.find(s => s.population > 0)!.alleleFreq, b = sim.stats.at(-1)!.alleleFreq;
      for (const L of ['G', 'L', 'T']) { if (b[L] == null) continue; changes.push(b[L] - a[L]); if (b[L] === 0 || b[L] === 1) lost++; }
    }
    out.push(`drift ${label}: |Δp| mean ${mean(changes.map(Math.abs)).toFixed(3)}, sd ${sd(changes).toFixed(3)}, mean Δp ${f2(mean(changes))}, alleles lost ${lost}/${changes.length}`);
  }
  resetAll();
  console.log(out.join('\n'));
}, 1_800_000);

it.runIf(PART === 'traits')('audit: no trait is best everywhere', () => {
  // Sample every habitat once a day for three sandbox years (events on) and count which form the fitness model favours.
  const tally: Record<string, Record<string, number>> = {};
  const adv: Record<string, number[]> = {};
  for (let seed = 1; seed <= Math.min(SEEDS, 3); seed++) {
    resetAll(); applyOverrides(OVR);
    const r = createRun(seed, null);
    stepDays(r, 360, rr => {
      for (const h of LAND) {
        const c = rr.env.fitnessContextIn(h);
        for (const v of compareTraits(c)) {
          const key = `${v.locus} ${h}`;
          tally[key] ??= {}; const w = v.favoured == null ? 'even' : v.forms[v.favoured];
          tally[key][w] = (tally[key][w] ?? 0) + 1;
          (adv[`${v.locus} ${w}`] ??= []).push(v.advantage);
        }
      }
    });
  }
  const out = Object.entries(tally).map(([k, t]) => `${k.padEnd(12)} ${Object.entries(t).map(([w, n]) => `${w} ${n}`).join(', ')}`);
  out.push(...Object.entries(adv).map(([k, xs]) => `advantage ${k}: mean ${mean(xs).toFixed(3)} max ${Math.max(...xs).toFixed(3)}`));
  resetAll();
  console.log(out.join('\n'));
}, 1_800_000);

it.runIf(PART === 'diag')('audit: where the skinks are and what favours them in a scenario', () => {
  const def = scenarioById(process.env.ONLY ?? 'longDry')!;
  const every = Number(process.env.EVERY ?? 30);
  for (let seed = 1; seed <= Math.min(SEEDS, 3); seed++) {
    resetAll(); applyOverrides(OVR);
    const r = createRun(seed, def); r.campaign?.begin();
    const out: string[] = [`${def.id} seed ${seed}`];
    stepDays(r, def.durationDays, rr => {
      const day = Math.round(rr.env.day);
      if (day % every) return;
      const by: Record<string, Organism[]> = {};
      for (const o of living(rr)) (by[o.habitat] ??= []).push(o);
      const parts = LAND.filter(h => by[h]?.length).map(h => {
        const c = rr.env.fitnessContextIn(h); const g = compareTraits(c)[0];
        return `${h} ${by[h].length} (brown ${(shares(by[h]).brown * 100).toFixed(0)}%, ground ${c.groundColour.toFixed(2)}, T ${c.temperature.toFixed(0)}, ${g.favoured == null ? 'even' : g.forms[g.favoured]} ×${g.advantage.toFixed(2)})`;
      });
      out.push(`day ${day} pop ${rr.sim.population} brown ${(shares(living(rr)).brown * 100).toFixed(0)}% | ${parts.join(' | ')}`);
    });
    out.push(`deaths ${JSON.stringify(r.log.deathsByCause)}`);
    console.log(out.join('\n'));
  }
  resetAll();
}, 1_800_000);

it.runIf(PART === 'meanhazard')('audit: average environmental hazard skinks actually face', () => {
  const xs: number[] = [];
  for (let seed = 1; seed <= 3; seed++) {
    resetAll();
    const r = createRun(seed, null);
    stepDays(r, 360, rr => { for (const o of living(rr)) { const m = rr.env.modifiersAt(o.pos.x, o.pos.y, o.phenotype); xs.push(m.totalHazard); } });
  }
  xs.sort((a, b) => a - b);
  console.log(`mean ${mean(xs).toFixed(5)} median ${xs[xs.length >> 1].toFixed(5)} p90 ${xs[Math.floor(xs.length * 0.9)].toFixed(5)} p99 ${xs[Math.floor(xs.length * 0.99)].toFixed(5)}`);
}, 600_000);
