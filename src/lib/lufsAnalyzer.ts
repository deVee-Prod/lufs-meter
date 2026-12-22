export interface PlatformTarget {
  id: string;
  name: string;
  targetLufs: number;
  maxTruePeak: number;
  gainDb: number;
  turnUpLimited: boolean;
  peakWarning: boolean;
}

export interface LufsAnalysisResult {
  fileName: string;
  durationSec: number;
  sampleRate: number;
  channels: number;
  integratedLufs: number;
  shortTermMax: number;
  momentaryMax: number;
  loudnessRange: number;
  truePeakDbtp: number;
  samplePeakDbfs: number;
  plr: number;
  peaks: number[]; // normalized 0..1 waveform envelope
  momentaryCurve: number[]; // sampled LUFS per ~bar for live scrubbing readout
  platforms: PlatformTarget[];
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

// ITU-R BS.1770-4 Stage 1 (High-shelf pre-filter) & Stage 2 (RLB high-pass)
// Derived analytically for any sample rate via bilinear transform (matches pyloudnorm / EBU R128).
function getKWeightingFilters(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  // Stage 1: high shelf
  const db = 3.999843853973347;
  const f0Shelf = 1681.974450955533;
  const qShelf = 0.7071752369554196;
  const K1 = Math.tan((Math.PI * f0Shelf) / sampleRate);
  const Vh = Math.pow(10, db / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0_1 = 1 + K1 / qShelf + K1 * K1;
  const shelf: BiquadCoeffs = {
    b0: (Vh + (Vb * K1) / qShelf + K1 * K1) / a0_1,
    b1: (2 * (K1 * K1 - Vh)) / a0_1,
    b2: (Vh - (Vb * K1) / qShelf + K1 * K1) / a0_1,
    a1: (2 * (K1 * K1 - 1)) / a0_1,
    a2: (1 - K1 / qShelf + K1 * K1) / a0_1,
  };

  // Stage 2: RLB high-pass
  const f0Hp = 38.13547087602444;
  const qHp = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * f0Hp) / sampleRate);
  const a0_2 = 1 + K2 / qHp + K2 * K2;
  const hp: BiquadCoeffs = {
    b0: 1 / a0_2,
    b1: -2 / a0_2,
    b2: 1 / a0_2,
    a1: (2 * (K2 * K2 - 1)) / a0_2,
    a2: (1 - K2 / qHp + K2 * K2) / a0_2,
  };

  return [shelf, hp];
}

function applyBiquadInPlace(data: Float32Array, c: BiquadCoeffs) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < data.length; i++) {
    const x0 = data[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    data[i] = y0;
  }
}

function meanEnergyToLufs(energy: number): number {
  if (!Number.isFinite(energy) || energy <= 1e-12) return -70;
  return Math.max(-70, -0.691 + 10 * Math.log10(energy));
}

function lufsToMeanEnergy(lufs: number): number {
  return Math.pow(10, (lufs + 0.691) / 10);
}

// Fast 4x cubic Catmull-Rom oversampled true-peak estimator
function measurePeaks(channels: Float32Array[]): { truePeak: number; samplePeak: number } {
  let maxSample = 0;
  let maxTrue = 0;
  for (let ch = 0; ch < channels.length; ch++) {
    const x = channels[ch];
    const len = x.length;
    for (let i = 0; i < len; i++) {
      const absVal = Math.abs(x[i]);
      if (absVal > maxSample) maxSample = absVal;
      if (absVal > maxTrue) maxTrue = absVal;

      // Only oversample near potentially loud peaks (> 0.5x current max or > 0.25) for blazing speed
      if (i >= 1 && i + 2 < len && absVal > Math.max(0.25, maxTrue * 0.72)) {
        const y0 = x[i - 1];
        const y1 = x[i];
        const y2 = x[i + 1];
        const y3 = x[i + 2];
        const a0 = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
        const a1 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
        const a2 = -0.5 * y0 + 0.5 * y2;
        const a3 = y1;
        for (const t of [0.25, 0.5, 0.75]) {
          const val = Math.abs(((a0 * t + a1) * t + a2) * t + a3);
          if (val > maxTrue) maxTrue = val;
        }
      }
    }
  }
  return {
    truePeak: maxTrue > 1e-9 ? 20 * Math.log10(maxTrue) : -90,
    samplePeak: maxSample > 1e-9 ? 20 * Math.log10(maxSample) : -90,
  };
}

function buildWaveformPeaks(channels: Float32Array[], bars: number): number[] {
  const len = channels[0].length;
  const blockSize = Math.max(1, Math.floor(len / bars));
  const raw = new Array<number>(bars).fill(0);
  let maxPeak = 1e-6;
  for (let b = 0; b < bars; b++) {
    const start = b * blockSize;
    const end = Math.min(len, start + blockSize);
    const stride = Math.max(1, Math.floor((end - start) / 200));
    let peak = 0;
    for (let i = start; i < end; i += stride) {
      let s = 0;
      for (let ch = 0; ch < channels.length; ch++) {
        const a = Math.abs(channels[ch][i]);
        if (a > s) s = a;
      }
      if (s > peak) peak = s;
    }
    raw[b] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }
  return raw.map((v) => Math.max(0.06, Math.min(1, v / maxPeak)));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return -70;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

const STREAMING_SPECS: Array<{
  id: string;
  name: string;
  targetLufs: number;
  maxTruePeak: number;
  turnsUp: boolean;
}> = [
  { id: 'spotify', name: 'Spotify', targetLufs: -14, maxTruePeak: -1, turnsUp: true },
  { id: 'apple', name: 'Apple Music', targetLufs: -16, maxTruePeak: -1, turnsUp: false },
  { id: 'youtube', name: 'YouTube', targetLufs: -14, maxTruePeak: -1, turnsUp: false },
  { id: 'tidal', name: 'Tidal', targetLufs: -14, maxTruePeak: -1, turnsUp: false },
  { id: 'amazon', name: 'Amazon', targetLufs: -14, maxTruePeak: -2, turnsUp: false },
  { id: 'club', name: 'Club / DJ', targetLufs: -9, maxTruePeak: -1, turnsUp: false },
];

export async function analyzeAudioLoudness(file: File): Promise<LufsAnalysisResult> {
  const arrayBuf = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(arrayBuf.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }

  const sampleRate = buffer.sampleRate;
  const numChannels = Math.min(buffer.numberOfChannels, 6);
  const length = buffer.length;
  const durationSec = buffer.duration;

  if (length < sampleRate * 0.4) {
    throw new Error('Audio is too short (minimum 0.4 seconds).');
  }

  // Raw channels for peak & waveform
  const rawChannels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    rawChannels.push(buffer.getChannelData(ch));
  }

  const { truePeak, samplePeak } = measurePeaks(rawChannels);
  const waveformBars = 96;
  const peaks = buildWaveformPeaks(rawChannels, waveformBars);

  // K-weight copies for BS.1770-4 loudness energy
  const [shelf, hp] = getKWeightingFilters(sampleRate);
  const weightedChannels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const copy = new Float32Array(rawChannels[ch]);
    applyBiquadInPlace(copy, shelf);
    applyBiquadInPlace(copy, hp);
    weightedChannels.push(copy);
  }

  // ITU channel weights (L, R, C = 1.0; LFE skipped if 6ch; Ls, Rs = 1.41)
  const chWeights = weightedChannels.map((_, idx) => {
    if (numChannels === 6) {
      if (idx === 3) return 0; // LFE
      if (idx === 4 || idx === 5) return 1.41;
    }
    return 1.0;
  });

  // 100ms hop frame energies (prefix sum for O(1) 400ms & 3s windows)
  const hop = Math.max(1, Math.round(sampleRate * 0.1));
  const numFrames = Math.floor(length / hop);
  const frameEnergies = new Float64Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const start = f * hop;
    const end = start + hop;
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const w = chWeights[ch];
      if (w === 0) continue;
      const arr = weightedChannels[ch];
      let chSq = 0;
      for (let i = start; i < end; i++) {
        const s = arr[i];
        chSq += s * s;
      }
      sum += w * (chSq / hop);
    }
    frameEnergies[f] = sum;
  }

  // Prefix sum over frameEnergies
  const prefix = new Float64Array(numFrames + 1);
  for (let f = 0; f < numFrames; f++) {
    prefix[f + 1] = prefix[f] + frameEnergies[f];
  }

  // 400ms momentary blocks (4 hops of 100ms)
  const mWin = 4;
  const momentaryEnergies: number[] = [];
  let momentaryMax = -70;
  for (let f = mWin; f <= numFrames; f++) {
    const e = (prefix[f] - prefix[f - mWin]) / mWin;
    momentaryEnergies.push(e);
    const lufs = meanEnergyToLufs(e);
    if (lufs > momentaryMax) momentaryMax = lufs;
  }

  // Integrated LUFS: BS.1770-4 double gating (-70 LUFS absolute, -10 LU relative)
  const absThreshE = lufsToMeanEnergy(-70);
  let absSum = 0;
  let absCount = 0;
  for (let i = 0; i < momentaryEnergies.length; i++) {
    if (momentaryEnergies[i] > absThreshE) {
      absSum += momentaryEnergies[i];
      absCount++;
    }
  }
  const absMeanLufs = absCount > 0 ? meanEnergyToLufs(absSum / absCount) : -70;
  const relThreshE = lufsToMeanEnergy(absMeanLufs - 10);

  let relSum = 0;
  let relCount = 0;
  for (let i = 0; i < momentaryEnergies.length; i++) {
    if (momentaryEnergies[i] > relThreshE) {
      relSum += momentaryEnergies[i];
      relCount++;
    }
  }
  const integratedLufs = relCount > 0 ? meanEnergyToLufs(relSum / relCount) : absMeanLufs;

  // 3-second Short-Term blocks (30 hops of 100ms) & EBU Tech 3342 LRA
  const stWin = Math.min(30, numFrames);
  const shortTermLufs: number[] = [];
  let shortTermMax = -70;
  for (let f = stWin; f <= numFrames; f++) {
    const e = (prefix[f] - prefix[f - stWin]) / stWin;
    const lufs = meanEnergyToLufs(e);
    shortTermLufs.push(lufs);
    if (lufs > shortTermMax) shortTermMax = lufs;
  }

  // LRA gating (-70 LUFS absolute, -20 LU relative)
  const lraAbs = shortTermLufs.filter((v) => v > -70);
  let loudnessRange = 0;
  if (lraAbs.length >= 2) {
    const lraAbsMean = meanEnergyToLufs(
      lraAbs.reduce((acc, v) => acc + lufsToMeanEnergy(v), 0) / lraAbs.length
    );
    const lraRel = lraAbs.filter((v) => v > lraAbsMean - 20).sort((a, b) => a - b);
    if (lraRel.length >= 2) {
      loudnessRange = Math.max(0, percentile(lraRel, 0.95) - percentile(lraRel, 0.1));
    }
  }

  // Downsample momentary curve to match waveform bars
  const momentaryCurve: number[] = [];
  for (let b = 0; b < waveformBars; b++) {
    const idx = Math.min(
      momentaryEnergies.length - 1,
      Math.floor((b / waveformBars) * momentaryEnergies.length)
    );
    momentaryCurve.push(meanEnergyToLufs(momentaryEnergies[Math.max(0, idx)]));
  }

  // Compute streaming platform normalization adjustments
  const platforms: PlatformTarget[] = STREAMING_SPECS.map((spec) => {
    const rawDiff = spec.targetLufs - integratedLufs;
    let gainDb = 0;
    let turnUpLimited = false;

    if (rawDiff < 0) {
      gainDb = rawDiff;
    } else if (spec.turnsUp && rawDiff > 0) {
      // Spotify limits positive gain boost to keep peak <= -1 dBTP
      const maxBoost = spec.maxTruePeak - truePeak;
      if (maxBoost < rawDiff) {
        gainDb = Math.max(0, maxBoost);
        turnUpLimited = true;
      } else {
        gainDb = rawDiff;
      }
    }

    const peakWarning = truePeak > spec.maxTruePeak + 0.05;
    return {
      id: spec.id,
      name: spec.name,
      targetLufs: spec.targetLufs,
      maxTruePeak: spec.maxTruePeak,
      gainDb: Math.abs(gainDb) < 0.05 ? 0 : gainDb,
      turnUpLimited,
      peakWarning,
    };
  });

  return {
    fileName: file.name,
    durationSec,
    sampleRate,
    channels: buffer.numberOfChannels,
    integratedLufs,
    shortTermMax,
    momentaryMax,
    loudnessRange,
    truePeakDbtp: truePeak,
    samplePeakDbfs: samplePeak,
    plr: Math.max(0, truePeak - integratedLufs),
    peaks,
    momentaryCurve,
    platforms,
  };
}
