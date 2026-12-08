import React, { useMemo, useState } from 'react';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import {
  OmniChart,
  OmniDropdown,
  OmniGlassPanel,
  OmniStatusIndicator,
} from '../components/ui/OmniKit';

export const AnalyticsPage: React.FC = () => {
  const { telemetryHistory, tasks, agents, auditEvents, packages, devices } = useOmnitrixOS();
  const [agentFilter, setAgentFilter] = useState('All');

  const filteredTasks = useMemo(
    () =>
      agentFilter === 'All'
        ? tasks
        : tasks.filter((t) => t.agentName === agentFilter || t.agentId === agentFilter),
    [agentFilter, tasks]
  );

  const completedTasks = filteredTasks.filter((t) => t.status === 'Completed').length;
  const failedTasks = filteredTasks.filter((t) => t.status === 'Failed').length;
  const totalTokens = telemetryHistory.reduce((acc, t) => acc + t.tokensEstimated, 0);
  const avgLatency =
    telemetryHistory.length > 0
      ? Math.round(
          telemetryHistory.reduce((acc, t) => acc + t.avgLatencyMs, 0) /
            telemetryHistory.length
        )
      : 0;

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="blue" className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
            ANALYTICS & AUDIT TELEMETRY
          </h1>
          <p className="text-xs text-[#94A4AE] mt-1">
            Strictly measured session activity, latency, task outcomes, and redacted security audit logs. Zero synthetic metrics.
          </p>
        </div>
        <OmniDropdown
          label="Agent Scope"
          value={agentFilter}
          onChange={setAgentFilter}
          options={[
            { value: 'All', label: 'All Agents' },
            ...agents.map((a) => ({ value: a.id, label: a.name })),
          ]}
        />
      </OmniGlassPanel>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <OmniGlassPanel className="p-4">
          <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
            Est. Tokens (Session)
          </span>
          <p className="font-mono-tech text-2xl font-bold text-[#B6FF12] mt-1">
            {totalTokens.toLocaleString()}
          </p>
        </OmniGlassPanel>
        <OmniGlassPanel className="p-4">
          <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
            Avg Provider Latency
          </span>
          <p className="font-mono-tech text-2xl font-bold text-[#58DFFF] mt-1">
            {avgLatency > 0 ? `${avgLatency} ms` : '—'}
          </p>
        </OmniGlassPanel>
        <OmniGlassPanel className="p-4">
          <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
            Task Outcomes
          </span>
          <p className="font-mono-tech text-2xl font-bold text-[#F2F6F8] mt-1">
            {completedTasks} / {failedTasks}
          </p>
          <span className="text-[10px] text-[#94A4AE]">Completed / Failed</span>
        </OmniGlassPanel>
        <OmniGlassPanel className="p-4">
          <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
            Packages & Nodes
          </span>
          <p className="font-mono-tech text-2xl font-bold text-[#F2F6F8] mt-1">
            {packages.length} / {devices.filter((d) => d.online).length}
          </p>
          <span className="text-[10px] text-[#94A4AE]">Built / Online</span>
        </OmniGlassPanel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <OmniGlassPanel className="p-5">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase mb-3">
            Measured Token Consumption
          </h2>
          <OmniChart
            data={telemetryHistory.map((t) => ({ label: t.dateLabel, value: t.tokensEstimated }))}
            unit="est. tokens"
          />
        </OmniGlassPanel>

        <OmniGlassPanel className="p-5">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase mb-3">
            Measured Response Latency (ms)
          </h2>
          <OmniChart
            data={telemetryHistory.map((t) => ({ label: t.dateLabel, value: t.avgLatencyMs }))}
            unit="ms"
            emptyLabel="Execute a chat, DANER plan, or studio test to measure live API latency."
          />
        </OmniGlassPanel>
      </div>

      <OmniGlassPanel className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Security & Activity Audit Timeline
          </h2>
          <OmniStatusIndicator label="Secrets Redacted" tone="blue" />
        </div>
        <div className="space-y-2 max-h-72 overflow-y-auto omni-scroll text-xs">
          {auditEvents.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#080C10]/85 border border-white/8"
            >
              <div className="flex items-center gap-3">
                <OmniStatusIndicator
                  label={ev.category}
                  tone={
                    ev.status === 'Success'
                      ? 'green'
                      : ev.status === 'Failed'
                        ? 'red'
                        : ev.status === 'Warning' || ev.status === 'Pending'
                          ? 'amber'
                          : 'blue'
                  }
                />
                <span className="text-[#F2F6F8]">{ev.summary}</span>
              </div>
              <span className="font-mono-tech text-[10.5px] text-[#94A4AE]">
                {new Date(ev.timestamp).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </OmniGlassPanel>
    </div>
  );
};
