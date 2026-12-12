/**
 * Placeholder environment used until src/environment lands.
 * Seasons, a regrowing food grid and a rain switch; no events.
 */
import { clamp } from '../core/rng';
import { getIsland, HAB } from '../world/island';
import type { EnvEvent, EnvironmentModel, EnvironmentSnapshot, HabitatConditions, HabitatId, Rng, Season, SimCommand, Vec2 } from './types';
import { DAYS_PER_SEASON, WORLD_HEIGHT, WORLD_WIDTH } from './types';

const FC = 40; // food cell size in world units
const FW = WORLD_WIDTH / FC, FH = WORLD_HEIGHT / FC;
const CAP: Record<number, number> = { [HAB.sea]: 0, [HAB.beach]: 0.1, [HAB.grassland]: 1, [HAB.woodland]: 0.8, [HAB.uplands]: 0.35, [HAB.wetland]: 1.3 };
const SHELTER: Record<HabitatId, number> = { sea: 0, beach: 0.1, grassland: 0.25, woodland: 0.9, uplands: 0.55, wetland: 0.5 };
const EXPOSURE: Record<HabitatId, number> = { sea: 1, beach: 0.9, grassland: 0.8, woodland: 0.2, uplands: 0.45, wetland: 0.5 };
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const GROWTH: Record<Season, number> = { spring: 1.35, summer: 1.0, autumn: 0.7, winter: 0.4 };

export interface StubOptions { regrowth?: number; foodScale?: number }

export class StubEnvironment implements EnvironmentModel {
  day = 0;
  raining = false;
  readonly food: Float32Array;
  readonly cap: Float32Array;
  private regrowth: number;
  constructor(opts: StubOptions = {}) {
    const isl = getIsland();
    this.regrowth = opts.regrowth ?? 0.3;
    this.food = new Float32Array(FW * FH);
    this.cap = new Float32Array(FW * FH);
    for (let j = 0; j < FH; j++) for (let i = 0; i < FW; i++) {
      // capacity = mean habitat capacity of the raster cells inside this food cell
      let sum = 0, n = 0;
      for (let y = j * FC + 1; y < (j + 1) * FC; y += 6) for (let x = i * FC + 1; x < (i + 1) * FC; x += 6) {
        sum += isl.inPond(x, y) ? 0.6 : CAP[isl.habitatCodeAt(x, y)]; n++;
      }
      const c = (sum / n) * (opts.foodScale ?? 1.6);
      this.cap[j * FW + i] = c;
      this.food[j * FW + i] = c * 0.8;
    }
  }
  get season(): Season { return SEASONS[Math.floor(this.day / DAYS_PER_SEASON) % 4]; }
  temperature(): number { const y = (this.day % 120) / 120; return 17 + 7 * Math.sin((y - 0.12) * 2 * Math.PI) - (this.raining ? 3 : 0); }
  step(dtDays: number, _rng: Rng): EnvEvent[] {
    this.day += dtDays;
    const g = this.regrowth * GROWTH[this.season] * (this.raining ? 1.3 : 1) * dtDays;
    for (let k = 0; k < this.food.length; k++) {
      const c = this.cap[k]; if (c <= 0) continue;
      const f = this.food[k];
      this.food[k] = Math.min(c, f + g * Math.max(f, 0.05 * c) * (1 - f / c));
    }
    return [];
  }
  private idx(x: number, y: number) { return clamp(Math.floor(y / FC), 0, FH - 1) * FW + clamp(Math.floor(x / FC), 0, FW - 1); }
  conditionsAt(x: number, y: number): HabitatConditions {
    const isl = getIsland(); const habitat = isl.habitatAt(x, y); const k = this.idx(x, y);
    const c = this.cap[k];
    return {
      habitat, temperature: this.temperature() + (habitat === 'uplands' ? -2 : 0),
      vegetation: c > 0 ? clamp(this.food[k] / Math.max(c, 0.01), 0, 1) : 0,
      food: c > 0 ? this.food[k] / c : 0, shelter: SHELTER[habitat], exposure: EXPOSURE[habitat],
      groundColour: habitat === 'uplands' ? 0.8 : habitat === 'beach' ? 0.9 : this.season === 'autumn' ? 0.45 : 0.15,
      moisture: habitat === 'wetland' ? 0.9 : this.raining ? 0.8 : 0.4,
    };
  }
  consumeFood(x: number, y: number, amount: number): number {
    const k = this.idx(x, y); const eaten = Math.min(this.food[k], amount); this.food[k] -= eaten; return eaten;
  }
  findFood(x: number, y: number, radius: number, minFood: number): Vec2 | null {
    let best: Vec2 | null = null, bd = Infinity;
    const r = Math.ceil(radius / FC), ci = Math.floor(x / FC), cj = Math.floor(y / FC);
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      if (i < 0 || j < 0 || i >= FW || j >= FH) continue;
      const k = j * FW + i; if (this.food[k] < minFood) continue;
      const cx = (i + 0.5) * FC, cy = (j + 0.5) * FC;
      if (!getIsland().isWalkable(cx, cy)) continue;
      const d = Math.hypot(cx - x, cy - y) - this.food[k] * 40; // prefer richer cells
      if (d < bd && Math.hypot(cx - x, cy - y) <= radius) { bd = d; best = { x: cx, y: cy }; }
    }
    return best;
  }
  snapshot(): EnvironmentSnapshot {
    const sum: Record<string, { f: number; c: number }> = {};
    const isl = getIsland();
    for (let j = 0; j < FH; j++) for (let i = 0; i < FW; i++) {
      const h = isl.habitatAt((i + 0.5) * FC, (j + 0.5) * FC); const k = j * FW + i;
      (sum[h] ??= { f: 0, c: 0 }).f += this.food[k]; sum[h].c += this.cap[k];
    }
    const hs = (h: HabitatId) => { const v = sum[h] && sum[h].c > 0 ? sum[h].f / sum[h].c : 0; return { vegetation: v, food: v, groundColour: 0.2, moisture: 0.5 }; };
    return {
      day: this.day, season: this.season, temperature: this.temperature(), rainfall: this.raining ? 0.8 : 0, raining: this.raining,
      habitats: { beach: hs('beach'), grassland: hs('grassland'), woodland: hs('woodland'), uplands: hs('uplands'), wetland: hs('wetland') },
      activeEvents: [], interventionPoints: 0,
    };
  }
  applyCommand(cmd: SimCommand): boolean {
    if (cmd.kind === 'setWeather') { this.raining = cmd.raining; return true; }
    if (cmd.kind === 'addFood') {
      for (let k = 0; k < this.food.length; k++) {
        const cx = ((k % FW) + 0.5) * FC, cy = (Math.floor(k / FW) + 0.5) * FC;
        if (Math.hypot(cx - cmd.x, cy - cmd.y) < cmd.r) this.food[k] = Math.min(this.cap[k] * 1.5, this.food[k] + cmd.amount);
      }
      return true;
    }
    return false;
  }
  toJSON(): unknown { return { day: this.day, raining: this.raining, food: Array.from(this.food) }; }
}
