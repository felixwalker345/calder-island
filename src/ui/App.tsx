import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Game, type UiState } from '../core/game';
import { Toolbar } from './Toolbar';
import { Inspector } from './Inspector';
import { PopulationCard } from './PopulationCard';
import { FieldKit } from './FieldKit';
import { SandboxPanel } from './SandboxPanel';
import { EditorPanel } from './EditorPanel';
import { ResearchPanel, type ResearchTab } from '../research/ResearchPanel';
import { Briefing, LeaveDialog, ObjectivesCard, ScenarioResult, TitleScreen } from './Campaign';
import { EndSummaryCard } from './EndSummary';
import { JournalNote } from '../research/JournalTab';
import { sound } from '../audio/sound';
import { Tutorial } from './Tutorial';
import { tourSeen } from '../tutorial/tour';
import { busiestHabitat, type IslandView } from '../research/SelectionTab';
import type { SelectionHabitat } from '../research/selectionStats';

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
      if (import.meta.env.DEV) Object.assign(window, { game: g, sound }); // for poking at runs from the console
      cleanup = () => { detach(); g.stop(); };
    }, 30);
    let cleanup = () => clearTimeout(t);
    return () => cleanup();
  }, []);
  // a soft tick for every button press in the interface
  useEffect(() => {
    const tick = (e: MouseEvent) => { if ((e.target as HTMLElement).closest('button:not([disabled]):not([aria-disabled=true])')) sound.cue('click'); };
    document.addEventListener('click', tick, true); return () => document.removeEventListener('click', tick, true);
  }, []);
  const ui = useSyncExternalStore(game ? game.subscribe : noopSub, game ? game.getUi : () => EMPTY);
  const [research, setResearch] = useState(false);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [tab, setTab] = useState<ResearchTab>('population');
  const [selHabitat, setSelHabitat] = useState<SelectionHabitat>('grassland');
  const island = useMemo<IslandView | null>(() => game && { contextIn: h => game.env.fitnessContextIn(h), organisms: () => game.sim.organisms }, [game]);
  useEffect(() => { document.body.classList.toggle('research-open', research); }, [research]);
  const openResearch = (t?: ResearchTab, h?: SelectionHabitat) => {
    if (t) setTab(t);
    if (t === 'selection' && game) setSelHabitat(h ?? busiestHabitat(game.sim.organisms));
    setResearch(true); setSandboxOpen(false); setEditorOpen(false);
  };
  useEffect(() => { if (research) game?.researchOpened(); }, [research, game]);
  const [leaving, setLeaving] = useState(false);
  /** The scenario result the player chose to close ("keep watching"). */
  const [reviewed, setReviewed] = useState<string | null>(null);
  const runKey = ui.campaign ? `${ui.campaign.scenario.id}:${ui.campaign.status}` : null;
  // a new run (title, sandbox or scenario) starts with every panel closed
  const run = game?.sim;
  useEffect(() => { setResearch(false); setSandboxOpen(false); setEditorOpen(false); setLeaving(false); setReviewed(null); }, [run]);
  // the opening tour, the first time a student opens an island (or after "How to play" on the title screen)
  const [touring, setTouring] = useState(false);
  useEffect(() => { setTouring(ui.screen === 'game' && !tourSeen()); }, [run, ui.screen]);
  const showTour = touring && game && ui.screen === 'game' && ui.campaign?.status !== 'briefing' && !ui.extinct && !leaving;
  useEffect(() => { if (showTour) { setResearch(false); setSandboxOpen(false); setEditorOpen(false); } }, [showTour]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey || document.getElementById('titlescreen')) return;
      if ((e.key === 'r' || e.key === 'R') && !document.querySelector('.tour')) { setResearch(v => !v); setSandboxOpen(false); }
      else if (e.key === 'm' || e.key === 'M') sound.setMuted(!sound.isMuted());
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
    // on phones the sheets (inspector, notebook, sandbox) rise from the bottom: keep the island visible above them,
    // and below the title and toolbar rows
    const vh = window.innerHeight;
    const bottom = wide ? 0 : Math.max(72, open ? vh * 0.48 : 0, research ? vh * 0.6 : 0, sandboxOpen ? vh * 0.5 : 0, editorOpen ? vh * 0.62 : 0);
    game.setPanels(open && wide ? 334 : 0, bottom, wide ? 0 : 118);
  }, [game, ui.selectedId != null, wide, research, sandboxOpen, editorOpen]);

  return (
    <>
      <canvas ref={canvas} id="world" className={ui.screen === 'title' ? 'attract' : undefined} aria-label="Calder Island. Click a skink to inspect it." role="img" />
      {!game && <div id="loading">Painting the island…</div>}
      {game && ui.screen === 'title' && <TitleScreen game={game} ui={ui} />}
      {game && ui.screen === 'game' && <>
        <div className="card" id="title">
          <h1>Calder Island</h1>
          <p><b>{cap(ui.season)}, day {ui.dayOfSeason}</b> · year {ui.year}{ui.mode === 'sandbox' && <span className="modetag">Sandbox</span>}</p>
          {wide && ui.campaign && ui.campaign.status !== 'briefing' && <ObjectivesCard c={ui.campaign} compact={inspecting} />}
        </div>
        {!wide && ui.campaign && ui.campaign.status !== 'briefing' && !inspecting && !research && <div className="card" id="goals-m"><ObjectivesCard c={ui.campaign} compact collapsible /></div>}
        <Toolbar game={game} ui={ui} onLeave={() => setLeaving(true)} sandboxOpen={sandboxOpen} toggleSandbox={() => { setSandboxOpen(o => !(o || editorOpen)); setEditorOpen(false); setResearch(false); }} />
        {inspecting && !(research && !wide) && <Inspector game={game} ui={ui} onCompare={h => openResearch('selection', h)} />}
        {ui.mode === 'sandbox' && sandboxOpen && !research && <SandboxPanel game={game} ui={ui} onClose={() => setSandboxOpen(false)} onEditor={() => { setSandboxOpen(false); setEditorOpen(true); }} />}
        {ui.mode === 'sandbox' && editorOpen && !research && <EditorPanel game={game} onClose={() => setEditorOpen(false)} />}
        {!ui.extinct && !(research && !wide) && (wide ? !editorOpen : (!inspecting && !((sandboxOpen || editorOpen) && ui.mode === 'sandbox'))) && <FieldKit game={game} ui={ui} shift={inspecting && wide ? 350 : 246} />}
        {!research && <PopulationCard ui={ui} onResearch={() => openResearch()} />}
        {!research && !ui.extinct && !editorOpen && !(sandboxOpen && !wide) && !(inspecting && !wide) && <JournalNote log={game.research} onRead={() => openResearch('journal')} />}
        {research && <ResearchPanel log={game.research} tab={tab} setTab={setTab} onClose={() => setResearch(false)} island={island!} habitat={selHabitat} setHabitat={setSelHabitat} />}
        <div className="toasts" aria-live="polite">{ui.toasts.map(t => <div key={t.id} className={'card toast ' + t.tone}>{t.text}</div>)}</div>
        {ui.extinct && !research && game.summary() && <EndSummaryCard game={game} ui={ui} s={game.summary()!} onNotes={() => openResearch('timeline')} />}
        {ui.campaign?.status === 'briefing' && <Briefing game={game} c={ui.campaign} />}
        {(ui.campaign?.status === 'won' || ui.campaign?.status === 'failed') && reviewed !== runKey && !research && (
          <ScenarioResult game={game} c={ui.campaign} onReview={() => { setReviewed(runKey); game.setSpeed(1); }} />
        )}
        {showTour && <Tutorial game={game} ui={ui} onDone={() => setTouring(false)} />}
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
