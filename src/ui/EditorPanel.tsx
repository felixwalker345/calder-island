import { useMemo, useRef, useState } from 'react';
import type { Game } from '../core/game';
import { GROUPS, PARAMS, isChanged, type GroupId, type Param } from '../tuning';
import { Icon } from './icons';

/** Short, readable number for a value of this parameter. */
function fmt(p: Param, v: number): string {
  if (p.integer) return String(Math.round(v));
  const d = p.step >= 1 ? 0 : Math.min(5, Math.max(1, Math.ceil(-Math.log10(p.step))));
  return String(+v.toFixed(d));
}

/**
 * The environment editor (sandbox only): every tuning value with a plain
 * label, its range and default. Changes apply to the open island at once.
 */
export function EditorPanel({ game, onClose }: { game: Game; onClose: () => void }) {
  const t = game.tuning;
  const [group, setGroup] = useState<GroupId>('breeding');
  const [query, setQuery] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [chosen, setChosen] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [, bump] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const run = { sim: game.sim, env: game.env };
  const refresh = () => { bump(n => n + 1); game.tuningChanged(); };

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => PARAMS.filter(p =>
    (q ? `${p.label} ${p.section ?? ''} ${p.help ?? ''}`.toLowerCase().includes(q) : p.group === group) && (!changedOnly || isChanged(p)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [q, group, changedOnly, t.changedCount]);
  const sections: [string, Param[]][] = [];
  for (const p of shown) {
    const s = (q ? `${GROUPS.find(g => g.id === p.group)!.label} · ` : '') + (p.section ?? '');
    const last = sections[sections.length - 1];
    if (last && last[0] === s) last[1].push(p); else sections.push([s, [p]]);
  }
  const counts = useMemo(() => Object.fromEntries(GROUPS.map(g => [g.id, PARAMS.filter(p => p.group === g.id && isChanged(p)).length])),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [t.changedCount, t.current]);

  const set = (p: Param, v: number) => { t.set(p.id, v, run); refresh(); };
  const say = (s: string) => { setNote(s); setTimeout(() => setNote(n => (n === s ? null : n)), 4000); };

  const download = () => {
    const name = presetName.trim() || chosen || 'Calder Island tuning';
    const blob = new Blob([t.exportCurrent(name)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name.replace(/[^\w -]+/g, '').replace(/\s+/g, '-').toLowerCase() + '.json';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = t.importFile(await f.text());
      setChosen(r.name); refresh();
      say(`Added preset “${r.name}”.${r.skipped ? ` ${r.skipped} value${r.skipped === 1 ? '' : 's'} this game doesn't have ${r.skipped === 1 ? 'was' : 'were'} skipped.` : ''} Press Load to use it.`);
    } catch (e) { say((e as Error).message); }
    if (file.current) file.current.value = '';
  };

  const groupInfo = GROUPS.find(g => g.id === group)!;
  return (
    <div className="card" id="editor" role="region" aria-label="Environment editor">
      <div className="sbhead">
        <div>
          <h2>Environment editor</h2>
          <p className="meta">Every number behind the island. Changes apply now, on sandbox islands only. Scenarios always use the defaults.</p>
        </div>
        <button className="x" aria-label="Close the editor" title="Close" onClick={onClose}><Icon.close /></button>
      </div>

      <div className="ed-tools">
        <input type="search" placeholder="Search values" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search values" />
        <label className="ed-check"><input type="checkbox" checked={changedOnly} onChange={e => setChangedOnly(e.target.checked)} /> Changed only</label>
      </div>
      {!q && (
        <div className="ed-tabs" role="tablist" aria-label="Groups">
          {GROUPS.map(g => (
            <button key={g.id} role="tab" aria-selected={g.id === group} className={g.id === group ? 'on' : ''} onClick={() => setGroup(g.id)}>
              {g.label}{counts[g.id] ? <em>{counts[g.id]}</em> : null}
            </button>
          ))}
        </div>
      )}
      {!q && <p className="meta ed-blurb">{groupInfo.blurb}</p>}

      <div className="ed-list">
        {sections.length === 0 && <p className="meta">{changedOnly ? 'Nothing changed here yet.' : 'No values match.'}</p>}
        {sections.map(([name, ps]) => (
          <section key={name} aria-label={name || groupInfo.label}>
            {name && <h3>{name}</h3>}
            {ps.map(p => <Row key={p.id} p={p} onSet={v => set(p, v)} onReset={() => { t.reset(p.id, run); refresh(); }} />)}
          </section>
        ))}
      </div>

      <details className="ed-presets" aria-label="Presets" open={!!note || undefined}>
        <summary>Presets, files and reset all{t.changedCount > 0 && <em>{t.changedCount} changed</em>}</summary>
        <div className="ed-row">
          <select value={chosen} onChange={e => setChosen(e.target.value)} aria-label="Saved presets">
            <option value="">{t.presetNames.length ? 'Choose a preset…' : 'No presets saved yet'}</option>
            {t.presetNames.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <button className="ghost" disabled={!chosen} onClick={() => { if (t.loadPreset(chosen, run)) { refresh(); say(`Loaded “${chosen}”.`); } }}>Load</button>
          <button className="ghost" disabled={!chosen} onClick={() => { t.deletePreset(chosen); setChosen(''); refresh(); }}>Delete</button>
        </div>
        <div className="ed-row">
          <input type="text" maxLength={40} placeholder="Name for these values" value={presetName} onChange={e => setPresetName(e.target.value)} aria-label="Preset name" />
          <button className="ghost" onClick={() => { const n = t.savePreset(presetName); setChosen(n); setPresetName(''); refresh(); say(`Saved “${n}” with ${t.changedCount} changed value${t.changedCount === 1 ? '' : 's'}.`); }}>Save</button>
        </div>
        <div className="ed-row">
          <button className="ghost" onClick={download}>Export file</button>
          <button className="ghost" onClick={() => file.current?.click()}>Import file</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={e => upload(e.target.files?.[0])} />
          <button className="ghost" disabled={t.changedCount === 0} onClick={() => { t.reset(null, run); refresh(); say('Every value is back to its default.'); }}>Reset all</button>
        </div>
      </details>
      {note && <p className="meta ed-note" role="status">{note}</p>}
    </div>
  );
}

function Row({ p, onSet, onReset }: { p: Param; onSet: (v: number) => void; onReset: () => void }) {
  const v = p.get();
  const changed = isChanged(p);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => { if (draft != null) { const n = parseFloat(draft); if (Number.isFinite(n)) onSet(n); setDraft(null); } };
  return (
    <div className={'ed-param' + (changed ? ' changed' : '')}>
      <div className="ed-top">
        <span className="ed-label" title={p.help}>{p.label}{p.newIslandOnly && <i className="ed-new" title="Takes effect on a new island"> · new island</i>}</span>
        <span className="ed-val">
          <input type="number" inputMode="decimal" value={draft ?? fmt(p, v)} step={p.step} min={p.min} max={p.max}
            aria-label={`${p.label} value`} onChange={e => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }} />
          {p.unit && <small>{p.unit}</small>}
        </span>
      </div>
      <input type="range" min={p.min} max={p.max} step={p.step} value={v} aria-label={p.label}
        aria-valuetext={`${fmt(p, v)}${p.unit ? ' ' + p.unit : ''}`} onChange={e => onSet(+e.target.value)} />
      <div className="ed-foot">
        <span>{fmt(p, p.min)}</span>
        <span className="ed-def">{changed
          ? <button className="link" onClick={onReset} title="Back to the default">Default {fmt(p, p.default)} · reset</button>
          : <>Default</>}</span>
        <span>{fmt(p, p.max)}</span>
      </div>
      {p.help && <p className="ed-help">{p.help}</p>}
    </div>
  );
}
