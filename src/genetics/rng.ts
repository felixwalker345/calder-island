/**
 * Anything that yields uniform floats in [0, 1). Every genetics function
 * accepts this, so the simulation can pass in its own seeded generator.
 */
export interface RandomSource {
  next(): number;
}

/** Uniform integer in [0, maxExclusive). */
export function randInt(r: RandomSource, maxExclusive: number): number {
  return Math.floor(r.next() * maxExclusive);
}

/** True with probability p. */
export function chance(r: RandomSource, p: number): boolean {
  return r.next() < p;
}

/**
 * Seeded pseudo-random number generator (mulberry32).
 *
 * Every random event in the genetics engine (gamete formation, mutation,
 * survival and mating draws) goes through an Rng so a run can be replayed
 * exactly from its seed.
 */
export interface Rng extends RandomSource {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** True with probability p. */
  chance(p: number): boolean;
  /** Pick a uniformly random element. */
  pick<T>(items: readonly T[]): T;
  /** Independent generator derived from this one (for sub-systems). */
  fork(): Rng;
  /** Current internal state, so a run can be saved and resumed. */
  readonly state: number;
}

function hashSeed(seed: number | string): number {
  if (typeof seed === "number") return seed >>> 0;
  // FNV-1a for string seeds.
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function createRng(seed: number | string = 1): Rng {
  let s = hashSeed(seed);
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng: Rng = {
    next,
    int: (max) => Math.floor(next() * max),
    chance: (p) => next() < p,
    pick: (items) => {
      if (items.length === 0) throw new Error("pick() from empty list");
      return items[Math.floor(next() * items.length)];
    },
    fork: () => createRng(Math.floor(next() * 4294967296)),
    get state() {
      return s;
    },
  };
  return rng;
}
