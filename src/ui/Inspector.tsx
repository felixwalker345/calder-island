import { useEffect, useRef } from 'react';
import { CAUSE, type Game, type UiState } from '../core/game';
import { STATE_LABEL } from '../organisms/lifecycle';
import { DAYS_PER_YEAR } from '../simulation/types';
import { Icon } from './icons';

const STAGE: Record<string, string> = { egg: 'Egg', hatchling: 'Hatchling', juvenile: 'Juvenile', adult: 'Adult', elder: 'Elder' };
const tag = (id: number) => 'No. ' + String(id).padStart(2, '0');
const pair = (p: readonly string[]) => [...p].sort((a, b) => (a === a.toUpperCase() ? 0 : 1) - (b === b.toUpperCase() ? 0 : 1)).join('');

export function Inspector({ game, ui }: { game: Game; ui: UiState }) {
  const pc = useRef<HTMLCanvasElement>(null);
  useEffect(() => { game.portrait = pc.current; return () => { game.portrait = null; }; }, [game]);
  const o = game.organism(ui.selectedId);
  if (!o) return null;
  const ph = o.phenotype;
  const kids = o.offspringIds;
  const hatched = kids.filter(k => game.organism(k)?.stage !== 'egg').length;
  return (
    <div className="card" id="inspector">
      <canvas ref={pc} id="portrait" aria-hidden="true" />
      <button id="close" aria-label="Close inspector" title="Close" onClick={() => game.select(null)}><Icon.close /></button>
      <div className="nm">
        <h2>Skink {tag(o.id)}</h2>
        <span className="meta">{o.sex === 'female' ? 'Female' : 'Male'} · {STAGE[o.stage]} · {(o.ageDays / DAYS_PER_YEAR).toFixed(1)} yrs · generation {o.generation}</span>
      </div>
      {o.alive ? <p className="doing">{STATE_LABEL[o.state] ?? o.state}{o.gravidBy != null ? ' · carrying eggs' : ''}</p>
        : <p className="doing dead">Died on day {Math.floor(o.deathDay ?? 0)} ({CAUSE[o.deathCause ?? 'exposure']})</p>}
      <div className="bars">
        <label>Health<span className="bar"><i style={{ width: `${Math.round(o.health * 100)}%` }} /></span></label>
        <label>Energy<span className="bar en"><i style={{ width: `${Math.round(o.energy * 100)}%` }} /></span></label>
      </div>
      <table>
        <thead><tr><th>Gene</th><th className="c">Genotype</th><th className="r">Phenotype</th></tr></thead>
        <tbody>
          <tr><td>Pigmentation</td><td className="g">{pair(o.genotype.G)}</td><td className="r"><span className={'sw ' + ph.colour} />{ph.colour === 'green' ? 'Green' : 'Brown'}</td></tr>
          <tr><td>Body size</td><td className="g">{pair(o.genotype.L)}</td><td className="r">{ph.size === 'large' ? 'Large' : 'Small'}</td></tr>
          <tr><td>Tail length</td><td className="g">{pair(o.genotype.T)}</td><td className="r">{ph.tail === 'long' ? 'Long' : 'Short'}</td></tr>
        </tbody>
      </table>
      <div className="fam">
        {o.motherId != null && o.fatherId != null ? <>Parents: <Link game={game} id={o.motherId} /> and <Link game={game} id={o.fatherId} /></> : <>Parents: founder of the colony</>}
        <br />
        {kids.length ? <>Offspring ({hatched} hatched{kids.length > hatched ? `, ${kids.length - hatched} eggs` : ''}): {kids.slice(-8).map(k => <Link key={k} game={game} id={k} />)}{kids.length > 8 ? ' …' : ''}</> : <>Offspring: none yet</>}
      </div>
    </div>
  );
}

function Link({ game, id }: { game: Game; id: number }) { return <button className="link" onClick={() => game.select(id, true)}>{tag(id)}</button>; }
