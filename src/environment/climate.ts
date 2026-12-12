/**
 * Seasons and weather. The island has a smooth seasonal cycle (warm dry
 * summers, cool wet winters) plus two slow random wanderings: day-to-day
 * weather that forgets itself in about five days, and climate drift that
 * wanders over a few years. Both are Ornstein-Uhlenbeck processes, so they
 * drift gradually and always pull back towards normal.
 */
import type { Rng } from '../simulation/types';
import type { Season } from './types';
import { CLIMATE, DAYS_PER_SEASON, DAYS_PER_YEAR } from './config';
import { SEASONS } from './util';

export function seasonOf(day: number): Season {
  const d = ((day % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  return SEASONS[Math.floor(d / DAYS_PER_SEASON)];
}

/** Year phase in radians; 0 at the start of spring. Mid-summer (day 45) is warmest. */
function phase(day: number): number {
  return ((day - 45) / DAYS_PER_YEAR) * 2 * Math.PI;
}

/** Seasonal baseline air temperature (deg C) with no weather. */
export function baselineTemperature(day: number): number {
  return CLIMATE.meanTemp + CLIMATE.seasonalTempSwing * Math.cos(phase(day));
}

/** Seasonal baseline rainfall (mm/day). Wettest half a year from mid-summer. */
export function baselineRainfall(day: number): number {
  return CLIMATE.meanRain - CLIMATE.seasonalRainSwing * Math.cos(phase(day));
}

/** Standard normal from two uniforms (Box-Muller). Always draws exactly two numbers. */
export function gaussian(rng: Rng): number {
  const u = Math.max(rng.next(), 1e-12);
  const v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** One exact Ornstein-Uhlenbeck step with stationary s.d. sigma and time constant tau. */
export function ouStep(x: number, dt: number, tau: number, sigma: number, z: number): number {
  const a = Math.exp(-dt / tau);
  return x * a + sigma * Math.sqrt(1 - a * a) * z;
}
