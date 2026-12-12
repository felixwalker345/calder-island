import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Game, type UiState } from '../core/game';
import { Toolbar } from './Toolbar';
import { Inspector } from './Inspector';
import { PopulationCard } from './PopulationCard';
import { FieldKit } from './FieldKit';
import { SandboxPanel } from './SandboxPanel';
import { ResearchPanel, type ResearchTab } from '../research/ResearchPanel';

const EMPTY = { version: 0 } as UiState;

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  useEffect(() => {
    // let the loading message paint before the island is baked
    const t = setTimeout(() => {
      const g = new Game(canvas.current!);
      const detach = g.attachInput(canvas.current!);
      g.start(); setGame(g);
      cleanup = () => { detach(); g.stop(); };
    }, 30);
    let cleanup = () => clearTimeout(t);
    return () => cleanup();
  }, []);
  const ui = useSyncExternalStore(game ? game.subscribe : noopSub, game ? game.getUi : () => EMPTY);
  const [research, setResearch] = useState(false);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [tab, setTab] = useState<ResearchTab>('population');
  useEffect(() => { document.body.classList.toggle('research-open', research); }, [research]);
  const openResearch = (t?: ResearchTab) => { if (t) setTab(t); setResearch(true); setSandboxOpen(false); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'r' || e.key === 'R') { setResearch(v => !v); setSandboxOpen(false); }
      else if (e.key === 'Escape') setResearch(false);
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  // keep the island clear of the inspector panel
  const wide = useWide();
  const inspecting = ui.selectedId != null;
  useLayoutEffect(() => {
    if (!game) return;
    const open = ui.selectedId != null;
    // on phones the notebook is a bottom sheet: keep the island visible above it
    const bottom = Math.max(open && !wide ? window.innerHeight * 0.48 : 0, research && !wide ? window.innerHeight * 0.6 : 0);
    game.setPanels(open && wide ? 334 : 0, bottom);
  }, [game, ui.selectedId != null, wide, research]);

  return (
    <>
      <canvas ref={canvas} id="world" aria-label="Wren Island. Click a skink to inspect it." role="img" />
      {!game && <div id="loading">Painting the island…</div>}
      {game && <>
        <div className="card" id="title">
          <h1>Wren Island</h1>
          <p><b>{cap(ui.season)}, day {ui.dayOfSeason}</b> · year {ui.year}</p>
        </div>
        <Toolbar game={game} ui={ui} sandboxOpen={sandboxOpen} toggleSandbox={() => { setSandboxOpen(o => !o); setResearch(false); }} />
        {inspecting && !(research && !wide) && <Inspector game={game} ui={ui} />}
        {ui.mode === 'sandbox' && sandboxOpen && !research && <SandboxPanel game={game} ui={ui} onClose={() => setSandboxOpen(false)} />}
        {!ui.extinct && !(research && !wide) && (wide || !inspecting) && <FieldKit game={game} ui={ui} shift={inspecting && wide ? 350 : 246} />}
        {!research && <PopulationCard ui={ui} onResearch={() => openResearch()} />}
        {research && <ResearchPanel log={game.research} tab={tab} setTab={setTab} onClose={() => setResearch(false)} />}
        <div className="toasts" aria-live="polite">{ui.toasts.map(t => <div key={t.id} className={'card toast ' + t.tone}>{t.text}</div>)}</div>
        {ui.extinct && !research && (
          <div className="card" id="extinct" role="dialog" aria-label="Extinction">
            <h2>The skinks of Wren Island are gone</h2>
            <p>The population reached zero on day {ui.day}. Your research notebook still has the full record of what happened.</p>
            <div className="row">
              <button className="secondary" onClick={() => openResearch('timeline')}>Read the field notes</button>
              <button className="primary" onClick={() => { game.restart(); setResearch(false); }}>Start a new island</button>
            </div>
          </div>
        )}
      </>}
    </>
  );
}
const noopSub = () => () => {};
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : '');
function useWide() {
  const [w, setW] = useState(() => window.innerWidth > 760);
  useEffect(() => { const f = () => setW(window.innerWidth > 760); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return w;
}
