/**
 * Small hand-built SVG charts for the research screen, drawn in the field-guide style:
 * thin ink lines, paper background, recessive grid, direct labels, shared crosshair.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export interface Series<T> {
  key: string;
  label: string;
  color: string;
  get: (d: T) => number | null;
  dash?: boolean;
  /** Draw as a filled band stacked on the previous stacked series. */
  stack?: boolean;
}

export interface Marker { x: number; kind: string; title: string }

interface ChartProps<T> {
  data: readonly T[];
  x: (d: T) => number;
  series: Series<T>[];
  yMax?: number;
  yMin?: number;
  yTicks?: number[];
  yFormat: (v: number) => string;
  xFormat: (v: number) => string;
  xTicks: (lo: number, hi: number) => number[];
  /** Readout heading for the crosshair, e.g. "Year 2, day 40". */
  xReadout: (v: number) => string;
  height?: number;
  markers?: Marker[];
  /** Horizontal reference line, e.g. the 50% line or a Hardy-Weinberg expectation. */
  reference?: { y: number; label: string };
  ariaLabel: string;
  hoverX: number | null;
  onHoverX: (x: number | null) => void;
  /** Label each line at its right end instead of only in the legend. */
  endLabels?: boolean;
  /** Plot as points joined by lines (for few, discrete x values such as generations). */
  dots?: boolean;
}

const PAD_L = 40, PAD_T = 10, PAD_B = 24, LABEL_R = 66;

/** Evenly thin a long series so a chart never draws more than `max` points; always keeps the last. */
export function thin<T>(data: readonly T[], max = 360): readonly T[] {
  if (data.length <= max) return data;
  const step = data.length / max, out: T[] = [];
  for (let i = 0; i < max; i++) out.push(data[Math.floor(i * step)]);
  out[out.length - 1] = data[data.length - 1];
  return out;
}

/** Charts draw in real pixels so their text stays readable on phones. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(520);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => { const cw = Math.round(el.clientWidth); if (cw > 0) setW(cw); });
    ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function nearest<T>(data: readonly T[], x: (d: T) => number, v: number): number {
  let lo = 0, hi = data.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (x(data[m]) < v) lo = m; else hi = m; }
  return Math.abs(x(data[lo]) - v) <= Math.abs(x(data[hi]) - v) ? lo : hi;
}

export function TimeChart<T>(p: ChartProps<T>) {
  const [wrap, W] = useWidth();
  const H = p.height ?? (W < 420 ? 170 : 190);
  const PAD_R = p.endLabels || p.reference?.label ? LABEL_R : 16;
  const svg = useRef<SVGSVGElement>(null);
  const clip = useId();
  const data = p.data;
  if (data.length === 0) return <div ref={wrap} className="r-chart"><p className="r-empty" style={{ height: H }}>Waiting for the first day's records…</p></div>;

  const x0 = p.x(data[0]), x1 = Math.max(p.x(data[data.length - 1]), x0 + 1);
  const yMin = p.yMin ?? 0;
  let yMax = p.yMax ?? 0;
  if (p.yMax == null) {
    for (const d of data) for (const s of p.series) { const v = s.get(d); if (v != null && v > yMax) yMax = v; }
    yMax = niceCeil(Math.max(yMax, 1));
  }
  const sx = (v: number) => PAD_L + ((v - x0) / (x1 - x0)) * (W - PAD_L - PAD_R);
  const sy = (v: number) => PAD_T + (1 - (v - yMin) / (yMax - yMin)) * (H - PAD_T - PAD_B);
  const yTicks = p.yTicks ?? niceTicks(yMin, yMax, 4);

  // stacked bands
  const stacked = p.series.filter(s => s.stack);
  const bands: ReactNode[] = [];
  if (stacked.length) {
    const base = data.map(() => 0);
    stacked.forEach((s, si) => {
      const top: string[] = [], bot: string[] = [];
      data.forEach((d, i) => {
        const v = s.get(d); if (v == null) return;
        const b = base[i], t = b + v; base[i] = t;
        top.push(`${sx(p.x(d)).toFixed(1)},${sy(t).toFixed(1)}`);
        bot.unshift(`${sx(p.x(d)).toFixed(1)},${sy(b).toFixed(1)}`);
      });
      if (top.length) bands.push(<polygon key={s.key} points={[...top, ...bot].join(' ')} fill={s.color} className="r-band" style={{ opacity: 0.88 - si * 0.02 }} />);
    });
  }

  const lines = p.series.filter(s => !s.stack).map(s => {
    const segs: string[][] = [[]];
    for (const d of data) {
      const v = s.get(d);
      if (v == null) { if (segs[segs.length - 1].length) segs.push([]); continue; }
      segs[segs.length - 1].push(`${sx(p.x(d)).toFixed(1)},${sy(v).toFixed(1)}`);
    }
    return { s, segs: segs.filter(g => g.length) };
  });

  // end labels: last non-null value, nudged apart so they never overlap
  const ends = p.endLabels ? lines.map(({ s }) => {
    for (let i = data.length - 1; i >= 0; i--) { const v = s.get(data[i]); if (v != null) return { s, y: sy(v), v }; }
    return null;
  }).filter((e): e is { s: Series<T>; y: number; v: number } => !!e).sort((a, b) => a.y - b.y) : [];
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;

  const hi = p.hoverX != null && p.hoverX >= x0 - 1 && p.hoverX <= x1 + 1 ? nearest(data, p.x, p.hoverX) : -1;
  const hd = hi >= 0 ? data[hi] : null;

  const move = (clientX: number) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    if (px < PAD_L - 6 || px > W - PAD_R + 6) { p.onHoverX(null); return; }
    const v = x0 + ((px - PAD_L) / (W - PAD_L - PAD_R)) * (x1 - x0);
    p.onHoverX(p.x(data[nearest(data, p.x, v)]));
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = hi < 0 ? data.length - 1 : Math.max(0, Math.min(data.length - 1, hi + (e.key === 'ArrowLeft' ? -1 : 1)));
    p.onHoverX(p.x(data[i]));
  };

  return (
    <div className="r-chart" ref={wrap}>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={p.ariaLabel} tabIndex={0}
        onPointerMove={e => move(e.clientX)} onPointerDown={e => move(e.clientX)} onPointerLeave={() => p.onHoverX(null)}
        onKeyDown={key} onBlur={() => p.onHoverX(null)}>
        <defs><clipPath id={clip}><rect x={PAD_L} y={0} width={W - PAD_L - PAD_R + 1} height={H} /></clipPath></defs>
        {yTicks.map(t => (
          <g key={t} className="r-grid">
            <line x1={PAD_L} x2={W - PAD_R} y1={sy(t)} y2={sy(t)} />
            <text x={PAD_L - 6} y={sy(t) + 4} textAnchor="end">{p.yFormat(t)}</text>
          </g>
        ))}
        {p.xTicks(x0, x1).map(t => (
          <text key={t} className="r-xt" x={sx(t)} y={H - 6} textAnchor="middle">{p.xFormat(t)}</text>
        ))}
        <g clipPath={`url(#${clip})`}>
          {p.markers?.map((m, i) => <line key={i} className={'r-mark ' + m.kind} x1={sx(m.x)} x2={sx(m.x)} y1={PAD_T} y2={H - PAD_B}><title>{m.title}</title></line>)}
          {bands}
          {p.reference && <line className="r-ref" x1={PAD_L} x2={W - PAD_R} y1={sy(p.reference.y)} y2={sy(p.reference.y)} />}
          {lines.map(({ s, segs }) => segs.map((g, i) => (
            <polyline key={s.key + i} points={g.join(' ')} className="r-line" stroke={s.color} strokeDasharray={s.dash ? '5 4' : undefined} />
          )))}
          {p.dots && lines.map(({ s }) => data.map((d, i) => { const v = s.get(d); return v == null ? null : <circle key={s.key + i} cx={sx(p.x(d))} cy={sy(v)} r={3.2} fill={s.color} className="r-dot" />; }))}
        </g>
        {p.reference && <text className="r-reflabel" x={W - PAD_R + 4} y={sy(p.reference.y) + 4}>{p.reference.label}</text>}
        <line className="r-axis" x1={PAD_L} x2={W - PAD_R} y1={H - PAD_B} y2={H - PAD_B} />
        {ends.map(e => (
          <g key={e.s.key} className="r-end">
            <line x1={W - PAD_R + 4} x2={W - PAD_R + 14} y1={e.y} y2={e.y} stroke={e.s.color} strokeDasharray={e.s.dash ? '3 2' : undefined} />
            <text x={W - PAD_R + 17} y={e.y + 4}>{e.s.label}</text>
          </g>
        ))}
        {hd && (
          <g className="r-cross">
            <line x1={sx(p.x(hd))} x2={sx(p.x(hd))} y1={PAD_T} y2={H - PAD_B} />
            {lines.map(({ s }) => { const v = s.get(hd); return v == null ? null : <circle key={s.key} cx={sx(p.x(hd))} cy={sy(v)} r={4} fill={s.color} />; })}
          </g>
        )}
      </svg>
      {hd && (
        <div className="r-tip" style={{ left: `${(sx(p.x(hd)) / W) * 100}%`, transform: `translateX(${sx(p.x(hd)) > W * 0.6 ? 'calc(-100% - 10px)' : '10px'})` }} role="status">
          <div className="r-tip-h">{p.xReadout(p.x(hd))}</div>
          {p.series.map(s => { const v = s.get(hd); return (
            <div key={s.key} className="r-tip-row"><b>{v == null ? '–' : p.yFormat(v)}</b><i style={{ background: s.color }} className={s.dash ? 'dash' : ''} />{s.label}</div>
          ); })}
        </div>
      )}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dash?: boolean; area?: boolean }[] }) {
  return (
    <div className="r-legend">
      {items.map(i => <span key={i.label}><i className={(i.area ? 'area' : 'line') + (i.dash ? ' dash' : '')} style={{ background: i.dash ? undefined : i.color, borderColor: i.color }} />{i.label}</span>)}
    </div>
  );
}

/** Paired horizontal bars: what we see vs what Hardy-Weinberg predicts. */
export function CompareBars({ rows }: { rows: { label: string; color: string; observed: number; expected: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="r-compare" role="table" aria-label="Observed genotype shares compared with Hardy-Weinberg expectation">
      <div className="r-cmp-head" role="row"><span role="columnheader">Genotype</span><span role="columnheader">Seen now vs expected</span></div>
      {rows.map((r, i) => (
        <div key={r.label} className={'r-cmp-row' + (hover === i ? ' on' : '')} role="row" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
          <span className="r-cmp-g" role="rowheader">{r.label}</span>
          <span className="r-cmp-bars" role="cell">
            <span className="r-cmp-bar"><i style={{ width: `${r.observed * 100}%`, background: r.color }} /><b>{pct(r.observed)}</b></span>
            <span className="r-cmp-bar exp"><i style={{ width: `${r.expected * 100}%`, borderColor: r.color }} /><b>{pct(r.expected)} expected</b></span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Diverging bars: births above the line, deaths below, summed into bins. */
export function BirthDeathBars({ bins, binLabel, xFormat, ariaLabel }: { bins: { x: number; births: number; deaths: number }[]; binLabel: string; xFormat: (v: number) => string; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [wrap, W] = useWidth();
  const H = 120, mid = H / 2 - 4, PAD_R = LABEL_R;
  if (!bins.length) return <div ref={wrap} className="r-chart" />;
  const max = niceCeil(Math.max(4, ...bins.map(b => Math.max(b.births, b.deaths))));
  const bw = (W - PAD_L - PAD_R) / bins.length;
  const h = (v: number) => (v / max) * (mid - PAD_T);
  const hb = hover != null ? bins[hover] : null;
  return (
    <div className="r-chart" ref={wrap}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} onPointerLeave={() => setHover(null)}>
        <g className="r-grid"><text x={PAD_L - 6} y={PAD_T + 8} textAnchor="end">{max}</text><text x={PAD_L - 6} y={mid + 4} textAnchor="end">0</text><text x={PAD_L - 6} y={H - PAD_B + 4 - 2} textAnchor="end">{max}</text></g>
        {bins.map((b, i) => (
          <g key={i} onPointerEnter={() => setHover(i)} className={hover === i ? 'on' : ''}>
            <rect x={PAD_L + i * bw} y={PAD_T} width={bw} height={H - PAD_T - 8} fill="transparent" />
            {b.births > 0 && <rect className="r-bar" x={PAD_L + i * bw + 1} y={mid - h(b.births)} width={Math.max(1, bw - 2)} height={h(b.births)} rx={Math.min(2, bw / 4)} fill="var(--c-born)" />}
            {b.deaths > 0 && <rect className="r-bar" x={PAD_L + i * bw + 1} y={mid + 2} width={Math.max(1, bw - 2)} height={h(b.deaths)} rx={Math.min(2, bw / 4)} fill="var(--c-died)" />}
          </g>
        ))}
        <line className="r-axis" x1={PAD_L} x2={W - PAD_R} y1={mid + 1} y2={mid + 1} />
        <text className="r-reflabel" x={W - PAD_R + 4} y={PAD_T + 14}>hatched</text>
        <text className="r-reflabel" x={W - PAD_R + 4} y={H - PAD_B + 2}>died</text>
      </svg>
      {hb && (
        <div className="r-tip" style={{ left: `${((PAD_L + (hover! + 0.5) * bw) / W) * 100}%`, top: 4, transform: `translateX(${hover! > bins.length * 0.6 ? 'calc(-100% - 10px)' : '10px'})` }} role="status">
          <div className="r-tip-h">{binLabel} from {xFormat(hb.x)}</div>
          <div className="r-tip-row"><b>{hb.births}</b><i style={{ background: 'var(--c-born)' }} />hatched</div>
          <div className="r-tip-row"><b>{hb.deaths}</b><i style={{ background: 'var(--c-died)' }} />died</div>
        </div>
      )}
    </div>
  );
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;

export function niceCeil(v: number): number {
  const m = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * m >= v) return k * m;
  return 10 * m;
}
export function niceTicks(lo: number, hi: number, n: number): number[] {
  const raw = (hi - lo) / n, m = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(k => k * m).find(s => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}
