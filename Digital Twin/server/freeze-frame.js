/**
 * Pre-Trigger 5s Ring Buffer & Freeze-Frame Capture Engine (Section 12)
 */

export class FreezeFrameStore {
  constructor(windowMs = 5000, maxSamples = 320) {
    this.windowMs = windowMs;
    this.maxSamples = maxSamples;
    this.ringBuffer = [];
  }

  pushTelemetry(telemetry, nowMs = Date.now()) {
    if (!telemetry) return;
    this.ringBuffer.push({
      ts: nowMs,
      tSim: telemetry.tSim ?? 0,
      seq: telemetry.seq ?? 0,
      rpm: telemetry.rpm ?? 0,
      speedKmh: telemetry.speedKmh ?? 0,
      load: telemetry.load ?? 0,
      coolantTemp: telemetry.coolantTemp ?? 28,
      oilPressureBar: telemetry.oilPressureBar ?? 0,
      railPressureBar: telemetry.railPressureBar ?? 0,
      boostBar: telemetry.boostBar ?? 0,
      batteryVoltage: telemetry.batteryVoltage ?? 12.6,
      exhaustTemp: telemetry.exhaustTemp ?? 28,
      dpfSootPct: telemetry.dpfSootPct ?? 0,
      dpfDeltaP: telemetry.dpfDeltaP ?? 0,
      snapshot: telemetry
    });

    const cutoff = nowMs - this.windowMs;
    while (this.ringBuffer.length > this.maxSamples || (this.ringBuffer.length > 0 && this.ringBuffer[0].ts < cutoff)) {
      this.ringBuffer.shift();
    }
  }

  captureForDtc(dtcDef, telemetry, nowMs = Date.now()) {
    const channels = Array.isArray(dtcDef?.freezeFrameChannels) ? dtcDef.freezeFrameChannels : [];
    const data = {};
    for (const ch of channels) {
      if (telemetry && telemetry[ch] !== undefined) {
        data[ch] = telemetry[ch];
      }
    }

    // Include decimated 5-second pre-trigger waveform (up to 25 points) for UI inspection
    const stride = Math.max(1, Math.floor(this.ringBuffer.length / 25));
    const preTrigger = [];
    for (let i = 0; i < this.ringBuffer.length; i += stride) {
      const s = this.ringBuffer[i];
      preTrigger.push({
        tOffsetS: Number(((s.ts - nowMs) / 1000).toFixed(2)),
        rpm: Math.round(s.rpm || 0),
        speedKmh: Math.round(s.speedKmh || 0),
        coolantTemp: Number((s.coolantTemp || 28).toFixed(1)),
        oilPressureBar: Number((s.oilPressureBar || 0).toFixed(2)),
        railPressureBar: Number((s.railPressureBar || 0).toFixed(1)),
        batteryVoltage: Number((s.batteryVoltage || 12.6).toFixed(2))
      });
    }

    return {
      capturedAt: new Date(nowMs).toISOString(),
      channels: data,
      preTriggerWindowMs: this.windowMs,
      preTriggerSamples: preTrigger
    };
  }
}
