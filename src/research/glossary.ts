/**
 * Short definitions for the research journal's glossary. Plain English, one or two sentences each,
 * written for ages 14-18. Keep them scientifically careful: evolution has no goal or intent.
 */
export type TermId =
  | 'population' | 'gene' | 'allele' | 'genotype' | 'phenotype' | 'dominant' | 'recessive'
  | 'homozygous' | 'heterozygous' | 'carrier' | 'variation' | 'inheritance' | 'alleleFrequency'
  | 'evolution' | 'naturalSelection' | 'fitness' | 'adaptation' | 'mutation' | 'geneticDrift'
  | 'bottleneck' | 'fixed' | 'geneticDiversity' | 'generation' | 'hardyWeinberg';

export interface Term { id: TermId; word: string; def: string }

export const GLOSSARY: readonly Term[] = [
  { id: 'adaptation', word: 'Adaptation', def: 'A trait that helps organisms survive or reproduce in their environment, or the process by which such traits become more common over generations through natural selection. Individuals do not adapt by trying; the population changes because some survive and breed more than others.' },
  { id: 'allele', word: 'Allele', def: 'One version of a gene. On Calder Island the colour gene has two alleles: G (green) and g (brown).' },
  { id: 'alleleFrequency', word: 'Allele frequency', def: 'The share of all copies of a gene in the population that are one particular allele. If 30 out of 100 copies are g, the frequency of g is 30%.' },
  { id: 'bottleneck', word: 'Bottleneck', def: 'A sharp drop in population size. Only the survivors’ alleles reach the next generation, so some alleles can be lost by chance and diversity falls.' },
  { id: 'carrier', word: 'Carrier', def: 'An organism with one copy of a recessive allele that does not show the recessive trait, but can pass the allele to its offspring.' },
  { id: 'dominant', word: 'Dominant', def: 'An allele whose trait shows up even when only one copy is present. G is dominant, so GG and Gg skinks are both green.' },
  { id: 'evolution', word: 'Evolution', def: 'Change in the allele frequencies of a population over generations. It happens to populations, not to individuals.' },
  { id: 'fitness', word: 'Fitness', def: 'How well an organism survives and reproduces in a particular environment, compared with others. A trait that raises fitness in one place or season can lower it in another.' },
  { id: 'fixed', word: 'Fixed allele', def: 'An allele that every member of the population carries, because all the other versions of that gene have been lost.' },
  { id: 'gene', word: 'Gene', def: 'A section of DNA that affects a trait. Each skink has two copies of every gene, one from each parent.' },
  { id: 'generation', word: 'Generation', def: 'One step in a family line: parents are one generation and their offspring the next. The founders on Calder Island are generation 0.' },
  { id: 'geneticDiversity', word: 'Genetic diversity', def: 'How much variety there is in a population’s genes. More diversity means a better chance that some individuals can cope with a new challenge.' },
  { id: 'geneticDrift', word: 'Genetic drift', def: 'Random change in allele frequencies caused by which individuals happen to survive and breed. It has no direction and is strongest in small populations.' },
  { id: 'genotype', word: 'Genotype', def: 'The pair of alleles an organism carries for a gene, such as Gg.' },
  { id: 'hardyWeinberg', word: 'Hardy-Weinberg balance', def: 'The genotype shares you would expect (p², 2pq, q²) if mating were random and nothing else was acting. Gaps from it are clues that something is.' },
  { id: 'heterozygous', word: 'Heterozygous', def: 'Carrying two different alleles for a gene, such as Gg.' },
  { id: 'homozygous', word: 'Homozygous', def: 'Carrying two copies of the same allele for a gene, such as GG or gg.' },
  { id: 'inheritance', word: 'Inheritance', def: 'Passing alleles from parents to offspring. Each parent passes on one of its two copies of each gene, chosen at random.' },
  { id: 'mutation', word: 'Mutation', def: 'A random change in DNA when it is copied. Most do nothing useful; a few help and some harm. Mutations happen by chance, not because an organism needs them.' },
  { id: 'naturalSelection', word: 'Natural selection', def: 'When individuals with some traits survive or reproduce more than others in their environment, so the alleles behind those traits become more common in later generations.' },
  { id: 'phenotype', word: 'Phenotype', def: 'What an organism is like: its visible traits, such as colour, size and tail length. It depends on the genotype.' },
  { id: 'population', word: 'Population', def: 'All the members of one species living in one place that can breed with each other. Here, every skink on Calder Island.' },
  { id: 'recessive', word: 'Recessive', def: 'An allele whose trait only shows when there are two copies. A skink is brown only if it is gg.' },
  { id: 'variation', word: 'Variation', def: 'Differences between individuals of the same species. Natural selection can only act on variation that is already there.' },
];

export const TERM: Record<TermId, Term> = Object.fromEntries(GLOSSARY.map(t => [t.id, t])) as Record<TermId, Term>;
