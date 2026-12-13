import { buildControls, appliedText, refusalText, SANDBOX_EVENTS } from '../controls';
import { createEnvironment, INTERVENTIONS } from '../../environment';
import { SimRng } from '../rng';

const env = () => createEnvironment({ randomEvents: false, weatherNoise: false });

describe('environment controls view', () => {
  it('lists all eleven interventions (six helpful, five stressors) with costs and the starting points', () => {
    const c = buildControls(env());
    expect(c.interventions.map(i => i.kind)).toEqual(Object.keys(INTERVENTIONS));
    expect(c.points).toBe(40);
    expect(c.interventions.find(i => i.kind === 'seedClouds')).toMatchObject({ affordable: false, available: false, blocked: 'Needs 5 more points' });
    expect(c.habitats.map(h => h.id)).toEqual(['woodland', 'grassland', 'uplands', 'wetland']);
  });

  it('shows cooldowns and effects in use after an intervention', () => {
    const e = env();
    e.applyIntervention({ kind: 'irrigate', habitat: 'grassland' });
    const c = buildControls(e);
    const irr = c.interventions.find(i => i.kind === 'irrigate')!;
    expect(irr.cooldownDaysLeft).toBe(INTERVENTIONS.irrigate.cooldownDays);
    expect(irr.cooldownFraction).toBeCloseTo(1);
    expect(irr.blocked).toMatch(/Ready again in 5 days/);
    expect(c.active).toEqual([{ kind: 'irrigate', effect: 'help', label: 'Divert the stream', habitat: 'grassland', habitatName: 'Grassland', daysLeft: 15 }]);
    expect(c.habitats.find(h => h.id === 'grassland')!.irrigated).toBe(true);
  });

  it('words every stressor for the player', () => {
    for (const k of ['graze', 'drain', 'clearCover', 'cullInsects', 'hawkPerches'] as const) expect(appliedText(k, 'grassland')).toMatch(/grassland/);
    expect(refusalText('notAllowed', 'Let goats graze')).toMatch(/not part of this scenario/);
  });

  it('marks running and clashing sandbox events', () => {
    const e = env();
    e.triggerEvent('drought', new SimRng(1));
    const ev = Object.fromEntries(buildControls(e).events.map(x => [x.kind, x]));
    expect(ev.drought).toMatchObject({ running: true, blocked: 'Already happening' });
    expect(ev.heavyRain.blocked).toBe('Not during drought');
    expect(ev.heatwave.blocked).toBeNull();
    expect(SANDBOX_EVENTS).toHaveLength(7);
  });

  it('reports the climate dial', () => {
    const e = env();
    e.setClimateBias({ temp: 2 });
    expect(buildControls(e).bias).toEqual({ temp: 2, rain: 0 });
  });

  it('has player-facing words for every outcome', () => {
    for (const k of Object.keys(INTERVENTIONS) as (keyof typeof INTERVENTIONS)[]) expect(appliedText(k, k === 'seedClouds' || k === 'firebreak' ? null : 'wetland')).toBeTruthy();
    expect(refusalText('notEnoughPoints', 'Seed clouds')).toBe('Not enough points for seed clouds yet.');
  });
});
