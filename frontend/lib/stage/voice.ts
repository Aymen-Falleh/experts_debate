/** What one line sounds like, and how the mouth moves while it is said. */
export interface Speech {
  audio: AudioBuffer;
  /** [start in seconds, viseme index], in order. */
  mouth: [number, number][];
}

/** What the stage needs to know about the voice, each frame. */
export interface Frame { progress: number; level: number; viseme: number }

/** The room's own echo: short, dark and quiet, so voices belong to the space. */
function roomEcho(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 1.1);
  const echo = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = echo.getChannelData(c);
    let smooth = 0;
    for (let i = 0; i < length; i++) {
      smooth += ((Math.random() * 2 - 1) - smooth) * (0.5 - (i / length) * 0.35);
      d[i] = smooth * Math.pow(1 - i / length, 3.2);
    }
  }
  return echo;
}

/** Plays one line at a time. Without a recording it keeps reading time, so the scene still plays. */
export class VoicePlayer {
  ctx: AudioContext | null = null;
  /** Everything audible goes through here, so one switch mutes it all. */
  out: GainNode | null = null;
  private pan: StereoPannerNode | null = null;
  private meter: AnalyserNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private token = 0;
  private frame = 0;
  private cache = new Map<string, Promise<Speech | null>>();
  private loading = new Map<string, AbortController>();
  private turn = 0;
  muted = false;

  /** Browsers only allow sound after a click or key press, so call this from one. */
  unlock(): void {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      this.out = ctx.createGain();
      this.out.gain.value = this.muted ? 0 : 1;
      this.out.connect(ctx.destination);
      this.meter = ctx.createAnalyser();
      this.meter.fftSize = 512;
      this.pan = ctx.createStereoPanner();
      const echo = ctx.createConvolver(), wet = ctx.createGain();
      echo.buffer = roomEcho(ctx);
      wet.gain.value = 0.16;
      this.meter.connect(this.pan);
      this.pan.connect(this.out);
      this.pan.connect(echo).connect(wet).connect(this.out);
    }
    void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  /** Get these ready, in this order, and drop any other request still open. One at a time: lines are
   *  recorded one after another, so asking together would only delay the one needed first. */
  prepare(urls: string[]): void {
    for (const [url, stop] of this.loading) if (!urls.includes(url)) stop.abort();
    const turn = ++this.turn;
    void (async () => {
      for (const url of urls) if (turn === this.turn) await this.load(url);
    })();
  }

  load(url: string): Promise<Speech | null> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    let hit = this.cache.get(url);
    if (!hit) {
      const stop = new AbortController();
      this.loading.set(url, stop);
      hit = (async () => {
        const res = await fetch(url, { signal: stop.signal });
        if (!res.ok) throw new Error(String(res.status));
        const { audio, mouth } = (await res.json()) as { audio: string; mouth: [number, number][] };
        const bytes = await (await fetch(audio)).arrayBuffer();
        return { audio: await ctx.decodeAudioData(bytes), mouth };
      })().catch(() => {
        this.cache.delete(url); // it may work next time
        return null;
      }).finally(() => this.loading.delete(url));
      this.cache.set(url, hit);
    }
    return hit;
  }

  stop(): void {
    this.token++;
    cancelAnimationFrame(this.frame);
    try { this.source?.stop(); } catch { /* never started */ }
    this.source = null;
  }

  /** Resolves true when the line was said to the end, false if it was interrupted. */
  async speak(url: string | null, text: string, side: number, onFrame: (f: Frame) => void): Promise<boolean> {
    this.stop();
    const token = this.token;
    const speech = url ? await this.load(url) : null;
    if (token !== this.token) return false;
    const seconds = speech?.audio.duration ?? Math.max(1.8, text.split(/\s+/).length / 2.7);
    if (speech && this.ctx && this.meter && this.pan) {
      this.pan.pan.setTargetAtTime(side * 0.45, this.ctx.currentTime, 0.03);
      this.source = this.ctx.createBufferSource();
      this.source.buffer = speech.audio;
      this.source.connect(this.meter);
      this.source.start();
    }
    const started = performance.now();
    const samples = new Float32Array(512);
    let shape = 0;
    return new Promise<boolean>((done) => {
      const tick = () => {
        if (token !== this.token) return done(false);
        const at = (performance.now() - started) / 1000;
        let level: number, viseme: number;
        if (speech && this.meter) {
          this.meter.getFloatTimeDomainData(samples);
          level = Math.min(1, Math.sqrt(samples.reduce((s, v) => s + v * v, 0) / samples.length) * 7);
          while (shape + 1 < speech.mouth.length && speech.mouth[shape + 1][0] <= at + 0.03) shape++;
          viseme = speech.mouth[shape]?.[1] ?? 0;
        } else {
          level = Math.max(0, Math.sin(at * 9) * 0.35 + Math.sin(at * 2.3) * 0.35 + 0.2);
          viseme = level < 0.1 ? 0 : [10, 4, 12, 1, 13, 8, 11, 9][Math.floor(at * 8.5) % 8];
        }
        if (at >= seconds) {
          onFrame({ progress: 1, level: 0, viseme: 0 });
          return done(true);
        }
        onFrame({ progress: at / seconds, level, viseme });
        this.frame = requestAnimationFrame(tick);
      };
      tick();
    });
  }
}
