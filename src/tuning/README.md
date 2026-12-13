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

## Independent audit (2026-12-13)

A fresh review of every value, run with the audit report:

```
AUDIT=scenarios [HELP=1] SEEDS=12 npx vitest run src/tuning/__tests__/audit --disableConsoleIntercept
AUDIT=actions CTX=calm|drought ...   # each action used once against the same seed without it
AUDIT=genetics ...                    # Mendel, Hardy-Weinberg and drift inside the live simulation
AUDIT=traits ...                      # which form of each trait is favoured, habitat by habitat
AUDIT=diag ONLY=longDry ...           # where the skinks are and what favours them, every 30 days
```

`HELP=1` adds a simple helpful player (irrigates in droughts, replants bare ground, scatters food in the breeding season, never uses a stressor), so a scenario's unaided and helped win rates can be compared.

Changes:

1. **Small skinks now breed younger, as documented** (code fix, no value changed). Breeding also required the adult stage (from day 120), so `LIFE.matureSmall` (90 days) did nothing and both sizes bred from day 120. Size had no maturity trade-off at all. Juveniles past their size's breeding age can now breed.
2. **`EVENT_EFFECTS.fireVegetationLeft` now does something** (code fix, same 0.15). Burnt ground used a hard-coded 0.85, so the slider was dead.
3. **Replant speeds burn scars by `replantGrowthMultiplier`** (code fix, same 3) instead of a hard-coded 3.
4. **The changing island is harder**: warming 5 to 6 °C, rain loss 50% to 65%, finish with 110 to 125 skinks. Unaided wins fell from 10/12 to 5/12 (7/16 in the audit), while the helpful player wins 13/16. Before, help made no difference because 110 was below what the island holds anyway.
5. `TRAIT_LIFE_HISTORY` no longer lists reserve capacities the simulation never used (large 1.6, long tail 1.15).

Unaided wins out of 12 seeds after the audit: A new beginning 0 (needs the player to inspect skinks), The long dry 6 (12/12 with the helpful player), Bottleneck 10, The changing island 5.

## Hazards change how many skinks die (2026-12-13)

Survival used to be measured against the average phenotype *at the same spot*, so birds, heat, cold, fire, cover and hawk perches only changed which skinks died, never how many. It is now measured against a fixed yardstick, `SELECTION.referenceHazard` = 0.001: the environmental risk the average skink meets on an ordinary sandbox day. A heatwave, a fire, open ground or perches now kill more skinks there, cover saves some, and the differences between phenotypes still decide who is most at risk. Hawk perches went from 2× to 3× bird risk, so a 20-point stressor visibly thins the skinks that stand out.

Unaided wins out of 12, and the helpful player from the audit report (`HELP=1`):

| Scenario | Unaided | Helped |
| --- | --- | --- |
| A new beginning | 0 (needs inspecting) | 0 (same) |
| The long dry | 6 | 11 |
| Bottleneck | 8 | 7 (mostly luck, as intended) |
| The changing island | 6 | 9 (heat now kills about 70 to 90 skinks over the four years; shelter helps) |

The sandbox still settles at 140 to 165 skinks. A single wildfire can now kill a couple of dozen.
