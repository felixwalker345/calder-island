# Environment layer

Headless, deterministic environment for Calder Island: habitats, seasons, weather
drift, events, intervention points and the selection pressures they create.
Implements `EnvironmentModel` from `src/simulation/types.ts`. No DOM, no
`Math.random`, no `Date.now`; all randomness comes from the `Rng` passed in.

## Use

```ts
import { createEnvironment, environmentFitness } from '../environment';

const env = createEnvironment();                       // options: see EnvironmentOptions
const sim = new Simulation(cfg, { env, fitness: environmentFitness });

env.step(1 / TICKS_PER_DAY, rng);                      // once per tick (the sim does this)
env.conditionsAt(x, y);                                // contract conditions + complexity, flood, burning, season
env.modifiersAt(x, y, phenotype);                      // per-cause daily hazards (birds, heat, cold, fire), nest failure, activity
env.applyIntervention({ kind: 'irrigate', habitat: 'grassland' });  // costs points
env.interventionOptions();                             // costs, cooldowns, availability for the UI
env.drainNotices();                                    // journal lines: events started/ended, seasons, interventions
env.habitatReports();                                  // per-habitat temperature, moisture, vegetation, food, scars
env.triggerEvent('drought', rng, { severity: 0.8 });   // campaign scripts and tests
```

Two ways to apply selection in the simulation:

1. **Fitness model (what the game uses):** pass `environmentFitness` as the sim's `FitnessModel<HabitatConditions>`.
   Survival = (background + `SELECTION.referenceHazard`) / (background + this phenotype's hazard).
   The reference is an ordinary day's risk, so a heatwave, a fire, open ground or hawk perches raise
   deaths there, cover lowers them, and the differences between phenotypes decide who is most at risk.
   (Until December 2026 the reference was the local average of all phenotypes, which shifted who died
   but never how many.)
2. **Per-cause hazards:** `env.modifiersAt(x, y, phenotype)` gives each cause separately, for the
   inspector and explanations. Don't add these to the base hazard as well as using the fitness model,
   or effects count twice.

## Model

| Part | File | Summary |
| --- | --- | --- |
| Habitats | `config.ts` | Woodland, grassland, rocky uplands, wetlands (+ beach fringe): food, shelter, bird exposure, climbing structure, temperature offset and swing, water retention, flammability |
| Climate | `climate.ts` | 4 x 30-day seasons; warm dry summer, cool wet winter; fast weather and slow multi-year drift as Ornstein-Uhlenbeck processes |
| Habitat dynamics | `environment.ts` | Moisture (rain in, evaporation out), vegetation (follows moisture and temperature), ground colour (green, straw, bare rock, ash), food capacity and regrowth |
| Food grid | `foodGrid.ts` | 20-unit cells over the island map, each with a habitat, food, burn scar, shelter from nearby trees and rocks, and a walkable point |
| Events | `events.ts` | Drought, heavy rain, cold snap, heatwave, wildfire, food boom / crash |
| Interventions | `config.ts` | Points (start 40, max 100, +0.5 a day); six helpful actions from 10 to 45 points and five stressors from 10 to 20, with cooldowns |
| Selection | `selection.ts` | Bird predation by camouflage, exposure, tail and size; heat and cold stress by size and colour; fire; nest failure; activity |

### Events

| Event | Type | Effect |
| --- | --- | --- |
| Drought | Lasting | Rain cut to about a tenth, +2 C. Grass dries to straw (brown camouflage wins). Soil stays parched for 40 days after |
| Heavy rain | Temporary | Rain x5, floods wetland and low grass, drowns nests |
| Cold snap | Temporary | Down to -10 C; uplands coldest. Large and brown cope better |
| Heatwave | Temporary | Up to +10 C; open ground and rock hottest. Small and green cope better |
| Wildfire | Lasting | Burns a patch of grassland (and woodland edge). Food zero, ground dark for about 120 days. Far likelier during droughts |
| Food boom / crash | Lasting | One habitat's food x1.5 or x0.55 for 120 to 240 days |

### Interventions

| Action | Cost | Tier | Effect |
| --- | --- | --- | --- |
| Scatter food | 10 | Minor | Food now in one habitat, +20% capacity for 5 days |
| Divert the stream | 15 | Minor | Keeps one habitat damp for 15 days (softens drought there) |
| Pile logs and stones | 20 | Moderate | +0.25 shelter in one habitat for 60 days |
| Replant | 25 | Moderate | 3x plant regrowth and scar recovery in one habitat for 20 days |
| Cut firebreaks | 30 | Moderate | Fire chance x0.3, spread x0.2 for 90 days |
| Seed clouds | 45 | Major | +3 mm/day rain island-wide for 8 days (half during drought) |

### Stressors (harsher conditions)

The player can also hinder the skinks in one habitat (the Hinder side of the field kit), to apply selection pressure on purpose. Like
everything else here they change the island, never the skinks: survival and breeding shift,
genes do not. Each one ends its helpful opposite in that habitat (and the reverse). Off when
`EnvironmentOptions.stressors` is false (campaign scenario 1).

| Action | Cost | Effect | Selects on |
| --- | --- | --- | --- |
| Let goats graze | 15 | Plant cover -25% of max at once, then held to 30% of normal (and eaten fast) for 30 days | Less food and shelter; barer, browner ground favours brown |
| Dam the stream | 15 | Moisture pulled towards 0.06 for 30 days, rain soaks in at 30%, stream-fed floor ignored | Plants wilt, ground turns straw, dry nests fail |
| Clear logs and brush | 15 | -0.3 shelter for 60 days | More bird attacks and heat and cold stress |
| Trap out insects | 10 | Food x0.35 now, capacity x0.6 for 15 days | Food shortage; large skinks need 1.5x food |
| Put up hawk perches | 20 | Bird hazard x2 for 60 days (`FitnessContext.birdPressure`) | Camouflage, size and tail against birds |

The research log records every action on the timeline. For a stressor the journal also
follows the skinks living in that habitat, and once it ends adds the survival comparison to
the timeline note (and can unlock the natural selection discovery from it).

### Trade-offs (no trait wins everywhere)

| Trait | Wins when | Loses when |
| --- | --- | --- |
| Green | Lush grass, woodland, wetland | Rock, straw, ash; heat is fine, cold slows it |
| Brown | Uplands, drought, burnt ground; active sooner when cool | Lush green ground; overheats in heatwaves |
| Large | Cold snaps (holds heat) | Heatwaves; slightly easier for birds to spot; needs 1.5x food (intrinsic, `TRAIT_LIFE_HISTORY`) |
| Small | Heatwaves; harder to spot | Cold snaps |
| Long tail | Woodland, uplands, escaping fire | Open grassland |
| Short tail | Open grassland | Woodland, uplands |

All numbers are in `config.ts`. Tests: `npx vitest run src/environment`.
