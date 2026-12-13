/**
 * Core genetic types for Calder Island skinks.
 *
 * Diploid model: each organism carries two alleles at each of three loci.
 * Upper case = dominant allele, lower case = recessive allele.
 */

export const LOCI = ["G", "L", "T"] as const;
export type Locus = (typeof LOCI)[number];

/** The two alleles that can occur at a given locus, e.g. 'G' | 'g'. */
export type AlleleOf<L extends Locus> = L | Lowercase<L>;
export type Allele = AlleleOf<Locus>;

/** Two alleles at one locus: [from mother, from father]. */
export type AllelePair<L extends Locus> = readonly [AlleleOf<L>, AlleleOf<L>];

/** A full diploid genotype. Treat as immutable: selection never edits genes. */
export type Genotype = {
  readonly [L in Locus]: AllelePair<L>;
};

/** A haploid gamete: one allele per locus. */
export type Gamete = {
  readonly [L in Locus]: AlleleOf<L>;
};

export type Colour = "green" | "brown";
export type BodySize = "large" | "small";
export type TailLength = "long" | "short";

/** Visible traits. Derived from the genotype, never stored separately. */
export interface Phenotype {
  readonly colour: Colour;
  readonly size: BodySize;
  readonly tail: TailLength;
}

export type Trait = keyof Phenotype;

/** Which trait each locus controls, and its dominant / recessive forms. */
export const LOCUS_INFO = {
  G: { trait: "colour", gene: "Pigmentation", dominant: "green", recessive: "brown" },
  L: { trait: "size", gene: "Body size", dominant: "large", recessive: "small" },
  T: { trait: "tail", gene: "Tail length", dominant: "long", recessive: "short" },
} as const satisfies Record<Locus, { trait: Trait; gene: string; dominant: string; recessive: string }>;

/** Genotype class at one locus. */
export type LocusGenotypeClass = "homozygousDominant" | "heterozygous" | "homozygousRecessive";

/** A mutation that happened while forming a gamete. */
export interface MutationEvent {
  readonly locus: Locus;
  readonly from: Allele;
  readonly to: Allele;
  readonly parent: "mother" | "father";
}
