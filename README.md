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
| `src/world/` | Living island | Fixed Wren Island geometry, habitat raster, trees, rocks (no DOM) |
| `src/core/` | Living island | Seeded RNG, maths, noise |
| `src/rendering/`, `src/ui/` | Living island | Canvas renderer, React UI |
| `src/genetics/` | Genetics engine | Genotype, Phenotype, phenotypeOf, breed, FitnessModel, stats |
| `src/environment/` | Environment and events | Implements `EnvironmentModel` from `src/simulation/types.ts` |
| `src/campaign/` | Modes and campaign | Scenarios, objectives, run log (death causes, climate), progress in localStorage, extinction summary. Headless. |

Rules for simulation, genetics, environment and world code: no DOM, no `Math.random`, no `Date.now`; take randomness from the `Rng` passed in.


## Modes

The game opens on a title screen (a sandbox island plays behind it). **Sandbox** has every tool and no goals. **Survival campaign** has four scenarios in `src/campaign/scenarios.ts`; each opens when the previous one is completed. Balance report for the scenarios with no player help: `BALANCE=1 npx vitest run src/campaign/__tests__/balance.test.ts` (`ONLY=longDry SEEDS=8` to narrow it). In dev builds `window.game` is the running `Game`.
