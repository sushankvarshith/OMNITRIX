import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  Monitor,
  PhoneCall,
  Play,
  Square,
} from 'lucide-react';
import { omnitrixApi } from '../services/omnitrixApi';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import { AgentSymbolVisual } from '../components/ui/AgentSymbols';
import {
  OmniErrorState,
  OmniFileUploader,
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';

/* ========================================================================== */
/* 1. DEEP RESEARCH WORKSPACE (/agents/research)                              */
/* ========================================================================== */
interface ResearchResult {
  planSteps: string[];
  sources: { title: string; domain: string; reliability: string; excerpt: string }[];
  comparisons: { dimension: string; summary: string }[];
  reportMarkdown: string;
}

export const DeepResearchWorkspace: React.FC = () => {
  const { recordMeasuredUsage, logAudit } = useOmnitrixOS();
  const { pushToast } = useOmniToast();
  const [question, setQuestion] = useState('');
  const [depth, setDepth] = useState('Standard');
  const [scope, setScope] = useState('Technical & Scientific');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchResult | null>(null);
  const cancelledRef = useRef(false);

  const runResearch = async () => {
    if (!question.trim()) return;
    cancelledRef.current = false;
    setLoading(true);
    setError(null);
    const started = Date.now();
    try {
      const data = await omnitrixApi.runSpecializedAgent<ResearchResult>('research', {
        question: question.trim(),
        depth,
        scope,
      });
      if (cancelledRef.current) return;
      setResult(data);
      recordMeasuredUsage(480, Date.now() - started);
      logAudit({ category: 'Agent', summary: `Deep Research completed: "${question.slice(0, 42)}"`, status: 'Success' });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Research synthesis failed.');
    } finally {
      setLoading(false);
    }
  };

  const exportReport = (fmt: 'md' | 'json') => {
    if (!result) return;
    const content = fmt === 'md' ? result.reportMarkdown : JSON.stringify(result, null, 2);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omnitrix-research-report.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(`Exported report as .${fmt}`, 'green');
  };

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="blue" className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AgentSymbolVisual symbol="orbital-research" size="md" />
            <div>
              <h1 className="font-display text-base font-bold text-[#F2F6F8]">
                DEEP RESEARCH WORKSPACE
              </h1>
              <p className="text-xs text-[#94A4AE]">
                Research planner, comparative evidence analyzer & exportable synthesis
              </p>
            </div>
          </div>
          <OmniStatusIndicator label="Gemini Core Ready" tone="green" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_180px_200px] gap-3">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Enter research topic or technical comparison..."
            className="h-10 px-4 rounded-xl bg-[#080C10] border border-[#008CFF]/45 text-xs text-[#F2F6F8]"
          />
          <select
            value={depth}
            onChange={(e) => setDepth(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs text-[#F2F6F8]"
          >
            <option value="Quick">Depth: Quick</option>
            <option value="Standard">Depth: Standard</option>
            <option value="Exhaustive">Depth: Exhaustive</option>
          </select>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs text-[#F2F6F8]"
          >
            <option value="Technical & Scientific">Technical & Scientific</option>
            <option value="Architecture & Engineering">Architecture & Engineering</option>
            <option value="Security & Governance">Security & Governance</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <OmniMetalButton variant="lime" loading={loading} disabled={!question.trim()} onClick={() => void runResearch()}>
              <Play className="w-3.5 h-3.5" /> Start Research
            </OmniMetalButton>
            {loading && (
              <OmniMetalButton
                variant="danger"
                onClick={() => {
                  cancelledRef.current = true;
                  setLoading(false);
                }}
              >
                <Square className="w-3.5 h-3.5" /> Stop Research
              </OmniMetalButton>
            )}
          </div>
          {result && (
            <div className="flex gap-2">
              <OmniMetalButton size="sm" onClick={() => exportReport('md')}>
                <Download className="w-3.5 h-3.5" /> Export Markdown
              </OmniMetalButton>
              <OmniMetalButton size="sm" onClick={() => exportReport('json')}>
                Export JSON
              </OmniMetalButton>
            </div>
          )}
        </div>
      </OmniGlassPanel>

      {error && <OmniErrorState message={error} onRetry={() => void runResearch()} />}

      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
          <div className="space-y-4">
            <OmniGlassPanel className="p-4 space-y-2 text-xs">
              <h2 className="font-display text-[11px] font-semibold tracking-wider text-[#B6FF12] uppercase">
                Execution Plan
              </h2>
              <ol className="space-y-1.5 text-[#F2F6F8] list-decimal list-inside">
                {result.planSteps?.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </OmniGlassPanel>

            <OmniGlassPanel className="p-4 space-y-2 text-xs">
              <h2 className="font-display text-[11px] font-semibold tracking-wider text-[#58DFFF] uppercase">
                Evidence & Citation Inspector
              </h2>
              <div className="space-y-2 max-h-80 overflow-y-auto omni-scroll">
                {result.sources?.map((src, i) => (
                  <div key={i} className="p-2.5 rounded-xl bg-[#080C10] border border-white/10">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-[#F2F6F8]">{src.title}</span>
                      <span className="font-mono-tech text-[10px] text-[#B6FF12] shrink-0">
                        {src.reliability}
                      </span>
                    </div>
                    <p className="text-[10px] font-mono-tech text-[#58DFFF]">{src.domain}</p>
                    <p className="text-[11px] text-[#94A4AE] mt-1">{src.excerpt}</p>
                  </div>
                ))}
              </div>
            </OmniGlassPanel>
          </div>

          <OmniGlassPanel className="p-5 space-y-4">
            <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
              Comparative Findings & Final Report
            </h2>
            {result.comparisons?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {result.comparisons.map((c, i) => (
                  <div key={i} className="p-3 rounded-xl bg-[#080C10] border border-white/10 text-xs">
                    <p className="font-mono-tech text-[10px] text-[#B6FF12] uppercase">{c.dimension}</p>
                    <p className="text-[#F2F6F8] mt-1">{c.summary}</p>
                  </div>
                ))}
              </div>
            )}
            <div className="p-4 rounded-2xl bg-[#080C10]/90 border border-white/10 text-xs sm:text-[13px] text-[#F2F6F8] whitespace-pre-wrap leading-relaxed max-h-[460px] overflow-y-auto omni-scroll">
              {result.reportMarkdown}
            </div>
          </OmniGlassPanel>
        </div>
      )}
    </div>
  );
};

/* ========================================================================== */
/* 2. SMART TUTOR WORKSPACE (/agents/tutor)                                   */
/* ========================================================================== */
interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export const SmartTutorWorkspace: React.FC = () => {
  const { knowledgeDocs, addKnowledgeDoc, recordMeasuredUsage } = useOmnitrixOS();
  const [selectedDocId, setSelectedDocId] = useState(knowledgeDocs[0]?.id ?? '');
  const [question, setQuestion] = useState('');
  const [explanation, setExplanation] = useState<string | null>(null);
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(false);

  const selectedDoc = knowledgeDocs.find((d) => d.id === selectedDocId) ?? knowledgeDocs[0];

  const handleUploadStudyFile = async (files: FileList) => {
    const file = files[0];
    if (!file) return;
    const text = await file.text();
    const doc = {
      id: `doc-${Date.now()}`,
      name: file.name,
      category: 'Study Material' as const,
      sizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
      state: 'indexed' as const,
      content: text,
      wordCount: text.split(/\s+/).filter(Boolean).length,
      assignedAgentIds: ['agt-smart-tutor'],
    };
    addKnowledgeDoc(doc);
    setSelectedDocId(doc.id);
  };

  const askTutor = async (mode: 'explain' | 'quiz') => {
    if (!selectedDoc) return;
    setLoading(true);
    const started = Date.now();
    try {
      const res = await omnitrixApi.runSpecializedAgent<{
        explanation?: string;
        questions?: QuizQuestion[];
      }>('tutor', {
        mode,
        documentTitle: selectedDoc.name,
        documentContent: selectedDoc.content,
        question,
      });
      recordMeasuredUsage(240, Date.now() - started);
      if (mode === 'quiz') {
        setQuiz(res.questions ?? []);
        setAnswers({});
      } else {
        setExplanation(res.explanation ?? '');
      }
    } finally {
      setLoading(false);
    }
  };

  const correctCount = quiz.filter((q, idx) => answers[idx] === q.correctIndex).length;

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="lime" className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <AgentSymbolVisual symbol="neural-tutor" size="md" />
          <div>
            <h1 className="font-display text-base font-bold text-[#F2F6F8]">SMART TUTOR WORKSPACE</h1>
            <p className="text-xs text-[#94A4AE]">
              Source-grounded study guide, document reader & adaptive comprehension quizzes
            </p>
          </div>
        </div>
        {quiz.length > 0 && (
          <OmniStatusIndicator
            label={`Quiz Mastery: ${correctCount}/${quiz.length}`}
            tone={correctCount === quiz.length ? 'green' : 'blue'}
          />
        )}
      </OmniGlassPanel>

      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr_1fr] gap-4 items-start">
        <OmniGlassPanel className="p-4 space-y-3">
          <OmniFileUploader
            accept=".txt,.md"
            label="Upload study material (.txt/.md)"
            onFilesSelected={(fl) => void handleUploadStudyFile(fl)}
          />
          <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Document Library</p>
          <div className="space-y-1.5">
            {knowledgeDocs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedDocId(d.id)}
                className={`w-full text-left p-2.5 rounded-xl border text-xs cursor-pointer ${
                  d.id === selectedDoc?.id
                    ? 'bg-[#102016] border-[#B6FF12]/60 text-[#B6FF12]'
                    : 'bg-[#080C10] border-white/10 text-[#F2F6F8]'
                }`}
              >
                <p className="truncate font-medium">{d.name}</p>
                <p className="text-[10px] font-mono-tech text-[#94A4AE]">{d.wordCount} words</p>
              </button>
            ))}
          </div>
        </OmniGlassPanel>

        <OmniGlassPanel className="p-4 space-y-3">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Document Viewer — {selectedDoc?.name}
          </h2>
          <div className="p-3.5 rounded-xl bg-[#080C10] border border-white/10 text-xs text-[#D5E2F0] whitespace-pre-wrap leading-relaxed max-h-[420px] overflow-y-auto omni-scroll">
            {selectedDoc?.content || 'Upload or select a document.'}
          </div>
        </OmniGlassPanel>

        <OmniGlassPanel className="p-4 space-y-3">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Tutor Explanation & Quiz
          </h2>
          <div className="flex gap-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question about this document..."
              className="flex-1 h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs"
            />
            <OmniMetalButton size="sm" variant="lime" loading={loading} onClick={() => void askTutor('explain')}>
              Explain
            </OmniMetalButton>
            <OmniMetalButton size="sm" variant="cobalt" loading={loading} onClick={() => void askTutor('quiz')}>
              Generate Quiz
            </OmniMetalButton>
          </div>

          {explanation && (
            <div className="p-3 rounded-xl bg-[#080C10] border border-[#008CFF]/35 text-xs text-[#F2F6F8] whitespace-pre-wrap leading-relaxed">
              {explanation}
            </div>
          )}

          {quiz.length > 0 && (
            <div className="space-y-3 max-h-[340px] overflow-y-auto omni-scroll pr-1">
              {quiz.map((q, qi) => (
                <div key={qi} className="p-3 rounded-xl bg-[#080C10] border border-white/10 text-xs space-y-2">
                  <p className="font-semibold text-[#F2F6F8]">
                    {qi + 1}. {q.question}
                  </p>
                  <div className="space-y-1">
                    {q.options.map((opt, oi) => {
                      const picked = answers[qi] === oi;
                      const isCorrect = q.correctIndex === oi;
                      return (
                        <button
                          key={oi}
                          type="button"
                          onClick={() => setAnswers((a) => ({ ...a, [qi]: oi }))}
                          className={`w-full text-left px-3 py-1.5 rounded-lg border cursor-pointer ${
                            picked
                              ? isCorrect
                                ? 'bg-[#0C2412] border-[#A6FF36] text-[#A6FF36]'
                                : 'bg-[#2A0B0F] border-[#FF4545] text-[#FFB8B8]'
                              : 'bg-[#101820] border-white/10 text-[#94A4AE] hover:text-white'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {answers[qi] !== undefined && (
                    <p className="text-[11px] text-[#58DFFF]">{q.explanation}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </OmniGlassPanel>
      </div>
    </div>
  );
};

/* ========================================================================== */
/* 3. SMART SCREEN OBSERVER (/agents/observer)                                */
/* ========================================================================== */
export const SmartScreenObserverWorkspace: React.FC = () => {
  const { recordMeasuredUsage } = useOmnitrixOS();
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState('image/png');
  const [question, setQuestion] = useState('Explain this interface and suggest logical next actions.');
  const [isCapturingScreen, setIsCapturingScreen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<{
    visualExplanation: string;
    detectedElements: string[];
    suggestedNextSteps: string[];
  } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const handleImageUpload = (files: FileList) => {
    const file = files[0];
    if (!file) return;
    setMimeType(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const stopScreenShare = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setIsCapturingScreen(false);
  };

  const startScreenShare = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Screen sharing API is unavailable in this browser. Upload a screenshot below instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      streamRef.current = stream;
      setIsCapturingScreen(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', stopScreenShare);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setError('Screen capture permission declined or cancelled.');
    }
  };

  const grabFrameFromShare = () => {
    const vid = videoRef.current;
    if (!vid || !vid.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    canvas.getContext('2d')?.drawImage(vid, 0, 0);
    setMimeType('image/png');
    setImageDataUrl(canvas.toDataURL('image/png'));
  };

  const analyzeImage = async () => {
    if (!imageDataUrl) return;
    setLoading(true);
    setError(null);
    const started = Date.now();
    try {
      const res = await omnitrixApi.runSpecializedAgent<{
        visualExplanation: string;
        detectedElements: string[];
        suggestedNextSteps: string[];
      }>('observer', {
        imageBase64: imageDataUrl,
        mimeType,
        question,
      });
      setAnalysis(res);
      recordMeasuredUsage(390, Date.now() - started);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Vision inspection failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent={isCapturingScreen ? 'red' : 'blue'} className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <AgentSymbolVisual symbol="optical-sensor" size="md" />
          <div>
            <h1 className="font-display text-base font-bold text-[#F2F6F8]">
              SMART SCREEN OBSERVER
            </h1>
            <p className="text-xs text-[#94A4AE]">
              Optical screenshot inspection & explicitly authorized screen-frame diagnostics
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <OmniStatusIndicator
            label={isCapturingScreen ? 'CAPTURE ACTIVE' : 'Permission Standby'}
            tone={isCapturingScreen ? 'red' : 'blue'}
          />
          {isCapturingScreen ? (
            <>
              <OmniMetalButton size="sm" variant="lime" onClick={grabFrameFromShare}>
                <Camera className="w-3.5 h-3.5" /> Snap Frame
              </OmniMetalButton>
              <OmniMetalButton size="sm" variant="danger" onClick={stopScreenShare}>
                Stop Sharing
              </OmniMetalButton>
            </>
          ) : (
            <OmniMetalButton size="sm" variant="cobalt" onClick={() => void startScreenShare()}>
              <Monitor className="w-3.5 h-3.5" /> Share Screen
            </OmniMetalButton>
          )}
        </div>
      </OmniGlassPanel>

      {error && <OmniErrorState message={error} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <OmniGlassPanel className="p-4 space-y-3">
          <OmniFileUploader
            accept="image/*"
            label="Upload UI screenshot for Gemini Vision analysis"
            onFilesSelected={handleImageUpload}
          />
          <video
            ref={videoRef}
            className={`w-full rounded-xl border border-[#FF4545]/50 bg-black ${
              isCapturingScreen ? 'block max-h-56' : 'hidden'
            }`}
            muted
          />
          {imageDataUrl && (
            <img
              src={imageDataUrl}
              alt="Captured visual frame for analysis"
              referrerPolicy="no-referrer"
              className="w-full max-h-64 object-contain rounded-xl border border-white/12 bg-[#030506]"
            />
          )}
          <div className="flex gap-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="flex-1 h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs"
            />
            <OmniMetalButton
              variant="lime"
              loading={loading}
              disabled={!imageDataUrl}
              onClick={() => void analyzeImage()}
            >
              Inspect Visual
            </OmniMetalButton>
          </div>
        </OmniGlassPanel>

        <OmniGlassPanel className="p-4 space-y-3 text-xs">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Visual Explanation & Suggested Next Steps
          </h2>
          {!analysis ? (
            <p className="text-[#94A4AE]">
              Upload a screenshot or snap a shared frame, then run Inspect Visual to view AI optical diagnostics.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-[#080C10] border border-white/10 leading-relaxed text-[#F2F6F8]">
                {analysis.visualExplanation}
              </div>
              <div>
                <p className="font-mono-tech text-[10px] text-[#58DFFF] uppercase mb-1">
                  Detected Interface Elements
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.detectedElements?.map((el, i) => (
                    <span key={i} className="px-2 py-0.5 rounded bg-[#101820] border border-white/10 text-[11px]">
                      {el}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-mono-tech text-[10px] text-[#B6FF12] uppercase mb-1">
                  Suggested Next Steps
                </p>
                <ul className="space-y-1 text-[#F2F6F8]">
                  {analysis.suggestedNextSteps?.map((st, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#B6FF12] shrink-0 mt-0.5" />
                      <span>{st}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </OmniGlassPanel>
      </div>
    </div>
  );
};

/* ========================================================================== */
/* 4. AI CALL RECEIVER (/agents/call-receiver)                                */
/* ========================================================================== */
export const CallReceiverWorkspace: React.FC = () => {
  const { integrations, navigate, recordMeasuredUsage } = useOmnitrixOS();
  const telephony = integrations.find((i) => i.id === 'int-telephony');

  const [greeting, setGreeting] = useState(
    'Hello, you have reached the Omnitrix Automated Reception desk. Calls may be transcribed for summary.'
  );
  const [escalationRules, setEscalationRules] = useState(
    'Escalate immediately to human operator on billing disputes, security incidents, or explicit request for a human.'
  );
  const [consentRequired, setConsentRequired] = useState(true);
  const [callerText, setCallerText] = useState('');
  const [loading, setLoading] = useState(false);
  const [callHistory, setCallHistory] = useState<
    {
      id: string;
      caller: string;
      reply: string;
      escalated: boolean;
      summary: string;
      timestamp: string;
    }[]
  >([]);

  const testCallPolicy = async () => {
    if (!callerText.trim()) return;
    setLoading(true);
    const started = Date.now();
    try {
      const res = await omnitrixApi.runSpecializedAgent<{
        aiVoiceResponse: string;
        escalated: boolean;
        escalationReason: string;
        callSummary: string;
      }>('call-receiver', {
        callerText: callerText.trim(),
        greeting,
        escalationRules,
      });
      recordMeasuredUsage(190, Date.now() - started);
      setCallHistory((prev) => [
        {
          id: `call-${Date.now()}`,
          caller: callerText.trim(),
          reply: res.aiVoiceResponse,
          escalated: res.escalated,
          summary: res.callSummary,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
      setCallerText('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="amber" className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <AgentSymbolVisual symbol="comms-sphere" size="md" />
          <div>
            <h1 className="font-display text-base font-bold text-[#F2F6F8]">
              AI CALL RECEIVER WORKSPACE
            </h1>
            <p className="text-xs text-[#94A4AE]">
              Voice greeting configuration, human escalation rules & sandbox policy simulator
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <OmniStatusIndicator
            label={
              telephony?.state === 'Connected'
                ? 'Telephony Active'
                : 'Telephony Unconfigured (Sandbox Test Only)'
            }
            tone={telephony?.state === 'Connected' ? 'green' : 'amber'}
          />
          <OmniMetalButton size="sm" onClick={() => navigate('/integrations')}>
            Configure Carrier
          </OmniMetalButton>
        </div>
      </OmniGlassPanel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <OmniGlassPanel className="p-4 space-y-3">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Reception Policy & Consent
          </h2>
          <label className="block">
            <span className="text-[#94A4AE] font-mono-tech text-[10px] uppercase">Disclosed Greeting</span>
            <textarea
              rows={2}
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              className="mt-1 w-full p-2.5 rounded-xl bg-[#080C10] border border-white/15"
            />
          </label>
          <label className="block">
            <span className="text-[#94A4AE] font-mono-tech text-[10px] uppercase">Escalation Rules</span>
            <textarea
              rows={2}
              value={escalationRules}
              onChange={(e) => setEscalationRules(e.target.value)}
              className="mt-1 w-full p-2.5 rounded-xl bg-[#080C10] border border-white/15"
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#080C10] border border-white/10 cursor-pointer">
            <span>Require verbal recording consent disclosure before transcription</span>
            <input
              type="checkbox"
              checked={consentRequired}
              onChange={(e) => setConsentRequired(e.target.checked)}
            />
          </label>
        </OmniGlassPanel>

        <OmniGlassPanel className="p-4 space-y-3">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Sandbox Call Policy Tester & History
          </h2>
          <div className="flex gap-2">
            <input
              value={callerText}
              onChange={(e) => setCallerText(e.target.value)}
              placeholder="Simulate incoming caller speech..."
              className="flex-1 h-9 px-3 rounded-xl bg-[#080C10] border border-white/15"
            />
            <OmniMetalButton
              variant="lime"
              loading={loading}
              disabled={!callerText.trim()}
              onClick={() => void testCallPolicy()}
            >
              <PhoneCall className="w-3.5 h-3.5" /> Test Reply
            </OmniMetalButton>
          </div>
          <div className="space-y-2 max-h-60 overflow-y-auto omni-scroll">
            {callHistory.map((c) => (
              <div key={c.id} className="p-3 rounded-xl bg-[#080C10] border border-white/10 space-y-1">
                <div className="flex justify-between">
                  <span className="font-mono-tech text-[10px] text-[#58DFFF]">
                    Caller: "{c.caller}"
                  </span>
                  <OmniStatusIndicator
                    label={c.escalated ? 'Escalated' : 'Handled'}
                    tone={c.escalated ? 'amber' : 'green'}
                  />
                </div>
                <p className="text-[#F2F6F8]">{c.reply}</p>
                <p className="text-[10px] text-[#94A4AE]">Summary: {c.summary}</p>
              </div>
            ))}
          </div>
        </OmniGlassPanel>
      </div>
    </div>
  );
};
