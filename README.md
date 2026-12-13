# Island Evolution

Real-time population genetics game. Vite + React + TypeScript, Canvas 2D.

```
npm install
npm run dev      # play
npm test         # headless tests (Vitest)
npm run build    # static build in dist/
```

## Who owns what

| Folder | Owner thread | Notes |
| --- | --- | --- |
| `src/simulation/` | Living island | `types.ts` is the shared contract; `Simulation` tick loop |
| `src/organisms/` | Living island | Behaviour state machine, life cycle |
| `src/world/` | Living island | Fixed Calder Island geometry, habitat raster, trees, rocks (no DOM) |
| `src/core/` | Living island | Seeded RNG, maths, noise |
| `src/rendering/`, `src/ui/` | Living island | Canvas renderer, React UI |
| `src/genetics/` | Genetics engine | Genotype, Phenotype, phenotypeOf, breed, FitnessModel, stats |
| `src/environment/` | Environment and events | Implements `EnvironmentModel` from `src/simulation/types.ts` |
| `src/save/` | Save and load | Versioned save file, localStorage slot, quota handling. Headless except `browserStore()`. |
| `src/campaign/` | Modes and campaign | Scenarios, objectives, run log (death causes, climate), progress in localStorage, extinction summary. Headless. |

Rules for simulation, genetics, environment and world code: no DOM, no `Math.random`, no `Date.now`; take randomness from the `Rng` passed in.


## Modes

The game opens on a title screen (a sandbox island plays behind it). **Sandbox** has every tool and no goals. **Survival campaign** has four scenarios in `src/campaign/scenarios.ts`; each opens when the previous one is completed. Balance report for the scenarios with no player help: `BALANCE=1 npx vitest run src/campaign/__tests__/balance.test.ts` (`ONLY=longDry SEEDS=8` to narrow it). In dev builds `window.game` is the running `Game`.

**Environment editor** (sandbox only): every tuning value with a label, range, default, reset and presets. See `src/tuning/README.md`, which also has the calibration report and the reasoning behind the defaults.

## Saving

One island is kept in localStorage under `island-evolution.save` (the storage keys and the save's `app` id keep the game's old repo name on purpose, so saves made before the rename to Calder Island still load) (campaign leaves stay under `island-evolution.campaign`, separately, so they survive a new run). The game autosaves every 20 seconds while a run is open, when the tab is hidden or closed, on leaving to the menu and when a scenario ends; **Continue** on the title screen restores it paused.

A save holds the whole run: simulation (organisms, seeded RNG state, queued commands, stats, recent events), environment, run log, campaign progress, research log and journal, plus the camera. Dead skinks are dropped except those the living still point at (parents, mates), since nothing else reads them. A restored run continues exactly as if it had never stopped: `src/save/__tests__/save.test.ts` checks this byte for byte.

When you change anything that is saved, bump `SAVE_VERSION` in `src/save/schema.ts` and add a migration from the previous version. Saves from a newer game are refused rather than misread. If storage is full, the save is retried with older research history thinned out; if that still does not fit, the previous save is kept and the player is told once.
