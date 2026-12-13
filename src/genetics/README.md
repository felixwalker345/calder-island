# Genetics engine

Headless, UI-free population genetics for Calder Island skinks. No DOM, no React.

- `types.ts` – loci G/g (colour), L/l (size), T/t (tail); `Genotype`, `Phenotype`, `MutationEvent`.
- `genotype.ts` – `phenotypeOf` (complete dominance), `parseGenotype("GgLlTt")`, `genotypeToString`, `randomGenotype(rng, freqs)`. Genotypes are deeply frozen.
- `inheritance.ts` – `breed(mother, father, rng, { mutationRate })` → `{ genotype, mutations }`. One allele from each parent per locus, independent assortment, symmetric mutation at 1e-3 per allele per birth by default. `crossProbabilities` gives exact Punnett square odds.
- `fitness.ts` – `FitnessModel<Ctx>` with `survival` and `reproduction` multipliers that the environment supplies (`traitFitness`, `combineFitness`, `deathProbability`, `survives`, `weightedIndex`). Selection only changes who lives and breeds; it never edits genes.
- `stats.ts` – `populationStats(genotypes)`: allele, genotype and phenotype frequencies, Hardy-Weinberg expectations, observed/expected heterozygosity, F, fixation, distinct genotypes; `hardyWeinbergChiSquare`.
- `population.ts` – `nextGeneration` Wright-Fisher helper for tests, forecasts and teaching panels.
- `rng.ts` – `RandomSource` (`{ next(): number }`) accepted everywhere; `createRng(seed)` is a seeded mulberry32.

Tests: `npx vitest run src/genetics` (Mendelian 3:1, 1:2:1, 1:1, 9:3:3:1; Hardy-Weinberg; drift vs population size; mutation rate and direction; selection).
