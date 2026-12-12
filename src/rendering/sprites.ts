/** Tree sprites painted once at 3x resolution: three broadleaf varieties, an upland pine and a wetland willow. */
import { INK, mulberry } from './color';

export interface Sprite { c: HTMLCanvasElement; w: number; h: number; ox: number; oy: number; mips?: HTMLCanvasElement[] }

/**
 * The sprite canvas closest to (but not below) the given device pixels per world unit.
 * Halving steps keep trees crisp when zoomed out and save the GPU sampling a 3x canvas every frame.
 */
export function spriteLevel(sp: Sprite, pxPerUnit: number): HTMLCanvasElement {
  const mips = sp.mips ?? (sp.mips = [sp.c]);
  let res = SS, i = 0;
  while (res / 2 >= pxPerUnit && res / 2 >= 0.4) {
    i++; res /= 2;
    if (!mips[i]) {
      const src = mips[i - 1], c = document.createElement('canvas');
      c.width = Math.max(1, Math.ceil(src.width / 2)); c.height = Math.max(1, Math.ceil(src.height / 2));
      const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
      mips[i] = c;
    }
  }
  return mips[i];
}
const SS = 3;
const PAL = [
  ['#2F5430', '#4E7A3E', '#7FA85A', '#A9CC79'], ['#2B4D33', '#46714A', '#6F9A5A', '#9CC27A'], ['#3B5A2A', '#5F8A3C', '#8DB24F', '#BBD67A'],
  ['#24452F', '#36603D', '#56824C', '#86AE6A'], ['#3E6236', '#5E8B4A', '#8DB067', '#B9D490'],
];

export function makeTreeSprite(kind: number): Sprite {
  const c = document.createElement('canvas'); const w = 110, h = 130; c.width = w * SS; c.height = h * SS;
  const g = c.getContext('2d')!; g.scale(SS, SS); const ox = w / 2, oy = h - 14; const P = PAL[kind];
  g.translate(ox, oy);
  if (kind === 3) {
    g.fillStyle = '#6B4A2E'; g.strokeStyle = INK; g.lineWidth = 1.3; g.beginPath(); g.rect(-2.5, -14, 5, 14); g.fill(); g.stroke();
    for (let l = 0; l < 4; l++) {
      const y = -12 - l * 13, ww = 24 - l * 5;
      g.beginPath(); g.moveTo(-ww, y); g.quadraticCurveTo(-ww * 0.3, y - 5, 0, y - 20); g.quadraticCurveTo(ww * 0.3, y - 5, ww, y); g.quadraticCurveTo(0, y + 4, -ww, y); g.closePath();
      g.fillStyle = P[1]; g.fill(); g.lineWidth = 1.3; g.stroke(); g.save(); g.clip();
      g.fillStyle = P[0]; g.beginPath(); g.ellipse(ww * 0.5, y, ww * 0.7, 7, 0, 0, 6.283); g.fill();
      g.fillStyle = P[2]; g.beginPath(); g.ellipse(-ww * 0.45, y - 8, ww * 0.35, 5, -0.5, 0, 6.283); g.fill(); g.restore();
    }
    return { c, w, h, ox, oy };
  }
  const s = kind === 4 ? 0.85 : kind === 1 ? 1.12 : 1; const rnd = mulberry(kind * 977 + 5), R = (a: number, b: number) => a + (b - a) * rnd();
  g.fillStyle = '#6B4A2E'; g.strokeStyle = INK; g.lineWidth = 1.3; g.beginPath(); g.moveTo(-3.5 * s, 0); g.lineTo(-2.4 * s, -26 * s); g.lineTo(2.4 * s, -26 * s); g.lineTo(3.5 * s, 0); g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(30,20,10,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(1.5 * s, -2); g.lineTo(1 * s, -20 * s); g.stroke();
  const cl: [number, number, number][] = [];
  for (let i = 0; i < 9; i++) { const a = R(0, 6.283), d = R(0, 13) * s; cl.push([Math.cos(a) * d * 1.15, -40 * s + Math.sin(a) * d * 0.85, R(11, 16) * s]); }
  cl.sort((a, b) => a[1] - b[1]);
  if (kind === 4) for (let i = 0; i < 14; i++) { const x = R(-20, 20) * s; g.strokeStyle = P[2]; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x * 0.5, -40 * s); g.quadraticCurveTo(x, -30 * s, x * 1.15, -12 * s + R(-4, 4)); g.stroke(); }
  g.fillStyle = INK; for (const [x, y, r] of cl) { g.beginPath(); g.arc(x, y, r + 1.4, 0, 6.283); g.fill(); }
  g.fillStyle = P[0]; for (const [x, y, r] of cl) { g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); }
  g.fillStyle = P[1]; for (const [x, y, r] of cl) { g.beginPath(); g.arc(x - r * 0.12, y - r * 0.16, r * 0.84, 0, 6.283); g.fill(); }
  g.fillStyle = P[2]; for (const [x, y, r] of cl) { g.beginPath(); g.arc(x - r * 0.3, y - r * 0.34, r * 0.5, 0, 6.283); g.fill(); }
  g.fillStyle = P[3]; for (const [x, y, r] of cl) if (x < 4 * s) { g.beginPath(); g.arc(x - r * 0.42, y - r * 0.46, r * 0.2, 0, 6.283); g.fill(); }
  for (let i = 0; i < 26; i++) { const [x, y, r] = cl[(rnd() * cl.length) | 0]; g.fillStyle = rnd() < 0.5 ? 'rgba(30,50,30,.35)' : P[3]; g.beginPath(); g.arc(x + R(-r, r) * 0.6, y + R(-r, r) * 0.6, R(0.8, 1.8), 0, 6.283); g.fill(); }
  if (kind === 2) for (let i = 0; i < 9; i++) { const [x, y, r] = cl[(rnd() * cl.length) | 0]; g.fillStyle = '#E9886B'; g.beginPath(); g.arc(x + R(-r, r) * 0.5, y + R(-r, r) * 0.5, 1.6, 0, 6.283); g.fill(); }
  return { c, w, h, ox, oy };
}
