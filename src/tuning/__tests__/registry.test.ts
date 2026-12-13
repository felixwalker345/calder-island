import { afterEach, describe, expect, it } from 'vitest';
import { PARAMS, applyOverrides, currentOverrides, param, resetAll, setParam } from '../registry';
import { presetFromFile, presetToFile, loadTuning, storeTuning } from '../store';
import { BREEDING, LIFE } from '../../organisms/lifecycle';
import { HABITATS, INTERVENTIONS, SELECTION } from '../../environment/config';
import { DEFAULTS as ENV_DEFAULTS } from '../../environment/environment';

afterEach(() => resetAll());

describe('tuning registry', () => {
  it('has unique ids and every default sits inside its range', () => {
    const ids = new Set<string>();
    for (const p of PARAMS) {
      expect(ids.has(p.id), p.id).toBe(false); ids.add(p.id);
      expect(p.default, p.id).toBeGreaterThanOrEqual(p.min);
      expect(p.default, p.id).toBeLessThanOrEqual(p.max);
      expect(p.step, p.id).toBeGreaterThan(0);
      expect(p.label.length, p.id).toBeGreaterThan(0);
    }
    expect(PARAMS.length).toBeGreaterThan(150);
  });

  it('only uses generated labels for numbers added after it was written', () => {
    // every number known today has a hand-written entry
    const generated = PARAMS.filter(p => p.section === 'Other' || p.section === 'Other effects').map(p => p.id);
    expect(generated).toEqual([]);
  });

  it('writes straight into the live config and resets', () => {
    setParam('breeding.baseClutch', 3);
    setParam('hab.grassland.substrateTone', 0.2);
    setParam('sel.camouflageSpan', 3);
    setParam('env.foodScale', 2);
    expect(BREEDING.baseClutch).toBe(3);
    expect(HABITATS.grassland.substrateTone).toBe(0.2);
    expect(SELECTION.camouflageSpan).toBe(3);
    expect(ENV_DEFAULTS.foodScale).toBe(2);
    expect(Object.keys(currentOverrides()).sort()).toEqual(['breeding.baseClutch', 'env.foodScale', 'hab.grassland.substrateTone', 'sel.camouflageSpan']);
    resetAll();
    expect(BREEDING.baseClutch).toBe(2);
    expect(currentOverrides()).toEqual({});
  });

  it('clamps to range and rounds integers', () => {
    expect(setParam('breeding.baseClutch', 99)).toBe(6);
    expect(setParam('life.maxAge', 700.6)).toBe(701);
    expect(setParam('nope', 1)).toBeNull();
  });

  it('keeps a duration pair ordered', () => {
    setParam('event.drought.duration.min', 80);
    expect(param('event.drought.duration.max')!.get()).toBe(80);
  });

  it('covers every intervention', () => {
    for (const k of Object.keys(INTERVENTIONS)) expect(param(`action.${k}.cost`), k).toBeTruthy();
    expect(LIFE.breedSeasons).toContain('spring');
  });

  it('applyOverrides starts from the defaults', () => {
    setParam('breeding.maxClutch', 7);
    applyOverrides({ 'breeding.baseClutch': 3 });
    expect(BREEDING.maxClutch).toBe(4);
    expect(BREEDING.baseClutch).toBe(3);
  });
});

describe('tuning presets', () => {
  it('round-trips through a file and ignores unknown or bad values', () => {
    const text = presetToFile('Harsh birds', { 'sel.camouflageSpan': 3.5 });
    expect(presetFromFile(text)).toEqual({ name: 'Harsh birds', values: { 'sel.camouflageSpan': 3.5 }, skipped: 0 });
    const odd = JSON.stringify({ kind: 'calder-island-tuning', name: '', values: { 'sel.camouflageSpan': 99, gone: 1, 'breeding.baseClutch': 'x' } });
    expect(presetFromFile(odd)).toEqual({ name: 'Imported', values: { 'sel.camouflageSpan': 5 }, skipped: 2 });
    expect(() => presetFromFile('{"kind":"other"}')).toThrow(/not a Calder Island/);
  });

  it('saves and loads from a store', () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    storeTuning(store, { current: { 'breeding.baseClutch': 3 }, presets: { A: { 'life.maxAge': 800 } } });
    expect(loadTuning(store)).toEqual({ current: { 'breeding.baseClutch': 3 }, presets: { A: { 'life.maxAge': 800 } } });
    m.set('island-evolution.tuning', 'not json');
    expect(loadTuning(store)).toEqual({ current: {}, presets: {} });
  });
});
