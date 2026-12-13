import { useEffect, useRef, useState } from 'react';
import type { Game, UiState } from '../core/game';
import type { HabitatChip, InterventionView } from '../core/controls';
import type { InterventionKind } from '../environment';
import { Icon } from './icons';

const SHORT: Record<InterventionKind, string> = {
  supplementFood: 'Food', irrigate: 'Water', buildShelter: 'Shelter', restoreVegetation: 'Replant', firebreak: 'Firebreak', seedClouds: 'Rain',
  graze: 'Goats', drain: 'Dam', clearCover: 'Clear', cullInsects: 'Trap', hawkPerches: 'Perches',
};
const TIER: Record<string, string> = { minor: 'Small action', moderate: 'Moderate action', major: 'Major action' };
const HARSH_TIER: Record<string, string> = { minor: 'Mild pressure', moderate: 'Strong pressure', major: 'Severe pressure' };
/** Which habitat reading matters for each targeted action, shown on the habitat chips. */
const METRIC: Partial<Record<InterventionKind, { label: string; read: (h: HabitatChip) => number }>> = {
  supplementFood: { label: 'food', read: h => h.food },
  irrigate: { label: 'moisture', read: h => h.moisture },
  buildShelter: { label: 'shelter', read: h => h.shelter },
  restoreVegetation: { label: 'plant cover', read: h => h.vegetation },
  graze: { label: 'plant cover', read: h => h.vegetation },
  drain: { label: 'moisture', read: h => h.moisture },
  clearCover: { label: 'shelter', read: h => h.shelter },
  cullInsects: { label: 'food', read: h => h.food },
  hawkPerches: { label: 'shelter', read: h => h.shelter },
};
type Side = 'help' | 'harm';

/**
 * The player's environment toolkit: intervention points and two sets of actions,
 * one to help the skinks and one to make conditions harder (stressors that apply
 * selection pressure on purpose). A switch picks which set the dock shows.
 * Habitat actions arm a targeting mode; the player then clicks a habitat on the
 * island (or a chip here, for keyboard and touch).
 */
export function FieldKit({ game, ui, shift }: { game: Game; ui: UiState; shift: number }) {
  const c = ui.controls;
  const [peek, setPeek] = useState<InterventionKind | null>(null);
  const shown = peek ? c.interventions.find(i => i.kind === peek) : undefined;
  const target = ui.targeting ? c.interventions.find(i => i.kind === ui.targeting) : undefined;
  const [picked, setSide] = useState<Side>('help');
  const side: Side = c.stressors ? (target?.effect ?? picked) : 'help';
  const tools = c.interventions.filter(v => v.effect === side);
  const frac = c.points / c.pointsMax;
  const R = 19, L = 2 * Math.PI * R;
  // when points are spent, the ring gives a small pop and the cost floats away
  const prev = useRef(c.points); const [spent, setSpent] = useState<{ n: number; key: number } | null>(null);
  useEffect(() => {
    const d = prev.current - c.points; prev.current = c.points;
    if (d >= 1) setSpent({ n: Math.round(d), key: Date.now() });
  }, [c.points]);
  return (
    <div className="kitwrap" style={{ left: shift }}>
      <div className="kitstack">
        {target ? <TargetBar game={game} ui={ui} v={target} />
          : shown ? <Tip v={shown} active={c.active.filter(a => a.kind === shown.kind)} />
          : c.active.length > 0 && (
            <div className="effects" aria-label="Actions in effect">
              {c.active.map((a, i) => (
                <span key={i} className={'effect' + (a.effect === 'harm' ? ' harsh' : '')}>
                  {Icon[a.kind]()}{a.habitatName ?? 'Island'} <b>{a.daysLeft}d</b>
                </span>
              ))}
            </div>
          )}
        <div className={'card' + (side === 'harm' ? ' harsh' : '')} id="kit" role="region" aria-label="Field kit: change the environment">
          <div className={'pts' + (spent ? ' spent' : '')} key={spent?.key ?? 0} title={`Intervention points refill by ${c.regenPerDay} a day, up to ${c.pointsMax}`}>
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <circle cx="24" cy="24" r={R} className="track" />
              <circle cx="24" cy="24" r={R} className="fill" strokeDasharray={`${L * frac} ${L}`} transform="rotate(-90 24 24)" />
            </svg>
            <div className="num" aria-label={`${Math.floor(c.points)} of ${c.pointsMax} points`}><b>{Math.floor(c.points)}</b><span>points</span></div>
            {spent && <span className="pts-cost" aria-hidden="true">−{spent.n}</span>}
          </div>
          {c.stressors && (
            <div className="kitside" role="group" aria-label="Which actions to show">
              <button className={'help' + (side === 'help' ? ' on' : '')} aria-pressed={side === 'help'} title="Actions that help the skinks"
                onClick={() => { if (target) game.cancelTargeting(); setSide('help'); }}>Help</button>
              <button className={'harm' + (side === 'harm' ? ' on' : '')} aria-pressed={side === 'harm'} title="Make conditions harsher, to see which skinks cope best"
                onClick={() => { if (target) game.cancelTargeting(); setSide('harm'); }}>Harder</button>
            </div>
          )}
          <div className="tools" role="toolbar" aria-label={side === 'harm' ? 'Actions that make conditions harder' : 'Actions that help the skinks'}>
            {tools.map(v => (
              <Tool key={v.kind} v={v} armed={ui.targeting === v.kind} inUse={c.active.some(a => a.kind === v.kind)}
                onPeek={setPeek} onPick={() => game.chooseIntervention(v.kind)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Tool({ v, armed, inUse, onPeek, onPick }: { v: InterventionView; armed: boolean; inUse: boolean; onPeek: (k: InterventionKind | null) => void; onPick: () => void }) {
  const cls = 'tool' + (v.available ? '' : ' off') + (armed ? ' armed' : '') + (!v.affordable ? ' poor' : '');
  return (
    <button className={cls} aria-pressed={v.targetsHabitat ? armed : undefined} aria-disabled={!v.available}
      aria-label={`${v.label}, ${v.cost} points${v.blocked ? '. ' + v.blocked : ''}`}
      onPointerEnter={() => onPeek(v.kind)} onPointerLeave={() => onPeek(null)} onFocus={() => onPeek(v.kind)} onBlur={() => onPeek(null)}
      onClick={onPick}>
      {v.cooldownDaysLeft > 0 && <span className="cd" style={{ ['--p' as string]: v.cooldownFraction }} />}
      {Icon[v.kind]()}
      <span className="nm2">{SHORT[v.kind]}</span>
      {v.cooldownDaysLeft > 0 ? <span className="cost wait">{v.cooldownDaysLeft}d</span> : <span className="cost">{v.cost}</span>}
      {inUse && <span className="live" aria-hidden="true" />}
    </button>
  );
}

function Tip({ v, active }: { v: InterventionView; active: UiState['controls']['active'] }) {
  return (
    <div className={'card tip' + (v.effect === 'harm' ? ' harsh' : '')} role="tooltip">
      <div className="tiphead"><h3>{v.label}</h3><span className="meta">{(v.effect === 'harm' ? HARSH_TIER : TIER)[v.tier]} · {v.cost} points</span></div>
      <p>{v.description}</p>
      {v.effect === 'harm' && <p className="meta why">Harder conditions change which skinks survive and breed, never their genes. Your field notes will compare who coped best.</p>}
      <p className="meta">{v.targetsHabitat ? 'Choose a habitat' : 'Whole island'} · lasts {v.durationDays} {v.durationDays === 1 ? 'day' : 'days'} · rest {v.cooldownDays} days between uses</p>
      {active.length > 0 && <p className="meta now">In effect: {active.map(a => `${a.habitatName ?? 'island'} (${a.daysLeft} days left)`).join(', ')}</p>}
      {v.blocked && <p className="blocked">{v.blocked}</p>}
    </div>
  );
}

function TargetBar({ game, ui, v }: { game: Game; ui: UiState; v: InterventionView }) {
  const m = METRIC[v.kind];
  return (
    <div className={'card tip targetbar' + (v.effect === 'harm' ? ' harsh' : '')} role="dialog" aria-label={`Choose a habitat for ${v.label}`}>
      <div className="tiphead">
        <h3>{v.label}</h3>
        <span className="meta">{ui.hoverHabitat ? <>on the <b>{ui.controls.habitats.find(h => h.id === ui.hoverHabitat)?.name.toLowerCase()}</b>? Click to confirm</> : 'Click a habitat on the island'}</span>
        <button className="x" aria-label="Cancel" title="Cancel (Esc)" onClick={() => game.cancelTargeting()}><Icon.close /></button>
      </div>
      <div className="chips">
        {ui.controls.habitats.map(h => (
          <button key={h.id} className={'chip' + (ui.hoverHabitat === h.id ? ' on' : '')}
            onPointerEnter={() => game.setHoverHabitat(h.id)} onPointerLeave={() => game.setHoverHabitat(null)}
            onFocus={() => game.setHoverHabitat(h.id)} onBlur={() => game.setHoverHabitat(null)}
            onClick={() => game.intervene(v.kind, h.id)}>
            <span className="cn">{h.name}</span>
            {m && <span className="cm"><span className="bar"><i style={{ width: `${Math.round(Math.min(1, m.read(h)) * 100)}%` }} /></span>{m.label}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
