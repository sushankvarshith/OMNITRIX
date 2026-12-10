/**
 * DANER Audio & Single Male Voice Controller
 * - Web Audio API real-time frequency & RMS amplitude analyzer for microphone input
 * - Speech envelope modulation synchronized with SpeechSynthesisUtterance events
 * - Strict single male voice enforcement (never silently falls back to a female voice)
 */

export interface DanerAudioMetrics {
  amplitude: number; // 0..1 smoothed overall energy
  rms: number;       // 0..1 raw RMS
  bass: number;      // 0..1 low frequency energy
  mid: number;       // 0..1 mid frequency energy
  high: number;      // 0..1 high frequency energy
  speaking: boolean; // active audio/speech detected
}

export const DANER_VOICE_CONFIG = {
  provider: 'browser-speech-synthesis',
  voiceProfile: 'male-deep-calm',
  lang: 'en-US',
  rate: 1.0,
  pitch: 0.88,
  preferredMaleKeywords: [
    'microsoft guy online',
    'microsoft ryan online',
    'microsoft andrew online',
    'microsoft brian online',
    'microsoft christopher online',
    'microsoft eric online',
    'microsoft steffan online',
    'google uk english male',
    'microsoft mark',
    'microsoft david',
    'microsoft george',
    'daniel',
    'alex',
    'arthur',
    'oliver',
    'guy',
    'ryan',
    'andrew',
    'brian',
    'mark',
    'david',
    'male',
  ],
  excludedFemaleKeywords: [
    'aria',
    'jenny',
    'sonia',
    'zira',
    'hazel',
    'susan',
    'libby',
    'maisie',
    'natasha',
    'samantha',
    'victoria',
    'karen',
    'moira',
    'tessa',
    'fiona',
    'veena',
    'ava',
    'emma',
    'michelle',
    'ana',
    'clara',
    'female',
    'woman',
  ],
} as const;

export function isVerifiedMaleVoice(voice: SpeechSynthesisVoice): boolean {
  const n = voice.name.toLowerCase();
  if (DANER_VOICE_CONFIG.excludedFemaleKeywords.some((f) => n.includes(f))) {
    return false;
  }
  return DANER_VOICE_CONFIG.preferredMaleKeywords.some((m) => n.includes(m));
}

export function selectStrictMaleVoice(
  voices: SpeechSynthesisVoice[],
  preferredUri?: string
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const malePool = voices.filter(
    (v) => v.lang.toLowerCase().startsWith('en') && isVerifiedMaleVoice(v)
  );
  if (!malePool.length) return null;

  if (preferredUri) {
    const exact = malePool.find((v) => v.voiceURI === preferredUri);
    if (exact) return exact;
  }

  const score = (v: SpeechSynthesisVoice): number => {
    const n = v.name.toLowerCase();
    let s = 0;
    if (n.includes('natural') || n.includes('neural')) s += 60;
    if (n.includes('online')) s += 30;
    if (n.includes('guy') || n.includes('ryan') || n.includes('andrew') || n.includes('brian')) s += 25;
    if (n.includes('google uk english male')) s += 20;
    if (v.lang.toLowerCase() === 'en-us' || v.lang.toLowerCase() === 'en-gb') s += 5;
    if (n.includes('david')) s -= 10;
    return s;
  };

  return [...malePool].sort((a, b) => score(b) - score(a))[0] ?? null;
}

export class DanerAudioAnalyzer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private timeData: Uint8Array<ArrayBuffer> | null = null;
  private active = false;
  private speechPulse = 0;
  private speechTarget = 0;

  public readonly metrics: DanerAudioMetrics = {
    amplitude: 0,
    rms: 0,
    bass: 0,
    mid: 0,
    high: 0,
    speaking: false,
  };

  async startMic(): Promise<boolean> {
    if (this.active && this.stream) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);

      this.stream = stream;
      this.ctx = ctx;
      this.analyser = analyser;
      this.source = source;
      this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.timeData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      this.active = true;
      return true;
    } catch {
      return false;
    }
  }

  stopMic(): void {
    this.active = false;
    try {
      this.source?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    try {
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.source = null;
    this.stream = null;
    this.analyser = null;
    this.ctx = null;
    this.freqData = null;
    this.timeData = null;
    this.metrics.amplitude = 0;
    this.metrics.rms = 0;
    this.metrics.bass = 0;
    this.metrics.mid = 0;
    this.metrics.high = 0;
    this.metrics.speaking = false;
  }

  notifySpeechSyllable(intensity = 0.72): void {
    this.speechTarget = Math.max(this.speechTarget, Math.min(1, intensity));
  }

  sample(mode: 'mic' | 'tts' | 'idle'): DanerAudioMetrics {
    if (mode === 'tts') {
      // Decay syllabic target and synthesize smooth formant-like pulse synced to speech boundaries
      this.speechPulse += (this.speechTarget - this.speechPulse) * 0.28;
      this.speechTarget *= 0.86;
      const base = Math.max(0.18, this.speechPulse);
      this.metrics.amplitude += (base - this.metrics.amplitude) * 0.25;
      this.metrics.rms = this.metrics.amplitude;
      this.metrics.bass = Math.min(1, this.metrics.amplitude * 1.1);
      this.metrics.mid = Math.min(1, this.metrics.amplitude * 0.95);
      this.metrics.high = Math.min(1, this.metrics.amplitude * 0.72);
      this.metrics.speaking = true;
      return this.metrics;
    }

    this.speechTarget = 0;
    this.speechPulse *= 0.8;

    if (mode === 'mic' && this.active && this.analyser && this.freqData && this.timeData) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.analyser.getByteTimeDomainData(this.timeData);
      this.analyser.getByteFrequencyData(this.freqData);

      let sumSq = 0;
      for (let i = 0; i < this.timeData.length; i++) {
        const norm = (this.timeData[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rawRms = Math.sqrt(sumSq / this.timeData.length);
      // Noise gate so room hum doesn't jitter the core
      const gated = rawRms < 0.018 ? 0 : Math.min(1, (rawRms - 0.018) * 4.5);

      const n = this.freqData.length;
      const avgBand = (start: number, end: number) => {
        let total = 0;
        for (let i = start; i < end; i++) total += this.freqData![i];
        return total / Math.max(1, (end - start) * 255);
      };

      const bass = avgBand(0, Math.floor(n * 0.16));
      const mid = avgBand(Math.floor(n * 0.16), Math.floor(n * 0.5));
      const high = avgBand(Math.floor(n * 0.5), n);

      this.metrics.rms = gated;
      this.metrics.amplitude += (gated - this.metrics.amplitude) * 0.24;
      this.metrics.bass += (bass - this.metrics.bass) * 0.22;
      this.metrics.mid += (mid - this.metrics.mid) * 0.22;
      this.metrics.high += (high - this.metrics.high) * 0.22;
      this.metrics.speaking = this.metrics.amplitude > 0.06;
      return this.metrics;
    }

    // Smoothly relax back to resting state
    this.metrics.amplitude *= 0.85;
    this.metrics.rms *= 0.85;
    this.metrics.bass *= 0.85;
    this.metrics.mid *= 0.85;
    this.metrics.high *= 0.85;
    this.metrics.speaking = false;
    return this.metrics;
  }
}
