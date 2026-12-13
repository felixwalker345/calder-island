/**
 * The sandbox editor's state in a running game: which values are in use, the
 * named presets, and keeping the open island in step with them.
 *
 * Sandbox islands run on the player's values. Campaign scenarios always run on
 * the defaults, so the editor can never make a scenario easier or impossible.
 */
import type { IslandEnvironment } from '../environment';
import { DEFAULTS as ENV_DEFAULTS } from '../environment/environment';
import type { SaveStore } from '../save/storage';
import type { Simulation } from '../simulation/simulation';
import { DEFAULT_CONFIG } from '../simulation/simulation';
import { applyOverrides, currentOverrides, param, resetAll, setParam, type Overrides } from './registry';
import { loadTuning, presetFromFile, presetToFile, storeTuning, type TuningState } from './store';

export interface RunHandles { sim: Simulation; env: IslandEnvironment }

export class TuningController {
  private state: TuningState;
  /** True while the open run is a sandbox run (the only place the values apply). */
  active = false;

  constructor(private readonly store: SaveStore | null) {
    this.state = loadTuning(store);
  }

  get current(): Overrides { return this.state.current; }
  get presetNames(): string[] { return Object.keys(this.state.presets).sort((a, b) => a.localeCompare(b)); }
  get changedCount(): number { return Object.keys(this.state.current).length; }

  /**
   * Call before a run is built (and again once it exists): sandbox uses the
   * player's values, everything else the defaults.
   */
  useFor(mode: 'sandbox' | 'campaign', run?: RunHandles): void {
    this.active = mode === 'sandbox';
    if (this.active) applyOverrides(this.state.current); else resetAll();
    if (run && this.active) syncRun(run);
  }

  /** Changes one value on the open sandbox island. Returns the value actually set. */
  set(id: string, v: number, run: RunHandles): number | null {
    if (!this.active) return null;
    const got = setParam(id, v);
    if (got == null) return null;
    this.afterChange(run);
    return got;
  }

  reset(id: string | null, run: RunHandles): void {
    if (!this.active) return;
    if (id) { const p = param(id); if (p) p.set(p.default); } else resetAll();
    this.afterChange(run);
  }

  savePreset(name: string): string {
    const n = name.trim().slice(0, 40) || 'My preset';
    this.state.presets[n] = { ...currentOverrides() };
    this.persist();
    return n;
  }

  loadPreset(name: string, run: RunHandles): boolean {
    const o = this.state.presets[name];
    if (!o || !this.active) return false;
    applyOverrides(o);
    this.afterChange(run);
    return true;
  }

  deletePreset(name: string): void { delete this.state.presets[name]; this.persist(); }

  /** The current values as a file to download. */
  exportCurrent(name: string): string { return presetToFile(name, currentOverrides()); }

  /** Reads a preset file into the preset list (does not apply it). Returns its name and how many values were skipped. */
  importFile(text: string): { name: string; skipped: number } {
    const p = presetFromFile(text);
    let name = p.name, i = 2;
    while (this.state.presets[name]) name = `${p.name} (${i++})`;
    this.state.presets[name] = p.values;
    this.persist();
    return { name, skipped: p.skipped };
  }

  private afterChange(run: RunHandles) {
    this.state.current = currentOverrides();
    syncRun(run);
    this.persist();
  }

  private persist() { storeTuning(this.store, this.state); }
}

/** Values read once per run (crowding level, mutation rate, food) are copied onto the open run. */
export function syncRun({ sim, env }: RunHandles): void {
  sim.config.softCap = DEFAULT_CONFIG.softCap;
  sim.config.mutationRate = DEFAULT_CONFIG.mutationRate;
  env.options.foodScale = ENV_DEFAULTS.foodScale;
}
