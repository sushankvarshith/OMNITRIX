import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Mail,
  Mic,
  MicOff,
  Paperclip,
  Power,
  Search,
  Send,
  ShieldAlert,
  Square,
  VolumeX,
} from 'lucide-react';
import { DanerCore3D, type DanerVisualState } from '../components/3d/DanerCore3D';
import {
  OmniApprovalModal,
  OmniMetalButton,
} from '../components/ui/OmniKit';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import { useDaner, type DanerAutomationState } from '../store/DanerContext';
import type { ExecutionMode } from '../types/os';

function getVisualStateLabel(state: DanerVisualState, executionStageLabel: string): string {
  switch (state) {
    case 'deactivated':
      return 'DANER OFFLINE';
    case 'activating':
      return 'INITIALIZING DANER';
    case 'listening':
      return 'LISTENING';
    case 'thinking':
      return 'ANALYZING DIRECTIVE';
    case 'executing':
      return executionStageLabel || 'EXECUTING REQUESTED ACTION...';
    case 'speaking':
      return 'RESPONDING';
    case 'completed':
      return 'COMPLETED';
    case 'error':
      return 'ERROR';
    case 'awaiting_approval':
      return 'AWAITING APPROVAL';
    default:
      return 'DANER ONLINE';
  }
}

function directiveStatusStyle(state: DanerAutomationState): { dot: string; label: string; text: string } {
  if (state === 'COMPLETED') return { dot: 'bg-[#4ADE80]', label: 'Completed', text: 'text-[#4ADE80]' };
  if (state === 'EXECUTING' || state === 'UNDERSTANDING' || state === 'PLANNING' || state === 'SPEAKING') {
    return { dot: 'bg-[#38BDF8]', label: 'Executing', text: 'text-[#38BDF8]' };
  }
  if (state === 'AWAITING_APPROVAL' || state === 'ACTIVATING') {
    return { dot: 'bg-[#FF9D00]', label: 'Pending', text: 'text-[#FFD166]' };
  }
  if (state === 'ERROR') return { dot: 'bg-[#F87171]', label: 'Failed', text: 'text-[#F87171]' };
  if (state === 'CANCELLED' || state === 'DEACTIVATED') {
    return { dot: 'bg-[#94A3B8]', label: 'Canceled', text: 'text-[#94A3B8]' };
  }
  return { dot: 'bg-[#94A3B8]', label: state, text: 'text-[#94A3B8]' };
}

export const DanerWorkspacePage: React.FC<{ reducedMotion?: boolean }> = ({
  reducedMotion = false,
}) => {
  const { devices, executionMode, setExecutionMode, navigate } = useOmnitrixOS();
  const {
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
    connectGmailAppPassword,
    connectGmailOAuth,
    submitCommand,
    handleStopExecution,
    approvePendingTask,
    rejectPendingTask,
    editPendingPlan,
  } = useDaner();

  const [expandedStepIds, setExpandedStepIds] = useState<Record<string, boolean>>({});
  const [expandedDirectives, setExpandedDirectives] = useState<Record<string, boolean>>({});
  const [directiveFilter, setDirectiveFilter] = useState('');
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const [gmailOpen, setGmailOpen] = useState(false);
  const [gmailAddr, setGmailAddr] = useState('');
  const [gmailAppPwd, setGmailAppPwd] = useState('');
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailErr, setGmailErr] = useState('');

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? devices[0];

  const filteredHistory = useMemo(() => {
    const q = directiveFilter.trim().toLowerCase();
    if (!q) return commandHistory;
    return commandHistory.filter(
      (item) =>
        item.command.toLowerCase().includes(q) ||
        item.reply.toLowerCase().includes(q) ||
        (item.toolsUsed ?? []).some((t) => t.toLowerCase().includes(q))
    );
  }, [commandHistory, directiveFilter]);

  const handleSubmitCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDanerActive || !commandInput.trim()) return;
    await submitCommand(commandInput);
  };

  const handleToggleLifecycle = async () => {
    if (lifecycleBusy) return;
    setLifecycleBusy(true);
    try {
      if (isDanerActive) {
        await deactivateDaner();
      } else {
        await activateDaner();
      }
    } finally {
      setLifecycleBusy(false);
    }
  };

  const stateLabel = getVisualStateLabel(visualState, executionStageLabel);

  return (
    <div className="daner-workspace space-y-4 text-[#F1F5F9]">
      {/* TOP CONTROL BAR */}
      <div className="rounded-2xl bg-[#080C12] border border-[#263344] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D131D] hover:bg-[#151E2B] border border-[#263344] text-xs text-[#F1F5F9] cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Back to Dial</span>
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-bold tracking-[0.18em] text-[#F1F5F9]">
                DANER CORE
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono-tech border ${
                  isDanerActive
                    ? 'border-[#4ADE80]/45 bg-[#0D131D] text-[#4ADE80]'
                    : 'border-[#263344] bg-[#0D131D] text-[#94A3B8]'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isDanerActive ? 'bg-[#4ADE80]' : 'bg-[#94A3B8]'}`} />
                {isDanerActive ? 'ONLINE' : 'OFFLINE'}
              </span>
            </div>
            <p className="text-[11px] text-[#94A3B8]">
              Backend: {backendConnected === true ? 'Connected' : backendConnected === false ? 'Unavailable' : 'Connecting...'} · Voice: {activeVoiceLabel}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleToggleLifecycle()}
          disabled={lifecycleBusy}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-display font-semibold tracking-wider cursor-pointer transition-all ${
            isDanerActive
              ? 'border-[#F87171]/50 bg-[#1B1014] hover:bg-[#27151A] text-[#F87171]'
              : 'border-[#FF9D00]/60 bg-[#1C1408] hover:bg-[#281C0B] text-[#FFD166]'
          }`}
        >
          <Power className="w-3.5 h-3.5" />
          <span>{isDanerActive ? 'DEACTIVATE DANER' : 'ACTIVATE DANER'}</span>
        </button>
      </div>

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr_300px] gap-4 items-start">
        {/* LEFT PANE: PREVIOUS DIRECTIVES (High-contrast neutral dark charcoal cards) */}
        <section className="rounded-2xl bg-[#080C12] border border-[#263344] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F1F5F9] uppercase">
              Previous Directives
            </h2>
            <span className="text-[10px] font-mono-tech text-[#94A3B8]">
              {commandHistory.length}
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={directiveFilter}
              onChange={(e) => setDirectiveFilter(e.target.value)}
              placeholder="Search directives..."
              className="w-full h-8 pl-8 pr-3 rounded-xl bg-[#0D131D] border border-[#263344] text-xs text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          {filteredHistory.length === 0 ? (
            <p className="text-xs text-[#94A3B8] py-4 text-center border border-dashed border-[#263344] rounded-xl">
              {commandHistory.length === 0 ? 'No directives issued yet.' : 'No matching directives.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-[470px] overflow-y-auto omni-scroll pr-0.5">
              {filteredHistory.map((item) => {
                const st = directiveStatusStyle(item.state);
                const expanded = Boolean(expandedDirectives[item.id]);
                return (
                  <div
                    key={item.id}
                    className="rounded-xl bg-[#0D131D] hover:bg-[#151E2B] border border-[#263344] transition-colors overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDirectives((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                      }
                      className="w-full text-left p-3 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-[#F1F5F9] leading-snug line-clamp-2">
                          {item.command}
                        </p>
                        {expanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8] shrink-0 mt-0.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0 mt-0.5" />
                        )}
                      </div>
                      <p className="text-[11px] text-[#94A3B8] mt-1 line-clamp-2 leading-relaxed">
                        {item.reply}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[10px] font-mono-tech">
                        <span className={`inline-flex items-center gap-1.5 ${st.text}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                          {st.label}
                        </span>
                        <span className="text-[#94A3B8]">{item.timestamp}</span>
                      </div>
                    </button>

                    {expanded && (
                      <div className="px-3 pb-3 pt-2 border-t border-[#263344] space-y-2 text-[11px]">
                        <p className="text-[#F1F5F9] leading-relaxed whitespace-pre-wrap">
                          {item.reply}
                        </p>
                        {item.toolsUsed && item.toolsUsed.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {item.toolsUsed.map((tool, i) => (
                              <span
                                key={`${tool}-${i}`}
                                className="px-1.5 py-0.5 rounded bg-[#080C12] border border-[#263344] font-mono-tech text-[10px] text-[#38BDF8]"
                              >
                                {tool}
                              </span>
                            ))}
                          </div>
                        )}
                        {item.error && (
                          <p className="text-[#F87171] bg-[#1B1014] border border-[#F87171]/35 rounded-lg p-2">
                            {item.error}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => setCommandInput(item.command)}
                          className="text-[10px] font-mono-tech text-[#FFD166] hover:underline cursor-pointer"
                        >
                          Reuse command
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* CENTER HERO: 3D AMBER-GOLD INTELLIGENCE CORE + CONVERSATIONAL CONTROLS */}
        <section
          className="rounded-2xl bg-[#030508] border border-[#263344] p-5 flex flex-col items-center relative overflow-hidden"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 34%, rgba(255, 157, 0, 0.11) 0%, rgba(8, 12, 18, 0.92) 55%, #030508 100%)',
          }}
        >
          <div className="w-full flex items-center justify-between gap-2 mb-1">
            <span className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#FFD166]">
              {stateLabel}
            </span>
            <span className="text-[11px] font-mono-tech text-[#94A3B8]">
              {runningCount > 0 ? `ACTIVE TASKS: ${runningCount}` : isListening ? 'MIC CAPTURE ACTIVE' : bgVoiceActive ? 'BACKGROUND MIC' : 'STANDBY'}
            </span>
          </div>

          <div className="my-1 flex items-center justify-center">
            <DanerCore3D
              visualState={visualState}
              audioMetricsRef={audioMetricsRef}
              sizeClass="w-64 h-64 sm:w-80 sm:h-80"
              reducedMotion={reducedMotion}
            />
          </div>

           {/* Live Transcript & AI Readout */}
           <div className="w-full mt-2 space-y-2">
             {(isListening || bgVoiceActive || liveTranscript) && (
               <div
                 aria-live="polite"
                 aria-label="DANER live voice input"
                 className="px-3.5 py-2.5 rounded-xl bg-[#0D131D]/90 border border-[#FF9D00]/40 text-xs text-[#FFD166] font-mono-tech"
               >
                 <div className="flex items-center gap-2 mb-1 text-[10px] uppercase tracking-[0.14em] text-[#FFB84D]">
                   <span className={`w-1.5 h-1.5 rounded-full ${isListening || bgVoiceActive ? 'bg-[#4ADE80] animate-pulse' : 'bg-[#94A3B8]'}`} />
                   {bgVoiceActive ? 'Background voice input' : isListening ? 'DANER is receiving your voice' : 'Voice input received'}
                 </div>
                 <div className="text-[#FFD166]">
                   {liveTranscript ? <>Hearing: &ldquo;{liveTranscript}&rdquo;</> : 'Listening… speak now'}
                 </div>
               </div>
             )}
            {errorMessage && (
              <div className="p-3 rounded-xl bg-[#1B1014] border border-[#F87171]/50 text-xs text-[#F87171]">
                {errorMessage}
              </div>
            )}
            <div className="p-3.5 rounded-2xl bg-[#0D131D]/95 border border-[#263344] text-xs text-[#F1F5F9] leading-relaxed">
              {isDanerActive ? activeReply : 'DANER is currently offline. Click ACTIVATE DANER to initialize voice and task execution.'}
            </div>
          </div>

          {/* Voice / Male Tone / Context Bar */}
          <div className="w-full mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-mono-tech text-[#94A3B8]">
              {!isDanerActive
                ? 'DANER Offline — Press ACTIVATE DANER'
                : micOn
                  ? bgVoiceActive
                    ? 'Mic On — Listening continuously (OS Mic)...'
                    : isListening
                      ? 'Mic On — Listening continuously...'
                      : 'Mic On — Ready'
                  : 'Mic Off — Type or turn Mic On'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isSpeaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#FF9D00]/55 bg-[#1C1408] text-[#FFD166] text-[11px] cursor-pointer"
                >
                  <VolumeX className="w-3 h-3" />
                  <span>Stop Speaking</span>
                </button>
              )}
              {runningCount > 0 && (
                <button
                  type="button"
                  onClick={handleStopExecution}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#F87171]/55 bg-[#1B1014] text-[#F87171] text-[11px] cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  <span>Cancel</span>
                </button>
              )}
              {availableVoices.length > 0 && (
                <select
                  aria-label="DANER Male Voice"
                  value={selectedVoiceUri}
                  onChange={(e) => setSelectedVoiceUri(e.target.value)}
                  className="max-w-[175px] px-2 py-1 rounded-lg bg-[#0D131D] border border-[#263344] text-[#94A3B8] text-[11px] focus:outline-none focus:border-[#FF9D00]"
                >
                  {availableVoices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name.replace('Microsoft ', '').replace(' Online (Natural)', ' (Male)')}
                    </option>
                  ))}
                </select>
              )}
               <select
                 aria-label="DANER recognition language"
                 value="en-IN"
                 onChange={() => setVoiceLanguage('en-IN')}
                className="px-2 py-1 rounded-lg bg-[#0D131D] border border-[#263344] text-[#94A3B8] text-[11px] focus:outline-none focus:border-[#58DFFF]"
                 title="DANER uses English for recognition and responses"
               >
                 <option value="en-IN">Voice: English only</option>
               </select>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0D131D] border border-[#263344] text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer">
                <Paperclip className="w-3.5 h-3.5" />
                <span>{attachedFileName ?? 'Attach context'}</span>
                <input
                  type="file"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) setAttachedFileName(file.name);
                  }}
                />
              </label>
            </div>
          </div>

          {/* Command Composer */}
          <form onSubmit={handleSubmitCommand} className="w-full mt-3 flex flex-wrap sm:flex-nowrap items-center gap-2">
            <button
              type="button"
              onClick={toggleMicrophone}
              disabled={!isDanerActive}
              title={micOn ? 'Turn Mic Off' : 'Turn Mic On'}
              className={`shrink-0 inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border text-xs font-medium cursor-pointer transition-colors disabled:opacity-45 ${
                micOn && isDanerActive
                  ? 'border-[#4ADE80]/55 bg-[#0D131D] text-[#4ADE80]'
                  : 'border-[#263344] bg-[#0D131D] text-[#94A3B8]'
              }`}
            >
              {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              <span>{micOn ? 'Mic On' : 'Mic Off'}</span>
            </button>

            <input
              type="text"
              value={commandInput}
              disabled={!isDanerActive}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder={isDanerActive ? "Speak or type command (e.g. 'Open YouTube')..." : 'Activate DANER to send commands...'}
              className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-[#0D131D] border border-[#263344] text-xs text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#FF9D00] disabled:opacity-50"
            />

            <button
              type="submit"
              disabled={!isDanerActive || !commandInput.trim()}
              className="shrink-0 inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#FF9D00] hover:bg-[#FFD166] text-[#030508] font-semibold text-xs cursor-pointer transition-colors disabled:opacity-45"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Execute</span>
            </button>
          </form>
        </section>

        {/* RIGHT PANE: EXECUTION NODES, DEVICE, GMAIL INTEGRATION */}
        <section className="rounded-2xl bg-[#080C12] border border-[#263344] p-4 space-y-4">
          <div>
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F1F5F9] uppercase mb-2">
              Target Device
            </p>
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#0D131D] border border-[#263344] text-xs text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.online ? 'Online' : 'Offline'})
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F1F5F9] uppercase mb-2">
              Execution Mode
            </p>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0D131D] border border-[#263344]">
              {(['cloud', 'local', 'hybrid'] as ExecutionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setExecutionMode(m)}
                  className={`py-1.5 rounded-lg text-[10px] font-display uppercase tracking-wider cursor-pointer transition-all ${
                    executionMode === m
                      ? 'bg-[#FF9D00] text-[#030508] font-bold'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F1F5F9] uppercase">
                Action Plan Nodes
              </h2>
              <span className="text-[10px] font-mono-tech text-[#94A3B8]">{automationState}</span>
            </div>

            {steps.length === 0 ? (
              <div className="p-3.5 rounded-xl border border-dashed border-[#263344] text-xs text-[#94A3B8] text-center">
                Submit a directive to inspect steps, tools, and verification gates.
              </div>
            ) : (
              <div className="space-y-2">
                {steps.map((step, idx) => {
                  const expanded = Boolean(expandedStepIds[step.id]);
                  const toneDot =
                    step.status === 'Verified'
                      ? 'bg-[#4ADE80]'
                      : step.status === 'Waiting for approval'
                        ? 'bg-[#FF9D00]'
                        : step.status === 'Failed'
                          ? 'bg-[#F87171]'
                          : 'bg-[#38BDF8]';
                  return (
                    <div key={step.id} className="rounded-xl bg-[#0D131D] border border-[#263344] overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedStepIds((prev) => ({ ...prev, [step.id]: !prev[step.id] }))
                        }
                        className="w-full p-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#151E2B]"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#F1F5F9] truncate">
                            {idx + 1}. {step.title}
                          </p>
                          <div className="mt-1 flex items-center gap-1.5 text-[10px] font-mono-tech text-[#94A3B8]">
                            <span className={`w-1.5 h-1.5 rounded-full ${toneDot}`} />
                            <span>{step.status}</span>
                          </div>
                        </div>
                        {expanded ? (
                          <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                        )}
                      </button>
                      {expanded && (
                        <div className="px-3 pb-3 pt-1.5 border-t border-[#263344] text-[11px] space-y-1.5">
                          <p className="text-[#94A3B8]">
                            <strong className="text-[#F1F5F9]">Purpose:</strong> {step.purpose}
                          </p>
                          <p className="font-mono-tech text-[#38BDF8]">Tool: {step.tool}</p>
                          {step.output && (
                            <div className="p-2 rounded-lg bg-[#080C12] border border-[#263344] text-[#F1F5F9]">
                              {step.output}
                            </div>
                          )}
                          {step.error && (
                            <div className="p-2 rounded-lg bg-[#1B1014] border border-[#F87171]/40 text-[#F87171]">
                              {step.error}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {automationState === 'AWAITING_APPROVAL' && approvalPayload && (
              <OmniMetalButton
                variant="lime"
                className="w-full mt-2"
                onClick={() => setApprovalModalOpen(true)}
              >
                <ShieldAlert className="w-4 h-4" /> Review Pending Approval
              </OmniMetalButton>
            )}
          </div>

          {selectedTools.length > 0 && (
            <div>
              <p className="font-mono-tech text-[10px] text-[#94A3B8] uppercase mb-1.5">
                Selected Tools & Permissions
              </p>
              <div className="flex flex-wrap gap-1">
                {[...selectedTools, ...requiredPerms].map((item, idx) => (
                  <span
                    key={`${item}-${idx}`}
                    className="px-2 py-0.5 rounded bg-[#0D131D] border border-[#263344] font-mono-tech text-[10px] text-[#94A3B8]"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Gmail Integration */}
          <div className="pt-2 border-t border-[#263344]">
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F1F5F9] uppercase mb-2">
              Gmail Connection
            </p>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono-tech text-[#94A3B8]">
                {gmailStatus?.connected ? `Connected (${gmailStatus.mode})` : 'Not connected'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setGmailOpen((v) => !v);
                  setGmailErr('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D131D] border border-[#263344] text-[10px] text-[#38BDF8] hover:border-[#FF9D00] cursor-pointer"
              >
                <Mail className="w-3 h-3" />
                <span>{gmailStatus?.connected ? 'Manage' : 'Connect Gmail'}</span>
              </button>
            </div>
            {gmailOpen && (
              <div className="mt-2 p-2.5 rounded-xl bg-[#0D131D] border border-[#263344] space-y-2 text-[11px]">
                {gmailStatus?.oauth_client_available && (
                  <OmniMetalButton
                    size="sm"
                    variant="cobalt"
                    loading={gmailBusy}
                    className="w-full"
                    onClick={() => {
                      setGmailBusy(true);
                      setGmailErr('');
                      void connectGmailOAuth()
                        .then(() => setGmailOpen(false))
                        .catch((e) => setGmailErr(e instanceof Error ? e.message : 'OAuth failed.'))
                        .finally(() => setGmailBusy(false));
                    }}
                  >
                    Sign in with Google (OAuth2)
                  </OmniMetalButton>
                )}
                <input
                  type="email"
                  value={gmailAddr}
                  onChange={(e) => setGmailAddr(e.target.value)}
                  placeholder="Gmail address"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#080C12] border border-[#263344] text-[11px] text-[#F1F5F9]"
                />
                <input
                  type="password"
                  value={gmailAppPwd}
                  onChange={(e) => setGmailAppPwd(e.target.value)}
                  placeholder="16-char Google App Password"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#080C12] border border-[#263344] text-[11px] text-[#F1F5F9]"
                />
                {gmailErr && <p className="text-[10px] text-[#F87171]">{gmailErr}</p>}
                <OmniMetalButton
                  size="sm"
                  variant="cobalt"
                  loading={gmailBusy}
                  disabled={!gmailAddr.trim() || !gmailAppPwd.trim()}
                  className="w-full"
                  onClick={() => {
                    setGmailBusy(true);
                    setGmailErr('');
                    void connectGmailAppPassword(gmailAddr.trim(), gmailAppPwd.trim())
                      .then(() => {
                        setGmailOpen(false);
                        setGmailAppPwd('');
                      })
                      .catch((e) => setGmailErr(e instanceof Error ? e.message : 'Connection failed.'))
                      .finally(() => setGmailBusy(false));
                  }}
                >
                  Save & Connect Gmail
                </OmniMetalButton>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Smoked-Glass Approval Gate Modal */}
      {approvalPayload && (
        <OmniApprovalModal
          open={approvalModalOpen}
          proposedAction={approvalPayload.proposedAction}
          targetResource={approvalPayload.targetResource}
          recipient={approvalPayload.affectedRecipient}
          dataAccessed={approvalPayload.dataAccessed}
          requiredPermissions={approvalPayload.requiredPermissions}
          expectedResult={approvalPayload.expectedResult}
          riskExplanation={approvalPayload.riskExplanation}
          onApprove={approvePendingTask}
          onReject={rejectPendingTask}
          onEditPlan={editPendingPlan}
        />
      )}
    </div>
  );
};
