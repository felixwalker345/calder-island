import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Game, type UiState } from '../core/game';
import { Toolbar } from './Toolbar';
import { Inspector } from './Inspector';
import { PopulationCard } from './PopulationCard';
import { FieldKit } from './FieldKit';
import { SandboxPanel } from './SandboxPanel';
import { ResearchPanel, type ResearchTab } from '../research/ResearchPanel';
import { Briefing, LeaveDialog, ObjectivesCard, ScenarioResult, TitleScreen } from './Campaign';
import { EndSummaryCard } from './EndSummary';
import { JournalNote } from '../research/JournalTab';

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
      if (import.meta.env.DEV) (window as unknown as { game: Game }).game = g; // for poking at runs from the console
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
  useEffect(() => { if (research) game?.researchOpened(); }, [research, game]);
  const [leaving, setLeaving] = useState(false);
  /** The scenario result the player chose to close ("keep watching"). */
  const [reviewed, setReviewed] = useState<string | null>(null);
  const runKey = ui.campaign ? `${ui.campaign.scenario.id}:${ui.campaign.status}` : null;
  // a new run (title, sandbox or scenario) starts with every panel closed
  const run = game?.sim;
  useEffect(() => { setResearch(false); setSandboxOpen(false); setLeaving(false); setReviewed(null); }, [run]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey || document.getElementById('titlescreen')) return;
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
      <canvas ref={canvas} id="world" className={ui.screen === 'title' ? 'attract' : undefined} aria-label="Wren Island. Click a skink to inspect it." role="img" />
      {!game && <div id="loading">Painting the island…</div>}
      {game && ui.screen === 'title' && <TitleScreen game={game} ui={ui} />}
      {game && ui.screen === 'game' && <>
        <div className="card" id="title">
          <h1>Wren Island</h1>
          <p><b>{cap(ui.season)}, day {ui.dayOfSeason}</b> · year {ui.year}{ui.mode === 'sandbox' && <span className="modetag">Sandbox</span>}</p>
          {wide && ui.campaign && ui.campaign.status !== 'briefing' && <ObjectivesCard c={ui.campaign} compact={inspecting} />}
        </div>
        {!wide && ui.campaign && ui.campaign.status !== 'briefing' && !inspecting && !research && <div className="card" id="goals-m"><ObjectivesCard c={ui.campaign} compact collapsible /></div>}
        <Toolbar game={game} ui={ui} onLeave={() => setLeaving(true)} sandboxOpen={sandboxOpen} toggleSandbox={() => { setSandboxOpen(o => !o); setResearch(false); }} />
        {inspecting && !(research && !wide) && <Inspector game={game} ui={ui} />}
        {ui.mode === 'sandbox' && sandboxOpen && !research && <SandboxPanel game={game} ui={ui} onClose={() => setSandboxOpen(false)} />}
        {!ui.extinct && !(research && !wide) && (wide || !inspecting) && <FieldKit game={game} ui={ui} shift={inspecting && wide ? 350 : 246} />}
        {!research && <PopulationCard ui={ui} onResearch={() => openResearch()} />}
        {!research && !ui.extinct && <JournalNote log={game.research} onRead={() => openResearch('journal')} />}
        {research && <ResearchPanel log={game.research} tab={tab} setTab={setTab} onClose={() => setResearch(false)} />}
        <div className="toasts" aria-live="polite">{ui.toasts.map(t => <div key={t.id} className={'card toast ' + t.tone}>{t.text}</div>)}</div>
        {ui.extinct && !research && game.summary() && <EndSummaryCard game={game} ui={ui} s={game.summary()!} onNotes={() => openResearch('timeline')} />}
        {ui.campaign?.status === 'briefing' && <Briefing game={game} c={ui.campaign} />}
        {(ui.campaign?.status === 'won' || ui.campaign?.status === 'failed') && reviewed !== runKey && !research && (
          <ScenarioResult game={game} c={ui.campaign} onReview={() => { setReviewed(runKey); game.setSpeed(1); }} />
        )}
        {leaving && <LeaveDialog game={game} ui={ui} onClose={() => setLeaving(false)} />}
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
