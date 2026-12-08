import React, { useMemo, useState } from 'react';
import { Activity, RotateCcw, XCircle } from 'lucide-react';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { OsTask, TaskOverallStatus } from '../types/os';
import {
  OmniDataTable,
  OmniEmptyState,
  OmniGlassPanel,
  OmniMetalButton,
  OmniProgress,
  OmniSearch,
  OmniStatusIndicator,
  OmniTabs,
  type SemanticTone,
} from '../components/ui/OmniKit';

function taskTone(status: TaskOverallStatus): SemanticTone {
  if (status === 'Completed') return 'green';
  if (status === 'Active' || status === 'Queued') return 'blue';
  if (status === 'Awaiting Approval' || status === 'Partially Completed') return 'amber';
  if (status === 'Failed') return 'red';
  return 'silver';
}

export const TaskCenterPage: React.FC = () => {
  const { tasks, updateTask, navigate, logAudit } = useOmnitrixOS();
  const [statusTab, setStatusTab] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(tasks[0]?.id ?? null);

  const statuses = [
    'All',
    'Active',
    'Queued',
    'Awaiting Approval',
    'Completed',
    'Partially Completed',
    'Failed',
    'Cancelled',
  ];

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      const matchTab = statusTab === 'All' || t.status === statusTab;
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        t.requestedOperation.toLowerCase().includes(q) ||
        t.agentName.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q);
      return matchTab && matchSearch;
    });
  }, [search, statusTab, tasks]);

  const selectedTask: OsTask | null =
    tasks.find((t) => t.id === selectedTaskId) ?? filtered[0] ?? null;

  return (
    <div className="space-y-4">
      <OmniGlassPanel className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
              TASK CENTER & EXECUTION MONITOR
            </h1>
            <p className="text-xs text-[#94A4AE] mt-1">
              Track live command execution plans, approval gates, tool outputs, and verified outcomes.
            </p>
          </div>
          <div className="flex gap-2">
            <OmniSearch value={search} onChange={setSearch} placeholder="Search tasks..." className="w-56" />
            <OmniMetalButton size="sm" variant="lime" onClick={() => navigate('/daner')}>
              New Directive in DANER
            </OmniMetalButton>
          </div>
        </div>

        <div className="overflow-x-auto">
          <OmniTabs
            tabs={statuses.map((s) => ({
              id: s,
              label: s,
              count: s === 'All' ? tasks.length : tasks.filter((t) => t.status === s).length,
            }))}
            activeId={statusTab}
            onChange={setStatusTab}
          />
        </div>
      </OmniGlassPanel>

      {filtered.length === 0 ? (
        <OmniEmptyState
          icon={<Activity className="w-5 h-5" />}
          title="No Execution Tasks Recorded"
          description="Issue a command in DANER to observe step-by-step execution timelines, approval gates, and tool outputs here."
          action={
            <OmniMetalButton variant="lime" onClick={() => navigate('/daner')}>
              Open DANER
            </OmniMetalButton>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4 items-start">
          <OmniDataTable
            rows={filtered}
            keyExtractor={(t) => t.id}
            onRowClick={(t) => setSelectedTaskId(t.id)}
            columns={[
              {
                key: 'id',
                header: 'Task ID',
                render: (t) => <span className="font-mono-tech text-[11px] text-[#58DFFF]">{t.id}</span>,
              },
              {
                key: 'op',
                header: 'Requested Operation',
                render: (t) => (
                  <div className="max-w-[240px]">
                    <p className="truncate font-medium">{t.requestedOperation}</p>
                    <p className="text-[10px] text-[#94A4AE]">
                      {t.agentName} · {t.deviceName}
                    </p>
                  </div>
                ),
              },
              {
                key: 'mode',
                header: 'Mode',
                render: (t) => <span className="font-mono-tech uppercase">{t.executionMode}</span>,
              },
              {
                key: 'status',
                header: 'Status',
                render: (t) => <OmniStatusIndicator label={t.status} tone={taskTone(t.status)} />,
              },
            ]}
          />

          {selectedTask && (
            <OmniGlassPanel className="p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="font-mono-tech text-[#B6FF12]">{selectedTask.id}</span>
                <div className="flex gap-1.5">
                  {(selectedTask.status === 'Active' ||
                    selectedTask.status === 'Awaiting Approval') && (
                    <OmniMetalButton
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        updateTask(selectedTask.id, { status: 'Cancelled' });
                        logAudit({
                          category: 'Task',
                          summary: `Cancelled task ${selectedTask.id}.`,
                          status: 'Warning',
                        });
                      }}
                    >
                      <XCircle className="w-3 h-3" /> Cancel
                    </OmniMetalButton>
                  )}
                  {(selectedTask.status === 'Failed' || selectedTask.status === 'Cancelled') && (
                    <OmniMetalButton
                      size="sm"
                      variant="cobalt"
                      onClick={() => navigate('/daner')}
                    >
                      <RotateCcw className="w-3 h-3" /> Re-open in DANER
                    </OmniMetalButton>
                  )}
                </div>
              </div>

              <p className="font-medium text-[#F2F6F8]">{selectedTask.requestedOperation}</p>

              <OmniProgress
                percent={selectedTask.progressPercent}
                label="Measured Progress"
                tone={selectedTask.status === 'Awaiting Approval' ? 'amber' : 'lime'}
              />

              <div className="space-y-2 max-h-64 overflow-y-auto omni-scroll">
                {selectedTask.steps.map((st, idx) => (
                  <div key={st.id} className="p-2.5 rounded-xl bg-[#080C10] border border-white/10">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-[#F2F6F8]">
                        {idx + 1}. {st.title}
                      </span>
                      <span className="font-mono-tech text-[10px] text-[#58DFFF]">
                        {st.status}
                      </span>
                    </div>
                    {st.output && <p className="text-[11px] text-[#A6FF36] mt-1">{st.output}</p>}
                    {st.error && <p className="text-[11px] text-[#FFB5B5] mt-1">{st.error}</p>}
                  </div>
                ))}
              </div>

              {selectedTask.finalResult && (
                <div className="p-2.5 rounded-xl bg-[#081A0E] border border-[#A6FF36]/35 text-[#D8FFAA]">
                  {selectedTask.finalResult}
                </div>
              )}
            </OmniGlassPanel>
          )}
        </div>
      )}
    </div>
  );
};
