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

Rules for simulation, genetics, environment and world code: no DOM, no `Math.random`, no `Date.now`; take randomness from the `Rng` passed in.
