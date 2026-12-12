/**
 * JSON with the few numbers plain JSON loses: Infinity, -Infinity and NaN
 * (the sandbox's unlimited intervention points, cooldowns that never started).
 * They are written as {"$num": "Infinity"} and read back as numbers.
 */
const TAG = '$num';

export function encode(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? { [TAG]: String(v) } : v));
}

export function decode(text: string): unknown {
  return JSON.parse(text, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const keys = Object.keys(v);
      if (keys.length === 1 && keys[0] === TAG) return Number(v[TAG]);
    }
    return v;
  });
}
