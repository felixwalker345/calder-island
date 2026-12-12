/**
 * The opening tour: a few coach marks over the live island. A soft spotlight
 * picks out each part of the interface, and the card beside it says what it
 * is for. The island is paused while the tour runs and starts when it ends.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Game, UiState } from '../core/game';
import { TOUR, markTourSeen, placeCard } from '../tutorial/tour';

type Box = { left: number; top: number; width: number; height: number };

export function Tutorial({ game, ui, onDone }: { game: Game; ui: UiState; onDone: () => void }) {
  const [i, setI] = useState(0);
  const step = TOUR[i];
  const last = i === TOUR.length - 1;
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // hold the island still while the student looks around
  useEffect(() => { game.setSpeed(0); }, [game]);

  const finish = () => { markTourSeen(); game.setSpeed(1); onDone(); };
  const next = () => (last ? finish() : setI(i + 1));

  // entering a step
  useEffect(() => {
    if (step.deselect && game.getUi().selectedId != null) game.select(null);
    primary.current?.focus({ preventScroll: true });
  }, [step, game]);

  // the skink step moves on by itself once a skink is picked
  useEffect(() => { if (step.waitForSelect && ui.selectedId != null) setI(n => n + 1); }, [step, ui.selectedId]);

  // follow the target as panels open, close and resize
  useLayoutEffect(() => {
    let raf = 0;
    const measure = () => {
      const el = step.target ? document.querySelector(step.target) : null;
      const r = el?.getBoundingClientRect();
      const b = r && r.width > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
      setBox(o => (same(o, b) ? o : b));
      const c = card.current;
      if (c) {
        const p = placeCard(b, { width: c.offsetWidth, height: c.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
        setPos(o => (o && o.left === p.left && o.top === p.top ? o : p));
      }
      raf = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(raf);
  }, [step]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); finish(); } };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  });

  const pad = 6;
  return (
    <div className="tour" data-step={step.id}>
      {box && <div className="tour-spot" style={{ left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2 }} />}
      <div ref={card} className="card tour-card" role="dialog" aria-modal="false" aria-labelledby="tour-h" aria-describedby="tour-p"
        style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}>
        <p className="kicker">How to play · {i + 1} of {TOUR.length}</p>
        <h2 id="tour-h">{step.title}</h2>
        <p id="tour-p">{step.text}</p>
        <div className="tour-dots" aria-hidden="true">{TOUR.map((s, n) => <i key={s.id} className={n === i ? 'on' : n < i ? 'done' : ''} />)}</div>
        <div className="row">
          {!last && <button className="link tour-skip" onClick={finish}>Skip tour</button>}
          {i > 0 && !last && !step.waitForSelect && !TOUR[i - 1].waitForSelect && <button className="secondary" onClick={() => setI(i - 1)}>Back</button>}
          {step.waitForSelect
            ? <button ref={primary} className="secondary" onClick={() => game.pickSkink()}>Pick one for me</button>
            : <button ref={primary} className="primary" onClick={next}>{last ? 'Start watching' : i === 0 ? 'Show me' : 'Next'}</button>}
        </div>
      </div>
    </div>
  );
}

function same(a: Box | null, b: Box | null) {
  return a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);
}
