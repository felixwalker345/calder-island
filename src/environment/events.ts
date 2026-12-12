/**
 * Environmental events. Some are temporary (heavy rain, cold snap, heatwave:
 * effects stop when they end). Some are lasting (drought leaves parched soil
 * and dead grass, wildfire leaves burn scars for months, a food boom or crash
 * changes a habitat's food for one to two game years).
 *
 * Random events cannot be prevented. Interventions only soften them.
 */
import type { EnvEventKind } from '../simulation/types';
import type { ActiveEvent, LandHabitat } from './types';
import type { InternalEventKind } from './config';

export const ALL_EVENT_KINDS: readonly InternalEventKind[] = ['drought', 'heavyRain', 'coldSnap', 'heatwave', 'wildfire', 'foodChange'];

/** Events that cannot run at the same time. */
export const EXCLUSIVE: Partial<Record<InternalEventKind, InternalEventKind>> = {
  drought: 'heavyRain',
  heavyRain: 'drought',
  coldSnap: 'heatwave',
  heatwave: 'coldSnap',
};

export function internalKind(kind: EnvEventKind): InternalEventKind {
  return kind === 'foodBoom' || kind === 'foodCrash' ? 'foodChange' : kind;
}

/** Effect strength from contract severity (0..1): 0.6 to 1.4. */
export function strength(e: { severity: number }): number {
  return 0.6 + 0.8 * e.severity;
}

const HABITAT_NAMES: Record<LandHabitat, string> = {
  beach: 'beach', grassland: 'grassland', woodland: 'woodland', uplands: 'rocky uplands', wetland: 'wetlands',
};

function listHabitats(hs: LandHabitat[]): string {
  const names = hs.map(h => HABITAT_NAMES[h]);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Journal text. Says what is happening, not which skinks will win. */
export function startText(e: ActiveEvent): { title: string; message: string } {
  const days = Math.round(e.endDay - e.startDay);
  switch (e.kind) {
    case 'drought': return { title: 'Drought', message: `The rains have failed. Expect about ${days} dry days: the grassland will turn to straw and the stream will shrink.` };
    case 'heavyRain': return { title: 'Heavy rain', message: 'Storms are rolling in. Low ground and the wetlands may flood, and nests there are at risk.' };
    case 'coldSnap': return { title: 'Cold snap', message: `A cold spell is coming for about ${days} days. The uplands will be coldest.` };
    case 'heatwave': return { title: 'Heatwave', message: `A heatwave is building for about ${days} days. Open ground and bare rock will be hottest.` };
    case 'wildfire': return { title: 'Wildfire', message: `Fire is sweeping through the ${listHabitats(e.habitats)}. Burnt ground will stay dark for months.` };
    case 'foodBoom': return { title: 'Insect boom', message: `Insects are swarming in the ${listHabitats(e.habitats)}. Food there will be plentiful for a long while.` };
    case 'foodCrash': return { title: 'Food crash', message: `A blight has hit the plants and insects in the ${listHabitats(e.habitats)}. Food there will be scarce for a long while.` };
  }
}

export function endText(e: ActiveEvent): { title: string; message: string } {
  switch (e.kind) {
    case 'drought': return { title: 'Drought over', message: 'Rain has returned, but the parched soil will take weeks to recover.' };
    case 'heavyRain': return { title: 'Storms passed', message: 'The rain has eased and flood water is draining away.' };
    case 'coldSnap': return { title: 'Cold snap over', message: 'Temperatures are back to normal for the season.' };
    case 'heatwave': return { title: 'Heatwave over', message: 'Temperatures are back to normal for the season.' };
    case 'wildfire': return { title: 'Fire out', message: 'The fire has burnt out. Plants will slowly regrow on the scorched ground.' };
    case 'foodBoom': return { title: 'Boom over', message: `Food in the ${listHabitats(e.habitats)} is back to normal.` };
    case 'foodCrash': return { title: 'Blight over', message: `Food in the ${listHabitats(e.habitats)} is recovering.` };
  }
}
