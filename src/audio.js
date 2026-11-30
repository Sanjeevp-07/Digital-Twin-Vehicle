// Phase 3.6 Procedural Web Audio Synthesizer (Variant-Specific Diesel/Petrol, Turbo, Relays, Chimes, Wind)

export class EngineAudioSystem {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.masterVolume = 0.35;
    this.initialized = false;

    this.masterGain = null;
    this.starterOsc = null;
    this.starterGain = null;

    this.oscFundamental = null;
    this.oscSub = null;
    this.oscHarmonic = null;
    this.oscClatter = null;
    this.clatterGain = null;
    this.engineGain = null;
    this.filterNode = null;
    this.distortionNode = null;

    this.turboOsc = null;
    this.turboGain = null;
    this.turboSpool = 0;

    this.roadGain = null;
    this.roadFilter = null;

    this.lastThrottle = 0;
    this.lastBlinkOn = false;
  }

  init() {
    if (this.initialized) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    this.ctx = new AudioContext();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(this.enabled ? this.masterVolume : 0, this.ctx.currentTime);
    this.masterGain.connect(this.ctx.destination);

    this.distortionNode = this.ctx.createWaveShaper();
    this.distortionNode.curve = this.makeDistortionCurve(18);
    this.distortionNode.oversample = '2x';

    this.filterNode = this.ctx.createBiquadFilter();
    this.filterNode.type = 'lowpass';
    this.filterNode.frequency.setValueAtTime(400, this.ctx.currentTime);
    this.filterNode.Q.setValueAtTime(3.2, this.ctx.currentTime);

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.setValueAtTime(0.0, this.ctx.currentTime);

    this.oscFundamental = this.ctx.createOscillator();
    this.oscFundamental.type = 'sawtooth';
    this.oscFundamental.frequency.setValueAtTime(30, this.ctx.currentTime);

    this.oscSub = this.ctx.createOscillator();
    this.oscSub.type = 'triangle';
    this.oscSub.frequency.setValueAtTime(15, this.ctx.currentTime);

    this.oscHarmonic = this.ctx.createOscillator();
    this.oscHarmonic.type = 'sawtooth';
    this.oscHarmonic.frequency.setValueAtTime(60, this.ctx.currentTime);

    // Diesel CRDi combustion clatter oscillator
    this.oscClatter = this.ctx.createOscillator();
    this.oscClatter.type = 'square';
    this.oscClatter.frequency.setValueAtTime(90, this.ctx.currentTime);
    this.clatterGain = this.ctx.createGain();
    this.clatterGain.gain.setValueAtTime(0.0, this.ctx.currentTime);

    // Starter Motor
    this.starterOsc = this.ctx.createOscillator();
    this.starterOsc.type = 'square';
    this.starterOsc.frequency.setValueAtTime(120, this.ctx.currentTime);
    this.starterGain = this.ctx.createGain();
    this.starterGain.gain.setValueAtTime(0.0, this.ctx.currentTime);
    this.starterOsc.connect(this.starterGain);
    this.starterGain.connect(this.masterGain);

    // Turbo whistle
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.setValueAtTime(1200, this.ctx.currentTime);
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.setValueAtTime(0.0, this.ctx.currentTime);
    this.turboOsc.connect(this.turboGain);
    this.turboGain.connect(this.masterGain);

    // Wind & Road Noise tied to vehicle speed
    const bufLen = this.ctx.sampleRate * 2;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    this.roadFilter = this.ctx.createBiquadFilter();
    this.roadFilter.type = 'bandpass';
    this.roadFilter.frequency.setValueAtTime(320, this.ctx.currentTime);
    this.roadGain = this.ctx.createGain();
    this.roadGain.gain.setValueAtTime(0.0, this.ctx.currentTime);
    noiseSrc.connect(this.roadFilter);
    this.roadFilter.connect(this.roadGain);
    this.roadGain.connect(this.masterGain);
    noiseSrc.start();

    this.oscFundamental.connect(this.distortionNode);
    this.oscSub.connect(this.distortionNode);
    this.oscHarmonic.connect(this.distortionNode);
    this.oscClatter.connect(this.clatterGain);
    this.clatterGain.connect(this.distortionNode);

    this.distortionNode.connect(this.filterNode);
    this.filterNode.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.oscFundamental.start();
    this.oscSub.start();
    this.oscHarmonic.start();
    this.oscClatter.start();
    this.starterOsc.start();
    this.turboOsc.start();

    this.initialized = true;
  }

  makeDistortionCurve(amount) {
    const k = amount;
    const n_samples = 44100;
    const curve = new Float32Array(n_samples);
    const deg = Math.PI / 180;
    for (let i = 0; i < n_samples; ++i) {
      const x = (i * 2) / n_samples - 1;
      curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  setMasterVolume(vol) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && this.enabled) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.05);
    }
  }

  toggleAudio() {
    this.enabled = !this.enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? this.masterVolume : 0.0, this.ctx.currentTime, 0.05);
    }
    return this.enabled;
  }

  update(physics) {
    if (!this.initialized || !this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    const t = this.ctx.currentTime;
    const isDiesel = physics.cfg.fuelType === 'diesel';

    // 1. Starter Cranking
    if (physics.starterActive) {
      const crankPulse = 115 + Math.sin(t * 26) * 24;
      this.starterOsc.frequency.setTargetAtTime(crankPulse, t, 0.02);
      this.starterGain.gain.setTargetAtTime(0.18, t, 0.02);
    } else {
      this.starterGain.gain.setTargetAtTime(0.0, t, 0.04);
    }

    // 2. Engine Synthesis (Diesel mHawk clatter vs Petrol mStallion smooth note)
    if (physics.running && physics.rpm > 100) {
      const firingFreq = (physics.rpm / 60.0) * (physics.cfg.cylinders / 2.0);
      this.oscFundamental.frequency.setTargetAtTime(Math.max(15, firingFreq), t, 0.02);
      this.oscSub.frequency.setTargetAtTime(Math.max(10, firingFreq * 0.5), t, 0.02);
      this.oscHarmonic.frequency.setTargetAtTime(Math.max(20, firingFreq * (isDiesel ? 1.5 : 2.0)), t, 0.02);

      this.oscClatter.frequency.setTargetAtTime(Math.max(30, firingFreq * 3.0), t, 0.02);
      this.clatterGain.gain.setTargetAtTime(isDiesel ? 0.12 : 0.015, t, 0.04);

      const maxCutoff = isDiesel ? 1900 : 3200;
      const targetCutoff = 260 + Math.pow(physics.rpm / physics.cfg.redlineRpm, 1.2) * (maxCutoff * 0.45) + Math.pow(physics.throttle, 1.5) * (maxCutoff * 0.55);
      this.filterNode.frequency.setTargetAtTime(targetCutoff, t, 0.04);

      let targetGain = 0.22 + (physics.rpm / physics.cfg.redlineRpm) * 0.24 + physics.throttle * 0.24;
      if (physics.rpm >= physics.cfg.redlineRpm - 80 && physics.throttle > 0.9 && Math.sin(t * 45) > 0) {
        targetGain *= 0.1;
      }
      this.engineGain.gain.setTargetAtTime(targetGain, t, 0.03);

      // Turbo Spool Whistle
      const targetTurboSpool = Math.max(0, physics.boostPressure / 1.65) * 0.8 + (physics.rpm / physics.cfg.redlineRpm) * 0.2;
      this.turboSpool += (targetTurboSpool - this.turboSpool) * 0.08;
      this.turboOsc.frequency.setTargetAtTime(1350 + this.turboSpool * 3200, t, 0.05);
      this.turboGain.gain.setTargetAtTime(this.turboSpool * 0.075, t, 0.05);

      if (this.lastThrottle > 0.7 && physics.throttle < 0.2 && physics.rpm > physics.cfg.redlineRpm * 0.65) {
        this.triggerPopOrBlowOff();
      }
      this.lastThrottle = physics.throttle;
    } else {
      this.engineGain.gain.setTargetAtTime(0.0, t, 0.08);
      this.turboGain.gain.setTargetAtTime(0.0, t, 0.05);
    }

    // 3. Wind & Road Noise tied to speedKmh
    const speedFrac = Math.min(1, physics.speedKmh / 160.0);
    this.roadFilter.frequency.setTargetAtTime(220 + speedFrac * 900, t, 0.1);
    this.roadGain.gain.setTargetAtTime(speedFrac * 0.10, t, 0.1);

    // 4. Indicator tick sound
    const ind = physics.indicatorState || 0;
    const blinkOn = Math.floor(Date.now() / 350) % 2 === 0;
    if (ind !== 0 && blinkOn !== this.lastBlinkOn) {
      this.playRelayClick(blinkOn ? 'pull_in' : 'drop_out');
    }
    this.lastBlinkOn = blinkOn;
  }

  triggerPopOrBlowOff() {
    if (!this.ctx || !this.enabled) return;
    try {
      const bufferSize = this.ctx.sampleRate * 0.16;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) output[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
      const whiteNoise = this.ctx.createBufferSource();
      whiteNoise.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200, this.ctx.currentTime);
      filter.Q.setValueAtTime(1.8, this.ctx.currentTime);

      const popGain = this.ctx.createGain();
      popGain.gain.setValueAtTime(0.16, this.ctx.currentTime);

      whiteNoise.connect(filter);
      filter.connect(popGain);
      popGain.connect(this.masterGain);
      whiteNoise.start();
    } catch (e) {}
  }

  playRelayClick(type = 'pull_in') {
    if (!this.ctx || !this.enabled) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(type === 'chatter' ? 1600 : type === 'pull_in' ? 1250 : 950, now);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.03);
    } catch (e) {}
  }

  playWarningChime(severity = 'HIGH') {
    if (!this.ctx || !this.enabled) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(severity === 'CRITICAL' ? 880 : 660, now);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.24);
    } catch (e) {}
  }
}
