/**
 * Canvas renderer for the living island. Reads simulation state; never writes to it.
 * Layers: baked terrain, water and coast animation, depth-sorted trees and skinks, weather and light.
 */
import type { Organism, Season, SimSnapshot } from '../simulation/types';
import { LIFE } from '../organisms/lifecycle';
import { getIsland, HAB, type Island } from '../world/island';
import { DEEP_SEA, bakeTerrain, coastPath, makeCoastTable } from './terrain';
import { makeTreeSprite, type Sprite } from './sprites';
import { SkinkRig, drawEgg } from './skinkRig';
import { INK, mulberry } from './color';
import { bakeHabitatMask, type HabitatMask } from './habitatMask';

const TARGETS = ['woodland', 'grassland', 'uplands', 'wetland'] as const;
type TargetHabitat = typeof TARGETS[number];

export interface Camera { x: number; y: number; z: number; tx: number; ty: number; tz: number }
interface Tuft { x: number; y: number; h: number; n: number; pal: number; ph: number; fl: number }
interface Reed { x: number; y: number; n: number; h: number; ph: number; cat: boolean }

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const TUFT_COL = [['#6E9443', '#A9C86B', '#C6D884'], ['#8F8A55', '#C8BF7A', '#DCD39A'], ['#5E8F4D', '#8DB560', '#A9C87A']];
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
  private bits: { x: number; y: number; vx: number; vy: number; life: number; c: string }[] = [];
  private grain: CanvasPattern | null = null;
  private rain = 0;
  private prevStage = new Map<number, Organism['stage']>();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
    this.isl = getIsland();
    const scale = (window.devicePixelRatio || 1) >= 1.5 ? 3 : 2;
    this.terrain = bakeTerrain(this.isl, scale);
    this.sprites = [0, 1, 2, 3, 4].map(makeTreeSprite);
    this.coast = makeCoastTable(this.isl);
    this.setupAmbient();
    this.resize();
  }

  // ------------------------------------------------------------ view

  resize(panelLeft = this.panelLeft, panelBottom = this.panelBottom): void {
    this.panelLeft = panelLeft; this.panelBottom = panelBottom;
    const c = this.canvas; this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cw = c.clientWidth; this.ch = c.clientHeight; c.width = Math.round(this.cw * this.dpr); c.height = Math.round(this.ch * this.dpr);
    this.offX = panelLeft / 2; this.offY = -panelBottom / 2;
    const old = this.fitZ;
    this.fitZ = Math.min((this.cw - panelLeft) / 1420, (this.ch - panelBottom) / 900);
    this.cam.z *= this.fitZ / old; this.cam.tz *= this.fitZ / old;
  }
  panelLeft = 0; panelBottom = 0;
  toWorld(sx: number, sy: number) { return { x: (sx - this.cw / 2 - this.offX) / this.cam.z + this.cam.x, y: (sy - this.ch / 2 - this.offY) / this.cam.z + this.cam.y }; }
  zoomTo(z: number) { this.cam.tz = clamp(z, this.fitZ * 0.85, this.fitZ * 4.2); }
  pick(sx: number, sy: number): number | null {
    const w = this.toWorld(sx, sy); let best: number | null = null;
    for (const r of this.rigs.values()) if (!r.dead && r.hits(w.x, w.y, 8 / this.cam.z)) best = r.id;
    return best;
  }

  /** Brief glow over the habitat an intervention just landed on (the whole island when null). */
  flash(habitat: string | null, _kind?: string): void {
    this.flashes.push({ habitats: habitat ? [habitat] : TARGETS, t0: performance.now() / 1000 });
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
      if (rnd() < p && farTree(x, y)) this.tufts.push({ x, y, h: h === HAB.uplands ? R(5, 8) : R(6, 11), n: 3 + ((rnd() * 3) | 0), pal: h === HAB.uplands ? 1 : h === HAB.grassland ? 0 : 2, ph: R(0, 6), fl: h === HAB.grassland && rnd() < 0.22 ? ((rnd() * 3) | 0) + 1 : 0 });
    }
    this.tufts.sort((a, b) => a.y - b.y);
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

  private wind(x: number, y: number, t: number) { return Math.sin(t * 1.7 + x * 0.012 + y * 0.006) * 0.32 + Math.sin(t * 0.6 + x * 0.003) * 0.22 + this.rain * 0.35 * Math.sin(t * 3.1 + x * 0.02); }

  // ------------------------------------------------------------ rigs

  /** Keep one rig per living organism; dead ones fade out. pos(o) gives the interpolated position. */
  syncRigs(organisms: readonly Organism[], pos: (o: Organism) => { x: number; y: number }, dt: number, anim: number): void {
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
    for (const [id, r] of this.rigs) {
      if (seen.has(id)) continue;
      if (!r.dead) { r.dead = true; r.fade = 1; }
      r.fade -= dt / 3;
      if (r.fade <= 0) { this.rigs.delete(id); this.prevStage.delete(id); }
    }
  }
  private hatchBurst(x: number, y: number) { for (let i = 0; i < 6; i++) this.bits.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: -Math.random() * 20, life: 0.8, c: '243,233,210' }); }

  // ------------------------------------------------------------ frame

  render(snap: SimSnapshot, t: number, dt: number): void {
    const g = this.g, cam = this.cam, isl = this.isl;
    // camera easing
    const sel = this.selectedId != null ? this.rigs.get(this.selectedId) : undefined;
    if (this.follow && sel && !sel.dead) { cam.tx = sel.pts[0].x; cam.ty = sel.pts[0].y + 8; }
    const f = Math.min(1, dt * 4); cam.z += (cam.tz - cam.z) * f; cam.x += (cam.tx - cam.x) * f; cam.y += (cam.ty - cam.y) * f;
    if (!this.follow) { cam.tx = clamp(cam.tx, 150, 1450); cam.ty = clamp(cam.ty, 90, 910); }
    this.rain += ((snap.env.raining ? 1 : 0) - this.rain) * Math.min(1, dt * 1.2);

    const { cw, ch, dpr } = this; const z = cam.z, px = z * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = DEEP_SEA; g.fillRect(0, 0, cw, ch);
    g.save(); g.translate(cw / 2 + this.offX, ch / 2 + this.offY); g.scale(z, z); g.translate(-cam.x, -cam.y);
    const v = { x0: cam.x - (cw / 2 + this.offX) / z - 60, x1: cam.x + (cw / 2 - this.offX) / z + 60, y0: cam.y - (ch / 2 + this.offY) / z - 60, y1: cam.y + (ch / 2 - this.offY) / z + 90 };
    const vis = (x: number, y: number) => x > v.x0 && x < v.x1 && y > v.y0 && y < v.y1;
    g.imageSmoothingQuality = 'high'; g.drawImage(this.terrain, 0, 0, isl.width, isl.height);
    if (this.target || this.flashes.length) this.drawTargetFill(g, t);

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
    // grass, batched by colour
    for (let pi = 0; pi < 3; pi++) for (let ci = 0; ci < 3; ci++) {
      g.strokeStyle = TUFT_COL[pi][ci]; g.lineWidth = ci === 0 ? 1.7 : 1.2; g.beginPath();
      for (const u of this.tufts) {
        if (u.pal !== pi || !vis(u.x, u.y)) continue; const w = this.wind(u.x, u.y, t) + Math.sin(t * 2.2 + u.ph) * 0.06;
        for (let b = 0; b < u.n; b++) {
          if ((b + ci) % 3 !== 0 && ci !== 0) continue;
          const bx = u.x + (b - (u.n - 1) / 2) * 1.7 + (ci ? -0.4 : 0.4), lean = (b - (u.n - 1) / 2) * 0.28, h = u.h * (1 - 0.12 * Math.abs(b - (u.n - 1) / 2));
          g.moveTo(bx, u.y); g.quadraticCurveTo(bx + lean * h * 0.3 + w * h * 0.2, u.y - h * 0.6, bx + lean * h * 0.5 + w * h * 0.55, u.y - h);
        }
      }
      g.stroke();
    }
    for (const u of this.tufts) { if (!u.fl || !vis(u.x, u.y)) continue; const w = this.wind(u.x, u.y, t); g.fillStyle = ['', '#FFF8E6', '#F4D35E', '#D9A5D6'][u.fl]; g.beginPath(); g.arc(u.x + w * u.h * 0.55, u.y - u.h - 1, 1.7, 0, 6.283); g.fill(); }
    // reeds
    g.lineWidth = 1.3; g.strokeStyle = '#6F8C46'; g.beginPath(); const heads: number[][] = [];
    for (const r of this.reeds) {
      if (!vis(r.x, r.y)) continue; const w = this.wind(r.x, r.y, t) * 1.2 + Math.sin(t * 1.4 + r.ph) * 0.08;
      for (let b = 0; b < r.n; b++) { const bx = r.x + (b - r.n / 2) * 1.6, h = r.h * (0.7 + (0.3 * ((b * 7) % 3)) / 2); const ex = bx + w * h * 0.45 + (b - r.n / 2) * 0.8, ey = r.y - h; g.moveTo(bx, r.y); g.quadraticCurveTo(bx + w * h * 0.1, r.y - h * 0.6, ex, ey); if (r.cat && b % 2 === 0) heads.push([ex, ey, w]); }
    }
    g.stroke();
    for (const [x, y, w] of heads) { g.save(); g.translate(x, y); g.rotate(w * 0.4); g.fillStyle = '#6B4A2E'; g.strokeStyle = INK; g.lineWidth = 0.6; g.beginPath(); g.ellipse(0, 2, 1.5, 3.4, 0, 0, 6.283); g.fill(); g.stroke(); g.restore(); }
    // eggs
    for (const o of snap.organisms) if (o.stage === 'egg' && vis(o.pos.x, o.pos.y)) drawEgg(g, o, t, LIFE.incubationDays);
    // depth-sorted trees and skinks
    const objs: [number, number, unknown][] = [];
    for (const tr of isl.trees) if (vis(tr.x, tr.y)) objs.push([tr.y, 0, tr]);
    for (const r of this.rigs.values()) { const c = r.centre; if (vis(c.x, c.y)) objs.push([c.y, 1, r]); }
    objs.sort((a, b) => a[0] - b[0]);
    for (const [, k, o] of objs) {
      if (k === 0) {
        const tr = o as Island['trees'][number]; const sp = this.sprites[tr.kind];
        const sw = Math.sin(t * 0.9 + tr.phase) * 0.018 * (1 + this.rain * 1.5) + this.wind(tr.x, tr.y, t) * 0.01;
        g.save(); g.translate(tr.x, tr.y); g.rotate(sw); g.scale(tr.scale, tr.scale); g.drawImage(sp.c, -sp.ox, -sp.oy, sp.w, sp.h); g.restore();
      } else { const r = o as SkinkRig; r.draw(g, t, px, r.id === this.selectedId); }
    }
    // particles
    for (let i = this.bits.length - 1; i >= 0; i--) { const c = this.bits[i]; c.life -= dt; if (c.life <= 0) { this.bits.splice(i, 1); continue; } c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 30 * dt; g.fillStyle = `rgba(${c.c},${Math.min(1, c.life * 1.5)})`; g.fillRect(c.x, c.y, 1.4, 1.4); }
    this.drawTargetEdges(g, t);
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
      for (const [ox, oy, s] of c.parts) { const x = c.x + ox * c.r, y = c.y + oy * c.r, r = c.r * s; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(16,38,52,${0.12 + this.rain * 0.06})`); gr.addColorStop(1, 'rgba(16,38,52,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); }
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
      for (const [n, x, y] of [['Rocky uplands', 505, 235], ['Woodland', 1135, 360], ['Grassland', 880, 665], ['Wetlands', 470, 575], ['Wren Island', 800, 108]] as [string, number, number][]) {
        const sx = (x - cam.x) * cam.z + cw / 2 + this.offX, sy = (y - cam.y) * cam.z + ch / 2 + this.offY;
        g.lineWidth = 3.5; g.strokeStyle = 'rgba(251,246,234,.75)'; g.strokeText(n, sx, sy); g.fillStyle = INK; g.fillText(n, sx, sy);
      }
      g.restore();
    }
    // light, season grade, vignette, rain, paper grain
    let gr = g.createLinearGradient(0, 0, cw, ch); gr.addColorStop(0, 'rgba(255,214,150,.10)'); gr.addColorStop(0.6, 'rgba(255,214,150,0)'); gr.addColorStop(1, 'rgba(20,50,80,.12)'); g.fillStyle = gr; g.fillRect(0, 0, cw, ch);
    const tint = SEASON_TINT[snap.env.season]; if (tint) { g.fillStyle = tint; g.fillRect(0, 0, cw, ch); }
    gr = g.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.35, cw / 2, ch / 2, Math.max(cw, ch) * 0.75); gr.addColorStop(0, 'rgba(10,30,45,0)'); gr.addColorStop(1, 'rgba(10,30,45,.38)'); g.fillStyle = gr; g.fillRect(0, 0, cw, ch);
    if (this.rain > 0.01) {
      g.fillStyle = `rgba(50,70,90,${0.2 * this.rain})`; g.fillRect(0, 0, cw, ch); g.strokeStyle = `rgba(215,230,240,${0.45 * this.rain})`; g.lineWidth = 1; g.beginPath();
      for (const d of this.drops) { d.y += dt * (1.4 + d.l * 0.6); d.x += dt * 0.25; if (d.y > 1) { d.y -= 1; d.x = Math.random(); } if (d.x > 1) d.x -= 1; const x = d.x * cw, y = d.y * ch; g.moveTo(x, y); g.lineTo(x - 4 * d.l, y - 16 * d.l); }
      g.stroke();
    }
    if (this.grain) { g.globalAlpha = 0.07; g.fillStyle = this.grain; g.fillRect(0, 0, cw, ch); g.globalAlpha = 1; }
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
