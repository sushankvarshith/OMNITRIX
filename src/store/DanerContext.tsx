import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Zap } from 'lucide-react';
import { useAgentLifecycle } from './AgentLifecycle';
import { useOmnitrixOS } from './useOmnitrixOS';
import { useAuth } from '../auth/AuthGate';
import { omnitrixApi } from '../services/omnitrixApi';
import { useOmniToast } from '../components/ui/OmniKit';
import { soundEngine } from '../utils/soundEngine';
import {
  DanerAudioAnalyzer,
  type DanerAudioMetrics,
  DANER_VOICE_CONFIG,
  isVerifiedMaleVoice,
  selectStrictMaleVoice,
} from '../utils/danerAudio';
import type { DanerVisualState } from '../components/3d/DanerCore3D';
import type { ApprovalPayload, OsTask, TaskStep } from '../types/os';

export type DanerAutomationState =
  | 'DEACTIVATED'
  | 'ACTIVATING'
  | 'STANDBY'
  | 'LISTENING'
  | 'UNDERSTANDING'
  | 'PLANNING'
  | 'EXECUTING'
  | 'SPEAKING'
  | 'AWAITING_APPROVAL'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'ERROR';

export interface DanerHistoryItem {
  id: string;
  command: string;
  reply: string;
  timestamp: string;
  state: DanerAutomationState;
  toolsUsed?: string[];
  summary?: string;
  error?: string;
}

export interface DanerGmailStatus {
  connected: boolean;
  mode: string;
  address: string;
  oauth_client_available: boolean;
}

interface DanerContextValue {
  isDanerActive: boolean;
  automationState: DanerAutomationState;
  visualState: DanerVisualState;
  executionStageLabel: string;
  backendConnected: boolean | null;
  isSpeaking: boolean;
  audioMetricsRef: React.MutableRefObject<DanerAudioMetrics>;
  runningCount: number;
  selectedDeviceId: string;
  setSelectedDeviceId: (id: string) => void;
  commandInput: string;
  setCommandInput: (val: string) => void;
  attachedFileName: string | null;
  setAttachedFileName: (name: string | null) => void;
  micOn: boolean;
  isListening: boolean;
  bgVoiceActive: boolean;
  liveTranscript: string;
  voiceLanguage: 'auto' | 'en-IN' | 'te-IN';
  setVoiceLanguage: (language: 'auto' | 'en-IN' | 'te-IN') => void;
  toggleMicrophone: () => void;
  activateDaner: () => Promise<void>;
  deactivateDaner: () => Promise<void>;
  stopSpeaking: () => void;
  availableVoices: SpeechSynthesisVoice[];
  selectedVoiceUri: string;
  setSelectedVoiceUri: (uri: string) => void;
  activeVoiceLabel: string;
  commandHistory: DanerHistoryItem[];
  activeReply: string;
  errorMessage: string | null;
  activeTaskId: string | null;
  steps: TaskStep[];
  requiredPerms: string[];
  selectedTools: string[];
  approvalModalOpen: boolean;
  setApprovalModalOpen: (open: boolean) => void;
  approvalPayload: ApprovalPayload | null;
  gmailStatus: DanerGmailStatus | null;
  refreshGmailStatus: () => Promise<void>;
  connectGmailAppPassword: (address: string, appPassword: string) => Promise<void>;
  connectGmailOAuth: () => Promise<void>;
  submitCommand: (rawCmd: string) => Promise<void>;
  handleStopExecution: () => void;
  approvePendingTask: () => void;
  rejectPendingTask: () => void;
  editPendingPlan: () => void;
}

const DanerContext = createContext<DanerContextValue | null>(null);

function inferExecutionStage(cmd: string): string {
  const low = cmd.toLowerCase();
  if (/(email|gmail|inbox|mail)/.test(low)) return 'Reading your emails...';
  if (/(search|find|paper|arxiv|google|youtube)/.test(low)) return 'Searching the web...';
  if (/(report|word|ppt|excel|pdf|document)/.test(low)) return 'Preparing your report...';
  if (/(battery|cpu|gpu|ram|system)/.test(low)) return 'Inspecting system telemetry...';
  if (/(folder|file|zip|desktop|documents)/.test(low)) return 'Managing local files...';
  return 'Executing requested action...';
}

function formatForSpeech(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechIntoChunks(text: string, maxLength = 220): string[] {
  const sentences = text.match(/[^.!?]+[.!?]*/g) ?? [text];
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    const part = sentence.trim();
    if (!part) continue;
    if (part.length > maxLength) {
      if (current) chunks.push(current);
      current = '';
      for (let i = 0; i < part.length; i += maxLength) {
        chunks.push(part.slice(i, i + maxLength));
      }
      continue;
    }
    if (current && `${current} ${part}`.length > maxLength) {
      chunks.push(current);
      current = part;
    } else {
      current = current ? `${current} ${part}` : part;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function isEchoTranscript(transcript: string, lastSpoken: string, lastSpokenAt: number): boolean {
  if (!lastSpoken || Date.now() - lastSpokenAt > 15000) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const t = norm(transcript);
  const s = norm(lastSpoken);
  if (!t || !s) return false;
  if (s.includes(t) && t.split(/\s+/).length <= 6) return true;
  const tWords = new Set(t.split(/\s+/));
  const sWords = new Set(s.split(/\s+/));
  let overlap = 0;
  tWords.forEach((w) => {
    if (sWords.has(w)) overlap += 1;
  });
  return overlap / Math.max(1, tWords.size) >= 0.55;
}

export const DanerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { agents, activateBuiltin, setStatus } = useAgentLifecycle();
  const { route, navigate, devices, executionMode, addTask, updateTask, logAudit, recordMeasuredUsage } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const danerAgent = agents.find((a) => a.builtinKey === 'daner');
  const [currentPath, setCurrentPath] = useState(() => (typeof window !== 'undefined' ? window.location.pathname : '/'));
  const [manualOffline, setManualOffline] = useState(false);
  const isDanerActive = !manualOffline && danerAgent?.status === 'ACTIVE';

  const [automationState, setAutomationState] = useState<DanerAutomationState>(isDanerActive ? 'ACTIVATING' : 'DEACTIVATED');
  const [executionStageLabel, setExecutionStageLabel] = useState('Executing requested action...');
  const [backendConnected, setBackendConnected] = useState<boolean | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [runningCount, setRunningCount] = useState(0);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(devices[0]?.id ?? 'dev-cloud-core');
  const [commandInput, setCommandInput] = useState('');
  const [attachedFileName, setAttachedFileName] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [voiceLanguage, setVoiceLanguage] = useState<'auto' | 'en-IN' | 'te-IN'>('auto');
  const [isListening, setIsListening] = useState(false);
  const [bgVoiceActive, setBgVoiceActive] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [commandHistory, setCommandHistory] = useState<DanerHistoryItem[]>([]);
  const [activeReply, setActiveReply] = useState<string>('Hello boss, how can I help you now?');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [steps, setSteps] = useState<TaskStep[]>([]);
  const [requiredPerms, setRequiredPerms] = useState<string[]>([]);
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [approvalPayload, setApprovalPayload] = useState<ApprovalPayload | null>(null);
  const [gmailStatus, setGmailStatus] = useState<DanerGmailStatus | null>(null);

  const recognitionRef = useRef<{ stop: () => void; abort?: () => void } | null>(null);
  const speechFlushTimerRef = useRef<number | null>(null);
  const consumedResultCountRef = useRef(0);
  const lastResultsLenRef = useRef(0);
  const pendingSpeechRef = useRef('');
  const finalSpeechRef = useRef('');
  const interimSpeechRef = useRef('');
  const speechResultOffsetRef = useRef(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const isSpeakingRef = useRef(false);
  const micOnRef = useRef(micOn);
  const activeRef = useRef(isDanerActive);
  const runningCountRef = useRef(0);
  const greetedRef = useRef(false);
  const lastGreetAtRef = useRef(0);
  const lastSpokenRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const selectedVoiceUriRef = useRef(selectedVoiceUri);
  const lastBgSeqRef = useRef(0);
  const recFailCountRef = useRef(0);
  const noResultEndCountRef = useRef(0);
  const recGotResultRef = useRef(false);
  const recStartedAtRef = useRef(0);
  const useNativeFallbackRef = useRef(false);
  const autoActivatedRef = useRef(false);
  const activatingLockRef = useRef(false);
  const pendingGreetingRef = useRef(false);
  const currentPathRef = useRef(currentPath);
  const requestSeqRef = useRef(0);
  const abortCtrlRef = useRef<AbortController | null>(null);
  const lastSubmittedRef = useRef<{ cmd: string; at: number }>({ cmd: '', at: 0 });
  const audioAnalyzerRef = useRef<DanerAudioAnalyzer>(new DanerAudioAnalyzer());
  const audioMetricsRef = useRef<DanerAudioMetrics>(audioAnalyzerRef.current.metrics);
  const submitCommandRef = useRef<(cmd: string) => void>(() => {});
  const speakReplyRef = useRef<(text: string, opts?: { isGreeting?: boolean }) => void>(() => {});
  const startListeningRef = useRef<() => void>(() => {});
  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? devices[0];
  const gmailUserId = user?.id || 'default';

  useEffect(() => {
    setCurrentPath(route);
    currentPathRef.current = route;
  }, [route]);

  useEffect(() => {
    const onNav = () => {
      setCurrentPath(window.location.pathname);
      currentPathRef.current = window.location.pathname;
    };
    const onDialActivate = () => {
      setManualOffline(false);
      greetedRef.current = false;
      setAutomationState('ACTIVATING');
    };
    window.addEventListener('popstate', onNav);
    window.addEventListener('omnitrix-navigate', onNav as EventListener);
    window.addEventListener('daner-dial-activate', onDialActivate as EventListener);
    return () => {
      window.removeEventListener('popstate', onNav);
      window.removeEventListener('omnitrix-navigate', onNav as EventListener);
      window.removeEventListener('daner-dial-activate', onDialActivate as EventListener);
    };
  }, []);

  // Keep local state in sync when agent is paused externally (e.g. from My Agents or Deactivate)
  useEffect(() => {
    if (danerAgent && danerAgent.status !== 'ACTIVE') {
      autoActivatedRef.current = false;
      setAutomationState('DEACTIVATED');
    }
  }, [danerAgent]);

  // Real-time 60 FPS Web Audio amplitude sampling into mutable ref (zero React re-renders)
  useEffect(() => {
    if (!isDanerActive) {
      audioAnalyzerRef.current.stopMic();
      return;
    }
    let rafId = 0;
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) return;
      const mode = isSpeakingRef.current ? 'tts' : isListening ? 'mic' : 'idle';
      audioAnalyzerRef.current.sample(mode);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isDanerActive, isListening]);

  useEffect(() => {
    micOnRef.current = micOn;
  }, [micOn]);

  useEffect(() => {
    activeRef.current = isDanerActive;
  }, [isDanerActive]);

  useEffect(() => {
    selectedVoiceUriRef.current = selectedVoiceUri;
  }, [selectedVoiceUri]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      const maleVoices = window.speechSynthesis
        .getVoices()
       .filter((v) => /^en([-_]|$)/i.test(v.lang) && isVerifiedMaleVoice(v));
      setAvailableVoices(maleVoices);
      if (maleVoices.length) {
        setSelectedVoiceUri((prev) => {
          if (prev && maleVoices.some((v) => v.voiceURI === prev)) return prev;
          return selectStrictMaleVoice(maleVoices)?.voiceURI ?? maleVoices[0].voiceURI;
        });
      }
    };
    syncVoices();
    window.speechSynthesis.onvoiceschanged = syncVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const refreshGmailStatus = useCallback(async () => {
    try {
      const st = await omnitrixApi.getDanerGmailStatus(gmailUserId);
      setGmailStatus(st);
    } catch {
      // ignore if backend starting
    }
  }, [gmailUserId]);

  const clearPendingSpeech = useCallback(() => {
    if (speechFlushTimerRef.current !== null) {
      window.clearTimeout(speechFlushTimerRef.current);
      speechFlushTimerRef.current = null;
    }
    pendingSpeechRef.current = '';
    finalSpeechRef.current = '';
    interimSpeechRef.current = '';
    speechResultOffsetRef.current = 0;
    setLiveTranscript('');
  }, []);

  const stopBrowserMic = useCallback(() => {
    clearPendingSpeech();
    consumedResultCountRef.current = 0;
    lastResultsLenRef.current = 0;
    speechResultOffsetRef.current = 0;
    try {
      recognitionRef.current?.abort?.();
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
  }, [clearPendingSpeech]);

  const startListeningIfReady = useCallback(() => {
    if (!activeRef.current || !micOnRef.current || isSpeakingRef.current || recognitionRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (useNativeFallbackRef.current) {
      void omnitrixApi.startDanerBgVoice(lastSpokenRef.current.text).then((r) => {
        setBgVoiceActive(Boolean(r.running));
        if (runningCountRef.current === 0 && r.running) setAutomationState('LISTENING');
      }).catch(() => {});
      return;
    }
    // Wait at least 700ms after DANER stopped speaking so speaker echo does not trigger mic
    if (Date.now() - lastSpokenRef.current.at < 700) {
      window.setTimeout(() => startListeningRef.current(), 700);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (ev: {
          resultIndex?: number;
          results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
        }) => void;
        onerror: (ev?: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (ev: {
          resultIndex?: number;
          results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
        }) => void;
        onerror: (ev?: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      // Browser lacks SpeechRecognition; use native Python background mic directly
      void omnitrixApi.startDanerBgVoice(lastSpokenRef.current.text).then((r) => {
        setBgVoiceActive(Boolean(r.running));
      }).catch(() => {});
      return;
    }

    const flushPendingSpeech = () => {
      if (speechFlushTimerRef.current !== null) {
        window.clearTimeout(speechFlushTimerRef.current);
        speechFlushTimerRef.current = null;
      }
       const fullText = `${finalSpeechRef.current} ${interimSpeechRef.current}`
         .replace(/\s+/g, ' ')
         .trim();
       consumedResultCountRef.current = lastResultsLenRef.current;
       speechResultOffsetRef.current = lastResultsLenRef.current;
       pendingSpeechRef.current = '';
       finalSpeechRef.current = '';
       interimSpeechRef.current = '';
       setLiveTranscript('');
      if (!fullText) return;
      if (isSpeakingRef.current || isEchoTranscript(fullText, lastSpokenRef.current.text, lastSpokenRef.current.at)) {
        return;
      }
      submitCommandRef.current(fullText);
    };

    const rec = new SpeechCtor();
     // DANER responses and recognition are English-only. This avoids the
     // browser/device locale silently switching the assistant to Telugu.
     rec.lang = 'en-IN';
    rec.continuous = true;
    rec.interimResults = true;
       consumedResultCountRef.current = 0;
       lastResultsLenRef.current = 0;
       speechResultOffsetRef.current = 0;
    recGotResultRef.current = false;

    rec.onresult = (ev) => {
      recFailCountRef.current = 0;
      noResultEndCountRef.current = 0;
      recGotResultRef.current = true;
      const total = ev.results?.length ?? 0;
      lastResultsLenRef.current = total;
      if (total < speechResultOffsetRef.current) speechResultOffsetRef.current = 0;
      const startIdx = Math.min(speechResultOffsetRef.current, total);
       // The browser keeps a mutable result list. Rebuilding final and
       // interim text avoids losing the first half of a command when Chrome
       // revises interim results or restarts recognition.
       const finalParts: string[] = [];
       const interimParts: string[] = [];
       let allFinal = true;
        for (let i = startIdx; i < total; i++) {
         const res = ev.results[i];
         const seg = res?.[0]?.transcript?.trim();
         if (seg) {
           if (res?.isFinal) finalParts.push(seg);
           else interimParts.push(seg);
         }
         if (!res?.isFinal) allFinal = false;
       }
       finalSpeechRef.current = finalParts.join(' ').replace(/\s+/g, ' ').trim();
       interimSpeechRef.current = interimParts.join(' ').replace(/\s+/g, ' ').trim();
       const combined = `${finalSpeechRef.current} ${interimSpeechRef.current}`
         .replace(/\s+/g, ' ')
         .trim();
      if (!combined) return;
      if (isSpeakingRef.current || isEchoTranscript(combined, lastSpokenRef.current.text, lastSpokenRef.current.at)) {
        if (allFinal) {
          consumedResultCountRef.current = total;
          clearPendingSpeech();
        }
        return;
      }

      pendingSpeechRef.current = combined;
      setLiveTranscript(combined);
      if (speechFlushTimerRef.current !== null) {
        window.clearTimeout(speechFlushTimerRef.current);
      }
      // Hold slightly longer if the sentence ends mid-clause on a connector/verb
      const incompleteEnding = /\b(?:and|then|to|for|on|in|with|about|play|open|search|find|send|create|write|from|at|the|a|an|my)$/i.test(combined);
       const waitMs = incompleteEnding ? 1900 : 1450;
      speechFlushTimerRef.current = window.setTimeout(flushPendingSpeech, waitMs);
    };
    rec.onerror = (ev) => {
      const errCode = ev?.error || '';
      recognitionRef.current = null;
      setIsListening(false);
      const fatalSpeechErr =
        errCode === 'network' ||
        errCode === 'audio-capture' ||
        errCode === 'service-not-allowed' ||
        errCode === 'language-not-supported';
      const quickErr = errCode !== 'no-speech' && Date.now() - recStartedAtRef.current < 1400;
      if (quickErr) recFailCountRef.current += 1;

      if (fatalSpeechErr || recFailCountRef.current >= 2 || errCode === 'not-allowed') {
        useNativeFallbackRef.current = true;
        void omnitrixApi
          .startDanerBgVoice(lastSpokenRef.current.text)
          .then((r) => {
            if (r.running) {
              setBgVoiceActive(true);
              if (runningCountRef.current === 0) setAutomationState('LISTENING');
            } else if (errCode === 'not-allowed') {
              setMicOn(false);
              micOnRef.current = false;
              setAutomationState('STANDBY');
              pushToast('Microphone access denied. Allow mic access or type below.', 'amber');
            }
          })
          .catch(() => {
            if (errCode === 'not-allowed') {
              setMicOn(false);
              micOnRef.current = false;
              setAutomationState('STANDBY');
              pushToast('Microphone permission denied. Allow mic access or type below.', 'amber');
            }
          });
      }
    };
    rec.onend = () => {
      if (pendingSpeechRef.current.trim()) {
        flushPendingSpeech();
      }
      consumedResultCountRef.current = 0;
      lastResultsLenRef.current = 0;
      recognitionRef.current = null;
      setIsListening(false);

      const quickEmptyExit = !recGotResultRef.current && Date.now() - recStartedAtRef.current < 1500;
      if (quickEmptyExit) {
        noResultEndCountRef.current += 1;
      } else {
        noResultEndCountRef.current = 0;
      }

      if (
        noResultEndCountRef.current >= 2 &&
        activeRef.current &&
        micOnRef.current &&
        !useNativeFallbackRef.current
      ) {
        useNativeFallbackRef.current = true;
        void omnitrixApi
          .startDanerBgVoice(lastSpokenRef.current.text)
          .then((r) => {
            if (r.running) {
              setBgVoiceActive(true);
              if (runningCountRef.current === 0) setAutomationState('LISTENING');
            }
          })
          .catch(() => {});
        return;
      }

      if (
        activeRef.current &&
        micOnRef.current &&
        !isSpeakingRef.current &&
        !useNativeFallbackRef.current &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        window.setTimeout(() => startListeningRef.current(), 250);
      } else if (runningCountRef.current === 0 && !useNativeFallbackRef.current) {
        setAutomationState((s) => (s === 'LISTENING' ? 'STANDBY' : s));
      }
    };

    try {
      recognitionRef.current = rec;
      recStartedAtRef.current = Date.now();
      setIsListening(true);
      if (runningCountRef.current === 0) setAutomationState('LISTENING');
      rec.start();
      // Delay Web Audio analyzer capture slightly so it does not contend with initial SpeechRecognition mic lock
      window.setTimeout(() => {
        if (activeRef.current && micOnRef.current && !isSpeakingRef.current) {
          void audioAnalyzerRef.current.startMic();
        }
      }, 280);
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
    }
  }, [clearPendingSpeech, pushToast]);

  const stopSpeaking = useCallback(() => {
    pendingGreetingRef.current = false;
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    if (isSpeakingRef.current) {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      lastSpokenRef.current.at = Date.now();
      if (activeRef.current && micOnRef.current && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        window.setTimeout(() => startListeningRef.current(), 350);
      } else if (runningCountRef.current === 0) {
        setAutomationState(activeRef.current ? 'STANDBY' : 'DEACTIVATED');
      }
    }
  }, []);

  const speakReply = useCallback((text: string, opts?: { isGreeting?: boolean }) => {
    if (!activeRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const clean = formatForSpeech(text);
    if (!clean) return;

    const voices = window.speechSynthesis.getVoices();
    const maleVoice = selectStrictMaleVoice(voices, selectedVoiceUriRef.current);
    // Speaking the complete response is more important than requiring one
    // specific installed voice. Prefer a verified male voice, then use the
    // browser's English voice rather than silently dropping the reply.
    const englishVoice = maleVoice ?? voices.find((voice) => /^en([-_]|$)/i.test(voice.lang));
    if (!englishVoice) {
      if (activeRef.current && micOnRef.current && document.visibilityState === 'visible') {
        window.setTimeout(() => startListeningRef.current(), 250);
      }
      return;
    }

    try {
      window.speechSynthesis.cancel();
      stopBrowserMic();
      isSpeakingRef.current = true;
      setIsSpeaking(true);
      setAutomationState('SPEAKING');
       lastSpokenRef.current = { text: clean, at: Date.now() };
       let done = false;
       let started = false;
       const chunks = splitSpeechIntoChunks(clean);
       let chunkIndex = 0;
       // Do not cut off normal long answers. The old 12-second ceiling
       // cancelled DANER while it was still speaking; keep a generous
       // watchdog only for a browser TTS implementation that gets stuck.
       const maxWaitMs = Math.min(180000, Math.max(15000, clean.length * 120));
      const deadline = Date.now() + maxWaitMs;
      const finish = () => {
        if (done) return;
        done = true;
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        lastSpokenRef.current.at = Date.now();
        if (activeRef.current && runningCountRef.current === 0) {
          setAutomationState(micOnRef.current ? 'LISTENING' : 'STANDBY');
        }
        if (activeRef.current && micOnRef.current && document.visibilityState === 'visible') {
          window.setTimeout(() => startListeningRef.current(), 750);
        }
      };
       const checkSafety = () => {
         if (done) return;
         if (
           Date.now() < deadline &&
           (window.speechSynthesis.speaking ||
             window.speechSynthesis.pending ||
             !started ||
             chunkIndex < chunks.length)
         ) {
           window.setTimeout(checkSafety, 450);
           return;
         }
        if (window.speechSynthesis.speaking) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
        }
        finish();
      };
       const speakNextChunk = () => {
         if (done || chunkIndex >= chunks.length) {
           finish();
           return;
         }
         const utter = new SpeechSynthesisUtterance(chunks[chunkIndex++]);
         utteranceRef.current = utter;
         utter.voice = englishVoice;
         utter.lang = englishVoice.lang || DANER_VOICE_CONFIG.lang;
         utter.rate = DANER_VOICE_CONFIG.rate;
         utter.pitch = DANER_VOICE_CONFIG.pitch;
         utter.onstart = () => {
           started = true;
           pendingGreetingRef.current = false;
           audioAnalyzerRef.current.notifySpeechSyllable(0.8);
         };
         utter.onboundary = () => audioAnalyzerRef.current.notifySpeechSyllable(0.7);
         utter.onend = speakNextChunk;
         utter.onerror = () => {
           // A cancelled utterance is expected on barge-in. Other engine
           // errors are surfaced in text, and we still release the mic state.
           if (opts?.isGreeting && !started && !pendingGreetingRef.current) {
             pendingGreetingRef.current = true;
             const unlockSpeak = () => {
               if (!pendingGreetingRef.current || !activeRef.current || !micOnRef.current) return;
               pendingGreetingRef.current = false;
               speakReplyRef.current(clean);
             };
             window.addEventListener('pointerdown', unlockSpeak, { once: true });
             window.addEventListener('keydown', unlockSpeak, { once: true });
           }
           finish();
         };
         window.speechSynthesis.speak(utter);
       };
       speakNextChunk();
       window.speechSynthesis.resume?.();
       window.setTimeout(checkSafety, Math.min(8000, Math.max(3500, clean.length * 70)));
    } catch {
      isSpeakingRef.current = false;
      setIsSpeaking(false);
    }
  }, [stopBrowserMic, voiceLanguage]);

  useEffect(() => {
    speakReplyRef.current = speakReply;
  }, [speakReply]);

  useEffect(() => {
    startListeningRef.current = startListeningIfReady;
  }, [startListeningIfReady]);

  // Activate DANER globally (runs greeting STRICTLY ONCE per activation)
  useEffect(() => {
    if (!isDanerActive) {
      greetedRef.current = false;
      pendingGreetingRef.current = false;
      requestSeqRef.current += 1;
      abortCtrlRef.current?.abort();
      stopBrowserMic();
      audioAnalyzerRef.current.stopMic();
      window.speechSynthesis?.cancel();
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      setAutomationState('DEACTIVATED');
      setBgVoiceActive(false);
      void omnitrixApi.stopDanerBgVoice().catch(() => {});
      return;
    }

    let cancelled = false;
    const now = Date.now();
    const shouldSpeakGreeting = currentPath === '/daner';
    if (shouldSpeakGreeting && !greetedRef.current && now - lastGreetAtRef.current > 30000) {
      greetedRef.current = true;
      lastGreetAtRef.current = now;
      setAutomationState('ACTIVATING');
      setActiveReply('Hello boss, how can I help you now?');
      if (micOnRef.current) {
        void audioAnalyzerRef.current.startMic();
        if (document.visibilityState === 'visible') {
          speakReplyRef.current('Hello boss, how can I help you now?', { isGreeting: true });
        } else {
          void omnitrixApi.startDanerBgVoice('Hello boss, how can I help you now?').then((r) => {
            if (!cancelled) setBgVoiceActive(Boolean(r.running));
          }).catch(() => {});
        }
      } else {
        setAutomationState('STANDBY');
      }
    } else if (shouldSpeakGreeting && micOnRef.current && document.visibilityState === 'visible') {
      void audioAnalyzerRef.current.startMic();
      startListeningRef.current();
    }

    void omnitrixApi
      .ensureDanerRunning()
      .then(() => {
        if (cancelled) return;
        setBackendConnected(true);
        void refreshGmailStatus();
        if (useNativeFallbackRef.current && activeRef.current && micOnRef.current) {
          void omnitrixApi
            .startDanerBgVoice(lastSpokenRef.current.text)
            .then((r) => {
              if (!cancelled && r.running) {
                setBgVoiceActive(true);
                if (runningCountRef.current === 0) setAutomationState('LISTENING');
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBackendConnected(false);
          pushToast('Starting DANER backend... Check daner/.env if it stays offline.', 'amber');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentPath, isDanerActive, pushToast, refreshGmailStatus, stopBrowserMic]);

  // Cross-tab handoff: browser mic when tab is visible, Python OS mic when tab is in background!
  useEffect(() => {
    if (!isDanerActive || !micOn) {
      stopBrowserMic();
      setBgVoiceActive(false);
      void omnitrixApi.stopDanerBgVoice().catch(() => {});
      return;
    }

    const syncBgEvents = async () => {
      try {
        const res = await omnitrixApi.getDanerBgVoiceStatus(lastBgSeqRef.current);
        setLiveTranscript(res.current_command || '');
        if (res.events?.length) {
          lastBgSeqRef.current = res.events[res.events.length - 1].seq;
          const latest = res.events[res.events.length - 1];
          lastSpokenRef.current = { text: formatForSpeech(latest.reply), at: Date.now() };
          setActiveReply(latest.reply);
          setLiveTranscript('');
          setCommandHistory((prev) => [
            ...res.events
              .slice()
              .reverse()
              .map((ev) => ({
                id: `bg-${ev.seq}`,
                command: ev.command,
                reply: ev.reply,
                timestamp: ev.timestamp,
                state: 'COMPLETED' as DanerAutomationState,
              })),
            ...prev,
          ].slice(0, 40));
        }
      } catch {
        // ignore
      }
    };

    const bgPollTimer = bgVoiceActive ? window.setInterval(() => {
      void syncBgEvents();
    }, 450) : null;

    const handleVisibility = () => {
      if (!activeRef.current || !micOnRef.current) return;
      if (document.visibilityState === 'hidden') {
        stopBrowserMic();
        void omnitrixApi
          .startDanerBgVoice(lastSpokenRef.current.text)
          .then((r) => setBgVoiceActive(Boolean(r.running)))
          .catch(() => {});
      } else if (!useNativeFallbackRef.current) {
        setBgVoiceActive(false);
        void omnitrixApi.stopDanerBgVoice().catch(() => {});
        void syncBgEvents();
        window.setTimeout(() => startListeningRef.current(), 300);
      } else {
        void syncBgEvents();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    let initTimer: number | null = null;
    if (document.visibilityState === 'hidden') {
      handleVisibility();
    } else if (!bgVoiceActive) {
      initTimer = window.setTimeout(() => startListeningRef.current(), 300);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (initTimer !== null) window.clearTimeout(initTimer);
      if (bgPollTimer !== null) window.clearInterval(bgPollTimer);
    };
  }, [bgVoiceActive, isDanerActive, micOn, stopBrowserMic, voiceLanguage]);

  const toggleMicrophone = useCallback(() => {
    if (!activeRef.current) return;
    if (micOn) {
      setMicOn(false);
      micOnRef.current = false;
      window.speechSynthesis?.cancel();
      isSpeakingRef.current = false;
      setIsSpeaking(false);
      stopBrowserMic();
      audioAnalyzerRef.current.stopMic();
      setBgVoiceActive(false);
      void omnitrixApi.stopDanerBgVoice().catch(() => {});
      if (runningCountRef.current === 0) setAutomationState('STANDBY');
      return;
    }
    recFailCountRef.current = 0;
    noResultEndCountRef.current = 0;
    useNativeFallbackRef.current = false;
    setMicOn(true);
    micOnRef.current = true;
    if (document.visibilityState === 'hidden') {
      void omnitrixApi.startDanerBgVoice(lastSpokenRef.current.text).then((r) => setBgVoiceActive(Boolean(r.running))).catch(() => {});
    } else {
      startListeningRef.current();
    }
  }, [micOn, stopBrowserMic]);

  const activateDaner = useCallback(async () => {
    if (activatingLockRef.current) return;
    activatingLockRef.current = true;
    setManualOffline(false);
    autoActivatedRef.current = true;
    greetedRef.current = false;
    setAutomationState('ACTIVATING');
    setErrorMessage(null);
    try {
      await activateBuiltin('daner');
      await omnitrixApi.ensureDanerRunning();
      setBackendConnected(true);
      await refreshGmailStatus();
    } catch (err: unknown) {
      setBackendConnected(false);
      const msg = err instanceof Error ? err.message : 'Unable to activate DANER.';
      setErrorMessage(msg);
      setAutomationState('ERROR');
    } finally {
      activatingLockRef.current = false;
    }
  }, [activateBuiltin, refreshGmailStatus]);

  const deactivateDaner = useCallback(async () => {
    requestSeqRef.current += 1;
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;
    if (activeTaskId) {
      void omnitrixApi.cancelDanerTask(activeTaskId).catch(() => {});
    }
    setManualOffline(true);
    autoActivatedRef.current = false;
    greetedRef.current = false;
    pendingGreetingRef.current = false;
    runningCountRef.current = 0;
    setRunningCount(0);
    window.speechSynthesis?.cancel();
    isSpeakingRef.current = false;
    setIsSpeaking(false);
    stopBrowserMic();
    audioAnalyzerRef.current.stopMic();
    setBgVoiceActive(false);
    setAutomationState('DEACTIVATED');
    void omnitrixApi.stopDanerBgVoice().catch(() => {});
    if (danerAgent && danerAgent.status === 'ACTIVE') {
      try {
        await setStatus(danerAgent, false);
      } catch {
        // local deactivated state still holds
      }
    }
  }, [activeTaskId, danerAgent, setStatus, stopBrowserMic]);

  const connectGmailAppPassword = useCallback(async (address: string, appPassword: string) => {
    const res = await omnitrixApi.configureDanerGmail(address, appPassword, gmailUserId);
    await refreshGmailStatus();
    const msg = res.message || `Connected Gmail (${address}).`;
    setActiveReply(msg);
    pushToast(msg, 'green');
    speakReplyRef.current('Your Gmail is now connected, boss. Want me to read your latest emails?');
  }, [gmailUserId, pushToast, refreshGmailStatus]);

  const connectGmailOAuth = useCallback(async () => {
    const res = await omnitrixApi.oauthDanerGmail(gmailUserId);
    await refreshGmailStatus();
    const msg = res.message || 'Gmail connected via Google OAuth2!';
    setActiveReply(msg);
    pushToast(msg, 'green');
    speakReplyRef.current('Your Gmail is connected via Google OAuth, boss. Ready to check your inbox?');
  }, [gmailUserId, pushToast, refreshGmailStatus]);

  const executeTask = useCallback(async (taskId: string, cmd: string, initialSteps: TaskStep[], reqSeq: number, signal?: AbortSignal) => {
    const runningSteps = initialSteps.map((s) => ({ ...s, status: 'Running' as const }));
    setSteps(runningSteps);
    runningCountRef.current += 1;
    setRunningCount(runningCountRef.current);
    setExecutionStageLabel(inferExecutionStage(cmd));
    setAutomationState('EXECUTING');
    updateTask(taskId, { status: 'Active', steps: runningSteps });

    try {
      const started = Date.now();
      const res = await omnitrixApi.executeDanerCommand({
        command: cmd,
        task_id: taskId,
        execution_mode: executionMode,
        signal,
      });
      if (reqSeq !== requestSeqRef.current || !activeRef.current) return;

      const outputText = res.result || 'Command completed.';
      const toolsUsed = Array.isArray(res.tool_calls)
        ? res.tool_calls.map((t: { name?: string }) => String(t?.name || '')).filter(Boolean)
        : [];
      recordMeasuredUsage(Math.ceil((cmd.length + outputText.length) / 4), Date.now() - started);

      const verifiedSteps = runningSteps.map((s) => ({ ...s, status: 'Verified' as const, output: outputText }));
      setSteps(verifiedSteps);
      setActiveReply(outputText);
      setCommandHistory((prev) =>
        prev.map((item) =>
          item.id === taskId
            ? { ...item, reply: outputText, state: 'COMPLETED', toolsUsed, summary: outputText }
            : item
        )
      );
      updateTask(taskId, {
        status: 'Completed',
        completedAt: new Date().toISOString(),
        progressPercent: 100,
        steps: verifiedSteps,
        finalResult: outputText,
      });
      soundEngine.playSelect();
      speakReplyRef.current(outputText);
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || reqSeq !== requestSeqRef.current) return;
      const msg = err instanceof Error ? err.message : 'Execution error';
      const failedSteps = runningSteps.map((s) => ({ ...s, status: 'Failed' as const, error: msg }));
      setSteps(failedSteps);
      setCommandHistory((prev) =>
        prev.map((item) => (item.id === taskId ? { ...item, state: 'ERROR', error: msg } : item))
      );
      updateTask(taskId, { status: 'Failed', steps: failedSteps, errorMessage: msg });
      setErrorMessage(msg);
      setAutomationState('ERROR');
      speakReplyRef.current(msg);
    } finally {
      runningCountRef.current = Math.max(0, runningCountRef.current - 1);
      setRunningCount(runningCountRef.current);
      if (runningCountRef.current === 0 && activeRef.current) {
        setAutomationState((cur) => (cur === 'ERROR' || cur === 'AWAITING_APPROVAL' || cur === 'SPEAKING' || cur === 'DEACTIVATED' ? cur : 'COMPLETED'));
      }
    }
  }, [executionMode, recordMeasuredUsage, updateTask]);

  const submitCommand = useCallback(async (rawCmd: string) => {
    const cmd = rawCmd.trim();
    if (!cmd || !activeRef.current) return;

    // Deduplicate identical rapid-fire submissions (e.g. accidental double trigger)
    const now = Date.now();
    if (lastSubmittedRef.current.cmd.toLowerCase() === cmd.toLowerCase() && now - lastSubmittedRef.current.at < 1200) {
      return;
    }
    lastSubmittedRef.current = { cmd, at: now };

    // Barge-in: stop current DANER speech if user issues a new command
    stopSpeaking();

    const reqSeq = ++requestSeqRef.current;
    abortCtrlRef.current?.abort();
    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;

    setCommandInput('');
    setErrorMessage(null);
    setAutomationState('UNDERSTANDING');

    const pendingId = `pending-${reqSeq}`;
    setCommandHistory((prev) => [
      {
        id: pendingId,
        command: cmd,
        reply: 'Understanding request...',
        timestamp: new Date().toLocaleTimeString(),
        state: 'UNDERSTANDING',
      },
      ...prev,
    ]);

    const started = Date.now();
    try {
      const plan = await omnitrixApi.planDanerCommand({
        command: attachedFileName ? `${cmd} [Context attachment: ${attachedFileName}]` : cmd,
        executionMode,
        deviceName: selectedDevice?.name ?? 'Cloud Core',
        capabilities: selectedDevice?.capabilities ?? ['cloud-reasoning'],
        contextLabel: 'General Command',
        signal: ctrl.signal,
      });
      if (reqSeq !== requestSeqRef.current || !activeRef.current) return;

      recordMeasuredUsage(Math.ceil(cmd.length / 3) + 120, Date.now() - started);

      const builtSteps: TaskStep[] = (plan.steps ?? []).map((s, idx) => ({
        id: `stp-${Date.now()}-${idx}`,
        title: s.title,
        purpose: s.purpose,
        tool: s.tool,
        status: s.requiresApproval ? 'Waiting for approval' : 'Pending',
        requiresApproval: Boolean(s.requiresApproval),
        canExecuteInCloud: Boolean(s.canExecuteInCloud),
      }));

      const approvalInfo: ApprovalPayload = {
        proposedAction: plan.proposedAction || cmd,
        targetResource: plan.targetResource || selectedDevice?.name || 'Cloud Core',
        dataAccessed: plan.dataAccessed || 'General Command',
        requiredPermissions: plan.requiredPermissions ?? [],
        expectedResult: plan.expectedResult || plan.assistantSummary,
        riskExplanation:
          plan.riskExplanation ||
          'Review permissions before proceeding. Local OS actions require an authorized Runtime daemon.',
      };

      const taskId = plan.taskId || `tsk-${Date.now().toString(36)}`;
      const newTask: OsTask = {
        id: taskId,
        agentId: 'daner-core',
        agentName: 'DANER Assistant',
        requestedOperation: cmd,
        executionMode,
        deviceId: selectedDevice?.id ?? 'dev-cloud-core',
        deviceName: selectedDevice?.name ?? 'Cloud Core',
        status: plan.requiresApproval ? 'Awaiting Approval' : 'Active',
        startedAt: new Date().toISOString(),
        progressPercent: null,
        steps: builtSteps,
        approval: plan.requiresApproval ? approvalInfo : undefined,
        permissionHistory: [
          { timestamp: new Date().toISOString(), event: 'Execution plan generated by DANER.' },
        ],
      };

      addTask(newTask);
      setActiveTaskId(taskId);
      setSteps(builtSteps);
      setRequiredPerms(plan.requiredPermissions ?? []);
      setSelectedTools(plan.selectedTools ?? []);
      setApprovalPayload(approvalInfo);
      setActiveReply(plan.assistantSummary);
      setCommandHistory((prev) =>
        prev.map((item) =>
          item.id === pendingId
            ? {
                id: taskId,
                command: cmd,
                reply: plan.assistantSummary,
                timestamp: new Date().toLocaleTimeString(),
                state: plan.requiresApproval ? 'AWAITING_APPROVAL' : 'EXECUTING',
                toolsUsed: plan.selectedTools ?? [],
                summary: plan.assistantSummary,
              }
            : item
        )
      );

      logAudit({ category: 'Task', summary: `DANER planned operation: "${cmd}"`, status: 'Pending' });

      if (plan.requiresApproval) {
        setAutomationState('AWAITING_APPROVAL');
        setApprovalModalOpen(true);
        speakReplyRef.current('This action requires your approval before proceeding.');
      } else {
        void executeTask(taskId, cmd, builtSteps, reqSeq, ctrl.signal);
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || reqSeq !== requestSeqRef.current) {
        setCommandHistory((prev) => prev.filter((item) => item.id !== pendingId));
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to process DANER command.';
      setCommandHistory((prev) =>
        prev.map((item) =>
          item.id === pendingId ? { ...item, state: 'ERROR', error: msg, reply: msg } : item
        )
      );
      setErrorMessage(msg);
      setAutomationState('ERROR');
      speakReplyRef.current(msg);
    }
  }, [addTask, attachedFileName, executeTask, executionMode, logAudit, recordMeasuredUsage, selectedDevice, stopSpeaking]);

  useEffect(() => {
    submitCommandRef.current = (cmd: string) => {
      void submitCommand(cmd);
    };
  }, [submitCommand]);

  const handleStopExecution = useCallback(() => {
    requestSeqRef.current += 1;
    abortCtrlRef.current?.abort();
    abortCtrlRef.current = null;
    if (activeTaskId) {
      void omnitrixApi.cancelDanerTask(activeTaskId).catch(() => {});
      updateTask(activeTaskId, { status: 'Cancelled' });
      setCommandHistory((prev) =>
        prev.map((item) => (item.id === activeTaskId ? { ...item, state: 'CANCELLED' } : item))
      );
      logAudit({ category: 'Task', summary: `Stopped DANER task ${activeTaskId}.`, status: 'Warning' });
    }
    runningCountRef.current = 0;
    setRunningCount(0);
    setAutomationState('CANCELLED');
    pushToast('Execution halted cleanly.', 'amber');
  }, [activeTaskId, logAudit, pushToast, updateTask]);

  const approvePendingTask = useCallback(() => {
    setApprovalModalOpen(false);
    if (!activeTaskId) return;
    runningCountRef.current += 1;
    setRunningCount(runningCountRef.current);
    setAutomationState('EXECUTING');
    logAudit({ category: 'Permission', summary: `User approved DANER plan (${activeTaskId}).`, status: 'Success' });
    void omnitrixApi
      .approveDanerTask(activeTaskId, true)
      .then((res) => {
        const outputText = res.result || 'Approved task completed.';
        const verified = steps.map((s) => ({ ...s, status: 'Verified' as const, output: outputText }));
        setSteps(verified);
        setActiveReply(outputText);
        updateTask(activeTaskId, { status: 'Completed', progressPercent: 100, steps: verified, finalResult: outputText });
        soundEngine.playSelect();
        speakReplyRef.current(outputText);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Could not confirm the result of this approval.';
        setErrorMessage(message);
        setAutomationState('ERROR');
        updateTask(activeTaskId, { status: 'Failed', errorMessage: message });
      })
      .finally(() => {
        runningCountRef.current = Math.max(0, runningCountRef.current - 1);
        setRunningCount(runningCountRef.current);
        if (runningCountRef.current === 0) setAutomationState(state => state === 'ERROR' ? state : 'COMPLETED');
      });
  }, [activeTaskId, logAudit, steps, updateTask]);

  const rejectPendingTask = useCallback(() => {
    setApprovalModalOpen(false);
    const cancelled = steps.map((s) =>
      s.status === 'Waiting for approval' || s.status === 'Pending' ? { ...s, status: 'Cancelled' as const } : s
    );
    setSteps(cancelled);
    if (activeTaskId) {
      void omnitrixApi.approveDanerTask(activeTaskId, false).catch(() => {});
      updateTask(activeTaskId, { status: 'Cancelled', steps: cancelled });
      logAudit({ category: 'Permission', summary: `User rejected DANER plan (${activeTaskId}).`, status: 'Warning' });
    }
    setAutomationState('STANDBY');
    setActiveReply('Execution cancelled prior to privileged step.');
  }, [activeTaskId, logAudit, steps, updateTask]);

  const editPendingPlan = useCallback(() => {
    setApprovalModalOpen(false);
    if (approvalPayload) setCommandInput(approvalPayload.proposedAction);
    setAutomationState('STANDBY');
  }, [approvalPayload]);

  const visualState: DanerVisualState = useMemo(() => {
    if (!isDanerActive || automationState === 'DEACTIVATED') return 'deactivated';
    if (automationState === 'ACTIVATING') return 'activating';
    if (isSpeaking || automationState === 'SPEAKING') return 'speaking';
    if (automationState === 'UNDERSTANDING' || automationState === 'PLANNING') return 'thinking';
    if (automationState === 'EXECUTING' || automationState === 'VERIFYING') return 'executing';
    if (automationState === 'AWAITING_APPROVAL') return 'awaiting_approval';
    if (automationState === 'ERROR') return 'error';
    if (automationState === 'COMPLETED') return 'completed';
    if (isListening || bgVoiceActive || automationState === 'LISTENING') return 'listening';
    return 'idle';
  }, [automationState, bgVoiceActive, isDanerActive, isListening, isSpeaking]);

  const activeVoiceLabel = useMemo(() => {
    const selected = availableVoices.find((v) => v.voiceURI === selectedVoiceUri) ?? availableVoices[0];
    return selected
      ? selected.name.replace('Microsoft ', '').replace(' Online (Natural)', ' · Male')
      : 'Verified Male Profile (Text Fallback if unavailable)';
  }, [availableVoices, selectedVoiceUri]);

  return (
    <DanerContext.Provider
      value={{
        isDanerActive,
        automationState,
        visualState,
        executionStageLabel,
        backendConnected,
        isSpeaking,
        audioMetricsRef,
        runningCount,
        selectedDeviceId,
        setSelectedDeviceId,
        commandInput,
        setCommandInput,
        attachedFileName,
        setAttachedFileName,
         micOn,
         isListening,
         bgVoiceActive,
         liveTranscript,
         voiceLanguage,
         setVoiceLanguage,
         toggleMicrophone,
        activateDaner,
        deactivateDaner,
        stopSpeaking,
        availableVoices,
        selectedVoiceUri,
        setSelectedVoiceUri,
        activeVoiceLabel,
        commandHistory,
        activeReply,
        errorMessage,
        activeTaskId,
        steps,
        requiredPerms,
        selectedTools,
        approvalModalOpen,
        setApprovalModalOpen,
        approvalPayload,
        gmailStatus,
        refreshGmailStatus,
        connectGmailAppPassword,
        connectGmailOAuth,
        submitCommand,
        handleStopExecution,
        approvePendingTask,
        rejectPendingTask,
        editPendingPlan,
      }}
    >
      {children}
      {/* Persistent Floating JARVIS HUD when DANER is active on other pages */}
      {isDanerActive && currentPath !== '/daner' && (
        <div
          className="fixed bottom-4 right-4 z-50 max-w-xs rounded-2xl border border-[#B6FF12]/45 bg-[#070B11]/95 px-3.5 py-2.5 shadow-[0_0_24px_rgba(182,255,18,0.2)] backdrop-blur-md text-xs text-[#F2F6F8]"
          role="status"
          aria-label="DANER Background Assistant"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                navigate('/daner');
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('omnitrix-navigate'));
                }
              }}
              className="flex items-center gap-1.5 font-display text-[11px] font-semibold tracking-wider text-[#B6FF12] cursor-pointer hover:underline"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>
                DANER · {runningCount > 0 ? `EXECUTING (${runningCount})` : bgVoiceActive ? 'BG MIC' : isListening ? 'LISTENING' : 'ACTIVE'}
              </span>
            </button>
            <button
              type="button"
              onClick={toggleMicrophone}
              title={micOn ? 'Turn Mic Off' : 'Turn Mic On'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono-tech cursor-pointer ${
                micOn
                  ? 'border-[#B6FF12]/60 bg-[#102016] text-[#B6FF12]'
                  : 'border-white/15 bg-[#0D131B] text-[#94A4AE]'
              }`}
            >
              {micOn ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
              <span>{micOn ? 'Mic On' : 'Mic Off'}</span>
            </button>
          </div>
          <p className="mt-1 text-[11px] text-[#B9C5CD] line-clamp-2">{activeReply}</p>
        </div>
      )}
    </DanerContext.Provider>
  );
};

export function useDaner(): DanerContextValue {
  const ctx = useContext(DanerContext);
  if (!ctx) throw new Error('DanerProvider is required.');
  return ctx;
}
