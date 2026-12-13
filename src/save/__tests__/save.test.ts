import { describe, expect, it } from 'vitest';
import { createRun, scenarioById, stepDays, type RunParts } from '../../campaign';
import { ResearchLog } from '../../research/log';
import {
  captureRun, clearSave, compact, decode, encode, migrate, readSave, restoreRun, SAVE_KEY, SAVE_VERSION, SaveError, writeSave,
  type RunState, type SaveStore,
} from '..';

function newRun(seed: number, scenario?: Parameters<typeof scenarioById>[0]): RunState {
  const r: RunParts = createRun(seed, scenario ? scenarioById(scenario)! : null);
  const research = new ResearchLog(); research.observe(r.sim);
  return { ...r, research };
}
/** Steps a run the way the game loop does: sim, run log and campaign every tick, research after. */
const play = (r: RunState, days: number, perDay?: (r: RunState) => void) =>
  stepDays(r, days, () => { r.research.observe(r.sim); perDay?.(r); });
/** Through text, exactly as it goes through localStorage. */
const reload = (r: RunState, mode: 'sandbox' | 'campaign' = 'sandbox') => restoreRun(decode(encode(captureRun(r, mode)))).run;
const fingerprint = (r: RunState) => encode(captureRun(r, 'sandbox'));

describe('save and load round trip', () => {
  it('a reloaded sandbox carries on exactly like the original', () => {
    const a = newRun(11);
    play(a, 150);
    const b = reload(a);
    expect(fingerprint(b)).toBe(fingerprint(a));
    play(a, 150); play(b, 150);
    expect(b.sim.population).toBe(a.sim.population);
    expect(b.sim.rng.getState()).toBe(a.sim.rng.getState());
    expect(b.research.days.length).toBe(a.research.days.length);
    // the research journal is saved too and keeps making the same discoveries
    expect(a.research.journal.entries.length).toBeGreaterThan(0);
    expect(b.research.journal.toJSON()).toEqual(a.research.journal.toJSON());
    expect(fingerprint(b)).toBe(fingerprint(a));
  }, 60000);

  it('keeps sandbox tools and the numbers plain JSON would lose (cooldowns that never started, climate bias, live interventions)', () => {
    const a = newRun(12);
    a.env.setInterventionPoints(Infinity);
    a.env.setClimateBias({ temp: 2, rain: -0.4 });
    play(a, 20);
    expect(a.env.applyIntervention({ kind: 'irrigate', habitat: 'grassland' }).ok).toBe(true);
    a.env.triggerEvent('wildfire', a.sim.rng);
    play(a, 3);
    const b = reload(a);
    const cooldowns = Object.values(b.env.toJSON().state.interventionCooldownUntil);
    expect(cooldowns).toContain(-Infinity);
    expect(cooldowns).toEqual(Object.values(a.env.toJSON().state.interventionCooldownUntil));
    expect(b.env.interventionPoints).toBe(a.env.interventionPoints);
    expect(b.env.climateBias).toEqual({ temp: 2, rain: -0.4 });
    play(a, 60); play(b, 60);
    expect(fingerprint(b)).toBe(fingerprint(a));
  }, 60000);

  it('survives several save and load hops in a row', () => {
    const a = newRun(13), b0 = newRun(13);
    let b = b0;
    for (let i = 0; i < 4; i++) { play(a, 25); play(b, 25); b = reload(b); }
    expect(fingerprint(b)).toBe(fingerprint(a));
  }, 60000);

  it('a reloaded scenario keeps its script, objectives and verdict on track', () => {
    // the bottleneck scenario culls the island on a scripted day: save before it, check after
    const a = newRun(21, 'bottleneck');
    a.campaign!.begin();
    play(a, 10);
    a.campaign!.researchOpened();
    const b = reload(a, 'campaign');
    expect(b.campaign!.def.id).toBe('bottleneck');
    expect(b.campaign!.view()).toEqual(a.campaign!.view());
    play(a, 50); play(b, 50);
    expect(b.campaign!.view()).toEqual(a.campaign!.view());
    expect(b.campaign!.flags).toEqual(a.campaign!.flags);
    expect(b.log.scripted).toEqual(a.log.scripted);
    expect(b.log.deathsByCause).toEqual(a.log.deathsByCause);
    expect(encode(captureRun(b, 'campaign'))).toBe(encode(captureRun(a, 'campaign')));
  }, 60000);

  it('a scenario saved on its briefing still waits for begin()', () => {
    const a = newRun(22, 'longDry');
    const b = reload(a, 'campaign');
    expect(b.campaign!.status).toBe('briefing');
    b.campaign!.begin();
    expect(b.campaign!.status).toBe('playing');
  });

  it('keeps the parents of living skinks so the inspector can show them, but not every dead skink', () => {
    const a = newRun(14);
    play(a, 200);
    const b = reload(a);
    for (const o of b.sim.organisms) {
      if (o.motherId != null) expect(b.sim.get(o.motherId)?.id).toBe(o.motherId);
      if (o.fatherId != null) expect(b.sim.get(o.fatherId)?.id).toBe(o.fatherId);
    }
    expect(b.sim.registry.size).toBeLessThan(a.sim.registry.size);
  }, 60000);
});

describe('save file format', () => {
  const file = () => captureRun(newRun(3), 'sandbox');

  it('is versioned', () => {
    expect(file().version).toBe(SAVE_VERSION);
    expect(file().app).toBe('island-evolution');
  });

  it('writes non-finite numbers in a form JSON keeps', () => {
    const text = encode({ a: Infinity, b: -Infinity, c: NaN, d: [1, Infinity], e: { f: 2 } });
    expect(decode(text)).toEqual({ a: Infinity, b: -Infinity, c: NaN, d: [1, Infinity], e: { f: 2 } });
  });

  it('refuses saves from a newer version of the game, and things that are not saves', () => {
    expect(() => migrate({ ...file(), version: SAVE_VERSION + 1 })).toThrow(SaveError);
    expect(() => migrate({ ...file(), app: 'something-else' })).toThrow(/Not an Island Evolution save/);
    expect(() => migrate('hello')).toThrow(SaveError);
    expect(() => migrate({ app: 'island-evolution', version: 1 })).toThrow(/missing/);
  });

  it('renames the island in timeline text from saves made before the rename', () => {
    const f = decode(encode(file())) as ReturnType<typeof file>;
    f.research.moments.push({ day: 3, kind: 'extinction', title: 'Extinction', detail: 'The last skink on Wren Island died.' });
    const m = migrate(f).research.moments.at(-1)!;
    expect(m.detail).toBe('The last skink on Calder Island died.');
  });

  it('restores without a journal field (saves from before the journal), starting a fresh journal', () => {
    const r = newRun(4);
    play(r, 200);
    const f = captureRun(r, 'sandbox');
    expect(f.journal!.entries.length).toBeGreaterThan(0);
    delete f.journal;
    const b = restoreRun(decode(encode(f))).run;
    expect(b.research.journal.entries).toEqual([]);
  }, 60000);
});

/** An in-memory localStorage that throws like a browser when it is full. */
function memStore(limitChars = Infinity): SaveStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  const used = () => [...data].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    data,
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => {
      const after = used() - (data.get(k)?.length ?? 0) - (data.has(k) ? k.length : 0) + k.length + v.length;
      if (after > limitChars) { const e = new Error('The quota has been exceeded.'); e.name = 'QuotaExceededError'; throw e; }
      data.set(k, v);
    },
    removeItem: k => void data.delete(k),
  };
}

describe('save slot in storage', () => {
  it('writes, reads back a summary and restores', () => {
    const s = memStore(), r = newRun(5);
    play(r, 30);
    expect(writeSave(captureRun(r, 'sandbox'), s)).toMatchObject({ ok: true, compacted: false });
    const read = readSave(s, migrate);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.summary).toMatchObject({ mode: 'sandbox', scenarioId: null, day: 30, population: r.sim.population, extinct: false });
    expect(restoreRun(read.file).run.sim.tick).toBe(r.sim.tick);
    clearSave(s);
    expect(readSave(s, migrate)).toMatchObject({ ok: false, reason: 'none' });
  });

  it('reports a corrupt save instead of throwing', () => {
    const s = memStore(); s.setItem(SAVE_KEY, '{not json');
    expect(readSave(s, migrate)).toMatchObject({ ok: false, reason: 'corrupt' });
    s.setItem(SAVE_KEY, encode({ ...captureRun(newRun(1), 'sandbox'), version: 99 }));
    expect(readSave(s, migrate)).toMatchObject({ ok: false, reason: 'newer' });
  });

  it('says so when there is no storage at all', () => {
    expect(writeSave(captureRun(newRun(1), 'sandbox'), null)).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('when storage is nearly full, writes a slimmer save that still continues exactly', () => {
    const r = newRun(6);
    play(r, 300);
    const full = captureRun(r, 'sandbox'), size = encode(full).length;
    const s = memStore(size - 1000);
    const w = writeSave(full, s);
    expect(w).toMatchObject({ ok: true, compacted: true });
    const b = restoreRun(decode(s.getItem(SAVE_KEY)!)).run;
    expect(b.research.days.length).toBeLessThan(r.research.days.length);
    play(r, 40); play(b, 40);
    expect(encode(b.sim.toJSON())).toBe(encode(r.sim.toJSON()));
    expect(b.research.days.at(-1)).toEqual(r.research.days.at(-1));
  }, 60000);

  it('when storage is full, keeps the previous save and reports the quota', () => {
    const r = newRun(7);
    const s = memStore();
    writeSave(captureRun(r, 'sandbox'), s);
    const before = s.getItem(SAVE_KEY);
    const tight = memStore(before!.length + SAVE_KEY.length + 10);
    tight.setItem(SAVE_KEY, before!);
    play(r, 200);
    expect(writeSave(captureRun(r, 'sandbox'), tight)).toMatchObject({ ok: false, reason: 'quota' });
    expect(tight.getItem(SAVE_KEY)).toBe(before);
  }, 60000);

  it('compaction only thins history and gives up after its last level', () => {
    const f = captureRun(newRun(8), 'sandbox');
    expect(compact(f, 0)!.sim).toBe(f.sim);
    expect(compact(f, 3)).toBeNull();
  });
});
