/**
 * Calder Island's sound, all synthesised with the Web Audio API (no audio files, nothing to license).
 *
 * - An ambient bed that follows the island: surf swelling on the shore, a breeze, rain when it rains,
 *   and the odd bird (fewer in winter and none in the rain).
 * - Short, soft cues for what the player does and what happens: an intervention landing, an event,
 *   a mutation, a journal discovery, a scenario won or lost.
 *
 * Browsers only allow audio after a click or key press, so nothing is created until then.
 * The mute choice is remembered between visits.
 */
import type { Season } from '../simulation/types';

export type Cue =
  | 'click' | 'intervene' | 'stress' | 'refuse' | 'event' | 'eventEnd' | 'mutation'
  | 'discovery' | 'won' | 'failed' | 'extinct' | 'select' | 'loss' | 'hawk';

export interface AmbientState { raining: boolean; season: Season; speed: number; active: boolean }

const MUTE_KEY = 'island-evolution.muted';
/** A pentatonic scale on C keeps every cue consonant with every other. */
const NOTE = { C4: 261.6, D4: 293.7, E4: 329.6, G4: 392, A4: 440, C5: 523.3, D5: 587.3, E5: 659.3, G5: 784, A5: 880, C6: 1046.5, D6: 1174.7, E6: 1318.5, G6: 1568 };

class SoundScape {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private ambBus!: GainNode;
  private cueBus!: GainNode;
  private waves!: GainNode; private wind!: GainNode; private rain!: GainNode;
  private noise!: AudioBuffer;
  private nextSwell = 0; private nextGust = 0; private nextBird = 0; private nextDrip = 0;
  private state: AmbientState = { raining: false, season: 'spring', speed: 1, active: false };
  private lastCue = new Map<Cue, number>();
  private listeners = new Set<() => void>();
  muted = readMuted();

  constructor() {
    if (typeof window === 'undefined') return;
    const unlock = () => { this.start(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.visibilityState === 'hidden') void this.ctx.suspend(); else if (!this.muted) void this.ctx.resume();
    });
  }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  isMuted = () => this.muted;

  setMuted(m: boolean): void {
    this.muted = m;
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* private mode */ }
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t); this.master.gain.setTargetAtTime(m ? 0 : 0.9, t, 0.12);
      if (!m) void this.ctx.resume();
    } else if (!m) this.start();
    for (const l of this.listeners) l();
  }

  /** Create the audio graph (must run inside a user gesture the first time). */
  private start(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC(); this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3; comp.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.9; this.master.connect(comp);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0; this.ambBus.connect(this.master);
    this.cueBus = ctx.createGain(); this.cueBus.gain.value = 1.2; this.cueBus.connect(this.master);
    // two seconds of soft (pinkish) noise, looped, feeds the surf, wind and rain
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.03; b1 = 0.985 * b1 + w * 0.06; b2 = 0.95 * b2 + w * 0.12; d[i] = (b0 + b1 + b2 + w * 0.05) * 0.9; }
    }
    this.noise = buf;
    this.waves = this.noiseLayer('lowpass', 420, 0.7, 0.05);
    this.wind = this.noiseLayer('bandpass', 700, 0.6, 0.012);
    this.rain = this.noiseLayer('highpass', 1800, 0.5, 0);
    if (this.muted) void ctx.suspend();
    this.apply();
  }

  private noiseLayer(type: BiquadFilterType, freq: number, q: number, gain: number): GainNode {
    const ctx = this.ctx!; const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(this.ambBus); src.start(ctx.currentTime, Math.random() * 2);
    return g;
  }

  /** Call every frame or so; cheap when nothing is due. */
  ambient(s: AmbientState): void {
    const changed = s.raining !== this.state.raining || s.active !== this.state.active || s.season !== this.state.season;
    this.state = s;
    if (!this.ctx || this.muted) return;
    if (changed) this.apply();
    const t = this.ctx.currentTime;
    // surf: slow swells, each one a breath in and out
    if (t > this.nextSwell) {
      const dur = 5 + Math.random() * 4, peak = 0.07 + Math.random() * 0.06;
      const g = this.waves.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(peak, t + dur * 0.4); g.linearRampToValueAtTime(0.025, t + dur);
      this.nextSwell = t + dur * 0.92;
    }
    if (t > this.nextGust) {
      const dur = 4 + Math.random() * 6, peak = (s.season === 'winter' ? 0.03 : 0.016) + Math.random() * 0.012 + (s.raining ? 0.012 : 0);
      const g = this.wind.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(peak, t + dur * 0.5); g.linearRampToValueAtTime(peak * 0.35, t + dur);
      this.nextGust = t + dur;
    }
    if (!s.raining && t > this.nextBird) {
      const rate = s.season === 'winter' ? 0.03 : s.season === 'autumn' ? 0.08 : 0.16;
      if (this.nextBird > 0) this.bird(t + 0.05);
      this.nextBird = t + (-Math.log(1 - Math.random()) / rate) + 1.5;
    }
    if (s.raining && t > this.nextDrip) { this.drip(t + 0.02); this.nextDrip = t + 0.08 + Math.random() * 0.35; }
  }

  private apply(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = this.state;
    this.ambBus.gain.setTargetAtTime(s.active ? 1 : 0.45, t, 0.8);
    this.rain.gain.setTargetAtTime(s.raining ? 0.08 : 0, t, 1.5);
  }

  /** A small songbird: two to five quick whistled notes, placed somewhere left or right. */
  private bird(t: number): void {
    const ctx = this.ctx!; const pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8;
    const out = ctx.createGain(); out.gain.value = 0.022 + Math.random() * 0.018; out.connect(pan).connect(this.ambBus);
    const base = 2300 + Math.random() * 1400, n = 2 + ((Math.random() * 4) | 0), kind = (Math.random() * 3) | 0;
    for (let i = 0; i < n; i++) {
      const s = t + i * (0.09 + Math.random() * 0.05), d = 0.05 + Math.random() * 0.05;
      const o = ctx.createOscillator(); o.type = 'sine';
      const f0 = base * (1 + (kind === 0 ? i * 0.06 : kind === 1 ? -i * 0.05 : (i % 2) * 0.12));
      o.frequency.setValueAtTime(f0, s); o.frequency.exponentialRampToValueAtTime(f0 * (kind === 1 ? 0.8 : 1.3), s + d);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(1, s + 0.01); g.gain.exponentialRampToValueAtTime(0.001, s + d);
      o.connect(g).connect(out); o.start(s); o.stop(s + d + 0.02);
    }
  }

  /** One raindrop on a leaf. */
  private drip(t: number): void {
    const ctx = this.ctx!; const o = ctx.createOscillator(); const g = ctx.createGain(); const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 2 - 1; const f = 1200 + Math.random() * 1800;
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.6, t + 0.03);
    g.gain.setValueAtTime(0.012 * Math.random(), t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.04);
    o.connect(g).connect(p).connect(this.ambBus); o.start(t); o.stop(t + 0.05);
  }

  /** A soft mallet note: a sine with a quieter octave above, quick attack and a natural decay. */
  private note(freq: number, t: number, dur: number, gain: number, bright = 0.25): void {
    const ctx = this.ctx!; const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    g.connect(this.cueBus);
    const a = ctx.createOscillator(); a.frequency.value = freq; a.connect(g); a.start(t); a.stop(t + dur + 0.05);
    if (bright > 0) { const b = ctx.createOscillator(), bg = ctx.createGain(); b.type = 'triangle'; b.frequency.value = freq * 2; bg.gain.value = bright; b.connect(bg).connect(g); b.start(t); b.stop(t + dur * 0.5); }
  }

  cue(c: Cue): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    // the same cue twice in quick succession (e.g. at fast forward) plays once
    const gap = c === 'click' ? 0.04 : c === 'mutation' || c === 'loss' ? 1.5 : c === 'hawk' ? 3 : 0.25;
    if (t - (this.lastCue.get(c) ?? -9) < gap) return;
    this.lastCue.set(c, t);
    const { C4, D4, E4, A4, C5, E5, G5, A5, C6, D6, E6, G6 } = NOTE;
    switch (c) {
      case 'click': this.note(G5 * 2, t, 0.05, 0.035, 0); break;
      case 'select': this.note(E5, t, 0.18, 0.05); this.note(A5, t + 0.05, 0.22, 0.04); break;
      case 'intervene': this.note(C5, t, 0.5, 0.09); this.note(G5, t + 0.09, 0.7, 0.08); this.note(C6, t + 0.18, 0.9, 0.05); break;
      // a stressor: the same voice as intervene, falling instead of rising
      case 'stress': this.note(A4, t, 0.5, 0.08); this.note(E4, t + 0.1, 0.6, 0.07); this.note(A4 / 2, t + 0.2, 0.9, 0.06); break;
      case 'refuse': this.note(E4, t, 0.25, 0.07, 0.1); this.note(C4, t + 0.1, 0.35, 0.06, 0.1); break;
      case 'event': this.note(A4 / 4, t, 2.6, 0.16, 0); this.note(A4 / 2, t, 2.0, 0.08, 0); this.note(E4 / 2 * 1.5, t + 0.02, 1.6, 0.05, 0); break;
      case 'eventEnd': this.note(G5, t, 0.6, 0.05); this.note(E5, t + 0.12, 0.8, 0.05); break;
      case 'mutation': [G6, A5 * 2, C6 * 2, D6].forEach((f, i) => this.note(f, t + i * 0.06, 0.35, 0.025, 0)); break;
      case 'discovery': this.note(C6, t, 1.2, 0.05); this.note(E6, t + 0.12, 1.2, 0.045); this.note(G6, t + 0.24, 1.6, 0.04); break;
      // a thin, distant two-note cry as a bird starts its stoop
      case 'hawk': this.note(E6, t, 0.22, 0.018, 0.3); this.note(D6, t + 0.16, 0.45, 0.014, 0.3); break;
      case 'loss': this.note(D4, t, 1.2, 0.06, 0.05); break;
      case 'won': [C5, E5, G5, C6, E6].forEach((f, i) => this.note(f, t + i * 0.13, 1.4, 0.07)); break;
      case 'failed': [A4, E4, D4].forEach((f, i) => this.note(f, t + i * 0.28, 1.4, 0.07, 0.08)); break;
      case 'extinct': [E4, D4, C4, A4 / 2].forEach((f, i) => this.note(f, t + i * 0.45, 2.2, 0.07, 0.05)); break;
    }
  }
}

function readMuted(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}

export const sound = new SoundScape();
