import type { Game, UiState } from '../core/game';
import { Icon } from './icons';

const signed = (v: number, d = 0) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d);

/**
 * Sandbox-only tools: dial the island's climate and set off events on demand.
 * Hidden in campaign mode.
 */
export function SandboxPanel({ game, ui, onClose, onEditor }: { game: Game; ui: UiState; onClose: () => void; onEditor: () => void }) {
  const c = ui.controls, b = c.bias, L = c.biasLimits;
  const neutral = b.temp === 0 && b.rain === 0;
  return (
    <div className="card" id="sandbox" role="region" aria-label="Sandbox controls">
      <div className="sbhead">
        <div><h2>Sandbox</h2><p className="meta">Change the climate and set off events. Watch who survives.</p></div>
        <button className="x" aria-label="Close sandbox controls" title="Close" onClick={onClose}><Icon.close /></button>
      </div>
      <button className="ghost sb-editor" onClick={onEditor} title="Change any number behind the island: breeding, selection, habitats, weather, events and actions">
        {Icon.sliders()}Open the environment editor{game.tuning.changedCount > 0 && <em>{game.tuning.changedCount} changed</em>}
      </button>

      <section aria-label="Climate">
        <h3>Climate</h3>
        <label className="dial">
          <span className="dl">{Icon.thermo()}Temperature <output>{signed(b.temp, 1)} °C</output></span>
          <input type="range" min={L.temp[0]} max={L.temp[1]} step={0.5} value={b.temp}
            aria-valuetext={`${signed(b.temp, 1)} degrees`}
            onChange={e => game.setClimateBias({ temp: +e.target.value })} />
          <span className="scale"><i>Colder</i><i>Island now {c.temperature.toFixed(0)} °C</i><i>Hotter</i></span>
        </label>
        <label className="dial">
          <span className="dl">{Icon.drop()}Rainfall <output>{signed(Math.round(b.rain * 100))}%</output></span>
          <input type="range" min={L.rain[0] * 100} max={L.rain[1] * 100} step={10} value={Math.round(b.rain * 100)}
            aria-valuetext={`${signed(Math.round(b.rain * 100))} percent`}
            onChange={e => game.setClimateBias({ rain: +e.target.value / 100 })} />
          <span className="scale"><i>Drier</i><i>{c.rainfallMm.toFixed(1)} mm a day now</i><i>Wetter</i></span>
        </label>
        <button className="ghost" disabled={neutral} onClick={() => game.setClimateBias({ temp: 0, rain: 0 })}>Back to normal climate</button>
      </section>

      <section aria-label="Events">
        <h3>Set off an event</h3>
        <div className="evgrid">
          {c.events.map(e => (
            <button key={e.kind} className={'ev' + (e.running ? ' running' : '')} aria-disabled={!!e.blocked}
              title={e.blocked ?? e.hint} aria-label={`${e.label}. ${e.blocked ?? e.hint}`}
              onClick={() => { if (!e.blocked) game.triggerEvent(e.kind); }}>
              {Icon[e.kind]()}
              <span>{e.label}</span>
              {e.running && <em>{e.daysLeft}d</em>}
            </button>
          ))}
        </div>
      </section>

      <section aria-label="Points">
        <button className="ghost" disabled={c.points >= c.pointsMax} onClick={() => game.refillPoints()}>{Icon.refill()}Refill intervention points</button>
      </section>

    </div>
  );
}
