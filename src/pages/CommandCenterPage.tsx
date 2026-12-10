import React from 'react';
import {
  Activity,
  AudioLines,
  Compass,
  Database,
  MessageSquare,
  MonitorSmartphone,
  Sparkles,
} from 'lucide-react';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import { OmniCore3D } from '../components/3d/OmniCore3D';
import { AgentSymbolVisual } from '../components/ui/AgentSymbols';
import {
  OmniChart,
  OmniEmptyState,
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
} from '../components/ui/OmniKit';

export const CommandCenterPage: React.FC<{ reducedMotion?: boolean }> = ({
  reducedMotion = false,
}) => {
  const {
    identity,
    agents,
    tasks,
    devices,
    auditEvents,
    telemetryHistory,
    geminiConfigured,
    navigate,
  } = useOmnitrixOS();

  const activeAgents = agents.filter(
    (a) => a.status === 'Cloud Activated' || a.status === 'Running' || a.status === 'Installed'
  ).length;
  const runningTasks = tasks.filter(
    (t) => t.status === 'Active' || t.status === 'Queued'
  ).length;
  const connectedDevices = devices.filter((d) => d.online).length;
  const pendingApprovals = tasks.filter((t) => t.status === 'Awaiting Approval').length;
  const measuredTokens = telemetryHistory.reduce((acc, t) => acc + t.tokensEstimated, 0);

  const metrics = [
    { label: 'Total Agents', value: agents.length, sub: 'In Intelligence Vault' },
    { label: 'Active / Deployed', value: activeAgents, sub: 'Ready for Execution' },
    { label: 'Running Tasks', value: runningTasks, sub: 'Active Queue' },
    { label: 'Online Nodes', value: connectedDevices, sub: `of ${devices.length} Registered` },
    { label: 'Pending Approvals', value: pendingApprovals, sub: 'User Gate Required' },
    {
      label: 'Measured Usage',
      value: measuredTokens > 0 ? `${measuredTokens}` : '0',
      sub: 'Session Est. Tokens',
    },
  ];

  const quickActions = [
    { label: 'Launch DANER', route: '/daner' as const, icon: <AudioLines className="w-4 h-4" /> },
    { label: 'Open DELEGATOR', route: '/delegator' as const, icon: <Activity className="w-4 h-4" /> },
    { label: 'Start New Chat', route: '/chat' as const, icon: <MessageSquare className="w-4 h-4" /> },
    { label: 'Create an Agent', route: '/studio' as const, icon: <Sparkles className="w-4 h-4" /> },
    { label: 'Explore Catalogue', route: '/explore' as const, icon: <Compass className="w-4 h-4" /> },
    { label: 'Connect a Device', route: '/runtime' as const, icon: <MonitorSmartphone className="w-4 h-4" /> },
    { label: 'View Tasks', route: '/tasks' as const, icon: <Activity className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Greeting Header & Quick Actions */}
      <OmniGlassPanel accent="blue" interactiveSheen className="p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-wider text-[#F2F6F8]">
                WELCOME BACK, {identity.name.toUpperCase()}
              </h1>
              <OmniStatusIndicator
                label={geminiConfigured ? 'Gemini AI Operational' : 'Backend Config Needed'}
                tone={geminiConfigured ? 'green' : 'amber'}
              />
            </div>
            <p className="text-xs text-[#94A4AE] mt-1.5 max-w-2xl">
              OMNITRIX Command Center — live operational status across your created agents, active execution tasks, and registered runtime devices. Metrics reflect verified session data.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {quickActions.map((qa) => (
              <OmniMetalButton
                key={qa.route}
                variant={qa.route === '/daner' ? 'lime' : 'gunmetal'}
                size="sm"
                onClick={() => navigate(qa.route)}
              >
                {qa.icon}
                {qa.label}
              </OmniMetalButton>
            ))}
          </div>
        </div>
      </OmniGlassPanel>

      {/* Centerpiece Reactor + 6 KPI Hardware Modules */}
      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4 items-stretch">
        <OmniGlassPanel accent="lime" className="p-5 flex flex-col items-center justify-center text-center">
          <p className="font-mono-tech text-[10px] tracking-[0.22em] text-[#B6FF12] uppercase mb-1">
            OMNITRIX REACTOR CORE
          </p>
          <OmniCore3D
            variant="reactor"
            sizeClass="w-56 h-56"
            reducedMotion={reducedMotion}
          />
          <p className="text-xs text-[#94A4AE] mt-1">
            Interactive 3D Core Topology · {activeAgents} Active Intelligence Modules
          </p>
        </OmniGlassPanel>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {metrics.map((m) => (
            <OmniGlassPanel key={m.label} accent="neutral" interactiveSheen className="p-4 flex flex-col justify-between">
              <span className="font-mono-tech text-[10.5px] uppercase tracking-wider text-[#94A4AE]">
                {m.label}
              </span>
              <div className="my-2 font-mono-tech text-2xl sm:text-3xl font-bold text-[#F2F6F8]">
                {m.value}
              </div>
              <span className="text-[11px] text-[#58DFFF]">{m.sub}</span>
            </OmniGlassPanel>
          ))}
        </div>
      </div>

      {/* Measured Usage Chart + Recent Activity Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <OmniGlassPanel className="p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="font-display text-xs font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase">
                Measured Session Token Usage
              </h2>
              <p className="text-[11px] text-[#94A4AE] mt-0.5">
                Populates automatically from real AI requests in this workspace
              </p>
            </div>
            <OmniMetalButton size="sm" variant="ghost" onClick={() => navigate('/analytics')}>
              Full Analytics
            </OmniMetalButton>
          </div>
          <OmniChart
            data={telemetryHistory.map((t) => ({ label: t.dateLabel, value: t.tokensEstimated }))}
            unit="est. tokens"
          />
        </OmniGlassPanel>

        <OmniGlassPanel className="p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-xs font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase">
              Recent Activity Timeline
            </h2>
            <OmniMetalButton size="sm" variant="ghost" onClick={() => navigate('/tasks')}>
              Task Monitor
            </OmniMetalButton>
          </div>
          <div className="space-y-2 max-h-52 overflow-y-auto omni-scroll pr-1">
            {auditEvents.slice(0, 6).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start justify-between gap-3 p-2.5 rounded-xl bg-[#080C10]/80 border border-white/8 text-xs"
              >
                <div>
                  <span className="font-mono-tech text-[10px] text-[#58DFFF] uppercase">
                    {ev.category}
                  </span>
                  <p className="text-[#F2F6F8] mt-0.5">{ev.summary}</p>
                </div>
                <span className="font-mono-tech text-[10px] text-[#94A4AE] shrink-0">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </OmniGlassPanel>
      </div>

      {/* Agent Overview & Device Availability */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <OmniGlassPanel className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-xs font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase">
              Agent Vault Overview
            </h2>
            <OmniMetalButton size="sm" variant="cobalt" onClick={() => navigate('/my-agents')}>
              <Database className="w-3.5 h-3.5" /> Open Vault
            </OmniMetalButton>
          </div>
          {agents.length === 0 ? (
            <OmniEmptyState
              title="No Custom Agents Created"
              description="Open the Agent Creation Studio to build and configure your first specialized intelligence module."
              action={
                <OmniMetalButton variant="lime" size="sm" onClick={() => navigate('/studio')}>
                  Launch Studio
                </OmniMetalButton>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {agents.slice(0, 4).map((ag) => (
                <button
                  key={ag.id}
                  type="button"
                  onClick={() =>
                    ag.workspaceRoute
                      ? navigate(ag.workspaceRoute)
                      : navigate('/my-agents', { agentId: ag.id })
                  }
                  className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-[#080C10]/85 border border-white/10 hover:border-[#B6FF12]/60 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AgentSymbolVisual symbol={ag.symbol} size="sm" animated={false} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#F2F6F8] truncate">{ag.name}</p>
                      <p className="text-[11px] text-[#94A4AE] truncate">
                        v{ag.currentVersion} · {ag.executionMode}
                      </p>
                    </div>
                  </div>
                  <OmniStatusIndicator
                    label={ag.status}
                    tone={
                      ag.status === 'Cloud Activated' || ag.status === 'Running'
                        ? 'green'
                        : ag.status === 'Failed'
                          ? 'red'
                          : 'blue'
                    }
                  />
                </button>
              ))}
            </div>
          )}
        </OmniGlassPanel>

        <OmniGlassPanel className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-xs font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase">
              Device & Runtime Availability
            </h2>
            <OmniMetalButton size="sm" variant="gunmetal" onClick={() => navigate('/runtime')}>
              Manage Runtime
            </OmniMetalButton>
          </div>
          <div className="space-y-2.5">
            {devices.map((dev) => (
              <div
                key={dev.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#080C10]/85 border border-white/10"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#F2F6F8] truncate">{dev.name}</p>
                  <p className="text-[11px] text-[#94A4AE] truncate">
                    {dev.platform} · {dev.runtimeVersion ?? 'Runtime not installed'}
                  </p>
                </div>
                <OmniStatusIndicator
                  label={
                    !dev.runtimeSupported
                      ? 'Unsupported'
                      : dev.online
                        ? 'Online'
                        : 'Offline'
                  }
                  tone={!dev.runtimeSupported ? 'amber' : dev.online ? 'green' : 'silver'}
                />
              </div>
            ))}
          </div>
        </OmniGlassPanel>
      </div>
    </div>
  );
};
