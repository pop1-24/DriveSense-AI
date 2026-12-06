import { readPreferences } from '../services/preferences';

// Web Audio API procedural sound synthesizer for vehicle alerts

export class AudioAlertManager {
  private volume = 1;
  private cooldown = 1500;
  private ctx: AudioContext | null = null;
  public isMuted: boolean = true;
  private lastAlertTime: number = 0;
  private previewUntil = 0;
  private lastState = '';
  private currentOscillators: OscillatorNode[] = [];

  private getAudioContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  public configure(volume: number, cooldownSeconds: number) {
    this.volume = volume;
    this.cooldown = cooldownSeconds * 1000;
  }

  public async enable() {
    try {
      const context = this.getAudioContext();
      if (context.state === 'suspended') await context.resume();
      this.isMuted = false;
    } catch (error) {
      console.warn('[AudioAlert] Could not enable audio:', error);
    }
  }

  public stopAll() {
    this.currentOscillators.forEach((osc) => {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // ignore already stopped
      }
    });
    this.currentOscillators = [];
  }

  public async testAudio(volume = this.volume) {
    try {
      const context = this.getAudioContext();
      if (context.state === 'suspended') await context.resume();
      this.stopAll();
      this.previewUntil = Date.now() + 400;
      this.playTone(context, 660, 0.2, 'sine', 0.18, 0, volume);
      return true;
    } catch {
      return false;
    }
  }

  public playAlert(state: 'NORMAL' | 'DROWSY' | 'DISTRACTED' | 'CRITICAL' | 'UNAVAILABLE') {
    if (Date.now() < this.previewUntil) return;
    if (this.isMuted || state === 'NORMAL' || state === 'UNAVAILABLE') {
      this.lastState = '';
      this.stopAll();
      return;
    }

    const now = Date.now();
    // Throttle alert sounds to prevent screeching repetition
    const minInterval = state === 'CRITICAL' ? Math.max(800, this.cooldown * 8 / 15) : this.cooldown;
    if (state === this.lastState && now - this.lastAlertTime < minInterval) {
      return;
    }
    this.lastAlertTime = now;
    this.lastState = state;

    try {
      const ctx = this.getAudioContext();
      if (ctx.state !== 'running') return;
      this.stopAll();

      if (state === 'DISTRACTED') {
        // Subtle dual tone chime (880Hz -> 659Hz)
        this.playTone(ctx, 880, 0.12, 'sine', 0.2, 0);
        this.playTone(ctx, 659, 0.20, 'sine', 0.2, 0.12);
      } else if (state === 'DROWSY') {
        // Urgent dual alert beep (750Hz)
        this.playTone(ctx, 750, 0.15, 'triangle', 0.35, 0);
        this.playTone(ctx, 750, 0.18, 'triangle', 0.35, 0.22);
      } else if (state === 'CRITICAL') {
        // High urgency warbling emergency alarm
        this.playWarble(ctx, 0.7);
      }
    } catch (e) {
      console.warn('[AudioAlert] Web Audio error:', e);
    }
  }

  private playTone(
    ctx: AudioContext,
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay: number,
    scale = this.volume
  ) {
    if (scale <= 0) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);

    gain.gain.setValueAtTime(0, ctx.currentTime + delay);
    gain.gain.linearRampToValueAtTime(volume * scale, ctx.currentTime + delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(ctx.currentTime + delay);
    osc.stop(ctx.currentTime + delay + duration);
    this.currentOscillators.push(osc);
  }

  private playWarble(ctx: AudioContext, duration: number) {
    if (this.volume <= 0) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    const now = ctx.currentTime;

    // Low-pass filter to make sawtooth sound punchy like an EV dashboard siren
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);

    // Rapid frequency modulation: alternating 800Hz and 1100Hz
    for (let t = 0; t < duration; t += 0.1) {
      const f = (Math.floor(t * 10) % 2 === 0) ? 900 : 1200;
      osc.frequency.setValueAtTime(f, now + t);
    }

    gain.gain.setValueAtTime(0.4 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration);
    this.currentOscillators.push(osc);
  }
}

export const audioAlert = new AudioAlertManager();
const preferences = readPreferences();
audioAlert.configure(preferences.volume, preferences.cooldown);
audioAlert.isMuted = !preferences.audible;
