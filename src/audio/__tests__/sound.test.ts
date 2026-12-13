import { describe, expect, it } from 'vitest';
import { sound } from '../sound';

// Outside a browser there is no AudioContext: every call must be a harmless no-op.
describe('sound without Web Audio', () => {
  it('ignores cues and ambient updates', () => {
    expect(() => {
      sound.ambient({ raining: true, season: 'winter', speed: 6, active: true });
      for (const c of ['click', 'intervene', 'stress', 'refuse', 'event', 'eventEnd', 'mutation', 'discovery', 'won', 'failed', 'extinct', 'select', 'loss'] as const) sound.cue(c);
    }).not.toThrow();
  });
  it('tracks the mute switch and tells subscribers', () => {
    let calls = 0; const off = sound.subscribe(() => calls++);
    sound.setMuted(true); expect(sound.isMuted()).toBe(true);
    sound.setMuted(false); expect(sound.isMuted()).toBe(false);
    off(); expect(calls).toBe(2);
  });
});
