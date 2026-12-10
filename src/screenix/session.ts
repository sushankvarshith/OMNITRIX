import { useSyncExternalStore } from 'react';
import { request } from '../services/liveApi';

type Phase = 'Standby' | 'Requesting permissions' | 'Connecting' | 'Connected' | 'Reconnecting' | 'Error';
type Mode = 'Smart' | 'Continuous' | 'On demand';
type Line = { who: 'You' | 'SCREENIX'; text: string };
const initial = {
  phase: 'Standby' as Phase, message: '', model: '', started: 0, connected: false,
  source: '', mic: false, muted: false, quiet: false, paused: false, mode: 'Smart' as Mode,
  frameAt: 0, sentAt: 0, sent: 0, resolution: '', micAt: 0, speaking: false, analyzing: false,
  attempts: 0, latency: 0, lines: [] as Line[], voiceAt: 0,
};
type State = typeof initial;
type Credential = { token: string; model: string; apiVersion: string; expires: number };
const stopTracks = (stream?: MediaStream) => stream?.getTracks().forEach(track => track.stop());
const display = () => navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 2, max: 5 } }, audio: false });

class ScreenixSession {
  state = { ...initial };
  listeners = new Set<() => void>();
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.state;
  private patch(values: Partial<State>) {
    this.state = { ...this.state, ...values };
    this.listeners.forEach(fn => fn());
  }
  private epoch = 0;
  stream?: MediaStream;
  private microphone?: MediaStream;
  private video?: HTMLVideoElement;
  private socket?: WebSocket;
  private audio?: AudioContext;
  private recorder?: AudioWorkletNode;
  analyser?: AnalyserNode;
  micAnalyser?: AnalyserNode;
  micLevel = 0;
  private playback = new Set<AudioBufferSourceNode>();
  private nextAudio = 0;
  private suppress = false;
  private captureTimer = 0;
  private cleanups: (() => void)[] = [];
  private deadline = 0;
  private retryTimer = 0;
  private handshake = 0;
  private resume = '';
  private credential?: Credential;
  private canvas?: HTMLCanvasElement;
  private lastJpeg = '';
  private lastTime = -1;
  private lastSignature?: Uint8ClampedArray;
  private thumbnail?: HTMLCanvasElement;
  private turnStart = 0;
  private newLine = true;
  get socketState() { return ['Connecting', 'Open', 'Closing', 'Closed'][this.socket?.readyState ?? 3]; }
  get sampleRate() { return this.audio?.sampleRate; }
  private append(who: Line['who'], text: string) {
    if (!text) return;
    const lines = [...this.state.lines];
    if (!this.newLine && lines.at(-1)?.who === who) {
      lines[lines.length - 1] = { who, text: (lines.at(-1)!.text + text).slice(-12000) };
    } else lines.push({ who, text });
    this.newLine = false;
    this.patch({ lines: lines.slice(-100) });
  }
  clear = () => { this.patch({ lines: [] }); this.newLine = true; };
  private attach(stream: MediaStream) {
    const old = this.stream;
    this.stream = stream;
    this.video ||= document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = stream;
    const track = stream.getVideoTracks()[0];
    track.onended = () => { if (this.stream === stream) this.stop('Screen sharing ended.'); };
    stopTracks(old);
    this.lastJpeg = '';
    this.lastSignature = undefined;
    this.lastTime = -1;
    this.patch({ source: track.getSettings().displaySurface || track.label, frameAt: 0, resolution: '', paused: false });
    return this.video.play();
  }
  async changeSource() {
    const epoch = this.epoch;
    const stream = await display();
    if (epoch !== this.epoch) return stopTracks(stream);
    await this.attach(stream);
  }
  async start(enable: () => Promise<unknown>) {
    if (!['Standby', 'Error'].includes(this.state.phase)) return;
    const epoch = ++this.epoch;
    this.patch({ phase: 'Requesting permissions', message: '' });
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getDisplayMedia) throw new Error('Screen sharing requires a supported desktop browser on HTTPS or localhost.');
      this.audio = new AudioContext({ sampleRate: 16000 });
      const unlocked = this.audio.resume();
      void unlocked.catch(() => {});
      const shared = await display(); // Must happen inside the Activate gesture.
      if (epoch !== this.epoch) return stopTracks(shared);
      await this.attach(shared);
      if (epoch !== this.epoch) return;
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (epoch !== this.epoch) return stopTracks(mic);
      this.microphone = mic;
      mic.getAudioTracks()[0].onended = () => this.stop('Microphone disconnected.');
      const audio = this.audio!;
      await unlocked;
      await audio.audioWorklet.addModule('/screenix-mic.js');
      if (epoch !== this.epoch) return;
      const node = new AudioWorkletNode(audio, 'screenix-microphone');
      this.recorder = node;
      this.micAnalyser = audio.createAnalyser();
      audio.createMediaStreamSource(mic).connect(this.micAnalyser).connect(node);
      node.connect(audio.destination); // Worklet writes no output (no mic loopback).
      this.analyser = audio.createAnalyser();
      this.analyser.connect(audio.destination);
      node.port.onmessage = ({ data }: MessageEvent<{ pcm: Int16Array; at: number }>) => {
        if (epoch !== this.epoch || this.state.muted || audio.currentTime - data.at > .4) return;
        const pcm = data.pcm;
        this.micLevel = Math.sqrt(pcm.reduce((sum, x) => sum + (x / 32768) ** 2, 0) / pcm.length);
        if (!this.state.connected) return;
        const now = Date.now();
        if (this.micLevel > .025) {
          if (now - this.state.voiceAt > 600) {
            this.turnStart = now;
            if (!this.frame(true)) this.tellUnavailable();
          }
          this.patch({ voiceAt: now, micAt: now });
        } else if (now - this.state.micAt > 1000) this.patch({ micAt: now });
        this.send({ audio: { data: btoa(String.fromCharCode(...new Uint8Array(pcm.buffer))), mimeType: 'audio/pcm;rate=16000' } });
      };
      this.patch({ mic: true, phase: 'Connecting' });
      await enable();
      if (epoch !== this.epoch) return;
      this.captureTimer = window.setInterval(() => this.frame(false), 1050);
      const refresh = () => { if (!document.hidden) this.frame(this.state.mode !== 'On demand'); };
      document.addEventListener('visibilitychange', refresh);
      this.cleanups.push(() => document.removeEventListener('visibilitychange', refresh));
      await this.connect(epoch);
    } catch (e) {
      if (epoch === this.epoch) this.stop(e instanceof Error ? e.message : 'Activation failed.', true);
    }
  }
  private async connect(epoch: number) {
    const c = this.credential || await request<Credential>('/screenix/session', 'POST', {});
    if (epoch !== this.epoch) return;
    this.credential = c;
    if (!this.deadline) this.deadline = window.setTimeout(() => this.stop('Session limit reached. Activate again to continue.'), c.expires - Date.now());
    this.patch({ model: c.model });
    const socket = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${c.apiVersion}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(c.token)}`);
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    this.handshake = window.setTimeout(() => socket.close(4000, 'Setup timeout'), 18000);
    socket.onopen = () => socket.send(JSON.stringify({ setup: { model: `models/${c.model}`, sessionResumption: this.resume ? { handle: this.resume } : {} } }));
    socket.onmessage = event => {
      if (epoch !== this.epoch || this.socket !== socket) return;
      try {
        const m = JSON.parse(typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data));
        if (m.setupComplete) {
          clearTimeout(this.handshake);
          this.patch({ phase: 'Connected', connected: true, started: this.state.started || Date.now(), message: '' });
          this.frame(false);
        }
        if (m.sessionResumptionUpdate) this.resume = m.sessionResumptionUpdate.resumable ? m.sessionResumptionUpdate.newHandle || '' : '';
        const turn = m.serverContent;
        if (turn?.interrupted) { this.flush(); this.suppress = false; this.newLine = true; }
        if (turn?.inputTranscription?.text) {
          this.append('You', turn.inputTranscription.text);
          this.patch({ analyzing: true });
        }
        if (turn?.outputTranscription?.text) this.append('SCREENIX', turn.outputTranscription.text);
        for (const part of turn?.modelTurn?.parts || []) {
          if (part.inlineData?.mimeType?.startsWith('audio/pcm') && !this.suppress && !this.state.quiet) this.play(part.inlineData.data, part.inlineData.mimeType);
        }
        if (turn?.turnComplete) { this.suppress = false; this.newLine = true; this.patch({ analyzing: false }); }
        if (m.goAway && this.resume) socket.close(4001, 'Resume requested');
      } catch { this.stop('Invalid Live media response.', true); }
    };
    socket.onclose = event => {
      if (epoch !== this.epoch) return;
      clearTimeout(this.handshake);
      this.flush();
      this.patch({ connected: false, analyzing: false });
      if (this.state.attempts < 3 && [1000, 1001, 1006, 1011, 1012, 4000, 4001].includes(event.code) && !/quota|limit|auth|permission|model/i.test(event.reason)) {
        if (!this.resume) this.credential = undefined;
        this.patch({ attempts: this.state.attempts + 1, phase: 'Reconnecting', message: this.resume ? 'Restoring conversation…' : 'Starting a fresh connection; earlier model context may be lost.' });
        this.retryTimer = window.setTimeout(() => void this.connect(epoch).catch(e => { if (this.epoch === epoch) this.stop(e instanceof Error ? e.message : 'Could not reconnect.', true); }), 1000 * 2 ** (this.state.attempts - 1));
      } else this.stop(/quota|resource.exhausted|limit/i.test(event.reason) ? 'Gemini Live quota exhausted.' : `Live connection closed (${event.code}). Check model access, network and quota.`, true);
    };
  }
  private send(input: object) {
    if (this.socket?.readyState !== WebSocket.OPEN || !this.state.connected || this.socket.bufferedAmount > 192000) return false;
    this.socket.send(JSON.stringify({ realtimeInput: input }));
    return true;
  }
  private tellUnavailable() {
    if (!this.state.connected || this.socket?.readyState !== WebSocket.OPEN || this.socket.bufferedAmount > 192000) return;
    this.socket.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: 'No current screen frame is available. Do not describe the current display until a new frame arrives.' }] }], turnComplete: false } }));
  }
  private frame(force: boolean) {
    const video = this.video;
    if (!video || !this.state.connected || this.state.paused || video.readyState < 2 || this.stream?.getVideoTracks()[0]?.muted) return false;
    const now = Date.now();
    if (video.currentTime !== this.lastTime) {
      this.lastTime = video.currentTime;
      this.patch({ frameAt: now, resolution: `${video.videoWidth} × ${video.videoHeight}` });
    }
    if (!this.state.frameAt || now - this.state.frameAt > 3500) return false;
    if (now - this.state.sentAt < 1000) return true;
    if (!force && this.state.mode === 'On demand') return false;
    if (!force && this.state.mode === 'Smart') {
      const thumb = this.thumbnail ||= document.createElement('canvas');
      if (thumb.width !== 96) { thumb.width = 96; thumb.height = 64; }
      const ctx = thumb.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(video, 0, 0, 96, 64);
      const pixels = ctx.getImageData(0, 0, 96, 64).data;
      if (this.lastSignature && this.state.sentAt && now - this.state.sentAt < 12000) {
        let changed = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (Math.abs(pixels[i] - this.lastSignature[i]) + Math.abs(pixels[i+1] - this.lastSignature[i+1]) + Math.abs(pixels[i+2] - this.lastSignature[i+2]) > 45) changed++;
        }
        if (changed < 10) return true;
      }
      this.lastSignature = pixels;
    }
    const canvas = this.canvas ||= document.createElement('canvas');
    const ratio = Math.min(1, 1600 / video.videoWidth, 1000 / video.videoHeight);
    canvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
    canvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL('image/jpeg', .72).split(',')[1];
    if (!force && this.state.mode === 'Smart' && jpeg === this.lastJpeg) return true;
    if (!this.send({ video: { mimeType: 'image/jpeg', data: jpeg } })) return false;
    this.lastJpeg = jpeg;
    this.patch({ sentAt: now, sent: this.state.sent + 1 });
    return true;
  }
  ask(text: string) {
    if (!text.trim()) return;
    const fresh = this.frame(true);
    if (!this.send({ text: `${fresh ? '' : 'No fresh visual frame is available. Do not describe the current screen. '}${text.trim()}` })) throw new Error('Live connection is not ready.');
    this.newLine = true;
    this.append('You', text.trim());
    this.turnStart = Date.now();
    this.patch({ analyzing: true });
  }
  private play(data: string, mime: string) {
    const audio = this.audio!;
    if (this.nextAudio - audio.currentTime > 8) { this.flush(); }
    const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
    const samples = new Int16Array(bytes.buffer);
    const buffer = audio.createBuffer(1, samples.length, Number(/rate=(\d+)/.exec(mime)?.[1] || 24000));
    buffer.getChannelData(0).set(Float32Array.from(samples, s => s / 32768));
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser!);
    const start = Math.max(audio.currentTime, this.nextAudio);
    this.nextAudio = start + buffer.duration;
    this.playback.add(source);
    source.onended = () => { source.disconnect(); this.playback.delete(source); if (!this.playback.size) this.patch({ speaking: false }); };
    source.start(start);
    this.patch({ speaking: true, analyzing: false, latency: this.turnStart ? Date.now() - this.turnStart : this.state.latency });
    this.turnStart = 0;
  }
  private flush() {
    for (const source of this.playback) { source.onended = null; source.stop(); source.disconnect(); }
    this.playback.clear(); this.nextAudio = 0; this.patch({ speaking: false });
  }
  interrupt() { this.suppress = true; this.flush(); }
  mute() {
    const muted = !this.state.muted;
    this.microphone?.getTracks().forEach(t => { t.enabled = !muted; });
    if (muted) this.send({ audioStreamEnd: true });
    this.patch({ muted });
  }
  speaker() { this.flush(); this.patch({ quiet: !this.state.quiet }); }
  pause() {
    const paused = !this.state.paused;
    this.stream?.getTracks().forEach(t => { t.enabled = !paused; });
    this.patch({ paused, frameAt: 0 });
    this.lastJpeg = '';
    if (paused) this.tellUnavailable();
  }
  mode(mode: Mode) { this.patch({ mode }); }
  stop(message = '', error = false) {
    ++this.epoch;
    clearTimeout(this.deadline); this.deadline = 0;
    clearTimeout(this.handshake); clearTimeout(this.retryTimer); clearInterval(this.captureTimer);
    this.cleanups.splice(0).forEach(fn => fn());
    if (this.socket) { this.socket.onmessage = this.socket.onclose = this.socket.onopen = null; this.socket.close(); }
    this.socket = undefined;
    this.flush();
    this.recorder?.port.close(); this.recorder?.disconnect(); this.recorder = undefined;
    stopTracks(this.stream); stopTracks(this.microphone);
    if (this.video) this.video.srcObject = null;
    this.stream = this.microphone = undefined;
    void this.audio?.close().catch(() => {}); this.audio = undefined; this.analyser = this.micAnalyser = undefined;
    this.thumbnail = this.canvas = this.video = undefined; this.lastSignature = undefined;
    this.resume = this.lastJpeg = ''; this.credential = undefined; this.suppress = false; this.newLine = true; this.turnStart = 0;
    this.patch({ ...initial, lines: this.state.lines, phase: error ? 'Error' : 'Standby', message });
  }
}

export const screenix = new ScreenixSession();
export const useScreenix = () => useSyncExternalStore(screenix.subscribe, screenix.snapshot);
