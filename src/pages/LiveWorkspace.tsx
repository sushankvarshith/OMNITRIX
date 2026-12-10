import { ModalDialog } from '../components/ui/ModalDialog';
import React, { useEffect, useRef, useState } from 'react';
import { Activity, ArrowLeft, Bot, Box, Code2, Cpu, Database, FileText, LayoutDashboard, Link2, LogOut, MessageSquare, Monitor, Network, Plus, RefreshCw, Settings, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { request } from '../services/liveApi';
import { useAuth } from '../auth/AuthGate';
import { agentCatalog } from '../../shared/agentCatalog';
import { useAgentLifecycle, AgentLifecycleButton } from '../store/AgentLifecycle';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import { AgentWorkspace } from './AgentWorkspace';
const DelegatorWorkspace = React.lazy(async () => ({ default: (await import('./DelegatorWorkspace')).DelegatorWorkspace }));
import './live.css';
import './agent-lifecycle.css';

const DanerWorkspacePage = React.lazy(async () => ({ default: (await import('./DanerWorkspacePage')).DanerWorkspacePage }));
const ScreenixWorkspace = React.lazy(() => import('./ScreenixWorkspace'));
const CallReceiverWorkspacePage = React.lazy(async () => ({ default: (await import('./CallReceiverWorkspacePage')).CallReceiverWorkspacePage }));
const CodePartnerWorkspacePage = React.lazy(async () => ({ default: (await import('./CodePartnerWorkspacePage')).CodePartnerWorkspacePage }));
const ResearchixWorkspace = React.lazy(async () => ({ default: (await import('./ResearchixWorkspace')).ResearchixWorkspace }));

const nav = [
  ['dashboard', 'Command Center', LayoutDashboard], ['daner', 'DANER', Zap],
   ['delegator', 'DELEGATOR', Network], ['agents/codepartner', 'CODEPARTNER', Code2],
    ['agents/research', 'RESEARCHIX', FileText],
   ['agents/observer', 'SCREENIX', Monitor], ['agents/call-receiver', 'Call Receiver', Cpu],
  ['chat', 'Main Chatbot', MessageSquare], ['studio', 'Agent Studio', Sparkles],
  ['my-agents', 'My Agents', Bot], ['explore', 'Explore Templates', Cpu],
   ['tasks', 'Task History', Activity], ['analytics', 'Performance', Activity], ['packages', 'Packages', Box],
   ['devices', 'Runtime & Devices', Monitor],
  ['integrations', 'Integrations', Link2], ['settings', 'Settings', Settings],
] as const;
const blankConfig = { name: '', description: '', instructions: 'Help the user accurately with the requested task.', mode: 'cloud', tools: ['text.generate'], maxSteps: 6, timeout: 120 };
const templates = [
  { ...blankConfig, name: 'Writing Assistant', description: 'Draft, edit, and summarize text.', instructions: 'Help the user write clear, accurate documents. Produce the requested text without claiming to save or send it.' },
  { ...blankConfig, name: 'Smart Tutor', description: 'Explain uploaded notes with source references.', tools: ['knowledge.answer'], instructions: 'Teach clearly using only the provided source material. Cite filename and line for factual claims. Acknowledge missing information.' },
  { ...blankConfig, name: 'Local Document Agent', description: 'Create and verify documents inside the Runtime workspace.', mode: 'local', tools: ['files.write', 'files.list'], instructions: 'Create user-approved text documents in the Runtime workspace and verify their contents.' },
];

function currentPage() {
  const path = window.location.pathname.slice(1);
  return path === 'runtime' ? 'devices' : path || 'dashboard';
}
export function LiveWorkspace() {
  const { navigate: osNavigate } = useOmnitrixOS();
  const [page, setPage] = useState(currentPage);
  const { user, signOut, clearSession } = useAuth();
  const currentUserId = useRef<string | undefined>(undefined);
  currentUserId.current = user?.id;
  const [health, setHealth] = useState<any>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<any>({});
  const { agents, refresh: refreshAgents, loading: agentsLoading, error: agentsError, activateBuiltin } = useAgentLifecycle();
  const workspaceAgent = page.startsWith('my-agents/')
    ? agents.find(a => a.id === page.slice('my-agents/'.length))
    : agents.find(a => a.builtinKey === agentCatalog.find(d => d.route === `/${page}`)?.key);
  const isAgentPage = page.startsWith('my-agents/') || agentCatalog.some(d => d.route === `/${page}`);
  const [devices, setDevices] = useState<any[]>([]);
  const [files, setFiles] = useState<any[]>([]);
  const [auth, setAuth] = useState({ name: '', email: '', password: '' });
  const [config, setConfig] = useState<any>(blankConfig);
  const [editing, setEditing] = useState('');
  const [prompt, setPrompt] = useState('');
  const [input, setInput] = useState('');
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [filename, setFilename] = useState('notes.md');
  const [selectedTask, setSelectedTask] = useState<any>(null);
  const [conversation, setConversation] = useState<any>(null);
  const [deviceToken, setDeviceToken] = useState('');
  const [filter, setFilter] = useState('');
  const [versions, setVersions] = useState<any[]>([]);
  function go(next: string) {
    setPage(next); setError(''); setNotice(''); setFilter('');
    osNavigate(`/${next}` as any);
    window.dispatchEvent(new CustomEvent('omnitrix-navigate'));
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    request('/health').then(setHealth).catch(e => setError(e.message));
    const pop = () => setPage(currentPage());
    window.addEventListener('popstate', pop);
    window.addEventListener('omnitrix-navigate', pop);
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('omnitrix-navigate', pop);
    };
  }, []);
  async function load() {
    const loadingUser = user?.id;
    const [, d, f] = await Promise.all([refreshAgents(), request('/devices'), request('/files')]);
    if (currentUserId.current !== loadingUser) return;
    setDevices(d); setFiles(f);
    const endpoint: Record<string, string> = { dashboard: '/dashboard', tasks: '/tasks', analytics: '/tasks', packages: '/packages', chat: '/conversations', integrations: '/integrations' };
    if (endpoint[page]) {
      const result = await request(endpoint[page]);
      if (currentUserId.current !== loadingUser) return;
      setData((prev: any) => ({ ...prev, [page]: result }));
      if (selectedTask && Array.isArray(result)) setSelectedTask(result.find(t => t.id === selectedTask.id) || selectedTask);
    }
  }
  useEffect(() => {
    if (!user || isAgentPage) return;
    let live = true;
    const refresh = () => load().catch(e => { if (live) setError(e.message); });
    void refresh();
    const timer = setInterval(refresh, 4000);
    return () => { live = false; clearInterval(timer); };
  }, [user, page, selectedTask?.id, isAgentPage]);
  async function act(fn: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const button = (label: string, fn: () => Promise<void>, secondary = false) => <button disabled={busy} className={secondary ? 'secondary' : ''} onClick={() => void act(fn)}>{label}</button>;
  const empty = (text: string) => <div className="live-empty"><Cpu size={30} /><p>{text}</p></div>;

  const taskView = (t: any) => <article key={t.id} className="live-card task-card">
    <div className="live-row"><span className={`live-badge ${t.status.toLowerCase()}`}>{t.status.replaceAll('_', ' ')}</span><small>{t.mode} · {t.tool}</small></div>
    <h3>{t.input}</h3><small>{new Date(t.createdAt).toLocaleString()}</small>
    {t.path && <pre>{t.path}{'\n'}{t.content}</pre>}
    <div className="live-actions">
      <button className="secondary" onClick={() => setSelectedTask(t)}>Inspect timeline</button>
      {t.status === 'WAITING_APPROVAL' && button('Approve operation', async () => { await request(`/tasks/${t.id}/approval`, 'POST', {}); await load(); })}
      {['WAITING_APPROVAL', 'QUEUED', 'RUNNING'].includes(t.status) && button('Cancel', async () => { await request(`/tasks/${t.id}/cancel`, 'POST', {}); await load(); }, true)}
    </div>
    {t.result?.text && <pre className="live-output">{t.result.text}</pre>}
    {t.error && <p className="live-error">{t.error}</p>}
  </article>;
  return <div className="live-root">
    <a className="omni-skip" href="#workspace-main" onClick={e => { e.preventDefault(); document.getElementById('workspace-main')?.focus(); }}>Skip to workspace</a>
    <aside className="live-sidebar">
      <a
        href="/"
        className="live-brand"
        onClick={(e) => {
          e.preventDefault();
          osNavigate('/');
          window.dispatchEvent(new CustomEvent('omnitrix-navigate'));
        }}
      >
        <div className="live-emblem"><Cpu size={24} /></div><span>OMNITRIX<small>CONNECTED INTELLIGENCE</small></span>
      </a>
      <p className="eyebrow">WORKSPACE</p>
      <nav aria-label="Workspace">{nav.map(([key, label, Icon]) => <button key={key} aria-current={page === key ? 'page' : undefined} className={page === key ? 'active' : ''} onClick={() => go(key)}><Icon size={17} />{label}</button>)}</nav>
      <div className="live-operator"><span className="live-avatar">{user.name.slice(0, 2).toUpperCase()}</span><div>{user.name}<small>{user.email}</small></div><button aria-label="Sign out" onClick={() => void act(signOut)}><LogOut size={17} /></button></div>
    </aside>
    <main className="live-main" id="workspace-main" tabIndex={-1}>
       <header className="live-header"><div><p className="eyebrow">OMNITRIX OS / {isAgentPage ? 'AGENT WORKSPACE' : page.replaceAll('-', ' ')}</p><h1>{workspaceAgent?.config.name || nav.find(n => n[0] === page)?.[1] || 'Agent workspace'}</h1></div><div className="live-actions"><span className="live-badge">PERSISTENT WORKSPACE</span><button className="secondary" aria-label="Refresh" onClick={() => void act(load)}><RefreshCw size={16} /></button></div></header>
      {agentsError && <div className="live-error" role="alert">{agentsError}</div>}
      {error && <div className="live-error" role="alert">{error}</div>}
      {notice && <div className="live-notice" role="status">{notice}</div>}
      {!health?.modelConfigured && <div className="live-info">Model provider needs setup. Add GEMINI_API_KEY to the server’s .env. Agent configuration, packages, and local file tasks work without a model key.</div>}
       {page === 'delegator' ? (
         <React.Suspense fallback={<p role="status">Loading DELEGATOR mission control...</p>}><DelegatorWorkspace /></React.Suspense>
       ) : page === 'agents/observer' ? (
         <React.Suspense fallback={<p role="status">Loading SCREENIX…</p>}><ScreenixWorkspace /></React.Suspense>
       ) : page === 'daner' ? (
        <React.Suspense fallback={<p role="status">Loading DANER workspace...</p>}><DanerWorkspacePage /></React.Suspense>
      ) : page === 'agents/call-receiver' ? (
        <React.Suspense fallback={<p role="status">Loading AI Call Receiver...</p>}><CallReceiverWorkspacePage /></React.Suspense>
      ) : page === 'agents/codepartner' ? (
       <React.Suspense fallback={<p role="status">Loading CODEPARTNER IDE...</p>}><CodePartnerWorkspacePage /></React.Suspense>
       ) : page === 'agents/research' ? (
         <React.Suspense fallback={<p role="status">Initializing RESEARCHIX...</p>}><ResearchixWorkspace /></React.Suspense>
      ) : (
        isAgentPage && (workspaceAgent ? <AgentWorkspace key={`${workspaceAgent.id}:${workspaceAgent.version}`} agent={workspaceAgent} onNavigate={go} onEdit={() => { setConfig(workspaceAgent.config); setEditing(workspaceAgent.id); go('studio'); }} /> : <div className="live-empty" role="status">{agentsLoading ? 'Loading your agent…' : 'Agent unavailable. Refresh or choose an agent from My Agents.'}</div>)
      )}
      {page === 'dashboard' && <>
        <section className="live-hero"><p className="eyebrow">YOUR INTELLIGENCE, CONNECTED</p><h2>Build agents.<br /><span>Execute with confidence.</span></h2><p>Every operation has a traceable state, an explicit tool, and a durable result.</p><div className="live-actions"><button onClick={() => go('studio')}><Plus size={16} />Create an agent</button><button className="secondary" onClick={() => go('daner')}>Open DANER</button></div><Cpu className="hero-core" /></section>
        <div className="live-stats">{[['Agents', data.dashboard?.agents], ['Active tasks', data.dashboard?.active], ['Completed', data.dashboard?.completed], ['Devices', data.dashboard?.devices]].map(([label, value]) => <article className="live-card" key={label}><small>{label}</small><strong>{value ?? '—'}</strong></article>)}</div>
        <section className="live-card"><h2>Recent activity</h2>{data.dashboard?.activity?.length ? data.dashboard.activity.map((a: any) => <div className="live-list-row" key={a.id}><Activity size={16} /><span>{a.action}</span><small>{new Date(a.createdAt).toLocaleString()}</small></div>) : empty('Your workspace is ready. Create your first agent to begin.')}</section>
      </>}
      {page === 'studio' && <div className="live-columns"><section className="live-card"><p className="eyebrow">01 / DESIGN</p><h2>{editing ? 'Edit immutable version' : 'Create an agent'}</h2>
        <label>Describe your agent<textarea value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="A tutor that explains my lecture notes…" /></label>
        {button('Generate configuration', async () => { setConfig(await request('/agents/generate', 'POST', { prompt })); setNotice('Configuration generated. Review before saving.'); })}
        <hr /><label>Name<input value={config.name} onChange={e => setConfig({ ...config, name: e.target.value })} /></label>
        <label>Description<input value={config.description} onChange={e => setConfig({ ...config, description: e.target.value })} /></label>
        <label>System instructions<textarea rows={7} value={config.instructions} onChange={e => setConfig({ ...config, instructions: e.target.value })} /></label>
        <label>Execution mode<select value={config.mode} onChange={e => setConfig({ ...config, mode: e.target.value, tools: e.target.value === 'local' ? ['files.write', 'files.list'] : ['text.generate'] })}><option value="cloud">Cloud</option><option value="local">Local Runtime</option></select></label>
        <label>Allowed tools{(config.mode === 'local' ? ['files.write', 'files.list'] : ['text.generate', 'knowledge.answer']).map(t => <span className="live-check" key={t}><input type="checkbox" checked={config.tools.includes(t)} onChange={e => setConfig({ ...config, tools: e.target.checked ? [...config.tools, t] : config.tools.filter((v: string) => v !== t) })} />{t}</span>)}</label>
        {button(editing ? 'Save new version' : 'Save agent', async () => { await request(editing ? `/agents/${editing}` : '/agents', editing ? 'PATCH' : 'POST', config); setEditing(''); setConfig(blankConfig); go('my-agents'); })}
      </section><section className="live-card"><p className="eyebrow">02 / VALIDATE</p><h2>Configuration preview</h2><pre>{JSON.stringify(config, null, 2)}</pre><p className="muted">Save → Test → Activate → Run or Export. Editing creates a new immutable version and requires a new test.</p><h3>Runtime permissions</h3><p>{config.mode === 'local' ? 'File tools are restricted to the Runtime workspace. Writes create new files only, require task approval, and are verified by checksum.' : 'Cloud text tools have no device-control permissions.'}</p></section></div>}
      {page === 'explore' && <><p className="muted">Start with a supported workflow. Customize the configuration before activation.</p><div className="live-grid">{templates.map(t => <article className="live-card" key={t.name}><div className="live-emblem"><Bot /></div><h2>{t.name}</h2><p>{t.description}</p><span className="live-badge">{t.mode}</span><pre>{t.tools.join('\n')}</pre><button onClick={() => { setConfig(t); setEditing(''); go('studio'); }}>Customize template</button></article>)}</div><div className="live-info">Deep Research with live search, screen observation, phone calls, Android, and iOS need additional provider or native adapters. They are not activated in this release.</div></>}
      {page === 'my-agents' && <><div className="live-row"><input aria-label="Search agents" placeholder="Search agents…" value={filter} onChange={e => setFilter(e.target.value)} /><button onClick={() => { setEditing(''); setConfig(blankConfig); go('studio'); }}>New agent</button></div><div className="live-grid">{agents.filter(a => a.config.name.toLowerCase().includes(filter.toLowerCase())).map(a => <article className="live-card" key={a.id}><div className="live-row"><Bot className="lime" /><span className="live-badge">{a.status}</span></div><h2>{a.config.name}</h2><p>{a.config.description}</p><small>Version {a.version} · {a.config.mode}</small><div className="live-actions">
        <button className="secondary" onClick={() => { setConfig(a.config); setEditing(a.id); go('studio'); }}>Edit</button>
        {button('Test', async () => { const result = await request(`/agents/${a.id}/test`, 'POST', { input: 'Describe your capabilities and limitations.' }); setNotice(result.text); await load(); }, true)}
        <AgentLifecycleButton agent={a} />
        {button('Export', async () => { await request(`/agents/${a.id}/packages`, 'POST', {}); go('packages'); }, true)}
        {button('Versions', async () => { setVersions(await request(`/agents/${a.id}/versions`)); }, true)}
        {button('Duplicate', async () => { await request('/agents', 'POST', { ...a.config, name: `${a.config.name} copy` }); await load(); }, true)}
        {button('Archive', async () => { await request(`/agents/${a.id}/archive`, 'POST', {}); await load(); }, true)}
        <button className="secondary" onClick={() => go(agentCatalog.find(d => d.key === a.builtinKey)?.route.slice(1) || `my-agents/${a.id}`)}>Open workspace</button>
      </div></article>)}</div>{!agents.length && empty('No agents yet. Build one in Agent Studio.')}{!!versions.length && <section className="live-card"><h2>Immutable version history</h2>{versions.map(v => <details key={v.id}><summary>Version {v.number} · {new Date(v.createdAt).toLocaleString()}</summary><pre>{JSON.stringify(v.config, null, 2)}</pre></details>)}</section>}</>}
      {page === 'tasks' && <><input aria-label="Filter tasks" placeholder="Filter by description or status…" value={filter} onChange={e => setFilter(e.target.value)} />{(data.tasks || []).filter((t: any) => `${t.input} ${t.status}`.toLowerCase().includes(filter.toLowerCase())).map(taskView)}{!data.tasks?.length && empty('No tasks yet. Start a task in DANER.')}</>}
      {page === 'analytics' && <section className="live-card"><p className="eyebrow">PERFORMANCE</p><h2>Task execution overview</h2><div className="live-stats">{[
        ['Total tasks', (data.analytics || []).length],
        ['Completed', (data.analytics || []).filter((task: any) => task.status === 'COMPLETED').length],
        ['Failed', (data.analytics || []).filter((task: any) => task.status === 'FAILED').length],
        ['In progress', (data.analytics || []).filter((task: any) => ['QUEUED', 'RUNNING', 'AWAITING_APPROVAL'].includes(task.status)).length],
      ].map(([label, value]) => <article className="live-card" key={label}><small>{label}</small><strong>{value}</strong></article>)}</div>
        <h3 className="mt-5">Recent task durations</h3>{(data.analytics || []).slice(0, 8).map((task: any) => <div className="live-list-row" key={task.id}><Activity size={16} /><span className="truncate">{task.input}</span><span className="live-badge">{task.status}</span><small>{task.createdAt ? new Date(task.createdAt).toLocaleString() : ''}</small></div>)}
        {!data.analytics?.length && empty('Performance data will appear after you run tasks.')}
      </section>}
      {page === 'chat' && <div className="live-columns chat-columns"><section className="live-card"><h2>Conversations</h2>{button('New conversation', async () => { setConversation(await request('/conversations', 'POST', {})); await load(); })}{(data.chat || []).map((c: any) => <button key={c.id} className="live-thread secondary" onClick={() => setConversation(c)}>{c.title}</button>)}</section><section className="live-card"><h2>{conversation?.title || 'Main Chatbot'}</h2><div className="live-messages">{conversation?.messages.map((m: any, i: number) => <article className={`live-message ${m.role}`} key={i}><small>{m.role}</small><pre>{m.text}</pre></article>)}{!conversation && empty('Create or select a conversation.')}</div><form onSubmit={e => { e.preventDefault(); void act(async () => { const c = conversation || await request('/conversations', 'POST', {}); setConversation(await request(`/conversations/${c.id}/messages`, 'POST', { text: input })); setInput(''); await load(); }); }}><label>Message<textarea required value={input} onChange={e => setInput(e.target.value)} placeholder="Ask anything…" /></label><button disabled={busy}>{busy ? 'Thinking…' : 'Send message'}</button></form></section></div>}
      {page === 'packages' && <><p className="muted">Versioned JSON packages with SHA-256 integrity. Runtime also verifies provenance against your account’s saved version.</p><div className="live-grid">{(data.packages || []).map((p: any) => <article className="live-card" key={p.id}><Box className="lime" /><h2>{p.name}</h2><p>Version {p.version} · {p.payload.config.mode}</p><small>SHA-256</small><code className="live-hash">{p.checksum}</code><a className="live-button" href={`/api/v1/packages/${p.id}/download`}>Download .omniagent</a></article>)}</div>{!data.packages?.length && empty('Export an agent from My Agents to create a package.')}</>}
      {page === 'devices' && <><section className="live-card"><h2>Connect desktop Runtime</h2><p>The Runtime CLI executes approved file operations on the machine where it runs.</p><label>Device name<input value={filename} onChange={e => setFilename(e.target.value)} placeholder="My desktop" /></label>{button('Issue device credential', async () => { const d = await request('/devices/register', 'POST', { name: filename }); setDeviceToken(d.token); await load(); })}{deviceToken && <div className="live-notice"><p>Copy this token now. It is shown only in this session.</p><code className="live-hash">{deviceToken}</code><button className="secondary" onClick={() => setDeviceToken('')}>Hide token</button></div>}
        <details><summary>PowerShell setup instructions</summary><pre>{`$env:OMNITRIX_DEVICE_TOKEN="your-device-token"\n$env:OMNITRIX_ALLOW_FILES="true"\n$env:OMNITRIX_WORKSPACE="D:\\OmnitrixWorkspace"\nnpm run runtime -- import .\\agent.omniagent --grant-files\nnpm run runtime -- run\n\n# Check installed and available versions\nnpm run runtime -- sync`}</pre><p>Import each new package version explicitly to review permissions. Runtime requires Node.js 24. Tokens should be supplied through your OS credential manager in deployments.</p></details></section><div className="live-grid">{devices.map(d => <article className="live-card" key={d.id}><Monitor className="lime" /><h2>{d.name}</h2><span className="live-badge">{d.revoked ? 'REVOKED' : d.lastSeen && Date.now() - Date.parse(d.lastSeen) < 15000 ? 'ONLINE' : 'OFFLINE'}</span><p>Last seen: {d.lastSeen ? new Date(d.lastSeen).toLocaleString() : 'Awaiting first heartbeat'}</p><h3>Installed agents</h3>{d.installations.map((i: any) => <p key={i.agentId}>{agents.find(a => a.id === i.agentId)?.config.name || i.agentId} · v{i.version}{agents.find(a => a.id === i.agentId)?.version > i.version ? ' · Update available' : ''}</p>)}{!d.revoked && button('Revoke device', async () => { await request(`/devices/${d.id}/revoke`, 'POST', {}); await load(); }, true)}</article>)}</div></>}
      {page === 'knowledge' && <><section className="live-card"><h2>Add knowledge</h2><p>Upload UTF-8 text, Markdown, or CSV. Documents remain private to your account and can be selected for Smart Tutor tasks.</p><label>Upload document<input type="file" accept=".txt,.md,.csv" onChange={e => { const f = e.target.files?.[0]; if (f) void act(async () => { if (f.size > 100000) throw new Error('Maximum document size is 100 KB.'); if (!/\.(txt|md|csv)$/i.test(f.name)) throw new Error('Select text, Markdown, or CSV.'); await request('/files', 'POST', { name: f.name, content: await f.text() }); await load(); }); }} /></label><small>PDF, OCR, and vector indexing are not yet implemented.</small></section><div className="live-grid">{files.map(f => <article className="live-card" key={f.id}><FileText className="lime" /><h2>{f.name}</h2><small>{f.content.length.toLocaleString()} characters</small><details><summary>Preview source</summary><pre>{f.content}</pre></details>{button('Remove', async () => { await request(`/files/${f.id}`, 'DELETE'); setFileIds(fileIds.filter(id => id !== f.id)); await load(); }, true)}</article>)}</div></>}
      {page === 'integrations' && <div className="live-grid">{(data.integrations || []).map((i: any) => <article className="live-card" key={i.id}><Link2 className="lime" /><h2>{i.name}</h2><p>{i.status}</p><small>{i.scopes.join(', ')}</small></article>)}</div>}
      {page === 'settings' && <div className="live-columns"><section className="live-card"><h2>Account & privacy</h2><label>Operator<input readOnly value={user.name} /></label><label>Email<input readOnly value={user.email} /></label><a className="live-button" href="/api/v1/account/export">Export account data</a><hr /><h3>Delete account</h3><p>Deletes your account, sessions, agents, knowledge, and task records. Local Runtime files remain on your device.</p><label>Confirm password<input type="password" value={auth.password} onChange={e => setAuth({ ...auth, password: e.target.value })} /></label>{button('Permanently delete account', async () => { if (!window.confirm('Permanently delete all server account data?')) return; await request('/account', 'DELETE', { password: auth.password }); clearSession(); }, true)}</section><section className="live-card"><h2>System configuration</h2><p>Model: {health?.model}</p><p>Runtime: {health?.runtimeVersion}</p><p>Storage: SQLite WAL, server-owned records</p><p>Sessions: HttpOnly cookie, seven-day expiry</p><p>Local tools: explicit enablement, scoped files, approval, checksum verification</p><p className="muted">This release is desktop-first. Provider OAuth, password recovery, native mobile apps, signed installers, and production infrastructure are pending.</p></section></div>}
      {selectedTask && <ModalDialog className="live-modal" label="Task timeline" onClose={() => setSelectedTask(null)}><section className="live-card"><div className="live-row"><h2>Execution timeline</h2><button className="secondary" onClick={() => setSelectedTask(null)}>Close</button></div><p>{selectedTask.input}</p><ol className="live-timeline">{selectedTask.events.map((event: any, i: number) => <li key={i}><span className="live-badge">{event.status}</span><p>{event.message}</p><small>{new Date(event.at).toLocaleString()}</small></li>)}</ol>{selectedTask.result && <pre>{selectedTask.result.text}</pre>}<small>Task {selectedTask.id}</small></section></ModalDialog>}
      <footer className="live-footer"><ShieldCheck size={14} /> Authenticated workspace · Server-persisted records · Explicit tool execution</footer>
    </main>
  </div>;
}
