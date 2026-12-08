import React, { useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Box,
  Copy,
  Edit3,
  Grid,
  Pause,
  Play,
  Send,
  Shield,
  SlidersHorizontal,
  Table,
  Trash2,
} from 'lucide-react';
import { omnitrixApi } from '../services/omnitrixApi';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { AgentLifecycleStatus, AgentRecord } from '../types/os';
import { AgentSymbolVisual } from '../components/ui/AgentSymbols';
import {
  OmniConfirmationDialog,
  OmniDataTable,
  OmniEmptyState,
  OmniGlassPanel,
  OmniMetalButton,
  OmniSearch,
  OmniStatusIndicator,
  OmniTabs,
  useOmniToast,
  type SemanticTone,
} from '../components/ui/OmniKit';

function statusTone(s: AgentLifecycleStatus): SemanticTone {
  if (s === 'Cloud Activated' || s === 'Running' || s === 'Installed') return 'green';
  if (s === 'Tested' || s === 'Packaged') return 'blue';
  if (s === 'Paused' || s === 'Draft') return 'amber';
  if (s === 'Failed') return 'red';
  return 'silver';
}

export const MyAgentsPage: React.FC = () => {
  const {
    agents,
    selectedAgentId,
    navigate,
    updateAgentStatus,
    duplicateAgent,
    deleteAgent,
    buildAgentPackage,
    recordMeasuredUsage,
    logAudit,
    devices,
    knowledgeDocs,
    packages,
    tasks,
  } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AgentRecord | null>(null);
  const [detailTab, setDetailTab] = useState('overview');

  // Isolated per-agent sandbox runner state (for custom Studio agents & isolated testing)
  const [sandboxInput, setSandboxInput] = useState('');
  const [sandboxRunning, setSandboxRunning] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<{
    agentId: string;
    output: string;
    latencyMs: number;
    model: string;
  } | null>(null);

  const selectedAgent = selectedAgentId
    ? agents.find((a) => a.id === selectedAgentId) ?? null
    : null;

  const filteredAgents = agents.filter(
    (a) =>
      a.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      a.description.toLowerCase().includes(search.trim().toLowerCase())
  );

  const openSingleAgentPage = (ag: AgentRecord) => {
    if (ag.workspaceRoute) {
      navigate(ag.workspaceRoute);
    } else {
      navigate('/my-agents', { agentId: ag.id });
    }
  };

  const runIsolatedSandbox = async (agent: AgentRecord) => {
    const prompt = sandboxInput.trim();
    if (!prompt || sandboxRunning) return;
    setSandboxRunning(true);
    try {
      const res = await omnitrixApi.testAgent({
        agentName: agent.name,
        systemInstructions: agent.systemInstructions,
        model: agent.model,
        tools: agent.enabledTools,
        testInput: prompt,
      });
      setSandboxResult({ agentId: agent.id, ...res });
      recordMeasuredUsage(Math.ceil((prompt.length + res.output.length) / 4), res.latencyMs);
      logAudit({
        category: 'Agent',
        summary: `Isolated run executed for ${agent.name} (${res.latencyMs}ms).`,
        status: 'Success',
      });
    } catch (err: unknown) {
      pushToast(
        err instanceof Error ? err.message : 'Isolated sandbox run failed.',
        'red'
      );
    } finally {
      setSandboxRunning(false);
    }
  };

  /* ======================================================================== */
  /* AGENT DETAIL VIEW (/my-agents/:id)                                       */
  /* ======================================================================== */
  if (selectedAgent) {
    const agentDocs = knowledgeDocs.filter(
      (d) => selectedAgent.knowledgeIds.includes(d.id) || d.assignedAgentIds.includes(selectedAgent.id)
    );
    const agentPkgs = packages.filter((p) => p.agentId === selectedAgent.id);
    const agentTasks = tasks.filter((t) => t.agentId === selectedAgent.id);
    const activeSandboxResult =
      sandboxResult && sandboxResult.agentId === selectedAgent.id ? sandboxResult : null;

    const detailTabs = [
      { id: 'overview', label: 'Overview' },
      { id: 'sandbox', label: 'Isolated Sandbox' },
      { id: 'configuration', label: 'Configuration' },
      { id: 'tools', label: 'Tools' },
      { id: 'permissions', label: 'Permissions' },
      { id: 'knowledge', label: 'Knowledge' },
      { id: 'history', label: 'Execution History' },
      { id: 'logs', label: 'Logs' },
      { id: 'versions', label: 'Versions' },
      { id: 'installations', label: 'Installations' },
      { id: 'packages', label: 'Packages' },
    ];

    return (
      <div className="space-y-4">
        <OmniGlassPanel accent="lime" className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <AgentSymbolVisual symbol={selectedAgent.symbol} size="md" />
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="font-display text-base font-bold text-[#F2F6F8]">
                    {selectedAgent.name}
                  </h1>
                  <OmniStatusIndicator
                    label={selectedAgent.status}
                    tone={statusTone(selectedAgent.status)}
                  />
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#071628] border border-[#008CFF]/45 font-mono-tech text-[10px] text-[#58DFFF]">
                    <Shield className="w-3 h-3" /> Isolated Agent
                  </span>
                </div>
                <p className="text-xs text-[#94A4AE] mt-0.5">
                  v{selectedAgent.currentVersion} · {selectedAgent.model} ·{' '}
                  {selectedAgent.executionMode.toUpperCase()}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <OmniMetalButton
                size="sm"
                onClick={() => navigate('/my-agents')}
              >
                Back to Vault
              </OmniMetalButton>
              {selectedAgent.workspaceRoute && (
                <OmniMetalButton
                  size="sm"
                  variant="lime"
                  onClick={() => navigate(selectedAgent.workspaceRoute!)}
                >
                  Open Agent Page <ArrowUpRight className="w-3.5 h-3.5" />
                </OmniMetalButton>
              )}
              <OmniMetalButton
                size="sm"
                variant="cobalt"
                onClick={() =>
                  updateAgentStatus(
                    selectedAgent.id,
                    selectedAgent.status === 'Running' || selectedAgent.status === 'Cloud Activated'
                      ? 'Paused'
                      : 'Cloud Activated'
                  )
                }
              >
                {selectedAgent.status === 'Cloud Activated' || selectedAgent.status === 'Running' ? (
                  <>
                    <Pause className="w-3.5 h-3.5" /> Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" /> Activate
                  </>
                )}
              </OmniMetalButton>
              <OmniMetalButton
                size="sm"
                onClick={async () => {
                  await buildAgentPackage(selectedAgent);
                  pushToast('Built verifiable .omniagent package.', 'green');
                }}
              >
                <Box className="w-3.5 h-3.5" /> Build .omniagent
              </OmniMetalButton>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <OmniTabs tabs={detailTabs} activeId={detailTab} onChange={setDetailTab} />
          </div>
        </OmniGlassPanel>

        <OmniGlassPanel className="p-5 text-xs space-y-4">
          {detailTab === 'overview' && (
            <div className="space-y-4">
              <p className="text-[#F2F6F8] leading-relaxed">{selectedAgent.description}</p>
              {/* Visual Architecture Connection Topology */}
              <div className="p-4 rounded-2xl bg-[#080C10] border border-[#008CFF]/35">
                <p className="font-mono-tech text-[10px] text-[#58DFFF] uppercase mb-3">
                  Isolated Agent Architecture & Permission Boundary
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center text-center">
                  <div className="p-3 rounded-xl bg-[#101820] border border-white/10">
                    <p className="font-mono-tech text-[10px] text-[#94A4AE]">TOOLS</p>
                    <p className="mt-1 text-[#F2F6F8]">
                      {selectedAgent.enabledTools.join(', ') || 'None'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-[#0D1E14] border border-[#B6FF12]/55">
                    <p className="font-display font-bold text-[#B6FF12]">{selectedAgent.name}</p>
                    <p className="font-mono-tech text-[10px] text-[#94A4AE] mt-1">
                      {selectedAgent.model} · {selectedAgent.memoryPolicy}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-[#101820] border border-white/10">
                    <p className="font-mono-tech text-[10px] text-[#FFB547]">PERMISSIONS</p>
                    <p className="mt-1 text-[#F2F6F8]">
                      {selectedAgent.permissions.join(', ') || 'Minimal'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {detailTab === 'sandbox' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono-tech text-[10px] text-[#B6FF12] uppercase">
                    Isolated Execution Container — {selectedAgent.name}
                  </p>
                  <p className="text-[#94A4AE] mt-0.5">
                    Runs strictly with this agent&apos;s own system instructions, model, and declared toolset without cross-agent memory leakage.
                  </p>
                </div>
                {selectedAgent.workspaceRoute && (
                  <OmniMetalButton
                    size="sm"
                    variant="lime"
                    onClick={() => navigate(selectedAgent.workspaceRoute!)}
                  >
                    Launch Full Page <ArrowUpRight className="w-3.5 h-3.5" />
                  </OmniMetalButton>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  value={sandboxInput}
                  onChange={(e) => setSandboxInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void runIsolatedSandbox(selectedAgent)}
                  placeholder={`Send an isolated prompt to ${selectedAgent.name}...`}
                  className="flex-1 h-10 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs text-[#F2F6F8] focus:outline-none focus:border-[#B6FF12]"
                />
                <OmniMetalButton
                  variant="lime"
                  loading={sandboxRunning}
                  disabled={!sandboxInput.trim()}
                  onClick={() => void runIsolatedSandbox(selectedAgent)}
                >
                  <Send className="w-3.5 h-3.5" /> Execute Isolated
                </OmniMetalButton>
              </div>

              {activeSandboxResult && (
                <div className="p-4 rounded-xl bg-[#080C10] border border-[#B6FF12]/40 space-y-2">
                  <div className="flex justify-between font-mono-tech text-[10px] text-[#B6FF12]">
                    <span>MODEL: {activeSandboxResult.model}</span>
                    <span>LATENCY: {activeSandboxResult.latencyMs}ms</span>
                  </div>
                  <div className="text-xs text-[#F2F6F8] whitespace-pre-wrap leading-relaxed">
                    {activeSandboxResult.output}
                  </div>
                </div>
              )}
            </div>
          )}

          {detailTab === 'configuration' && (
            <div className="space-y-3">
              <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">System Instructions</p>
              <div className="p-3.5 rounded-xl bg-[#080C10] border border-white/10 whitespace-pre-wrap">
                {selectedAgent.systemInstructions}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-[#080C10] border border-white/10">
                  <span className="text-[#94A4AE]">Memory</span>
                  <p className="text-[#F2F6F8] font-mono-tech mt-1">{selectedAgent.memoryPolicy}</p>
                </div>
                <div className="p-3 rounded-xl bg-[#080C10] border border-white/10">
                  <span className="text-[#94A4AE]">Max Steps</span>
                  <p className="text-[#F2F6F8] font-mono-tech mt-1">{selectedAgent.maxSteps}</p>
                </div>
                <div className="p-3 rounded-xl bg-[#080C10] border border-white/10">
                  <span className="text-[#94A4AE]">Timeout</span>
                  <p className="text-[#F2F6F8] font-mono-tech mt-1">{selectedAgent.timeoutSec}s</p>
                </div>
                <div className="p-3 rounded-xl bg-[#080C10] border border-white/10">
                  <span className="text-[#94A4AE]">Platforms</span>
                  <p className="text-[#F2F6F8] mt-1">{selectedAgent.supportedPlatforms.length}</p>
                </div>
              </div>
            </div>
          )}

          {detailTab === 'tools' && (
            <div className="flex flex-wrap gap-2">
              {selectedAgent.enabledTools.map((t) => (
                <span key={t} className="px-3 py-1.5 rounded-xl bg-[#080C10] border border-[#008CFF]/45 font-mono-tech text-[#58DFFF]">
                  {t}
                </span>
              ))}
            </div>
          )}

          {detailTab === 'permissions' && (
            <div className="flex flex-wrap gap-2">
              {selectedAgent.permissions.map((p) => (
                <span key={p} className="px-3 py-1.5 rounded-xl bg-[#1F1706] border border-[#FFB547]/45 font-mono-tech text-[#FFB547]">
                  {p}
                </span>
              ))}
            </div>
          )}

          {detailTab === 'knowledge' && (
            <div className="space-y-2">
              {agentDocs.length === 0 ? (
                <p className="text-[#94A4AE]">No knowledge documents assigned.</p>
              ) : (
                agentDocs.map((d) => (
                  <div key={d.id} className="p-3 rounded-xl bg-[#080C10] border border-white/10 flex justify-between">
                    <span>{d.name}</span>
                    <span className="font-mono-tech text-[#B6FF12]">{d.state}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {detailTab === 'history' && (
            <div className="space-y-2">
              {agentTasks.length === 0 ? (
                <p className="text-[#94A4AE]">No recorded execution tasks for this agent yet.</p>
              ) : (
                agentTasks.map((t) => (
                  <div key={t.id} className="p-3 rounded-xl bg-[#080C10] border border-white/10 flex justify-between">
                    <span>{t.requestedOperation}</span>
                    <span className="font-mono-tech text-[#58DFFF]">{t.status}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {detailTab === 'logs' && (
            <div className="space-y-1.5 font-mono-tech text-[11px]">
              {selectedAgent.logs.map((l) => (
                <div key={l.id} className="p-2.5 rounded-lg bg-[#080C10] border border-white/8">
                  <span className="text-[#94A4AE] mr-2">
                    [{new Date(l.timestamp).toLocaleString()}]
                  </span>
                  <span className="text-[#F2F6F8]">{l.message}</span>
                </div>
              ))}
            </div>
          )}

          {detailTab === 'versions' && (
            <div className="space-y-2">
              {selectedAgent.versions.length === 0 ? (
                <p className="text-[#94A4AE]">No immutable published snapshots yet (Draft v{selectedAgent.currentVersion}).</p>
              ) : (
                selectedAgent.versions.map((v) => (
                  <div key={v.version} className="p-3 rounded-xl bg-[#080C10] border border-white/10 flex justify-between">
                    <div>
                      <p className="font-mono-tech text-[#B6FF12]">v{v.version} · Immutable Snapshot</p>
                      <p className="text-[#94A4AE] mt-0.5">{v.changelog}</p>
                    </div>
                    <span className="font-mono-tech text-[10px] text-[#94A4AE]">
                      {new Date(v.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {detailTab === 'installations' && (
            <div className="space-y-2">
              {selectedAgent.installedDeviceIds.length === 0 ? (
                <p className="text-[#94A4AE]">Not installed on any device yet. Creating an agent does not install it automatically.</p>
              ) : (
                selectedAgent.installedDeviceIds.map((did) => {
                  const dev = devices.find((d) => d.id === did);
                  return (
                    <div key={did} className="p-3 rounded-xl bg-[#080C10] border border-white/10 flex justify-between">
                      <span>{dev?.name ?? did}</span>
                      <OmniStatusIndicator label={dev?.online ? 'Synced' : 'Offline'} tone={dev?.online ? 'green' : 'silver'} />
                    </div>
                  );
                })
              )}
            </div>
          )}

          {detailTab === 'packages' && (
            <div className="space-y-2">
              {agentPkgs.length === 0 ? (
                <p className="text-[#94A4AE]">No .omniagent packages built yet.</p>
              ) : (
                agentPkgs.map((p) => (
                  <div key={p.id} className="p-3 rounded-xl bg-[#080C10] border border-white/10 flex justify-between">
                    <span className="font-mono-tech text-[#B6FF12]">{p.packageName}</span>
                    <span className="font-mono-tech text-[#94A4AE]">{p.sizeBytes} B</span>
                  </div>
                ))
              )}
            </div>
          )}
        </OmniGlassPanel>
      </div>
    );
  }

  /* ======================================================================== */
  /* VAULT LIST VIEW (/my-agents)                                             */
  /* ======================================================================== */
  return (
    <div className="space-y-4">
      <OmniGlassPanel className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
            MY AGENTS — ISOLATED INTELLIGENCE VAULT
          </h1>
          <p className="text-xs text-[#94A4AE] mt-1">
            All isolated OMNITRIX agents in one vault. Click any single agent to enter its dedicated page and execution runtime.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <OmniSearch value={search} onChange={setSearch} placeholder="Search vault..." className="w-48" />
          <OmniMetalButton
            size="sm"
            variant={viewMode === 'grid' ? 'cobalt' : 'gunmetal'}
            onClick={() => setViewMode('grid')}
          >
            <Grid className="w-3.5 h-3.5" /> Capsules
          </OmniMetalButton>
          <OmniMetalButton
            size="sm"
            variant={viewMode === 'table' ? 'cobalt' : 'gunmetal'}
            onClick={() => setViewMode('table')}
          >
            <Table className="w-3.5 h-3.5" /> Table
          </OmniMetalButton>
          <OmniMetalButton size="sm" variant="lime" onClick={() => navigate('/studio')}>
            New Agent
          </OmniMetalButton>
        </div>
      </OmniGlassPanel>

      {filteredAgents.length === 0 ? (
        <OmniEmptyState
          title="Intelligence Vault Empty"
          description="Create an agent in the Studio or clone a specialized template from Explore."
          action={
            <OmniMetalButton variant="lime" onClick={() => navigate('/studio')}>
              Open Studio
            </OmniMetalButton>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredAgents.map((ag) => (
            <OmniGlassPanel
              key={ag.id}
              interactiveSheen
              className="p-5 flex flex-col justify-between gap-4 hover:border-[#B6FF00]/55 transition-colors"
            >
              <button
                type="button"
                onClick={() => openSingleAgentPage(ag)}
                className="flex items-start gap-3.5 text-left w-full cursor-pointer group focus-visible:outline-none"
              >
                <AgentSymbolVisual symbol={ag.symbol} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-display text-sm font-bold text-[#F2F6F8] group-hover:text-[#B6FF12] transition-colors flex items-center gap-1.5">
                      {ag.name}
                      <ArrowUpRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                    </span>
                    <OmniStatusIndicator label={ag.status} tone={statusTone(ag.status)} />
                  </div>
                  <p className="text-xs text-[#94A4AE] mt-1 line-clamp-2">{ag.description}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <span className="px-2 py-0.5 rounded bg-[#08121E] border border-[#008CFF]/40 font-mono-tech text-[10px] text-[#58DFFF]">
                      Isolated · {ag.workspaceRoute ? 'Dedicated Page' : 'Vault Sandbox'}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#94A4AE]">
                      v{ag.currentVersion} · {ag.executionMode.toUpperCase()} · {ag.installedDeviceIds.length} node(s)
                    </span>
                  </div>
                </div>
              </button>

              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/8">
                <OmniMetalButton
                  size="sm"
                  variant="lime"
                  onClick={() => openSingleAgentPage(ag)}
                >
                  Open Agent Page <ArrowUpRight className="w-3 h-3" />
                </OmniMetalButton>
                <OmniMetalButton
                  size="sm"
                  variant="cobalt"
                  onClick={() => navigate('/my-agents', { agentId: ag.id })}
                >
                  <SlidersHorizontal className="w-3 h-3" /> Vault Config
                </OmniMetalButton>
                <OmniMetalButton size="sm" onClick={() => navigate('/studio')}>
                  <Edit3 className="w-3 h-3" /> Studio
                </OmniMetalButton>
                <OmniMetalButton
                  size="sm"
                  onClick={() =>
                    updateAgentStatus(
                      ag.id,
                      ag.status === 'Cloud Activated' ? 'Paused' : 'Cloud Activated'
                    )
                  }
                >
                  {ag.status === 'Cloud Activated' ? 'Pause' : 'Activate'}
                </OmniMetalButton>
                <OmniMetalButton size="sm" onClick={() => duplicateAgent(ag.id)}>
                  <Copy className="w-3 h-3" />
                </OmniMetalButton>
                <OmniMetalButton size="sm" onClick={() => void buildAgentPackage(ag)}>
                  <Box className="w-3 h-3" />
                </OmniMetalButton>
                <OmniMetalButton
                  size="sm"
                  onClick={() => updateAgentStatus(ag.id, 'Archived')}
                >
                  <Archive className="w-3 h-3" />
                </OmniMetalButton>
                <OmniMetalButton
                  size="sm"
                  variant="danger"
                  onClick={() => setDeleteTarget(ag)}
                >
                  <Trash2 className="w-3 h-3" />
                </OmniMetalButton>
              </div>
            </OmniGlassPanel>
          ))}
        </div>
      ) : (
        <OmniDataTable
          rows={filteredAgents}
          keyExtractor={(a) => a.id}
          onRowClick={(a) => openSingleAgentPage(a)}
          columns={[
            {
              key: 'name',
              header: 'Isolated Agent',
              render: (a) => (
                <span className="font-semibold flex items-center gap-1.5 text-[#F2F6F8]">
                  {a.name}
                  <ArrowUpRight className="w-3 h-3 text-[#B6FF12]" />
                </span>
              ),
            },
            {
              key: 'ver',
              header: 'Version',
              render: (a) => <span className="font-mono-tech">v{a.currentVersion}</span>,
            },
            {
              key: 'mode',
              header: 'Isolation',
              render: (a) => (
                <span className="font-mono-tech text-[#58DFFF]">
                  {a.workspaceRoute ?? `/my-agents/${a.id}`}
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Lifecycle',
              render: (a) => <OmniStatusIndicator label={a.status} tone={statusTone(a.status)} />,
            },
            {
              key: 'dev',
              header: 'Nodes',
              alignRight: true,
              render: (a) => a.installedDeviceIds.length,
            },
          ]}
        />
      )}

      <OmniConfirmationDialog
        open={Boolean(deleteTarget)}
        title="Delete Agent Module"
        description={`Permanently remove "${deleteTarget?.name}" from your Intelligence Vault? Existing exported .omniagent files remain unaffected.`}
        confirmLabel="Delete Agent"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteAgent(deleteTarget.id);
            pushToast(`Removed ${deleteTarget.name}.`, 'amber');
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
};
