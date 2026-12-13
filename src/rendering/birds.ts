/**
 * Birds of prey over Calder Island. A visual layer only: the simulation decides who is taken
 * (predation hazard in environment/selection.ts); this paints the hunters that hazard stands for.
 *
 *  - Each habitat has a few raptors circling high over it, more where bird risk is higher.
 *  - When a skink on screen dies of predation, the nearest bird locks on (circling down over it),
 *    stoops, strikes and carries it off: a clear catch.
 *  - Now and then a bird also stoops on a well-camouflaged skink and misses it. Misses never kill
 *    anything; they show that hidden skinks are hard to catch.
 *
 * Positions are in world units. A bird at altitude `alt` is painted `alt * LIFT` above its
 * ground point, with a shadow on the ground pushed away from the sun (upper left); the shadow
 * darkens and sharpens as the bird comes down, so a stoop reads even when zoomed out.
 */
import type { SkinkRig } from './skinkRig';
import { INK, mulberry } from './color';
import { BIRD_HABITATS, birdCount, MAX_BIRDS, type BirdHabitat, type BirdRisk } from './birdRisk';

const LIFT = 0.55;
const CRUISE = 120;
/** Where each habitat's birds circle, and how wide. */
const ORBIT: Record<BirdHabitat, { x: number; y: number; r: number }> = {
  woodland: { x: 1120, y: 390, r: 120 },
  grassland: { x: 880, y: 640, r: 140 },
  uplands: { x: 520, y: 300, r: 95 },
  wetland: { x: 470, y: 570, r: 95 },
};
/** Phase lengths in seconds. Slow enough to follow by eye at the default zoom. */
export const TIMING = { lock: 1.4, dive: 1.0, grab: 0.4, carry: 2.8, pull: 1.3, ret: 3.5 };
/** At most this many stoops at once (catches and misses); a miss never takes the last slot. */
const MAX_STRIKES = 3;
/** Seconds between near-miss attempts, per bird circling on screen (shorter with more birds). */
const MISS_GAP: [number, number] = [9, 16];
/** Only skinks this well matched to the ground (|skin tone - ground tone|) are stooped on and missed. */
export const HIDDEN_MATCH = 0.3;

const C = {
  wing: '#7A5438', covert: '#A97F55', tip: '#3B2A20',
  body: '#8C6444', bodyLit: '#B08560', head: '#E2CFAE', beak: '#D9A441', tail: '#B86A3A', bar: '#6E3E22',
};

type Mode = 'circle' | 'lock' | 'dive' | 'grab' | 'carry' | 'pull' | 'return' | 'gone';
interface Bird {
  hab: BirdHabitat | null; slot: number;
  x: number; y: number; alt: number; heading: number; bank: number;
  ang: number; rad: number; dir: 1 | -1; spd: number; ph: number;
  a: number; mode: Mode; t: number;
  from: { x: number; y: number; alt: number; heading: number };
  /** Lock-on circle around the target: start angle and radius. */
  la: number; lr: number;
  prey: SkinkRig | null; miss: boolean; vx: number; vy: number;
  /** Where a miss was aimed (the skink keeps walking, the bird hits the spot it was). */
  aim: { x: number; y: number } | null;
  /** The skink a miss is aimed at (left alive). */
  target: SkinkRig | null;
}

export interface StrikeInfo { x: number; y: number; caught: boolean; colour: 'green' | 'brown'; match: number; ground: number }
/** What the renderer gives the birds: who could be stooped on, and what to do at a strike. */
export interface BirdHooks {
  /** A visible, living skink near (x, y) that is well camouflaged, or null. */
  hiddenNear(x: number, y: number, radius: number): { rig: SkinkRig; match: number; ground: number } | null;
  /** How well a skink matches the ground it stands on, and that ground tone. */
  matchOf(rig: SkinkRig): { match: number; ground: number };
  /** Dust at the strike point. */
  puff(x: number, y: number, caught: boolean): void;
}

const ease = (u: number) => u * u * (3 - 2 * u);
const groundWord = (g: number) => (g < 0.4 ? 'green' : g > 0.62 ? 'brown' : 'mixed');

/** The few words painted at a strike. Short on purpose: the Inspector and notebook explain more. */
export function strikeCaption(s: Pick<StrikeInfo, 'caught' | 'colour' | 'match' | 'ground'>): string {
  const gw = groundWord(s.ground);
  if (!s.caught) return `Missed: the ${s.colour} skink blended in`;
  if (s.match >= HIDDEN_MATCH && gw !== 'mixed' && gw !== s.colour) return `Caught: ${s.colour} skink on ${gw} ground`;
  if (s.match >= HIDDEN_MATCH) return `Caught: the ${s.colour} skink stood out`;
  return `Caught, though it blended in`;
}

export class Raptors {
  private birds: Bird[] = [];
  private counts: Record<BirdHabitat, number> = { woodland: 0, grassland: 0, uplands: 0, wetland: 0 };
  private rnd = mulberry(31);
  private nextMiss = 6;
  private captions: { x: number; y: number; text: string; t: number; caught: boolean }[] = [];
  private ringT = 0;
  /** Stoops started since the last drain (the game plays a cry for each). */
  private cries = 0;
  hooks: BirdHooks | null = null;

  constructor() {
    for (const hab of BIRD_HABITATS) for (let slot = 0; slot < MAX_BIRDS; slot++) {
      const o = ORBIT[hab], rad = o.r * (0.6 + 0.22 * slot);
      const b = this.make(hab, slot, o.x, o.y, CRUISE);
      b.rad = rad; b.dir = slot % 2 ? -1 : 1; b.ang = this.rnd() * 6.283; b.spd = (30 + this.rnd() * 10) / rad;
      this.birds.push(b);
    }
  }

  private make(hab: BirdHabitat | null, slot: number, x: number, y: number, alt: number): Bird {
    return {
      hab, slot, x, y, alt, heading: 0, bank: 0, ang: 0, rad: 100, dir: 1, spd: 0.3, ph: this.rnd() * 20,
      a: 0, mode: 'circle', t: 0, from: { x, y, alt, heading: 0 }, la: 0, lr: 0, prey: null, miss: false, vx: 0, vy: 0, aim: null, target: null,
    };
  }

  /** Relative bird risk per habitat (see birdRisk.ts). */
  setRisk(risk: BirdRisk): void { for (const h of BIRD_HABITATS) this.counts[h] = birdCount(risk[h]); }

  /** Forget any stoop in progress (a new island, or a loaded save). */
  reset(): void {
    this.birds = this.birds.filter(b => b.hab);
    for (const b of this.birds) { if (b.prey) { b.prey.prey = false; b.prey.carried = false; } b.prey = null; b.aim = null; b.target = null; b.mode = 'circle'; b.a = 0; }
    this.captions = []; this.nextMiss = 6;
  }

  private busy() { return this.birds.filter(b => b.prey || b.aim).length; }

  /** Number of stoops started since the last call. */
  drainCries(): number { const n = this.cries; this.cries = 0; return n; }

  private pickBird(x: number, y: number, hab: string | null, range: number): Bird | null {
    let best: Bird | null = null, bd = Infinity;
    for (const b of this.birds) {
      if (b.mode !== 'circle' || b.a < 0.5) continue;
      const d = Math.hypot(b.x - x, b.y - y) * (b.hab === hab ? 1 : 2);
      if (d < bd && d < range) { bd = d; best = b; }
    }
    return best;
  }

  private begin(b: Bird, x: number, y: number) {
    b.mode = 'lock'; b.t = 0;
    b.from = { x: b.x, y: b.y, alt: b.alt, heading: b.heading };
    b.la = Math.atan2(b.y - y, b.x - x); b.lr = Math.hypot(b.x - x, b.y - y);
    b.dir = Math.sin(b.heading - b.la) >= 0 ? 1 : -1;
    this.cries++; this.ringT = 0;
  }

  /**
   * A skink was just taken by a bird. Send the nearest circling bird down for it.
   * Returns false when no stoop is shown (too many at once), so the skink fades as usual.
   */
  strike(prey: SkinkRig, hab: string | null): boolean {
    // a real catch may take over a bird that is only lining up a miss
    if (this.busy() >= MAX_STRIKES) {
      const m = this.birds.find(b => b.aim && (b.mode === 'lock'));
      if (!m) return false;
      m.aim = null; m.target = null; m.mode = 'return'; m.t = 0; m.from = { x: m.x, y: m.y, alt: m.alt, heading: m.heading };
    }
    const p = prey.pts[0];
    let b = this.pickBird(p.x, p.y, hab, 520);
    if (!b) {
      // nobody overhead: a visitor sweeps in from high up on the sunny side
      b = this.make(null, -1, p.x - 200, p.y - 150, 220); b.a = 0.01; this.birds.push(b);
      b.heading = Math.atan2(150, 200);
    }
    b.prey = prey; b.miss = false; b.aim = null; b.target = null;
    prey.prey = true; prey.dead = false; prey.fade = 1;
    this.begin(b, p.x, p.y);
    return true;
  }

  /** Try a near miss on a hidden skink under one of the circling birds. */
  private tryMiss(): void {
    const h = this.hooks; if (!h || this.busy() >= MAX_STRIKES - 1) return;
    const idle = this.birds.filter(b => b.mode === 'circle' && b.a > 0.8);
    for (let n = idle.length; n > 0; n--) {
      const b = idle.splice((this.rnd() * idle.length) | 0, 1)[0];
      const c = h.hiddenNear(b.x, b.y, 260);
      if (!c) continue;
      const p = c.rig.pts[0];
      b.prey = null; b.miss = true; b.aim = { x: p.x, y: p.y };
      b.target = c.rig;
      this.begin(b, p.x, p.y);
      return;
    }
  }

  /** The point a bird is stooping on right now. */
  private targetOf(b: Bird): { x: number; y: number } | null {
    if (b.prey) return b.prey.pts[0];
    const r = b.target;
    // a miss tracks the skink while locking on, then commits to where it was
    if (b.mode === 'lock' && r && !r.dead) { b.aim = { x: r.pts[0].x, y: r.pts[0].y }; }
    return b.aim;
  }

  /**
   * Advance every bird. `running` is false while the island is paused: birds keep circling
   * (and finish any stoop), but start no new misses.
   */
  update(dt: number, t: number, rigs: Map<number, SkinkRig>, running = true): void {
    if (running) { this.nextMiss -= dt; if (this.nextMiss <= 0) { this.tryMiss(); const n = Math.max(1, this.birds.filter(b => b.a > 0.5).length); this.nextMiss = (MISS_GAP[0] + this.rnd() * (MISS_GAP[1] - MISS_GAP[0])) * Math.min(1, 4 / n); } }
    this.ringT += dt;
    const T = TIMING;
    for (const b of this.birds) {
      b.t += dt; b.ph += dt;
      const ox = b.x, oy = b.y;
      if (b.mode === 'circle' || b.mode === 'return') {
        const o = b.hab ? ORBIT[b.hab] : null;
        b.ang += b.spd * (b.slot % 2 ? -1 : 1) * dt;
        const want = b.hab ? b.slot < this.counts[b.hab] : false;
        if (b.mode === 'circle') b.a += ((want ? 1 : 0) - b.a) * Math.min(1, dt * 0.6);
        if (o) {
          // the orbit centre wanders a little so the birds never trace a perfect ring
          const cx = o.x + Math.sin(t * 0.05 + b.slot * 2) * 30, cy = o.y + Math.cos(t * 0.04 + b.slot) * 20;
          const tx = cx + Math.cos(b.ang) * b.rad, ty = cy + Math.sin(b.ang) * b.rad * 0.8;
          const talt = CRUISE + b.slot * 18 + Math.sin(t * 0.3 + b.ph) * 12;
          if (b.mode === 'return') {
            const u = ease(Math.min(1, b.t / T.ret));
            b.x = b.from.x + (tx - b.from.x) * u; b.y = b.from.y + (ty - b.from.y) * u; b.alt = b.from.alt + (talt - b.from.alt) * u;
            if (b.t >= T.ret) b.mode = 'circle';
          } else { b.x = tx; b.y = ty; b.alt = talt; }
        } else b.mode = 'gone';
        b.bank += ((b.slot % 2 ? -1 : 1) * 0.5 - b.bank) * Math.min(1, dt * 2);
      } else if (b.mode === 'lock') {
        // spiral down over the target, tightening the circle: the "it has seen something" moment
        const p = this.targetOf(b); if (!p) { b.mode = 'return'; b.t = 0; b.from = { x: b.x, y: b.y, alt: b.alt, heading: b.heading }; continue; }
        const u = Math.min(1, b.t / T.lock), e = ease(u);
        b.a = Math.max(b.a, Math.min(1, b.t * 3));
        const r = b.lr + (34 - b.lr) * e, ang = b.la + b.dir * u * 3.6;
        b.x = p.x + Math.cos(ang) * r; b.y = p.y + Math.sin(ang) * r * 0.8;
        b.alt = b.from.alt + (85 - b.from.alt) * e;
        b.bank += (b.dir * 0.8 - b.bank) * Math.min(1, dt * 3);
        if (u >= 1) { b.mode = 'dive'; b.t = 0; b.from = { x: b.x, y: b.y, alt: b.alt, heading: b.heading }; }
      } else if (b.mode === 'dive') {
        const p = this.targetOf(b)!, f = b.from, u = Math.min(1, b.t / T.dive), k = u * u; // accelerating stoop
        b.x = f.x + (p.x - f.x) * k; b.y = f.y + (p.y - f.y) * k;
        b.alt = f.alt * Math.pow(1 - u, 1.4) + 4;
        b.bank *= 1 - Math.min(1, dt * 5);
        if (u >= 1) {
          b.mode = b.miss ? 'pull' : 'grab'; b.t = 0;
          if (b.prey) b.prey.carried = true;
          const caught = !b.miss, rig = b.prey ?? b.target ?? null;
          const m = rig && this.hooks ? this.hooks.matchOf(rig) : { match: 0, ground: 0.3 };
          this.hooks?.puff(p.x, p.y, caught);
          if (rig) this.captions.push({ x: p.x, y: p.y, text: strikeCaption({ caught, colour: rig.colour, match: m.match, ground: m.ground }), t: 0, caught });
          b.vx = Math.cos(b.heading); b.vy = Math.sin(b.heading);
        }
      } else if (b.mode === 'grab') {
        b.alt = 4 + 10 * (b.t / T.grab);
        if (b.t >= T.grab) {
          b.mode = 'carry'; b.t = 0;
          // fly off away from the island's middle, toward the nearest sea
          const a = Math.atan2(b.y - 500, b.x - 800) + (this.rnd() - 0.5) * 0.8;
          b.vx = Math.cos(a); b.vy = Math.sin(a);
        }
      } else if (b.mode === 'pull') {
        // empty talons: overshoot, beat hard and climb away
        const u = Math.min(1, b.t / T.pull), sp = 90 - 40 * u;
        b.x += b.vx * sp * dt; b.y += b.vy * sp * dt; b.alt = 4 + 120 * ease(u);
        if (u >= 1) {
          b.aim = null; b.target = null;
          b.mode = 'return'; b.t = 0; b.from = { x: b.x, y: b.y, alt: b.alt, heading: b.heading };
        }
      } else if (b.mode === 'carry') {
        const u = Math.min(1, b.t / T.carry), sp = 35 + 100 * u;
        b.x += b.vx * sp * dt; b.y += b.vy * sp * dt; b.alt = 14 + 190 * u * u;
        b.bank = Math.sin(t * 1.3 + b.ph) * 0.2;
        if (!b.hab) b.a = Math.min(1, (1 - u) * 3);
        if (u >= 1) {
          if (b.prey) rigs.delete(b.prey.id);
          b.prey = null;
          if (b.hab) { b.mode = 'return'; b.t = 0; b.from = { x: b.x, y: b.y, alt: b.alt, heading: b.heading }; }
          else b.mode = 'gone';
        }
      }
      const dx = b.x - ox, dy = b.y - oy;
      if (dx * dx + dy * dy > 1e-6) {
        let dh = Math.atan2(dy, dx) - b.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        b.heading += dh * Math.min(1, dt * (b.mode === 'circle' ? 3 : 10));
      }
    }
    if (this.birds.some(b => b.mode === 'gone')) this.birds = this.birds.filter(b => b.mode !== 'gone');
    for (const c of this.captions) c.t += dt;
    if (this.captions.length) this.captions = this.captions.filter(c => c.t < 3.2);
  }

  /** Wing pose: span (1 = fully open), sweep back, and the flap stroke. */
  private pose(b: Bird, t: number) {
    if (b.mode === 'lock') return { open: 1, sweep: 2, beat: Math.sin(b.ph * 10) * 0.25 * Math.max(0, Math.sin(b.ph * 1.2)) };
    if (b.mode === 'dive') { const u = Math.min(1, b.t / TIMING.dive); return u > 0.85 ? { open: 1.08, sweep: -4, beat: Math.sin(t * 30) * 0.2 } : { open: 0.45, sweep: 10, beat: 0 }; }
    if (b.mode === 'grab') return { open: 1.08, sweep: -3, beat: Math.sin(b.t * 32) * 0.35 };
    if (b.mode === 'pull') return { open: 1.05, sweep: -1, beat: Math.sin(b.ph * 16) * 0.4 };
    if (b.mode === 'carry' || b.mode === 'return') return { open: 0.95, sweep: 1, beat: Math.sin(b.ph * 11) * 0.3 };
    // soaring: mostly glide, with a few slow wingbeats now and then
    const burst = Math.max(0, Math.sin(b.ph * 0.35)) ** 10;
    return { open: 1, sweep: 1.5, beat: Math.sin(b.ph * 9) * 0.3 * burst };
  }

  /** Builds one wing (side +1 left of heading, -1 right) into the current path, in bird space (+x forward). */
  private wing(g: CanvasRenderingContext2D, side: number, span: number, sweep: number) {
    const s = side;
    g.moveTo(3, 2 * s);
    g.bezierCurveTo(5, 8 * s, 2 - sweep * 0.4, span * 0.7 * s, -1 - sweep, span * s);
    // primaries: three fingers at the tip
    g.lineTo(-4 - sweep, (span + 0.5) * s); g.lineTo(-3.5 - sweep, (span - 1.6) * s);
    g.lineTo(-6 - sweep, (span - 1.4) * s); g.lineTo(-5.4 - sweep, (span - 3.2) * s);
    g.lineTo(-8 - sweep, (span - 3.4) * s);
    g.bezierCurveTo(-8 - sweep * 0.6, span * 0.55 * s, -9, 8 * s, -5, 2 * s);
    g.closePath();
  }
  private tail(g: CanvasRenderingContext2D) {
    g.moveTo(-5, 2.2); g.lineTo(-15, 4.6); g.quadraticCurveTo(-16.5, 0, -15, -4.6); g.lineTo(-5, -2.2); g.closePath();
  }

  /** The whole bird as one path, at its current pose; origin at the bird, +x along its heading. */
  private silhouette(g: CanvasRenderingContext2D, b: Bird, t: number) {
    const { open, sweep, beat } = this.pose(b, t);
    const spanL = 19 * open * (1 - beat) * (1 + b.bank * 0.25), spanR = 19 * open * (1 - beat) * (1 - b.bank * 0.25);
    g.beginPath(); this.wing(g, 1, spanL, sweep); this.wing(g, -1, spanR, sweep); this.tail(g);
    g.moveTo(8, 0); g.ellipse(0, 0, 8, 3.2, 0, 0, 6.283); g.moveTo(10.4, 0); g.arc(7.6, 0, 2.8, 0, 6.283);
    return { spanL, spanR, sweep };
  }

  /** Ground shadows, and the ring on a skink a bird has locked on to; drawn under trees and skinks. */
  drawShadows(g: CanvasRenderingContext2D, t: number, z: number, vis: (x: number, y: number) => boolean): void {
    for (const b of this.birds) {
      if (b.a < 0.02 || !vis(b.x, b.y)) continue;
      const k = this.scale(b), sx = b.x + b.alt * 0.1, sy = b.y + b.alt * 0.05;
      const low = 1 - Math.min(1, b.alt / 240);
      const a = b.a * (0.13 + 0.3 * low * low);
      g.save(); g.translate(sx, sy); g.rotate(b.heading); g.scale(k * 0.9, k * 0.9);
      g.fillStyle = `rgba(25,35,22,${a})`; this.silhouette(g, b, t); g.fill();
      g.scale(1.14, 1.14); g.fillStyle = `rgba(25,35,22,${a * (0.5 - 0.4 * low)})`; g.fill();
      g.restore();
    }
    // a hunter's mark on the target while the bird lines up and stoops
    for (const b of this.birds) {
      if (b.mode !== 'lock' && b.mode !== 'dive') continue;
      const p = this.targetOf(b); if (!p || !vis(p.x, p.y)) continue;
      const u = b.mode === 'lock' ? Math.min(1, b.t / TIMING.lock) : 1;
      const r = 26 - 10 * u + Math.sin(this.ringT * 8) * 1.5;
      const w = 1 / Math.max(0.4, z);
      g.save(); g.beginPath(); g.ellipse(p.x - 2, p.y + 2, r, r * 0.7, 0, 0, 6.283);
      g.strokeStyle = `rgba(251,246,234,${0.5 + 0.3 * u})`; g.lineWidth = 4.2 * w; g.stroke();
      g.strokeStyle = `rgba(168,62,30,${0.6 + 0.4 * u})`; g.lineWidth = 2.2 * w;
      g.setLineDash([6 * w, 4 * w]); g.lineDashOffset = -this.ringT * 14 * w; g.stroke(); g.restore();
    }
  }

  private scale(b: Bird) { return 1.35 * (1 + b.alt / 700); }

  /** The birds themselves, any skink they carry, and strike captions; drawn above everything on the ground. */
  draw(g: CanvasRenderingContext2D, t: number, px: number, z: number, vis: (x: number, y: number) => boolean): void {
    for (const b of this.birds) {
      if (b.a < 0.02) continue;
      const X = b.x, Y = b.y - b.alt * LIFT;
      if (!vis(X, Y) && !vis(b.x, b.y)) continue;
      const k = this.scale(b);
      g.save(); g.globalAlpha = b.a;
      if (b.prey?.carried) this.drawPrey(g, b, X, Y, t, px);
      g.translate(X, Y); g.rotate(b.heading); g.scale(k, k);
      const lw = Math.max(0.5 / (px * k), 0.55);
      const { spanL, spanR, sweep } = this.silhouette(g, b, t);
      g.lineJoin = 'round';
      // base coat with an ink edge, then sunlit and dark washes clipped to the wings
      g.fillStyle = C.wing; g.fill(); g.strokeStyle = INK; g.lineWidth = lw * 1.4; g.stroke();
      g.save(); g.beginPath(); this.wing(g, 1, spanL, sweep); this.wing(g, -1, spanR, sweep); g.clip();
      g.fillStyle = C.covert; g.beginPath(); g.ellipse(-1.5, 0, 4.5, Math.max(spanL, spanR) * 0.62, 0, 0, 6.283); g.fill();
      g.fillStyle = C.tip; g.beginPath(); g.ellipse(-5 - sweep, spanL, 5, 4.2, 0, 0, 6.283); g.ellipse(-5 - sweep, -spanR, 5, 4.2, 0, 0, 6.283); g.fill();
      g.fillStyle = 'rgba(78,52,36,.55)'; g.beginPath(); g.ellipse(-7, 0, 3, 40, 0, 0, 6.283); g.fill();
      // feather lines along the trailing edge
      g.strokeStyle = 'rgba(58,46,37,.45)'; g.lineWidth = lw * 0.8; g.beginPath();
      for (const s of [1, -1]) { const sp = s > 0 ? spanL : spanR; for (let i = 1; i < 5; i++) { const y = (4 + (sp - 6) * i / 5) * s; g.moveTo(-3 - sweep * i / 5, y); g.lineTo(-7 - sweep * i / 5, y); } }
      g.stroke(); g.restore();
      // tail with dark bars
      g.save(); g.beginPath(); this.tail(g); g.fillStyle = C.tail; g.fill(); g.clip();
      g.strokeStyle = C.bar; g.lineWidth = 1.1; g.beginPath(); for (const x of [-8.5, -11.5, -14.3]) { g.moveTo(x, -6); g.lineTo(x, 6); } g.stroke(); g.restore();
      g.beginPath(); this.tail(g); g.strokeStyle = INK; g.lineWidth = lw; g.stroke();
      // body, a sunlit back, then the pale head and hooked beak
      g.beginPath(); g.ellipse(0, 0, 8, 3.2, 0, 0, 6.283); g.fillStyle = C.body; g.fill(); g.strokeStyle = INK; g.lineWidth = lw; g.stroke();
      g.save(); g.rotate(-b.heading); g.translate(-0.5, -0.7); g.rotate(b.heading); g.beginPath(); g.ellipse(0.5, 0, 5.5, 1.8, 0, 0, 6.283); g.fillStyle = C.bodyLit; g.fill(); g.restore();
      g.beginPath(); g.moveTo(12.3, 0); g.quadraticCurveTo(10.4, 1.3, 9.6, 0.9); g.lineTo(9.6, -0.9); g.quadraticCurveTo(10.4, -1.3, 12.3, 0); g.fillStyle = C.beak; g.fill(); g.strokeStyle = INK; g.lineWidth = lw * 0.8; g.stroke();
      g.beginPath(); g.arc(7.6, 0, 2.8, 0, 6.283); g.fillStyle = C.head; g.fill(); g.strokeStyle = INK; g.lineWidth = lw; g.stroke();
      g.fillStyle = INK; g.beginPath(); g.arc(8.6, 1.5, 0.55, 0, 6.283); g.arc(8.6, -1.5, 0.55, 0, 6.283); g.fill();
      g.restore();
    }
    this.drawCaptions(g, z, vis);
  }

  /** "Caught: ..." / "Missed: ..." rising gently from the strike point, a constant size on screen. */
  private drawCaptions(g: CanvasRenderingContext2D, z: number, vis: (x: number, y: number) => boolean) {
    if (!this.captions.length) return;
    g.save(); g.textAlign = 'center'; g.textBaseline = 'bottom'; g.lineJoin = 'round';
    const fs = 14 / z;
    g.font = `italic 600 ${fs}px Fraunces, Georgia, serif`;
    for (const c of this.captions) {
      if (!vis(c.x, c.y)) continue;
      const a = Math.min(1, c.t * 4, (3.2 - c.t) * 1.5), y = c.y - 22 / z - c.t * 6 / z;
      g.globalAlpha = Math.max(0, a);
      g.lineWidth = 4 / z; g.strokeStyle = 'rgba(251,246,234,.92)'; g.strokeText(c.text, c.x, y);
      g.fillStyle = c.caught ? '#8A3A1E' : '#2F5A3A'; g.fillText(c.text, c.x, y);
    }
    g.restore();
  }

  /** The taken skink hangs from the talons, swinging a little. */
  private drawPrey(g: CanvasRenderingContext2D, b: Bird, X: number, Y: number, t: number, px: number) {
    const r = b.prey!, c = r.pts[3];
    g.save();
    g.translate(X - Math.cos(b.heading) * 2, Y + 9);
    g.rotate(b.heading + Math.PI + Math.sin(t * 5 + b.ph) * 0.15);
    g.rotate(-Math.atan2(r.pts[0].y - c.y, r.pts[0].x - c.x));
    g.scale(0.85, 0.85); g.translate(-c.x, -c.y);
    r.draw(g, t, px, false);
    g.restore();
  }

  /** How many birds are painted now (for tests and the dev console). */
  get visible(): number { return this.birds.filter(b => b.a > 0.5).length; }
  /** Captions showing now (for tests). */
  get captionTexts(): string[] { return this.captions.map(c => c.text); }
}
