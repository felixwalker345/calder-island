/**
 * Shown when the last skink dies: the story of the population, what killed it,
 * what happened to its genetic diversity and which traits rose or fell.
 */
import { useEffect, useRef } from 'react';
import type { Game, UiState } from '../core/game';
import type { EndSummary } from '../campaign';

const pct = (v: number) => `${Math.round(v * 100)}%`;

function SummaryChart({ s }: { s: EndSummary }) {
  const W = 560, H = 120, pad = 4;
  const pts = s.series;
  const maxDay = Math.max(1, s.stats.lastDay), maxPop = Math.max(10, s.stats.peak);
  const x = (d: number) => pad + (d / maxDay) * (W - pad * 2);
  const yp = (p: number) => H - 18 - (p / maxPop) * (H - 30);
  const yh = (h: number) => H - 18 - (h / 0.5) * (H - 30);
  const pop = pts.map(p => `${x(p.day).toFixed(1)},${yp(p.population).toFixed(1)}`).join(' ');
  const div = pts.filter(p => p.population >= 2).map(p => `${x(p.day).toFixed(1)},${yh(p.he).toFixed(1)}`).join(' ');
  return (
    <figure className="es-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Population over ${s.stats.lastDay} days, peaking at ${s.stats.peak} on day ${s.stats.peakDay}, with genetic diversity and environmental events.`}>
        {s.events.map((e, i) => {
          const x0 = x(Math.min(e.startDay, maxDay)), w = Math.max(2, x(Math.min(e.endDay, maxDay)) - x0);
          return <g key={i} className={'es-ev ' + e.kind}><rect x={x0} y={4} width={w} height={H - 22}><title>{`${e.label}, day ${Math.round(e.startDay)}`}</title></rect></g>;
        })}
        <polyline className="es-area" points={`${x(0)},${H - 18} ${pop} ${x(maxDay)},${H - 18}`} />
        <polyline className="es-pop" points={pop} />
        {div && <polyline className="es-div" points={div} />}
        <line className="es-base" x1={pad} x2={W - pad} y1={H - 18} y2={H - 18} />
        <text x={pad} y={H - 4}>Day 0</text>
        <text x={W - pad} y={H - 4} textAnchor="end">Day {s.stats.lastDay}</text>
        <text x={x(s.stats.peakDay)} y={Math.max(12, yp(s.stats.peak) - 5)} textAnchor="middle" className="es-peak">{s.stats.peak}</text>
      </svg>
      <figcaption>
        <span><i className="es-k pop" />Skinks</span>
        <span><i className="es-k div" />Genetic diversity</span>
        <span><i className="es-k evt" />Environmental events</span>
      </figcaption>
    </figure>
  );
}

export function EndSummaryCard({ game, ui, s, onNotes }: { game: Game; ui: UiState; s: EndSummary; onNotes: () => void }) {
  const campaign = ui.mode === 'campaign' && ui.campaign;
  // focus the summary itself so screen readers start at the top and nothing scrolls to the buttons
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="scrim">
      <article ref={ref} tabIndex={-1} className="card modal endsum" role="dialog" aria-modal="true" aria-labelledby="es-h">
        <p className="kicker">{campaign ? `${campaign.scenario.title}: the skinks have died out` : 'The skinks have died out'}</p>
        <h2 id="es-h">{s.headline}</h2>
        <SummaryChart s={s} />
        <div className="es-grid">
          <section>
            <h3>What happened</h3>
            {s.story.map((p, i) => <p key={i}>{p}</p>)}
          </section>
          <section>
            <h3>What hit them hardest</h3>
            <ul className="factors">
              {s.factors.map((f, i) => (
                <li key={i}>
                  <span className="fh"><b>{f.title}</b>{f.share > 0 && <span>{pct(f.share)} of deaths</span>}</span>
                  {f.share > 0 && <span className="fbar" aria-hidden="true"><i style={{ width: pct(f.share) }} /></span>}
                  <span className="fd">{f.detail}</span>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>Genetic diversity</h3>
            <p className="es-div-num"><b>{s.diversity.start.toFixed(2)}</b><span aria-hidden="true">to</span><b>{s.diversity.end.toFixed(2)}</b></p>
            <p>{s.diversity.text}</p>
          </section>
          <section>
            <h3>Traits that rose and fell</h3>
            <ul className="traits">
              {s.traits.changes.map(t => (
                <li key={t.trait}>
                  <span className="tn">{t.trait}</span>
                  <span className="tbar" aria-hidden="true"><i className="from" style={{ width: pct(t.from) }} /><i className="to" style={{ width: pct(t.to) }} /></span>
                  <span className="td">{t.text}</span>
                </li>
              ))}
            </ul>
            <p className="meta">{s.traits.note}</p>
          </section>
        </div>
        <div className="row">
          <button className="secondary" onClick={onNotes}>Read the field notes</button>
          <button className="secondary" onClick={() => game.toTitle()}>Main menu</button>
          <button className="primary" onClick={() => game.restart()}>{campaign ? 'Try the scenario again' : 'Start a new island'}</button>
        </div>
      </article>
    </div>
  );
}
