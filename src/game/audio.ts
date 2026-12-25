import type { FxEvent, Seat } from "./types";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastHitAt = 0;
  private lastWallAt = 0;

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.35);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private makePan(ctx: AudioContext, pan: number): AudioNode {
    if (typeof ctx.createStereoPanner === "function") {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      p.connect(ctx.destination);
      return p;
    }
    return ctx.destination;
  }

  private vibrate(pattern: number | number[]): void {
    if (this.muted || typeof navigator === "undefined") return;
    try {
      navigator.vibrate?.(pattern);
    } catch {
      // Ignore unsupported
    }
  }

  public playUiClick(pitch = 680): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.35, now + 0.045);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playHit(intensity: number, power: boolean, save: boolean, pan = 0): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (now - this.lastHitAt < 0.032) return;
    this.lastHitAt = now;

    const k = Math.max(0.15, Math.min(1, intensity));
    const out = this.makePan(this.ctx, pan);

    // Crisp hollow polycarbonate clack
    const osc1 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    osc1.type = "triangle";
    const base = 390 + k * 290 + (Math.random() - 0.5) * 40;
    osc1.frequency.setValueAtTime(base * 1.8, now);
    osc1.frequency.exponentialRampToValueAtTime(base * 0.62, now + 0.065);
    g1.gain.setValueAtTime(0.24 * k, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc1.connect(g1);
    g1.connect(out);
    osc1.start(now);
    osc1.stop(now + 0.08);

    // Upper acrylic snap
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1900 + k * 1500, now);
      filter.Q.setValueAtTime(2.6, now);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.28 * k, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(out);
      src.start(now);
      src.stop(now + 0.05);
    }

    // Power-shot sub punch + shimmer
    if (power) {
      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(165, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.14);
      sg.gain.setValueAtTime(0.32, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      sub.connect(sg);
      sg.connect(out);
      sub.start(now);
      sub.stop(now + 0.16);
      this.vibrate(14);
    } else if (k > 0.55) {
      this.vibrate(7);
    }

    if (save) {
      const chime = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      chime.type = "sine";
      chime.frequency.setValueAtTime(880, now + 0.02);
      chime.frequency.exponentialRampToValueAtTime(1320, now + 0.14);
      cg.gain.setValueAtTime(0.09, now + 0.02);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      chime.connect(cg);
      cg.connect(out);
      chime.start(now + 0.02);
      chime.stop(now + 0.19);
    }
  }

  public playWall(intensity: number, pan = 0): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (now - this.lastWallAt < 0.03) return;
    this.lastWallAt = now;

    const k = Math.max(0.12, Math.min(1, intensity));
    const out = this.makePan(this.ctx, pan);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    const f = 220 + k * 170 + (Math.random() - 0.5) * 28;
    osc.frequency.setValueAtTime(f * 1.45, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.55, now + 0.06);
    g.gain.setValueAtTime(0.2 * k, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.075);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1150 + k * 900, now);
      filter.Q.setValueAtTime(3.2, now);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.14 * k, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(out);
      src.start(now);
      src.stop(now + 0.04);
    }
  }

  public playPost(intensity: number, pan = 0): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const k = Math.max(0.25, Math.min(1, intensity));
    const out = this.makePan(this.ctx, pan);

    // Metallic goalpost PING!
    const freqs = [1480, 2340, 3190];
    freqs.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.985, now + 0.28);
      g.gain.setValueAtTime((0.14 / (idx + 1)) * k, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.24 - idx * 0.05);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.29);
    });
    this.vibrate(10);
  }

  public playDash(pan = 0): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running" || !this.noiseBuffer) {
      return;
    }
    const now = this.ctx.currentTime;
    const out = this.makePan(this.ctx, pan);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.11);
    filter.Q.setValueAtTime(1.8, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    src.start(now);
    src.stop(now + 0.14);
  }

  public playCountdown(step: 3 | 2 | 1 | 0): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const isGo = step === 0;
    const freqs = isGo ? [587.33, 880, 1174.66] : [440 + (3 - step) * 45];
    freqs.forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = isGo ? "triangle" : "sine";
      osc.frequency.setValueAtTime(f, now + i * 0.02);
      g.gain.setValueAtTime(isGo ? 0.11 : 0.1, now + i * 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, now + (isGo ? 0.28 : 0.13));
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now + i * 0.02);
      osc.stop(now + (isGo ? 0.3 : 0.14));
    });
  }

  public playGoal(isMine: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;

    if (isMine) {
      // Crisp celebratory synth chord + rising sparkle
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = i < 2 ? "sawtooth" : "triangle";
        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(2600, now + i * 0.055);
        filter.frequency.exponentialRampToValueAtTime(900, now + 0.55);

        const start = now + i * 0.055;
        osc.frequency.setValueAtTime(f, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.11, start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0008, start + 0.52);
        osc.connect(filter);
        filter.connect(g);
        g.connect(this.ctx.destination);
        osc.start(start);
        osc.stop(start + 0.55);
      });
      this.vibrate([25, 30, 45]);
    } else {
      // Punchy dramatic descending two-tone horn
      const notes = [246.94, 185.0];
      notes.forEach((f, i) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = "sawtooth";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(900, now);
        const start = now + i * 0.11;
        osc.frequency.setValueAtTime(f, start);
        g.gain.setValueAtTime(0.1, start);
        g.gain.exponentialRampToValueAtTime(0.0008, start + 0.34);
        osc.connect(filter);
        filter.connect(g);
        g.connect(this.ctx.destination);
        osc.start(start);
        osc.stop(start + 0.36);
      });
      this.vibrate([40]);
    }
  }

  public playMatchEnd(won: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const seq = won
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [392.0, 349.23, 311.13, 261.63];
    seq.forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      const start = now + i * (won ? 0.08 : 0.11);
      const dur = i === seq.length - 1 ? 0.55 : 0.22;
      osc.frequency.setValueAtTime(f, start);
      g.gain.setValueAtTime(0.13, start);
      g.gain.exponentialRampToValueAtTime(0.0008, start + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  }

  public playFx(event: FxEvent, viewerSeat: Seat, pan: number, isLocal2p = false): void {
    switch (event.type) {
      case "hit":
        this.playHit(event.intensity, event.power, event.save, pan);
        break;
      case "wall":
        this.playWall(event.intensity, pan);
        break;
      case "post":
        this.playPost(event.intensity, pan);
        break;
      case "dash":
        this.playDash(pan);
        break;
      case "goal":
        this.playGoal(isLocal2p ? true : event.scorer === viewerSeat);
        break;
      case "countdown":
        this.playCountdown(event.step);
        break;
      default:
        break;
    }
  }
}

export const sound = new SoundEngine();
