/**
 * Canvas renderer for the living island. Reads simulation state; never writes to it.
 * Layers: baked terrain, water and coast animation, depth-sorted trees and skinks, weather and light.
 */
import type { Organism, Season, SimSnapshot } from '../simulation/types';
import { LIFE } from '../organisms/lifecycle';
import { getIsland, HAB, type Island } from '../world/island';
import { DEEP_SEA, bakeTerrain, coastPath, makeCoastTable } from './terrain';
import { makeTreeSprite, spriteLevel, type Sprite } from './sprites';
import { SkinkRig, drawEgg } from './skinkRig';
import { INK, css, hex, mix, mulberry, type RGB } from './color';
import { bakeHabitatMask, type HabitatMask } from './habitatMask';
import { StormFx, SWEEP_SECONDS } from './storm';
import { HIDDEN_MATCH, Raptors, type BirdHooks } from './birds';
import { SELECTION } from '../environment/config';
import type { BirdRisk } from './birdRisk';
import { Landscape, type Prop } from './landscape';

const TARGETS = ['woodland', 'grassland', 'uplands', 'wetland'] as const;
type TargetHabitat = typeof TARGETS[number];

export interface Camera { x: number; y: number; z: number; tx: number; ty: number; tz: number }
interface Tuft { x: number; y: number; h: number; n: number; pal: number; ph: number; fl: number; hab: number }
interface Bit { x: number; y: number; vx: number; vy: number; life: number; c: string; size?: number; grav?: number; max?: number; shape?: 'dot' | 'leaf' | 'drop' }
/** What an intervention scatters where it lands: colour (r,g,b list), motion and shape. */
const LANDING: Record<string, { c: string[]; up: number; grav: number; shape: Bit['shape']; size: number; n: number }> = {
  supplementFood: { c: ['214,164,74', '170,118,58', '236,204,120'], up: 26, grav: 60, shape: 'dot', size: 3.2, n: 98 },
  irrigate: { c: ['170,220,235', '120,190,215', '225,245,250'], up: 30, grav: 70, shape: 'drop', size: 2.9, n: 112 },
  buildShelter: { c: ['120,86,56', '150,112,72', '96,70,46'], up: 20, grav: 50, shape: 'leaf', size: 4.0, n: 56 },
  restoreVegetation: { c: ['126,178,82', '168,206,110', '92,150,66'], up: 36, grav: -6, shape: 'leaf', size: 4.3, n: 98 },
  firebreak: { c: ['196,180,150', '168,150,120', '220,205,175'], up: 14, grav: 20, shape: 'dot', size: 4.3, n: 70 },
  seedClouds: { c: ['200,225,240', '235,245,250'], up: -40, grav: 90, shape: 'drop', size: 2.9, n: 224 },
  graze: { c: ['196,176,110', '170,150,90', '214,196,132'], up: 18, grav: 45, shape: 'leaf', size: 3.8, n: 84 },
  drain: { c: ['198,170,120', '176,146,100', '222,200,156'], up: 12, grav: 16, shape: 'dot', size: 3.4, n: 84 },
  clearCover: { c: ['132,96,62', '160,124,84', '110,80,54'], up: 24, grav: 70, shape: 'dot', size: 3.6, n: 64 },
  cullInsects: { c: ['70,58,44', '96,80,58'], up: 34, grav: -14, shape: 'dot', size: 2.4, n: 90 },
  hawkPerches: { c: ['120,96,74', '160,138,112', '92,74,58'], up: 16, grav: 22, shape: 'leaf', size: 4.2, n: 36 },
};
const ATMO: Record<string, string> = { drought: '214,168,92', heatwave: '255,140,64', coldSnap: '178,210,245', wildfire: '96,72,60', foodCrash: '150,140,110', foodBoom: '200,230,140' };
const ATMO_MAX: Record<string, number> = { drought: 0.12, heatwave: 0.11, coldSnap: 0.18, wildfire: 0.1, foodCrash: 0.06, foodBoom: 0.05 };
interface Reed { x: number; y: number; n: number; h: number; ph: number; cat: boolean }

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const TUFT_COL = [['#6E9443', '#A9C86B', '#C6D884'], ['#8F8A55', '#C8BF7A', '#DCD39A'], ['#5E8F4D', '#8DB560', '#A9C87A']];
const TUFT_RGB = TUFT_COL.map(p => p.map(hex));
/** Grass that has been grazed bare or dried out: straw, then frost-silvered in a hard winter. */
const STRAW: RGB[] = ['#9A8550', '#C8B275', '#DDCB98'].map(hex), FROST: RGB = hex('#E4ECF0');
const TUFT_HABS = [HAB.beach, HAB.grassland, HAB.woodland, HAB.uplands, HAB.wetland];
const FLOWER = ['', '#FFF8E6', '#F4D35E', '#D9A5D6'];
const SEASON_TINT: Record<Season, string | null> = { spring: null, summer: 'rgba(255,214,120,.05)', autumn: 'rgba(214,140,60,.09)', winter: 'rgba(190,210,235,.14)' };

export class Renderer {
  readonly isl: Island;
  readonly cam: Camera = { x: 800, y: 500, z: 1, tx: 800, ty: 500, tz: 1 };
  fitZ = 1;
  /** Screen offset of the view centre (to keep the island clear of side panels). */
  offX = 0; offY = 0;
  cw = 0; ch = 0; dpr = 1;
  selectedId: number | null = null;
  follow = false;
  rigs = new Map<number, SkinkRig>();
  /** The campaign cyclone (brewing at sea, the strike and its aftermath). */
  readonly storm: StormFx;
  /** Birds of prey circling each habitat; they stoop on skinks the simulation kills by predation. */
  readonly birds = new Raptors();
  /** The island reacting to the player's actions and the climate (washes, ponds, goats, perches...). */
  readonly land: Landscape;
  /** Set while the player is choosing a habitat for an intervention. */
  target: string | null = null;
  hoverHabitat: string | null = null;
  private masks = new Map<number, HabitatMask>();
  private flashes: { habitats: readonly string[]; t0: number }[] = [];
  private g: CanvasRenderingContext2D;
  private terrain: HTMLCanvasElement;
  private sprites: Sprite[];
  private coast: Float32Array;
  private tufts: Tuft[] = []; private reeds: Reed[] = [];
  private waves: { x: number; y: number; l: number; ph: number; sp: number }[] = [];
  private glints: { x: number; y: number; ph: number; sp: number }[] = [];
  private clouds: { x: number; y: number; r: number; parts: number[][] }[] = [];
  private drops: { x: number; y: number; l: number }[] = [];
  private ripples: { x: number; y: number; a: number }[] = [];
  private flies: { x: number; y: number; vx: number; vy: number; ph: number; c: string }[] = [];
  private bits: Bit[] = [];
  /** Eased strength (0..1) of each event's atmosphere, so tints fade in and out. */
  private atmo: Record<string, number> = {};
  private fire: { x: number; y: number; r: number; k: number } | null = null;
  /** The environment's burn-scar grid (0..1 per food cell); scorched ground is painted from it. */
  scars: { w: number; h: number; cell: number; scar: Float32Array } | null = null;
  private scarCanvas: HTMLCanvasElement | null = null; private scarSum = -1; private scarCheck = 0;
  private fireBits: { x: number; y: number; vx: number; vy: number; life: number; max: number; smoke: boolean; s: number }[] = [];
  private grain: CanvasPattern | null = null;
  private rain = 0;
  /** True while it is visibly raining (the eased rain level), for the soundscape. */
  get raining() { return this.rain > 0.3; }
  /** Screen-space caches: the terrain under a still camera, and the light/vignette/grain grade. */
  private ground: { c: HTMLCanvasElement; key: string } | null = null;
  private washes: HTMLCanvasElement | null = null;
  private grade: { c: HTMLCanvasElement; key: string } | null = null;
  private cloudSprite: HTMLCanvasElement | null = null;
  private objs: { y: number; k: number; o: unknown }[] = [];
  private heads: number[] = [];
  private tuftWind = new Float32Array(0);
  private prevStage = new Map<number, Organism['stage']>();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d', { alpha: false })!;
    this.isl = getIsland();
    const scale = (window.devicePixelRatio || 1) >= 1.5 ? 3 : 2;
    this.terrain = bakeTerrain(this.isl, scale);
    this.sprites = [0, 1, 2, 3, 4].map(makeTreeSprite);
    this.coast = makeCoastTable(this.isl);
    this.storm = new StormFx(this.isl);
    this.land = new Landscape(this.isl, h => this.mask(h).fill);
    this.setupAmbient();
    this.birds.hooks = this.birdHooks();
    this.resize();
  }

  // ------------------------------------------------------------ view

  resize(panelLeft = this.panelLeft, panelBottom = this.panelBottom, panelTop = this.panelTop): void {
    this.panelLeft = panelLeft; this.panelBottom = panelBottom; this.panelTop = panelTop;
    const c = this.canvas; this.dpr = Math.max(Math.min(1, window.devicePixelRatio || 1), Math.min(2, window.devicePixelRatio || 1) * this.resScale);
    this.cw = c.clientWidth; this.ch = c.clientHeight; c.width = Math.round(this.cw * this.dpr); c.height = Math.round(this.ch * this.dpr);
    this.offX = panelLeft / 2; this.offY = (panelTop - panelBottom) / 2;
    const old = this.fitZ;
    // on a narrow portrait screen, fill the width with the island's heart and let the player pan to the coast
    const fitW = this.cw < 761 && this.ch > this.cw ? 1060 : 1420;
    this.fitZ = Math.min((this.cw - panelLeft) / fitW, (this.ch - panelBottom - panelTop) / 900);
    this.cam.z *= this.fitZ / old; this.cam.tz *= this.fitZ / old;
  }
  panelLeft = 0; panelBottom = 0; panelTop = 0;
  /** The island's name sits out at sea, just clear of the north coast (world y). */
  private get nameY(): number { const th = -Math.PI / 2; return 500 + 380 * this.isl.coastRadius(th) * Math.sin(th) * 1.06 - 12; }
  /**
   * Safety net for slow devices: on a high-density screen that cannot keep up, render a little below
   * native density (never below one pixel per CSS pixel, so standard screens are never affected).
   */
  private resScale = 1;
  private slowFor = 0; private frameEma = 1 / 60;
  private adapt(dt: number): void {
    if (dt <= 0 || dt > 0.25) return;
    this.frameEma += (dt - this.frameEma) * 0.05;
    const room = Math.min(2, window.devicePixelRatio || 1) * this.resScale > 1.01;
    this.slowFor = this.frameEma > 1 / 40 && room ? this.slowFor + dt : 0;
    if (this.slowFor > 3) { this.slowFor = 0; this.frameEma = 1 / 60; this.resScale = Math.max(0.5, this.resScale - 0.15); this.resize(); }
  }
  toWorld(sx: number, sy: number) { return { x: (sx - this.cw / 2 - this.offX) / this.cam.z + this.cam.x, y: (sy - this.ch / 2 - this.offY) / this.cam.z + this.cam.y }; }
  zoomTo(z: number) { this.cam.tz = clamp(z, this.fitZ * 0.85, this.fitZ * 4.2); }
  pick(sx: number, sy: number): number | null {
    const w = this.toWorld(sx, sy); let best: number | null = null;
    for (const r of this.rigs.values()) if (!r.dead && !r.sweep && !r.prey && r.hits(w.x, w.y, 8 / this.cam.z)) best = r.id;
    return best;
  }

  /** Brief glow over the habitat an intervention just landed on (the whole island when null). */
  flash(habitat: string | null, _kind?: string): void {
    this.flashes.push({ habitats: habitat ? [habitat] : TARGETS, t0: performance.now() / 1000 });
    const L = _kind ? LANDING[_kind] : undefined; if (!L) return;
    // scatter over the part of the habitat the player can see
    const cam = this.cam, hw = (this.cw / 2) / cam.z, hh = (this.ch / 2) / cam.z, cx = cam.x - this.offX / cam.z, cy = cam.y - this.offY / cam.z;
    const want = habitat ? HAB[habitat as TargetHabitat] : -1;
    for (let n = 0, made = 0; n < L.n * 12 && made < L.n; n++) {
      const x = cx + (Math.random() * 2 - 1) * hw, y = cy + (Math.random() * 2 - 1) * hh;
      const code = this.isl.habitatCodeAt(x, y);
      if (want >= 0 ? code !== want : this.isl.coastS_at(x, y) > 0.97) continue;
      made++;
      const life = 0.9 + Math.random() * 0.9, sky = L.up < 0;
      this.bits.push({ x, y: sky ? y - 60 - Math.random() * 40 : y, vx: (Math.random() - 0.5) * 18, vy: sky ? 40 + Math.random() * 30 : -L.up * (0.5 + Math.random()), life: life + Math.random() * 0.4 * made / L.n, max: life,
        c: L.c[(Math.random() * L.c.length) | 0], size: L.size * (0.7 + Math.random() * 0.6), grav: L.grav, shape: L.shape });
    }
  }
  private mask(h: string): HabitatMask {
    const code = HAB[h as TargetHabitat];
    let m = this.masks.get(code);
    if (!m) { m = bakeHabitatMask(this.isl, code); this.masks.set(code, m); }
    return m;
  }
  /** Fill under trees and skinks; the inked outline goes on top (see drawTargetEdges). */
  private drawTargetFill(g: CanvasRenderingContext2D, t: number): void {
    const isl = this.isl;
    g.save(); g.imageSmoothingEnabled = true;
    if (this.target && this.hoverHabitat) {
      g.globalAlpha = 0.32 + 0.08 * Math.sin(t * 3.2);
      g.drawImage(this.mask(this.hoverHabitat).fill, 0, 0, isl.width, isl.height);
    }
    this.flashes = this.flashes.filter(f => t - f.t0 < 1.6);
    for (const f of this.flashes) {
      const k = (t - f.t0) / 1.6; g.globalAlpha = 0.45 * Math.sin(Math.PI * Math.min(1, k * 1.4)) * (1 - k);
      for (const h of f.habitats) g.drawImage(this.mask(h).fill, 0, 0, isl.width, isl.height);
    }
    g.restore();
  }
  private drawTargetEdges(g: CanvasRenderingContext2D, t: number): void {
    if (!this.target) return;
    const isl = this.isl;
    g.save(); g.imageSmoothingEnabled = true;
    for (const h of TARGETS) {
      const on = h === this.hoverHabitat;
      g.globalAlpha = on ? 0.85 : 0.22 + 0.1 * Math.sin(t * 2);
      g.drawImage(this.mask(h).edge, 0, 0, isl.width, isl.height);
    }
    g.restore();
  }

  private setupAmbient(): void {
    const isl = this.isl, rnd = mulberry(7), R = (a: number, b: number) => a + (b - a) * rnd();
    const ok = (x: number, y: number) => isl.coastS_at(x, y) < 0.93 && !isl.inPond(x, y, 8);
    const farTree = (x: number, y: number) => isl.trees.every(t => Math.hypot(t.x - x, t.y - y) > 14);
    for (let n = 0; n < 9000 && this.tufts.length < 420; n++) {
      const x = R(160, 1440), y = R(130, 880); if (!ok(x, y)) continue; const h = isl.habitatCodeAt(x, y);
      const p = h === HAB.grassland ? 1 : h === HAB.uplands ? 0.18 : h === HAB.wetland ? 0.4 : h === HAB.woodland ? 0.08 : 0;
      if (rnd() < p && farTree(x, y)) this.tufts.push({ x, y, h: h === HAB.uplands ? R(5, 8) : R(6, 11), n: 3 + ((rnd() * 3) | 0), pal: h === HAB.uplands ? 1 : h === HAB.grassland ? 0 : 2, ph: R(0, 6), fl: h === HAB.grassland && rnd() < 0.22 ? ((rnd() * 3) | 0) + 1 : 0, hab: h });
    }
    this.tufts.sort((a, b) => a.y - b.y);
    this.tuftWind = new Float32Array(this.tufts.length);
    for (const p of isl.ponds) for (let i = 0; i < Math.round(p.rx / 3.2); i++) {
      const a = R(0, 6.283), f = R(1, 1.35); const x = p.x + Math.cos(a) * p.rx * f, y = p.y + Math.sin(a) * p.ry * f;
      if (isl.coastS_at(x, y) < 0.92) this.reeds.push({ x, y, n: 4 + ((rnd() * 4) | 0), h: R(13, 24), ph: R(0, 6), cat: rnd() < 0.5 });
    }
    for (let n = 0; this.waves.length < 90 && n < 3000; n++) { const x = R(-100, 1700), y = R(-60, 1060); if (isl.coastS_at(x, y) > 1.07) this.waves.push({ x, y, l: R(6, 13), ph: R(0, 6), sp: R(0.3, 0.7) }); }
    for (let n = 0; this.glints.length < 50 && n < 3000; n++) { const x = R(0, 1600), y = R(0, 1000), s = isl.coastS_at(x, y); if (s > 1.02 && s < 1.4) this.glints.push({ x, y, ph: R(0, 6), sp: R(1, 2.2) }); }
    for (let i = 0; i < 5; i++) this.clouds.push({ x: R(-200, 1700), y: R(100, 900), r: R(90, 160), parts: [0, 1, 2, 3].map(() => [R(-1, 1), R(-0.5, 0.5), R(0.5, 0.9)]) });
    for (let i = 0; i < 260; i++) this.drops.push({ x: rnd(), y: rnd(), l: R(0.6, 1) });
    for (let i = 0; i < 5; i++) this.flies.push({ x: R(700, 1000), y: R(520, 700), vx: 0, vy: 0, ph: R(0, 6), c: ['#F4E9C8', '#F2A65A', '#E6D36A', '#FFFFFF'][i % 4] });
    const c = document.createElement('canvas'); c.width = c.height = 180; const gg = c.getContext('2d')!; const im = gg.createImageData(180, 180);
    for (let i = 0; i < im.data.length; i += 4) { const v = rnd() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    gg.putImageData(im, 0, 0); this.grain = this.g.createPattern(c, 'repeat');
  }

  private gust = 0;
  private wind(x: number, y: number, t: number) { return Math.sin(t * 1.7 + x * 0.012 + y * 0.006) * 0.32 + Math.sin(t * 0.6 + x * 0.003) * 0.22 + this.rain * 0.35 * Math.sin(t * 3.1 + x * 0.02) - (this.gust ? this.gust * (0.8 + 0.4 * Math.sin(t * 5.3 + x * 0.03)) : 0); }

  // ------------------------------------------------------------ rigs

  /** Keep one rig per living organism; dead ones fade out. pos(o) gives the interpolated position. */
  syncRigs(organisms: readonly Organism[], pos: (o: Organism) => { x: number; y: number }, dt: number, anim: number): void {
    this.animating = anim > 0;
    const seen = new Set<number>();
    for (const o of organisms) {
      if (o.stage === 'egg') { this.prevStage.set(o.id, 'egg'); continue; }
      seen.add(o.id);
      const p = pos(o);
      let r = this.rigs.get(o.id);
      if (!r) { r = new SkinkRig(o, p.x, p.y); this.rigs.set(o.id, r); if (this.prevStage.get(o.id) === 'egg') this.hatchBurst(p.x, p.y); }
      this.prevStage.set(o.id, o.stage);
      r.sync(o); r.update(p.x, p.y, dt, anim);
      if (o.state === 'eat' && anim > 0 && Math.random() < anim * 3) { const h = r.pts[0]; this.bits.push({ x: h.x, y: h.y, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 10, life: 0.6, c: '120,160,70' }); }
    }
    const now = performance.now() / 1000;
    for (const [id, r] of this.rigs) {
      if (seen.has(id)) continue;
      if (r.sweep) {
        // killed by the cyclone: stands as it was until the front arrives, then is carried off
        if (now < r.sweep.at) continue;
        if (!r.dead) { r.dead = true; r.fade = 1; this.splash(r.centre.x, r.centre.y); }
        r.fade = 1 - (now - r.sweep.at) / SWEEP_SECONDS;
        if (r.fade <= 0) { this.rigs.delete(id); this.prevStage.delete(id); }
        continue;
      }
      if (r.prey) {
        // a bird is coming for it: it freezes where it is (still breathing) until taken
        if (!r.carried) { const h = r.pts[0]; r.update(h.x, h.y, dt, anim); }
        continue;
      }
      if (!r.dead) { r.dead = true; r.fade = 1; }
      r.fade -= dt / 3;
      if (r.fade <= 0) { this.rigs.delete(id); this.prevStage.delete(id); }
    }
  }
  /**
   * The cyclone struck: these skinks died. They are swept away as the storm front reaches them;
   * the rest are survivors and get ringed once it has passed.
   */
  catastrophe(killed: readonly number[], before: number, survivors: number): void {
    const t = performance.now() / 1000, dead = new Set(killed);
    const alive: number[] = [];
    for (const r of this.rigs.values()) if (!dead.has(r.id) && !r.dead && !r.prey) alive.push(r.id);
    this.storm.strike(t, before, survivors, alive);
    for (const id of killed) {
      const r = this.rigs.get(id); if (!r) continue;
      r.dead = false; r.fade = 1; r.sweep = { at: this.storm.frontReaches(r.centre.x) + Math.random() * 0.15 };
    }
    // pull back to the whole island so the sweep can be seen, unless the player is following a skink
    if (!this.follow) { this.cam.tz = this.fitZ; this.cam.tx = 800; this.cam.ty = 500; }
  }
  private splash(x: number, y: number) {
    for (let i = 0; i < 9; i++) this.bits.push({ x, y, vx: -40 - Math.random() * 60, vy: -Math.random() * 30, life: 0.7, c: '225,238,240', size: 2.2, grav: 40, shape: 'drop' });
  }
  /**
   * A skink was killed by a bird: if it is on screen, show the stoop and the carry-off.
   * Visual only; the death already happened in the simulation.
   */
  predation(id: number): void {
    const r = this.rigs.get(id); if (!r || r.prey) return;
    const p = r.pts[0], cam = this.cam, hw = (this.cw / 2) / cam.z + 40, hh = (this.ch / 2) / cam.z + 40;
    const cx = cam.x - this.offX / cam.z, cy = cam.y - this.offY / cam.z;
    if (Math.abs(p.x - cx) > hw || Math.abs(p.y - cy) > hh) return;
    this.birds.strike(r, this.isl.habitatAt(p.x, p.y));
  }
  setBirdRisk(risk: BirdRisk): void { this.birds.setRisk(risk); }
  private groundTone: SimSnapshot['env']['habitats'] | null = null;
  private animating = false;
  /** How well a skink matches the ground under it: |skin tone - ground tone| (0 = perfect). */
  private matchOf(r: SkinkRig): { match: number; ground: number } {
    const p = r.pts[0], h = this.isl.habitatAt(p.x, p.y);
    const ground = this.groundTone && h !== 'sea' ? this.groundTone[h].groundColour : 0.5;
    return { match: Math.abs(SELECTION.skinTone[r.colour] - ground), ground };
  }
  private birdHooks(): BirdHooks {
    return {
      matchOf: r => this.matchOf(r),
      hiddenNear: (x, y, radius) => {
        const cam = this.cam, hw = (this.cw / 2) / cam.z, hh = (this.ch / 2) / cam.z, cx = cam.x - this.offX / cam.z, cy = cam.y - this.offY / cam.z;
        let best: { rig: SkinkRig; match: number; ground: number } | null = null, bd = Infinity;
        for (const r of this.rigs.values()) {
          if (r.dead || r.prey || r.sweep) continue;
          const p = r.pts[0]; if (Math.abs(p.x - cx) > hw - 30 || Math.abs(p.y - cy) > hh - 30) continue;
          const d = Math.hypot(p.x - x, p.y - y); if (d > radius) continue;
          const m = this.matchOf(r); if (m.match >= HIDDEN_MATCH) continue;
          if (d < bd) { bd = d; best = { rig: r, ...m }; }
        }
        return best;
      },
      puff: (x, y, caught) => {
        for (let i = 0; i < (caught ? 14 : 10); i++) this.bits.push({ x, y, vx: (Math.random() - 0.5) * 50, vy: -Math.random() * 26, life: 0.7 + Math.random() * 0.4, max: 0.9, c: ['196,174,130', '170,150,110', '222,206,170'][i % 3], size: 2.6, grav: 40 });
        if (!caught) for (let i = 0; i < 6; i++) this.bits.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: -10 - Math.random() * 20, life: 1, max: 1, c: '120,160,70', size: 3.4, grav: 20, shape: 'leaf' });
      },
    };
  }
  private hatchBurst(x: number, y: number) { for (let i = 0; i < 6; i++) this.bits.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: -Math.random() * 20, life: 0.8, c: '243,233,210' }); }

  // ------------------------------------------------------------ frame

  render(snap: SimSnapshot, t: number, dt: number): void {
    this.adapt(dt);
    const g = this.g, cam = this.cam, isl = this.isl;
    // camera easing
    const sel = this.selectedId != null ? this.rigs.get(this.selectedId) : undefined;
    if (this.follow && sel && !sel.dead) { cam.tx = sel.pts[0].x; cam.ty = sel.pts[0].y + 8; }
    const f = Math.min(1, dt * 4); cam.z += (cam.tz - cam.z) * f; cam.x += (cam.tx - cam.x) * f; cam.y += (cam.ty - cam.y) * f;
    if (!this.follow) { cam.tx = clamp(cam.tx, 150, 1450); cam.ty = clamp(cam.ty, 90, 910); }
    // settle exactly once the ease is sub-pixel, so the cached ground can be reused
    if (Math.abs(cam.tz - cam.z) < cam.z * 2e-4 && Math.abs(cam.tx - cam.x) * cam.z < 0.02 && Math.abs(cam.ty - cam.y) * cam.z < 0.02) { cam.z = cam.tz; cam.x = cam.tx; cam.y = cam.ty; }
    const stormOn = this.storm.active(t);
    this.gust = stormOn ? this.storm.gust(t) : 0;
    this.rain += (Math.max(snap.env.raining ? 1 : 0, stormOn ? this.storm.rain(t) : 0) - this.rain) * Math.min(1, dt * 1.2);

    const { cw, ch, dpr } = this; const z = cam.z, px = z * dpr;
    this.land.update(t, dt, this.animating);
    this.washes = this.land.washes(t);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.groundLayer(), 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.save(); g.translate(cw / 2 + this.offX, ch / 2 + this.offY); g.scale(z, z); g.translate(-cam.x, -cam.y);
    const v = { x0: cam.x - (cw / 2 + this.offX) / z - 60, x1: cam.x + (cw / 2 - this.offX) / z + 60, y0: cam.y - (ch / 2 + this.offY) / z - 60, y1: cam.y + (ch / 2 - this.offY) / z + 90 };
    const vis = (x: number, y: number) => x > v.x0 && x < v.x1 && y > v.y0 && y < v.y1;
    this.land.drawGround(g, t, vis);
    if (this.target || this.flashes.length) this.drawTargetFill(g, t);
    // events: ease each atmosphere toward its target; track the wildfire's area
    const live = snap.env.activeEvents; const fe = live.find(e => e.kind === 'wildfire' && e.area);
    if (fe?.area) this.fire = { ...fe.area, k: this.fire?.k ?? 0 };
    if (this.fire) this.fire.k += ((fe ? 1 : 0) - this.fire.k) * Math.min(1, dt * 0.5);
    for (const k in ATMO) { const e = live.find(x => x.kind === k); const want = e ? ATMO_MAX[k] * (0.6 + 0.4 * e.severity) : 0; this.atmo[k] = (this.atmo[k] ?? 0) + (want - (this.atmo[k] ?? 0)) * Math.min(1, dt * 0.7); }
    this.drawFireGround(g, t);
    if (stormOn) this.storm.drawGround(g, t);

    // sea marks and glints
    g.lineCap = 'round'; g.lineWidth = 1.5;
    for (const w of this.waves) {
      if (!vis(w.x, w.y)) continue; const a = Math.sin(t * w.sp + w.ph); if (a < 0) continue; const x = w.x + Math.sin(t * 0.2 + w.ph) * 6;
      g.strokeStyle = `rgba(225,245,240,${a * a * 0.55})`; g.beginPath(); g.moveTo(x - w.l, w.y); g.quadraticCurveTo(x - w.l * 0.5, w.y - w.l * 0.32, x, w.y); g.quadraticCurveTo(x + w.l * 0.5, w.y - w.l * 0.32, x + w.l, w.y); g.stroke();
    }
    for (const s of this.glints) {
      if (!vis(s.x, s.y)) continue; const a = Math.max(0, Math.sin(t * s.sp + s.ph)) ** 6 * (1 - this.rain); if (a < 0.05) continue; const r = 2.6 * a + 0.5;
      g.fillStyle = `rgba(255,255,240,${a * 0.9})`; g.beginPath(); g.moveTo(s.x - r, s.y); g.lineTo(s.x, s.y - r * 0.3); g.lineTo(s.x + r, s.y); g.lineTo(s.x, s.y + r * 0.3); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(s.x, s.y - r * 0.8); g.lineTo(s.x + r * 0.25, s.y); g.lineTo(s.x, s.y + r * 0.8); g.lineTo(s.x - r * 0.25, s.y); g.closePath(); g.fill();
    }
    // surf
    g.lineJoin = 'round';
    coastPath(g, isl, this.coast, 1.004, 0.004, t * 1.1); g.strokeStyle = 'rgba(250,250,240,.8)'; g.lineWidth = 2.6; g.stroke();
    g.setLineDash([14, 10]); g.lineDashOffset = -t * 6; coastPath(g, isl, this.coast, 1.024, 0.006, t * 0.9 + 1); g.strokeStyle = 'rgba(240,250,245,.42)'; g.lineWidth = 1.7; g.stroke();
    g.setLineDash([8, 16]); g.lineDashOffset = t * 4; coastPath(g, isl, this.coast, 1.048, 0.008, t * 0.7 + 2); g.strokeStyle = 'rgba(235,248,245,.22)'; g.lineWidth = 1.3; g.stroke(); g.setLineDash([]);
    const lap = 0.5 + 0.5 * Math.sin(t * 0.8); coastPath(g, isl, this.coast, 0.99 - 0.008 * lap); g.strokeStyle = `rgba(245,240,225,${0.12 + 0.18 * lap})`; g.lineWidth = 2; g.stroke();
    for (const p of isl.ponds) for (let i = 0; i < 3; i++) {
      const a = t * 0.4 + i * 2.1 + p.x; const x = p.x + Math.cos(a) * p.rx * 0.5, y = p.y + Math.sin(a * 1.3) * p.ry * 0.4;
      g.strokeStyle = `rgba(225,245,238,${0.25 + 0.2 * Math.sin(t * 1.3 + i)})`; g.lineWidth = 1.1; g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x + 5, y); g.stroke();
    }
    // grass, batched by habitat and shade: tufts are as tall and as green as the habitat's plants really are
    const tw = this.tuftWind;
    for (let i = 0; i < this.tufts.length; i++) { const u = this.tufts[i]; tw[i] = vis(u.x, u.y) ? this.wind(u.x, u.y, t) : NaN; }
    for (const hc of TUFT_HABS) {
      const look = this.land.tuftLook(hc), sc = look.scale;
      for (let ci = 0; ci < 3; ci++) {
        let pal = -1;
        g.lineWidth = ci === 0 ? 1.7 : 1.2; g.beginPath();
        for (let i = 0; i < this.tufts.length; i++) {
          const u = this.tufts[i]; if (u.hab !== hc || tw[i] !== tw[i]) continue; pal = u.pal; const w = tw[i] + Math.sin(t * 2.2 + u.ph) * 0.06, uh = u.h * sc;
          for (let b = 0; b < u.n; b++) {
            if ((b + ci) % 3 !== 0 && ci !== 0) continue;
            const bx = u.x + (b - (u.n - 1) / 2) * 1.7 + (ci ? -0.4 : 0.4), lean = (b - (u.n - 1) / 2) * 0.28, h = uh * (1 - 0.12 * Math.abs(b - (u.n - 1) / 2));
            g.moveTo(bx, u.y); g.quadraticCurveTo(bx + lean * h * 0.3 + w * h * 0.2, u.y - h * 0.6, bx + lean * h * 0.5 + w * h * 0.55, u.y - h);
          }
        }
        if (pal < 0) continue;
        g.strokeStyle = look.brown + look.frost < 0.01 ? TUFT_COL[pal][ci] : css(mix(mix(TUFT_RGB[pal][ci], STRAW[ci], look.brown), FROST, look.frost * 0.6));
        g.stroke();
      }
    }
    for (let fl = 1; fl <= 3; fl++) {
      // flowers go over when the grass is grazed or dried off
      const gl = this.land.tuftLook(HAB.grassland); if (gl.brown > 0.6 || gl.scale < 0.55 || gl.frost > 0.5) break;
      g.fillStyle = FLOWER[fl]; g.beginPath();
      for (let i = 0; i < this.tufts.length; i++) { const u = this.tufts[i]; if (u.fl !== fl || tw[i] !== tw[i]) continue; const x = u.x + tw[i] * u.h * gl.scale * 0.55, y = u.y - u.h * gl.scale - 1; g.moveTo(x + 1.7, y); g.arc(x, y, 1.7, 0, 6.283); }
      g.fill();
    }
    // reeds
    const rl = this.land.tuftLook(HAB.wetland), rs = 0.45 + 0.55 * rl.scale;
    g.lineWidth = 1.3; g.strokeStyle = rl.brown > 0.01 ? css(mix(hex('#6F8C46'), hex('#A38B58'), rl.brown)) : '#6F8C46'; g.beginPath(); const heads = this.heads; heads.length = 0;
    for (const r of this.reeds) {
      if (!vis(r.x, r.y)) continue; const w = this.wind(r.x, r.y, t) * 1.2 + Math.sin(t * 1.4 + r.ph) * 0.08;
      for (let b = 0; b < r.n; b++) { const bx = r.x + (b - r.n / 2) * 1.6, h = rs * r.h * (0.7 + (0.3 * ((b * 7) % 3)) / 2); const ex = bx + w * h * 0.45 + (b - r.n / 2) * 0.8, ey = r.y - h; g.moveTo(bx, r.y); g.quadraticCurveTo(bx + w * h * 0.1, r.y - h * 0.6, ex, ey); if (r.cat && b % 2 === 0) heads.push(ex, ey, w); }
    }
    g.stroke();
    if (heads.length) {
      g.fillStyle = '#6B4A2E'; g.strokeStyle = INK; g.lineWidth = 0.6; g.beginPath();
      for (let i = 0; i < heads.length; i += 3) { const x = heads[i], y = heads[i + 1], a = heads[i + 2] * 0.4; g.moveTo(x - Math.sin(a) * 2 + 1.5 * Math.cos(a), y + Math.cos(a) * 2 + 1.5 * Math.sin(a)); g.ellipse(x - Math.sin(a) * 2, y + Math.cos(a) * 2, 1.5, 3.4, a, 0, 6.283); }
      g.fill(); g.stroke();
    }
    this.groundTone = snap.env.habitats;
    this.birds.update(dt, t, this.rigs, this.animating);
    this.birds.drawShadows(g, t, z, vis);
    // eggs
    for (const o of snap.organisms) if (o.stage === 'egg' && vis(o.pos.x, o.pos.y)) drawEgg(g, o, t, LIFE.incubationDays);
    // depth-sorted trees and skinks
    const pool = this.objs; let no = 0;
    const put = (y: number, k: number, o: unknown) => { const e = pool[no] ?? (pool[no] = { y: 0, k: 0, o: null }); e.y = y; e.k = k; e.o = o; no++; };
    for (const tr of isl.trees) if (vis(tr.x, tr.y)) put(tr.y, 0, tr);
    for (const r of this.rigs.values()) { const c = r.centre; if (!r.carried && vis(c.x, c.y)) put(c.y, 1, r); }
    for (const p of this.land.standing(vis)) put(p.y, 2, p);
    const objs = pool.slice(0, no).sort((a, b) => a.y - b.y);
    const base = g.getTransform();
    for (const { k, o } of objs) {
      if (k === 2) { (o as Prop).draw(g, t, px); continue; }
      if (k === 0) {
        const tr = o as Island['trees'][number]; const sp = this.sprites[tr.kind];
        const sw = Math.sin(t * 0.9 + tr.phase) * 0.018 * (1 + this.rain * 1.5) + this.wind(tr.x, tr.y, t) * 0.01;
        const cs = Math.cos(sw) * tr.scale, sn = Math.sin(sw) * tr.scale;
        g.transform(cs, sn, -sn, cs, tr.x, tr.y); g.drawImage(spriteLevel(sp, px * tr.scale), -sp.ox, -sp.oy, sp.w, sp.h); g.setTransform(base);
      } else {
        const r = o as SkinkRig;
        if (r.sweep && r.dead) {
          // tumbling away downwind on the storm
          const k = 1 - Math.max(0, r.fade), c = r.centre;
          g.translate(c.x - 150 * k * k - 20 * k, c.y - 26 * Math.sin(k * Math.PI)); g.rotate(-k * 5); g.translate(-c.x, -c.y);
          r.draw(g, t, px, false); g.setTransform(base);
        } else {
          if (this.storm.survivorIds.has(r.id) && this.storm.ringsShowing(t)) this.storm.drawSurvivor(g, t, r.centre.x, r.centre.y, Math.max(8, r.R * 1.4));
          r.draw(g, t, px, r.id === this.selectedId);
        }
      }
    }
    // particles
    this.drawBits(g, t, dt);
    this.land.drawAir(g, t, vis, this.rain, snap.env.season === 'winter');
    this.drawFireAir(g, t, dt, !!fe);
    this.drawTargetEdges(g, t);
    if (stormOn) this.storm.drawAir(g, t, dt, v);
    this.birds.draw(g, t, px, z, vis);
    // butterflies
    for (const b of this.flies) {
      b.ph += dt * 14; b.vx += (Math.random() - 0.5) * 80 * dt; b.vy += (Math.random() - 0.5) * 80 * dt; b.vx *= 0.98; b.vy *= 0.98;
      const sp = Math.hypot(b.vx, b.vy); if (sp > 22) { b.vx *= 22 / sp; b.vy *= 22 / sp; }
      const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt; if (isl.coastS_at(nx, ny) < 0.9) { b.x = nx; b.y = ny; } else { b.vx *= -1; b.vy *= -1; }
      if (this.rain > 0.3 || snap.env.season === 'winter' || !vis(b.x, b.y)) continue;
      const fl = Math.abs(Math.sin(b.ph)), hy = b.y - 14 - Math.sin(b.ph * 0.2) * 3;
      g.fillStyle = 'rgba(30,40,20,.18)'; g.beginPath(); g.ellipse(b.x + 4, b.y + 2, 2.5, 1.2, 0, 0, 6.283); g.fill();
      g.fillStyle = b.c; g.strokeStyle = INK; g.lineWidth = 0.5;
      for (const sd of [1, -1]) { g.beginPath(); g.ellipse(b.x + sd * 2.2 * fl, hy, 2.6 * fl + 0.3, 2.1, sd * 0.3, 0, 6.283); g.fill(); g.stroke(); }
      g.fillStyle = INK; g.fillRect(b.x - 0.4, hy - 1.5, 0.8, 3);
    }
    // cloud shadows
    for (const c of this.clouds) {
      c.x += dt * 7; if (c.x > 1900) c.x = -300;
      g.globalAlpha = 0.12 + this.rain * 0.06; const cs = this.cloud();
      for (const [ox, oy, s] of c.parts) { const x = c.x + ox * c.r, y = c.y + oy * c.r, r = c.r * s; if (x + r < v.x0 || x - r > v.x1 || y + r < v.y0 || y - r > v.y1) continue; g.drawImage(cs, x - r, y - r, r * 2, r * 2); }
      g.globalAlpha = 1;
    }
    if (this.rain > 0.05) {
      for (let i = 0; i < 3; i++) { const x = v.x0 + Math.random() * (v.x1 - v.x0), y = v.y0 + Math.random() * (v.y1 - v.y0); if (isl.coastS_at(x, y) > 1 || isl.inPond(x, y)) this.ripples.push({ x, y, a: 0 }); }
      for (let i = this.ripples.length - 1; i >= 0; i--) { const r = this.ripples[i]; r.a += dt * 1.6; if (r.a > 1) { this.ripples.splice(i, 1); continue; } g.strokeStyle = `rgba(230,245,245,${(1 - r.a) * 0.5 * this.rain})`; g.lineWidth = 0.8; g.beginPath(); g.ellipse(r.x, r.y, 1 + r.a * 6, (1 + r.a * 6) * 0.45, 0, 0, 6.283); g.stroke(); }
    }
    g.restore();

    // map labels fade out as you zoom in
    const la = clamp(1.9 - (cam.z / this.fitZ) * 0.9, 0, 0.85);
    if (la > 0.02) {
      g.save(); g.globalAlpha = la; g.font = 'italic 500 16px Fraunces, Georgia, serif'; g.textAlign = 'center';
      for (const [n, x, y] of [['Rocky uplands', 505, 235], ['Woodland', 1135, 360], ['Grassland', 880, 665], ['Wetlands', 470, 575], ['Calder Island', 800, this.nameY]] as [string, number, number][]) {
        const sx = (x - cam.x) * cam.z + cw / 2 + this.offX, sy = (y - cam.y) * cam.z + ch / 2 + this.offY;
        g.lineWidth = 3.5; g.strokeStyle = 'rgba(251,246,234,.75)'; g.strokeText(n, sx, sy); g.fillStyle = INK; g.fillText(n, sx, sy);
      }
      g.restore();
    }
    // light, season grade, vignette, rain, paper grain
    for (const k in this.atmo) { const a = this.atmo[k]; if (a > 0.004) { g.fillStyle = `rgba(${ATMO[k]},${a})`; g.fillRect(0, 0, cw, ch); } }
    if (stormOn) this.storm.drawScreen(g, t, cw, ch, this.panelTop, this.panelLeft);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.gradeLayer(snap.env.season), 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.rain > 0.01) {
      g.fillStyle = `rgba(50,70,90,${0.2 * this.rain})`; g.fillRect(0, 0, cw, ch); g.strokeStyle = `rgba(215,230,240,${0.45 * this.rain})`; g.lineWidth = 1; g.beginPath();
      for (const d of this.drops) { d.y += dt * (1.4 + d.l * 0.6); d.x += dt * 0.25; if (d.y > 1) { d.y -= 1; d.x = Math.random(); } if (d.x > 1) d.x -= 1; const x = d.x * cw, y = d.y * ch; g.moveTo(x, y); g.lineTo(x - 4 * d.l, y - 16 * d.l); }
      g.stroke();
    }
  }

  private drawBits(g: CanvasRenderingContext2D, t: number, dt: number): void {
    let n = 0;
    for (let i = 0; i < this.bits.length; i++) {
      const c = this.bits[i]; c.life -= dt; if (c.life <= 0) continue; this.bits[n++] = c;
      c.x += c.vx * dt; c.y += c.vy * dt; c.vy += (c.grav ?? 30) * dt; c.vx *= 1 - dt * 0.8;
      const a = Math.min(1, c.life * 1.5, c.max ? (c.max + 0.4 - c.life) * 6 : 1), s = c.size ?? 1.4;
      g.fillStyle = `rgba(${c.c},${a})`;
      if (!c.shape || c.shape === 'dot') { g.fillRect(c.x - s / 2, c.y - s / 2, s, s); continue; }
      g.beginPath();
      if (c.shape === 'drop') g.ellipse(c.x, c.y, s * 0.55, s, 0, 0, 6.283);
      else g.ellipse(c.x, c.y, s, s * 0.5, Math.sin(t * 3 + c.x) * 1.2, 0, 6.283);
      g.fill();
    }
    this.bits.length = n;
  }

  /** Scorched ground, embers and smoke while a wildfire burns. Drawn on the ground, under trees and skinks. */
  /** Burnt ground: charcoal where the fire went, fading as plants grow back (repainted only when the scars change). */
  private drawFireGround(g: CanvasRenderingContext2D, t: number): void {
    const S = this.scars; if (!S) return;
    if (t > this.scarCheck) {
      this.scarCheck = t + 0.5;
      let sum = 0; for (let i = 0; i < S.scar.length; i++) sum += S.scar[i];
      if (Math.abs(sum - this.scarSum) > 0.05 || (sum === 0) !== (this.scarSum === 0)) {
        this.scarSum = sum;
        if (sum > 0) {
          const c = this.scarCanvas ?? (this.scarCanvas = document.createElement('canvas')); c.width = S.w; c.height = S.h;
          const cg = c.getContext('2d')!; const im = cg.createImageData(S.w, S.h); const rnd = mulberry(11);
          for (let i = 0; i < S.scar.length; i++) { const v = S.scar[i], p = i * 4, n = 0.85 + 0.3 * rnd(); im.data[p] = 46 * n; im.data[p + 1] = 34 * n; im.data[p + 2] = 27 * n; im.data[p + 3] = Math.min(255, v * 170 * n); }
          cg.putImageData(im, 0, 0);
        }
      }
    }
    if (this.scarSum > 0 && this.scarCanvas) { g.save(); g.imageSmoothingEnabled = true; g.drawImage(this.scarCanvas, 0, 0, S.w * S.cell, S.h * S.cell); g.restore(); }
  }
  private drawFireAir(g: CanvasRenderingContext2D, t: number, dt: number, burning: boolean): void {
    const f = this.fire; if (!f) return;
    if (burning && dt > 0) {
      for (let i = 0; i < 3; i++) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * f.r * 0.8; this.fireBits.push({ x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d, vx: (Math.random() - 0.3) * 8, vy: -14 - Math.random() * 16, life: 1.6, max: 1.6, smoke: false, s: 1.6 + Math.random() * 1.4 }); }
      if (Math.random() < dt * 5) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * f.r * 0.6; this.fireBits.push({ x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d, vx: 6 + Math.random() * 4, vy: -10 - Math.random() * 6, life: 5, max: 5, smoke: true, s: 14 + Math.random() * 10 }); }
    }
    let n = 0; const cs = this.cloud();
    for (const b of this.fireBits) {
      b.life -= dt; if (b.life <= 0) continue; this.fireBits[n++] = b;
      b.x += b.vx * dt; b.y += b.vy * dt; const k = b.life / b.max;
      if (b.smoke) { const r = b.s * (1.8 - k); g.globalAlpha = 0.35 * k * (1 - k) * 4 * f.k; g.drawImage(cs, b.x - r, b.y - r, r * 2, r * 2); g.globalAlpha = 1; }
      else { const fl = 0.6 + 0.4 * Math.sin(t * 18 + b.x); g.fillStyle = `rgba(255,${(150 + 80 * k) | 0},70,${k * fl})`; g.fillRect(b.x, b.y, b.s, b.s); }
    }
    this.fireBits.length = n;
    if (!burning && f.k < 0.01 && !n) this.fire = null;
  }

  private screenCanvas(old: HTMLCanvasElement | undefined): HTMLCanvasElement {
    const c = old ?? document.createElement('canvas'); const w = this.canvas.width, h = this.canvas.height;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return c;
  }
  /** Sea and baked terrain as seen by the camera. Repainted only when the camera or canvas size changes. */
  private groundLayer(): HTMLCanvasElement {
    const { cam, cw, ch, dpr, isl } = this;
    const key = `${this.canvas.width}x${this.canvas.height}|${cam.x}|${cam.y}|${cam.z}|${this.offX}|${this.offY}|${this.land.washKey}`;
    if (this.ground?.key === key) return this.ground.c;
    const c = this.screenCanvas(this.ground?.c); const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = DEEP_SEA; g.fillRect(0, 0, cw, ch);
    g.translate(cw / 2 + this.offX, ch / 2 + this.offY); g.scale(cam.z, cam.z); g.translate(-cam.x, -cam.y);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(this.terrain, 0, 0, isl.width, isl.height);
    // how the habitats look now (grazed, dried, frosted...), painted with the ground so it is only redone when it changes
    if (this.washes) g.drawImage(this.washes, 0, 0, isl.width, isl.height);
    this.ground = { c, key };
    return c;
  }
  /** Warm light from the upper left, season tint, vignette and paper grain. Repainted on resize or season change. */
  private gradeLayer(season: Season): HTMLCanvasElement {
    const key = `${this.canvas.width}x${this.canvas.height}|${season}`;
    if (this.grade?.key === key) return this.grade.c;
    const c = this.screenCanvas(this.grade?.c); const g = c.getContext('2d')!; const { cw, ch, dpr } = this;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
    let gr = g.createLinearGradient(0, 0, cw, ch); gr.addColorStop(0, 'rgba(255,214,150,.10)'); gr.addColorStop(0.6, 'rgba(255,214,150,0)'); gr.addColorStop(1, 'rgba(20,50,80,.12)'); g.fillStyle = gr; g.fillRect(0, 0, cw, ch);
    const tint = SEASON_TINT[season]; if (tint) { g.fillStyle = tint; g.fillRect(0, 0, cw, ch); }
    gr = g.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.35, cw / 2, ch / 2, Math.max(cw, ch) * 0.75); gr.addColorStop(0, 'rgba(10,30,45,0)'); gr.addColorStop(1, 'rgba(10,30,45,.38)'); g.fillStyle = gr; g.fillRect(0, 0, cw, ch);
    if (this.grain) { g.globalAlpha = 0.07; g.fillStyle = this.grain; g.fillRect(0, 0, cw, ch); g.globalAlpha = 1; }
    this.grade = { c, key };
    return c;
  }
  /** One soft cloud-shadow puff; drawn scaled and faded instead of building a gradient per puff per frame. */
  private cloud(): HTMLCanvasElement {
    if (this.cloudSprite) return this.cloudSprite;
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(16,38,52,1)'); gr.addColorStop(1, 'rgba(16,38,52,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return (this.cloudSprite = c);
  }
}

/** Draws a rig large in a small canvas, on a patch of its current ground. */
export function drawPortrait(pc: HTMLCanvasElement, rig: SkinkRig, habitatCode: number, t: number): void {
  const w = pc.clientWidth, h = pc.clientHeight, d = Math.min(2, window.devicePixelRatio || 1);
  if (pc.width !== Math.round(w * d)) { pc.width = Math.round(w * d); pc.height = Math.round(h * d); }
  const g = pc.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0);
  const GROUND: Record<number, [string, string]> = { 1: ['#EAD6A6', '#D6BC86'], 2: ['#A6C36A', '#86A852'], 3: ['#6E9450', '#557A3E'], 4: ['#C9BFAA', '#A99C88'], 5: ['#93B270', '#7A9A5C'], 0: ['#A6C36A', '#86A852'] };
  const [c1, c2] = GROUND[habitatCode] ?? GROUND[2];
  g.fillStyle = '#F1E7D2'; g.fillRect(0, 0, w, h);
  const gr = g.createRadialGradient(w * 0.45, h * 0.5, 10, w * 0.5, h * 0.55, w * 0.6); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
  g.fillStyle = gr; g.beginPath(); g.ellipse(w / 2, h * 0.56, w * 0.47, h * 0.42, 0, 0, 6.283); g.fill();
  const rnd = mulberry(habitatCode * 31 + 7);
  for (let i = 0; i < 70; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()); g.fillStyle = rnd() < 0.5 ? 'rgba(60,70,40,.18)' : 'rgba(255,250,230,.22)'; g.fillRect(w / 2 + Math.cos(a) * r * w * 0.44, h * 0.56 + Math.sin(a) * r * h * 0.38, 1 + rnd() * 1.5, 1 + rnd()); }
  g.strokeStyle = 'rgba(58,46,37,.35)'; g.lineWidth = 1; g.beginPath(); g.ellipse(w / 2, h * 0.56, w * 0.47, h * 0.42, 0, 0, 6.283); g.stroke();
  const P = rig.pts; let mx = 0, my = 0; for (const p of P) { mx += p.x; my += p.y; } mx /= P.length; my /= P.length;
  const a = Math.atan2(P[0].y - P[6].y, P[0].x - P[6].x); const tot = rig.body + rig.tail + rig.W * 2.6 * rig.hs;
  const k = Math.min((w * 0.74) / tot, (h * 1.7) / tot, 9);
  g.save(); g.translate(w / 2 + 4, h * 0.56); g.scale(k, k); g.rotate(-a - 0.12); g.translate(-mx, -my); rig.draw(g, t, k * 1.25, false); g.restore();
}
