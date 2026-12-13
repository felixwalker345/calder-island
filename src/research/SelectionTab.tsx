/**
 * The notebook's Selection tab: which form of each trait does better in each
 * habitat, why, and what actually happened (survival and breeding by trait).
 */
import { useMemo } from 'react';
import { compareTraits, groundWords, type FitnessContext, type TraitLocus, type TraitVerdict } from '../environment';
import { HABITATS } from '../environment/config';
import type { Organism } from '../simulation/types';
import { DAYS_PER_SEASON, DAYS_PER_YEAR } from '../simulation/types';
import { ALLELE_COLOR } from './ResearchPanel';
import { pct } from './charts';
import { SELECTION_HABITATS, seasonSurvival, youngPerAdult, type Form, type FormCounts, type SelectionHabitat, type SelectionStats } from './selectionStats';

/** What the tab needs from the running island (live conditions and skinks). */
export interface IslandView {
  contextIn(h: SelectionHabitat): FitnessContext;
  organisms(): readonly Organism[];
}

const TRAIT: Record<TraitLocus, { name: string; forms: [Form, Form]; words: [string, string] }> = {
  G: { name: 'Colour', forms: ['green', 'brown'], words: ['Green', 'Brown'] },
  L: { name: 'Body size', forms: ['large', 'small'], words: ['Large', 'Small'] },
  T: { name: 'Tail', forms: ['long', 'short'], words: ['Long tail', 'Short tail'] },
};
const LOCI: TraitLocus[] = ['G', 'L', 'T'];
export const formColor = (l: TraitLocus, i: 0 | 1) => (i === 0 ? ALLELE_COLOR[l].dom : ALLELE_COLOR[l].rec);
const habitatName = (h: SelectionHabitat) => HABITATS[h].name;
const signed = (v: number) => (v >= 0 ? '+' : '−') + Math.round(Math.abs(v) * 100) + '%';

export function SelectionTab({ stats, island, habitat, setHabitat, range, lastDay }: {
  stats: SelectionStats; island: IslandView; habitat: SelectionHabitat; setHabitat: (h: SelectionHabitat) => void;
  range: 'all' | 'year'; lastDay: number;
}) {
  // live verdicts for every habitat (cheap: 8 phenotypes x 4 habitats)
  const verdicts = SELECTION_HABITATS.map(h => ({ h, ctx: island.contextIn(h), v: compareTraits(island.contextIn(h)) }));
  const here = verdicts.find(x => x.h === habitat)!;
  const fromSeason = range === 'year' ? Math.floor((lastDay - DAYS_PER_YEAR) / DAYS_PER_SEASON) + 1 : -Infinity;
  const measured = useMemo(() => stats.totals(habitat, fromSeason), [stats, habitat, fromSeason, lastDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const living = countHere(island.organisms(), habitat);
  const when = range === 'year' ? 'over the last year' : 'since the start';

  return <>
    <p className="r-read">Birds, heat and cold do not change a skink's genes. They change <b>which skinks live long enough to breed</b>. Skinks whose traits suit where they live leave more young, so their alleles become more common.</p>

    <h3>Which form does better where, right now</h3>
    <div className="sel-grid" role="table" aria-label="The form of each trait that does better in each habitat right now">
      <div className="sel-row head" role="row">
        <span role="columnheader" />
        {verdicts.map(x => (
          <button key={x.h} role="columnheader" className={x.h === habitat ? 'on' : ''} aria-pressed={x.h === habitat} onClick={() => setHabitat(x.h)}>{x.h === 'uplands' ? 'Uplands' : habitatName(x.h)}</button>
        ))}
      </div>
      {LOCI.map((l, li) => (
        <div className="sel-row" role="row" key={l}>
          <span role="rowheader">{TRAIT[l].name}</span>
          {verdicts.map(x => {
            const v = x.v[li];
            return (
              <button key={x.h} role="cell" className={'sel-cell' + (x.h === habitat ? ' on' : '')} onClick={() => setHabitat(x.h)}
                aria-label={`${habitatName(x.h)}, ${TRAIT[l].name.toLowerCase()}: ${v.favoured == null ? 'about even' : TRAIT[l].words[v.favoured].toLowerCase() + ' does better'}`}>
                {v.favoured == null ? <span className="sel-even">even</span>
                  : <><i className="sel-dot" style={{ background: formColor(l, v.favoured) }} />{TRAIT[l].words[v.favoured].replace(' tail', '')}</>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
    <p className="sel-note">No form wins everywhere. Tap a habitat to see why. These change with the seasons, droughts and fires.</p>

    <h3>{habitatName(habitat)}: {groundWords(here.ctx)}, {Math.round(here.ctx.temperature)} °C</h3>
    {LOCI.map((l, li) => <TraitCard key={l} l={l} v={here.v[li]} m={measured} living={living} when={when} />)}

    <details className="r-explain"><summary>What does this show?</summary><div>
      <p><b>Predicted now</b> uses the island's rules: how often birds spot each skin against this ground, how heat and cold affect each body size, and how easily each tail escapes. It compares each form's chance of surviving and breeding with the average skink here.</p>
      <p><b>Survived a season</b> and <b>young per adult</b> are counted from what really happened to skinks living here {when}. Chance plays a part too, so with few skinks the measured numbers can disagree with the prediction.</p>
      <p>The gap between two forms is the <b>strength of selection</b>. A bigger gap means the favoured allele spreads faster. Recessive alleles (brown, small, short) can still hide in carriers that look green, large or long-tailed, where birds and weather cannot select against them.</p>
    </div></details>
  </>;
}

function TraitCard({ l, v, m, living, when }: { l: TraitLocus; v: TraitVerdict; m: Record<Form, FormCounts>; living: Record<Form, number>; when: string }) {
  const t = TRAIT[l];
  const mean = (v.fitness[0] + v.fitness[1]) / 2;
  const surv = t.forms.map(f => seasonSurvival(m[f]));
  const young = t.forms.map(f => youngPerAdult(m[f]));
  const verdict = v.favoured == null ? 'About even here now' : `${t.words[v.favoured]} does better here now`;
  let measuredLine: string | null = null;
  if (surv[0] != null && surv[1] != null) {
    const better = surv[0] >= surv[1] ? 0 : 1;
    const gap = Math.abs(surv[0] - surv[1]);
    measuredLine = gap < 0.03
      ? `Measured ${when}: both survived a season about equally often.`
      : `Measured ${when}: ${pct(surv[better]!)} of ${t.words[better].toLowerCase()} skinks here survived a season, against ${pct(surv[1 - better]!)} of ${t.words[1 - better].toLowerCase()}.`;
  }
  return (
    <section className={'sel-card' + (v.favoured == null ? ' even' : '')}>
      <header>
        <b>{t.name}</b>
        <span className="sel-verdict" style={v.favoured == null ? undefined : { borderColor: formColor(l, v.favoured) }}>
          {v.favoured != null && <i className="sel-dot" style={{ background: formColor(l, v.favoured) }} />}{verdict}
        </span>
      </header>
      <p className="sel-why">{v.reason}</p>
      <table className="sel-table">
        <thead><tr><th /><th>Living here</th><th>Predicted now</th><th>Survived a season</th><th>Young per adult</th></tr></thead>
        <tbody>
          {t.forms.map((f, i) => (
            <tr key={f} className={v.favoured === i ? 'fav' : ''}>
              <th scope="row"><i className="sel-dot" style={{ background: formColor(l, i as 0 | 1) }} />{t.words[i]}</th>
              <td>{living[f]}</td>
              <td className={v.fitness[i] >= mean ? 'up' : 'down'}>{signed(v.fitness[i] / mean - 1)}</td>
              <td>{surv[i] == null ? <span className="sel-few" title="Too few skinks here to tell yet">too few</span> : pct(surv[i]!)}</td>
              <td>{young[i] == null ? <span className="sel-few" title="Too few adults here to tell yet">too few</span> : young[i]!.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {measuredLine && <p className="sel-measured">{measuredLine}</p>}
    </section>
  );
}

function countHere(organisms: readonly Organism[], h: SelectionHabitat): Record<Form, number> {
  const out = { green: 0, brown: 0, large: 0, small: 0, long: 0, short: 0 } as Record<Form, number>;
  for (const o of organisms) {
    if (!o.alive || o.stage === 'egg' || o.habitat !== h) continue;
    out[o.phenotype.colour]++; out[o.phenotype.size]++; out[o.phenotype.tail]++;
  }
  return out;
}

/** The habitat most skinks live in now (the tab's starting habitat). */
export function busiestHabitat(organisms: readonly Organism[]): SelectionHabitat {
  const n: Record<string, number> = {};
  for (const o of organisms) if (o.alive && o.stage !== 'egg' && o.habitat) n[o.habitat] = (n[o.habitat] ?? 0) + 1;
  return [...SELECTION_HABITATS].sort((a, b) => (n[b] ?? 0) - (n[a] ?? 0))[0];
}
