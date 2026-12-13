import { SelectionStats, seasonSurvival, youngPerAdult, MIN_DAYS } from '../selectionStats';
import { ResearchLog } from '../log';
import { createRun, stepDays } from '../../campaign/setup';
import type { Organism } from '../../simulation/types';

const skink = (id: number, colour: 'green' | 'brown', habitat: string, stage = 'adult') =>
  ({ id, alive: true, stage, habitat, phenotype: { colour, size: 'small', tail: 'long' } }) as unknown as Organism;

describe('SelectionStats', () => {
  it('counts skink-days, deaths and young by form and habitat', () => {
    const s = new SelectionStats();
    const g = skink(1, 'green', 'grassland'), b = skink(2, 'brown', 'grassland');
    const all = new Map([[1, g], [2, b]]);
    for (let d = 0; d < 10; d++) s.sampleDay(d, [g, b]);
    s.onEvent({ kind: 'death', day: 9, id: 2, cause: 'predation' }, id => all.get(id));
    s.onEvent({ kind: 'birth', day: 9, id: 3, motherId: 1, fatherId: 2 }, id => all.get(id));
    const t = s.totals('grassland');
    expect(t.green).toMatchObject({ days: 10, deaths: 0, young: 1 });
    expect(t.brown).toMatchObject({ days: 10, deaths: 1, birds: 1 });
    expect(t.long.days).toBe(20);
    expect(s.totals('uplands').green.days).toBe(0);
  });

  it('turns counts into season survival and young per adult, hiding thin data', () => {
    expect(seasonSurvival({ days: MIN_DAYS - 1, adultDays: 0, deaths: 0, birds: 0, weather: 0, young: 0 })).toBeNull();
    expect(seasonSurvival({ days: 3000, adultDays: 3000, deaths: 0, birds: 0, weather: 0, young: 0 })).toBe(1);
    expect(youngPerAdult({ days: 300, adultDays: 300, deaths: 0, birds: 0, weather: 0, young: 20 })).toBeCloseTo(2);
  });

  it('fills from a real run and survives a save', () => {
    const r = createRun(5, null), log = new ResearchLog();
    stepDays(r, 60, () => log.observe(r.sim));
    const island = log.selection.totals('island');
    expect(island.green.days + island.brown.days).toBeGreaterThan(1000);
    const back = ResearchLog.fromJSON(JSON.parse(JSON.stringify(log.toJSON())));
    expect(back.selection.totals('island')).toEqual(island);
    const old = log.toJSON(); delete old.selection;
    expect(ResearchLog.fromJSON(old).selection.buckets).toEqual([]);
  });
});
