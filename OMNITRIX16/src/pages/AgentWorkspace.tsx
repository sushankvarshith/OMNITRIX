import React, { useEffect, useState } from 'react';
import { Bot, Clock3, FileText, ShieldCheck } from 'lucide-react';
import { AgentLifecycleButton, LiveAgent, useAgentLifecycle } from '../store/AgentLifecycle';
import { catalogEntry } from '../../shared/agentCatalog';
import { request } from '../services/liveApi';

export function AgentWorkspace({ agent, onNavigate, onEdit }: { agent: LiveAgent; onNavigate: (page: string) => void; onEdit: () => void }) {
  const { refresh } = useAgentLifecycle();
  const [input, setInput] = useState('');
  const [tool, setTool] = useState(agent.config.tools[0]);
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [files, setFiles] = useState<any[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [filename, setFilename] = useState('notes.md');
  const [content, setContent] = useState('');
  const [tasks, setTasks] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const active = agent.status === 'ACTIVE';
  const definition = catalogEntry(agent.builtinKey || '');
  useEffect(() => {
    let live = true;
    const load = async () => {
      const [allTasks, docs, nodes] = await Promise.all([request('/tasks'), request('/files'), request('/devices')]);
      if (live) { setTasks(allTasks.filter((t: any) => t.agentId === agent.id)); setFiles(docs); setDevices(nodes.filter((d: any) => !d.revoked)); }
    };
    const updateSources = () => { void load().catch(e => { if (live) setError(e.message); }); };
    const poll = () => { void request('/tasks').then(all => { if (live) setTasks(all.filter((t: any) => t.agentId === agent.id)); }).catch(e => { if (live) setError(e.message); }); };
    updateSources(); const timer = setInterval(poll, 4000);
    window.addEventListener('focus', updateSources);
    return () => { live = false; clearInterval(timer); window.removeEventListener('focus', updateSources); };
  }, [agent.id]);
  async function act(fn: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function taskAction(id: string, action: string) {
    const next = await request(`/tasks/${id}/${action}`, 'POST', {});
    setTasks(prev => prev.map(t => t.id === id ? next : t));
  }
  return <>
    <section className={`live-card agent-control-panel ${active ? 'is-active' : ''}`}>
      <div className="agent-control-heading"><div className="live-emblem"><Bot /></div><div><p className="eyebrow">{definition ? 'OMNITRIX CORE AGENT' : 'YOUR CUSTOM AGENT'} · VERSION {agent.version}</p><h2>{agent.config.name}</h2><p>{agent.config.description}</p></div></div>
      <div className="agent-control-actions"><span className={`live-badge agent-state ${active ? 'active' : 'paused'}`}><span />{agent.status}</span><AgentLifecycleButton agent={agent} /></div>
      <p className="agent-lifecycle-note"><ShieldCheck size={14} />{active ? 'Enabled for new tasks.' : 'New tasks and queued work are on hold.'} Pausing holds queued work; work already running can finish. Use Cancel to stop an individual task.</p>
    </section>
    {definition && <div className="live-info">{definition.scope} Activation enables this agent’s configured workspace; provider and device setup still apply.</div>}
    {error && <div role="alert" className="live-error">{error}</div>}
    {notice && <div role="status" className="live-notice">{notice}</div>}
    <div className="live-columns">
      <section className="live-card"><p className="eyebrow">AGENT WORKSPACE</p><h2>Start a task</h2>
        {!active && <div className="live-info">Activate {agent.config.name} above to start or resume work.</div>}
        <form onSubmit={e => { e.preventDefault(); void act(async () => {
          const task = await request('/tasks', 'POST', { input, agentId: agent.id, tool, fileIds, ...(tool.startsWith('files.') ? { deviceId } : {}), ...(tool === 'files.write' ? { path: filename, content } : {}), idempotencyKey: crypto.randomUUID() });
          setTasks(prev => [task, ...prev]); setNotice(`Task accepted: ${task.status.replaceAll('_', ' ')}.`);
        }); }}>
          <fieldset disabled={!active || busy} className="agent-task-fields">
            <label>Tool<select value={tool} onChange={e => setTool(e.target.value)}>{agent.config.tools.map(t => <option key={t}>{t}</option>)}</select></label>
            <label>{agent.builtinKey === 'call-receiver' ? 'Caller transcript or greeting scenario' : agent.builtinKey === 'screen-observer' ? 'Describe the interface or error' : 'What would you like this agent to do?'}<textarea required maxLength={20000} rows={5} value={input} onChange={e => setInput(e.target.value)} placeholder="Describe your task…" /></label>
            {tool === 'knowledge.answer' && <label>Source documents{files.map(f => <span className="live-check" key={f.id}><input type="checkbox" checked={fileIds.includes(f.id)} onChange={e => setFileIds(e.target.checked ? [...fileIds, f.id] : fileIds.filter(id => id !== f.id))} />{f.name}</span>)}{!files.length && <small>No documents uploaded yet. Add learning material in Knowledge.</small>}</label>}
            {tool.startsWith('files.') && <label>Runtime device<select required value={deviceId} onChange={e => setDeviceId(e.target.value)}><option value="">Choose your device</option>{devices.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
            {tool === 'files.write' && <><label>New file name<input required value={filename} onChange={e => setFilename(e.target.value)} /></label><label>Exact file contents<textarea value={content} onChange={e => setContent(e.target.value)} /></label></>}
            <button type="submit" disabled={!active || busy || (tool === 'knowledge.answer' && !fileIds.length)}>{busy ? 'Submitting…' : tool.startsWith('files.') ? 'Request approval' : 'Run task'}</button>
          </fieldset>
        </form>
        <div className="live-actions"><button className="secondary" onClick={() => onNavigate('knowledge')}><FileText size={15} />Manage knowledge</button><button className="secondary" onClick={onEdit}>Edit configuration</button></div>
      </section>
      <section className="live-card"><h2>Agent configuration</h2><div className="live-row"><small>Execution</small><span className="live-badge">{agent.config.mode}</span></div><p className="muted">Allowed tools</p><pre>{agent.config.tools.join('\n')}</pre><details><summary>Instructions</summary><pre>{agent.config.instructions}</pre></details><p className="muted">Each agent has its own activation state. Activating this agent does not pause your other agents.</p>
        {!(agent.builtinKey && agent.version === 1) && agent.testedVersion !== agent.version && <><div className="live-info">Test this edited configuration before activation.</div><button disabled={busy} onClick={() => void act(async () => { const result = await request(`/agents/${agent.id}/test`, 'POST', {}); await refresh(); setNotice(result.text); })}>Test this version</button></>}
      </section>
    </div>
    <div className="live-row"><h2>Agent task history</h2><span className="live-badge">{tasks.length} TASKS</span></div>
    {!tasks.length && <div className="live-empty"><Clock3 size={28} /><p>No tasks yet. Activate the agent and submit its first task.</p></div>}
    {tasks.map(task => <article className="live-card" key={task.id}><div className="live-row"><h3>{task.input}</h3><span className={`live-badge ${task.status.toLowerCase()}`}>{task.status.replaceAll('_', ' ')}</span></div>
      {!active && task.status === 'QUEUED' && <p className="muted">Waiting for this agent to be activated.</p>}
      {task.path && <pre>{task.path}{'\n'}{task.content}</pre>}
      {task.result && <pre>{task.result.text}</pre>}{task.error && <p className="live-error">{task.error}</p>}
      <div className="live-actions">{task.status === 'WAITING_APPROVAL' && <button disabled={busy || !active} onClick={() => void act(() => taskAction(task.id, 'approval'))}>Approve exact operation</button>}
        {['QUEUED', 'WAITING_APPROVAL', 'RUNNING'].includes(task.status) && <button disabled={busy} className="secondary" onClick={() => void act(() => taskAction(task.id, 'cancel'))}>Cancel task</button>}</div>
      <details><summary>Execution timeline</summary>{task.events.map((event: any, i: number) => <p key={i}><span className="live-badge">{event.status}</span> {event.message}<small>{new Date(event.at).toLocaleString()}</small></p>)}</details>
    </article>)}
  </>;
}
