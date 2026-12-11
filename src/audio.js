const ENGINE_AUDIO = Object.freeze({
  baseHz: 72,
  harmonicHz: 144,
  gain: 0.12,
  mediaVolume: 0.72,
  mediaPath: "assets/audio/excavator-engine.mp3",
});

export class ExcavatorAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.filter = null;
    this.analyser = null;
    this.oscillators = [];
    this.mediaElement = null;
    this.mediaSource = null;
    this.mediaUrl = null;
    this.mediaLoadPromise = null;
    this.startPromise = null;
    this.mode = "synthesized";
    this.desiredActive = false;
    this.unlocked = false;
  }

  async unlock() {
    try {
      const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!Context) return false;
      if (!this.context) {
        this.context = new Context();
        this.master = this.context.createGain();
        this.master.gain.value = 0;
        this.filter = this.context.createBiquadFilter();
        this.filter.type = "lowpass";
        this.filter.frequency.value = 900;
        this.filter.Q.value = 0.7;
        this.filter.connect(this.master);
        this.analyser = this.context.createAnalyser();
        this.analyser.fftSize = 1024;
        this.master.connect(this.analyser);
        this.analyser.connect(this.context.destination);
      }
      if (this.context.state !== "running") await this.context.resume();
      this.unlocked = this.context.state === "running";
      if (this.unlocked) {
        await this.loadLocalEngine();
        if (this.desiredActive) await this.start();
      }
      return this.unlocked;
    } catch {
      this.unlocked = false;
      return false;
    }
  }

  setActive(value) {
    this.desiredActive = Boolean(value);
    if (!this.desiredActive) this.stop();
    else if (this.unlocked) void this.start();
  }

  async loadLocalEngine() {
    if (this.mediaLoadPromise) return this.mediaLoadPromise;
    this.mediaLoadPromise = (async () => {
      try {
        const url = new URL(ENGINE_AUDIO.mediaPath, document.baseURI).href;
        const response = await fetch(url, { cache: "no-store" });
        const contentType = response.headers.get("content-type") ?? "";
        if (!response.ok || (contentType && !contentType.includes("audio") && !contentType.includes("octet-stream"))) {
          return false;
        }
        const blob = await response.blob();
        if (!blob.size) return false;
        this.mediaUrl = URL.createObjectURL(blob);
        this.mediaElement = new Audio(this.mediaUrl);
        this.mediaElement.loop = true;
        this.mediaElement.preload = "auto";
        this.mediaElement.volume = ENGINE_AUDIO.mediaVolume;
        this.mediaElement.addEventListener("error", () => {
          this.mediaElement = null;
          this.mode = "synthesized";
        }, { once: true });
        this.mediaSource = this.context.createMediaElementSource(this.mediaElement);
        this.mediaSource.connect(this.filter);
        this.mode = "local-mp3";
        return true;
      } catch {
        // A missing optional file, a blocked fetch or an unsupported media
        // element must leave the synthesized fallback fully usable.
        return false;
      }
    })();
    return this.mediaLoadPromise;
  }

  async start() {
    if (!this.unlocked || !this.desiredActive || this.startPromise) return this.startPromise;
    this.startPromise = (async () => {
      await this.loadLocalEngine();
      if (!this.desiredActive) return;
      if (this.mediaElement) {
        try {
          await this.mediaElement.play();
          this.fadeMasterTo(ENGINE_AUDIO.gain, 0.08);
          return;
        } catch {
          this.mode = "synthesized";
        }
      }
      this.startSynthesized();
    })().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  startSynthesized() {
    if (!this.unlocked || !this.desiredActive || this.oscillators.length) return;
    const now = this.context.currentTime;
    const primary = this.context.createOscillator();
    const harmonic = this.context.createOscillator();
    const primaryGain = this.context.createGain();
    const harmonicGain = this.context.createGain();
    primary.type = "sawtooth";
    harmonic.type = "triangle";
    primary.frequency.value = ENGINE_AUDIO.baseHz;
    harmonic.frequency.value = ENGINE_AUDIO.harmonicHz;
    primaryGain.gain.value = 0.75;
    harmonicGain.gain.value = 0.18;
    primary.connect(primaryGain).connect(this.filter);
    harmonic.connect(harmonicGain).connect(this.filter);
    primary.start(now);
    harmonic.start(now);
    this.fadeMasterTo(ENGINE_AUDIO.gain, 0.08, true);
    this.oscillators = [primary, harmonic];
  }

  fadeMasterTo(value, duration, reset = false) {
    if (!this.master || !this.context) return;
    const now = this.context.currentTime;
    if (this.master.gain.cancelAndHoldAtTime) this.master.gain.cancelAndHoldAtTime(now);
    else {
      const current = this.master.gain.value;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(reset ? 0 : current, now);
    }
    this.master.gain.linearRampToValueAtTime(value, now + duration);
  }

  stop() {
    if (!this.context) return;
    this.fadeMasterTo(0, 0.08);
    const now = this.context.currentTime;
    const oscillators = this.oscillators;
    this.oscillators = [];
    oscillators.forEach((oscillator) => oscillator.stop(now + 0.09));
    if (this.mediaElement) {
      const media = this.mediaElement;
      setTimeout(() => {
        if (!this.desiredActive) {
          media.pause();
          media.currentTime = 0;
        }
      }, 110);
    }
  }

  diagnostics() {
    return {
      contextState: this.context?.state ?? "uninitialized",
      unlocked: this.unlocked,
      desiredActive: this.desiredActive,
      sourceMode: this.mode,
      sourceActive: Boolean(this.oscillators.length || (this.mediaElement && !this.mediaElement.paused)),
      outputConnected: Boolean(this.analyser && this.context?.destination),
      gain: this.master?.gain.value ?? 0,
      signalRms: this.signalRms(),
    };
  }

  signalRms() {
    if (!this.analyser) return 0;
    const samples = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) {
      const centered = (sample - 128) / 128;
      sum += centered * centered;
    }
    return Math.sqrt(sum / samples.length);
  }

  dispose() {
    this.stop();
    if (this.mediaUrl) URL.revokeObjectURL(this.mediaUrl);
    this.context?.close?.();
    this.context = null;
    this.unlocked = false;
  }
}
