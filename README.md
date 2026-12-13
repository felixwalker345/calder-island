# Calder Island

A real-time evolution game for secondary-school biology (ages 14 to 18). A small population of fictional island skinks lives, feeds, breeds and dies on an illustrated island. You look after the island, not the skinks: you can change food, water, shelter and the weather, but never a skink's genes. Evolution happens on its own, through inheritance, mutation, genetic drift and natural selection.

**Play it:** https://felixwalker345.github.io/calder-island/ (desktop or phone, no install).

## The game

- **The island.** One hand-designed island with four habitats: woodland (shade and shelter), grassland (open and exposed), rocky uplands (sparse, hot and cold extremes) and wetlands (fresh water, most food). Seasons turn every 30 game-days, the weather drifts, and events arrive on their own: drought, heavy rain, heatwave, cold snap, wildfire, insect booms and crashes. Birds of prey hunt over open ground.
- **The skinks.** Every skink is simulated on its own, from egg to hatchling, juvenile and adult. Each has two copies of three genes with complete dominance: colour (G green, g brown), body size (L large, l small) and tail length (T long, t short). Its look is drawn from its genotype. Click a skink to see its genes, health, parents, offspring and whether its traits help or hurt where it is standing.
- **What you can do.** Pause, play and fast-forward. Spend intervention points, which refill slowly, on six Help actions (scatter food, divert the stream, pile logs and stones, replant, cut firebreaks, seed clouds) or five Hinder actions that put the population under pressure (let goats graze, dam the stream, clear logs and brush, trap out insects, put up hawk perches).
- **Research notebook** (press R). Charts of population, allele frequencies, genotypes, traits and genetic diversity over time, a Selection tab that shows which form of each trait does better in each habitat and why, a timeline, and a journal that unlocks eight concepts (variation, inheritance, dominance, mutation, natural selection, adaptation, drift, bottlenecks) from things that really happened in your run.
- **Modes.** *Sandbox* has every tool, a climate dial, event triggers and an environment editor, and no goals. *Survival campaign* has four scenarios that open in order: A New Beginning, The Long Dry Season, Population Bottleneck (a cyclone) and A Changing Island. Each has goals, bonus goals and a closing question. If the skinks die out, a summary explains what happened, which pressures mattered, how diversity changed and which traits rose or fell.
- **Saving.** The game saves in the browser automatically; **Continue** on the title screen picks up where you left off.

## Run it locally

Needs Node 22.

```
npm install
npm run dev      # play at http://localhost:5173
npm test         # headless tests (Vitest)
npm run build    # static build in dist/
```

Every push to `main` runs the tests and the build, then deploys `dist/` to GitHub Pages (`.github/workflows/deploy.yml`).

## How the code is organised

| Folder | What it holds |
| --- | --- |
| `src/simulation/` | The tick loop (`Simulation`), organisms and the shared types in `types.ts` |
| `src/organisms/` | Life-cycle and physiology constants (life stages, breeding, metabolism) |
| `src/genetics/` | Genotypes, phenotypes, meiosis, mutation, fitness hooks and population statistics. See its README. |
| `src/environment/` | Habitats, seasons, weather, events, interventions and selection pressures. See its README. |
| `src/world/` | The fixed island map, habitat raster, trees and rocks (no DOM) |
| `src/core/` | Seeded RNG, noise, the `Game` that ties the run to the screen, and the controls view |
| `src/campaign/` | Scenarios, objectives, run log, progress and the extinction summary |
| `src/research/` | Research log, charts, journal, glossary and the Selection tab |
| `src/save/` | Versioned save file and the localStorage slot |
| `src/tuning/` | The sandbox environment editor's registry of every tuning value. See its README for the calibration report. |
| `src/rendering/` | Canvas renderer: terrain, skink rig, birds, storm, weather |
| `src/ui/`, `src/audio/`, `src/tutorial/` | React interface, synthesised sound, the opening tour |

Rules for simulation, genetics, environment, world and campaign code: no DOM, no `Math.random`, no `Date.now`. Take randomness from the `Rng` passed in, so the same seed always gives the same run. The simulation runs on a fixed timestep (20 ticks per game-day), independent of the frame rate.

## Science notes

- Genes are never changed after birth (genotypes are frozen). The environment only changes who survives and breeds.
- Mutation is rare and symmetric (G to g as likely as g to G), so it adds variation without a direction. The rate, 1 in 1,000 per gene copy per egg, is far higher than in nature so it can be seen in a lesson.
- Drift comes from finite, random mating and is strongest in small populations. Tests check Mendelian ratios, Hardy-Weinberg proportions, drift with no preferred direction, and that no trait is best in every habitat.

## Developer notes

**Balance report** for the campaign with no player help: `BALANCE=1 npx vitest run src/campaign/__tests__/balance.test.ts --disableConsoleIntercept` (`ONLY=longDry SEEDS=8` to narrow it). In dev builds `window.game` is the running `Game`.

**Saving.** One island is kept in localStorage under `island-evolution.save`. The storage keys and the save's `app` id keep the game's original working name on purpose, so saves made before the rename to Calder Island still load. Campaign progress stays under `island-evolution.campaign`, separately, so it survives a new run. The game autosaves every 20 seconds while a run is open, when the tab is hidden or closed, on leaving to the menu and when a scenario ends. **Continue** restores the run paused.

A save holds the whole run: simulation (organisms, seeded RNG state, queued commands, stats, recent events), environment, run log, campaign progress, research log and journal, plus the camera. Dead skinks are dropped except those the living still point at (parents, mates). A restored run continues exactly as if it had never stopped: `src/save/__tests__/save.test.ts` checks this.

When you change anything that is saved, bump `SAVE_VERSION` in `src/save/schema.ts` and add a migration from the previous version, or make the new field optional with a sensible default. Saves from a newer game are refused rather than misread. If storage is full, the save is retried with older research history thinned out; if that still does not fit, the previous save is kept and the player is told once.
