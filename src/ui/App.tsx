import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Game, type UiState } from '../core/game';
import { Toolbar } from './Toolbar';
import { Inspector } from './Inspector';
import { PopulationCard } from './PopulationCard';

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

  // keep the island clear of the inspector panel
  const wide = useWide();
  useLayoutEffect(() => {
    if (!game) return;
    const open = ui.selectedId != null;
    game.setPanels(open && wide ? 334 : 0, open && !wide ? window.innerHeight * 0.48 : 0);
  }, [game, ui.selectedId != null, wide]);

  return (
    <>
      <canvas ref={canvas} id="world" aria-label="Wren Island. Click a skink to inspect it." role="img" />
      {!game && <div id="loading">Painting the island…</div>}
      {game && <>
        <div className="card" id="title">
          <h1>Wren Island</h1>
          <p><b>{cap(ui.season)}, day {ui.dayOfSeason}</b> · year {ui.year}</p>
        </div>
        <Toolbar game={game} ui={ui} />
        {ui.selectedId != null && <Inspector game={game} ui={ui} />}
        <PopulationCard ui={ui} />
        <div className="toasts" aria-live="polite">{ui.toasts.map(t => <div key={t.id} className={'card toast ' + t.tone}>{t.text}</div>)}</div>
        {ui.extinct && (
          <div className="card" id="extinct" role="dialog" aria-label="Extinction">
            <h2>The skinks of Wren Island are gone</h2>
            <p>The population reached zero on day {ui.day}. The full end-of-game summary arrives with the research view.</p>
            <button className="primary" onClick={() => game.restart()}>Start a new island</button>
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
