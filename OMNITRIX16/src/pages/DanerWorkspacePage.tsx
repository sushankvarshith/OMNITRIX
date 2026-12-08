import { staticDemo } from '../services/demoMode';
import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Mail,
  Mic,
  MicOff,
  Paperclip,
  Send,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { OmniCore3D } from '../components/3d/OmniCore3D';
import {
  OmniApprovalModal,
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
} from '../components/ui/OmniKit';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import { useDaner } from '../store/DanerContext';
import type { ExecutionMode } from '../types/os';

export const DanerWorkspacePage: React.FC<{ reducedMotion?: boolean }> = ({
  reducedMotion = false,
}) => {
  const { devices, executionMode, setExecutionMode } = useOmnitrixOS();
  const {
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
    connectGmailAppPassword,
    connectGmailOAuth,
    submitCommand,
    handleStopExecution,
    approvePendingTask,
    rejectPendingTask,
    editPendingPlan,
  } = useDaner();

  const [expandedStepIds, setExpandedStepIds] = useState<Record<string, boolean>>({});
  const [gmailOpen, setGmailOpen] = useState(false);
  const [gmailAddr, setGmailAddr] = useState('');
  const [gmailAppPwd, setGmailAppPwd] = useState('');
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailErr, setGmailErr] = useState('');
  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) ?? devices[0];

  const handleSubmitCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCommand(commandInput);
  };

  const stateTone =
    automationState === 'AWAITING_APPROVAL'
      ? 'amber'
      : automationState === 'ERROR'
        ? 'red'
        : automationState === 'COMPLETED' || automationState === 'EXECUTING' || automationState === 'LISTENING'
          ? 'green'
          : 'blue';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr_320px] gap-4 items-start">
        {/* LEFT PANE: History, Capabilities, Selected Device */}
        <OmniGlassPanel className="p-4 space-y-4">
          <div>
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase mb-2">
              Target Device
            </p>
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs text-[#F2F6F8] focus:outline-none focus:border-[#008CFF]"
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.online ? 'Online' : 'Offline'})
                </option>
              ))}
            </select>
            {selectedDevice && !selectedDevice.online && (
              <p className="text-[11px] text-[#FFB547] mt-1.5 leading-snug">
                {selectedDevice.unavailableReason ||
                  'Offline: Only cloud planning steps can execute.'}
              </p>
            )}
          </div>

          <div>
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase mb-2">
              DANER Automation State
            </p>
            <div className="flex items-center gap-2">
              <OmniStatusIndicator label={automationState.replace('_', ' ')} tone={stateTone} />
              <span className="text-[10px] font-mono-tech text-[#94A4AE]">
                {runningCount > 0 ? `PARALLEL (${runningCount})` : automationState}
              </span>
            </div>
          </div>

          <div>
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase mb-2">
              Available Capabilities
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(selectedDevice?.capabilities ?? []).map((cap) => (
                <span
                  key={cap}
                  className="px-2 py-0.5 rounded-md bg-[#080C10] border border-[#008CFF]/35 font-mono-tech text-[10px] text-[#58DFFF]"
                >
                  {cap}
                </span>
              ))}
            </div>
          </div>

          <div>
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase mb-2">
              Gmail Connection
            </p>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono-tech text-[#94A4AE]">
                {gmailStatus?.connected ? `Connected (${gmailStatus.mode})` : 'Not connected'}
              </span>
              <button
                type="button"
                disabled={staticDemo}
                onClick={() => {
                  if (!staticDemo) setGmailOpen((v) => !v);
                  setGmailErr('');
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#080C10] border border-[#008CFF]/40 text-[10px] text-[#58DFFF] hover:border-[#B6FF12] cursor-pointer"
              >
                <Mail className="w-3 h-3" />
                <span>{staticDemo ? 'Unavailable in demo' : gmailStatus?.connected ? 'Manage' : 'Connect Gmail'}</span>
              </button>
            </div>
            {gmailOpen && (
              <div className="mt-2 p-2.5 rounded-xl bg-[#080C10]/95 border border-white/12 space-y-2 text-[11px]">
                {gmailStatus?.oauth_client_available && (
                  <OmniMetalButton
                    size="sm"
                    variant="lime"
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
                  aria-label="Gmail address"
                  value={gmailAddr}
                  onChange={(e) => setGmailAddr(e.target.value)}
                  placeholder="Gmail address"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#05080C] border border-white/15 text-[11px] text-[#F2F6F8]"
                />
                <input
                  type="password"
                  aria-label="Google app password"
                  value={gmailAppPwd}
                  onChange={(e) => setGmailAppPwd(e.target.value)}
                  placeholder="16-char Google App Password"
                  className="w-full h-8 px-2.5 rounded-lg bg-[#05080C] border border-white/15 text-[11px] text-[#F2F6F8]"
                />
                {gmailErr && <p className="text-[10px] text-[#FF7A7A]">{gmailErr}</p>}
                <OmniMetalButton
                  size="sm"
                  variant="lime"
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

          <div>
            <p className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase mb-2">
              Previous Directives
            </p>
            {commandHistory.length === 0 ? (
              <p className="text-[11px] text-[#94A4AE]">No directives issued in this session yet.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto omni-scroll">
                {commandHistory.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCommandInput(item.command)}
                    className="w-full text-left p-2.5 rounded-xl bg-[#080C10]/85 border border-white/8 hover:border-[#B6FF12]/50 text-xs cursor-pointer"
                  >
                    <p className="text-[#F2F6F8] truncate font-medium">{item.command}</p>
                    <p className="text-[10px] font-mono-tech text-[#94A4AE] mt-0.5">
                      {item.timestamp} · {item.state}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </OmniGlassPanel>

        {/* CENTER PANE: Holographic 3D Core, Reactive Voice Wave, Response & Composer */}
        <OmniGlassPanel accent={stateTone === 'amber' ? 'amber' : stateTone === 'red' ? 'red' : 'lime'} className="p-5 flex flex-col items-center">
          <div className="w-full flex items-center justify-between gap-2 mb-2">
            <div>
              <h1 className="font-display text-sm sm:text-base font-bold tracking-[0.18em] text-[#F2F6F8]">
                DANER INTELLIGENCE CORE
              </h1>
              <p className="text-[11px] text-[#94A4AE]">
                Persistent Voice & Concurrent Action Orchestrator
              </p>
            </div>
            <OmniStatusIndicator label={automationState.replace('_', ' ').toUpperCase()} tone={stateTone} />
          </div>

          {/* 3D Holographic Core */}
          <div className="relative flex flex-col items-center justify-center my-1">
            <OmniCore3D
              variant="daner"
              danerState={automationState.toLowerCase() as any}
              sizeClass="w-56 h-56 sm:w-64 sm:h-64"
              reducedMotion={reducedMotion}
            />

            {/* Reactive Voice Wave Strip */}
            <div className="flex items-end justify-center gap-1 h-7 -mt-3">
              {Array.from({ length: 18 }).map((_, i) => {
                const active =
                  isListening ||
                  bgVoiceActive ||
                  runningCount > 0 ||
                  automationState === 'EXECUTING' ||
                  automationState === 'PLANNING' ||
                  automationState === 'UNDERSTANDING' ||
                  automationState === 'VERIFYING';
                const heightPx = active
                  ? 8 + ((i * 11) % 20)
                  : automationState === 'AWAITING_APPROVAL'
                    ? 10
                    : 4;
                return (
                  <span
                    key={i}
                    className={`w-1 rounded-full transition-all duration-200 ${
                      automationState === 'AWAITING_APPROVAL'
                        ? 'bg-[#FFB547]'
                        : automationState === 'ERROR'
                          ? 'bg-[#FF4545]'
                          : 'bg-[#B6FF12]'
                    }`}
                    style={{ height: `${heightPx}px`, opacity: active ? 0.95 : 0.45 }}
                  />
                );
              })}
            </div>
          </div>

          {/* AI Response & Error Readout */}
          <div className="w-full mt-3 space-y-2">
            {errorMessage && (
              <div className="p-3 rounded-xl bg-[#24090B]/85 border border-[#FF4545]/55 text-xs text-[#FFD2D2]">
                {errorMessage}
              </div>
            )}
            <div role="status" aria-live="polite" className="p-3.5 rounded-2xl bg-[#080C10]/90 border border-white/12 text-xs text-[#F2F6F8] leading-relaxed">
              {activeReply}
            </div>
          </div>

          {/* Voice Status & Tone Bar */}
          <div className="w-full mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-mono-tech text-[#94A4AE]">
              {liveTranscript
                ? `Hearing: "${liveTranscript}"`
                : micOn
                  ? bgVoiceActive
                    ? 'Mic On — Listening continuously (OS Mic)...'
                    : isListening
                      ? 'Mic On — Listening continuously across OMNITRIX...'
                      : 'Mic On — Ready'
                  : 'Mic Off — Type or turn Mic On'}
            </span>
            <div className="flex items-center gap-2">
              {availableVoices.length > 0 && (
                <select
                  aria-label="DANER Voice Tone"
                  value={selectedVoiceUri}
                  onChange={(e) => setSelectedVoiceUri(e.target.value)}
                  className="max-w-[175px] px-2 py-1 rounded-lg bg-[#080C10] border border-white/12 text-[#94A4AE] text-[11px] focus:outline-none focus:border-[#B6FF12]"
                >
                  {availableVoices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name.replace('Microsoft ', '').replace(' Online (Natural)', ' (Natural)')}
                    </option>
                  ))}
                </select>
              )}
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#080C10] border border-white/12 text-[#94A4AE] hover:text-white cursor-pointer">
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
          <form onSubmit={handleSubmitCommand} className="w-full mt-3 flex items-center gap-2">
            <OmniMetalButton
              variant={micOn ? 'lime' : 'gunmetal'}
              onClick={toggleMicrophone}
              title={micOn ? 'Turn Mic Off' : 'Turn Mic On'}
            >
              {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              <span>{micOn ? 'Mic On' : 'Mic Off'}</span>
            </OmniMetalButton>
            <input
              type="text"
              aria-label="Command for DANER"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder="Speak or type any command (e.g. 'Open YouTube', 'Check battery')..."
              className="flex-1 h-10 px-4 rounded-xl bg-[#080C10]/95 border border-[#008CFF]/45 text-xs text-[#F2F6F8] placeholder:text-[#94A4AE] focus:outline-none focus:border-[#B6FF12]"
            />
            <OmniMetalButton
              type="submit"
              variant="lime"
              disabled={!commandInput.trim()}
            >
              <Send className="w-3.5 h-3.5" /> Execute
            </OmniMetalButton>
            {runningCount > 0 && (
              <OmniMetalButton variant="danger" onClick={handleStopExecution}>
                <Square className="w-3.5 h-3.5" /> Stop
              </OmniMetalButton>
            )}
          </form>
        </OmniGlassPanel>

        {/* RIGHT PANE: Generated Action Plan Tree, Mode, Permissions, Stop */}
        <OmniGlassPanel className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase">
              Action Plan Nodes
            </h2>
            {activeTaskId && runningCount > 0 && (
              <OmniMetalButton size="sm" variant="danger" onClick={handleStopExecution}>
                Stop
              </OmniMetalButton>
            )}
          </div>

          {/* Mode Selector */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#080C10] border border-white/10">
            {(['cloud', 'local', 'hybrid'] as ExecutionMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setExecutionMode(m)}
                className={`py-1.5 rounded-lg text-[10px] font-display uppercase tracking-wider cursor-pointer transition-all ${
                  executionMode === m
                    ? 'bg-[#B6FF12] text-[#05080B] font-bold'
                    : 'text-[#94A4AE] hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {steps.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-white/12 text-xs text-[#94A4AE] text-center">
              Submit a directive to inspect the step-by-step execution graph, required tools, and approval gates.
            </div>
          ) : (
            <div className="space-y-2">
              {steps.map((step, idx) => {
                const expanded = Boolean(expandedStepIds[step.id]);
                const tone =
                  step.status === 'Verified'
                    ? 'green'
                    : step.status === 'Waiting for approval'
                      ? 'amber'
                      : step.status === 'Failed'
                        ? 'red'
                        : step.status === 'Running'
                          ? 'blue'
                          : 'silver';
                return (
                  <div
                    key={step.id}
                    className="rounded-xl bg-[#080C10]/90 border border-white/12 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedStepIds((prev) => ({ ...prev, [step.id]: !prev[step.id] }))
                      }
                      className="w-full p-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#101820]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#F2F6F8] truncate">
                          {idx + 1}. {step.title}
                        </p>
                        <div className="mt-1">
                          <OmniStatusIndicator label={step.status} tone={tone} />
                        </div>
                      </div>
                      {expanded ? (
                        <ChevronDown className="w-4 h-4 text-[#94A4AE] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#94A4AE] shrink-0" />
                      )}
                    </button>
                    {expanded && (
                      <div className="px-3 pb-3 pt-1 border-t border-white/8 text-[11px] space-y-1.5">
                        <p className="text-[#94A4AE]">
                          <strong className="text-[#F2F6F8]">Purpose:</strong> {step.purpose}
                        </p>
                        <p className="font-mono-tech text-[#58DFFF]">Tool: {step.tool}</p>
                        {step.output && (
                          <div className="p-2 rounded-lg bg-[#081A0E]/80 border border-[#A6FF36]/30 text-[#D8FFAA]">
                            {step.output}
                          </div>
                        )}
                        {step.error && (
                          <div className="p-2 rounded-lg bg-[#24090B]/80 border border-[#FF4545]/40 text-[#FFB5B5]">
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
              className="w-full"
              onClick={() => setApprovalModalOpen(true)}
            >
              <ShieldAlert className="w-4 h-4" /> Review Pending Approval
            </OmniMetalButton>
          )}

          {selectedTools.length > 0 && (
            <div>
              <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase mb-1.5">
                Selected Tools & Permissions
              </p>
              <div className="flex flex-wrap gap-1">
                {[...selectedTools, ...requiredPerms].map((item, idx) => (
                  <span
                    key={`${item}-${idx}`}
                    className="px-2 py-0.5 rounded bg-[#101820] border border-white/10 font-mono-tech text-[10px] text-[#94A4AE]"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}
        </OmniGlassPanel>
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
