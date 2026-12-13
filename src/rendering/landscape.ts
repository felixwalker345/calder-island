/**
 * The island reacting to the player's actions and to the climate. A visual layer only: every
 * strength comes from the environment (see landscapeLevels.ts), so the ground browns when the
 * simulation's ground browns, ponds shrink when the wetland dries, and insects thin when food does.
 *
 * Three passes, called by the renderer:
 *  - drawGround: washes over each habitat (cached), ponds, the stream, cut strips, food piles, seedlings
 *  - props: things that stand up (log piles, goats, hawk perches, traps, stumps, the dam), depth-sorted with trees
 *  - drawAir: insect swarms and the seeded rain clouds
 */
import { HAB, type Island } from '../world/island';
import type { InterventionKind } from '../environment/types';
import { INK, css, hex, mix, mulberry, type RGB } from './color';
import { spriteLevel, type Sprite } from './sprites';
import { MAIN, activeActions, actionKey, habitatLevels, type HabitatLevels, type LandscapeSource, type MainHabitat } from './landscapeLevels';

interface P { x: number; y: number }
interface Goat { x: number; y: number; tx: number; ty: number; face: number; graze: number; wait: number; ph: number; coat: number }
interface Presence { kind: InterventionKind; habitat: MainHabitat | null; k: number; on: boolean; elapsed: number; goats?: Goat[] }
/** Something that stands up off the ground, for the renderer's depth sort. */
export interface Prop { y: number; draw(g: CanvasRenderingContext2D, t: number, px: number): void }

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const KIND_SLOT: Record<InterventionKind, number> = {
  supplementFood: 0, irrigate: 1, buildShelter: 2, restoreVegetation: 3, firebreak: 4, seedClouds: 5,
  graze: 6, drain: 7, clearCover: 8, cullInsects: 9, hawkPerches: 10,
};
const SLOTS = 11;
const NONE: HabitatLevels = { brown: 0, green: 0, dry: 0, wet: 0, flood: 0, frost: 0, plants: 1, insects: 1 };
/** Pop-in with a little overshoot, so props land rather than fade. */
const settle = (k: number) => { const u = clamp(k, 0, 1) - 1; return 1 + 2.2 * u * u * u + 1.2 * u * u; };
const SS = 3;
/** Props are drawn a little larger than life so they read at the whole-island zoom, like the skinks. */
const BIG = 1.5;

export class Landscape {
  /** The environment being shown. The renderer never writes to it. */
  src: LandscapeSource | null = null;
  readonly levels: Record<MainHabitat, HabitatLevels> = { woodland: { ...NONE }, grassland: { ...NONE }, uplands: { ...NONE }, wetland: { ...NONE } };
  /** Eased versions of the levels the ground is painted from (the simulation moves in steps). */
  private shown: Record<MainHabitat, HabitatLevels> = { woodland: { ...NONE }, grassland: { ...NONE }, uplands: { ...NONE }, wetland: { ...NONE } };
  private presence = new Map<string, Presence>();
  private sampleAt = -1;
  private anchors: Record<MainHabitat, P[]>;
  private stream: { pts: P[]; hab: Uint8Array };
  private channels = new Map<MainHabitat, { pts: P[]; inStream: boolean; dam: P; dir: number }>();
  private strips: P[][];
  private overlay: HTMLCanvasElement | null = null; private overlayKey = ''; private overlayAt = 0;
  private scratch: HTMLCanvasElement | null = null;
  private noise: HTMLCanvasElement | null = null;
  private crack: HTMLCanvasElement | null = null;
  private pondCracks: CanvasPattern | null = null;
  private sprites = new Map<string, Sprite>();
  private cloudSprite: HTMLCanvasElement | null = null;
  private props: Prop[] = [];

  constructor(readonly isl: Island, private readonly maskOf: (h: MainHabitat) => HTMLCanvasElement) {
    this.stream = this.sampleStream();
    this.anchors = { woodland: this.findAnchors('woodland'), grassland: this.findAnchors('grassland'), uplands: this.findAnchors('uplands'), wetland: this.findAnchors('wetland') };
    this.strips = this.makeStrips();
  }

  reset(): void { this.presence.clear(); this.sampleAt = -1; for (const h of MAIN) { this.levels[h] = { ...NONE }; this.shown[h] = { ...NONE }; } }

  // ------------------------------------------------------------ state

  /** Reads the environment (a few times a second) and eases everything toward it. */
  update(t: number, dt: number, animating: boolean): void {
    const src = this.src; if (!src) return;
    if (t >= this.sampleAt) {
      this.sampleAt = t + 0.25;
      for (const h of MAIN) this.levels[h] = habitatLevels(h, src.habitatReport(h));
      const live = new Set<string>();
      for (const a of activeActions(src)) {
        const key = actionKey(a); live.add(key);
        let p = this.presence.get(key);
        if (!p) { p = { kind: a.kind, habitat: a.habitat, k: 0, on: true, elapsed: a.elapsed }; this.presence.set(key, p); }
        p.on = true; p.elapsed = a.elapsed;
      }
      for (const [key, p] of this.presence) if (!live.has(key)) p.on = false;
    }
    const f = Math.min(1, dt * 1.5);
    for (const h of MAIN) {
      const a = this.shown[h], b = this.levels[h];
      for (const k in a) { const kk = k as keyof HabitatLevels; a[kk] += (b[kk] - a[kk]) * f; }
    }
    for (const [key, p] of this.presence) {
      p.k = clamp(p.k + (p.on ? dt / 1.2 : -dt / 2.5), 0, 1);
      if (!p.on && p.k <= 0) { this.presence.delete(key); continue; }
      if (p.kind === 'graze' && p.habitat) this.moveGoats(p, dt, animating);
    }
  }
  private each(kind: InterventionKind, fn: (p: Presence) => void): void { for (const p of this.presence.values()) if (p.kind === kind && p.k > 0.002) fn(p); }
  /** How tall and how straw-coloured the grass tufts of a habitat code are drawn. */
  tuftLook(code: number): { scale: number; brown: number; frost: number } {
    const h = code === HAB.woodland ? 'woodland' : code === HAB.grassland ? 'grassland' : code === HAB.uplands ? 'uplands' : code === HAB.wetland ? 'wetland' : null;
    if (!h) return { scale: 1, brown: 0, frost: 0 };
    const l = this.shown[h];
    return { scale: 0.35 + 0.65 * Math.min(1.15, l.plants) ** 0.9, brown: Math.min(1, l.brown * 0.9 + l.dry * 0.3), frost: l.frost };
  }

  // ------------------------------------------------------------ ground

  drawGround(g: CanvasRenderingContext2D, t: number, vis: (x: number, y: number) => boolean): void {
    if (!this.src) return;
    this.drawPonds(g, t);
    this.each('irrigate', p => p.habitat && this.drawWater(g, t, p.habitat, p.k, true));
    this.each('drain', p => p.habitat && this.drawWater(g, t, p.habitat, p.k, false));
    this.each('firebreak', p => this.drawStrips(g, p.k));
    this.each('clearCover', p => p.habitat && this.drawRaked(g, p.habitat, p.k, vis));
    this.each('supplementFood', p => p.habitat && this.drawFood(g, p.habitat, p.k, p.elapsed, vis));
    this.each('restoreVegetation', p => p.habitat && this.drawSeedlings(g, t, p.habitat, p.k, p.elapsed, vis));
  }

  /**
   * The washes over each habitat: browner, drier, greener, wetter, flooded or frosted than a normal year.
   * The renderer paints this into its cached ground layer (so it costs nothing on frames where it has not changed);
   * the key changes whenever it is repainted.
   */
  washKey = '';
  washes(t: number): HTMLCanvasElement | null {
    const ov = this.paintWashes(t);
    this.washKey = ov ? this.overlayKey : '';
    return ov;
  }
  private paintWashes(t: number): HTMLCanvasElement | null {
    const q = (v: number) => Math.round(v * 30);
    let key = '';
    for (const h of MAIN) { const l = this.shown[h]; key += `${q(l.brown)},${q(l.green)},${q(l.dry)},${q(l.wet)},${q(l.flood)},${q(l.frost)}|`; }
    if (!/[1-9]/.test(key)) return null;
    // repaint at most a couple of times a second: the washes change over game days, not frames
    if (this.overlay && (key === this.overlayKey || t < this.overlayAt)) return this.overlay;
    this.overlayKey = key; this.overlayAt = t + 0.4;
    // half the habitat grid is plenty for soft washes, and cheap to composite
    const w = this.isl.gridW >> 1, hgt = this.isl.gridH >> 1;
    const mk = (c: HTMLCanvasElement | null) => { c ??= document.createElement('canvas'); if (c.width !== w || c.height !== hgt) { c.width = w; c.height = hgt; } return c; };
    const ov = (this.overlay = mk(this.overlay)), tmp = (this.scratch = mk(this.scratch));
    const og = ov.getContext('2d')!, tg = tmp.getContext('2d')!;
    og.clearRect(0, 0, w, hgt);
    const crack = tg.createPattern(this.crackTile(), 'repeat')!;
    for (const h of MAIN) {
      const l = this.shown[h];
      if (Math.max(l.brown, l.green, l.dry, l.wet, l.flood, l.frost) < 0.02) continue;
      tg.globalCompositeOperation = 'source-over'; tg.globalAlpha = 1; tg.clearRect(0, 0, w, hgt);
      const wash = (c: string, a: number) => { if (a < 0.01) return; tg.globalAlpha = a; tg.fillStyle = c; tg.fillRect(0, 0, w, hgt); };
      wash('rgb(184,146,82)', 0.42 * l.brown);
      wash('rgb(218,196,146)', 0.28 * l.dry);
      if (l.dry > 0.05) { tg.globalAlpha = 0.75 * l.dry; tg.fillStyle = crack; tg.fillRect(0, 0, w, hgt); }
      wash('rgb(92,150,62)', 0.3 * l.green);
      wash('rgb(48,92,86)', 0.22 * l.wet);
      wash('rgb(118,168,176)', 0.5 * l.flood);
      wash('rgb(238,244,250)', 0.55 * l.frost);
      tg.globalAlpha = 1; tg.globalCompositeOperation = 'destination-in'; tg.drawImage(this.maskOf(h), 0, 0, w, hgt);
      og.drawImage(tmp, 0, 0);
    }
    // gouache: uneven, blotchy pigment rather than a flat tint
    og.globalCompositeOperation = 'destination-in'; og.drawImage(this.blotches(), 0, 0, w, hgt); og.globalCompositeOperation = 'source-over';
    return ov;
  }
  private blotches(): HTMLCanvasElement {
    if (this.noise) return this.noise;
    const rnd = mulberry(91), sw = 120, sh = 76, c = document.createElement('canvas'); c.width = sw; c.height = sh;
    const g = c.getContext('2d')!, im = g.createImageData(sw, sh);
    for (let i = 0; i < sw * sh; i++) { const v = rnd(); im.data[i * 4 + 3] = 150 + 105 * v * v; }
    g.putImageData(im, 0, 0);
    return (this.noise = c);
  }
  private crackTile(): HTMLCanvasElement {
    if (this.crack) return this.crack;
    const rnd = mulberry(5), n = 32, c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d')!; g.strokeStyle = 'rgba(96,70,44,.85)'; g.lineWidth = 0.7; g.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      let x = rnd() * n, y = rnd() * n, a = rnd() * 6.283; g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 4; s++) { a += (rnd() - 0.5) * 1.6; x += Math.cos(a) * 5; y += Math.sin(a) * 5; g.lineTo(x, y); }
      g.stroke();
    }
    return (this.crack = c);
  }

  /** Ponds shrink to a cracked mud rim as the wetland dries, and brim over when it is very wet. */
  private drawPonds(g: CanvasRenderingContext2D, t: number): void {
    const l = this.shown.wetland, shrink = 0.62 * l.dry, swell = 0.14 * l.wet + 0.22 * l.flood;
    if (shrink < 0.02 && swell < 0.02) return;
    for (const p of this.isl.ponds) {
      if (swell >= 0.02) {
        g.fillStyle = `rgba(108,160,150,${0.55 * Math.min(1, swell * 6)})`; g.beginPath();
        g.ellipse(p.x, p.y, p.rx * (1 + swell), p.ry * (1 + swell), 0, 0, 6.283); g.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, 6.283); g.fill('evenodd');
      }
      if (shrink < 0.02) continue;
      g.fillStyle = '#9E8159'; g.beginPath(); g.ellipse(p.x, p.y, p.rx + 1.5, p.ry + 1.5, 0, 0, 6.283); g.fill();
      g.save(); g.clip(); g.globalAlpha = 0.55; g.fillStyle = (this.pondCracks ??= g.createPattern(this.crackTile(), 'repeat')!); g.fillRect(p.x - p.rx - 2, p.y - p.ry - 2, p.rx * 2 + 4, p.ry * 2 + 4); g.restore();
      const k = 1 - shrink, rx = p.rx * k, ry = p.ry * k;
      if (k > 0.05) {
        const gr = g.createRadialGradient(p.x - rx * 0.2, p.y - ry * 0.2, 1, p.x, p.y, rx); gr.addColorStop(0, '#4E7A70'); gr.addColorStop(1, '#86B2A2');
        g.fillStyle = gr; g.beginPath(); g.ellipse(p.x, p.y, rx, ry, 0, 0, 6.283); g.fill();
        g.strokeStyle = 'rgba(225,240,232,.5)'; g.lineWidth = 0.9; g.setLineDash([5, 7]); g.lineDashOffset = -t * 2; g.stroke(); g.setLineDash([]);
      }
      g.strokeStyle = 'rgba(58,46,37,.55)'; g.lineWidth = 1; g.beginPath(); g.ellipse(p.x, p.y, p.rx + 1.5, p.ry + 1.5, 0, 0, 6.283); g.stroke();
    }
  }

  private sampleStream(): { pts: P[]; hab: Uint8Array } {
    const S = this.isl.stream, pts: P[] = [];
    // the same curve the terrain painter draws: quadratic through the midpoints
    let prev = S[0];
    const segs: [P, P, P][] = [];
    for (let i = 1; i < S.length - 1; i++) { const a = S[i], b = S[i + 1], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; segs.push([prev, a, m]); prev = m; }
    segs.push([prev, prev, S[S.length - 1]]);
    for (const [a, c, b] of segs) for (let s = 0; s < 12; s++) { const u = s / 12, v = 1 - u; pts.push({ x: v * v * a.x + 2 * u * v * c.x + u * u * b.x, y: v * v * a.y + 2 * u * v * c.y + u * u * b.y }); }
    pts.push(S[S.length - 1]);
    return { pts, hab: Uint8Array.from(pts, p => this.isl.habitatCodeAt(p.x, p.y)) };
  }
  /** Where the water reaches a habitat: along the stream if it runs through, or a dug channel from the nearest bend. */
  private channel(h: MainHabitat) {
    let c = this.channels.get(h); if (c) return c;
    const code = HAB[h], { pts, hab } = this.stream;
    const idx: number[] = []; for (let i = 0; i < pts.length; i++) if (hab[i] === code) idx.push(i);
    if (idx.length > 4) {
      // the run inside the habitat; the dam sits where the stream comes in (a little way down if it rises here)
      const run = pts.slice(idx[0], idx[idx.length - 1] + 1), di = idx[0] === 0 ? Math.floor(run.length * 0.25) : 1;
      const a = run[Math.max(0, di - 1)], b = run[Math.min(run.length - 1, di + 1)];
      c = { pts: run.slice(di), inStream: true, dam: run[di], dir: Math.atan2(b.y - a.y, b.x - a.x) };
    } else {
      const end = this.anchors[h][0] ?? pts[0];
      let bi = 0, bd = Infinity; for (let i = 0; i < pts.length; i++) { const d = Math.hypot(pts[i].x - end.x, pts[i].y - end.y); if (d < bd) { bd = d; bi = i; } }
      const s = pts[bi], dx = end.x - s.x, dy = end.y - s.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      const run: P[] = [];
      for (let i = 0; i <= 24; i++) { const u = i / 24, bend = Math.sin(u * Math.PI) * len * 0.12 + Math.sin(u * 9) * 3; run.push({ x: s.x + dx * u + nx * bend, y: s.y + dy * u + ny * bend }); }
      c = { pts: run, inStream: false, dam: run[1], dir: Math.atan2(run[2].y - run[0].y, run[2].x - run[0].x) };
    }
    this.channels.set(h, c);
    return c;
  }
  private path(g: CanvasRenderingContext2D, pts: readonly P[]): void { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); }
  /** The stream diverted into a habitat (fresh running water), or dammed off (a dry, cracked bed). */
  private drawWater(g: CanvasRenderingContext2D, t: number, h: MainHabitat, k: number, wet: boolean): void {
    const c = this.channel(h), pts = c.pts;
    // the channel is dug out from the stream: it draws itself along as k rises
    const n = Math.max(2, Math.round(pts.length * (c.inStream ? 1 : clamp(k * 1.4, 0, 1))));
    const run = pts.slice(0, n);
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    if (wet) {
      if (!c.inStream) { this.path(g, run); g.strokeStyle = `rgba(110,88,58,${0.7 * k})`; g.lineWidth = 7; g.stroke(); }
      this.path(g, run); g.strokeStyle = `rgba(86,150,146,${0.95 * k})`; g.lineWidth = c.inStream ? 9 : 4.6; g.stroke();
      this.path(g, run); g.strokeStyle = `rgba(214,240,232,${0.75 * k})`; g.lineWidth = 1.2; g.setLineDash([5, 8]); g.lineDashOffset = -t * 14; g.stroke(); g.setLineDash([]);
      if (c.inStream) {
        // little side runnels soak the ground either side
        for (const f of [0.3, 0.65]) {
          const i = Math.floor(f * (pts.length - 1)), p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], a = Math.atan2(q.y - p.y, q.x - p.x);
          for (const sd of [1, -1]) {
            const L = 26 * k, b = a + sd * 1.1;
            g.beginPath(); g.moveTo(p.x, p.y); g.quadraticCurveTo(p.x + Math.cos(b) * L * 0.6 + Math.cos(a) * 6, p.y + Math.sin(b) * L * 0.6 + Math.sin(a) * 6, p.x + Math.cos(b) * L, p.y + Math.sin(b) * L);
            g.strokeStyle = `rgba(86,150,146,${0.8 * k})`; g.lineWidth = 2.6; g.stroke();
          }
        }
      }
    } else {
      const dry = 0.45 + 0.55 * this.shown[h].dry;
      this.path(g, run); g.strokeStyle = `rgba(116,92,60,${0.75 * k})`; g.lineWidth = c.inStream ? 9.5 : 7; g.stroke();
      this.path(g, run); g.strokeStyle = `rgba(170,140,98,${k * dry})`; g.lineWidth = c.inStream ? 7 : 4.6; g.stroke();
      this.path(g, run); g.strokeStyle = `rgba(92,70,46,${0.6 * k * dry})`; g.lineWidth = 0.8; g.setLineDash([2, 3, 6, 4]); g.stroke(); g.setLineDash([]);
      // water backs up behind the dam
      const d = c.dam, ux = Math.cos(c.dir), uy = Math.sin(c.dir);
      g.fillStyle = `rgba(96,156,150,${0.85 * k})`; g.beginPath(); g.ellipse(d.x - ux * 9, d.y - uy * 9, 10 * k, 6 * k, c.dir, 0, 6.283); g.fill();
    }
    g.restore();
  }

  private makeStrips(): P[][] {
    const isl = this.isl, lines: P[][] = [];
    const routes: P[][] = [[{ x: 700, y: 330 }, { x: 760, y: 560 }, { x: 815, y: 870 }], [{ x: 985, y: 190 }, { x: 1005, y: 520 }, { x: 1080, y: 860 }], [{ x: 560, y: 560 }, { x: 900, y: 620 }, { x: 1360, y: 470 }]];
    for (const [a, c, b] of routes) {
      let cur: P[] = [];
      for (let s = 0; s <= 90; s++) {
        const u = s / 90, v = 1 - u, w = Math.sin(u * 23) * 3 + Math.sin(u * 7 + 1) * 6;
        const x = v * v * a.x + 2 * u * v * c.x + u * u * b.x + w, y = v * v * a.y + 2 * u * v * c.y + u * u * b.y;
        // cut only through what burns: grass and woodland, not rock, marsh or water
        const h = isl.habitatCodeAt(x, y);
        const ok = (h === HAB.grassland || h === HAB.woodland) && isl.coastS_at(x, y) < 0.9 && !isl.inPond(x, y, 10) && this.stream.pts.every(p => Math.hypot(p.x - x, p.y - y) > 12);
        if (ok) cur.push({ x, y }); else if (cur.length) { if (cur.length > 2) lines.push(cur); cur = []; }
      }
      if (cur.length > 2) lines.push(cur);
    }
    return lines;
  }
  /** Firebreaks: mown strips of bare earth across the island. */
  private drawStrips(g: CanvasRenderingContext2D, k: number): void {
    // routes already avoid the coast, water and rock, so no clip is needed; solid strokes keep this cheap
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    for (const s of this.strips) {
      const n = Math.max(2, Math.round(s.length * clamp(k * 1.3, 0, 1))), run = s.slice(0, n);
      this.path(g, run);
      g.strokeStyle = `rgba(150,124,80,${0.35 * k})`; g.lineWidth = 13; g.stroke();
      g.strokeStyle = `rgba(212,194,146,${0.8 * k})`; g.lineWidth = 10; g.stroke();
      g.strokeStyle = `rgba(176,154,108,${0.4 * k})`; g.lineWidth = 3; g.stroke();
    }
    g.restore();
  }
  private spots(h: MainHabitat, kind: InterventionKind, n: number): P[] {
    const a = this.anchors[h], out: P[] = [];
    for (let i = KIND_SLOT[kind]; i < a.length && out.length < n; i += SLOTS) out.push(a[i]);
    return out;
  }
  /** Brush and logs cleared: raked, bare patches. */
  private drawRaked(g: CanvasRenderingContext2D, h: MainHabitat, k: number, vis: (x: number, y: number) => boolean): void {
    for (const p of this.spots(h, 'clearCover', 9)) {
      if (!vis(p.x, p.y)) continue;
      g.fillStyle = `rgba(196,172,128,${0.85 * k})`; g.beginPath(); g.ellipse(p.x + 6, p.y + 2, 20, 9, -0.1, 0, 6.283); g.fill();
      g.strokeStyle = `rgba(128,100,66,${0.6 * k})`; g.lineWidth = 0.8; g.beginPath();
      for (let i = -3; i <= 3; i++) { g.moveTo(p.x - 10 + i * 0.6, p.y + i * 2.2); g.lineTo(p.x + 22 + i * 0.6, p.y + i * 2.2 - 1.5); }
      g.stroke();
    }
  }
  /** Scattered seed and fruit piles; they shrink as the food is eaten over the action's days. */
  private drawFood(g: CanvasRenderingContext2D, h: MainHabitat, k: number, elapsed: number, vis: (x: number, y: number) => boolean): void {
    const left = 1.5 * settle(k) * (1 - 0.7 * elapsed), cols = ['#D6A44A', '#A8743A', '#B8413A', '#ECCB78'];
    const spots = this.spots(h, 'supplementFood', 10);
    for (let ci = 0; ci < cols.length; ci++) {
      g.fillStyle = cols[ci]; g.beginPath();
      spots.forEach((p, si) => {
        if (!vis(p.x, p.y)) return;
        const rnd = mulberry(si * 31 + ci);
        for (let i = 0; i < 6; i++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 7 * left, r = (ci === 2 ? 1.6 : 1.1) * (0.6 + 0.4 * left); g.moveTo(p.x + Math.cos(a) * d + r, p.y + Math.sin(a) * d * 0.55); g.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.55, r, 0, 6.283); }
      });
      g.fill();
    }
  }
  /** Replanting: rows of seedlings that grow over the action's days. */
  private drawSeedlings(g: CanvasRenderingContext2D, t: number, h: MainHabitat, k: number, elapsed: number, vis: (x: number, y: number) => boolean): void {
    const grow = 1.4 * (0.3 + 0.7 * Math.min(1, elapsed * 1.2)) * settle(k);
    for (const [si, p] of this.spots(h, 'restoreVegetation', 10).entries()) {
      if (!vis(p.x, p.y)) continue;
      g.fillStyle = `rgba(116,90,58,${0.5 * k})`; g.beginPath(); g.ellipse(p.x + 4, p.y + 1, 19, 8, 0, 0, 6.283); g.fill();
      g.fillStyle = `rgba(110,170,80,${0.3 * k * grow})`; g.beginPath(); g.ellipse(p.x + 4, p.y + 1, 19 + 12 * elapsed, 9 + 5 * elapsed, 0, 0, 6.283); g.fill();
      const rnd = mulberry(si * 13 + 7);
      for (let i = 0; i < 6; i++) {
        const x = p.x - 9 + (i % 3) * 9 + rnd() * 2, y = p.y - 3 + Math.floor(i / 3) * 6, s = grow * (0.8 + 0.4 * rnd()), sw = Math.sin(t * 1.6 + x) * 0.6 * s;
        g.strokeStyle = '#4E7A3E'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x, y); g.lineTo(x + sw, y - 7 * s); g.stroke();
        g.fillStyle = '#7FB255'; g.strokeStyle = INK; g.lineWidth = 0.4;
        for (const sd of [1, -1]) { g.beginPath(); g.ellipse(x + sw + sd * 2.4 * s, y - 6.4 * s, 2.6 * s, 1.2 * s, sd * -0.5, 0, 6.283); g.fill(); g.stroke(); }
      }
    }
  }

  // ------------------------------------------------------------ props

  /** Standing props this frame, for the renderer to sort with trees and skinks. */
  standing(vis: (x: number, y: number) => boolean): readonly Prop[] {
    const out = this.props; out.length = 0;
    const add = (p: P, y: number, draw: Prop['draw']) => { if (vis(p.x, p.y)) out.push({ y, draw }); };
    this.each('buildShelter', pr => pr.habitat && this.spots(pr.habitat, 'buildShelter', 9).forEach((p, i) => add(p, p.y, (g, _t, px) => this.sprite(g, i % 3 === 2 ? 'cairn' : `logs${i % 2}`, p, settle(pr.k), px))));
    this.each('clearCover', pr => pr.habitat && this.spots(pr.habitat, 'clearCover', 9).forEach((p, i) => { if (i % 2 === 0) add({ x: p.x + 12, y: p.y - 2 }, p.y - 2, (g, _t, px) => this.sprite(g, 'stump', { x: p.x + 12, y: p.y - 2 }, settle(pr.k), px)); }));
    this.each('cullInsects', pr => pr.habitat && this.spots(pr.habitat, 'cullInsects', 7).forEach(p => add(p, p.y, (g, _t, px) => this.sprite(g, 'trap', p, settle(pr.k), px))));
    this.each('hawkPerches', pr => pr.habitat && this.spots(pr.habitat, 'hawkPerches', 4).forEach((p, i) => add(p, p.y, (g, t, px) => this.perch(g, t, p, pr.k, i, px))));
    this.each('drain', pr => { if (!pr.habitat) return; const c = this.channel(pr.habitat); add(c.dam, c.dam.y + 3, g => this.dam(g, c.dam, c.dir, settle(pr.k))); });
    this.each('graze', pr => { for (const gt of pr.goats ?? []) add(gt, gt.y, (g, t) => this.goat(g, t, gt, pr.k)); });
    return out;
  }
  private sprite(g: CanvasRenderingContext2D, name: string, p: P, s: number, px: number): void {
    if (s <= 0.01) return;
    const sp = this.sprites.get(name) ?? this.bake(name);
    g.save(); g.translate(p.x, p.y); g.scale(s * BIG, s * BIG); g.globalAlpha = Math.min(1, s * 1.5);
    g.drawImage(spriteLevel(sp, px * s * BIG), -sp.ox, -sp.oy, sp.w, sp.h); g.restore();
  }
  private bake(name: string): Sprite {
    const w = 40, h = 30, ox = 20, oy = 22, c = document.createElement('canvas'); c.width = w * SS; c.height = h * SS;
    const g = c.getContext('2d')!; g.scale(SS, SS); g.translate(ox, oy); g.lineJoin = 'round';
    const shadow = (rx: number, ry: number) => { g.fillStyle = 'rgba(40,34,28,.28)'; g.beginPath(); g.ellipse(3, 1.5, rx, ry, 0, 0, 6.283); g.fill(); };
    const stone = (x: number, y: number, r: number) => {
      g.fillStyle = '#A99C88'; g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.ellipse(x, y, r, r * 0.72, 0, 0, 6.283); g.fill(); g.stroke();
      g.fillStyle = '#D6CCBA'; g.beginPath(); g.ellipse(x - r * 0.3, y - r * 0.3, r * 0.5, r * 0.3, -0.3, 0, 6.283); g.fill();
    };
    const log = (x: number, y: number, l: number, r: number) => {
      g.fillStyle = '#8A6440'; g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.roundRect(x - l / 2, y - r, l, r * 2, r); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(58,40,26,.5)'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(x - l / 2 + 3, y - r * 0.2); g.lineTo(x + l / 2 - 4, y - r * 0.35); g.stroke();
      g.fillStyle = '#D9B98A'; g.strokeStyle = INK; g.lineWidth = 0.7; g.beginPath(); g.ellipse(x + l / 2 - 1, y, r * 0.55, r, 0, 0, 6.283); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(138,100,64,.8)'; g.lineWidth = 0.4; g.beginPath(); g.ellipse(x + l / 2 - 1, y, r * 0.25, r * 0.5, 0, 0, 6.283); g.stroke();
    };
    if (name === 'logs0' || name === 'logs1') {
      shadow(15, 5);
      if (name === 'logs1') stone(-11, -1, 4.5);
      log(-1, -2.5, 20, 2.8); log(3, -2, 19, 2.8); log(1, -6.8, 18, 2.6);
      if (name === 'logs0') stone(12, 0, 3.6);
    } else if (name === 'cairn') {
      shadow(10, 4); stone(0, -2, 7); stone(-1, -8, 5.2); stone(0.5, -12.5, 3.6); stone(-5, 0, 3);
    } else if (name === 'stump') {
      shadow(7, 3);
      g.fillStyle = '#7A5638'; g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-5, -6); g.lineTo(-5.6, 0); g.quadraticCurveTo(0, 2.6, 5.6, 0); g.lineTo(5, -6); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#DDBE8C'; g.beginPath(); g.ellipse(0, -6, 5, 2.2, 0, 0, 6.283); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(138,100,64,.8)'; g.lineWidth = 0.4; g.beginPath(); g.ellipse(0, -6, 2.6, 1.1, 0, 0, 6.283); g.stroke();
      g.fillStyle = '#C9B48A'; g.beginPath(); for (const [x, y] of [[-9, 1], [8, 2], [10, -1]]) { g.moveTo(x + 1.6, y); g.ellipse(x, y, 1.6, 0.8, 0.4, 0, 6.283); } g.fill();
    } else if (name === 'trap') {
      shadow(5, 2);
      g.strokeStyle = '#6B4A2E'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -16); g.stroke();
      g.fillStyle = '#EACB4E'; g.strokeStyle = INK; g.lineWidth = 0.7; g.beginPath(); g.rect(-4.5, -20, 9, 7); g.fill(); g.stroke();
      g.fillStyle = INK; const rnd = mulberry(3); for (let i = 0; i < 7; i++) g.fillRect(-3.5 + rnd() * 7, -19 + rnd() * 5, 0.9, 0.9);
    }
    const sp: Sprite = { c, w, h, ox, oy };
    this.sprites.set(name, sp);
    return sp;
  }
  /** A wooden perch with a hawk on it, watching the ground and turning its head. */
  private perch(g: CanvasRenderingContext2D, t: number, p: P, k: number, i: number, _px: number): void {
    const s = settle(k), top = -34 * s;
    g.save(); g.translate(p.x, p.y); g.scale(1.45, 1.45); g.globalAlpha = Math.min(1, k * 1.5);
    g.fillStyle = 'rgba(40,34,28,.25)'; g.beginPath(); g.ellipse(10, 2, 4, 1.6, 0, 0, 6.283); g.fill();
    g.strokeStyle = INK; g.lineWidth = 2.6; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, top); g.moveTo(-6, top); g.lineTo(6, top); g.stroke();
    g.strokeStyle = '#8A6440'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, top); g.moveTo(-5.5, top); g.lineTo(5.5, top); g.stroke();
    // the hawk lands once the perch is up
    const land = clamp((k - 0.55) / 0.45, 0, 1);
    if (land > 0) {
      g.translate(0, top - 1 - (1 - land) * 18); g.globalAlpha = land;
      const look = Math.sin(t * 0.7 + i * 2.1) > 0.3 ? 1 : Math.sin(t * 0.5 + i) > 0.6 ? -1 : 0;
      g.lineWidth = 0.8; g.strokeStyle = INK;
      g.fillStyle = '#B86A3A'; g.beginPath(); g.moveTo(-1.6, -2); g.lineTo(-2.4, 7); g.lineTo(1.4, 7); g.lineTo(1.4, -2); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#8C6444'; g.beginPath(); g.ellipse(0, -6, 4.2, 6.6, 0.08, 0, 6.283); g.fill(); g.stroke();
      g.fillStyle = '#E2CFAE'; g.beginPath(); g.ellipse(0.8, -5, 2.4, 4.4, 0, 0, 6.283); g.fill();
      g.fillStyle = '#7A5438'; g.beginPath(); g.ellipse(-1.8, -5.4, 2.6, 5.4, 0.18, 0, 6.283); g.fill(); g.stroke();
      g.fillStyle = '#E2CFAE'; g.beginPath(); g.arc(0.4 + look * 0.6, -13, 3, 0, 6.283); g.fill(); g.stroke();
      const bx = look >= 0 ? 1 : -1;
      g.fillStyle = '#D9A441'; g.beginPath(); g.moveTo(0.4 + bx * 2.6, -13.6); g.lineTo(0.4 + bx * 4.8, -12.4); g.lineTo(0.4 + bx * 2.4, -11.8); g.closePath(); g.fill();
      g.fillStyle = INK; g.beginPath(); g.arc(0.4 + bx * 1.3 + look * 0.4, -13.6, 0.6, 0, 6.283); g.fill();
      g.strokeStyle = '#D9A441'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-1, 0.4); g.lineTo(-1, 1.4); g.moveTo(1, 0.4); g.lineTo(1, 1.4); g.stroke();
    }
    g.restore();
  }
  /** Logs and stones laid across the water, across the flow. */
  private dam(g: CanvasRenderingContext2D, p: P, dir: number, s: number): void {
    if (s <= 0.01) return;
    g.save(); g.translate(p.x, p.y); g.rotate(dir + Math.PI / 2); g.scale(s * 1.4, s * 1.4);
    g.fillStyle = 'rgba(40,34,28,.28)'; g.beginPath(); g.ellipse(2, 3, 13, 4, 0, 0, 6.283); g.fill();
    for (const [y, l] of [[1.5, 22], [-2.5, 20], [-6, 17]] as const) {
      g.fillStyle = '#8A6440'; g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.roundRect(-l / 2, y - 2.2, l, 4.4, 2.2); g.fill(); g.stroke();
      g.fillStyle = '#D9B98A'; g.beginPath(); g.ellipse(l / 2 - 1, y, 1.3, 2.2, 0, 0, 6.283); g.fill(); g.stroke();
    }
    g.fillStyle = '#A99C88'; g.strokeStyle = INK; g.lineWidth = 0.7;
    for (const [x, y, r] of [[-12, 3, 3.2], [12, 3.5, 3.6], [-4, 5, 2.4], [5, 5, 2.6]] as const) { g.beginPath(); g.ellipse(x, y, r, r * 0.7, 0, 0, 6.283); g.fill(); g.stroke(); }
    g.restore();
  }

  // goats: wander within their habitat, heads down to graze most of the time
  private moveGoats(p: Presence, dt: number, animating: boolean): void {
    const h = p.habitat!, code = HAB[h];
    if (!p.goats) {
      const rnd = mulberry(KIND_SLOT.graze * 97 + code);
      p.goats = this.spots(h, 'graze', 6).map((s, i) => ({ x: s.x, y: s.y, tx: s.x, ty: s.y, face: rnd() < 0.5 ? 1 : -1, graze: 0, wait: rnd() * 3, ph: rnd() * 6, coat: i % 3 }));
    }
    if (!animating) return;
    for (const gt of p.goats) {
      const dx = gt.tx - gt.x, dy = gt.ty - gt.y, d = Math.hypot(dx, dy);
      if (d > 1) { const v = Math.min(d, 9 * dt); gt.x += (dx / d) * v; gt.y += (dy / d) * v; gt.face = dx >= 0 ? 1 : -1; gt.graze = Math.max(0, gt.graze - dt * 3); continue; }
      gt.graze = Math.min(1, gt.graze + dt * 2);
      gt.wait -= dt;
      if (gt.wait <= 0) {
        gt.wait = 2 + Math.random() * 4;
        for (let n = 0; n < 8; n++) {
          const nx = gt.x + (Math.random() - 0.5) * 50, ny = gt.y + (Math.random() - 0.5) * 30;
          if (this.isl.habitatCodeAt(nx, ny) === code && this.isl.isWalkable(nx, ny)) { gt.tx = nx; gt.ty = ny; break; }
        }
      }
    }
  }
  private goat(g: CanvasRenderingContext2D, t: number, gt: Goat, k: number): void {
    const coat: RGB[] = [hex('#EFE8D8'), hex('#8A6A4A'), hex('#3E342C')], base = coat[gt.coat], dark = mix(base, [40, 30, 22], 0.35), patch = coat[(gt.coat + 1) % 3];
    const walk = gt.graze < 0.5 ? Math.sin(t * 9 + gt.ph) : 0, nod = gt.graze * (0.5 + 0.5 * Math.sin(t * 2.4 + gt.ph));
    g.save(); g.translate(gt.x, gt.y); g.scale(gt.face * settle(k) * 1.9, settle(k) * 1.9); g.globalAlpha = Math.min(1, k * 1.5);
    g.fillStyle = 'rgba(40,34,28,.25)'; g.beginPath(); g.ellipse(2, 0.6, 9, 2.6, 0, 0, 6.283); g.fill();
    g.strokeStyle = INK; g.lineCap = 'round'; g.lineWidth = 1.3; g.beginPath();
    for (const [x, ph] of [[-4.5, 0], [-2.5, Math.PI], [3, Math.PI], [5, 0]] as const) { const sw = walk * 1.6 * Math.sin(ph + 1.57); g.moveTo(x, -5); g.lineTo(x + sw, 0); }
    g.stroke();
    g.lineWidth = 0.8; g.fillStyle = css(base); g.beginPath(); g.ellipse(0, -7, 7.4, 4, 0, 0, 6.283); g.fill(); g.stroke();
    g.fillStyle = css(patch, 0.7); g.beginPath(); g.ellipse(-2, -8.2, 2.8, 1.8, 0.3, 0, 6.283); g.fill();
    g.fillStyle = css(dark); g.beginPath(); g.moveTo(-7, -8.5); g.lineTo(-9.4, -11); g.lineTo(-7.6, -7.6); g.closePath(); g.fill();
    // head and neck: up to look about, down to graze
    const hx = 8.2, hy = -11 + 9 * nod;
    g.strokeStyle = css(base); g.lineWidth = 3.4; g.beginPath(); g.moveTo(5, -8.5); g.lineTo(hx - 1, hy + 1); g.stroke();
    g.save(); g.translate(hx, hy); g.rotate(0.5 + nod * 0.9);
    g.fillStyle = css(base); g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.ellipse(1.6, 0, 3.6, 2.2, 0, 0, 6.283); g.fill(); g.stroke();
    g.fillStyle = css(dark); g.beginPath(); g.ellipse(-0.6, 1.6, 1.8, 0.8, 0.9, 0, 6.283); g.fill();
    g.strokeStyle = '#6E5A44'; g.lineWidth = 1; g.beginPath(); g.moveTo(-0.6, -1.6); g.quadraticCurveTo(-2.6, -4.6, -4.8, -3.4); g.stroke();
    g.fillStyle = INK; g.beginPath(); g.arc(1.2, -0.7, 0.55, 0, 6.283); g.fill();
    g.strokeStyle = css(dark); g.lineWidth = 0.9; g.beginPath(); g.moveTo(3.4, 1.6); g.lineTo(3, 3.6); g.stroke();
    g.restore();
    if (gt.graze > 0.6 && Math.sin(t * 2.4 + gt.ph) > 0.7) { g.fillStyle = 'rgba(120,160,70,.9)'; g.fillRect(hx + 3, hy + 6, 1.2, 1.2); }
    g.restore();
  }

  // ------------------------------------------------------------ air

  drawAir(g: CanvasRenderingContext2D, t: number, vis: (x: number, y: number) => boolean, rain: number, winter: boolean): void {
    if (!this.src) return;
    // insect swarms, as many as the food a habitat holds allows
    const calm = (1 - 0.7 * rain) * (winter ? 0.35 : 1);
    if (calm > 0.05) {
      g.fillStyle = `rgba(48,40,30,${0.75 * calm})`; g.beginPath();
      for (const h of MAIN) {
        const a = this.anchors[h], n = Math.round(clamp(this.shown[h].insects, 0, 1.6) * 4 - 0.4);
        for (let i = 0; i < n && i * 7 + 3 < a.length; i++) {
          const p = a[i * 7 + 3]; if (!vis(p.x, p.y)) continue;
          for (let j = 0; j < 7; j++) {
            const ph = t * (2.2 + j * 0.37) + j * 1.9 + i, r = 3 + (j % 3) * 2.2;
            const x = p.x + Math.cos(ph) * r + Math.sin(ph * 1.7) * 1.5, y = p.y - 13 + Math.sin(ph * 1.3) * r * 0.6;
            g.moveTo(x + 0.7, y); g.arc(x, y, 0.7, 0, 6.283);
          }
        }
      }
      g.fill();
    }
    // seeded clouds: heavy rain clouds gather over the island
    this.each('seedClouds', p => {
      const cs = this.cloud(), k = p.k;
      for (let i = 0; i < 7; i++) {
        const bx = 330 + i * 160 + Math.sin(t * 0.07 + i * 1.3) * 30 + (1 - k) * (i < 3.5 ? -300 : 300), by = 330 + ((i * 37) % 3) * 110 + Math.sin(t * 0.05 + i) * 16, r = 120 + ((i * 53) % 4) * 18;
        g.globalAlpha = 0.5 * k; g.drawImage(cs, bx - r, by - r * 0.62, r * 2, r * 1.24);
      }
      g.globalAlpha = 1;
    });
  }
  private cloud(): HTMLCanvasElement {
    if (this.cloudSprite) return this.cloudSprite;
    const c = document.createElement('canvas'); c.width = 256; c.height = 160; const g = c.getContext('2d')!, rnd = mulberry(17);
    for (let i = 0; i < 14; i++) {
      const x = 50 + rnd() * 156, y = 60 + rnd() * 40, r = 26 + rnd() * 30;
      const gr = g.createRadialGradient(x, y - r * 0.3, 0, x, y, r); gr.addColorStop(0, 'rgba(214,222,230,.9)'); gr.addColorStop(0.6, 'rgba(120,134,150,.75)'); gr.addColorStop(1, 'rgba(96,108,124,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
    }
    return (this.cloudSprite = c);
  }

  // ------------------------------------------------------------ placement

  /** Spread-out places for props in a habitat, nearest its heart first. */
  private findAnchors(h: MainHabitat): P[] {
    const isl = this.isl, code = HAB[h], rnd = mulberry(400 + code), found: P[] = [];
    const clear = (x: number, y: number) => isl.coastS_at(x, y) < 0.88 && !isl.inPond(x, y, 12)
      && isl.trees.every(t => Math.hypot(t.x - x, t.y - y) > 22) && isl.rocks.every(r => Math.hypot(r.x - x, r.y - y) > r.r + 9)
      && isl.nestSites.every(n => Math.hypot(n.x - x, n.y - y) > 28) && this.stream.pts.every(p => Math.hypot(p.x - x, p.y - y) > 14);
    for (let n = 0; n < 6000 && found.length < 130; n++) {
      const x = 160 + rnd() * 1280, y = 130 + rnd() * 750;
      if (isl.habitatCodeAt(x, y) !== code || !clear(x, y)) continue;
      // keep well inside the habitat so props do not sit on a border
      if ([[-18, 0], [18, 0], [0, -14], [0, 14]].some(([dx, dy]) => isl.habitatCodeAt(x + dx, y + dy) !== code)) continue;
      if (found.every(p => Math.hypot(p.x - x, p.y - y) > 24)) found.push({ x, y });
    }
    let cx = 0, cy = 0; for (const p of found) { cx += p.x; cy += p.y; } cx /= found.length || 1; cy /= found.length || 1;
    return found.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
  }
}
