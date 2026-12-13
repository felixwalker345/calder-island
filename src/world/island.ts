/**
 * Calder Island: the fixed, hand-designed map. Pure data and geometry, no DOM.
 * Shared by the simulation, the environment model and the renderer.
 */
import { SimRng, angleDiff, clamp, smoothstep } from '../core/rng';
import { fbm } from '../core/noise';
import type { HabitatId, Vec2 } from '../simulation/types';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../simulation/types';

export const CX = 800, CY = 500, RX = 640, RY = 380;
/** Habitat codes stored in the raster. */
export const HAB_CODES: readonly HabitatId[] = ['sea', 'beach', 'grassland', 'woodland', 'uplands', 'wetland'];
export const HAB = { sea: 0, beach: 1, grassland: 2, woodland: 3, uplands: 4, wetland: 5 } as const;

/** Voronoi seeds (x, y, habitat code) that, warped by noise, lay out the habitats. */
const SEEDS: readonly [number, number, number][] = [
  [500, 330, 4], [640, 255, 4], [390, 420, 4],
  [1040, 320, 3], [1200, 470, 3], [920, 290, 3], [1290, 600, 3],
  [820, 560, 2], [980, 690, 2], [680, 640, 2], [1120, 760, 2],
  [430, 640, 5], [540, 720, 5], [330, 560, 5],
];

export interface Pond { x: number; y: number; rx: number; ry: number }
export interface Tree { x: number; y: number; kind: number; scale: number; phase: number }
export interface Rock { x: number; y: number; r: number; seed: number }

export interface Island {
  readonly width: number;
  readonly height: number;
  /** Raster: GRID_W x GRID_H cells of CELL world units. */
  readonly gridW: number;
  readonly gridH: number;
  readonly cell: number;
  /** Habitat code per cell (see HAB). */
  readonly habitat: Uint8Array;
  /** Nearest and second-nearest habitat seeds and blend (for painting soft borders). */
  readonly hab1: Uint8Array;
  readonly hab2: Uint8Array;
  readonly blend: Float32Array;
  /** Normalised distance from centre relative to the coast (< 1 is land). */
  readonly coastS: Float32Array;
  /** Terrain height 0..~1.3, uplands highest. */
  readonly elevation: Float32Array;
  readonly ponds: readonly Pond[];
  readonly stream: readonly Vec2[];
  readonly nestSites: readonly Vec2[];
  readonly trees: readonly Tree[];
  readonly rocks: readonly Rock[];
  coastRadius(theta: number): number;
  coastS_at(x: number, y: number): number;
  habitatAt(x: number, y: number): HabitatId;
  habitatCodeAt(x: number, y: number): number;
  inPond(x: number, y: number, margin?: number): boolean;
  /** Land an organism may stand on (not sea, not pond). */
  isWalkable(x: number, y: number): boolean;
}

const ISLAND_SEED = 20261212;

export function buildIsland(): Island {
  const rng = new SimRng(ISLAND_SEED);
  const R = (a: number, b: number) => rng.range(a, b);
  const harm: [number, number, number][] = [];
  for (let k = 2; k <= 14; k++) harm.push([k, (0.075 / Math.pow(k, 0.8)) * R(0.6, 1.3), R(0, 6.283)]);
  const coastRadius = (th: number) => {
    let r = 1;
    for (const [k, a, p] of harm) r += a * Math.sin(k * th + p);
    r -= 0.11 * Math.exp(-(angleDiff(th, 1.75) ** 2) / (2 * 0.12 * 0.12));
    r -= 0.06 * Math.exp(-(angleDiff(th, -1.35) ** 2) / (2 * 0.22 * 0.22));
    r += 0.05 * Math.exp(-(angleDiff(th, -2.6) ** 2) / (2 * 0.35 * 0.35));
    return r;
  };
  const coastS_at = (x: number, y: number) => { const u = (x - CX) / RX, v = (y - CY) / RY; return Math.hypot(u, v) / coastRadius(Math.atan2(v, u)); };

  const cell = 2, gridW = WORLD_WIDTH / cell, gridH = WORLD_HEIGHT / cell, n = gridW * gridH;
  const habitat = new Uint8Array(n), hab1 = new Uint8Array(n), hab2 = new Uint8Array(n);
  const blend = new Float32Array(n), coastS = new Float32Array(n), elevation = new Float32Array(n);

  for (let j = 0; j < gridH; j++) for (let i = 0; i < gridW; i++) {
    const k = j * gridW + i, x = (i + 0.5) * cell, y = (j + 0.5) * cell, s = coastS_at(x, y);
    coastS[k] = s;
    if (s >= 1) continue;
    const wx = x + 230 * (fbm(x / 260, y / 260) - 0.5) + 70 * (fbm(x / 60, y / 60) - 0.5);
    const wy = y + 230 * (fbm(x / 260 + 40, y / 260 + 40) - 0.5) + 70 * (fbm(x / 60 + 7, y / 60) - 0.5);
    let d1 = 1e9, h1 = 0, d2 = 1e9, h2 = 0;
    for (const [sx, sy, h] of SEEDS) {
      const d = Math.hypot(wx - sx, wy - sy);
      if (d < d1) { if (h !== h1) { d2 = d1; h2 = h1; } d1 = d; h1 = h; } else if (d < d2 && h !== h1) { d2 = d; h2 = h; }
    }
    hab1[k] = h1; hab2[k] = h2 || h1; blend[k] = clamp((d2 - d1) / 120, 0, 1);
    const sn = s + (fbm(x / 40, y / 40) - 0.5) * 0.045;
    let hb = h1;
    if (sn > 0.93 && h1 !== HAB.uplands && smoothstep(0.93, 0.955, sn) > 0.5) hb = HAB.beach;
    habitat[k] = hb;
    const up = Math.exp(-((x - 520) ** 2 + (y - 320) ** 2) / (2 * 165 * 165));
    elevation[k] = Math.min(1, (1 - s) * 3) * 0.22 + up * 0.95 + fbm(x / 120, y / 120, 4) * 0.22 + fbm(x / 34, y / 34) * 0.12 * up;
  }

  const habitatCodeAt = (x: number, y: number) =>
    habitat[clamp(Math.floor(y / cell), 0, gridH - 1) * gridW + clamp(Math.floor(x / cell), 0, gridW - 1)];
  const ponds: Pond[] = [
    { x: 430, y: 640, rx: 58, ry: 30 }, { x: 515, y: 702, rx: 38, ry: 20 },
    { x: 380, y: 700, rx: 30, ry: 17 }, { x: 578, y: 652, rx: 22, ry: 12 },
  ].filter(p => coastS_at(p.x, p.y) < 0.86);
  for (const p of ponds) {
    // ponds are wetland
    for (let y = p.y - p.ry - 8; y < p.y + p.ry + 8; y += cell) for (let x = p.x - p.rx - 10; x < p.x + p.rx + 10; x += cell) {
      if (((x - p.x) / (p.rx + 10)) ** 2 + ((y - p.y) / (p.ry + 8)) ** 2 < 1) {
        const k = clamp(Math.floor(y / cell), 0, gridH - 1) * gridW + clamp(Math.floor(x / cell), 0, gridW - 1);
        if (habitat[k] !== HAB.sea && habitat[k] !== HAB.beach) habitat[k] = HAB.wetland;
      }
    }
  }
  const inPond = (x: number, y: number, m = 0) => ponds.some(p => ((x - p.x) / (p.rx + m)) ** 2 + ((y - p.y) / (p.ry + m)) ** 2 < 1);
  const isWalkable = (x: number, y: number) =>
    x > 0 && y > 0 && x < WORLD_WIDTH && y < WORLD_HEIGHT && coastS_at(x, y) < 0.955 && !inPond(x, y, 3);
  const stream: Vec2[] = [[612, 292], [585, 370], [552, 445], [520, 515], [478, 580], [448, 620]].map(([x, y]) => ({ x, y }));
  const nestSites: Vec2[] = [{ x: 628, y: 596 }];

  // fixed features: trees give shelter, rocks give basking spots
  const okGround = (x: number, y: number) => coastS_at(x, y) < 0.93 && !inPond(x, y, 8) && nestSites.every(n => Math.hypot(x - n.x, y - n.y) > 26);
  const far = (list: { x: number; y: number }[], x: number, y: number, d: number) => list.every(o => Math.hypot(o.x - x, o.y - y) > d);
  const trees: Tree[] = [], rocks: Rock[] = [];
  for (let t = 0; t < 6000 && trees.length < 112; t++) {
    const x = R(160, 1440), y = R(130, 880);
    if (!okGround(x, y)) continue;
    const h = habitatCodeAt(x, y);
    const want = h === HAB.woodland ? trees.length < 92 : h === HAB.grassland ? rng.chance(0.02) : h === HAB.uplands ? rng.chance(0.04) : h === HAB.wetland ? rng.chance(0.03) : false;
    if (want && far(trees, x, y, h === HAB.woodland ? 27 : 70)) {
      trees.push({ x, y, kind: h === HAB.uplands ? 3 : h === HAB.wetland ? 4 : rng.chance(0.12) ? 2 : rng.int(2), scale: R(0.78, 1.12), phase: R(0, 6) });
    }
  }
  for (let t = 0; t < 4000 && rocks.length < 70; t++) {
    const x = R(160, 1440), y = R(130, 880);
    if (!okGround(x, y)) continue;
    const h = habitatCodeAt(x, y);
    if ((h === HAB.uplands || (h === HAB.grassland && rng.chance(0.04))) && far(rocks, x, y, 26) && far(trees, x, y, 22)) {
      rocks.push({ x, y, r: h === HAB.uplands ? R(8, 22) : R(8, 13), seed: rng.int(1e4) });
    }
  }

  return {
    width: WORLD_WIDTH, height: WORLD_HEIGHT, gridW, gridH, cell,
    habitat, hab1, hab2, blend, coastS, elevation, ponds, stream, nestSites, trees, rocks,
    coastRadius, coastS_at, habitatCodeAt, inPond, isWalkable,
    habitatAt: (x, y) => HAB_CODES[habitatCodeAt(x, y)],
  };
}

let cached: Island | null = null;
/** The one island, built on first use (about 0.2 s). */
export function getIsland(): Island { return (cached ??= buildIsland()); }
