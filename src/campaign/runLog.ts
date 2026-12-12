/**
 * The few things the campaign and the end-of-run summary need that the research
 * log does not keep: deaths by cause per day, the island's climate per day and
 * scripted campaign moments. Population, allele and diversity history comes from
 * the research log (src/research/log.ts); this does not duplicate it.
 *
 * Headless: call observe() after simulation steps.
 */
import type { IslandEnvironment } from '../environment';
import type { Simulation } from '../simulation/simulation';
import type { DeathCause, EnvEventKind } from '../simulation/types';

export interface ClimateDay { day: number; temperature: number; rainfallMm: number; deaths: Partial<Record<DeathCause, number>> }
export interface LoggedEvent { kind: EnvEventKind; startDay: number; endDay: number; severity: number }

/** JSON-safe RunLog state for saves. */
export interface SavedRunLog {
  days: ClimateDay[];
  deathsByCause: Partial<Record<DeathCause, number>>;
  scripted: { day: number; title: string; text: string }[];
  seen: number;
  lastDay: number;
  today: Partial<Record<DeathCause, number>>;
}

export class RunLog {
  readonly days: ClimateDay[] = [];
  readonly deathsByCause: Partial<Record<DeathCause, number>> = {};
  readonly scripted: { day: number; title: string; text: string }[] = [];
  private seen = 0;
  private lastDay = -1;
  private today: Partial<Record<DeathCause, number>> = {};

  constructor(private sim: Simulation, private env: IslandEnvironment) { this.seen = sim.eventCount; this.close(); }

  observe(): void {
    const s = this.sim, fresh = s.eventCount - this.seen;
    this.seen = s.eventCount;
    if (fresh > 0) {
      for (const e of s.events.slice(-Math.min(fresh, s.events.length))) {
        if (e.kind !== 'death' || s.get(e.id)?.stage === 'egg') continue;
        this.today[e.cause] = (this.today[e.cause] ?? 0) + 1;
        this.deathsByCause[e.cause] = (this.deathsByCause[e.cause] ?? 0) + 1;
      }
    }
    if (Math.floor(s.day) !== this.lastDay) this.close();
  }

  toJSON(): SavedRunLog {
    return structuredClone({ days: this.days, deathsByCause: this.deathsByCause, scripted: this.scripted, seen: this.seen, lastDay: this.lastDay, today: this.today });
  }

  /** Replace this log's contents with a saved one (the log must belong to the restored sim and env). */
  load(s: SavedRunLog): void {
    const c = structuredClone(s);
    this.days.splice(0, this.days.length, ...c.days);
    for (const k of Object.keys(this.deathsByCause)) delete this.deathsByCause[k as DeathCause];
    Object.assign(this.deathsByCause, c.deathsByCause);
    this.scripted.splice(0, this.scripted.length, ...c.scripted);
    this.seen = c.seen; this.lastDay = c.lastDay; this.today = c.today;
  }

  /** Record a scripted campaign moment so the summary can mention it. */
  note(title: string, text: string): void { this.scripted.push({ day: Math.floor(this.sim.day), title, text }); }

  /** Every environmental event so far, oldest first. */
  get events(): LoggedEvent[] {
    const all = [...this.env.eventLog, ...this.env.activeEvents];
    return all.filter((e, i) => all.findIndex(x => x.id === e.id) === i)
      .map(e => ({ kind: e.kind, startDay: e.startDay, endDay: e.endDay, severity: e.severity }))
      .sort((a, b) => a.startDay - b.startDay);
  }

  /** Deaths by cause between two days (inclusive), plus the deaths still being counted today. */
  deathsBetween(from: number, to: number): Partial<Record<DeathCause, number>> {
    const out: Partial<Record<DeathCause, number>> = {};
    const add = (d: Partial<Record<DeathCause, number>>) => { for (const [k, v] of Object.entries(d)) out[k as DeathCause] = (out[k as DeathCause] ?? 0) + (v ?? 0); };
    for (const d of this.days) if (d.day >= from && d.day <= to) add(d.deaths);
    if (Math.floor(this.sim.day) >= from) add(this.today);
    return out;
  }

  private close(): void {
    if (this.lastDay >= 0) this.days.push({ day: this.lastDay, temperature: this.env.temperature, rainfallMm: this.env.rainfallMm, deaths: this.today });
    this.today = {};
    this.lastDay = Math.floor(this.sim.day);
  }
}
