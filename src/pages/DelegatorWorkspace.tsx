import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, CheckCircle2, Circle, Download, Network, Play, Radio, ShieldCheck, Square, XCircle, Zap } from 'lucide-react';
import { request } from '../services/liveApi';
import { useAgentLifecycle } from '../store/AgentLifecycle';

type Capability = {
  agentKey: string;
  agentName: string;
  description: string;
  availability: string;
  health: string;
};

type Mission = {
  id: string;
  objective: string;
  status: string;
  createdAt: string;
  tasks: Array<{ id: string; agentKey: string; agentName: string; capability: string; dependencies: string[]; status: string; output?: string; error?: string; verification?: { passed: boolean; evidence: string[] }; artifacts?: Array<{ id: string; name: string; uri?: string }> }>;
  events: Array<{ id: string; type: string; at: string; taskId?: string; payload?: any }>;
};

const terminal = new Set(['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED']);

export const DelegatorWorkspace: React.FC = () => {
  const { agents, activateBuiltin } = useAgentLifecycle();
  const [objective, setObjective] = useState('');
  const [followup, setFollowup] = useState('');
  const [mission, setMission] = useState<Mission | null>(null);
  const [history, setHistory] = useState<Mission[]>([]);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const streamRef = useRef<EventSource | null>(null);
  const delegator = agents.find(agent => agent.builtinKey === 'delegator');
  const active = delegator?.status === 'ACTIVE';

  const connect = (missionId: string) => {
    streamRef.current?.close();
    const stream = new EventSource(`/api/v1/delegator/missions/${missionId}/events`);
    const handleEvent = (event: MessageEvent) => {
      const update = JSON.parse(event.data);
      setMission(current => current ? {
        ...current,
        events: [...(current.events || []).filter(item => item.id !== update.id), update],
        status: update.type === 'mission.completed' ? 'COMPLETED'
          : update.type === 'mission.failed' ? 'FAILED'
          : update.type === 'mission.finished' ? update.payload?.status || current.status
          : update.type === 'mission.cancel_requested' ? 'CANCELLED'
          : current.status,
      } : current);
      void request<Mission>(`/delegator/missions/${missionId}`).then(latest => {
        setMission(latest);
        setHistory(previous => [latest, ...previous.filter(item => item.id !== latest.id)]);
      }).catch(() => {});
    };
    stream.onmessage = handleEvent;
    stream.addEventListener('delegator', handleEvent);
    stream.onerror = () => stream.close();
    streamRef.current = stream;
  };

  useEffect(() => {
    void Promise.all([
      request<Capability[]>('/delegator/capabilities'),
      request<Mission[]>('/delegator/missions'),
    ]).then(([available, missions]) => {
      setCapabilities(available);
      setHistory(missions);
      const current = missions.find(item => !terminal.has(item.status));
      if (current) { setMission(current); connect(current.id); }
    }).catch(errorValue => setError(errorValue instanceof Error ? errorValue.message : 'Unable to load DELEGATOR.'));
    return () => streamRef.current?.close();
  }, []);

  const startMission = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!objective.trim()) return;
    setBusy(true); setError('');
    try {
      const created = await request<Mission>('/delegator/missions', 'POST', { objective });
      setMission(created);
      setHistory(previous => [created, ...previous.filter(item => item.id !== created.id)]);
      setObjective('');
      connect(created.id);
    } catch (errorValue) {
      setError(errorValue instanceof Error ? errorValue.message : 'Mission could not be started.');
    } finally { setBusy(false); }
  };

  const cancel = async () => {
    if (!mission) return;
    try { setMission(await request<Mission>(`/delegator/missions/${mission.id}/cancel`, 'POST', {})); }
    catch (errorValue) { setError(errorValue instanceof Error ? errorValue.message : 'Cancellation failed.'); }
  };
  const continueMission = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mission || !followup.trim()) return;
    try {
      const next = await request<Mission>(`/delegator/missions/${mission.id}/continue`, 'POST', { instruction: followup });
      setMission(next); setHistory(previous => [next, ...previous.filter(item => item.id !== next.id)]); setFollowup(''); connect(next.id);
    } catch (errorValue) { setError(errorValue instanceof Error ? errorValue.message : 'Continuation failed.'); }
  };
  const retry = async () => {
    if (!mission) return;
    try {
      const next = await request<Mission>(`/delegator/missions/${mission.id}/retry`, 'POST', {});
      setMission(next); setHistory(previous => [next, ...previous.filter(item => item.id !== next.id)]); connect(next.id);
    } catch (errorValue) { setError(errorValue instanceof Error ? errorValue.message : 'Retry failed.'); }
  };

  const activeKeys = useMemo(() => new Set((mission?.tasks || []).map(task => task.agentKey)), [mission]);
  const completedTasks = mission?.tasks.filter(task => task.status === 'COMPLETED').length ?? 0;
  const failedTasks = mission?.tasks.filter(task => task.status === 'FAILED').length ?? 0;
  const resultReport = useMemo(() => {
    if (!mission) return '';
    const sections = mission.tasks.map((task, index) => [
      `## ${index + 1}. ${task.agentName} — ${task.capability}`,
      `**Status:** ${task.status}`,
      task.output?.trim() || (task.error ? `**Issue:** ${task.error}` : '_No written output was returned for this stage._'),
      ...(task.artifacts?.length ? ['**Artifacts:**', ...task.artifacts.map(artifact => `- ${artifact.name}${artifact.uri ? ` — ${artifact.uri}` : ''}`)] : []),
      ...(task.verification ? [`**Verification:** ${task.verification.passed ? 'Passed' : 'Not passed'}${task.verification.evidence.length ? ` — ${task.verification.evidence.join('; ')}` : ''}`] : []),
    ].join('\n\n'));
    return [
      '# DELEGATOR Mission Results',
      `**Mission:** ${mission.objective}`,
      `**Status:** ${mission.status}`,
      `**Created:** ${new Date(mission.createdAt).toLocaleString()}`,
      `**Stages:** ${completedTasks} completed, ${failedTasks} failed, ${mission.tasks.length} total`,
      '',
      '## Complete Report',
      sections.join('\n\n---\n\n') || '_No task results are available yet._',
      ...(mission.events.some(event => event.type === 'verification.completed')
        ? ['', '## Overall Verification', `Mission verification event recorded. Final status: **${mission.status}**.`]
        : []),
    ].join('\n\n');
  }, [mission, completedTasks, failedTasks]);

  const downloadReport = () => {
    if (!mission || !resultReport) return;
    const blob = new Blob([resultReport], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `delegator-mission-${mission.id.slice(0, 8)}-report.md`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      <section className="live-card agent-control-panel is-active overflow-hidden relative">
        <div className="absolute inset-0 pointer-events-none opacity-20 bg-[radial-gradient(circle_at_50%_0%,#58DFFF,transparent_48%)]" />
        <div className="relative flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl border border-[#58DFFF]/60 bg-[#071B2A] flex items-center justify-center shadow-[0_0_35px_rgba(88,223,255,.25)]">
              <Network className="w-8 h-8 text-[#58DFFF]" />
            </div>
            <div>
              <p className="eyebrow text-[#58DFFF]">MISSION CONTROL · MULTI-AGENT SUPERVISOR</p>
              <h2 className="text-2xl font-display tracking-widest text-white">DELEGATOR</h2>
              <p className="text-sm text-[#A9B7C8]">One Command. Multiple Agents. Complete Execution.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`live-badge ${active ? 'active' : 'paused'}`}><span />{active ? 'READY' : 'PAUSED'}</span>
            {!active && <button onClick={() => void activateBuiltin('delegator')} className="live-button"><Play size={14} /> Activate</button>}
          </div>
        </div>
      </section>

      {error && <div className="live-error" role="alert">{error}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,.8fr)] gap-4">
        <section className="live-card">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div><p className="eyebrow">MISSION COMMAND</p><h2>What should the agent network complete?</h2></div>
            <Zap className="text-[#B7FF00]" size={20} />
          </div>
          <form onSubmit={startMission} className="space-y-3">
            <textarea
              value={objective}
              onChange={event => setObjective(event.target.value)}
              disabled={busy}
              rows={5}
              maxLength={20000}
              placeholder="Example: Research the latest solar-panel efficiency improvements, compare the evidence, and give me a concise recommendation."
              className="w-full min-h-[130px]"
              required
            />
            <div className="flex items-center justify-between gap-3">
              <small className="muted">DELEGATOR uses only active, registered capabilities. Maximum 6 tasks and 2 concurrent agents.</small>
              <button className="live-button" disabled={busy || !objective.trim()}>{busy ? 'Planning…' : 'Start mission'}</button>
            </div>
          </form>
          {mission && (
            <div className="mt-5 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0"><p className="eyebrow">ACTIVE MISSION</p><h3 className="max-w-[min(70vw,56rem)] max-h-16 overflow-hidden text-ellipsis break-words">{mission.objective}</h3></div>
                {!terminal.has(mission.status) && <button className="secondary" onClick={() => void cancel()}><Square size={13} /> Cancel mission</button>}
              </div>
              <div className="mission-network mt-4">
                <div className="mission-core"><Network size={18} /><span>DELEGATOR</span></div>
                <div className="mission-nodes">
                   {mission.tasks.map(task => (
                    <div className={`mission-node ${task.status.toLowerCase()}`} key={task.id}>
                      {task.status === 'COMPLETED' ? <CheckCircle2 size={15} /> : task.status === 'FAILED' ? <XCircle size={15} /> : <Circle size={15} />}
                      <strong>{task.agentName}</strong><small>{task.capability} · {task.status}</small>{task.error && <small className="text-[#F87171]">{task.error}</small>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="live-card">
          <div className="flex items-center justify-between"><div><p className="eyebrow">CAPABILITY REGISTRY</p><h2>Agent network</h2></div><Radio className="text-[#58DFFF]" size={18} /></div>
          <div className="space-y-2 mt-4">
            {capabilities.map(capability => (
              <div className={`flex items-center gap-3 p-2 rounded-lg border ${activeKeys.has(capability.agentKey) ? 'border-[#58DFFF]/70 bg-[#0A2230]' : 'border-white/10 bg-[#081224]'}`} key={capability.agentKey}>
                <span className={`w-2 h-2 rounded-full ${capability.availability === 'available' ? 'bg-[#B7FF00]' : 'bg-[#64748B]'}`} />
                <div className="min-w-0 flex-1"><strong className="text-xs">{capability.agentName}</strong><p className="text-[10px] text-[#8EA4C4] truncate">{capability.description}</p></div>
                <div className="flex items-center gap-2">
                  <small className="text-[10px] text-[#94A4AE]">{capability.availability}</small>
                  {capability.availability !== 'available' && capability.agentKey !== 'screen-observer' && (
                    <button className="secondary text-[10px] px-2 py-1" onClick={() => void activateBuiltin(capability.agentKey)}>Activate</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {mission && (
        <section className="live-card">
          <div className="flex items-center gap-2 mb-3"><Activity size={16} className="text-[#B7FF00]" /><div><p className="eyebrow">MISSION PERFORMANCE</p><h2>Execution summary</h2></div></div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Status', mission.status],
              ['Total stages', String(mission.tasks.length)],
              ['Completed', String(completedTasks)],
              ['Failed', String(failedTasks)],
            ].map(([label, value]) => <div key={label} className="p-3 rounded-lg border border-white/10 bg-[#081224]"><small className="muted">{label}</small><p className="mt-1 font-semibold">{value}</p></div>)}
          </div>
        </section>
      )}

      {mission && (
        <section className="live-card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2"><CheckCircle2 size={16} className="text-[#58DFFF]" /><div><p className="eyebrow">MISSION RESULTS</p><h2>Complete result report</h2></div></div>
            <button className="live-button" onClick={downloadReport} disabled={!mission.tasks.length}><Download size={15} /> Download report</button>
          </div>
          <p className="muted mb-3">Consolidated mission outcome, agent findings, verification, and generated artifacts.</p>
          <article className="rounded-xl border border-[#58DFFF]/20 bg-[#06101D] p-4 sm:p-6 max-h-[680px] overflow-auto">
            <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-7 text-[#DCE7F9]">{resultReport}</pre>
          </article>
        </section>
      )}

      {mission && (
        <section className="live-card">
          <div className="flex items-center gap-2 mb-3"><Activity size={16} className="text-[#58DFFF]" /><div><p className="eyebrow">LIVE EXECUTION STREAM</p><h2>{mission.status}</h2></div></div>
          <div className="space-y-2 max-h-[360px] overflow-auto">
            {[...(mission.events || [])].reverse().map(event => (
              <div className="flex gap-3 border-b border-white/5 pb-2 text-xs" key={event.id}>
                <span className="text-[#64748B] whitespace-nowrap">{new Date(event.at).toLocaleTimeString()}</span>
                <span className="text-[#DCE7F9] whitespace-nowrap">{event.type.replaceAll('.', ' ')}</span>
                {event.payload?.error && <span className="text-[#F87171] max-w-[22rem] truncate">{event.payload.error}</span>}
                {event.payload?.outputPreview && <span className="text-[#94A4AE] max-w-[28rem] truncate">{event.payload.outputPreview}</span>}
              </div>
            ))}
          </div>
          {mission.tasks.flatMap(task => task.artifacts || []).length > 0 && <div className="flex flex-wrap gap-2 mt-4">{mission.tasks.flatMap(task => task.artifacts || []).map(artifact => artifact.uri ? <a className="live-badge hover:border-[#B7FF00]" href={artifact.uri} download key={artifact.id}>{artifact.name} ↓</a> : <span className="live-badge" key={artifact.id}>{artifact.name}</span>)}</div>}
        </section>
      )}

      {mission && terminal.has(mission.status) && (
        <section className="live-card">
          <div className="flex items-center justify-between gap-3 mb-3"><div><p className="eyebrow">CONTEXTUAL FOLLOW-UP</p><h2>Continue this mission</h2></div><Zap className="text-[#B7FF00]" size={18} /></div>
          <form onSubmit={continueMission} className="flex gap-2">
            <input value={followup} onChange={event => setFollowup(event.target.value)} className="flex-1" maxLength={20000} placeholder="Use the verified results to… / Fix the remaining errors…" />
            <button className="live-button" disabled={!followup.trim()}>Continue</button>
            {mission.status !== 'COMPLETED' && <button type="button" className="secondary" onClick={() => void retry()}>Retry failed stages</button>}
          </form>
        </section>
      )}

      <section className="live-card">
        <div className="flex items-center gap-2 mb-3"><ShieldCheck size={16} className="text-[#B7FF00]" /><div><p className="eyebrow">MISSION HISTORY</p><h2>Verified runs</h2></div></div>
        {!history.length ? <p className="muted">No missions yet.</p> : <div className="space-y-2">{history.slice(0, 8).map(item => <button className="w-full min-w-0 text-left p-3 rounded-lg border border-white/10 hover:border-[#58DFFF]/60 overflow-hidden" key={item.id} onClick={() => { setMission(item); connect(item.id); }}><div className="flex min-w-0 justify-between gap-3"><strong className="min-w-0 max-w-[75%] truncate">{item.objective}</strong><span className="live-badge shrink-0">{item.status}</span></div><small className="muted">{item.tasks.length} task(s) · {new Date(item.createdAt).toLocaleString()}</small></button>)}</div>}
      </section>
    </div>
  );
};
