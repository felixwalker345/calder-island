/**
 * The journal page of the research notebook: discoveries made so far, the ones still to find,
 * and an optional glossary. Plus the small note that appears on the island when a discovery is made.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DAYS_PER_SEASON, DAYS_PER_YEAR } from '../simulation/types';
import { CONCEPTS, type Discovery, type EvidenceLink } from './journal';
import { GLOSSARY, TERM, type TermId } from './glossary';
import type { ResearchLog } from './log';

const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const when = (d: number) => `Year ${Math.floor(d / DAYS_PER_YEAR) + 1}, ${SEASONS[Math.floor((d % DAYS_PER_YEAR) / DAYS_PER_SEASON)]}`;

/** A hand lens: the journal's mark. */
export const LensIcon = () => (
  <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="5.5" /><path d="M14 14l6 6M7.6 8.2a3 3 0 0 1 2.2-1.9" /></svg>
);

export function JournalTab({ log, onShow }: { log: ResearchLog; onShow: (l: EvidenceLink) => void }) {
  const j = log.journal;
  const [view, setView] = useState<'found' | 'glossary'>('found');
  const [term, setTerm] = useState<TermId | null>(null);
  // opening the journal counts as reading everything in it
  useEffect(() => { j.markSeen(); });
  const found = [...j.entries].reverse();
  const left = CONCEPTS.filter(c => !j.has(c.id));

  return <>
    <div className="j-head">
      <p className="j-intro"><b>{j.entries.length}</b> of {CONCEPTS.length} discoveries. Each one is written up when it really happens on the island.</p>
      <div className="r-seg small" role="group" aria-label="Journal view">
        <button aria-pressed={view === 'found'} onClick={() => setView('found')}>Discoveries</button>
        <button aria-pressed={view === 'glossary'} onClick={() => { setView('glossary'); setTerm(null); }}>Glossary</button>
      </div>
    </div>
    {view === 'found' ? <>
      {found.length === 0 && <p className="r-empty">Nothing written up yet. Watch the skinks for a day or two.</p>}
      <ol className="j-list">
        {found.map(e => <Entry key={e.id} e={e} onShow={onShow} openTerm={t => { setTerm(t); setView('glossary'); }} />)}
      </ol>
      {left.length > 0 && <>
        <h3>Still to observe</h3>
        <ul className="j-locked">
          {left.map(c => <li key={c.id}><b>{c.concept}</b> <span>{c.hint}</span></li>)}
        </ul>
      </>}
    </> : <Glossary focus={term} />}
  </>;
}

function Entry({ e, onShow, openTerm }: { e: Discovery; onShow: (l: EvidenceLink) => void; openTerm: (t: TermId) => void }) {
  return (
    <li className={'j-entry ' + e.id}>
      <div className="j-meta"><span className="j-concept">{e.concept}</span><span className="j-when">{when(e.day)}</span></div>
      <h4>{e.title}</h4>
      <p className="j-ev">{e.evidence}</p>
      <p className="j-mean">{e.meaning}</p>
      <div className="j-foot">
        <span className="j-terms">{e.terms.map(t => <button key={t} className="j-term" onClick={() => openTerm(t)} title={TERM[t].def}>{TERM[t].word}</button>)}</span>
        <button className="j-show" onClick={() => onShow(e.link)}>See the evidence</button>
      </div>
    </li>
  );
}

function Glossary({ focus }: { focus: TermId | null }) {
  const ref = useRef<HTMLDListElement>(null);
  useEffect(() => { if (focus) ref.current?.querySelector(`[data-term="${focus}"]`)?.scrollIntoView({ block: 'center' }); }, [focus]);
  return (
    <dl className="j-gloss" ref={ref}>
      {GLOSSARY.map(t => <div key={t.id} data-term={t.id} className={t.id === focus ? 'on' : ''}><dt>{t.word}</dt><dd>{t.def}</dd></div>)}
    </dl>
  );
}

/**
 * A quiet note on the island when something new goes into the journal. It fades by itself;
 * nothing pauses and nothing needs to be dismissed.
 */
export function JournalNote({ log, onRead }: { log: ResearchLog; onRead: () => void }) {
  useSyncExternalStore(log.subscribe, log.getVersion);
  const n = log.journal.entries.length;
  const [shown, setShown] = useState<{ e: Discovery; more: number } | null>(null);
  const seen = useRef(n);
  useEffect(() => {
    if (n <= seen.current) { seen.current = n; return; }
    const more = n - seen.current - 1;
    seen.current = n;
    setShown({ e: log.journal.entries[n - 1], more });
    const t = setTimeout(() => setShown(null), 9000);
    return () => clearTimeout(t);
  }, [n, log]);
  if (!shown) return null;
  return (
    <div className="card j-note" role="status">
      <span className="j-note-ic"><LensIcon /></span>
      <div>
        <span className="j-concept">New in your journal{shown.more > 0 ? ` (+${shown.more} more)` : ''}</span>
        <b>{shown.e.concept}: {lower(shown.e.title)}</b>
      </div>
      <button onClick={() => { setShown(null); onRead(); }}>Read</button>
    </div>
  );
}
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
