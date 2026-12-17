/** The room's sound, made on the spot: no recordings to license or download. */

function noise(ctx: AudioContext, seconds: number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

export class RoomSound {
  private ctx: AudioContext;
  private out: GainNode;
  private hiss: AudioBuffer;
  private bed: { gain: GainNode; tension: GainNode; filter: BiquadFilterNode } | null = null;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(destination);
    this.hiss = noise(ctx, 3);
  }

  /** Ventilation, a low hum, and a beating tone that only rises with tension. */
  start(): void {
    if (this.bed) return;
    const { ctx } = this;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, ctx.currentTime, 2.5);
    gain.connect(this.out);

    const air = ctx.createBufferSource(), airTone = ctx.createBiquadFilter(), airGain = ctx.createGain();
    air.buffer = this.hiss; air.loop = true;
    airTone.type = "lowpass"; airTone.frequency.value = 260;
    airGain.gain.value = 0.075;
    air.connect(airTone).connect(airGain).connect(gain);
    air.start();

    const filter = ctx.createBiquadFilter(), tension = ctx.createGain();
    filter.type = "lowpass"; filter.frequency.value = 130;
    tension.gain.value = 0.02;
    for (const [hz, type] of [[43.65, "sine"], [43.95, "triangle"], [65.4, "sawtooth"], [65.75, "sawtooth"]] as const) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = hz;
      o.connect(filter); o.start();
    }
    filter.connect(tension).connect(gain);
    this.bed = { gain, tension, filter };
  }

  /** 0 = at ease, 1 = about to break. */
  setTension(t: number): void {
    if (!this.bed) return;
    this.bed.tension.gain.setTargetAtTime(0.02 + t * 0.085, this.ctx.currentTime, 1.4);
    this.bed.filter.frequency.setTargetAtTime(110 + t * 190, this.ctx.currentTime, 1.4);
  }

  private tone(hz: number, to: number, seconds: number, level: number, type: OscillatorType = "sine", delay = 0): void {
    const { ctx } = this, t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz, t);
    o.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + seconds + 0.05);
  }

  private burst(from: number, to: number, seconds: number, level: number, delay = 0): void {
    const { ctx } = this, t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.hiss;
    f.type = "bandpass"; f.Q.value = 0.8;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + seconds * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random()); s.stop(t + seconds);
  }

  /** A heavy lamp switching on. */
  lamp(): void { this.burst(2600, 900, 0.07, 0.5); this.tone(120, 48, 0.4, 0.4); }
  /** Opening and round titles. */
  boom(): void { this.tone(82, 30, 2.4, 0.9); this.tone(164, 52, 0.7, 0.25, "triangle"); this.burst(400, 90, 1.6, 0.3); }
  /** An expert's answer has arrived. */
  arrive(): void { this.tone(660, 662, 0.9, 0.09); this.tone(990, 992, 1.2, 0.05, "sine", 0.09); }
  /** A source lights up. */
  paper(): void { this.burst(3200, 5200, 0.16, 0.12); }
  /** The verdict: a drop, and then daylight. */
  verdict(): void {
    this.burst(200, 3400, 1.1, 0.35);
    this.tone(70, 27, 3.6, 1, "sine", 1);
    for (const [i, hz] of [130.8, 196, 261.6, 329.6].entries()) this.tone(hz, hz * 1.002, 4.5, 0.075, "triangle", 1.05 + i * 0.05);
  }
  /** One point of the report appears. */
  tick(i: number): void { this.tone(392 * Math.pow(2, (i % 5) / 12), 392, 0.3, 0.07, "triangle"); }

  stop(): void {
    this.bed?.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
  }
}
