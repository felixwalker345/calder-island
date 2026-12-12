import type { UiState } from '../core/game';
import { Icon } from './icons';

export function PopulationCard({ ui, onResearch }: { ui: UiState; onResearch: () => void }) {
  const h = ui.history.length > 1 ? ui.history : [ui.population, ui.population];
  const max = Math.max(10, ...h), W = 180, H = 40;
  const pts = h.map((v, i) => `${(i / (h.length - 1)) * W},${H - (v / max) * (H - 4) - 2}`).join(' ');
  return (
    <div className="card" id="pop">
      <div className="big"><b>{ui.population}</b> skinks{ui.eggs ? <span className="eggs"> · {ui.eggs} eggs</span> : null}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="spark" role="img" aria-label={`Population over the last ${h.length} days`}>
        <polyline points={`0,${H} ${pts} ${W},${H}`} className="area" />
        <polyline points={pts} className="line" />
      </svg>
      <div className="meta">Generation {ui.maxGeneration} · yesterday {ui.birthsToday} hatched, {ui.deathsToday} died</div>
      <button className="open-research" onClick={onResearch} title="Open the research notebook (R)"><Icon.notebook /> Research notebook</button>
    </div>
  );
}
