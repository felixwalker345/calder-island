/** Paints Calder Island once into a large offscreen canvas: gouache-style ground, coast, stream, ponds, rocks and details. */
import { clamp, smoothstep } from '../core/rng';
import { fbm, vnoise } from '../core/noise';
import { CX, CY, HAB, RX, RY, type Island } from '../world/island';
import { INK, css, hex, mix, mulberry, type RGB } from './color';

const HC: Record<number, RGB> = { 1: hex('#ECD6A3'), 2: hex('#97BA5E'), 3: hex('#5A8443'), 4: hex('#AFA68A'), 5: hex('#78A07A') };
const SEA: [number, RGB][] = [[0, hex('#93DACB')], [0.035, hex('#6CC7C0')], [0.11, hex('#2F8FA3')], [0.28, hex('#1F5E7A')], [0.55, hex('#17475E')]];
export const DEEP_SEA = '#17475E';
function seaCol(d: number): RGB {
  for (let i = 1; i < SEA.length; i++) if (d < SEA[i][0]) return mix(SEA[i - 1][1], SEA[i][1], (d - SEA[i - 1][0]) / (SEA[i][0] - SEA[i - 1][0]));
  return SEA[SEA.length - 1][1];
}

function habColour(h: number, x: number, y: number): RGB {
  let c = HC[h] ?? HC[2];
  if (h === HAB.grassland) { const m = fbm(x / 90, y / 90); c = mix(c, hex('#C0CC74'), smoothstep(0.55, 0.75, m) * 0.65); c = mix(c, hex('#6F9845'), smoothstep(0.45, 0.25, m) * 0.5); }
  if (h === HAB.woodland) c = mix(c, hex('#6E7438'), smoothstep(0.58, 0.75, fbm(x / 30, y / 30)) * 0.4);
  if (h === HAB.uplands) { c = mix(c, hex('#D3CBB6'), smoothstep(0.52, 0.7, fbm(x / 45, y / 45)) * 0.6); c = mix(c, hex('#A3AE78'), smoothstep(0.62, 0.8, fbm(x / 70 + 9, y / 70)) * 0.5); }
  if (h === HAB.wetland) { c = mix(c, hex('#8C7B56'), smoothstep(0.55, 0.72, fbm(x / 50, y / 50)) * 0.55); c = mix(c, hex('#5F9A8E'), smoothstep(0.6, 0.75, fbm(x / 35 + 3, y / 35)) * 0.5); }
  return c;
}

function paintBase(isl: Island): HTMLCanvasElement {
  const { gridW: GW, gridH: GH, cell } = isl;
  const c = document.createElement('canvas'); c.width = GW; c.height = GH;
  const g = c.getContext('2d')!; const im = g.createImageData(GW, GH), D = im.data;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i, x = (i + 0.5) * cell, y = (j + 0.5) * cell, s = isl.coastS[k];
    let r: number, gg: number, b: number;
    if (s >= 1) {
      const d = s - 1; let col = seaCol(d + (fbm(x / 70, y / 70) - 0.5) * 0.05);
      if (d > 0.03 && d < 0.075) col = mix(col, hex('#A8E3D5'), 0.28 * smoothstep(0.03, 0.05, d) * (1 - smoothstep(0.055, 0.075, d)) * (fbm(x / 25, y / 25) + 0.4));
      const e = Math.min(x, isl.width - x, y, isl.height - y); col = mix(col, SEA[4][1], 1 - smoothstep(30, 180, e));
      const n = 0.95 + 0.08 * vnoise(x / 9, y / 9); r = col[0] * n; gg = col[1] * n; b = col[2] * n;
    } else {
      const h1 = isl.hab1[k], h2 = isl.hab2[k];
      let col = mix(habColour(h2, x, y), habColour(h1, x, y), 0.5 + 0.5 * isl.blend[k]);
      const sn = s + (fbm(x / 40, y / 40) - 0.5) * 0.045;
      if (sn > 0.93) {
        const st = smoothstep(0.93, 0.955, sn);
        if (h1 !== HAB.uplands) { col = mix(col, HC[1], st); if (sn > 0.985) col = mix(col, hex('#CDB27E'), smoothstep(0.985, 1, sn) * 0.8); }
        else col = mix(col, hex('#9C907C'), st * 0.5);
      }
      const E = isl.elevation;
      const hx = E[k + (i < GW - 1 ? 1 : 0)] - E[k - (i > 0 ? 1 : 0)], hy = E[k + (j < GH - 1 ? GW : 0)] - E[k - (j > 0 ? GW : 0)];
      const lam = 0.62 + 32 * (hx + hy); const n = vnoise(x / 7, y / 7);
      const band = clamp(Math.round(lam * 5 + (n - 0.5) * 0.9) / 5, 0.25, 1.15);
      const f = (0.7 + 0.4 * band) * (0.95 + 0.1 * vnoise(x / 2.6, y / 2.6));
      r = col[0] * f; gg = col[1] * f; b = col[2] * f + (1 - band) * 16;
    }
    const p = k * 4; D[p] = r; D[p + 1] = gg; D[p + 2] = b; D[p + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}

export function coastPath(g: CanvasRenderingContext2D, isl: Island, table: Float32Array, k: number, wob = 0, t = 0): void {
  const N = table.length - 1;
  g.beginPath();
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * 2 * Math.PI, r = table[i] * (k + (wob ? wob * Math.sin(t + th * 7) : 0));
    const x = CX + RX * r * Math.cos(th), y = CY + RY * r * Math.sin(th);
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.closePath();
  void isl;
}
export function makeCoastTable(isl: Island, n = 360): Float32Array {
  const t = new Float32Array(n + 1); for (let i = 0; i <= n; i++) t[i] = isl.coastRadius((i / n) * 2 * Math.PI); return t;
}

type Ctx = CanvasRenderingContext2D;
function blob(g: Ctx, x: number, y: number, r: number, n: number, j: number, sq: number, R: () => number): void {
  g.beginPath(); const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, rr = r * (1 + (R() * 2 - 1) * j); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * sq]); }
  for (let i = 0; i <= n; i++) { const a = pts[i % n], b = pts[(i + 1) % n]; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (i) g.quadraticCurveTo(a[0], a[1], mx, my); else g.moveTo(mx, my); }
  g.closePath();
}

/** Returns the baked terrain canvas (world size x scale). */
export function bakeTerrain(isl: Island, scale: number): HTMLCanvasElement {
  const base = paintBase(isl);
  const T = document.createElement('canvas'); T.width = isl.width * scale; T.height = isl.height * scale;
  const g = T.getContext('2d')!;
  g.imageSmoothingQuality = 'high'; g.drawImage(base, 0, 0, T.width, T.height); g.scale(scale, scale);
  const rnd = mulberry(99), R = (a: number, b: number) => a + (b - a) * rnd();
  const table = makeCoastTable(isl);
  const ok = (x: number, y: number) => isl.coastS_at(x, y) < 0.93 && !isl.inPond(x, y, 8);
  g.lineJoin = 'round';
  coastPath(g, isl, table, 1.055); g.strokeStyle = 'rgba(190,236,222,.22)'; g.lineWidth = 9; g.stroke();
  coastPath(g, isl, table, 0.988); g.strokeStyle = 'rgba(190,160,110,.35)'; g.lineWidth = 5; g.stroke();
  // painterly strokes and stipple
  for (let n = 0; n < 26000; n++) {
    const x = R(150, 1450), y = R(110, 890); if (isl.coastS_at(x, y) > 0.95) continue; const h = isl.habitatCodeAt(x, y);
    if (h === HAB.grassland || h === HAB.wetland) { const a = -1.57 + R(-0.5, 0.5), l = R(2, 4.5); g.strokeStyle = rnd() < 0.5 ? 'rgba(70,105,45,.32)' : 'rgba(205,222,140,.32)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    else if (h === HAB.woodland) { g.fillStyle = ['rgba(140,104,56,.4)', 'rgba(176,128,63,.35)', 'rgba(60,90,45,.4)', 'rgba(150,170,90,.3)'][(rnd() * 4) | 0]; g.beginPath(); g.ellipse(x, y, R(1, 2.2), R(0.6, 1.3), R(0, 3), 0, 6.283); g.fill(); }
    else if (h === HAB.uplands) { g.fillStyle = rnd() < 0.5 ? 'rgba(90,80,66,.3)' : 'rgba(240,232,214,.35)'; g.fillRect(x, y, R(0.8, 2), R(0.8, 1.6)); }
    else if (h === HAB.beach && rnd() < 0.4) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,248,225,.5)' : 'rgba(170,140,95,.35)'; g.fillRect(x, y, 1, 1); }
  }
  // wildflowers
  for (let n = 0; n < 150; n++) {
    const x = R(200, 1400), y = R(150, 860); if (isl.habitatCodeAt(x, y) !== HAB.grassland || !ok(x, y)) continue;
    const c = ['#FFF8E6', '#F4D35E', '#D9A5D6', '#F2A65A'][(rnd() * 4) | 0];
    for (let m = 0; m < 7; m++) { const fx = x + R(-12, 12), fy = y + R(-8, 8); g.fillStyle = 'rgba(60,80,40,.35)'; g.beginPath(); g.arc(fx + 0.6, fy + 0.7, 1.5, 0, 6.283); g.fill(); g.fillStyle = c; g.beginPath(); g.arc(fx, fy, 1.4, 0, 6.283); g.fill(); }
  }
  // stream
  const S = isl.stream;
  const sp = () => { g.beginPath(); g.moveTo(S[0].x, S[0].y); for (let i = 1; i < S.length - 1; i++) { const a = S[i], b = S[i + 1]; g.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2); } const l = S[S.length - 1]; g.lineTo(l.x, l.y); };
  g.lineCap = 'round'; sp(); g.strokeStyle = 'rgba(96,82,52,.55)'; g.lineWidth = 12; g.stroke();
  sp(); g.strokeStyle = INK; g.lineWidth = 8.2; g.globalAlpha = 0.55; g.stroke(); g.globalAlpha = 1;
  sp(); g.strokeStyle = '#5E9C95'; g.lineWidth = 6.5; g.stroke();
  g.save(); g.translate(-1.2, -1); sp(); g.strokeStyle = 'rgba(200,236,224,.7)'; g.lineWidth = 1.4; g.setLineDash([6, 9]); g.stroke(); g.restore(); g.setLineDash([]);
  // ponds with lily pads
  for (const p of isl.ponds) {
    const { x, y, rx, ry } = p;
    g.fillStyle = 'rgba(112,96,62,.55)'; g.beginPath(); g.ellipse(x + 2, y + 2, rx + 7, ry + 5, 0, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(x - rx * 0.2, y - ry * 0.2, 2, x, y, rx); gr.addColorStop(0, '#46746D'); gr.addColorStop(1, '#7DB2A6');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 6.283); g.fill(); g.strokeStyle = 'rgba(58,46,37,.7)'; g.lineWidth = 1.3; g.stroke();
    g.save(); g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 6.283); g.clip(); g.strokeStyle = 'rgba(30,50,45,.35)'; g.lineWidth = 5; g.beginPath(); g.ellipse(x + 3, y + 3, rx, ry, 0, 3.3, 5.2); g.stroke(); g.restore();
    const lp = Math.round(rx / 9);
    for (let i = 0; i < lp; i++) {
      const a = R(0, 6.283), f = R(0.2, 0.75), lx = x + Math.cos(a) * rx * f, ly = y + Math.sin(a) * ry * f, lr = R(2.6, 4.2);
      g.fillStyle = '#6E9A4E'; g.beginPath(); g.moveTo(lx, ly); g.arc(lx, ly, lr, a + 0.4, a + 0.4 + 5.7); g.closePath(); g.fill(); g.strokeStyle = 'rgba(58,46,37,.6)'; g.lineWidth = 0.6; g.stroke();
      if (rnd() < 0.3) { g.fillStyle = '#F2B8C6'; g.beginPath(); g.arc(lx, ly, 1.3, 0, 6.283); g.fill(); }
    }
  }
  // tree shadows
  for (const t of isl.trees) { const r = (t.kind === 3 ? 12 : t.kind === 4 ? 16 : 20) * t.scale; g.fillStyle = 'rgba(28,48,30,.26)'; g.beginPath(); g.ellipse(t.x + r * 0.55, t.y + r * 0.12, r * 1.15, r * 0.5, -0.15, 0, 6.283); g.fill(); }
  // rocks
  for (const k of isl.rocks) {
    const r = k.r;
    g.fillStyle = 'rgba(40,34,28,.28)'; g.beginPath(); g.ellipse(k.x + r * 0.45, k.y + r * 0.35, r * 1.05, r * 0.55, 0, 0, 6.283); g.fill();
    blob(g, k.x, k.y, r, 7, 0.22, 0.72, mulberry(k.seed)); g.fillStyle = '#A99C88'; g.fill(); g.save(); g.clip();
    g.fillStyle = '#D6CCBA'; g.beginPath(); g.ellipse(k.x - r * 0.35, k.y - r * 0.38, r * 0.8, r * 0.5, -0.3, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(90,80,68,.55)'; g.beginPath(); g.ellipse(k.x + r * 0.55, k.y + r * 0.45, r * 0.9, r * 0.55, -0.3, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(58,46,37,.45)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(k.x - r * 0.2, k.y - r * 0.1); g.lineTo(k.x + r * 0.15, k.y + r * 0.15); g.lineTo(k.x + r * 0.1, k.y + r * 0.4); g.stroke();
    if (k.seed % 5 < 3) { g.fillStyle = 'rgba(160,175,110,.75)'; g.beginPath(); g.ellipse(k.x - r * 0.1, k.y - r * 0.45, r * 0.3, r * 0.12, 0, 0, 6.283); g.fill(); }
    g.restore(); blob(g, k.x, k.y, r, 7, 0.22, 0.72, mulberry(k.seed)); g.strokeStyle = INK; g.lineWidth = 1.1; g.stroke();
  }
  // driftwood and shells
  for (let n = 0, d = 0; n < 800 && d < 7; n++) {
    const th = R(0, 6.283), r = isl.coastRadius(th) * R(0.955, 0.975); const x = CX + RX * r * Math.cos(th), y = CY + RY * r * Math.sin(th);
    if (isl.habitatCodeAt(x, y) !== HAB.beach) continue; d++;
    const a = th + 1.57 + R(-0.4, 0.4), l = R(10, 18);
    g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 4.4; g.beginPath(); g.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    g.strokeStyle = '#B7A285'; g.lineWidth = 2.8; g.stroke();
  }
  for (let n = 0; n < 160; n++) {
    const th = R(0, 6.283), r = isl.coastRadius(th) * R(0.95, 0.985); const x = CX + RX * r * Math.cos(th), y = CY + RY * r * Math.sin(th);
    if (isl.habitatCodeAt(x, y) !== HAB.beach) continue; g.fillStyle = rnd() < 0.5 ? '#FFF6EA' : '#F2C6B8'; g.beginPath(); g.arc(x, y, R(0.8, 1.5), 0, 6.283); g.fill();
  }
  coastPath(g, isl, table, 1); g.strokeStyle = css(hex(INK), 0.55); g.lineWidth = 1.5; g.stroke();
  return T;
}
