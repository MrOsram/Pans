"use client";
import type { AudioMix } from "@/lib/shared/catalog";

/**
 * Procedural WebAudio engine — no audio files are downloaded.
 * The AudioContext is only created/resumed from a user gesture (browser autoplay policy).
 */
type Stop = () => void;

function makeNoise(ctx: AudioContext, kind: "white" | "pink" | "brown") {
  const len = ctx.sampleRate * 6;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  if (kind === "white") for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  else if (kind === "pink") {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
  }
  return buf;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private amb!: GainNode;
  private mus!: GainNode;
  private buffers: Partial<Record<"white" | "pink" | "brown", AudioBuffer>> = {};
  private stopAmb: Stop | null = null;
  private stopMus: Stop | null = null;
  private curAmb = "none";
  private curMus = "none";
  armed = false;

  /** Must be called from a user gesture. */
  async arm() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.amb = this.ctx.createGain();
      this.mus = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      this.amb.connect(comp);
      this.mus.connect(comp);
      comp.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.armed = true;
  }

  private buf(kind: "white" | "pink" | "brown") {
    return (this.buffers[kind] ??= makeNoise(this.ctx!, kind));
  }
  private src(kind: "white" | "pink" | "brown") {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.buf(kind);
    s.loop = true;
    s.loopStart = 0.5;
    s.start(0, Math.random() * 3);
    return s;
  }
  private filt(type: BiquadFilterType, f: number, q = 0.7) {
    const b = this.ctx!.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = q;
    return b;
  }
  private lfo(rate: number, depth: number, target: AudioParam) {
    const o = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    o.frequency.value = rate; g.gain.value = depth;
    o.connect(g).connect(target); o.start();
    return o;
  }
  private burst(dest: AudioNode, dur: number, freq: number, gain: number) {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.buf("white");
    const f = this.filt("bandpass", freq, 1.2);
    const g = c.createGain();
    g.gain.setValueAtTime(0, c.currentTime);
    g.gain.linearRampToValueAtTime(gain, c.currentTime + dur * 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(0, Math.random() * 4, dur + 0.05);
  }

  private buildAmbience(kind: string): Stop | null {
    const c = this.ctx!;
    const out = c.createGain();
    out.connect(this.amb);
    const nodes: AudioScheduledSourceNode[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    const track = <T extends AudioScheduledSourceNode>(n: T) => (nodes.push(n), n);
    const loopRandom = (min: number, max: number, fn: () => void) => {
      const tick = () => { fn(); timers.push(setTimeout(tick, min + Math.random() * (max - min))); };
      timers.push(setTimeout(tick, min));
    };
    if (kind === "white" || kind === "pink" || kind === "brown") {
      const g = c.createGain(); g.gain.value = kind === "white" ? 0.25 : kind === "pink" ? 0.55 : 0.8;
      track(this.src(kind)).connect(g).connect(out);
    } else if (kind === "rain") {
      const hi = this.filt("highpass", 700); const g1 = c.createGain(); g1.gain.value = 0.75;
      track(this.src("pink")).connect(hi).connect(g1).connect(out);
      const sh = this.filt("highpass", 5500); const g2 = c.createGain(); g2.gain.value = 0.12;
      track(this.src("white")).connect(sh).connect(g2).connect(out);
      const lo = this.filt("lowpass", 300); const g3 = c.createGain(); g3.gain.value = 0.5;
      track(this.src("brown")).connect(lo).connect(g3).connect(out);
      loopRandom(900, 4000, () => this.burst(out, 0.35, 120 + Math.random() * 80, 0.18)); // distant thunder rumble
    } else if (kind === "wind") {
      const bp = this.filt("bandpass", 420, 0.9); const g = c.createGain(); g.gain.value = 0.9;
      track(this.src("brown")).connect(bp).connect(g).connect(out);
      track(this.lfo(0.07, 260, bp.frequency)); track(this.lfo(0.11, 0.35, g.gain));
    } else if (kind === "library") {
      const lo = this.filt("lowpass", 220); const g = c.createGain(); g.gain.value = 0.35;
      track(this.src("brown")).connect(lo).connect(g).connect(out);
      loopRandom(3500, 11000, () => this.burst(out, 0.22 + Math.random() * 0.25, 2600 + Math.random() * 1800, 0.05)); // page turns
      loopRandom(9000, 22000, () => this.burst(out, 0.5, 260 + Math.random() * 90, 0.07)); // distant footstep / wood creak
    } else if (kind === "fireplace") {
      const lo = this.filt("lowpass", 520); const g = c.createGain(); g.gain.value = 0.6;
      track(this.src("brown")).connect(lo).connect(g).connect(out);
      loopRandom(60, 700, () => this.burst(out, 0.01 + Math.random() * 0.03, 1800 + Math.random() * 3200, 0.1 + Math.random() * 0.25));
    } else if (kind === "ocean") {
      const lo = this.filt("lowpass", 900); const g = c.createGain(); g.gain.value = 0.55;
      track(this.src("brown")).connect(lo).connect(g).connect(out);
      const sp = this.filt("highpass", 1500); const g2 = c.createGain(); g2.gain.value = 0.0;
      track(this.src("pink")).connect(sp).connect(g2).connect(out);
      track(this.lfo(0.09, 0.4, g.gain)); track(this.lfo(0.09, 0.07, g2.gain));
    } else return null;
    return () => {
      timers.forEach(clearTimeout);
      const t = c.currentTime;
      out.gain.cancelScheduledValues(t); out.gain.setTargetAtTime(0, t, 0.15);
      setTimeout(() => { nodes.forEach((n) => { try { n.stop(); } catch {} }); out.disconnect(); }, 900);
    };
  }

  private buildMusic(kind: string): Stop | null {
    if (kind !== "instrumental") return null;
    const c = this.ctx!;
    const out = c.createGain(); out.gain.value = 0.8;
    const verb = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 3, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.5); }
    verb.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.55;
    out.connect(this.mus); out.connect(verb); verb.connect(wet).connect(this.mus);
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 66]];
    const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
    const pent = [69, 72, 74, 76, 79, 81];
    let idx = 0;
    const live = new Set<OscillatorNode>();
    const voice = (freq: number, t0: number, dur: number, peak: number, type: OscillatorType, attack: number) => {
      const o = c.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = (Math.random() - 0.5) * 8;
      const g = c.createGain();
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const f = this.filt("lowpass", 1400); o.connect(f).connect(g).connect(out);
      o.start(t0); o.stop(t0 + dur + 0.1); live.add(o); o.onended = () => live.delete(o);
    };
    const bar = () => {
      const t = c.currentTime + 0.05;
      const ch = chords[idx++ % chords.length];
      ch.forEach((m) => voice(mtof(m), t, 9, 0.05, "triangle", 3));
      voice(mtof(ch[0] - 12), t, 9, 0.07, "sine", 2.5);
      for (let i = 0; i < 3; i++) if (Math.random() > 0.35) voice(mtof(pent[Math.floor(Math.random() * pent.length)] + 12), t + 1 + i * 2.2 + Math.random(), 3.2, 0.035, "sine", 0.02);
    };
    bar();
    const iv = setInterval(bar, 8000);
    return () => { clearInterval(iv); out.gain.setTargetAtTime(0, c.currentTime, 0.4); setTimeout(() => { live.forEach((o) => { try { o.stop(); } catch {} }); out.disconnect(); }, 2000); };
  }

  apply(mix: AudioMix) {
    if (!this.ctx || !this.armed) return;
    const t = this.ctx.currentTime;
    this.amb.gain.setTargetAtTime(mix.ambienceVolume, t, 0.1);
    this.mus.gain.setTargetAtTime(mix.musicVolume * 0.8, t, 0.1);
    if (mix.ambience !== this.curAmb) {
      this.stopAmb?.(); this.stopAmb = this.buildAmbience(mix.ambience); this.curAmb = mix.ambience;
    }
    if (mix.music !== this.curMus) {
      this.stopMus?.(); this.stopMus = this.buildMusic(mix.music); this.curMus = mix.music;
    }
  }
  silence() {
    this.stopAmb?.(); this.stopMus?.(); this.stopAmb = this.stopMus = null; this.curAmb = this.curMus = "none";
  }
  async suspend() { if (this.ctx && this.ctx.state === "running") await this.ctx.suspend(); }
  async resume() { if (this.ctx && this.armed && this.ctx.state === "suspended") await this.ctx.resume(); }
}
