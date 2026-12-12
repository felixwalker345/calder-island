/**
 * Highlight masks for habitat targeting: one soft fill and one inked outline
 * per habitat, baked once from the island raster on first use.
 */
import type { Island } from '../world/island';

export interface HabitatMask { fill: HTMLCanvasElement; edge: HTMLCanvasElement }

export function bakeHabitatMask(isl: Island, code: number): HabitatMask {
  const w = isl.gridW, h = isl.gridH, hab = isl.habitat;
  const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const fill = mk(), edge = mk();
  const fd = new ImageData(w, h), ed = new ImageData(w, h);
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < w && j < h && hab[j * w + i] === code;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!inside(i, j)) continue;
    const p = (j * w + i) * 4;
    // warm paper wash
    fd.data[p] = 255; fd.data[p + 1] = 247; fd.data[p + 2] = 222; fd.data[p + 3] = 255;
    // two-pixel inked border where any neighbour is outside
    let border = false;
    for (let dj = -2; dj <= 2 && !border; dj++) for (let di = -2; di <= 2; di++) if (!inside(i + di, j + dj)) { border = true; break; }
    if (border) { ed.data[p] = 58; ed.data[p + 1] = 46; ed.data[p + 2] = 37; ed.data[p + 3] = 255; }
  }
  fill.getContext('2d')!.putImageData(fd, 0, 0);
  edge.getContext('2d')!.putImageData(ed, 0, 0);
  return { fill, edge };
}
