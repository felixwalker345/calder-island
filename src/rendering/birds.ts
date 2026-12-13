/**
 * Birds of prey over Calder Island. A visual layer only: the simulation decides who is taken
 * (predation hazard in environment/selection.ts); this paints the hunters that hazard stands for.
 *
 *  - Each habitat has a few raptors circling high over it, more where bird risk is higher.
 *  - When a skink dies of predation on screen, the nearest circling bird stoops, takes it
 *    and carries it off, so the player can watch selection happen.
 *
 * Positions are in world units. A bird at altitude `alt` is painted `alt * LIFT` above its
 * ground point, with a soft shadow on the ground pushed away from the sun (upper left).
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
const DIVE = 0.95, GRAB = 0.28, CARRY = 2.2, RETURN = 3.5;
/** At most this many stoops at once; any other predation death just fades, as before. */
const MAX_STRIKES = 3;

const C = {
  wing: '#7A5438', wingDark: '#4E3424', covert: '#A97F55', tip: '#3B2A20',
  body: '#8C6444', bodyLit: '#B08560', head: '#E2CFAE', beak: '#D9A441', tail: '#B86A3A', bar: '#6E3E22',
};

type Mode = 'circle' | 'dive' | 'grab' | 'carry' | 'return' | 'gone';
interface Bird {
  hab: BirdHabitat | null; slot: number;
  x: number; y: number; alt: number; heading: number; bank: number;
  ang: number; rad: number; dir: 1 | -1; spd: number; ph: number;
  a: number; mode: Mode; t: number;
  from: { x: number; y: number; alt: number; heading: number };
  prey: SkinkRig | null; vx: number; vy: number;
}

const ease = (u: number) => u * u * (3 - 2 * u);

export class Raptors {
  private birds: Bird[] = [];
  private counts: Record<BirdHabitat, number> = { woodland: 0, grassland: 0, uplands: 0, wetland: 0 };
  private rnd = mulberry(31);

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
      a: 0, mode: 'circle', t: 0, from: { x, y, alt, heading: 0 }, prey: null, vx: 0, vy: 0,
    };
  }

  /** Relative bird risk per habitat (see birdRisk.ts). */
  setRisk(risk: BirdRisk): void { for (const h of BIRD_HABITATS) this.counts[h] = birdCount(risk[h]); }

  /** Forget any stoop in progress (a new island, or a loaded save). */
  reset(): void {
    this.birds = this.birds.filter(b => b.hab);
    for (const b of this.birds) { if (b.prey) b.prey.carried = false; b.prey = null; b.mode = 'circle'; b.a = 0; }
  }

  /**
   * A skink was just taken by a bird. Send the nearest circling bird down for it.
   * Returns false when no stoop is shown (too many at once), so the skink fades as usual.
   */
  strike(prey: SkinkRig, hab: string | null): boolean {
    if (this.birds.filter(b => b.prey).length >= MAX_STRIKES) return false;
    const p = prey.pts[0];
    let best: Bird | null = null, bd = Infinity;
    for (const b of this.birds) {
      if (b.mode !== 'circle' || b.a < 0.5) continue;
      const d = Math.hypot(b.x - p.x, b.y - p.y) * (b.hab === hab ? 1 : 2.5);
      if (d < bd && d < 650) { bd = d; best = b; }
    }
    if (!best) {
      // nobody overhead: a visitor stoops in from high up on the sunny side
      best = this.make(null, -1, p.x - 170, p.y - 120, 240); best.a = 0.01; this.birds.push(best);
      best.heading = Math.atan2(120, 170);
    }
    best.mode = 'dive'; best.t = 0; best.prey = prey;
    best.from = { x: best.x, y: best.y, alt: best.alt, heading: best.heading };
    prey.prey = true; prey.fade = 1;
    return true;
  }

  update(dt: number, t: number, rigs: Map<number, SkinkRig>): void {
    for (const b of this.birds) {
      b.t += dt; b.ph += dt;
      const ox = b.x, oy = b.y;
      if (b.mode === 'circle' || b.mode === 'return') {
        const o = b.hab ? ORBIT[b.hab] : null;
        b.ang += b.spd * b.dir * dt;
        const want = b.hab ? b.slot < this.counts[b.hab] : false;
        if (b.mode === 'circle') b.a += ((want ? 1 : 0) - b.a) * Math.min(1, dt * 0.6);
        if (o) {
          // the orbit centre wanders a little so the birds never trace a perfect ring
          const cx = o.x + Math.sin(t * 0.05 + b.slot * 2) * 30, cy = o.y + Math.cos(t * 0.04 + b.slot) * 20;
          const tx = cx + Math.cos(b.ang) * b.rad, ty = cy + Math.sin(b.ang) * b.rad * 0.8;
          const talt = CRUISE + b.slot * 18 + Math.sin(t * 0.3 + b.ph) * 12;
          if (b.mode === 'return') {
            const u = ease(Math.min(1, b.t / RETURN));
            b.x = b.from.x + (tx - b.from.x) * u; b.y = b.from.y + (ty - b.from.y) * u; b.alt = b.from.alt + (talt - b.from.alt) * u;
            if (b.t >= RETURN) b.mode = 'circle';
          } else { b.x = tx; b.y = ty; b.alt = talt; }
        } else b.mode = 'gone';
        b.bank += (b.dir * 0.5 - b.bank) * Math.min(1, dt * 2);
      } else if (b.mode === 'dive') {
        const p = b.prey!.pts[0], f = b.from, u = Math.min(1, b.t / DIVE), k = u * u; // accelerating stoop
        b.a = Math.max(b.a, Math.min(1, b.t * 4));
        // swing out a little first, then straight down on the skink
        const sx = f.x + Math.cos(f.heading) * 40, sy = f.y + Math.sin(f.heading) * 40;
        const q = 1 - k;
        b.x = q * q * f.x + 2 * q * k * sx + k * k * p.x; b.y = q * q * f.y + 2 * q * k * sy + k * k * p.y;
        b.alt = f.alt * Math.pow(1 - u, 1.6) + 4;
        b.bank *= 1 - Math.min(1, dt * 4);
        if (u >= 1) { b.mode = 'grab'; b.t = 0; b.prey!.carried = true; }
      } else if (b.mode === 'grab') {
        b.alt = 4 + 10 * (b.t / GRAB);
        if (b.t >= GRAB) {
          b.mode = 'carry'; b.t = 0;
          // fly off away from the island's middle, toward the nearest sea
          const a = Math.atan2(b.y - 500, b.x - 800) + (this.rnd() - 0.5) * 0.8;
          b.vx = Math.cos(a); b.vy = Math.sin(a);
        }
      } else if (b.mode === 'carry') {
        const u = Math.min(1, b.t / CARRY), sp = 40 + 110 * u;
        b.x += b.vx * sp * dt; b.y += b.vy * sp * dt; b.alt = 14 + 200 * u * u;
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
  }

  /** Wing pose: span (1 = fully open), sweep back, and the flap stroke. */
  private pose(b: Bird, t: number) {
    if (b.mode === 'dive') { const u = Math.min(1, b.t / DIVE); return u > 0.82 ? { open: 1.05, sweep: -4, beat: Math.sin(t * 30) * 0.2 } : { open: 0.5, sweep: 9, beat: 0 }; }
    if (b.mode === 'grab') return { open: 1.05, sweep: -3, beat: Math.sin(b.t * 32) * 0.35 };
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

  /** Painted at bird scale k with the wings at this pose; origin at the bird, +x along its heading. */
  private silhouette(g: CanvasRenderingContext2D, b: Bird, t: number) {
    const { open, sweep, beat } = this.pose(b, t);
    const spanL = 19 * open * (1 - beat) * (1 + b.bank * 0.25), spanR = 19 * open * (1 - beat) * (1 - b.bank * 0.25);
    g.beginPath(); this.wing(g, 1, spanL, sweep); this.wing(g, -1, spanR, sweep); this.tail(g);
    g.moveTo(8, 0); g.ellipse(0, 0, 8, 3.2, 0, 0, 6.283); g.moveTo(10.4, 0); g.arc(7.6, 0, 2.8, 0, 6.283);
    return { spanL, spanR, sweep };
  }

  /** Soft ground shadows; drawn under trees and skinks. */
  drawShadows(g: CanvasRenderingContext2D, t: number, vis: (x: number, y: number) => boolean): void {
    for (const b of this.birds) {
      if (b.a < 0.02 || !vis(b.x, b.y)) continue;
      const k = this.scale(b), sx = b.x + b.alt * 0.1, sy = b.y + b.alt * 0.05;
      const a = b.a * 0.2 * Math.max(0.25, 1 - b.alt / 320);
      g.save(); g.translate(sx, sy); g.rotate(b.heading); g.scale(k * 0.9, k * 0.9);
      g.fillStyle = `rgba(25,35,22,${a})`; this.silhouette(g, b, t); g.fill();
      g.scale(1.12, 1.12); g.fillStyle = `rgba(25,35,22,${a * 0.4})`; g.fill();
      g.restore();
    }
  }

  private scale(b: Bird) { return 1.35 * (1 + b.alt / 700); }

  /** The birds themselves, and any skink they carry; drawn above everything on the ground. */
  draw(g: CanvasRenderingContext2D, t: number, px: number, vis: (x: number, y: number) => boolean): void {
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
}
