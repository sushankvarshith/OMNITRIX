import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Play,
  Save,
  ShieldCheck,
  Sparkles,
  Upload,
  Link2,
  X,
} from 'lucide-react';
import { EXPLORE_AGENT_CATALOG } from '../data/osSeedData';
import { omnitrixApi } from '../services/omnitrixApi';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { AgentRecord, AgentSymbolId, ExecutionMode } from '../types/os';
import { AgentSymbolVisual } from '../components/ui/AgentSymbols';
import {
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';

const WORKFLOW_STAGES = [
  'Prompt',
  'Generate',
  'Edit',
  'Validate',
  'Permissions',
  'Test',
  'Save Version',
  'Activate',
  'Export',
];

const GENERATION_STEPS = [
  'Analyzing requirements',
  'Designing agent configuration',
  'Resolving capabilities',
  'Checking permissions',
  'Preparing validation',
];

const CONFIG_SECTIONS = [
  'Instructions',
  'Model',
  'Tools',
  'Knowledge',
  'Memory Policy',
  'Execution',
  'Limits',
  'Permissions',
] as const;

function createBlankAgent(): AgentRecord {
  return {
    id: `agt-${Date.now().toString(36)}`,
    name: 'Untitled Intelligence',
    description: 'Custom OMNITRIX modular agent.',
    symbol: 'dna-core',
    systemInstructions: 'You are a helpful, precise OMNITRIX specialist agent.',
    modelProvider: 'Google Gemini',
    model: 'gemini-4-hydrogen',
    enabledTools: ['structured-analysis'],
    knowledgeIds: [],
    supportedPlatforms: ['Web Cloud'],
    executionMode: 'cloud',
    memoryPolicy: 'session',
    maxSteps: 6,
    timeoutSec: 60,
    permissions: ['ai.reasoning.standard'],
    status: 'Draft',
    currentVersion: '0.1.0',
    versions: [],
    installedDeviceIds: [],
    lastActivityAt: null,
    logs: [],
  };
}

export const AgentStudioPage: React.FC = () => {
  const {
    upsertAgent,
    publishAgentVersion,
    updateAgentStatus,
    buildAgentPackage,
    knowledgeDocs,
    navigate,
    recordMeasuredUsage,
  } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const [mode, setMode] = useState<'prompt' | 'generating' | 'editor'>('prompt');
  const [promptText, setPromptText] = useState('');
  const [referenceUrlsText, setReferenceUrlsText] = useState('');
  const [referenceFiles, setReferenceFiles] = useState<{ name: string; content: string }[]>([]);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const [genStepIdx, setGenStepIdx] = useState(0);
  const [genError, setGenError] = useState<string | null>(null);

  const [draft, setDraft] = useState<AgentRecord>(createBlankAgent);
  const [activeSection, setActiveSection] =
    useState<(typeof CONFIG_SECTIONS)[number]>('Instructions');
  const [workflowIdx, setWorkflowIdx] = useState(0);
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [newToolInput, setNewToolInput] = useState('');
  const [newPermInput, setNewPermInput] = useState('');

  // Bottom restricted test console
  const [testInput, setTestInput] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [testLogs, setTestLogs] = useState<string[]>([]);

  const handleGenerateFromPrompt = async () => {
    if (!promptText.trim()) return;
    setGenError(null);
    setMode('generating');
    setGenStepIdx(0);

    const timer = window.setInterval(() => {
      setGenStepIdx((i) => (i < GENERATION_STEPS.length - 1 ? i + 1 : i));
    }, 380);

    try {
      const started = Date.now();
      const generated = await omnitrixApi.generateAgent({
        prompt: promptText.trim(),
        references: referenceFiles,
        referenceUrls: referenceUrlsText.split(/\r?\n/).map((url) => url.trim()).filter(Boolean),
      });
      recordMeasuredUsage(260, Date.now() - started);

      const validSymbols = new Set<AgentSymbolId>([
        'orbital-research',
        'neural-tutor',
        'optical-sensor',
        'comms-sphere',
        'dna-core',
        'quantum-shield',
      ]);

      setDraft({
        ...createBlankAgent(),
        name: generated.name || 'Custom Intelligence',
        description: generated.description || promptText.trim(),
        symbol: validSymbols.has(generated.symbol as AgentSymbolId)
          ? (generated.symbol as AgentSymbolId)
          : 'dna-core',
        systemInstructions: generated.systemInstructions || promptText.trim(),
        model:
          generated.model === 'gemini-3.1-flash-lite'
            ? 'gemini-3.1-flash-lite'
            : 'gemini-4-hydrogen',
        executionMode: (['cloud', 'local', 'hybrid'].includes(generated.executionMode)
          ? generated.executionMode
          : 'cloud') as ExecutionMode,
        memoryPolicy: generated.memoryPolicy ?? 'session',
        maxSteps: Math.max(1, Math.min(20, generated.maxSteps || 6)),
        timeoutSec: Math.max(10, Math.min(300, generated.timeoutSec || 60)),
        enabledTools: generated.enabledTools?.length ? generated.enabledTools : ['reasoning-core'],
        permissions: generated.permissions?.length
          ? generated.permissions
          : ['ai.reasoning.standard'],
      });
      setValidationIssues(generated.validationNotes ?? []);
      setWorkflowIdx(2);
      setMode('editor');
    } catch (err: unknown) {
      setGenError(err instanceof Error ? err.message : 'Generation failed.');
      setMode('prompt');
    } finally {
      window.clearInterval(timer);
    }
  };

  const handleLoadTemplate = (tplId: string) => {
    const tpl = EXPLORE_AGENT_CATALOG.find((t) => t.id === tplId);
    if (!tpl) return;
    setDraft({
      ...createBlankAgent(),
      name: `${tpl.name} Custom`,
      description: tpl.tagline,
      symbol: tpl.symbol,
      systemInstructions: tpl.defaultInstructions,
      enabledTools: [...tpl.defaultTools],
      permissions: [...tpl.requiredPermissions],
      executionMode: tpl.executionModes[0] ?? 'cloud',
      sourceTemplateId: tpl.id,
    });
    setWorkflowIdx(2);
    setMode('editor');
  };

  const runValidation = () => {
    const issues: string[] = [];
    if (!draft.name.trim()) issues.push('Agent name is required.');
    if (draft.systemInstructions.trim().length < 20)
      issues.push('System instructions should be at least 20 characters.');
    if (draft.executionMode === 'local' && !draft.permissions.includes('runtime.local.execute'))
      issues.push('Local execution mode typically requires runtime.local.execute permission.');
    setValidationIssues(issues);
    setWorkflowIdx(Math.max(workflowIdx, 3));
    pushToast(
      issues.length === 0 ? 'Configuration validated with zero blockers.' : `${issues.length} notice(s) found.`,
      issues.length === 0 ? 'green' : 'amber'
    );
    return issues.length === 0;
  };

  const handleRunTest = async () => {
    if (!testInput.trim()) return;
    setIsTesting(true);
    setTestLogs((l) => [`[${new Date().toLocaleTimeString()}] Starting restricted sandbox test...`, ...l]);
    try {
      const res = await omnitrixApi.testAgent({
        agentName: draft.name,
        systemInstructions: draft.systemInstructions,
        model: draft.model,
        tools: draft.enabledTools,
        testInput: testInput.trim(),
      });
      recordMeasuredUsage(Math.ceil((testInput.length + res.output.length) / 4), res.latencyMs);
      setTestOutput(res.output);
      setDraft((d) => ({ ...d, status: d.status === 'Draft' ? 'Tested' : d.status }));
      setWorkflowIdx(Math.max(workflowIdx, 5));
      setTestLogs((l) => [
        `[${new Date().toLocaleTimeString()}] Verified response in ${res.latencyMs}ms via ${res.model}.`,
        ...l,
      ]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Test failed';
      setTestLogs((l) => [`[ERROR] ${msg}`, ...l]);
    } finally {
      setIsTesting(false);
    }
  };

  if (mode === 'prompt') {
    return (
      <OmniGlassPanel accent="lime" className="p-6 sm:p-10 max-w-4xl mx-auto w-full space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="w-20 h-20 rounded-full omni-orb-capsule-active border border-[#B6FF12]/70 flex items-center justify-center mb-4">
            <Sparkles className="w-8 h-8 text-[#B6FF12]" />
          </div>
          <h1 className="font-display text-lg sm:text-2xl font-bold tracking-wider text-[#F2F6F8]">
            Describe the intelligence you want to create.
          </h1>
          <p className="text-xs text-[#94A4AE] mt-2 max-w-xl">
            OMNITRIX Studio synthesizes system instructions, tool declarations, memory policies, and safety permissions into an editable engineering blueprint.
          </p>
        </div>

        {genError && (
          <div className="p-3 rounded-xl bg-[#24090B] border border-[#FF4545]/55 text-xs text-[#FFD0D0]">
            {genError}
          </div>
        )}

        <textarea
          rows={4}
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          placeholder="Example: Create an AI agent that researches technical topics, compares reliable sources, and generates structured reports with citations."
          className="w-full p-4 rounded-2xl bg-[#080C10]/95 border border-[#008CFF]/45 text-sm text-[#F2F6F8] placeholder:text-[#94A4AE] focus:outline-none focus:border-[#B6FF12]"
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-[#080C10]/80 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F2F6F8]">
              <Upload className="w-4 h-4 text-[#B6FF12]" /> Add reference files
            </div>
            <p className="text-[11px] text-[#94A4AE]">Text, Markdown, PDF-free source files, JSON, CSV, or code · max 5 files, 100 KB each.</p>
            <input
              type="file"
              multiple
              accept=".txt,.md,.markdown,.json,.csv,.html,.htm,.xml,.yaml,.yml,.js,.jsx,.ts,.tsx,.py,.go,.rs,.java,.css,.sql,.sh,.toml"
              onChange={async (event) => {
                setReferenceError(null);
                const selected = Array.from(event.target.files ?? []);
                if (selected.length + referenceFiles.length > 5) {
                  setReferenceError('You can add up to five files.');
                  event.target.value = '';
                  return;
                }
                try {
                  const additions = await Promise.all(selected.map(async (file) => {
                    if (file.size > 100_000) throw new Error(`${file.name} exceeds the 100 KB limit.`);
                    return { name: file.name, content: await file.text() };
                  }));
                  setReferenceFiles((current) => [...current, ...additions]);
                } catch (error) {
                  setReferenceError(error instanceof Error ? error.message : 'Unable to read reference file.');
                }
                event.target.value = '';
              }}
              className="block w-full text-[11px] text-[#94A4AE] file:mr-3 file:rounded-lg file:border-0 file:bg-[#17212A] file:px-3 file:py-2 file:text-xs file:text-[#F2F6F8]"
            />
            {referenceFiles.map((file) => (
              <div key={`${file.name}-${file.content.length}`} className="flex items-center justify-between gap-2 text-xs text-[#D9E2E8]">
                <span className="truncate">{file.name}</span>
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setReferenceFiles((items) => items.filter((item) => item !== file))} className="text-[#94A4AE] hover:text-white"><X className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
          <label className="rounded-2xl border border-white/10 bg-[#080C10]/80 p-4 space-y-3">
            <span className="flex items-center gap-2 text-xs font-semibold text-[#F2F6F8]">
              <Link2 className="w-4 h-4 text-[#B6FF12]" /> Website or GitHub references
            </span>
            <span className="block text-[11px] text-[#94A4AE]">One public HTTPS URL per line · GitHub repositories use their README; file links import that file.</span>
            <textarea
              rows={3}
              value={referenceUrlsText}
              onChange={(event) => setReferenceUrlsText(event.target.value)}
              placeholder={'https://github.com/owner/repository\nhttps://docs.example.com/guide'}
              className="w-full resize-y rounded-xl border border-[#008CFF]/35 bg-[#05090D] p-3 text-xs text-[#F2F6F8] placeholder:text-[#65727C] focus:outline-none focus:border-[#B6FF12]"
            />
          </label>
        </div>
        {(referenceError || genError) && (
          <div className="p-3 rounded-xl bg-[#24090B] border border-[#FF4545]/55 text-xs text-[#FFD0D0]">
            {referenceError || genError}
          </div>
        )}
        <p className="text-[10px] text-[#7F8D97]">References are imported as untrusted context. Private repositories and arbitrary code execution are not supported.</p>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono-tech text-[#94A4AE]">Or start from template:</span>
            {EXPLORE_AGENT_CATALOG.map((tpl) => (
              <OmniMetalButton
                key={tpl.id}
                size="sm"
                variant="gunmetal"
                onClick={() => handleLoadTemplate(tpl.id)}
              >
                {tpl.name}
              </OmniMetalButton>
            ))}
          </div>
          <OmniMetalButton
            variant="lime"
            size="lg"
            disabled={!promptText.trim()}
            onClick={() => void handleGenerateFromPrompt()}
          >
            <Sparkles className="w-4 h-4" /> Create from Natural Language
          </OmniMetalButton>
        </div>
      </OmniGlassPanel>
    );
  }

  if (mode === 'generating') {
    return (
      <OmniGlassPanel accent="blue" className="p-8 max-w-xl mx-auto w-full text-center space-y-5">
        <h2 className="font-display text-base font-bold tracking-[0.18em] text-[#B6FF12] uppercase">
          Synthesizing Agent Architecture
        </h2>
        <div className="space-y-2.5 text-left">
          {GENERATION_STEPS.map((label, i) => (
            <div
              key={label}
              className={`flex items-center justify-between p-3 rounded-xl border text-xs ${
                i <= genStepIdx
                  ? 'bg-[#0C1D14] border-[#B6FF12]/50 text-[#F2F6F8]'
                  : 'bg-[#080C10] border-white/10 text-[#94A4AE]'
              }`}
            >
              <span>{label}</span>
              <OmniStatusIndicator
                label={i < genStepIdx ? 'Done' : i === genStepIdx ? 'Active' : 'Queued'}
                tone={i < genStepIdx ? 'green' : i === genStepIdx ? 'blue' : 'silver'}
              />
            </div>
          ))}
        </div>
      </OmniGlassPanel>
    );
  }

  return (
    <div className="space-y-4">
      {/* Workflow Progression Header & Action Bar */}
      <OmniGlassPanel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AgentSymbolVisual symbol={draft.symbol} size="sm" animated={false} />
            <div>
              <h1 className="font-display text-sm font-bold text-[#F2F6F8] tracking-wider">
                {draft.name}
              </h1>
              <p className="text-[11px] font-mono-tech text-[#94A4AE]">
                v{draft.currentVersion} · {draft.status} · {draft.executionMode.toUpperCase()}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <OmniMetalButton
              size="sm"
              variant="gunmetal"
              onClick={() => {
                upsertAgent(draft);
                pushToast('Draft saved to My Agents Vault.', 'blue');
              }}
            >
              <Save className="w-3.5 h-3.5" /> Save Draft
            </OmniMetalButton>
            <OmniMetalButton size="sm" variant="cobalt" onClick={runValidation}>
              <ShieldCheck className="w-3.5 h-3.5" /> Validate
            </OmniMetalButton>
            <OmniMetalButton
              size="sm"
              variant="gunmetal"
              onClick={() => {
                upsertAgent(draft);
                publishAgentVersion(draft.id, 'Studio engineering release');
                setWorkflowIdx(6);
                pushToast('Immutable version locked in Vault.', 'green');
              }}
            >
              Save Version
            </OmniMetalButton>
            <OmniMetalButton
              size="sm"
              variant="lime"
              onClick={() => {
                if (!runValidation()) return;
                upsertAgent({ ...draft, status: 'Cloud Activated' });
                updateAgentStatus(draft.id, 'Cloud Activated');
                setDraft((d) => ({ ...d, status: 'Cloud Activated' }));
                setWorkflowIdx(7);
                pushToast('Agent activated in Cloud Workspace.', 'green');
              }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Activate
            </OmniMetalButton>
            <OmniMetalButton
              size="sm"
              variant="gunmetal"
              onClick={async () => {
                upsertAgent(draft);
                await buildAgentPackage(draft);
                setWorkflowIdx(8);
                navigate('/packages');
              }}
            >
              <Download className="w-3.5 h-3.5" /> Export
            </OmniMetalButton>
          </div>
        </div>

        {/* 9-step Creation Workflow Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {WORKFLOW_STAGES.map((st, idx) => (
            <span
              key={st}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-mono-tech whitespace-nowrap border ${
                idx <= workflowIdx
                  ? 'bg-[#102016] border-[#B6FF12]/55 text-[#B6FF12]'
                  : 'bg-[#080C10] border-white/10 text-[#94A4AE]'
              }`}
            >
              {idx + 1}. {st}
            </span>
          ))}
        </div>
      </OmniGlassPanel>

      {/* 3-Column Studio Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr_270px] gap-4 items-start">
        {/* Left Sections */}
        <OmniGlassPanel className="p-3 space-y-1">
          {CONFIG_SECTIONS.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setActiveSection(sec)}
              className={`w-full text-left px-3 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                activeSection === sec
                  ? 'bg-[#102026] text-[#B6FF12] border border-[#B6FF12]/45'
                  : 'text-[#94A4AE] hover:text-white hover:bg-[#101820]'
              }`}
            >
              {sec}
            </button>
          ))}
          <div className="pt-2 border-t border-white/10">
            <OmniMetalButton
              size="sm"
              variant="ghost"
              className="w-full"
              onClick={() => setMode('prompt')}
            >
              New Prompt
            </OmniMetalButton>
          </div>
        </OmniGlassPanel>

        {/* Center Configuration Editor + Live Architecture Graph */}
        <OmniGlassPanel className="p-5 space-y-5">
          {/* Interactive Node Architecture Topology */}
          <div className="p-4 rounded-2xl bg-[#080C10]/90 border border-[#008CFF]/30">
            <p className="font-mono-tech text-[10px] text-[#58DFFF] uppercase mb-2">
              Live Agent Architecture Graph ({draft.enabledTools.length} Tools · {draft.knowledgeIds.length} Knowledge · {draft.permissions.length} Perms)
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 py-2 text-xs">
              <div className="flex flex-col gap-1.5">
                {draft.enabledTools.map((t) => (
                  <span key={t} className="px-2.5 py-1 rounded-lg bg-[#101820] border border-[#008CFF]/45 font-mono-tech text-[10px] text-[#58DFFF]">
                    Tool: {t}
                  </span>
                ))}
              </div>
              <div className="w-8 h-[1px] bg-[#B6FF12]/60 hidden sm:block" />
              <div className="p-3 rounded-2xl bg-[#0D1A12] border border-[#B6FF12]/65 flex flex-col items-center gap-1.5">
                <AgentSymbolVisual symbol={draft.symbol} size="sm" />
                <span className="font-display text-[11px] font-bold text-[#F2F6F8]">
                  {draft.name}
                </span>
                <span className="font-mono-tech text-[10px] text-[#B6FF12]">{draft.model}</span>
              </div>
              <div className="w-8 h-[1px] bg-[#B6FF12]/60 hidden sm:block" />
              <div className="flex flex-col gap-1.5">
                {draft.permissions.map((p) => (
                  <span key={p} className="px-2.5 py-1 rounded-lg bg-[#1C1608] border border-[#FFB547]/45 font-mono-tech text-[10px] text-[#FFB547]">
                    Perm: {p}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Active Config Fields */}
          {activeSection === 'Instructions' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[#94A4AE] font-mono-tech text-[10px] uppercase">Agent Name</span>
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[#94A4AE] font-mono-tech text-[10px] uppercase">Symbol</span>
                  <select
                    value={draft.symbol}
                    onChange={(e) => setDraft((d) => ({ ...d, symbol: e.target.value as AgentSymbolId }))}
                    className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
                  >
                    <option value="orbital-research">Orbital Research</option>
                    <option value="neural-tutor">Neural Tutor</option>
                    <option value="optical-sensor">Optical Sensor</option>
                    <option value="comms-sphere">Comms Sphere</option>
                    <option value="dna-core">DNA Core</option>
                    <option value="quantum-shield">Quantum Shield</option>
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="text-[#94A4AE] font-mono-tech text-[10px] uppercase">Description</span>
                <input
                  value={draft.description}
                  onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
                />
              </label>
              <label className="block">
                <span className="text-[#94A4AE] font-mono-tech text-[10px] uppercase">System Instructions</span>
                <textarea
                  rows={5}
                  value={draft.systemInstructions}
                  onChange={(e) => setDraft((d) => ({ ...d, systemInstructions: e.target.value }))}
                  className="mt-1 w-full p-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
                />
              </label>
            </div>
          )}

          {activeSection === 'Model' && (
            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="text-[#94A4AE] font-mono-tech text-[10px] uppercase">Model Selection</span>
                <select
                  value={draft.model}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      model: e.target.value as 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite',
                    }))
                  }
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
                >
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                  <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
                </select>
              </label>
            </div>
          )}

          {activeSection === 'Tools' && (
            <div className="space-y-3 text-xs">
              <div className="flex gap-2">
                <input
                  value={newToolInput}
                  onChange={(e) => setNewToolInput(e.target.value)}
                  placeholder="Add tool capability id..."
                  className="flex-1 h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-[#F2F6F8]"
                />
                <OmniMetalButton
                  size="sm"
                  variant="cobalt"
                  onClick={() => {
                    if (!newToolInput.trim()) return;
                    setDraft((d) => ({
                      ...d,
                      enabledTools: [...d.enabledTools, newToolInput.trim()],
                    }));
                    setNewToolInput('');
                  }}
                >
                  Add Tool
                </OmniMetalButton>
              </div>
              <div className="flex flex-wrap gap-2">
                {draft.enabledTools.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        enabledTools: d.enabledTools.filter((x) => x !== t),
                      }))
                    }
                    className="px-3 py-1 rounded-lg bg-[#080C10] border border-[#008CFF]/45 text-[#58DFFF] cursor-pointer hover:border-[#FF4545]"
                  >
                    {t} ×
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeSection === 'Knowledge' && (
            <div className="space-y-2 text-xs">
              {knowledgeDocs.map((doc) => {
                const linked = draft.knowledgeIds.includes(doc.id);
                return (
                  <label
                    key={doc.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-[#080C10] border border-white/12 cursor-pointer"
                  >
                    <span>{doc.name}</span>
                    <input
                      type="checkbox"
                      checked={linked}
                      onChange={() =>
                        setDraft((d) => ({
                          ...d,
                          knowledgeIds: linked
                            ? d.knowledgeIds.filter((id) => id !== doc.id)
                            : [...d.knowledgeIds, doc.id],
                        }))
                      }
                    />
                  </label>
                );
              })}
            </div>
          )}

          {activeSection === 'Memory Policy' && (
            <select
              value={draft.memoryPolicy}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  memoryPolicy: e.target.value as AgentRecord['memoryPolicy'],
                }))
              }
              className="w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs text-[#F2F6F8]"
            >
              <option value="session">Session Only</option>
              <option value="persistent-vault">Persistent Vault</option>
              <option value="stateless">Stateless</option>
            </select>
          )}

          {activeSection === 'Execution' && (
            <div className="grid grid-cols-3 gap-2">
              {(['cloud', 'local', 'hybrid'] as ExecutionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, executionMode: m }))}
                  className={`py-2 rounded-xl border text-xs uppercase font-mono-tech cursor-pointer ${
                    draft.executionMode === m
                      ? 'bg-[#102016] border-[#B6FF12] text-[#B6FF12]'
                      : 'bg-[#080C10] border-white/12 text-[#94A4AE]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}

          {activeSection === 'Limits' && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="text-[#94A4AE]">Max Steps</span>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={draft.maxSteps}
                  onChange={(e) => setDraft((d) => ({ ...d, maxSteps: Number(e.target.value) || 6 }))}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15"
                />
              </label>
              <label className="block">
                <span className="text-[#94A4AE]">Timeout (sec)</span>
                <input
                  type="number"
                  min={10}
                  max={300}
                  value={draft.timeoutSec}
                  onChange={(e) => setDraft((d) => ({ ...d, timeoutSec: Number(e.target.value) || 60 }))}
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15"
                />
              </label>
            </div>
          )}

          {activeSection === 'Permissions' && (
            <div className="space-y-3 text-xs">
              <div className="flex gap-2">
                <input
                  value={newPermInput}
                  onChange={(e) => setNewPermInput(e.target.value)}
                  placeholder="Add required permission scope..."
                  className="flex-1 h-9 px-3 rounded-xl bg-[#080C10] border border-white/15"
                />
                <OmniMetalButton
                  size="sm"
                  variant="cobalt"
                  onClick={() => {
                    if (!newPermInput.trim()) return;
                    setDraft((d) => ({
                      ...d,
                      permissions: [...d.permissions, newPermInput.trim()],
                    }));
                    setNewPermInput('');
                  }}
                >
                  Add
                </OmniMetalButton>
              </div>
              <div className="flex flex-wrap gap-2">
                {draft.permissions.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        permissions: d.permissions.filter((x) => x !== p),
                      }))
                    }
                    className="px-2.5 py-1 rounded-lg bg-[#1F1706] border border-[#FFB547]/50 text-[#FFB547] cursor-pointer"
                  >
                    {p} ×
                  </button>
                ))}
              </div>
            </div>
          )}
        </OmniGlassPanel>

        {/* Right Inspector: Validation & Permissions */}
        <OmniGlassPanel className="p-4 space-y-4 text-xs">
          <div>
            <h3 className="font-display text-[11px] font-semibold tracking-[0.16em] text-[#F2F6F8] uppercase mb-2">
              Permission Inspector
            </h3>
            <div className="space-y-1.5">
              {draft.permissions.map((p) => (
                <div
                  key={p}
                  className="p-2 rounded-lg bg-[#080C10] border border-[#FFB547]/30 font-mono-tech text-[10.5px] text-[#FFB547]"
                >
                  {p}
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="font-display text-[11px] font-semibold tracking-[0.16em] text-[#F2F6F8] uppercase mb-2">
              Validation Audit
            </h3>
            {validationIssues.length === 0 ? (
              <OmniStatusIndicator label="No issues flagged" tone="green" />
            ) : (
              <ul className="space-y-1.5 text-[11px] text-[#FFB547]">
                {validationIssues.map((iss, i) => (
                  <li key={i} className="p-2 rounded-lg bg-[#241806] border border-[#FFB547]/35">
                    {iss}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </OmniGlassPanel>
      </div>

      {/* Bottom Restricted Test Console */}
      <OmniGlassPanel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-xs font-semibold tracking-[0.16em] text-[#F2F6F8] uppercase">
            Restricted Sandbox Test Console
          </h3>
          <OmniStatusIndicator label="Isolated Dry-Run" tone="blue" />
        </div>
        <div className="flex gap-2">
          <input
            value={testInput}
            onChange={(e) => setTestInput(e.target.value)}
            placeholder="Enter sample prompt to test this agent configuration..."
            className="flex-1 h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs text-[#F2F6F8]"
          />
          <OmniMetalButton
            variant="lime"
            loading={isTesting}
            disabled={!testInput.trim()}
            onClick={() => void handleRunTest()}
          >
            <Play className="w-3.5 h-3.5" /> Run Test
          </OmniMetalButton>
        </div>
        {(testOutput || testLogs.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#080C10]/90 border border-white/10 max-h-40 overflow-y-auto omni-scroll">
              <p className="font-mono-tech text-[10px] text-[#B6FF12] uppercase mb-1">
                Output Preview
              </p>
              <p className="whitespace-pre-wrap text-[#F2F6F8]">{testOutput}</p>
            </div>
            <div className="p-3 rounded-xl bg-[#080C10]/90 border border-white/10 max-h-40 overflow-y-auto omni-scroll font-mono-tech text-[10.5px] text-[#94A4AE] space-y-1">
              <p className="text-[#58DFFF] uppercase">Execution Logs</p>
              {testLogs.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          </div>
        )}
      </OmniGlassPanel>
    </div>
  );
};
