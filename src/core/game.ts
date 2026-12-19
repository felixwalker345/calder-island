/**
 * Glue between the headless simulation, the canvas renderer and the React UI.
 * Fixed simulation timestep with interpolated rendering; the UI is refreshed a few times a second.
 */
import type { Simulation } from '../simulation/simulation';
import { INTERVENTIONS, type ClimateBias, type InterventionKind, type IslandEnvironment, type LandHabitat } from '../environment';
import type { EnvEventKind } from '../simulation/types';
import { appliedText, buildControls, HABITAT_NAME, refusalText, TARGET_HABITATS, type ControlsView, type GameMode } from './controls';
import type { Organism, Season, SimEvent } from '../simulation/types';
import { DAYS_PER_SEASON, DAYS_PER_YEAR, SECONDS_PER_DAY, TICKS_PER_DAY } from '../simulation/types';
import { Renderer, drawPortrait } from '../rendering/renderer';
import { getIsland } from '../world/island';
import { habitatBirdRisk } from '../rendering/birdRisk';
import { ResearchLog } from '../research/log';
import {
  buildSummary, createRun, CYCLONE, isUnlocked, loadProgress, recordResult, scenarioById, SCENARIOS,
  type CampaignProgress, type CampaignRun, type CampaignView, type EndSummary, type RunLog, type ScenarioId,
} from '../campaign';
import {
  browserStore, captureRun, migrate, readSave, restoreRun, writeSave, type RunState, type SavedView, type SaveStore, type SaveSummary,
} from '../save';
import { sound } from '../audio/sound';
import { TuningController } from '../tuning/controller';

export type Speed = 0 | 1 | 6;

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
  /** Title screen (the island plays behind it) or a run in progress. */
  screen: Screen;
  campaign: CampaignView | null;
  progress: CampaignProgress;
  /** The saved island Continue would open, if there is one. */
  saved: SaveSummary | null;
}

export type Screen = 'title' | 'game';

const TICK_SECONDS = SECONDS_PER_DAY / TICKS_PER_DAY;
/** Real seconds between autosaves while a run is open. Saves also happen on leaving, hiding the tab and scenario results. */
const AUTOSAVE_SECONDS = 20;

export class Game {
  sim: Simulation;
  env: IslandEnvironment;
  mode: GameMode = 'sandbox';
  screen: Screen = 'title';
  /** Death causes, climate and scripted moments for this run. */
  log!: RunLog;
  campaign: CampaignRun | null = null;
  progress: CampaignProgress = loadProgress();
  private summaryCache: EndSummary | null = null;
  private campaignStatus = '';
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
  /** ?fps in the address shows a small frame-rate readout, for checking performance on a real device. */
  private fpsMeter = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fps') ? makeFpsMeter() : null;
  /** Journal entries already heard about (-1 until the first frame of a run, so a loaded save stays quiet). */
  private journalSeen = -1;
  private readonly store: SaveStore | null = browserStore();
  private saved: SaveSummary | null = null;
  private lastSave = 0;
  private saveWarned = false;
  /** Sandbox editor values and presets. */
  readonly tuning = new TuningController(this.store);

  constructor(canvas: HTMLCanvasElement, seed = 20261212) {
    this.renderer = new Renderer(canvas);
    [this.sim, this.env] = this.makeRun(seed, null);
    this.refreshSaved();
    this.ui = this.buildUi();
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
      screen: this.screen, campaign: this.campaign?.view() ?? null, progress: this.progress, saved: this.saved,
    };
  }

  // ------------------------------------------------------------ controls
  setSpeed(v: Speed) { this.speed = v; this.publish(); }

  // ------------------------------------------------------------ modes and runs
  /** Fresh simulation, environment and logs; the island view resets. */
  private makeRun(seed: number, scenarioId: ScenarioId | null): [Simulation, IslandEnvironment] {
    this.tuning.useFor(scenarioId ? 'campaign' : 'sandbox');
    const r = createRun(seed, scenarioId ? scenarioById(scenarioId)! : null);
    const research = new ResearchLog(); research.observe(r.sim);
    this.adopt({ ...r, research });
    return [r.sim, r.env];
  }

  /** Makes a run (new or restored) the current one and resets the view around it. */
  private adopt(r: RunState) {
    this.sim = r.sim; this.env = r.env; this.log = r.log; this.campaign = r.campaign; this.research = r.research;
    this.campaignStatus = r.campaign?.status ?? '';
    this.summaryCache = null; this.journalSeen = -1;
    this.renderer.scars = this.env.grid;
    this.renderer.land.reset(); this.renderer.land.src = this.env;
    this.renderer.storm.reset();
    this.targeting = null; this.hoverHabitat = null; this.renderer.target = null; this.renderer.hoverHabitat = null;
    this.prev.clear(); this.renderer.birds.reset(); this.renderer.rigs.clear(); this.lastBirdRisk = -9; this.toasts = []; this.seenEvents = r.sim.eventCount; this.firstHatchShown = false; this.acc = 0;
    this.renderer.selectedId = null; this.renderer.follow = false;
    this.renderer.cam.tz = this.renderer.fitZ; this.renderer.cam.tx = 800; this.renderer.cam.ty = 500;
    this.lastSave = performance.now() / 1000;
  }

  // ------------------------------------------------------------ saving
  /** Re-reads the save slot for the title screen's Continue button. */
  private refreshSaved() {
    const r = readSave(this.store, migrate);
    this.saved = r.ok ? r.summary : null;
  }

  /** Saves the open run to the browser. Never throws; tells the player once if it cannot. */
  save(): boolean {
    if (this.screen !== 'game') return false;
    this.lastSave = performance.now() / 1000;
    const cam = this.renderer.cam;
    const view: SavedView = {
      speed: this.speed, camera: { x: cam.tx, y: cam.ty, z: cam.tz / this.renderer.fitZ },
      selectedId: this.renderer.selectedId, follow: this.renderer.follow, firstHatchShown: this.firstHatchShown,
    };
    let w;
    try { w = writeSave(captureRun(this, this.mode, view, new Date().toISOString()), this.store); }
    catch (e) { w = { ok: false as const, reason: 'error' as const, message: (e as Error).message }; }
    if (w.ok) { this.saveWarned = false; return true; }
    if (!this.saveWarned) {
      this.saveWarned = true;
      this.toast(w.reason === 'quota'
        ? "Your browser's storage is full, so the game can't save this island right now. Your last save is still there."
        : w.reason === 'unavailable'
          ? "This browser isn't letting the game save, so this island will be lost when you close the tab."
          : "The game couldn't save this island. Your last save is still there.", 'warn');
    }
    return false;
  }

  /** Carries on from the saved island. Returns false (and says why) if the save cannot be used. */
  continueSaved(): boolean {
    const r = readSave(this.store, migrate);
    if (!r.ok) { this.refreshSaved(); this.toast('The saved island could not be opened.', 'warn'); return false; }
    let restored;
    try { restored = restoreRun(r.file); }
    catch { this.saved = null; this.toast('The saved island could not be opened.', 'warn'); this.publish(); return false; }
    const { run, file } = restored;
    this.adopt(run);
    this.mode = file.mode; this.screen = 'game';
    this.tuning.useFor(file.mode, run);
    const v = file.view, cam = this.renderer.cam;
    cam.tx = cam.x = v.camera.x; cam.ty = cam.y = v.camera.y;
    this.renderer.zoomTo(v.camera.z * this.renderer.fitZ); cam.z = cam.tz;
    this.firstHatchShown = v.firstHatchShown;
    if (v.selectedId != null && this.sim.get(v.selectedId)?.alive) { this.renderer.selectedId = v.selectedId; this.renderer.follow = v.follow; }
    // come back paused, so nothing happens before the player has had a look
    this.speed = 0;
    if (this.sim.extinct || this.campaign?.status === 'briefing') this.publish();
    else this.toast('Welcome back to Calder Island. Press play when you are ready.', 'info');
    return true;
  }

  /** Free play: every tool, no objectives. */
  startSandbox(seed = randomSeed()) {
    this.mode = 'sandbox'; this.screen = 'game'; this.makeRun(seed, null); this.speed = 1; this.save(); this.publish();
  }
  /** Opens a scenario on its briefing; the clock starts with beginScenario(). */
  startScenario(id: ScenarioId, seed = randomSeed()) {
    if (!isUnlocked(this.progress, id)) return;
    this.mode = 'campaign'; this.screen = 'game'; this.makeRun(seed, id); this.speed = 0; this.save(); this.publish();
  }
  beginScenario() { if (!this.campaign) return; this.campaign.begin(); this.campaignStatus = this.campaign.status; this.speed = 1; this.readCampaign(); this.publish(); }
  nextScenario(): ScenarioId | null {
    const i = SCENARIOS.findIndex(s => s.id === this.campaign?.def.id);
    return SCENARIOS[i + 1]?.id ?? null;
  }
  answerQuiz(i: number) {
    const c = this.campaign; if (!c) return;
    c.answerQuiz(i); this.progress = recordResult(c.def.id, c.starCount()); this.save(); this.publish();
  }
  /** Back to the title screen; a calm sandbox island plays behind it. */
  toTitle() {
    this.save();
    this.mode = 'sandbox'; this.screen = 'title'; this.makeRun(randomSeed(), null); this.speed = 1; this.progress = loadProgress(); this.refreshSaved(); this.publish();
  }
  /** The sandbox editor changed a value: the open run already uses it; refresh the interface. */
  tuningChanged() { this.publish(); }
  /** Tell the campaign the research notes were opened (a scenario objective). */
  researchOpened() { if (this.campaign) { this.campaign.researchOpened(); this.publish(); } }
  /** The extinction summary for this run, built once the skinks are gone. */
  summary(): EndSummary | null {
    if (!this.sim.extinct) return null;
    return this.summaryCache ??= buildSummary(this.research.days, this.log);
  }
  /** Turns campaign notices into toasts and pauses when a scenario ends. */
  private readCampaign() {
    const c = this.campaign; if (!c) return;
    for (const n of c.drainNotices()) { this.toast(`${n.title}: ${n.text}`, 'info'); if (n.pause && this.speed) { this.speed = 0; this.publish(); } }
    if (c.status !== this.campaignStatus) {
      this.campaignStatus = c.status;
      if (c.status === 'won') { this.progress = recordResult(c.def.id, c.starCount()); this.speed = 0; sound.cue('won'); }
      if (c.status === 'failed') { this.speed = 0; sound.cue('failed'); }
      this.save();
      this.publish();
    }
  }

  // ------------------------------------------------------------ interventions
  /** Island-wide actions apply at once; habitat actions wait for a habitat to be picked. */
  chooseIntervention(kind: InterventionKind) {
    if (this.targeting === kind) { this.cancelTargeting(); return; }
    const opt = this.env.interventionOptions().find(o => o.kind === kind);
    if (!opt) return;
    if (!opt.available) { this.toast(refusalText(opt.cooldownDaysLeft > 0 ? 'onCooldown' : 'notEnoughPoints', opt.label), 'warn'); sound.cue('refuse'); return; }
    if (!opt.targetsHabitat) { this.intervene(kind, null); return; }
    this.targeting = kind; this.renderer.target = kind; this.publish();
  }
  cancelTargeting() { this.targeting = null; this.hoverHabitat = null; this.renderer.target = null; this.renderer.hoverHabitat = null; this.publish(); }
  intervene(kind: InterventionKind, habitat: LandHabitat | null) {
    const r = this.env.applyIntervention({ kind, habitat: habitat ?? undefined });
    const label = INTERVENTIONS[kind].label;
    this.targeting = null; this.hoverHabitat = null; this.renderer.target = null; this.renderer.hoverHabitat = null;
    if (r.ok) {
      const spec = INTERVENTIONS[kind], harsh = spec.effect === 'harm';
      this.toast(appliedText(kind, habitat), 'info'); this.renderer.flash(habitat, kind); sound.cue(harsh ? 'stress' : 'intervene');
      this.research.noteAction({ day: this.sim.day, kind, label: spec.label, harsh, habitat, habitatName: habitat ? HABITAT_NAME[habitat] : null, durationDays: spec.durationDays }, this.sim);
    }
    else { this.toast(refusalText(r.reason, label), 'warn'); sound.cue('refuse'); }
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
      if (n.type === 'eventStarted') { this.toast(`${n.title}: ${n.message}`, 'info'); sound.cue('event'); }
      else if (n.type === 'eventEnded') { this.toast(n.message, 'info'); sound.cue('eventEnd'); }
    }
  }
  select(id: number | null, follow?: boolean) {
    if (id != null && id !== this.renderer.selectedId) sound.cue('select');
    this.renderer.selectedId = id;
    const o = this.sim.get(id);
    if (o && this.campaign) this.campaign.inspected(o);
    if (follow !== undefined) this.renderer.follow = follow && id != null;
    if (id == null) this.renderer.follow = false;
    if (this.renderer.follow) this.renderer.zoomTo(Math.max(this.renderer.cam.tz, this.renderer.fitZ * 2.2));
    this.publish();
  }
  /** For the opening tour: select (and follow) a grown skink, for players who can't find one to tap. */
  pickSkink() {
    const grown = this.sim.organisms.filter(o => o.alive && (o.stage === 'adult' || o.stage === 'juvenile'));
    const pool = grown.length ? grown : this.sim.organisms.filter(o => o.alive && o.stage !== 'egg');
    if (pool.length) this.select(pool[Math.floor(Math.random() * pool.length)].id, true);
  }
  toggleFollow() { this.select(this.renderer.selectedId, !this.renderer.follow); }
  zoom(f: number) { this.renderer.zoomTo(this.renderer.cam.tz * f); }
  organism(id: number | null): Organism | undefined { return this.sim.get(id); }
  /** Same mode again on a new island: the same scenario from its briefing, or a fresh sandbox. */
  restart(seed = randomSeed()) {
    if (this.mode === 'campaign' && this.campaign) this.startScenario(this.campaign.def.id, seed);
    else this.startSandbox(seed);
  }
  setPanels(left: number, bottom: number, top = 0) { this.renderer.resize(left, bottom, top); }

  private toast(text: string, tone: Toast['tone']) {
    const t = { id: ++this.toastId, text, tone };
    this.toasts = [...this.toasts.slice(-2), t];
    setTimeout(() => { this.toasts = this.toasts.filter(x => x.id !== t.id); this.publish(); }, 4200);
    this.publish();
  }

  /** 0..1 through scenario 3's cyclone warning (the storm is drawn approaching at sea); 0 otherwise. */
  private cycloneComing(): number {
    const c = this.campaign; if (!c || c.def.id !== 'bottleneck' || c.status !== 'playing') return 0;
    const d = this.sim.day;
    return d >= CYCLONE.warnDay && d < CYCLONE.strikeDay ? (d - CYCLONE.warnDay) / (CYCLONE.strikeDay - CYCLONE.warnDay) : 0;
  }

  private lastBirdRisk = -9;
  /** How many birds to paint over each habitat, from the skinks living there now (visual only). */
  private updateBirdRisk() {
    const isl = getIsland(), skinks: { habitat: string; phenotype: Organism['phenotype'] }[] = [];
    for (const o of this.sim.organisms) if (o.alive && o.stage !== 'egg') skinks.push({ habitat: isl.habitatAt(o.pos.x, o.pos.y), phenotype: o.phenotype });
    this.renderer.setBirdRisk(habitatBirdRisk(h => this.env.fitnessContextIn(h), skinks));
  }

  private readEvents() {
    const s = this.sim, fresh = s.eventCount - this.seenEvents; this.seenEvents = s.eventCount;
    if (fresh <= 0) return;
    const list: SimEvent[] = s.events.slice(-Math.min(fresh, s.events.length));
    const swept: number[] = [];
    for (const e of list) {
      if (e.kind === 'death' && e.cause === 'event') swept.push(e.id);
      if (e.kind === 'catastrophe') { this.renderer.catastrophe(swept, e.before, e.survivors); sound.cue('event'); swept.length = 0; }
      if (e.kind === 'death' && e.cause === 'predation') this.renderer.predation(e.id);
      if (e.kind === 'birth' && !this.firstHatchShown) { this.firstHatchShown = true; this.toast('The first eggs have hatched. Click a hatchling to see what it inherited.', 'info'); }
      else if (e.kind === 'mutation') { sound.cue('mutation'); this.toast(`New variation: an egg of skink No. ${String(s.get(e.id)?.motherId ?? '?')} carries a mutation, ${e.from} to ${e.to}`, 'info'); }
      else if (e.kind === 'death' && e.id === this.renderer.selectedId) { this.toast(`Skink No. ${e.id} has died (${CAUSE[e.cause]})`, 'warn'); sound.cue('loss'); }
      else if (e.kind === 'extinction') { this.toast('The last skink on Calder Island has died.', 'warn'); sound.cue('extinct'); }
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
        this.sim.step(); this.log.observe(); this.campaign?.observe(); this.acc -= TICK_SECONDS; steps++;
        if (this.campaign && this.campaign.status !== this.campaignStatus) { this.acc = 0; break; }
      }
      if (steps >= 60) this.acc = 0;
      if (steps > 0) this.research.observe(this.sim);
      const a = Math.min(1, this.acc / TICK_SECONDS);
      const pos = (o: Organism) => { const p = this.prev.get(o.id); return p ? { x: p.x + (o.pos.x - p.x) * a, y: p.y + (o.pos.y - p.y) * a } : o.pos; };
      this.renderer.storm.brewing = this.cycloneComing();
      this.renderer.syncRigs(this.sim.organisms, pos, dt, this.speed > 0 ? dt : 0);
      this.renderer.render(this.sim.snapshot(), now, dt);
      const sel = this.renderer.selectedId != null ? this.renderer.rigs.get(this.renderer.selectedId) : undefined;
      if (this.portrait && sel) { const o = this.sim.get(sel.id); drawPortrait(this.portrait, sel, o ? getIsland().habitatCodeAt(o.pos.x, o.pos.y) : 2, now); }
      this.fpsMeter?.(now);
      this.readEvents(); this.readEnvNotices(); this.readCampaign();
      if (this.renderer.birds.drainCries() > 0 && this.screen === 'game') sound.cue('hawk');
      if (now - this.lastBirdRisk > 1) { this.lastBirdRisk = now; this.updateBirdRisk(); }
      const found = this.research.journal.entries.length;
      if (found > this.journalSeen && this.journalSeen >= 0 && this.screen === 'game') sound.cue('discovery');
      this.journalSeen = found;
      sound.ambient({ raining: this.renderer.raining, season: this.ui.season, speed: this.speed, active: this.screen === 'game' });
      if (now - this.lastUi > 0.25) { this.lastUi = now; this.publish(); }
      if (this.screen === 'game' && now - this.lastSave > AUTOSAVE_SECONDS) this.save();
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', this.saveOnHide);
    window.addEventListener('pagehide', this.saveNow);
  }
  stop() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.saveOnHide);
    window.removeEventListener('pagehide', this.saveNow);
  }
  /** Closing or switching away from the tab saves at once. */
  private saveOnHide = () => { if (document.visibilityState === 'hidden') this.save(); };
  private saveNow = () => { this.save(); };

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
    // two-finger pinch zooms about the midpoint between the fingers
    const touches = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; z: number; wx: number; wy: number } | null = null;
    const startPinch = () => {
      const [a, b] = [...touches.values()]; const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, w = r.toWorld(mx, my);
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: r.cam.tz, wx: w.x, wy: w.y }; drag = null;
    };
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) { startPinch(); return; }
      if (touches.size > 2) return;
      drag = { x: e.clientX, y: e.clientY, cx: r.cam.tx, cy: r.cam.ty, moved: 0 };
    };
    const move = (e: PointerEvent) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size >= 2) {
        const [a, b] = [...touches.values()]; const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        r.zoomTo(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d); r.cam.z = r.cam.tz;
        if (r.follow) { r.follow = false; this.publish(); }
        const w = r.toWorld(mx, my); r.cam.x += pinch.wx - w.x; r.cam.y += pinch.wy - w.y; r.cam.tx = r.cam.x; r.cam.ty = r.cam.y;
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        if (drag.moved > 5) { canvas.classList.add('drag'); if (r.follow) { r.follow = false; this.publish(); } r.cam.tx = r.cam.x = drag.cx - dx / r.cam.z; r.cam.ty = r.cam.y = drag.cy - dy / r.cam.z; }
        return;
      }
      if (this.targeting) { this.setHoverHabitat(this.habitatUnder(e.clientX, e.clientY)); canvas.classList.toggle('hover', this.hoverHabitat != null); return; }
      canvas.classList.toggle('hover', r.pick(e.clientX, e.clientY) != null);
    };
    const up = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (pinch) { if (touches.size < 2) pinch = null; drag = null; return; }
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
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('wheel', wheel, { passive: false }); window.addEventListener('keydown', key); window.addEventListener('resize', resize);
    return () => {
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('wheel', wheel); window.removeEventListener('keydown', key); window.removeEventListener('resize', resize);
    };
  }
}

function makeFpsMeter() {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:99;font:600 11px ui-monospace,monospace;color:#fff;background:rgba(0,0,0,.55);padding:2px 8px;border-radius:6px;pointer-events:none';
  document.body.appendChild(el);
  let n = 0, t0 = 0, worst = 0, last = 0;
  return (now: number) => {
    if (last) worst = Math.max(worst, now - last); last = now; n++;
    if (!t0) t0 = now;
    if (now - t0 >= 1) { el.textContent = `${(n / (now - t0)).toFixed(0)} fps · worst ${(worst * 1000).toFixed(0)} ms`; n = 0; t0 = now; worst = 0; }
  };
}

const randomSeed = () => (Math.random() * 1e9) | 0;

export const CAUSE: Record<string, string> = {
  starvation: 'starvation', oldAge: 'old age', exposure: 'accident or disease', predation: 'a bird of prey', cold: 'cold', heat: 'heat', fire: 'wildfire', eggFailed: 'the egg failed', event: 'a natural disaster',
};
