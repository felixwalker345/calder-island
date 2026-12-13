import { useEffect, useRef } from 'react';
import { CAUSE, type Game, type UiState } from '../core/game';
import { STATE_LABEL } from '../organisms/lifecycle';
import { DAYS_PER_YEAR } from '../simulation/types';
import { Icon } from './icons';
import { compareTraits, groundWords, variantOf, type TraitLocus, type TraitVerdict } from '../environment';
import { HABITATS } from '../environment/config';
import type { LandHabitat } from '../environment/types';
import type { SelectionHabitat } from '../research/selectionStats';

const STAGE: Record<string, string> = { egg: 'Egg', hatchling: 'Hatchling', juvenile: 'Juvenile', adult: 'Adult', elder: 'Elder' };
const tag = (id: number) => 'No. ' + String(id).padStart(2, '0');
const pair = (p: readonly string[]) => [...p].sort((a, b) => (a === a.toUpperCase() ? 0 : 1) - (b === b.toUpperCase() ? 0 : 1)).join('');

export function Inspector({ game, ui, onCompare }: { game: Game; ui: UiState; onCompare: (h: SelectionHabitat) => void }) {
  const pc = useRef<HTMLCanvasElement>(null);
  useEffect(() => { game.portrait = pc.current; return () => { game.portrait = null; }; }, [game]);
  const o = game.organism(ui.selectedId);
  if (!o) return null;
  const ph = o.phenotype;
  const kids = o.offspringIds;
  const hatched = kids.filter(k => game.organism(k)?.stage !== 'egg').length;
  // how well each trait suits the spot it is standing on, by the same rules the simulation uses
  const cond = o.alive && o.stage !== 'egg' ? game.env.conditionsAt(o.pos.x, o.pos.y) : null;
  const verdicts = cond && cond.habitat !== 'sea' ? compareTraits(cond) : null;
  const fit = (l: TraitLocus) => verdicts ? fitOf(verdicts[l === 'G' ? 0 : l === 'L' ? 1 : 2], variantOf(ph, l)) : null;
  const mainHabitat = cond && cond.habitat !== 'sea' && cond.habitat !== 'beach' ? cond.habitat as SelectionHabitat : null;
  return (
    <div className="card" id="inspector">
      <canvas ref={pc} id="portrait" aria-hidden="true" />
      <button id="close" aria-label="Close inspector" title="Close" onClick={() => game.select(null)}><Icon.close /></button>
      <div className="nm">
        <h2>Skink {tag(o.id)}</h2>
        <span className="meta">{o.sex === 'female' ? 'Female' : 'Male'} · {STAGE[o.stage]} · {(o.ageDays / DAYS_PER_YEAR).toFixed(1)} yrs · generation {o.generation}</span>
      </div>
      {o.alive ? <p className="doing">{STATE_LABEL[o.state] ?? o.state}{o.gravidBy != null ? ' · carrying eggs' : ''}</p>
        : <p className="doing dead">Died on day {Math.floor(o.deathDay ?? 0)} ({CAUSE[o.deathCause ?? 'exposure']}){o.deathNote && <span className="why">{o.deathNote}</span>}</p>}
      <div className="bars">
        <label>Health<span className="bar"><i style={{ width: `${Math.round(o.health * 100)}%` }} /></span></label>
        <label>Energy<span className="bar en"><i style={{ width: `${Math.round(o.energy * 100)}%` }} /></span></label>
      </div>
      <table>
        <thead><tr><th>Gene</th><th className="c">Genotype</th><th className="r">Phenotype</th>{verdicts && <th className="r">Here</th>}</tr></thead>
        <tbody>
          <tr><td>Pigmentation</td><td className="g">{pair(o.genotype.G)}</td><td className="r"><span className={'sw ' + ph.colour} />{ph.colour === 'green' ? 'Green' : 'Brown'}</td>{verdicts && <FitCell f={fit('G')!} />}</tr>
          <tr><td>Body size</td><td className="g">{pair(o.genotype.L)}</td><td className="r">{ph.size === 'large' ? 'Large' : 'Small'}</td>{verdicts && <FitCell f={fit('L')!} />}</tr>
          <tr><td>Tail length</td><td className="g">{pair(o.genotype.T)}</td><td className="r">{ph.tail === 'long' ? 'Long' : 'Short'}</td>{verdicts && <FitCell f={fit('T')!} />}</tr>
        </tbody>
      </table>
      {verdicts && cond && (
        <div className="fit">
          <p className="fit-where">Standing in {HABITATS[cond.habitat as LandHabitat].name.toLowerCase()}, on {groundWords(cond)}:</p>
          <ul>
            {(['G', 'L', 'T'] as TraitLocus[]).map(l => { const f = fit(l)!; return f.kind === 'even' ? null : <li key={l} className={f.kind}>{f.line}</li>; })}
          </ul>
          {(['G', 'L', 'T'] as TraitLocus[]).every(l => fit(l)!.kind === 'even') && <p className="fit-even">Right here, none of its traits makes much difference to its chances.</p>}
          <p className="fit-foot">Traits change its chances, not its genes. {mainHabitat && <button className="link" onClick={() => onCompare(mainHabitat)}>Compare habitats</button>}</p>
        </div>
      )}
      <div className="fam">
        {o.motherId != null && o.fatherId != null ? <>Parents: <Link game={game} id={o.motherId} /> and <Link game={game} id={o.fatherId} /></> : <>Parents: founder of the colony</>}
        <br />
        {kids.length ? <>Offspring ({hatched} hatched{kids.length > hatched ? `, ${kids.length - hatched} eggs` : ''}): {kids.slice(-8).map(k => <Link key={k} game={game} id={k} />)}{kids.length > 8 ? ' …' : ''}</> : <>Offspring: none yet</>}
      </div>
    </div>
  );
}

function Link({ game, id }: { game: Game; id: number }) { return <button className="link" onClick={() => game.select(id, true)}>{tag(id)}</button>; }

type Fit = { kind: 'helps' | 'hurts' | 'even'; line: string };
const FORM_WORD: Record<string, string> = { green: 'Green skin', brown: 'Brown skin', large: 'A large body', small: 'A small body', long: 'A long tail', short: 'A short tail' };

/** Whether a skink's form of a trait helps or hurts it here, with the main reason. */
function fitOf(v: TraitVerdict, form: string): Fit {
  if (v.favoured == null) return { kind: 'even', line: '' };
  const helps = v.forms[v.favoured] === form;
  const first = v.reason.split(/(?<=\.)\s/)[0].replace(/^(Camouflage|Heat|Cold|Fire): /, '');
  const why = first[0].toUpperCase() + first.slice(1);
  return { kind: helps ? 'helps' : 'hurts', line: `${FORM_WORD[form]} ${helps ? 'helps' : 'is a handicap'} here. ${why}` };
}

function FitCell({ f }: { f: Fit }) {
  const label = f.kind === 'helps' ? 'Helps' : f.kind === 'hurts' ? 'Hurts' : 'Even';
  return <td className="r"><span className={'fitchip ' + f.kind} title={f.line || 'Makes little difference here'}>{label}</span></td>;
}
