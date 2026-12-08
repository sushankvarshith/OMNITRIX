import { agentCatalog } from '../../shared/agentCatalog';

const key = 'omnitrix16.workspace.v1';
export const demoUser = { id: 'omnitrix16-guest', name: 'Demo Operator', email: 'judge@example.test' };
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const health = { status: 'online', modelConfigured: false, model: 'Browser simulator', runtimeVersion: 'Static demo' };
const defaults = { mode: 'cloud', tools: ['text.generate'], timeout: 120, maxSteps: 6 };
type Row = Record<string, any>;
type Workspace = Record<'agents' | 'versions' | 'tasks' | 'conversations' | 'devices' | 'packages' | 'files' | 'activity', Row[]>;
const collectionNames = ['agents', 'versions', 'tasks', 'conversations', 'devices', 'packages', 'files', 'activity'] as const;

function initial(): Workspace {
  const agents = agentCatalog.map(({ key, name, description, instructions, tools }) => ({
    id: key, builtinKey: key, config: { ...defaults, name, description, instructions, tools },
    status: 'PAUSED', version: 1, testedVersion: 1,
  }));
  return {
    agents, versions: agents.map(a => version(a)), tasks: [], conversations: [], packages: [], files: [],
    devices: [{ id: 'demo-device', name: 'Simulated desktop', installations: [] }], activity: [],
  };
}
function version(agent: Row) {
  return { id: id(), agentId: agent.id, number: agent.version, createdAt: now(), config: agent.config };
}
function find(rows: Row[], rowId: string) {
  const row = rows.find(r => r.id === rowId);
  if (!row) throw new Error('This demo record no longer exists.');
  return row;
}
function reply(text: string, db: Workspace) {
  if (/\b(time|date)\b/i.test(text)) return `Your browser clock reads ${new Date().toLocaleString()}.`;
  if (/\b(status|summary|dashboard)\b/i.test(text)) return `Demo workspace: ${db.agents.length} agents, ${db.tasks.length} tasks and ${db.files.length} knowledge documents.`;
  if (/\b(agent|studio)\b/i.test(text)) return 'Open Agent Studio, describe an assistant, then generate and save its configuration. Test and activate it from My Agents.';
  if (/\b(email|gmail|inbox)\b/i.test(text)) return 'Sample inbox: one message from the judging team, “Your showcase slot is confirmed.” This is sample data; no mailbox was accessed.';
  if (/^open\s+/i.test(text)) return `Launch preview: ${text.replace(/^open\s+/i, '').slice(0, 120)}. The browser simulator leaves applications closed.`;
  return `Demo preview for “${text.slice(0, 180)}”. Try “workspace status” for a live count or “what time is it?” for the browser clock.`;
}
function loadWorkspace(): Workspace {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || 'null');
    if (!parsed || typeof parsed !== 'object') return initial();
    const candidate = parsed as Record<string, unknown>;
    if (!collectionNames.every(name => Array.isArray(candidate[name]))) return initial();
    return candidate as Workspace;
  } catch {
    // Corrupt or unavailable browser storage should never blank the application.
    return initial();
  }
}
function draftConfig(prompt: string) {
  const config = { ...defaults, name: prompt.split(/\s+/).slice(0, 5).join(' '), description: prompt, instructions: prompt };
  if (/\b(call|caller|receptionist|reception)\b/i.test(prompt)) {
    return { ...config, name: 'Call Reception Assistant', instructions: `${prompt}\nDraft a greeting, record the reason for the call, and suggest a human follow-up. Work from the supplied transcript only.` };
  }
  if (/\b(tutor|teach|study)\b/i.test(prompt)) {
    return { ...config, name: 'Study Assistant', tools: ['knowledge.answer'] };
  }
  if (/\b(local|desktop)\b/i.test(prompt) && /\b(file|files|document|documents)\b/i.test(prompt)) {
    return { ...config, mode: 'local', tools: ['files.write', 'files.list'] };
  }
  return config;
}
function taskState(task: Row, status: string, message: string) {
  task.status = status;
  task.events.push({ at: now(), status, message });
  if (status === 'COMPLETED') task.result = { text: message };
  return task;
}
async function dispatch(db: Workspace, path: string, method: string, body: Row) {
  const [, group, item, action, builtinAction] = path.split('/');
  const { agents, tasks, devices, conversations, files } = db;
  if (path === '/dashboard') return { agents: agents.length, active: tasks.filter(t => ['WAITING_APPROVAL', 'QUEUED'].includes(t.status)).length, completed: tasks.filter(t => t.status === 'COMPLETED').length, devices: devices.filter(d => !d.revoked).length, activity: db.activity.slice(0, 20) };
  if (path === '/integrations') return [{ id: 'voice', name: 'Browser voice', status: 'Available on supported browsers', scopes: ['Speech recognition', 'Speech synthesis'] }];
  if (path === '/account/export') return { user: demoUser, workspace: db };
  if (group === 'agents') {
    if (item === 'bootstrap') return agents;
    if (item === 'generate') {
      const prompt = body.prompt?.trim();
      if (!prompt) throw new Error('Describe your agent first.');
      return draftConfig(prompt);
    }
    if (!item && method === 'GET') return agents;
    if (!item || method === 'PATCH') {
      if (!body.name?.trim() || !body.instructions?.trim() || !body.tools?.length) throw new Error('Provide a name, instructions and at least one tool.');
      const agent = item ? find(agents, item) : { id: id(), version: 0 };
      Object.assign(agent, { version: agent.version + 1, config: body, status: 'DRAFT' });
      if (!item) agents.unshift(agent);
      db.versions.unshift(version(agent));
      return agent;
    }
    const agent = find(agents, item === 'builtin' ? action : item);
    switch (builtinAction || action) {
      case 'versions': return db.versions.filter(v => v.agentId === agent.id);
      case 'test':
        agent.testedVersion = agent.version;
        if (agent.status !== 'ACTIVE') agent.status = 'TESTED';
        return { text: `Demo test passed: ${agent.config.name} supports ${agent.config.tools.join(', ')}.` };
      case 'activate':
        if (agent.testedVersion !== agent.version) throw new Error('Test this version before activation.');
        agent.status = 'ACTIVE'; return agent;
      case 'archive': agent.status = 'ARCHIVED'; return agent;
      case 'pause': agent.status = 'PAUSED'; return agent;
      case 'packages': {
        const payload = { agentId: agent.id, version: agent.version, config: agent.config };
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
        const checksum = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
        const pkg = { id: id(), name: agent.config.name, version: agent.version, payload, checksum };
        db.packages.unshift(pkg); return pkg;
      }
    }
  }
  if (group === 'conversations') {
    if (!item && method === 'GET') return conversations;
    if (!item) {
      const thread = { id: id(), title: 'New conversation', messages: [] };
      conversations.unshift(thread); return thread;
    }
    const thread = find(conversations, item);
    thread.title = thread.messages.length ? thread.title : body.text.slice(0, 50);
    thread.messages.push({ role: 'user', text: body.text }, { role: 'assistant', text: reply(body.text, db) });
    return thread;
  }
  if (group === 'tasks') {
    if (!item && method === 'GET') return tasks;
    if (!item) {
      const agent = find(agents, body.agentId);
      if (agent.status !== 'ACTIVE') throw new Error('Activate this agent first.');
      if (!agent.config.tools.includes(body.tool)) throw new Error('Select a tool enabled for this agent.');
      const task = { ...body, id: id(), mode: agent.config.mode, events: [], createdAt: now() };
      tasks.unshift(task);
      if (body.tool.startsWith('files.')) return taskState(task, 'WAITING_APPROVAL', 'Review simulated device operation.');
      const sources = files.filter(f => body.fileIds?.includes(f.id));
      const reception = agent.builtinKey === 'call-receiver' || /\b(call|reception)\b/i.test(agent.config.name);
      const sample = reception
        ? `Sample receptionist reply: “Thanks for calling. Who should we contact for follow-up?”\nCaller note: ${body.input.slice(0, 240)}\nSuggested next step: confirm contact details with the caller. No call was placed or answered.`
        : reply(body.input, db);
      const text = sources.map(f => `${f.name}: ${f.content.slice(0, 250)}`).join('\n') || sample;
      return taskState(task, 'COMPLETED', text);
    }
    const task = find(tasks, item);
    if (task.status !== 'WAITING_APPROVAL') throw new Error('This task is no longer awaiting approval.');
    if (action === 'approval') return taskState(task, 'COMPLETED', 'Simulated operation approved. No device was accessed.');
    if (action === 'cancel') return taskState(task, 'CANCELLED', 'Cancelled.');
    throw new Error('Unknown task action.');
  }
  if (group === 'devices') {
    if (!item) return devices;
    if (item === 'register') {
      devices.push({ id: id(), name: body.name, installations: [] });
      return { token: 'demo-only-no-runtime-access' };
    }
    find(devices, item).revoked = true; return {};
  }
  if (group === 'files') {
    if (method === 'GET') return files;
    if (method === 'DELETE') db.files = files.filter(f => f.id !== item);
    else files.unshift({ id: id(), name: body.name, content: body.content });
    return {};
  }
  if (group === 'packages') return item ? find(db.packages, item) : db.packages;
  if (group === 'daner') {
    if (item === 'ensure-running') return { status: 'ready' };
    if (item === 'voice') return { running: false, events: [] };
    if (item === 'gmail' && action === 'status') return { connected: false, mode: 'demo', address: '', oauth_client_available: false };
    if (item === 'api') return { tools: ['demo.preview'] };
    if (item === 'plan') {
      const requiresApproval = /\b(send|delete|write|open)\b/i.test(body.command);
      const task = { id: id(), agentId: 'daner', mode: 'demo', tool: 'demo.preview', input: body.command, createdAt: now(), events: [] };
      tasks.unshift(task);
      taskState(task, requiresApproval ? 'WAITING_APPROVAL' : 'QUEUED', 'Prepared browser simulation.');
      return { taskId: task.id, assistantSummary: 'Prepared a simulated response.', proposedAction: body.command, targetResource: 'Demo workspace', expectedResult: 'Text preview', dataAccessed: 'Command text', riskExplanation: 'No external action is performed.', requiresApproval, requiredPermissions: [], selectedTools: [task.tool], steps: [{ title: 'Preview command', purpose: body.command, tool: task.tool, requiresApproval, canExecuteInCloud: true }] };
    }
    if (item === 'tasks') return find(tasks, action);
    if (item === 'execute-step') return { output: reply(body.command, db) };
    if (['execute', 'approve', 'cancel'].includes(item)) {
      const task = find(tasks, body.task_id);
      const cancelled = item === 'cancel' || body.approved === false;
      const result = cancelled ? 'Cancelled.' : reply(task.input, db);
      taskState(task, cancelled ? 'CANCELLED' : 'COMPLETED', result);
      return { task_id: task.id, status: task.status, result };
    }
  }
  throw new Error(`Unavailable in the browser demo: ${path}`);
}

export async function demoRequest(path: string, method = 'GET', body: any = {}): Promise<any> {
  if (path === '/health') return health;
  if (path === '/me') return demoUser;
  const run = async () => {
    if (path === '/account' && method === 'DELETE') {
      for (const name of Object.keys(localStorage)) if (name.startsWith('omnitrix16.')) localStorage.removeItem(name);
      return {};
    }
    const saved = localStorage.getItem(key);
    const db = loadWorkspace();
    const result = await dispatch(db, path, method, body || {});
    if (method !== 'GET' && !/bootstrap|ensure-running|\/voice\//.test(path)) {
      db.activity.unshift({ id: id(), action: `${method} ${path}`, createdAt: now() });
      db.activity.length = Math.min(db.activity.length, 100);
    }
    if (!saved || method !== 'GET') {
      try {
        localStorage.setItem(key, JSON.stringify(db));
      } catch {
        throw new Error('Browser storage is unavailable or full. Export your demo data and try again.');
      }
    }
    return result;
  };
  return navigator.locks ? navigator.locks.request(key, run) : run();
}
