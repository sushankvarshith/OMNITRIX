import { staticDemo, workspacePath, workspaceUrl } from '../services/demoMode';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Zap } from 'lucide-react';
import { useAgentLifecycle } from './AgentLifecycle';
import { useOmnitrixOS } from './useOmnitrixOS';
import { useAuth } from '../auth/AuthGate';
import { omnitrixApi } from '../services/omnitrixApi';
import { useOmniToast } from '../components/ui/OmniKit';
import { soundEngine } from '../utils/soundEngine';
import type { ApprovalPayload, OsTask, TaskStep } from '../types/os';

export type DanerAutomationState =
  | 'STANDBY'
  | 'LISTENING'
  | 'UNDERSTANDING'
  | 'PLANNING'
  | 'EXECUTING'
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
  toggleMicrophone: () => void;
  availableVoices: SpeechSynthesisVoice[];
  selectedVoiceUri: string;
  setSelectedVoiceUri: (uri: string) => void;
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

function pickBestVoice(voices: SpeechSynthesisVoice[], preferredUri?: string): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  if (preferredUri) {
    const exact = voices.find((v) => v.voiceURI === preferredUri);
    if (exact) return exact;
  }
  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = enVoices.length ? enVoices : voices;
  const score = (v: SpeechSynthesisVoice): number => {
    const n = v.name.toLowerCase();
    let s = 0;
    if (n.includes('natural') || n.includes('neural')) s += 50;
    if (n.includes('online')) s += 25;
    if (n.includes('guy') || n.includes('ryan') || n.includes('andrew') || n.includes('brian') || n.includes('aria') || n.includes('jenny') || n.includes('sonia')) s += 20;
    if (n.includes('google uk english male') || n.includes('google us english')) s += 15;
    if (v.lang.toLowerCase() === 'en-us' || v.lang.toLowerCase() === 'en-gb') s += 5;
    if (n.includes('david') || n.includes('zira')) s -= 10;
    return s;
  };
  return [...pool].sort((a, b) => score(b) - score(a))[0] ?? null;
}

function formatForSpeech(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 380);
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
  const { agents, activateBuiltin } = useAgentLifecycle();
  const { route, navigate, devices, executionMode, addTask, updateTask, logAudit, recordMeasuredUsage } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const danerAgent = agents.find((a) => a.builtinKey === 'daner');
  const [currentPath, setCurrentPath] = useState(() => (typeof window !== 'undefined' ? workspacePath() : '/'));
  const isDanerActive = danerAgent?.status === 'ACTIVE' || currentPath === '/daner';

  const [automationState, setAutomationState] = useState<DanerAutomationState>('STANDBY');
  const [runningCount, setRunningCount] = useState(0);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(devices[0]?.id ?? 'dev-cloud-core');
  const [commandInput, setCommandInput] = useState('');
  const [attachedFileName, setAttachedFileName] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(!staticDemo);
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
  const recStartedAtRef = useRef(0);
  const useNativeFallbackRef = useRef(false);
  const autoActivatedRef = useRef(false);
  const currentPathRef = useRef(currentPath);
  const submitCommandRef = useRef<(cmd: string) => void>(() => {});
  const speakReplyRef = useRef<(text: string) => void>(() => {});
  const startListeningRef = useRef<() => void>(() => {});
  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? devices[0];
  const gmailUserId = user?.id || 'default';

  useEffect(() => {
    setCurrentPath(route);
    currentPathRef.current = route;
  }, [route]);

  useEffect(() => {
    const onNav = () => {
      setCurrentPath(workspacePath());
      currentPathRef.current = workspacePath();
    };
    window.addEventListener('popstate', onNav);
    window.addEventListener('omnitrix-navigate', onNav as EventListener);
    return () => {
      window.removeEventListener('popstate', onNav);
      window.removeEventListener('omnitrix-navigate', onNav as EventListener);
    };
  }, []);

  // Ensure visiting /daner via any link/URL activates DANER persistently across agent switches
  useEffect(() => {
    if (danerAgent?.status === 'PAUSED') {
      autoActivatedRef.current = false;
      return;
    }
    if (currentPath === '/daner' && danerAgent && danerAgent.status !== 'ACTIVE' && !autoActivatedRef.current) {
      autoActivatedRef.current = true;
      void activateBuiltin('daner').catch(() => {
        autoActivatedRef.current = false;
      });
    }
  }, [activateBuiltin, currentPath, danerAgent]);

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
      const list = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
      if (list.length) {
        setAvailableVoices(list);
        setSelectedVoiceUri((prev) => prev || (pickBestVoice(list)?.voiceURI ?? ''));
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
    setLiveTranscript('');
  }, []);

  const stopBrowserMic = useCallback(() => {
    clearPendingSpeech();
    consumedResultCountRef.current = 0;
    lastResultsLenRef.current = 0;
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
    if (!SpeechCtor && staticDemo) {
      setMicOn(false); micOnRef.current = false;
      pushToast('Voice input is unavailable here. Type a command instead.', 'amber'); return;
    }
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
      const fullText = pendingSpeechRef.current.replace(/\s+/g, ' ').trim();
      consumedResultCountRef.current = lastResultsLenRef.current;
      pendingSpeechRef.current = '';
      setLiveTranscript('');
      if (!fullText) return;
      if (isSpeakingRef.current || isEchoTranscript(fullText, lastSpokenRef.current.text, lastSpokenRef.current.at)) {
        return;
      }
      submitCommandRef.current(fullText);
    };

    const rec = new SpeechCtor();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    consumedResultCountRef.current = 0;
    lastResultsLenRef.current = 0;

    rec.onresult = (ev) => {
      recFailCountRef.current = 0;
      const total = ev.results?.length ?? 0;
      lastResultsLenRef.current = total;
      const startIdx = Math.min(consumedResultCountRef.current, total);
      const parts: string[] = [];
      let allFinal = true;
      for (let i = startIdx; i < total; i++) {
        const res = ev.results[i];
        const seg = res?.[0]?.transcript?.trim();
        if (seg) parts.push(seg);
        if (!res?.isFinal) allFinal = false;
      }
      const combined = parts.join(' ').replace(/\s+/g, ' ').trim();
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
      const waitMs = incompleteEnding ? 1650 : 1200;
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
        if (staticDemo) {
          micOnRef.current = false;
          setMicOn(false);
          setAutomationState('STANDBY');
          pushToast('Voice input is unavailable. Type a command or enable the microphone to try again.', 'amber');
          return;
        }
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
      if (
        activeRef.current &&
        micOnRef.current &&
        !isSpeakingRef.current &&
        !useNativeFallbackRef.current &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        window.setTimeout(() => startListeningRef.current(), 220);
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
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
    }
  }, [clearPendingSpeech, pushToast]);

  const speakReply = useCallback((text: string) => {
    if (!activeRef.current || !micOnRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const clean = formatForSpeech(text);
    if (!clean) return;
    try {
      window.speechSynthesis.cancel();
      stopBrowserMic();
      isSpeakingRef.current = true;
      lastSpokenRef.current = { text: clean, at: Date.now() };
      const utter = new SpeechSynthesisUtterance(clean);
      utteranceRef.current = utter;
      const voice = pickBestVoice(window.speechSynthesis.getVoices(), selectedVoiceUriRef.current);
      if (voice) utter.voice = voice;
      utter.lang = voice?.lang || 'en-US';
      utter.rate = 1.06;
      utter.pitch = 0.98;
      let done = false;
      const maxWaitMs = Math.min(12000, Math.max(3000, clean.length * 80));
      const deadline = Date.now() + maxWaitMs;
      const finish = () => {
        if (done) return;
        done = true;
        isSpeakingRef.current = false;
        lastSpokenRef.current.at = Date.now();
        if (activeRef.current && micOnRef.current && document.visibilityState === 'visible') {
          window.setTimeout(() => startListeningRef.current(), 750);
        }
      };
      const checkSafety = () => {
        if (done) return;
        if (Date.now() < deadline && window.speechSynthesis.speaking) {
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
      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
      window.speechSynthesis.resume?.();
      window.setTimeout(checkSafety, Math.min(4500, Math.max(2200, clean.length * 70)));
    } catch {
      isSpeakingRef.current = false;
    }
  }, [stopBrowserMic]);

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
      stopBrowserMic();
      window.speechSynthesis?.cancel();
      isSpeakingRef.current = false;
      setAutomationState('STANDBY');
      setBgVoiceActive(false);
      void omnitrixApi.stopDanerBgVoice().catch(() => {});
      return;
    }

    let cancelled = false;
    void omnitrixApi
      .ensureDanerRunning()
      .then(() => {
        if (cancelled) return;
        void refreshGmailStatus();
        const now = Date.now();
        const shouldSpeakGreeting = currentPath === '/daner';
        if (shouldSpeakGreeting && !greetedRef.current && now - lastGreetAtRef.current > 30000) {
          greetedRef.current = true;
          lastGreetAtRef.current = now;
          setActiveReply('Hello boss, how can I help you now?');
          if (micOnRef.current) {
            if (document.visibilityState === 'visible') {
              speakReplyRef.current('Hello boss, how can I help you now?');
            } else {
              void omnitrixApi.startDanerBgVoice('Hello boss, how can I help you now?').then((r) => {
                if (!cancelled) setBgVoiceActive(Boolean(r.running));
              }).catch(() => {});
            }
          }
        } else if (shouldSpeakGreeting && micOnRef.current && document.visibilityState === 'visible') {
          startListeningRef.current();
        }
      })
      .catch(() => {
        if (!cancelled) {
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
        if (res.events?.length) {
          lastBgSeqRef.current = res.events[res.events.length - 1].seq;
          const latest = res.events[res.events.length - 1];
          lastSpokenRef.current = { text: formatForSpeech(latest.reply), at: Date.now() };
          setActiveReply(latest.reply);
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
  }, [bgVoiceActive, isDanerActive, micOn, stopBrowserMic]);

  const toggleMicrophone = useCallback(() => {
    if (micOn) {
      setMicOn(false);
      micOnRef.current = false;
      window.speechSynthesis?.cancel();
      isSpeakingRef.current = false;
      stopBrowserMic();
      setBgVoiceActive(false);
      void omnitrixApi.stopDanerBgVoice().catch(() => {});
      if (runningCountRef.current === 0) setAutomationState('STANDBY');
      return;
    }
    recFailCountRef.current = 0;
    useNativeFallbackRef.current = false;
    setMicOn(true);
    micOnRef.current = true;
    if (document.visibilityState === 'hidden') {
      void omnitrixApi.startDanerBgVoice(lastSpokenRef.current.text).then((r) => setBgVoiceActive(Boolean(r.running))).catch(() => {});
    } else {
      startListeningRef.current();
    }
  }, [micOn, stopBrowserMic]);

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

  const executeTask = useCallback(async (taskId: string, cmd: string, initialSteps: TaskStep[]) => {
    const runningSteps = initialSteps.map((s) => ({ ...s, status: 'Running' as const }));
    setSteps(runningSteps);
    runningCountRef.current += 1;
    setRunningCount(runningCountRef.current);
    setAutomationState('EXECUTING');
    updateTask(taskId, { status: 'Active', steps: runningSteps });

    try {
      const started = Date.now();
      const res = await omnitrixApi.executeDanerCommand({
        command: cmd,
        task_id: taskId,
        execution_mode: executionMode,
      });
      const outputText = res.result || 'Command completed.';
      recordMeasuredUsage(Math.ceil((cmd.length + outputText.length) / 4), Date.now() - started);

      const verifiedSteps = runningSteps.map((s) => ({ ...s, status: 'Verified' as const, output: outputText }));
      setSteps(verifiedSteps);
      setActiveReply(outputText);
      setCommandHistory((prev) =>
        prev.map((item) => (item.id === taskId ? { ...item, reply: outputText, state: 'COMPLETED' } : item))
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
      const msg = err instanceof Error ? err.message : 'Execution error';
      const failedSteps = runningSteps.map((s) => ({ ...s, status: 'Failed' as const, error: msg }));
      setSteps(failedSteps);
      updateTask(taskId, { status: 'Failed', steps: failedSteps, errorMessage: msg });
      setErrorMessage(msg);
      setAutomationState('ERROR');
      speakReplyRef.current(msg);
    } finally {
      runningCountRef.current = Math.max(0, runningCountRef.current - 1);
      setRunningCount(runningCountRef.current);
      if (runningCountRef.current === 0) {
        setAutomationState((cur) => (cur === 'ERROR' || cur === 'AWAITING_APPROVAL' ? cur : 'COMPLETED'));
      }
    }
  }, [executionMode, recordMeasuredUsage, updateTask]);

  const submitCommand = useCallback(async (rawCmd: string) => {
    const cmd = rawCmd.trim();
    if (!cmd) return;

    setCommandInput('');
    setErrorMessage(null);
    setAutomationState('PLANNING');

    const started = Date.now();
    try {
      const plan = await omnitrixApi.planDanerCommand({
        command: attachedFileName ? `${cmd} [Context attachment: ${attachedFileName}]` : cmd,
        executionMode,
        deviceName: selectedDevice?.name ?? 'Cloud Core',
        capabilities: selectedDevice?.capabilities ?? ['cloud-reasoning'],
        contextLabel: 'General Command',
      });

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
      setCommandHistory((prev) => [
        {
          id: taskId,
          command: cmd,
          reply: plan.assistantSummary,
          timestamp: new Date().toLocaleTimeString(),
          state: plan.requiresApproval ? 'AWAITING_APPROVAL' : 'EXECUTING',
        },
        ...prev,
      ]);

      logAudit({ category: 'Task', summary: `DANER planned operation: "${cmd}"`, status: 'Pending' });

      if (plan.requiresApproval) {
        setAutomationState('AWAITING_APPROVAL');
        setApprovalModalOpen(true);
        speakReplyRef.current('This action requires your approval before proceeding.');
      } else {
        void executeTask(taskId, cmd, builtSteps);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to process DANER command.';
      setErrorMessage(msg);
      setAutomationState('ERROR');
      speakReplyRef.current(msg);
    }
  }, [addTask, attachedFileName, executeTask, executionMode, logAudit, recordMeasuredUsage, selectedDevice]);

  useEffect(() => {
    submitCommandRef.current = (cmd: string) => {
      void submitCommand(cmd);
    };
  }, [submitCommand]);

  const handleStopExecution = useCallback(() => {
    if (activeTaskId) {
      void omnitrixApi.cancelDanerTask(activeTaskId).catch(() => {});
      updateTask(activeTaskId, { status: 'Cancelled' });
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

  return (
    <DanerContext.Provider
      value={{
        isDanerActive,
        automationState,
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
        toggleMicrophone,
        availableVoices,
        selectedVoiceUri,
        setSelectedVoiceUri,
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
                if (typeof window !== 'undefined' && workspacePath() !== '/') {
                  window.history.pushState({}, '', workspaceUrl('/daner'));
                  window.dispatchEvent(new Event('popstate'));
                  window.dispatchEvent(new CustomEvent('omnitrix-navigate'));
                } else {
                  navigate('/daner');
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
