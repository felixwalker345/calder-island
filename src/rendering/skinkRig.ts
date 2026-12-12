/**
 * Procedural skink rig: a spine chain that follows the head, four stepping legs, a painted body,
 * eyes, tongue and behaviour poses. Appearance comes only from phenotype, life stage and age.
 */
import type { Organism } from '../simulation/types';
import { bodyLength } from '../organisms/lifecycle';
import { INK, css, hex, mix, type RGB } from './color';

const MORPH: Record<'green' | 'brown', Record<'light' | 'base' | 'dark' | 'stripe' | 'spot', RGB>> = {
  green: { light: hex('#B9DB82'), base: hex('#7DB356'), dark: hex('#4C8638'), stripe: hex('#2F5A26'), spot: hex('#DCEFAE') },
  brown: { light: hex('#D2A574'), base: hex('#A0714A'), dark: hex('#6B472C'), stripe: hex('#3F2A1A'), spot: hex('#E8C89C') },
};
type Pal = Record<'light' | 'base' | 'dark' | 'stripe' | 'spot', string>;
interface P { x: number; y: number }
interface Foot { x: number; y: number; fx: number; fy: number; tx: number; ty: number; t: number }
const LEGS: [number, number, number][] = [[2, 1, 1], [2, -1, 1], [5, 1, 0], [5, -1, 0]]; // spine index, side (+1 left), front
const N_TAIL = 13;

export class SkinkRig {
  readonly id: number;
  pts: P[] = [];
  segs: number[] = [];
  feet: Foot[] = [];
  body = 20; tail = 20; W = 5; hs = 1; R = 7;
  pal!: Pal;
  private palKey = '';
  look = 0; lookT = 0; blink = 2; tongue = 0; breath = Math.random() * 6; spread = 0; nib = 0; phase = 0; vel = 0;
  state: Organism['state'] = 'rest';
  male = false;
  /** 1 while alive; counts down to 0 after death. */
  fade = 1;
  dead = false;
  restT = 0;
  constructor(o: Organism, x: number, y: number) {
    this.id = o.id;
    this.sync(o);
    const dx = Math.cos(o.heading), dy = Math.sin(o.heading);
    this.pts = [{ x, y }]; let d = 0;
    for (const s of this.segs) { d += s; this.pts.push({ x: x - dx * d, y: y - dy * d }); }
    this.feet = [0, 1, 2, 3].map(i => { const p = this.idealFoot(i); return { x: p.x, y: p.y, fx: p.x, fy: p.y, tx: p.x, ty: p.y, t: 1 }; });
  }

  /** Update proportions and colours from the organism (cheap; only rebuilds when something changed). */
  sync(o: Organism): void {
    const ph = o.phenotype;
    const body = bodyLength(ph, o.ageDays, o.stage);
    if (Math.abs(body - this.body) > 0.25 || !this.segs.length) {
      this.body = body; this.tail = body * (ph.tail === 'long' ? 1.45 : 0.8);
      this.W = body * (ph.size === 'large' ? 0.25 : 0.235);
      this.R = body * 0.34;
      this.segs = [...Array(6).fill(body / 6), ...Array(N_TAIL).fill(this.tail / N_TAIL)];
    }
    this.hs = o.stage === 'hatchling' ? 1.38 - Math.min(1, o.ageDays / 48) * 0.2 : o.stage === 'juvenile' ? 1.12 : 1;
    this.male = o.sex === 'male';
    this.state = o.state;
    const key = `${ph.colour}|${o.stage}|${this.dead}`;
    if (key !== this.palKey) {
      this.palKey = key;
      const m = MORPH[ph.colour];
      const f = (c: RGB): RGB => {
        let r = c;
        if (o.stage === 'elder') r = mix(r, hex('#9C998A'), 0.32);
        if (o.stage === 'hatchling') r = mix(r, hex('#FFFBE6'), 0.14);
        if (this.dead) r = mix(r, hex('#8E8B80'), 0.6);
        return r;
      };
      this.pal = { light: css(f(m.light)), base: css(f(m.base)), dark: css(f(m.dark)), stripe: css(f(m.stripe)), spot: css(f(m.spot)) };
    }
  }

  private frame(i: number) {
    const a = this.pts[Math.max(0, i - 1)], b = this.pts[Math.min(this.pts.length - 1, i + 1)];
    let fx = a.x - b.x, fy = a.y - b.y; const l = Math.hypot(fx, fy) || 1; fx /= l; fy /= l;
    return { fx, fy, lx: fy, ly: -fx };
  }
  private idealFoot(i: number): P {
    const [k, side, front] = LEGS[i]; const p = this.pts[k], o = this.frame(k);
    const R2 = this.R * (1 + this.spread * 0.25), lat = this.W * 0.7 + R2 * 0.78, fw = R2 * (front ? 0.45 : -0.08);
    return { x: p.x + o.lx * side * lat + o.fx * fw, y: p.y + o.ly * side * lat + o.fy * fw };
  }

  /** Advance the rig toward the organism's (interpolated) position. dt and anim in real seconds; anim is 0 while paused. */
  update(x: number, y: number, dt: number, anim: number): void {
    const h = this.pts[0];
    const mx = x - h.x, my = y - h.y, d = Math.hypot(mx, my);
    this.vel += ((dt > 0 ? d / dt : 0) - this.vel) * Math.min(1, dt * 8);
    const moving = Math.min(1, this.vel / 22);
    this.phase += d / (this.body * 0.3);
    // head sways side to side as lizards do when they walk
    let hx = x, hy = y;
    if (d > 0.001) {
      const lx = -my / d, ly = mx / d, sway = Math.sin(this.phase) * this.W * 0.35 * moving;
      hx += lx * sway; hy += ly * sway;
    }
    h.x = hx; h.y = hy;
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1], b = this.pts[i]; const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      b.x = a.x + (dx / l) * this.segs[i - 1]; b.y = a.y + (dy / l) * this.segs[i - 1];
    }
    // micro-animations (frozen while paused)
    if (anim > 0 && !this.dead) {
      this.blink -= anim; if (this.blink < -0.13) this.blink = 1.8 + Math.random() * 3.2;
      if (this.tongue > 0) { this.tongue += anim / 0.4; if (this.tongue >= 1) this.tongue = 0; }
      else if (Math.random() < anim * (this.state === 'rest' || this.state === 'eat' || this.state === 'seekFood' ? 0.5 : 0.08)) this.tongue = 0.001;
      if (Math.random() < anim * 0.7) this.lookT = this.state === 'rest' || this.state === 'bask' ? (Math.random() - 0.5) * 1.1 : 0;
      this.look += (this.lookT - this.look) * Math.min(1, anim * 5);
      this.breath += anim * (moving > 0.3 ? 6 : 2.6);
      this.restT = this.state === 'rest' && moving < 0.1 ? this.restT + anim : 0;
    }
    const wantSpread = this.state === 'bask' ? 1 : this.state === 'nest' ? 0.6 : this.state === 'rest' ? 0.25 : 0;
    this.spread += (wantSpread - this.spread) * Math.min(1, dt * 2);
    this.nib = this.state === 'eat' && anim > 0 ? Math.max(0, Math.sin(performance.now() / 1000 * 13 + this.id)) ** 3 : this.nib * 0.9;
    // feet: diagonal pairs (0 with 3, 1 with 2)
    const stepDur = Math.max(0.035, Math.min(0.17, 0.17 * 22 / Math.max(this.vel, 22)));
    const hd = d > 0.001 ? { x: mx / d, y: my / d } : { x: 0, y: 0 };
    for (let i = 0; i < 4; i++) {
      const f = this.feet[i];
      if (f.t < 1) { f.t = Math.min(1, f.t + dt / stepDur); const e = f.t * f.t * (3 - 2 * f.t); f.x = f.fx + (f.tx - f.fx) * e; f.y = f.fy + (f.ty - f.fy) * e; continue; }
      const p = this.idealFoot(i); const dist = Math.hypot(p.x - f.x, p.y - f.y);
      const others = [[1, 2], [0, 3], [0, 3], [1, 2]][i];
      if (dist > this.R * 0.55 && !others.some(j => this.feet[j].t < 1)) {
        const ov = moving * this.R * 0.42;
        const partner = 3 - i;
        for (const j of [i, partner]) {
          const q = this.feet[j]; if (q.t < 1) continue; const pp = this.idealFoot(j);
          q.fx = q.x; q.fy = q.y; q.tx = pp.x + hd.x * ov; q.ty = pp.y + hd.y * ov; q.t = 0;
        }
      }
    }
  }

  get centre(): P { return this.pts[4]; }

  /** Hit radius test in world units. */
  hits(x: number, y: number, slack: number): boolean {
    for (let i = 0; i < 12; i += 2) { const p = this.pts[i]; if (Math.hypot(p.x - x, p.y - y) < this.W + slack) return true; }
    return false;
  }

  draw(g: CanvasRenderingContext2D, t: number, px: number, selected: boolean): void {
    const W = this.W * (1 + this.spread * 0.1), hs = this.hs, N = this.pts.length;
    const lw = Math.max(0.25, Math.min(1.25 / px, W * 0.24));
    const still = this.dead ? 0 : 1 - Math.min(1, this.vel / 22);
    const P = this.pts.map((p, i) => {
      if (i < 7) return p;
      const u = (i - 6) / N_TAIL, o = this.frame(i), a = Math.sin(t * 1.6 + i * 0.45 + this.id) * u * u * W * 0.9 * still * (this.state === 'court' ? 2 : 1);
      return { x: p.x + o.lx * a, y: p.y + o.ly * a };
    });
    const L = (i: number) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(N - 1, i + 1)]; let fx = a.x - b.x, fy = a.y - b.y; const l = Math.hypot(fx, fy) || 1; return [fx / l, fy / l]; };
    const [bfx, bfy] = L(0);
    const bob = this.state === 'court' && !this.dead ? Math.sin(t * 11 + this.id) * 0.25 : 0;
    const ha = Math.atan2(bfy, bfx) + this.look + bob, hx = Math.cos(ha), hy = Math.sin(ha);
    const nb = this.nib * W * 0.35; const h0 = { x: P[0].x + hx * nb, y: P[0].y + hy * nb };
    const br = this.dead ? 1 : 1 + 0.035 * Math.sin(this.breath);
    const prof = [0.86 * hs, 0.6 * hs * (hs > 1 ? 1.02 : 1), 0.92 * br, 1 * br, 0.98 * br, 0.86, 0.64];
    type S = { x: number; y: number; w: number; f: number[] };
    const spine: S[] = [
      { x: h0.x + hx * W * 1.3 * hs, y: h0.y + hy * W * 1.3 * hs, w: 0, f: [hx, hy] },
      { x: h0.x + hx * W * 0.82 * hs, y: h0.y + hy * W * 0.82 * hs, w: 0.6 * hs, f: [hx, hy] },
      { x: h0.x, y: h0.y, w: prof[0], f: [hx, hy] },
    ];
    for (let i = 1; i < N; i++) spine.push({ x: P[i].x, y: P[i].y, w: i < 7 ? prof[i] : 0.62 * Math.pow(1 - (i - 6) / N_TAIL, 1.25) + 0.04, f: L(i) });
    const left: number[][] = [], right: number[][] = [];
    for (const p of spine) { const w = p.w * W, lx = p.f[1], ly = -p.f[0]; left.push([p.x + lx * w, p.y + ly * w]); right.push([p.x - lx * w, p.y - ly * w]); }
    const last = spine[spine.length - 1];
    const ring = [[spine[0].x, spine[0].y], ...left.slice(1), [last.x - last.f[0] * W * 0.12, last.y - last.f[1] * W * 0.12], ...right.slice(1).reverse()];
    const body = new Path2D(); const n = ring.length;
    for (let i = 0; i <= n; i++) { const a = ring[i % n], b = ring[(i + 1) % n], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (i) body.quadraticCurveTo(a[0], a[1], mx, my); else body.moveTo(mx, my); }
    body.closePath();
    const mid = P[3];
    g.save();
    if (this.fade < 1) g.globalAlpha = Math.max(0, this.fade);
    if (selected) {
      g.save(); g.fillStyle = 'rgba(47,127,134,.16)'; g.strokeStyle = 'rgba(47,127,134,.95)'; g.lineWidth = 2 / px;
      g.beginPath(); g.ellipse(mid.x, mid.y + W * 0.3, this.body * 0.95 + this.tail * 0.2, this.body * 0.62 + this.tail * 0.12, 0, 0, 6.283); g.fill();
      g.setLineDash([6 / px, 4 / px]); g.lineDashOffset = -t * 8 / px; g.stroke(); g.restore();
    }
    g.save(); g.translate(W * 0.35, W * 0.5); g.fillStyle = 'rgba(25,35,22,.24)'; g.fill(body); g.restore();
    // legs
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 0; i < 4; i++) {
      const [k, side] = LEGS[i]; const p = P[k], q = spine[k + 2]; const lx = q.f[1] * side, ly = -q.f[0] * side;
      const ax = p.x + lx * W * 0.6, ay = p.y + ly * W * 0.6, f = this.feet[i];
      const kx = (ax + f.x) / 2 + lx * this.R * 0.22, ky = (ay + f.y) / 2 + ly * this.R * 0.22;
      const lift = f.t < 1 ? Math.sin(f.t * Math.PI) : 0; const lw2 = W * 0.42 * (1 + lift * 0.15);
      g.strokeStyle = INK; g.lineWidth = lw2 + lw * 2; g.beginPath(); g.moveTo(ax, ay); g.lineTo(kx, ky); g.lineTo(f.x, f.y); g.stroke();
      g.strokeStyle = this.pal.dark; g.lineWidth = lw2; g.stroke();
      g.strokeStyle = this.pal.base; g.lineWidth = lw2 * 0.45; g.beginPath(); g.moveTo(ax, ay); g.lineTo(kx - lx * 0.3, ky - ly * 0.3); g.stroke();
      const da = Math.atan2(f.y - ky, f.x - kx); g.strokeStyle = INK; g.lineWidth = Math.max(lw * 0.9, W * 0.1); g.beginPath();
      for (let k2 = -1.5; k2 <= 1.5; k2++) { const a = da + k2 * 0.42, tl = W * 0.42; g.moveTo(f.x, f.y); g.lineTo(f.x + Math.cos(a) * tl, f.y + Math.sin(a) * tl); }
      g.stroke();
    }
    // body: dark base, lit body offset toward the sun, highlight, stripes, spots
    g.save(); g.clip(body);
    g.fillStyle = this.pal.dark; g.fillRect(mid.x - 90, mid.y - 90, 180, 180);
    g.save(); g.translate(-W * 0.22, -W * 0.28); g.fillStyle = this.pal.base; g.fill(body); g.restore();
    g.lineCap = 'round'; g.strokeStyle = this.pal.light; g.globalAlpha *= 0.6; g.lineWidth = W * 0.55; g.beginPath();
    for (let i = 2; i < 13; i++) { const p = spine[i]; if (i === 2) g.moveTo(p.x - W * 0.25, p.y - W * 0.3); else g.lineTo(p.x - W * 0.25, p.y - W * 0.3); }
    g.stroke(); g.globalAlpha /= 0.6;
    g.strokeStyle = this.pal.stripe; const ga = g.globalAlpha; g.globalAlpha = ga * 0.85; g.lineWidth = W * 0.2;
    for (const sd of [1, -1]) { g.beginPath(); for (let i = 3; i < 15; i++) { const p = spine[i], w = p.w * W * 0.46 * sd; const x = p.x + p.f[1] * w, y = p.y - p.f[0] * w; if (i === 3) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); }
    g.globalAlpha = ga; g.fillStyle = this.pal.spot;
    for (let i = 4; i < 13; i++) { const p = spine[i]; g.beginPath(); g.arc(p.x, p.y, W * 0.11 * (1 - (i - 4) / 14), 0, 6.283); g.fill(); }
    g.fillStyle = this.pal.light; g.globalAlpha = ga * 0.55; g.beginPath(); g.ellipse(spine[1].x - W * 0.15, spine[1].y - W * 0.2, W * 0.45 * hs, W * 0.32 * hs, ha, 0, 6.283); g.fill(); g.globalAlpha = ga;
    if (this.palKey.includes('|elder|')) { g.fillStyle = 'rgba(230,228,215,.8)'; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(spine[1].x + Math.cos(i * 1.7) * W * 0.4, spine[1].y + Math.sin(i * 2.3) * W * 0.3, W * 0.07, 0, 6.283); g.fill(); } }
    g.restore();
    g.strokeStyle = INK; g.lineWidth = lw; g.stroke(body);
    // courting males flush orange at the throat
    if (this.male && this.state === 'court' && !this.dead) {
      g.fillStyle = 'rgba(233,120,60,.85)';
      for (const sd of [1, -1]) { const p = spine[2]; g.beginPath(); g.ellipse(p.x - hx * W * 0.2 + hy * W * 0.62 * sd, p.y - hy * W * 0.2 - hx * W * 0.62 * sd, W * 0.28, W * 0.18, ha, 0, 6.283); g.fill(); }
    }
    // eyes
    const er = W * 0.21 * hs * (hs > 1.2 ? 1.12 : 1), eo = W * 0.62 * hs; const ex = spine[2].x + hx * W * 0.1, ey = spine[2].y + hy * W * 0.1;
    const shut = this.dead || this.blink < 0 || (this.state === 'bask' && Math.sin(t * 0.5 + this.id) > -0.2) || this.restT > 1.2;
    for (const sd of [1, -1]) {
      const x = ex + hy * eo * sd, y = ey - hx * eo * sd;
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, er, 0, 6.283); g.fill();
      if (shut) { g.fillStyle = this.pal.base; g.beginPath(); g.arc(x, y, er * 0.92, 0, 6.283); g.fill(); g.strokeStyle = INK; g.lineWidth = lw * 0.9; g.beginPath(); g.moveTo(x - hx * er, y - hy * er); g.lineTo(x + hx * er, y + hy * er); g.stroke(); }
      else { g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(x - er * 0.32, y - er * 0.36, er * 0.36, 0, 6.283); g.fill(); }
    }
    g.fillStyle = INK;
    for (const sd of [1, -1]) { const p = spine[1]; g.beginPath(); g.arc(p.x + hx * W * 0.3 + hy * W * 0.2 * sd, p.y + hy * W * 0.3 - hx * W * 0.2 * sd, Math.max(W * 0.05, lw * 0.5), 0, 6.283); g.fill(); }
    if (this.tongue > 0 && !this.dead) {
      const l = W * 1.7 * Math.sin(Math.PI * this.tongue), sx = spine[0].x, sy = spine[0].y, ex2 = sx + hx * l, ey2 = sy + hy * l;
      g.strokeStyle = '#D9485F'; g.lineWidth = Math.max(W * 0.11, lw); g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex2, ey2);
      for (const sd of [1, -1]) { const a = ha + sd * 0.5; g.moveTo(ex2, ey2); g.lineTo(ex2 + Math.cos(a) * W * 0.32, ey2 + Math.sin(a) * W * 0.32); }
      g.stroke();
    }
    g.restore();
  }
}

/** A single egg, speckled, wobbling as it nears hatching. */
export function drawEgg(g: CanvasRenderingContext2D, o: Organism, t: number, incubation: number): void {
  const near = o.ageDays > incubation - 2;
  const wob = near && Math.sin(t * 0.9 + o.id) > 0.6 ? Math.sin(t * 22 + o.id) * 0.3 : 0;
  const s = o.phenotype.size === 'large' ? 1.1 : 1;
  g.save(); g.translate(o.pos.x, o.pos.y); g.rotate(wob + (o.id % 5) * 0.5);
  g.fillStyle = 'rgba(30,25,15,.22)'; g.beginPath(); g.ellipse(1.2, 1.4, 3.3 * s, 4.2 * s, 0, 0, 6.283); g.fill();
  g.fillStyle = '#F3E9D2'; g.strokeStyle = INK; g.lineWidth = 0.7; g.beginPath(); g.ellipse(0, 0, 2.9 * s, 3.9 * s, 0, 0, 6.283); g.fill(); g.stroke();
  g.fillStyle = '#FFFDF5'; g.beginPath(); g.ellipse(-0.9, -1.3, 0.9, 1.3, -0.3, 0, 6.283); g.fill();
  g.fillStyle = '#B89C76'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(Math.cos(k * 2.4 + o.id) * 1.5, Math.sin(k * 1.9 + o.id) * 2.1, 0.42, 0, 6.283); g.fill(); }
  g.restore();
}
