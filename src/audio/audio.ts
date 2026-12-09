import type { GameEvent, Surface } from '../core/types';

/**
 * Small procedural sound set (no asset files). Every sound mirrors a
 * visible event; nothing in the game depends on hearing it.
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private ambient: GainNode | null = null;
  volume = 0.7;
  muted = false;

  /** Must be called from a user gesture (the Start button). */
  init(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      let s = 12345;
      for (let i = 0; i < len; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = (s / 2147483648) - 1; }
      this.noise = buf;
      this.apply();
      this.startAmbient();
    } catch { this.ctx = null; }
  }

  apply(): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.9, this.ctx.currentTime, 0.03);
  }

  suspend(): void { void this.ctx?.suspend(); }
  resume(): void { void this.ctx?.resume(); }

  private startAmbient(): void {
    const c = this.ctx!, src = c.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.3;
    this.ambient = c.createGain(); this.ambient.gain.value = 0.02;
    src.connect(lp).connect(this.ambient).connect(this.master!);
    src.start();
  }

  /** Room tone follows the space: a little more air outdoors and in the big hall. */
  setRoom(room: string): void {
    if (!this.ambient || !this.ctx) return;
    const g = room === 'court' ? 0.05 : room === 'hall' ? 0.032 : 0.016;
    this.ambient.gain.setTargetAtTime(g, this.ctx.currentTime, 0.5);
  }

  private burst(o: { dur: number; freq: number; q?: number; gain: number; type?: BiquadFilterType; attack?: number; delay?: number; sweep?: number }): void {
    const c = this.ctx; if (!c || !this.noise) return;
    const t = c.currentTime + (o.delay ?? 0), src = c.createBufferSource();
    src.buffer = this.noise; src.loopStart = Math.random() * 1.5; src.loop = true;
    const f = c.createBiquadFilter(); f.type = o.type ?? 'bandpass'; f.frequency.setValueAtTime(o.freq, t); f.Q.value = o.q ?? 1;
    if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, t + o.dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.gain, t + (o.attack ?? 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, src.loopStart); src.stop(t + o.dur + 0.05);
  }

  private tone(o: { freq: number; dur: number; gain: number; type?: OscillatorType; delay?: number; to?: number }): void {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + (o.delay ?? 0), osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type ?? 'sine'; osc.frequency.setValueAtTime(o.freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g).connect(this.master!);
    osc.start(t); osc.stop(t + o.dur + 0.05);
  }

  private step(s: Surface): void {
    const v = 0.85 + Math.random() * 0.3;
    if (s === 'grass') this.burst({ dur: 0.16, freq: 2600 * v, q: 0.5, gain: 0.05, attack: 0.02 });
    else if (s === 'gravel') { this.burst({ dur: 0.13, freq: 3400 * v, q: 0.6, gain: 0.07 }); this.burst({ dur: 0.08, freq: 1500 * v, q: 0.8, gain: 0.05, delay: 0.03 }); }
    else if (s === 'wood') { this.burst({ dur: 0.1, freq: 260 * v, q: 2.2, gain: 0.22 }); this.burst({ dur: 0.04, freq: 1900 * v, q: 1, gain: 0.035 }); }
    else { this.burst({ dur: 0.07, freq: 950 * v, q: 1.2, gain: 0.085 }); this.burst({ dur: 0.1, freq: 190 * v, q: 1.4, gain: 0.12 }); }
  }

  handle(e: GameEvent): void {
    if (!this.ctx) return;
    switch (e.type) {
      case 'step': this.step(e.surface); break;
      case 'portal': this.burst({ dur: 0.35, freq: 500, sweep: 1400, q: 0.4, gain: 0.035, attack: 0.08 }); break;
      case 'pickup': this.burst({ dur: 0.07, freq: 700, q: 1.5, gain: 0.16 }); this.tone({ freq: 392, dur: 0.12, gain: 0.05, type: 'triangle' }); break;
      case 'drop': this.burst({ dur: 0.05, freq: 500, q: 1.5, gain: 0.08 }); break;
      case 'thud': this.burst({ dur: 0.12, freq: 170, q: 1.6, gain: 0.4 }); this.burst({ dur: 0.05, freq: 1200, q: 1, gain: 0.06 }); break;
      case 'dropBlocked': this.tone({ freq: 196, dur: 0.12, gain: 0.07, type: 'triangle', to: 165 }); break;
      case 'knobStart':
        for (let i = 0; i < 4; i++) this.burst({ dur: 0.03, freq: 2400, q: 3, gain: 0.14, delay: i * 0.055 });
        this.burst({ dur: 0.4, freq: 300, sweep: 180, q: 0.8, gain: 0.09, attack: 0.05 });
        break;
      case 'knobSwitched':
        this.burst({ dur: 0.06, freq: 900, q: 2, gain: 0.22 });
        this.burst({ dur: 0.38, freq: 180, sweep: 320, q: 0.8, gain: 0.09, attack: 0.05, delay: 0.02 });
        this.tone({ freq: 587, dur: 0.3, gain: 0.05, delay: 0.3 });
        break;
      case 'knobBlocked': this.tone({ freq: 220, dur: 0.1, gain: 0.07, type: 'triangle' }); this.tone({ freq: 185, dur: 0.14, gain: 0.07, type: 'triangle', delay: 0.11 }); break;
      case 'latch':
        this.burst({ dur: 0.05, freq: 1800, q: 3, gain: 0.25 }); this.burst({ dur: 0.16, freq: 150, q: 1.5, gain: 0.4, delay: 0.04 });
        [523, 659, 784].forEach((f, i) => this.tone({ freq: f, dur: 0.9, gain: 0.06, delay: 0.16 + i * 0.11 }));
        break;
      case 'gate': this.burst({ dur: 1.1, freq: 240, sweep: 110, q: 1.2, gain: 0.12, attack: 0.1 }); break;
      case 'recover': this.tone({ freq: 660, dur: 0.35, gain: 0.05, to: 330 }); break;
      case 'chapterDone': [392, 494, 587, 784].forEach((f, i) => this.tone({ freq: f, dur: 1.2, gain: 0.05, delay: 0.5 + i * 0.13 })); break;
      case 'ending': [392, 523, 659, 784, 1047].forEach((f, i) => this.tone({ freq: f, dur: 2.2, gain: 0.05, delay: i * 0.2 })); break;
      default: break;
    }
  }
}
