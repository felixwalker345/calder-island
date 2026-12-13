/**
 * The campaign cyclone, painted on the island: a storm brewing out at sea while the warning runs,
 * then a squall front of wind, spray and flying leaves that sweeps the island from east to west.
 * Skinks the cyclone killed are tossed away as the front reaches them; survivors are ringed afterwards,
 * and flood puddles and storm litter stay on the ground for a while.
 *
 * Purely visual and driven by real seconds, so it plays the same at every game speed.
 * It never touches the simulation; the renderer tells it when the cyclone strikes.
 */
import { HAB, type Island } from '../world/island';
import { INK, mulberry } from './color';

/** Seconds after the strike. */
const FRONT_START = 0.7, FRONT_TIME = 3.2;
const FRONT_X0 = 1580, FRONT_X1 = 20;
const DARK_IN = 0.6, DARK_OUT0 = 4.4, DARK_OUT1 = 6.5;
const SURVIVOR_RING0 = 4.6, SURVIVOR_RING1 = 18;
const BANNER0 = 4.8, BANNER1 = 15;
const LITTER_FADE0 = 30, LITTER_FADE1 = 60;
const LIGHTNING = [0.35, 1.9, 2.6];
/** How long a swept skink takes to be carried off. */
export const SWEEP_SECONDS = 1.7;

interface Leaf { x: number; y: number; vx: number; vy: number; life: number; rot: number; spin: number; c: string; s: number }
interface Streak { u: number; v: number; l: number }

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class StormFx {
  /** 0..1 through the warning period while a cyclone is on its way; 0 otherwise. */
  brewing = 0;
  /** Eases to 1 while a cyclone is on its way, so the storm fades in and out rather than popping. */
  private brewEase = 0;
  private t0 = -1;
  private before = 0; private survivors = 0;
  /** Ids of the skinks that lived through it, ringed afterwards. */
  readonly survivorIds = new Set<number>();
  private leaves: Leaf[] = [];
  private streaks: Streak[] = [];
  private litter: HTMLCanvasElement | null = null;
  private blob: HTMLCanvasElement | null = null;
  private lastFront = FRONT_X0;

  constructor(private readonly isl: Island) {
    const r = mulberry(23);
    for (let i = 0; i < 220; i++) this.streaks.push({ u: r(), v: r(), l: 0.6 + r() * 0.8 });
  }

  /** Clears everything (a new run). */
  reset(): void { this.t0 = -1; this.brewing = 0; this.brewEase = 0; this.leaves.length = 0; this.survivorIds.clear(); this.litter = null; }

  /** The cyclone hits now. */
  strike(t: number, before: number, survivors: number, survivorIds: Iterable<number>): void {
    this.t0 = t; this.before = before; this.survivors = survivors; this.lastFront = FRONT_X0;
    this.survivorIds.clear(); for (const id of survivorIds) this.survivorIds.add(id);
    this.litter = this.bakeLitter();
  }

  /** Seconds since the strike, or -1 when no cyclone has struck this run. */
  since(t: number): number { return this.t0 < 0 ? -1 : t - this.t0; }
  /** True while anything of the storm is still on screen. */
  active(t: number): boolean { const s = this.since(t); return this.brewing > 0 || this.brewEase > 0.01 || (s >= 0 && s < LITTER_FADE1); }
  /** Real time at which the front reaches world x. */
  frontReaches(x: number): number {
    const k = Math.max(0, Math.min(1, (FRONT_X0 - x) / (FRONT_X0 - FRONT_X1)));
    return this.t0 + FRONT_START + k * FRONT_TIME;
  }
  /** Linear, so frontReaches() matches what is drawn. */
  private frontX(s: number) { return FRONT_X0 - (FRONT_X0 - FRONT_X1) * Math.max(0, Math.min(1, (s - FRONT_START) / FRONT_TIME)); }
  /** 0..1 storm darkness. */
  private dark(s: number) { return s < 0 ? 0 : smooth(0, DARK_IN, s) * (1 - smooth(DARK_OUT0, DARK_OUT1, s)); }
  /** Extra westward wind for grass and trees (0 when calm). */
  gust(t: number): number {
    const s = this.since(t);
    return Math.max(this.brewEase * 0.35 * this.brewing, s < 0 ? 0 : 1.6 * this.dark(s));
  }
  /** Extra rain strength (0..1) on top of the weather's own. */
  rain(t: number): number { const s = this.since(t); return Math.max(this.brewEase * 0.35 * this.brewing, s < 0 ? 0 : this.dark(s)); }

  // ------------------------------------------------------------ world-space layers

  /** Flood puddles and storm litter, under trees and skinks. Revealed behind the front, then fades. */
  drawGround(g: CanvasRenderingContext2D, t: number): void {
    const s = this.since(t); if (s < 0 || !this.litter || s > LITTER_FADE1) return;
    const a = 1 - smooth(LITTER_FADE0, LITTER_FADE1, s); if (a <= 0.01) return;
    const fx = this.frontX(s) + 30, W = this.isl.width, H = this.isl.height, c = this.litter, k = c.width / W;
    const x0 = Math.max(0, Math.min(W, fx));
    if (x0 >= W) return;
    g.save(); g.globalAlpha = a; g.imageSmoothingEnabled = true;
    g.drawImage(c, x0 * k, 0, (W - x0) * k, c.height, x0, 0, W - x0, H);
    g.restore();
  }

  /** The brewing cyclone at sea, the squall front and flying leaves, over trees and skinks. */
  drawAir(g: CanvasRenderingContext2D, t: number, dt: number, view: { x0: number; x1: number; y0: number; y1: number }): void {
    this.brewEase += ((this.since(t) >= 0 && this.since(t) < DARK_OUT0 ? 0 : this.brewing > 0 ? 1 : 0) - this.brewEase) * Math.min(1, dt * 0.8);
    const s = this.since(t);
    // storm light, under the front so the spray stays bright
    const d = Math.max(s >= 0 ? this.dark(s) : 0, this.brewEase * (0.1 + 0.4 * this.brewing));
    if (d > 0.004) { g.fillStyle = `rgba(34,44,58,${0.42 * d})`; g.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0); }
    if (s >= 0 && s < DARK_OUT1) {
      const fx = this.frontX(s), front = s > FRONT_START - 0.3 && s < FRONT_START + FRONT_TIME + 0.4;
      if (front) this.drawFront(g, t, fx, view);
      // leaves torn off as the front passes, blown west
      if (front && dt > 0) {
        const n = Math.min(12, Math.round((this.lastFront - fx) * 0.35) + 2);
        for (let i = 0; i < n; i++) {
          const y = view.y0 + Math.random() * (view.y1 - view.y0);
          this.leaves.push({ x: fx + Math.random() * 60, y, vx: -160 - Math.random() * 140, vy: -20 + Math.random() * 50, life: 1.4 + Math.random(), rot: Math.random() * 6, spin: (Math.random() - 0.5) * 14,
            c: ['92,140,58', '126,170,80', '150,112,64', '176,150,84'][(Math.random() * 4) | 0], s: 2.2 + Math.random() * 2.4 });
        }
      }
      this.lastFront = fx;
    }
    this.drawLeaves(g, dt);
  }

  /** A soft ring round each survivor once the storm has passed. */
  drawSurvivor(g: CanvasRenderingContext2D, t: number, x: number, y: number, r: number): void {
    const s = this.since(t); if (s < SURVIVOR_RING0 || s > SURVIVOR_RING1) return;
    const a = smooth(SURVIVOR_RING0, SURVIVOR_RING0 + 0.8, s) * (1 - smooth(SURVIVOR_RING1 - 3, SURVIVOR_RING1, s));
    const p = 1 + 0.12 * Math.sin(t * 3.4);
    g.save();
    g.globalAlpha = a * 0.35; g.fillStyle = '#F4D35E'; g.beginPath(); g.ellipse(x, y + 2, r * 1.9 * p, r * 1.2 * p, 0, 0, 6.283); g.fill();
    g.globalAlpha = a * 0.95; g.strokeStyle = '#FBF6EA'; g.lineWidth = 2.6; g.beginPath(); g.ellipse(x, y + 2, r * 1.9 * p, r * 1.2 * p, 0, 0, 6.283); g.stroke();
    g.strokeStyle = INK; g.lineWidth = 0.8; g.globalAlpha = a * 0.6; g.stroke();
    g.restore();
  }
  ringsShowing(t: number): boolean { const s = this.since(t); return s >= SURVIVOR_RING0 && s <= SURVIVOR_RING1 && this.survivorIds.size > 0; }

  // ------------------------------------------------------------ screen-space layer

  /** Lightning and the aftermath banner. Call in screen space (CSS pixels). */
  drawScreen(g: CanvasRenderingContext2D, t: number, cw: number, ch: number, top: number, left: number): void {
    if (this.brewEase > 0.01) this.drawCyclone(g, t, this.brewEase, cw, ch, top);
    const s = this.since(t); if (s < 0) return;
    let flash = 0; for (const l of LIGHTNING) { const k = s - l; if (k > 0 && k < 0.22) flash = Math.max(flash, (1 - k / 0.22) * (k < 0.05 ? 1 : 0.6)); }
    if (flash > 0) { g.fillStyle = `rgba(240,244,255,${0.55 * flash})`; g.fillRect(0, 0, cw, ch); }
    if (s > BANNER0 && s < BANNER1) this.drawBanner(g, s, cw, ch, top, left);
  }

  private drawBanner(g: CanvasRenderingContext2D, s: number, cw: number, ch: number, top: number, left: number): void {
    const a = smooth(BANNER0, BANNER0 + 0.6, s) * (1 - smooth(BANNER1 - 1, BANNER1, s));
    const room = cw - left, sc = Math.max(0.62, Math.min(1, room / 560));
    const cx = left + room / 2, y = Math.max(top + 18, ch * 0.24) + (1 - a) * -10;
    const head = `${this.survivors} of ${this.before} skinks survived`;
    g.save(); g.globalAlpha = a;
    g.font = `italic 600 ${Math.round(26 * sc)}px Fraunces, Georgia, serif`;
    const sub = 'Chosen by chance, not by their traits. Ringed on the island.';
    const hw = g.measureText(head).width; g.font = `600 ${Math.round(13 * sc)}px "Nunito Sans", system-ui, sans-serif`;
    const w = Math.min(room - 16, Math.max(hw, g.measureText(sub).width) + 48 * sc), h = 92 * sc;
    g.fillStyle = 'rgba(251,246,234,.94)'; g.strokeStyle = INK; g.lineWidth = 1.5;
    g.beginPath(); g.roundRect(cx - w / 2, y, w, h, 12 * sc); g.fill(); g.stroke();
    g.textAlign = 'center'; g.fillStyle = '#7A3B2E';
    g.font = `800 ${Math.round(11 * sc)}px "Nunito Sans", system-ui, sans-serif`; g.fillText('THE CYCLONE HAS PASSED', cx, y + 22 * sc);
    g.fillStyle = INK; g.font = `italic 600 ${Math.round(26 * sc)}px Fraunces, Georgia, serif`; g.fillText(head, cx, y + 52 * sc);
    g.fillStyle = '#5C4F42'; g.font = `600 ${Math.round(13 * sc)}px "Nunito Sans", system-ui, sans-serif`; g.fillText(sub, cx, y + 74 * sc);
    g.restore();
  }

  // ------------------------------------------------------------ pieces

  private sprite(): HTMLCanvasElement {
    if (this.blob) return this.blob;
    const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(48, 44, 4, 48, 48, 48);
    gr.addColorStop(0, 'rgba(236,238,236,1)'); gr.addColorStop(0.55, 'rgba(200,206,210,.85)'); gr.addColorStop(1, 'rgba(150,160,170,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 96, 96);
    return (this.blob = c);
  }

  /**
   * A gouache spiral of cloud out at sea, edging in from the right of the screen and growing as the
   * strike approaches. Drawn in screen space so it shows whatever the camera and layout.
   */
  private drawCyclone(g: CanvasRenderingContext2D, t: number, k: number, cw: number, ch: number, top: number): void {
    const p = Math.min(1, this.brewing), R = Math.min(cw, ch) * (0.26 + 0.16 * p);
    const cx = cw + R * (0.75 - 0.6 * p), cy = top + Math.max(R * 0.6, ch * 0.3), spin = -t * 0.3, sp = this.sprite();
    g.save(); g.globalAlpha = 0.55 * k;
    // shadow on the sea
    g.fillStyle = 'rgba(20,40,52,.25)'; g.beginPath(); g.ellipse(cx + 24, cy + 30, R * 1.05, R * 0.9, 0, 0, 6.283); g.fill();
    g.globalAlpha = 0.9 * k;
    for (let arm = 0; arm < 4; arm++) {
      for (let i = 0; i < 14; i++) {
        const f = i / 13, ang = spin + arm * (Math.PI / 2) + f * 3.6, rad = R * (0.18 + f * 0.85), size = R * (0.5 - f * 0.28);
        const x = cx + Math.cos(ang) * rad, y = cy + Math.sin(ang) * rad * 0.86;
        g.drawImage(sp, x - size, y - size, size * 2, size * 2);
      }
    }
    // the calm, dark eye
    g.fillStyle = 'rgba(60,78,92,.55)'; g.beginPath(); g.arc(cx, cy, R * 0.11, 0, 6.283); g.fill();
    g.restore();
  }

  private drawFront(g: CanvasRenderingContext2D, t: number, fx: number, v: { y0: number; y1: number }): void {
    const y0 = v.y0, y1 = v.y1, h = y1 - y0;
    // the wash: spray at the front, a grey-green squall behind it
    const gr = g.createLinearGradient(fx - 50, 0, fx + 620, 0);
    gr.addColorStop(0, 'rgba(232,240,238,0)'); gr.addColorStop(0.06, 'rgba(232,240,238,.62)'); gr.addColorStop(0.12, 'rgba(200,218,216,.32)');
    gr.addColorStop(0.3, 'rgba(120,150,150,.16)'); gr.addColorStop(1, 'rgba(70,95,105,0)');
    g.fillStyle = gr; g.fillRect(fx - 50, y0, 670, h);
    // driving rain streaks, thick near the front
    g.strokeStyle = 'rgba(240,246,247,.75)'; g.lineWidth = 1.6; g.lineCap = 'round'; g.beginPath();
    for (const st of this.streaks) {
      const x = fx + st.u * st.u * 420 - ((t * 900 * st.l) % 80), y = y0 + ((st.v * h + t * 260 * st.l) % h), L = 16 * st.l;
      g.moveTo(x, y); g.lineTo(x - L, y + L * 0.35);
    }
    g.stroke();
    // a wobbling crest of foam and spray along the front
    for (const [off, w, col] of [[-6, 7, 'rgba(250,250,244,.55)'], [0, 3.4, 'rgba(252,252,246,.95)'], [12, 1.4, 'rgba(58,46,37,.4)']] as [number, number, string][]) {
      g.strokeStyle = col; g.lineWidth = w; g.beginPath();
      for (let y = y0; y <= y1; y += 14) {
        const x = fx + off + Math.sin(y * 0.03 + t * 6) * 9 + Math.sin(y * 0.011 - t * 2) * 16;
        if (y === y0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
  }

  private drawLeaves(g: CanvasRenderingContext2D, dt: number): void {
    let n = 0;
    for (let i = 0; i < this.leaves.length; i++) {
      const l = this.leaves[i]; l.life -= dt; if (l.life <= 0) continue; this.leaves[n++] = l;
      l.x += l.vx * dt; l.y += l.vy * dt; l.vy += Math.sin(l.rot * 2) * 60 * dt; l.rot += l.spin * dt;
      g.fillStyle = `rgba(${l.c},${Math.min(1, l.life)})`;
      g.beginPath(); g.ellipse(l.x, l.y, l.s, l.s * 0.45, l.rot, 0, 6.283); g.fill();
    }
    this.leaves.length = n;
  }

  /** Flood puddles in the low ground and torn twigs and leaves everywhere, baked once per cyclone. */
  private bakeLitter(): HTMLCanvasElement {
    const isl = this.isl, S = 0.5, c = document.createElement('canvas');
    c.width = Math.round(isl.width * S); c.height = Math.round(isl.height * S);
    const g = c.getContext('2d')!; g.scale(S, S); const r = mulberry(91);
    const land = (x: number, y: number) => isl.coastS_at(x, y) < 0.95 && !isl.inPond(x, y, 4);
    // puddles: standing floodwater in the wetlands and grassland
    for (let n = 0, made = 0; n < 3000 && made < 46; n++) {
      const x = 180 + r() * 1240, y = 140 + r() * 720; if (!land(x, y)) continue;
      const h = isl.habitatCodeAt(x, y), want = h === HAB.wetland ? 0.9 : h === HAB.grassland ? 0.45 : 0.08; if (r() > want) continue;
      made++;
      const rx = 10 + r() * 26, ry = rx * (0.35 + r() * 0.2);
      g.fillStyle = 'rgba(150,186,196,.62)'; g.beginPath(); g.ellipse(x, y, rx, ry, r() * 0.4 - 0.2, 0, 6.283); g.fill();
      g.strokeStyle = 'rgba(80,96,92,.45)'; g.lineWidth = 1.2; g.stroke();
      g.strokeStyle = 'rgba(245,250,250,.7)'; g.lineWidth = 1.4; g.beginPath(); g.ellipse(x - rx * 0.2, y - ry * 0.25, rx * 0.45, ry * 0.3, 0, 3.6, 5.2); g.stroke();
    }
    // twigs and torn leaves, combed westward by the wind
    for (let n = 0, made = 0; n < 4000 && made < 170; n++) {
      const x = 170 + r() * 1260, y = 130 + r() * 740; if (!land(x, y)) continue; made++;
      if (r() < 0.35) {
        const L = 7 + r() * 12, a = Math.PI + (r() - 0.5) * 0.9;
        g.strokeStyle = 'rgba(96,70,46,.85)'; g.lineWidth = 1.3 + r(); g.lineCap = 'round'; g.beginPath();
        g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L * 0.5);
        g.moveTo(x + Math.cos(a) * L * 0.5, y + Math.sin(a) * L * 0.25); g.lineTo(x + Math.cos(a + 0.7) * L * 0.8, y + Math.sin(a + 0.7) * L * 0.4); g.stroke();
      } else {
        g.fillStyle = ['rgba(92,140,58,.8)', 'rgba(150,112,64,.8)', 'rgba(126,170,80,.75)'][(r() * 3) | 0];
        g.beginPath(); g.ellipse(x, y, 2.6 + r() * 1.8, 1.2 + r() * 0.6, r() * 6, 0, 6.283); g.fill();
      }
    }
    return c;
  }
}
