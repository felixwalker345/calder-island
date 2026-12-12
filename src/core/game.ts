/**
 * Glue between the headless simulation, the canvas renderer and the React UI.
 * Fixed simulation timestep with interpolated rendering; the UI is refreshed a few times a second.
 */
import { Simulation } from '../simulation/simulation';
import { createEnvironment, environmentFitness, type ClimateBias, type InterventionKind, type IslandEnvironment, type LandHabitat } from '../environment';
import type { EnvEventKind } from '../simulation/types';
import { appliedText, buildControls, refusalText, TARGET_HABITATS, type ControlsView, type GameMode } from './controls';
import type { Organism, Season, SimEvent } from '../simulation/types';
import { DAYS_PER_SEASON, DAYS_PER_YEAR, SECONDS_PER_DAY, TICKS_PER_DAY } from '../simulation/types';
import { Renderer, drawPortrait } from '../rendering/renderer';
import { getIsland } from '../world/island';
import { ResearchLog } from '../research/log';

export type Speed = 0 | 1 | 6;
export const SPEEDS: Speed[] = [0, 1, 6];

export interface Toast { id: number; text: string; tone: 'info' | 'warn' }

export interface UiState {
  version: number;
  day: number; year: number; season: Season; dayOfSeason: number;
  population: number; eggs: number; birthsToday: number; deathsToday: number; maxGeneration: number;
  history: number[];
  speed: Speed; raining: boolean; follow: boolean;
  selectedId: number | null;
  extinct: boolean;
  toasts: Toast[];
  mode: GameMode;
  controls: ControlsView;
  /** Intervention waiting for the player to pick a habitat. */
  targeting: InterventionKind | null;
  hoverHabitat: LandHabitat | null;
}

/** ?mode=campaign hides the sandbox tools until the mode select exists. */
function initialMode(): GameMode {
  try { return new URLSearchParams(window.location.search).get('mode') === 'campaign' ? 'campaign' : 'sandbox'; } catch { return 'sandbox'; }
}

const TICK_SECONDS = SECONDS_PER_DAY / TICKS_PER_DAY;

export class Game {
  sim: Simulation;
  env: IslandEnvironment;
  mode: GameMode = initialMode();
  readonly renderer: Renderer;
  private targeting: InterventionKind | null = null;
  private hoverHabitat: LandHabitat | null = null;
  /** Day-by-day record behind the research notebook. Replaced on restart. */
  research = new ResearchLog();
  speed: Speed = 1;
  portrait: HTMLCanvasElement | null = null;
  private acc = 0;
  private prev = new Map<number, { x: number; y: number }>();
  private raf = 0;
  private lastT = 0;
  private lastUi = 0;
  private seenEvents = 0;
  private toastId = 0;
  private toasts: Toast[] = [];
  private listeners = new Set<() => void>();
  private ui: UiState;
  private firstHatchShown = false;

  constructor(canvas: HTMLCanvasElement, seed = 20261212) {
    [this.sim, this.env] = Game.makeSim(seed);
    this.renderer = new Renderer(canvas);
    this.ui = this.buildUi();
    this.research.observe(this.sim);
  }

  // ------------------------------------------------------------ store for React
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getUi = () => this.ui;
  private publish() { this.ui = this.buildUi(); for (const l of this.listeners) l(); }
  private buildUi(): UiState {
    const s = this.sim, day = Math.floor(s.day);
    const living = s.organisms;
    let pop = 0, eggs = 0, gen = 0;
    for (const o of living) { if (o.stage === 'egg') eggs++; else pop++; if (o.generation > gen) gen = o.generation; }
    const last = s.stats[s.stats.length - 1];
    return {
      version: (this.ui?.version ?? 0) + 1,
      day, year: Math.floor(day / DAYS_PER_YEAR) + 1, season: s.season, dayOfSeason: (day % DAYS_PER_SEASON) + 1,
      population: pop, eggs, birthsToday: last?.births ?? 0, deathsToday: last?.deaths ?? 0, maxGeneration: gen,
      history: s.stats.slice(-240).map(d => d.population),
      speed: this.speed, raining: s.env.snapshot().raining, follow: this.renderer.follow,
      selectedId: this.renderer.selectedId, extinct: s.extinct, toasts: this.toasts,
      mode: this.mode, controls: buildControls(this.env), targeting: this.targeting, hoverHabitat: this.hoverHabitat,
    };
  }

  // ------------------------------------------------------------ controls
  setSpeed(v: Speed) { this.speed = v; this.publish(); }
  private static makeSim(seed: number): [Simulation, IslandEnvironment] {
    const env = createEnvironment();
    return [new Simulation({ seed }, { env, fitness: environmentFitness }), env];
  }

  // ------------------------------------------------------------ interventions
  /** Island-wide actions apply at once; habitat actions wait for a habitat to be picked. */
  chooseIntervention(kind: InterventionKind) {
    if (this.targeting === kind) { this.cancelTargeting(); return; }
    const opt = this.env.interventionOptions().find(o => o.kind === kind)!;
    if (!opt.available) { this.toast(refusalText(opt.cooldownDaysLeft > 0 ? 'onCooldown' : 'notEnoughPoints', opt.label), 'warn'); return; }
    if (!opt.targetsHabitat) { this.intervene(kind, null); return; }
    this.targeting = kind; this.renderer.target = kind; this.publish();
  }
  cancelTargeting() { this.targeting = null; this.hoverHabitat = null; this.renderer.target = null; this.renderer.hoverHabitat = null; this.publish(); }
  intervene(kind: InterventionKind, habitat: LandHabitat | null) {
    const r = this.env.applyIntervention({ kind, habitat: habitat ?? undefined });
    const label = this.env.interventionOptions().find(o => o.kind === kind)!.label;
    this.targeting = null; this.hoverHabitat = null; this.renderer.target = null; this.renderer.hoverHabitat = null;
    if (r.ok) { this.toast(appliedText(kind, habitat), 'info'); this.renderer.flash(habitat, kind); }
    else this.toast(refusalText(r.reason, label), 'warn');
    this.publish();
    return r;
  }
  setHoverHabitat(h: LandHabitat | null) {
    if (h === this.hoverHabitat) return;
    this.hoverHabitat = h; this.renderer.hoverHabitat = h; this.publish();
  }

  // ------------------------------------------------------------ sandbox (mode flag)
  setMode(m: GameMode) { this.mode = m; this.publish(); }
  setClimateBias(b: Partial<ClimateBias>) { if (this.mode !== 'sandbox') return; this.env.setClimateBias(b); this.publish(); }
  triggerEvent(kind: EnvEventKind) {
    if (this.mode !== 'sandbox') return;
    const e = this.env.triggerEvent(kind, this.sim.rng);
    if (!e) this.toast('That event cannot start while a clashing one is under way.', 'warn');
    this.readEnvNotices(); this.publish();
  }
  refillPoints() { if (this.mode !== 'sandbox') return; this.env.setInterventionPoints(Infinity); this.publish(); }
  /** Turns the environment's own notices (seasons, events) into toasts. */
  private readEnvNotices() {
    for (const n of this.env.drainNotices()) {
      if (n.type === 'eventStarted') this.toast(`${n.title}: ${n.message}`, 'info');
      else if (n.type === 'eventEnded') this.toast(n.message, 'info');
    }
  }
  select(id: number | null, follow?: boolean) {
    this.renderer.selectedId = id;
    if (follow !== undefined) this.renderer.follow = follow && id != null;
    if (id == null) this.renderer.follow = false;
    if (this.renderer.follow) this.renderer.zoomTo(Math.max(this.renderer.cam.tz, this.renderer.fitZ * 2.2));
    this.publish();
  }
  toggleFollow() { this.select(this.renderer.selectedId, !this.renderer.follow); }
  zoom(f: number) { this.renderer.zoomTo(this.renderer.cam.tz * f); }
  organism(id: number | null): Organism | undefined { return this.sim.get(id); }
  restart(seed = (Math.random() * 1e9) | 0) {
    [this.sim, this.env] = Game.makeSim(seed); this.targeting = null; this.hoverHabitat = null; this.renderer.target = null; this.renderer.hoverHabitat = null; this.prev.clear(); this.renderer.rigs.clear(); this.toasts = []; this.seenEvents = 0; this.firstHatchShown = false;
    this.research = new ResearchLog(); this.research.observe(this.sim);
    this.select(null); this.renderer.cam.tz = this.renderer.fitZ; this.renderer.cam.tx = 800; this.renderer.cam.ty = 500; this.publish();
  }
  setPanels(left: number, bottom: number) { this.renderer.resize(left, bottom); }

  private toast(text: string, tone: Toast['tone']) {
    const t = { id: ++this.toastId, text, tone };
    this.toasts = [...this.toasts.slice(-2), t];
    setTimeout(() => { this.toasts = this.toasts.filter(x => x.id !== t.id); this.publish(); }, 4200);
    this.publish();
  }

  private readEvents() {
    const s = this.sim, fresh = s.eventCount - this.seenEvents; this.seenEvents = s.eventCount;
    if (fresh <= 0) return;
    const list: SimEvent[] = s.events.slice(-Math.min(fresh, s.events.length));
    for (const e of list) {
      if (e.kind === 'birth' && !this.firstHatchShown) { this.firstHatchShown = true; this.toast('The first eggs have hatched. Click a hatchling to see what it inherited.', 'info'); }
      else if (e.kind === 'mutation') this.toast(`New variation: an egg of skink No. ${String(s.get(e.id)?.motherId ?? '?')} carries a mutation, ${e.from} to ${e.to}`, 'info');
      else if (e.kind === 'death' && e.id === this.renderer.selectedId) this.toast(`Skink No. ${e.id} has died (${CAUSE[e.cause]})`, 'warn');
      else if (e.kind === 'extinction') this.toast('The last skink on Wren Island has died.', 'warn');
    }
  }

  // ------------------------------------------------------------ loop
  start() {
    const isl = getIsland(); void isl;
    this.lastT = performance.now() / 1000;
    const frame = () => {
      const now = performance.now() / 1000; const dt = Math.min(0.1, now - this.lastT); this.lastT = now;
      this.acc += dt * this.speed;
      let steps = 0;
      while (this.acc >= TICK_SECONDS && steps < 60) {
        this.prev.clear();
        for (const o of this.sim.organisms) this.prev.set(o.id, { x: o.pos.x, y: o.pos.y });
        this.sim.step(); this.acc -= TICK_SECONDS; steps++;
      }
      if (steps >= 60) this.acc = 0;
      if (steps > 0) this.research.observe(this.sim);
      const a = Math.min(1, this.acc / TICK_SECONDS);
      const pos = (o: Organism) => { const p = this.prev.get(o.id); return p ? { x: p.x + (o.pos.x - p.x) * a, y: p.y + (o.pos.y - p.y) * a } : o.pos; };
      this.renderer.syncRigs(this.sim.organisms, pos, dt, this.speed > 0 ? dt : 0);
      this.renderer.render(this.sim.snapshot(), now, dt);
      const sel = this.renderer.selectedId != null ? this.renderer.rigs.get(this.renderer.selectedId) : undefined;
      if (this.portrait && sel) { const o = this.sim.get(sel.id); drawPortrait(this.portrait, sel, o ? getIsland().habitatCodeAt(o.pos.x, o.pos.y) : 2, now); }
      this.readEvents(); this.readEnvNotices();
      if (now - this.lastUi > 0.25) { this.lastUi = now; this.publish(); }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }
  stop() { cancelAnimationFrame(this.raf); }

  /** The main habitat under a screen point (the beach fringe and sea are not targets). */
  habitatUnder(sx: number, sy: number): LandHabitat | null {
    const w = this.renderer.toWorld(sx, sy);
    const h = getIsland().habitatAt(w.x, w.y);
    return (TARGET_HABITATS as readonly string[]).includes(h) ? h as LandHabitat : null;
  }

  // ------------------------------------------------------------ pointer input
  attachInput(canvas: HTMLCanvasElement): () => void {
    let drag: { x: number; y: number; cx: number; cy: number; moved: number } | null = null;
    const r = this.renderer;
    const down = (e: PointerEvent) => { canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, cx: r.cam.tx, cy: r.cam.ty, moved: 0 }; };
    const move = (e: PointerEvent) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        if (drag.moved > 5) { canvas.classList.add('drag'); if (r.follow) { r.follow = false; this.publish(); } r.cam.tx = r.cam.x = drag.cx - dx / r.cam.z; r.cam.ty = r.cam.y = drag.cy - dy / r.cam.z; }
        return;
      }
      if (this.targeting) { this.setHoverHabitat(this.habitatUnder(e.clientX, e.clientY)); canvas.classList.toggle('hover', this.hoverHabitat != null); return; }
      canvas.classList.toggle('hover', r.pick(e.clientX, e.clientY) != null);
    };
    const up = (e: PointerEvent) => {
      canvas.classList.remove('drag');
      if (drag && drag.moved <= 5) {
        if (this.targeting) {
          const h = this.habitatUnder(e.clientX, e.clientY);
          // touch has no hover: the first tap previews the habitat, a second tap on it confirms
          if (h && e.pointerType !== 'mouse' && h !== this.hoverHabitat) this.setHoverHabitat(h);
          else if (h) this.intervene(this.targeting, h);
        }
        else { const id = r.pick(e.clientX, e.clientY); if (id != null) this.select(id); }
      }
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault(); const w0 = r.toWorld(e.clientX, e.clientY);
      r.zoomTo(r.cam.tz * Math.exp(-e.deltaY * 0.0015)); r.cam.z = r.cam.tz;
      if (!r.follow) { const w1 = r.toWorld(e.clientX, e.clientY); r.cam.x += w0.x - w1.x; r.cam.y += w0.y - w1.y; r.cam.tx = r.cam.x; r.cam.ty = r.cam.y; }
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && this.targeting) { this.cancelTargeting(); return; } if ((e.target as HTMLElement).closest('input,textarea,button')) return; if (e.key === ' ') { e.preventDefault(); this.setSpeed(this.speed ? 0 : 1); } };
    const leave = (e: PointerEvent) => { if (this.targeting && e.pointerType === 'mouse') this.setHoverHabitat(null); };
    const resize = () => r.resize();
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('wheel', wheel, { passive: false }); window.addEventListener('keydown', key); window.addEventListener('resize', resize);
    return () => {
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('wheel', wheel); window.removeEventListener('keydown', key); window.removeEventListener('resize', resize);
    };
  }
}

export const CAUSE: Record<string, string> = {
  starvation: 'starvation', oldAge: 'old age', exposure: 'exposure and accidents', predation: 'a bird of prey', cold: 'cold', heat: 'heat', eggFailed: 'the egg failed', event: 'a natural disaster',
};
