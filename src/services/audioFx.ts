/**
 * Small, defensive Web Audio wrapper for the playback suite.
 *
 * The player streams from several third-party sources. Web Audio can only
 * process a media element safely when the stream allows CORS; otherwise the
 * browser routes it through a tainted graph and the listener hears silence.
 * `probeStreamCors` lets the store decide whether it is safe to attach the
 * graph. If the probe fails, playback stays on the normal HTMLAudioElement
 * path and the EQ simply reports that it is unavailable for that stream.
 */

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

export type EqPresetId = 'flat' | 'bass' | 'vocal' | 'warm' | 'spatial';
export type EqPresetKey = EqPresetId | 'custom';

export interface EqPreset {
  id: EqPresetId;
  label: string;
  description: string;
  bands: readonly number[];
  spatial: boolean;
}

export const EQ_PRESETS: readonly EqPreset[] = [
  {
    id: 'flat',
    label: 'Off / Flat',
    description: 'No colouring',
    bands: [0, 0, 0, 0, 0],
    spatial: false,
  },
  {
    id: 'bass',
    label: 'Bass Boost',
    description: 'Low-end weight',
    bands: [8, 5, 0, -1, -2],
    spatial: false,
  },
  {
    id: 'vocal',
    label: 'Vocal & Audiobook Clarity',
    description: 'Forward speech',
    bands: [-2, 0, 4, 5, 2],
    spatial: false,
  },
  {
    id: 'warm',
    label: 'Late Night Warmth',
    description: 'Soft, warm top end',
    bands: [4, 2, 0, -2, -3],
    spatial: false,
  },
  {
    id: 'spatial',
    label: 'Spatial Wide',
    description: 'Wider stereo image',
    bands: [1, 0, 0, 1, 2],
    spatial: true,
  },
];

export const FLAT_EQ_BANDS = [...EQ_PRESETS[0].bands];

export type AudioFxStatus = 'idle' | 'checking' | 'active' | 'bypassed' | 'unavailable';

export interface AudioFxHandle {
  setBands: (gains: number[]) => void;
  setSpatial: (enabled: boolean) => void;
  setMasterGain: (value: number) => void;
  /** Routes the graph through a gentle loudness compressor when enabled. */
  setNormalize: (enabled: boolean) => void;
  /** Crossfades into the center-channel vocal canceller (L − R + low-end body). */
  setKaraoke: (enabled: boolean) => void;
  /** Smoothed 0..1 spectrum levels for the ambient visualiser, or null. */
  readSpectrum: (count: number) => number[] | null;
  resume: () => Promise<void>;
  dispose: () => void;
}

const corsCache = new Map<string, boolean>();
// CORS probes run alongside streaming; slow networks can take a second or two.
const PROBE_TIMEOUT_MS = 2500;

type ProbeOutcome = 'safe' | 'blocked' | 'timeout';

function isLocalUrl(url: string): boolean {
  return /^(blob:|data:)/i.test(url);
}

function isSameOrigin(url: string): boolean {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

async function readCorsProbe(url: string, method: 'HEAD' | 'GET'): Promise<ProbeOutcome> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method,
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
      headers: method === 'GET' ? { Range: 'bytes=0-1' } : undefined,
    });
    if (!response.ok && response.status !== 206) return 'blocked';
    try {
      await response.body?.cancel();
    } catch {
      /* body cancellation is best-effort */
    }
    return 'safe';
  } catch {
    // A timeout says nothing about CORS — report it as inconclusive so a
    // slow network doesn't get mistaken for a restricted stream.
    return timedOut ? 'timeout' : 'blocked';
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Returns true only when a media URL can safely be routed through Web Audio.
 * Definite results are cached for the session because track switching probes
 * repeatedly. Inconclusive (timed-out) probes return false for now but are
 * NOT cached, so the next session or preset change can try again.
 */
export async function probeStreamCors(url: string): Promise<boolean> {
  if (!url) return false;
  if (isLocalUrl(url) || isSameOrigin(url)) return true;
  const cached = corsCache.get(url);
  if (cached !== undefined) return cached;

  const head = await readCorsProbe(url, 'HEAD');
  if (head === 'safe') {
    corsCache.set(url, true);
    return true;
  }
  if (head === 'timeout') return false;

  // Some CDNs reject HEAD but happily serve a ranged GET with CORS.
  const get = await readCorsProbe(url, 'GET');
  if (get === 'safe') {
    corsCache.set(url, true);
    return true;
  }
  if (get === 'blocked') corsCache.set(url, false);
  return false;
}

function clampGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-12, Math.min(12, value));
}

function clampMaster(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function createImpulse(context: AudioContext): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * 0.32));
  const impulse = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      const decay = Math.pow(1 - i / length, 2.6);
      // Slightly different noise per channel widens the image without a
      // long, obvious reverb tail.
      data[i] = (Math.random() * 2 - 1) * decay * (channel === 0 ? 0.52 : 0.44);
    }
  }
  return impulse;
}

/**
 * Creates the 5-band EQ + optional stereo spatial impulse. The caller owns the
 * returned handle and must call dispose() before discarding the audio element.
 */
export function attachAudioFx(audio: HTMLAudioElement): AudioFxHandle | null {
  try {
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;

    const context = new AudioCtor();
    const source = context.createMediaElementSource(audio);

    const filters = EQ_FREQUENCIES.map((frequency, index) => {
      const filter = context.createBiquadFilter();
      filter.type = index === 0 ? 'lowshelf' : index === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      filter.frequency.value = frequency;
      filter.Q.value = 1.05;
      filter.gain.value = 0;
      return filter;
    });

    const dryGain = context.createGain();
    dryGain.gain.value = 1;

    const convolver = context.createConvolver();
    convolver.buffer = createImpulse(context);

    const wetGain = context.createGain();
    wetGain.gain.value = 0;

    const masterGain = context.createGain();
    masterGain.gain.value = 1;

    // Spectrum tap for Swar Atmosphere. The analyser sits in the output path
    // (post normalizer) so the visualiser follows exactly what is heard.
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    const spectrumData = new Uint8Array(analyser.frequencyBinCount);

    // Karaoke (vocal reduction) stage: dry stereo enters karaokeInput, then
    // either passes untouched through bypassGain or through a center-channel
    // canceller. Splitting the stereo signal and summing Left + (−Right)
    // removes center-panned lead vocals; a parallel low-pass path blends the
    // kick/bass body back in so the mix doesn't sound thin.
    const karaokeInput = context.createGain();
    karaokeInput.gain.value = 1;

    const bypassGain = context.createGain();
    bypassGain.gain.value = 1;

    const karaokeSplitter = context.createChannelSplitter(2);
    const karaokeLeftGain = context.createGain();
    karaokeLeftGain.gain.value = 1;
    const karaokeRightInvert = context.createGain();
    karaokeRightInvert.gain.value = -1;

    const karaokeVocalSum = context.createGain();
    karaokeVocalSum.gain.value = 1;

    const karaokeLowpass = context.createBiquadFilter();
    karaokeLowpass.type = 'lowpass';
    karaokeLowpass.frequency.value = 180;
    karaokeLowpass.Q.value = 0.7;

    const karaokeBassGain = context.createGain();
    karaokeBassGain.gain.value = 0.33;

    const karaokeWetGain = context.createGain();
    karaokeWetGain.gain.value = 0;

    // Optional loudness leveller (Normalize volume): a gentle compressor sits
    // between masterGain and the speakers only while normalization is enabled.
    const normalizer = context.createDynamicsCompressor();
    normalizer.threshold.value = -24;
    normalizer.knee.value = 24;
    normalizer.ratio.value = 6;
    normalizer.attack.value = 0.004;
    normalizer.release.value = 0.22;
    masterGain.connect(analyser);
    analyser.connect(context.destination);

    source.connect(filters[0]);
    for (let i = 0; i < filters.length - 1; i += 1) {
      filters[i].connect(filters[i + 1]);
    }

    const last = filters[filters.length - 1];
    last.connect(dryGain);
    last.connect(convolver);
    convolver.connect(wetGain);
    dryGain.connect(karaokeInput);
    wetGain.connect(karaokeInput);

    // Normal listening path (karaoke bypassed).
    karaokeInput.connect(bypassGain);
    bypassGain.connect(masterGain);

    // Vocal-reduction path: L + (−R) cancels center-panned vocals.
    karaokeInput.connect(karaokeSplitter);
    karaokeSplitter.connect(karaokeLeftGain, 0);
    karaokeSplitter.connect(karaokeRightInvert, 1);
    karaokeLeftGain.connect(karaokeVocalSum);
    karaokeRightInvert.connect(karaokeVocalSum);

    // Parallel low-end body (~180 Hz low-pass), blended gently back in.
    karaokeSplitter.connect(karaokeLowpass, 0);
    karaokeSplitter.connect(karaokeLowpass, 1);
    karaokeLowpass.connect(karaokeBassGain);
    karaokeBassGain.connect(karaokeVocalSum);

    karaokeVocalSum.connect(karaokeWetGain);
    karaokeWetGain.connect(masterGain);

    let disposed = false;

    const setBands = (gains: number[]) => {
      if (disposed) return;
      filters.forEach((filter, index) => {
        const value = clampGain(gains[index] ?? 0);
        try {
          filter.gain.setTargetAtTime(value, context.currentTime, 0.025);
        } catch {
          filter.gain.value = value;
        }
      });
    };

    const setSpatial = (enabled: boolean) => {
      if (disposed) return;
      try {
        dryGain.gain.setTargetAtTime(enabled ? 0.88 : 1, context.currentTime, 0.03);
        wetGain.gain.setTargetAtTime(enabled ? 0.2 : 0, context.currentTime, 0.03);
      } catch {
        dryGain.gain.value = enabled ? 0.88 : 1;
        wetGain.gain.value = enabled ? 0.2 : 0;
      }
    };

    const setMasterGain = (value: number) => {
      if (disposed) return;
      const safe = clampMaster(value);
      try {
        masterGain.gain.setTargetAtTime(safe, context.currentTime, 0.018);
      } catch {
        masterGain.gain.value = safe;
      }
    };

    const setNormalize = (enabled: boolean) => {
      if (disposed) return;
      try {
        masterGain.disconnect();
      } catch {
        /* already disconnected */
      }
      try {
        normalizer.disconnect();
      } catch {
        /* already disconnected */
      }
      try {
        if (enabled) {
          masterGain.connect(normalizer);
          normalizer.connect(analyser);
        } else {
          masterGain.connect(analyser);
        }
      } catch {
        try {
          masterGain.connect(analyser);
        } catch {
          /* ignore */
        }
      }
    };

    /**
     * Returns `count` smoothed 0..1 spectrum bands, or null when the graph is
     * gone. Callers use this only for decoration; it never affects playback.
     */
    const readSpectrum = (count: number): number[] | null => {
      if (disposed) return null;
      const bins = Math.max(1, Math.min(64, Math.floor(count) || 1));
      try {
        analyser.getByteFrequencyData(spectrumData);
      } catch {
        return null;
      }
      const usable = Math.max(1, Math.floor(spectrumData.length * 0.72));
      const levels: number[] = [];
      for (let i = 0; i < bins; i += 1) {
        const start = Math.floor((i / bins) * usable);
        const end = Math.max(start + 1, Math.floor(((i + 1) / bins) * usable));
        let sum = 0;
        for (let j = start; j < end; j += 1) sum += spectrumData[j];
        levels.push(Math.min(1, sum / (end - start) / 255));
      }
      return levels;
    };

    const setKaraoke = (enabled: boolean) => {
      if (disposed) return;
      const now = context.currentTime;
      // ~14ms time-constant crossfade keeps toggling click-free while still
      // feeling instantaneous and never interrupts playback.
      try {
        bypassGain.gain.setTargetAtTime(enabled ? 0 : 1, now, 0.014);
        karaokeWetGain.gain.setTargetAtTime(enabled ? 1 : 0, now, 0.014);
      } catch {
        bypassGain.gain.value = enabled ? 0 : 1;
        karaokeWetGain.gain.value = enabled ? 1 : 0;
      }
    };

    const resume = async () => {
      if (disposed) return;
      try {
        if (context.state === 'suspended') await context.resume();
      } catch {
        /* autoplay policy or unsupported state */
      }
    };

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      try {
        source.disconnect();
        filters.forEach((filter) => filter.disconnect());
        dryGain.disconnect();
        convolver.disconnect();
        wetGain.disconnect();
        karaokeInput.disconnect();
        bypassGain.disconnect();
        karaokeSplitter.disconnect();
        karaokeLeftGain.disconnect();
        karaokeRightInvert.disconnect();
        karaokeVocalSum.disconnect();
        karaokeLowpass.disconnect();
        karaokeBassGain.disconnect();
        karaokeWetGain.disconnect();
        masterGain.disconnect();
        normalizer.disconnect();
        analyser.disconnect();
      } catch {
        /* already disconnected */
      }
      try {
        void context.close();
      } catch {
        /* context already closed */
      }
    };

    return { setBands, setSpatial, setMasterGain, setNormalize, setKaraoke, readSpectrum, resume, dispose };
  } catch {
    // AudioContext/MediaElementSource can fail on unsupported browsers or if a
    // media element is already attached. The caller keeps the plain audio path.
    return null;
  }
}
