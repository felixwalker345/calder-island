import { SimRng } from '../../core/rng';
import { createEnvironment, type IslandEnvironment } from '..';
import type { EnvironmentOptions } from '../types';
import { TICKS_PER_DAY } from '../../simulation/types';

export const DT = 1 / TICKS_PER_DAY;

export function rngOf(seed: number): SimRng {
  return new SimRng(seed);
}

/** A quiet environment: no random events, optional weather noise. */
export function quietEnv(opts: EnvironmentOptions = {}): IslandEnvironment {
  return createEnvironment({ randomEvents: false, weatherNoise: false, ...opts });
}

export function runDays(env: IslandEnvironment, rng: SimRng, days: number, each?: (day: number) => void): void {
  const ticks = Math.round(days * TICKS_PER_DAY);
  for (let i = 0; i < ticks; i++) {
    env.step(DT, rng);
    if (each && (i + 1) % TICKS_PER_DAY === 0) each(env.day);
  }
}

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
