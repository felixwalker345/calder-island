# Tuning and the environment editor

`registry.ts` lists every number that shapes the island, selection and breeding (about 230), each with a plain label, a range and its default. The values stay where the code reads them:

| Object | File | What |
| --- | --- | --- |
| `LIFE`, `BREEDING`, `PHYSIOLOGY` | `src/organisms/lifecycle.ts` | Life stages, clutch size, breeding condition, background deaths, metabolism |
| `HABITATS`, `CLIMATE`, `ECOLOGY`, `SELECTION`, `EVENTS`, `EVENT_EFFECTS`, `INTERVENTIONS`, `INTERVENTION_EFFECTS`, `POINTS` | `src/environment/config.ts` | Environment |
| `DEFAULT_CONFIG` (crowding level, mutation rate, founders) | `src/simulation/simulation.ts` | Per-run simulation settings |
| `DEFAULTS` (food scale, starting points) | `src/environment/environment.ts` | Per-run environment settings |

Each entry's `set` writes the number in place, so code must read these objects when it uses them (never copy a value at start-up). A number added later to one of these objects shows up in the editor automatically under a name made from its key; give it a proper entry in `registry.ts`. The registry test fails until you do.

**Where the values apply.** `TuningController` (`controller.ts`) applies the player's values to sandbox islands only. Campaign scenarios always reset to the defaults before they are built, so the editor can never change a scenario. The values and named presets live in localStorage under `island-evolution.tuning`; presets also export and import as JSON files.

## Calibration report

```
CALIBRATE=1 SEEDS=12 npx vitest run src/tuning/__tests__/calibrate --disableConsoleIntercept
CALIBRATE=1 OVERRIDES='{"sel.camouflageSpan":3}' ...   # try values without editing code
```

Runs all four scenarios with no player help, plus three 6-year sandbox islands, and prints wins, objectives met, end populations, death causes and allele drift.

## Calibration pass (2026-12-13)

Unaided wins out of 12 seeds (the player's actions should lift these):

| Scenario | Before | After |
| --- | --- | --- |
| A new beginning | 0 (needs the player to inspect skinks) | 0 (same) |
| The long dry | 7 | 6 |
| Bottleneck | 8 | 7 |
| The changing island | 9 (trait shift 6) | 10 (trait shift 8) |

Sandbox islands still settle at 140 to 165 skinks from 40 founders within two to three years, reaching generation 5 by year 6.

Changes:

1. **Reproduction now responds to the phenotype** (`BREEDING.activityOnClutch = 1`, new). The selection code already worked out each phenotype's foraging activity (brown skin basks warmer, large bodies warm up slowly, everyone hides in a heatwave), but the simulation only ever used the survival half of the fitness model, so those trade-offs did nothing. A mother's clutch is now scaled by her activity relative to the average phenotype where she lays. This is the brief's "phenotypes influence survival and reproductive probabilities".
2. **Colour selection a little stronger** (`SELECTION.camouflageSpan` 1.9 to 2.4). A skink on the wrong ground is now about 3.5x as likely to be taken as one that matches, within the 2x to 4x seen in predation studies on mismatched lizards and clay models. Colour change shows up within a scenario more often, without swamping drift.
3. **Hard-coded breeding numbers moved into config** (no value changed): clutch size formula, breeding condition, mating costs, crowding, background deaths by stage, metabolism, starvation and recovery rates.
4. `TRAIT_LIFE_HISTORY.size.large.foodNeed` 1.5 to 1.45 to match what the simulation actually uses (it is a read-only summary).

Reviewed and kept: life stages and lifespan (maturity 0.75 to 1 year, elders from 3.5, max 5.5: three or four breeding seasons), clutch 2 to 4 with at most two clutches a season, background deaths (about 17% of adults a year before birds, heat and cold; roughly 45% of hatchlings die before maturity), mutation rate 1 in 1,000 (exaggerated on purpose so a class sees new alleles; the editor's help text says so), event rates (a drought about one summer in four, a heatwave or cold snap most years), intervention costs against 60 points a year, and the habitat profiles.

Noted, not changed: the population is held near the crowding level (170) more by the crowding death rate than by food, so starvation is a minor cause of death outside droughts. Lowering `env.foodScale` and raising `sim.softCap` would make food the limit, but it moves every scenario's balance, so it is left as a choice to try in the editor.
