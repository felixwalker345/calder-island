/**
 * Title screen, mode select, campaign briefing, objectives card and the
 * scenario result. The island keeps playing behind all of them.
 */
import { useState, useSyncExternalStore } from 'react';
import { sound } from '../audio/sound';
import { Icon } from './icons';
import type { Game, UiState } from '../core/game';
import { SCENARIOS, isUnlocked, scenarioById, totalStars, type CampaignView, type ScenarioDef } from '../campaign';
import type { SaveSummary } from '../save';
import { DAYS_PER_SEASON, DAYS_PER_YEAR } from '../simulation/types';
import { resetTour, tourSeen } from '../tutorial/tour';

// ------------------------------------------------------------------ small pieces

/** A pressed leaf: the campaign's "star". */
export function Leaf({ on, title }: { on: boolean; title?: string }) {
  return (
    <svg className={'leaf' + (on ? ' on' : '')} viewBox="0 0 20 20" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} aria-label={title}>
      <path d="M3.5 16.5C3 9 8 3.5 16.5 3.5 16.5 11.5 11 16.8 3.5 16.5z" />
      <path className="vein" d="M3.5 16.5C7 12.5 10 9.5 13.5 6.5M8 12V9M10.5 9.6l2.4.2" />
    </svg>
  );
}

export function Leaves({ n, label }: { n: number; label?: boolean }) {
  return (
    <span className="leaves" role="img" aria-label={`${n} of 3 leaves`}>
      {[0, 1, 2].map(i => <Leaf key={i} on={i < n} />)}
      {label && <span className="ln">{n} of 3</span>}
    </span>
  );
}

// ------------------------------------------------------------------ title screen

export function TitleScreen({ game, ui }: { game: Game; ui: UiState }) {
  const [page, setPage] = useState<'home' | 'campaign'>('home');
  const stars = totalStars(ui.progress);
  return (
    <div id="titlescreen" role="dialog" aria-modal="true" aria-label="Calder Island">
      <SoundToggle />
      {page === 'home' ? (
        <div className="ts-plate">
          <h1>Calder Island</h1>
          <p className="ts-sub">A small island, one species of skink, and the slow work of evolution. You shape the island; the skinks do the rest.</p>
          {ui.saved && <ContinueButton s={ui.saved} onClick={() => game.continueSaved()} />}
          <div className="ts-modes">
            <button className="mode" onClick={() => game.startSandbox()}>
              <svg className="mode-art" viewBox="0 0 64 48" aria-hidden="true">
                <path d="M6 14h30M46 14h12M6 34h12M28 34h30" /><circle cx="41" cy="14" r="5" /><circle cx="23" cy="34" r="5" />
              </svg>
              <span className="mt">Sandbox</span>
              <span className="md">Change the climate, set off droughts and fires, and see what survives. No goals, no limits.</span>
            </button>
            <button className="mode" onClick={() => setPage('campaign')}>
              <svg className="mode-art" viewBox="0 0 64 48" aria-hidden="true">
                <path d="M8 38c8-2 10-12 18-14s10 6 17 2 7-14 13-16" strokeDasharray="3 4" />
                <circle cx="8" cy="38" r="3.2" /><circle cx="26" cy="24" r="3.2" /><circle cx="43" cy="26" r="3.2" /><path d="M54 4l2.2 4.5 4.8.7-3.5 3.4.8 4.8-4.3-2.3-4.3 2.3.8-4.8-3.5-3.4 4.8-.7z" />
              </svg>
              <span className="mt">Survival campaign</span>
              <span className="md">Four scenarios on a changing island. Keep the skinks alive and work out what is happening to them.</span>
              {stars > 0 && <span className="mstar"><Leaf on />{stars} of {SCENARIOS.length * 3} leaves</span>}
            </button>
          </div>
          <HowToPlay />
          {ui.saved && <p className="ts-note">Starting a new island or scenario replaces your saved island. Campaign leaves are always kept.</p>}
        </div>
      ) : (
        <div className="ts-plate ts-journal">
          <div className="tj-head">
            <button className="back" onClick={() => setPage('home')} aria-label="Back to the title screen">
              <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
            </button>
            <div>
              <h2>Survival campaign</h2>
              <p className="meta">Each scenario opens when you complete the one before. Earn a leaf for surviving, one for every bonus goal and one for the question at the end.</p>
            </div>
          </div>
          <ol className="scenarios">
            {SCENARIOS.map(s => <ScenarioRow key={s.id} s={s} best={ui.progress.best[s.id] ?? 0} open={isUnlocked(ui.progress, s.id)} onPlay={() => game.startScenario(s.id)} />)}
          </ol>
        </div>
      )}
    </div>
  );
}

/** Replays the opening tour on the next island the student opens. */
function HowToPlay() {
  const [queued, setQueued] = useState(() => !tourSeen());
  return (
    <p className="ts-howto">
      {queued ? <span>A short tour will show you around when you open an island.</span>
        : <button className="link" onClick={() => { resetTour(); setQueued(true); }}>How to play: replay the tour</button>}
    </p>
  );
}

const SEASON_NAMES = ['spring', 'summer', 'autumn', 'winter'];

function ContinueButton({ s, onClick }: { s: SaveSummary; onClick: () => void }) {
  const year = Math.floor(s.day / DAYS_PER_YEAR) + 1, season = SEASON_NAMES[Math.floor(s.day / DAYS_PER_SEASON) % 4];
  const what = s.scenarioId ? scenarioById(s.scenarioId)?.title ?? 'Campaign scenario' : 'Sandbox island';
  const when = new Date(s.savedAt);
  const saved = isNaN(when.getTime()) ? '' : ` · saved ${when.toDateString() === new Date().toDateString() ? 'today' : when.toLocaleDateString()} at ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  return (
    <button className="mode continue" onClick={onClick} autoFocus>
      <span className="mt">Continue</span>
      <span className="md">
        <b>{what}</b> · {season} of year {year} · {s.extinct ? 'no skinks left' : `${s.population} skink${s.population === 1 ? '' : 's'}`}{saved}
      </span>
    </button>
  );
}

function ScenarioRow({ s, best, open, onPlay }: { s: ScenarioDef; best: number; open: boolean; onPlay: () => void }) {
  return (
    <li className={'scn' + (open ? '' : ' locked')}>
      <span className="scn-n" aria-hidden="true">{s.number}</span>
      <div className="scn-body">
        <h3>{s.title}</h3>
        <p>{s.tagline}</p>
        <p className="scn-c">{s.concepts.join(', ')}</p>
      </div>
      <div className="scn-act">
        {open ? <>
          <Leaves n={best} />
          <button className={best ? 'secondary' : 'primary'} onClick={onPlay} aria-label={`${best ? 'Play again' : 'Play'}: ${s.title}`}>{best ? 'Play again' : 'Play'}</button>
        </> : <span className="lockmsg">Complete scenario {s.number - 1} to open</span>}
      </div>
    </li>
  );
}

// ------------------------------------------------------------------ briefing

export function Briefing({ game, c }: { game: Game; c: CampaignView }) {
  const s = c.scenario;
  return (
    <div className="scrim">
      <div className="card modal brief" role="dialog" aria-modal="true" aria-labelledby="brief-h">
        <p className="kicker">Scenario {s.number} of {SCENARIOS.length}</p>
        <h2 id="brief-h">{s.title}</h2>
        {s.intro.map((p, i) => <p key={i}>{p}</p>)}
        <h3>Goals</h3>
        <ul className="goals">
          {c.objectives.map(o => <li key={o.id} className={o.kind}><span className="gk">{o.kind === 'bonus' ? 'Bonus' : ''}</span>{o.label}</li>)}
        </ul>
        <div className="row">
          <button className="secondary" onClick={() => game.toTitle()}>Back</button>
          <button className="primary" autoFocus onClick={() => game.beginScenario()}>Begin</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ objectives card

export function ObjectivesCard({ c, compact, collapsible }: { c: CampaignView; compact: boolean; collapsible?: boolean }) {
  const [open, setOpen] = useState(false);
  if (collapsible && !open) compact = true;
  const req = c.objectives.filter(o => o.kind === 'required'), bonus = c.objectives.filter(o => o.kind === 'bonus');
  const done = c.objectives.filter(o => o.done).length;
  const finished = c.status === 'won' || c.status === 'failed';
  return (
    <section className="objectives" aria-label="Scenario goals">
      <div className="ob-head">
        <span className="ob-t">{c.scenario.title}</span>
        <span className="ob-d">{finished ? (c.status === 'won' ? 'Complete' : 'Not completed') : `${c.daysLeft} days left`}</span>
      </div>
      {compact ? <p className="ob-sum">{done} of {c.objectives.length} goals met{collapsible && <button className="link" aria-expanded={false} onClick={() => setOpen(true)}>Show</button>}</p> : <>
        <ul>{req.map(o => <Objective key={o.id} o={o} />)}</ul>
        {bonus.length > 0 && <ul className="bonus">{bonus.map(o => <Objective key={o.id} o={o} />)}</ul>}
        {collapsible && <button className="link ob-hide" aria-expanded={true} onClick={() => setOpen(false)}>Hide goals</button>}
      </>}
    </section>
  );
}

function Objective({ o }: { o: CampaignView['objectives'][number] }) {
  return (
    <li className={o.done ? 'done' : ''} title={o.hint}>
      <span className="tick" aria-hidden="true">{o.done ? <svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" /></svg> : null}</span>
      <span className="ol">
        <span className="olabel">{o.kind === 'bonus' && <em>Bonus </em>}{o.label}<span className="sr">{o.done ? ' (done)' : ''}</span></span>
        {o.detail && <span className="odetail">{o.detail}</span>}
        {!o.done && o.hint && <span className="ohint">{o.hint}</span>}
        {!o.done && o.progress > 0 && <span className="obar" aria-hidden="true"><i style={{ width: `${Math.round(o.progress * 100)}%` }} /></span>}
      </span>
    </li>
  );
}

// ------------------------------------------------------------------ result

export function ScenarioResult({ game, c, onReview }: { game: Game; c: CampaignView; onReview: () => void }) {
  const s = c.scenario;
  const next = game.nextScenario();
  const leaves = (c.stars.survived ? 1 : 0) + (c.stars.bonus ? 1 : 0) + (c.stars.quiz ? 1 : 0);
  if (c.status === 'failed') {
    return (
      <div className="scrim">
        <div className="card modal result" role="dialog" aria-modal="true" aria-labelledby="res-h">
          <p className="kicker">Scenario {s.number}</p>
          <h2 id="res-h">Not this time</h2>
          <p>The skinks survived, but the scenario's goals were not all met.</p>
          <p className="fail">{c.failure}</p>
          <Quiz game={game} c={c} />
          <div className="row">
            <button className="secondary" onClick={() => game.toTitle()}>Main menu</button>
            <button className="secondary" onClick={onReview}>Look at the island</button>
            <button className="primary" autoFocus onClick={() => game.restart()}>Try again</button>
          </div>
        </div>
      </div>
    );
  }
  const answered = c.quizAnswer != null;
  return (
    <div className="scrim">
      <div className="card modal result" role="dialog" aria-modal="true" aria-labelledby="res-h">
        <p className="kicker">Scenario {s.number} complete</p>
        <h2 id="res-h">{s.title}</h2>
        <ul className="earned">
          <li className={c.stars.survived ? 'on' : ''}><Leaf on={c.stars.survived} />The skinks survived</li>
          <li className={c.stars.bonus ? 'on' : ''}><Leaf on={c.stars.bonus} />{c.stars.bonus ? 'Every bonus goal met' : 'Some bonus goals missed'}</li>
          <li className={c.stars.quiz ? 'on' : ''}><Leaf on={!!c.stars.quiz} />{answered ? (c.stars.quiz ? 'Question answered correctly' : 'Question answered') : 'Answer the question below'}</li>
        </ul>
        <Quiz game={game} c={c} />
        <div className="row">
          <span className="total"><Leaves n={leaves} label /></span>
          <button className="secondary" onClick={() => game.toTitle()}>Main menu</button>
          <button className="secondary" onClick={onReview}>Keep watching</button>
          {next && <button className="primary" disabled={!answered} title={answered ? undefined : 'Answer the question first'} onClick={() => game.startScenario(next)}>Next scenario</button>}
        </div>
      </div>
    </div>
  );
}

/** The scenario's closing question and field note. Shown after a loss too, so every player meets the idea; only a win earns the leaf. */
function Quiz({ game, c }: { game: Game; c: CampaignView }) {
  const q = c.scenario.quiz, answered = c.quizAnswer != null;
  return (
    <>
      <fieldset className="quiz">
        <legend>{q.question}</legend>
        {q.options.map((opt, i) => {
          const state = !answered ? '' : i === q.answer ? ' right' : i === c.quizAnswer ? ' wrong' : ' dim';
          return <button key={i} className={'qo' + state} disabled={answered} aria-pressed={c.quizAnswer === i} onClick={() => game.answerQuiz(i)}>{opt}</button>;
        })}
        {answered && <p className="explain" role="status">{q.explain}</p>}
      </fieldset>
      {answered && (
        <aside className="fieldnote">
          <h3>{c.scenario.reward.title}</h3>
          <p>{c.scenario.reward.text}</p>
        </aside>
      )}
    </>
  );
}

// ------------------------------------------------------------------ leave confirmation

export function LeaveDialog({ game, ui, onClose }: { game: Game; ui: UiState; onClose: () => void }) {
  const inCampaign = ui.campaign && ui.campaign.status === 'playing';
  return (
    <div className="scrim" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="card modal leave" role="dialog" aria-modal="true" aria-labelledby="leave-h">
        <h2 id="leave-h">Leave this island?</h2>
        <p>Your {inCampaign ? 'scenario' : 'island'} is saved: choose Continue on the main menu to carry on. {ui.mode === 'campaign' ? 'Restarting the scenario' : 'A new island'} replaces the save.</p>
        <div className="row">
          <button className="secondary" autoFocus onClick={onClose}>Stay</button>
          <button className="secondary" onClick={() => { onClose(); game.restart(); }}>{ui.mode === 'campaign' ? 'Restart scenario' : 'New island'}</button>
          <button className="primary" onClick={() => { onClose(); game.toTitle(); }}>Main menu</button>
        </div>
      </div>
    </div>
  );
}

/** Mute switch for the title screen (in a game it lives in the toolbar). */
function SoundToggle() {
  const muted = useSyncExternalStore(sound.subscribe, sound.isMuted);
  return (
    <button className="ts-sound ic" aria-label={muted ? 'Turn sound on' : 'Mute sound'} title={muted ? 'Turn sound on' : 'Mute sound'} onClick={() => sound.setMuted(!muted)}>
      {muted ? <Icon.soundOff /> : <Icon.soundOn />}
    </button>
  );
}
