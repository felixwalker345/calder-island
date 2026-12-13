/**
 * Measured selection: how well skinks of each form survive and breed in each
 * habitat, counted from what actually happened on the island.
 *
 * Every day it adds one "skink-day" for each hatched skink, filed under the
 * habitat it stands in and each of its three trait forms. Each death and each
 * hatchling is filed the same way (hatchlings under the mother). Rates are
 * events per skink-day, so habitats and forms with different numbers of skinks
 * can be compared fairly. Counts are kept per season so the notebook can show
 * the last year or all time.
 *
 * Pure data, no DOM. Saved inside the research log.
 */
import type { Organism, SimEvent } from '../simulation/types';
import { DAYS_PER_SEASON } from '../simulation/types';

export const FORMS = ['green', 'brown', 'large', 'small', 'long', 'short'] as const;
export type Form = typeof FORMS[number];
export const SELECTION_HABITATS = ['woodland', 'grassland', 'uplands', 'wetland'] as const;
export type SelectionHabitat = typeof SELECTION_HABITATS[number];

/** Counts for one form in one habitat over some days. */
export interface FormCounts {
  /** Hatched skinks alive at each daily count, summed (skink-days). */
  days: number;
  /** Adult and elder skink-days (the ones that can breed). */
  adultDays: number;
  deaths: number;
  /** Deaths to birds of prey (the camouflage and tail pressure). */
  birds: number;
  /** Deaths to heat or cold (the body size pressure). */
  weather: number;
  /** Young that hatched to mothers of this form living here. */
  young: number;
}
type Cells = Record<SelectionHabitat, Record<Form, FormCounts>>;
export interface SeasonBucket { season: number; cells: Cells }
export interface SavedSelectionStats { buckets: SeasonBucket[] }

const zero = (): FormCounts => ({ days: 0, adultDays: 0, deaths: 0, birds: 0, weather: 0, young: 0 });
const emptyCells = (): Cells => {
  const c = {} as Cells;
  for (const h of SELECTION_HABITATS) { c[h] = {} as Record<Form, FormCounts>; for (const f of FORMS) c[h][f] = zero(); }
  return c;
};
const formsOf = (o: Pick<Organism, 'phenotype'>): Form[] => [o.phenotype.colour, o.phenotype.size, o.phenotype.tail];
const isHabitat = (h: unknown): h is SelectionHabitat => (SELECTION_HABITATS as readonly unknown[]).includes(h);

export class SelectionStats {
  readonly buckets: SeasonBucket[] = [];

  private bucket(day: number): Cells {
    const season = Math.floor(day / DAYS_PER_SEASON);
    let b = this.buckets[this.buckets.length - 1];
    if (!b || b.season !== season) { b = { season, cells: emptyCells() }; this.buckets.push(b); }
    return b.cells;
  }

  /** Once per game-day, with the living organisms. */
  sampleDay(day: number, organisms: readonly Organism[]): void {
    const cells = this.bucket(day);
    for (const o of organisms) {
      if (!o.alive || o.stage === 'egg' || !isHabitat(o.habitat)) continue;
      const adult = o.stage === 'adult' || o.stage === 'elder';
      for (const f of formsOf(o)) { const c = cells[o.habitat][f]; c.days++; if (adult) c.adultDays++; }
    }
  }

  /** Each simulation event, with a way to look organisms up (the dead included). */
  onEvent(e: SimEvent, get: (id: number) => Organism | undefined): void {
    if (e.kind === 'death') {
      const o = get(e.id);
      if (!o || o.stage === 'egg' || !isHabitat(o.habitat)) return;
      const cells = this.bucket(e.day);
      for (const f of formsOf(o)) {
        const c = cells[o.habitat][f];
        c.deaths++;
        if (e.cause === 'predation') c.birds++;
        if (e.cause === 'heat' || e.cause === 'cold') c.weather++;
      }
    } else if (e.kind === 'birth') {
      const m = get(e.motherId);
      if (!m || !isHabitat(m.habitat)) return;
      const cells = this.bucket(e.day);
      for (const f of formsOf(m)) cells[m.habitat][f].young++;
    }
  }

  /** Totals for a habitat (or the whole island) since a season index (inclusive). */
  totals(habitat: SelectionHabitat | 'island', fromSeason = -Infinity): Record<Form, FormCounts> {
    const out = {} as Record<Form, FormCounts>;
    for (const f of FORMS) out[f] = zero();
    for (const b of this.buckets) {
      if (b.season < fromSeason) continue;
      for (const h of SELECTION_HABITATS) {
        if (habitat !== 'island' && h !== habitat) continue;
        for (const f of FORMS) {
          const a = out[f], c = b.cells[h][f];
          a.days += c.days; a.adultDays += c.adultDays; a.deaths += c.deaths; a.birds += c.birds; a.weather += c.weather; a.young += c.young;
        }
      }
    }
    return out;
  }

  toJSON(): SavedSelectionStats { return structuredClone({ buckets: this.buckets }); }
  static fromJSON(s: SavedSelectionStats | undefined): SelectionStats {
    const out = new SelectionStats();
    if (s?.buckets) out.buckets.push(...structuredClone(s.buckets));
    return out;
  }
}

/** Fewer skink-days than this and a rate is too noisy to show. */
export const MIN_DAYS = 120;

/** Chance a skink of this form survives one season here, from the daily death rate. Null when too few skinks. */
export function seasonSurvival(c: FormCounts): number | null {
  if (c.days < MIN_DAYS) return null;
  return Math.exp(-(c.deaths / c.days) * DAYS_PER_SEASON);
}

/** Young hatched per adult per season. Null when too few adults. */
export function youngPerAdult(c: FormCounts): number | null {
  if (c.adultDays < MIN_DAYS) return null;
  return (c.young / c.adultDays) * DAYS_PER_SEASON;
}
