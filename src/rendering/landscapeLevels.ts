/**
 * How strongly the island should show each change, read from the real environment state.
 * Pure and DOM-free so it can be tested: the renderer paints whatever these numbers say,
 * so what students see on the ground is what the simulation is doing.
 */
import type { InterventionKind, LandHabitat } from '../environment/types';

export type MainHabitat = 'woodland' | 'grassland' | 'uplands' | 'wetland';
export const MAIN: readonly MainHabitat[] = ['woodland', 'grassland', 'uplands', 'wetland'];

/** The parts of the environment the island view reads. IslandEnvironment satisfies it. */
export interface LandscapeSource {
  readonly day: number;
  readonly activeInterventions: readonly { kind: InterventionKind; habitat: LandHabitat | null; startDay: number; endDay: number }[];
  habitatReport(h: MainHabitat): { vegetation: number; moisture: number; groundColour: number; meanFood: number; temperature: number; flood: number };
}

/**
 * A typical year on the default island (quiet weather, no events): the state the painted terrain shows.
 * Departures from these are what get painted. A test keeps them in step with the environment config.
 */
export const REFERENCE: Record<MainHabitat, { vegetation: number; moisture: number; groundColour: number; food: number }> = {
  woodland: { vegetation: 0.99, moisture: 0.74, groundColour: 0.08, food: 0.92 },
  grassland: { vegetation: 0.83, moisture: 0.6, groundColour: 0.19, food: 0.89 },
  uplands: { vegetation: 0.21, moisture: 0.46, groundColour: 0.72, food: 0.3 },
  wetland: { vegetation: 0.99, moisture: 0.82, groundColour: 0.085, food: 1.39 },
};

export interface HabitatLevels {
  /** Ground browner and barer than usual (0..1): grazing, damming, drought, a dry climate. */
  brown: number;
  /** Ground greener than usual (0..1): replanting, a wet climate. */
  green: number;
  /** Soil drier than usual (0..1): cracked earth, shrinking ponds. */
  dry: number;
  /** Soil wetter than usual (0..1): damp sheen, swollen ponds. */
  wet: number;
  /** Standing flood water (0..1). */
  flood: number;
  /** Frost on the ground (0..1), from the habitat's air temperature. */
  frost: number;
  /** Plant cover against a normal year: grass tufts and reeds are drawn this tall (0.25..1.2). */
  plants: number;
  /** Insects in the air against a normal year (0..1.6), from the food the habitat holds. */
  insects: number;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ramp = (v: number, a: number, b: number) => clamp((v - a) / (b - a), 0, 1);

export function habitatLevels(h: MainHabitat, r: ReturnType<LandscapeSource['habitatReport']>): HabitatLevels {
  const ref = REFERENCE[h];
  const relVeg = r.vegetation / Math.max(0.02, ref.vegetation);
  return {
    brown: ramp(r.groundColour - ref.groundColour, 0.06, 0.5),
    green: Math.max(ramp(ref.groundColour - r.groundColour, 0.03, 0.2), ramp(relVeg, 1.05, 1.3)),
    dry: ramp((ref.moisture - r.moisture) / ref.moisture, 0.3, 0.85),
    wet: ramp((r.moisture - ref.moisture) / (1 - ref.moisture), 0.35, 0.9),
    flood: ramp(r.flood, 0.05, 0.45),
    frost: ramp(-r.temperature, -3, 4),
    plants: clamp(relVeg, 0.25, 1.2),
    insects: clamp(r.meanFood / Math.max(0.05, ref.food), 0, 1.6),
  };
}

/** One action the player has under way, as the island shows it. */
export interface ActionView {
  kind: InterventionKind;
  habitat: MainHabitat | null;
  /** Share of the action's time used up (0..1). Seedlings grow and food piles shrink with it. */
  elapsed: number;
}

export function activeActions(src: LandscapeSource): ActionView[] {
  const out: ActionView[] = [];
  for (const i of src.activeInterventions) {
    if (src.day >= i.endDay) continue;
    const habitat = i.habitat && (MAIN as readonly string[]).includes(i.habitat) ? (i.habitat as MainHabitat) : null;
    if (i.habitat && !habitat) continue;
    out.push({ kind: i.kind, habitat, elapsed: clamp((src.day - i.startDay) / Math.max(0.01, i.endDay - i.startDay), 0, 1) });
  }
  return out;
}

/** Key for an action's props: the kind, and the habitat it is in (or 'island'). */
export const actionKey = (a: { kind: InterventionKind; habitat: MainHabitat | null }) => `${a.kind}:${a.habitat ?? 'island'}`;
