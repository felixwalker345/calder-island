/**
 * The food grid: a coarse raster over the island (20 world units a cell by
 * default, so 80 x 50 cells). Each cell belongs to one habitat, holds an
 * absolute amount of food (0..1, where 1 is the richest possible cell) and a
 * burn scar, and has a fixed walkable point organisms walk to.
 */
import { getIsland } from '../world/island';
import type { HabitatId } from '../simulation/types';
import type { LandHabitat } from './types';
import { LAND } from './types';
import { ECOLOGY, HABITATS } from './config';
import { clamp01 } from './util';

export const NO_HABITAT = 255;

export interface FoodGrid {
  readonly w: number;
  readonly h: number;
  readonly cell: number;
  /** Index into LAND per cell, or NO_HABITAT for sea and ponds. */
  readonly habitat: Uint8Array;
  /** Walkable point inside each cell. */
  readonly px: Float32Array;
  readonly py: Float32Array;
  /** Base shelter from habitat, trees and rocks (0..1). */
  readonly shelter: Float32Array;
  /** Cell indices per land habitat. */
  readonly cellsOf: Record<LandHabitat, Int32Array>;
  food: Float32Array;
  scar: Float32Array;
}

export function landIndex(h: HabitatId): number {
  return LAND.indexOf(h as LandHabitat);
}

export function buildFoodGrid(cellSize: number): FoodGrid {
  const island = getIsland();
  const w = Math.ceil(island.width / cellSize);
  const h = Math.ceil(island.height / cellSize);
  const n = w * h;
  const habitat = new Uint8Array(n).fill(NO_HABITAT);
  const px = new Float32Array(n), py = new Float32Array(n), shelter = new Float32Array(n);
  const counts = new Array<number>(LAND.length).fill(0);
  const offsets = [0.5, 0.2, 0.8];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i;
    const votes = new Array<number>(LAND.length).fill(0);
    let bx = -1, by = -1;
    for (const oy of offsets) for (const ox of offsets) {
      const x = (i + ox) * cellSize, y = (j + oy) * cellSize;
      if (!island.isWalkable(x, y)) continue;
      const li = landIndex(island.habitatAt(x, y));
      if (li < 0) continue;
      votes[li]++;
      if (bx < 0) { bx = x; by = y; }
    }
    let best = -1, bestV = 0;
    for (let v = 0; v < votes.length; v++) if (votes[v] > bestV) { bestV = votes[v]; best = v; }
    if (best < 0) continue;
    habitat[k] = best;
    px[k] = bx; py[k] = by;
    counts[best]++;
  }
  // shelter: habitat base plus nearby trees and rocks
  const reach = cellSize * 1.25;
  for (let k = 0; k < n; k++) {
    if (habitat[k] === NO_HABITAT) continue;
    const cx = px[k], cy = py[k];
    let s = HABITATS[LAND[habitat[k]]].shelter;
    let extra = 0;
    for (const t of island.trees) if (Math.abs(t.x - cx) < reach && Math.abs(t.y - cy) < reach) extra += ECOLOGY.treeShelter;
    for (const r of island.rocks) if (Math.abs(r.x - cx) < reach && Math.abs(r.y - cy) < reach) extra += ECOLOGY.rockShelter;
    s += Math.min(0.3, extra);
    shelter[k] = clamp01(s);
  }
  const cellsOf = {} as Record<LandHabitat, Int32Array>;
  const fill = new Array<number>(LAND.length).fill(0);
  LAND.forEach((name, li) => (cellsOf[name] = new Int32Array(counts[li])));
  for (let k = 0; k < n; k++) {
    const li = habitat[k];
    if (li === NO_HABITAT) continue;
    cellsOf[LAND[li]][fill[li]++] = k;
  }
  return { w, h, cell: cellSize, habitat, px, py, shelter, cellsOf, food: new Float32Array(n), scar: new Float32Array(n) };
}

export function cellIndex(g: FoodGrid, x: number, y: number): number {
  const i = Math.min(g.w - 1, Math.max(0, Math.floor(x / g.cell)));
  const j = Math.min(g.h - 1, Math.max(0, Math.floor(y / g.cell)));
  return j * g.w + i;
}

/** Habitat at a point from the fine island raster (used for conditions). */
export function habitatAtPoint(x: number, y: number): HabitatId {
  return getIsland().habitatAt(x, y);
}

