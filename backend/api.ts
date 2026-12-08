import express from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db, id, now, hash, list, get, put, remove, audit, passwordHash, passwordMatches, configSchema, buildPackage, validatePackage, tasks, taskGet, taskEvent, transaction } from './core';
import { generate } from './model';
import { bootstrapAgents, changeAgentStatus, activeAgentForTask } from './agents';
import { catalogEntry } from '../shared/agentCatalog';

export const api = express.Router();
const wrap = (fn: any): express.RequestHandler => (req, res, next) => { void Promise.resolve().then(() => fn(req, res, next)).catch(next); };
const fail = (message: string, status = 400) => { throw Object.assign(new Error(message), { status }); };
const owner = (req: any): string => req.user.id;
function sessionToken(req: express.Request) {
  return req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith('omni_session='))?.slice('omni_session='.length);
}
export function sessionUser(req: express.Request) {
  const token = sessionToken(req);
  if (!token) return undefined;
  return db.prepare('SELECT u.id,u.email,u.name FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?').get(hash(token), Date.now());
}
const rates = new Map<string, { count: number; until: number }>();
api.use((req: any, res, next) => {
  req.requestId = id();
  res.setHeader('X-Request-ID', req.requestId);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.headers.origin && req.headers.origin !== (process.env.APP_URL || `http://${req.headers.host}`)) return res.status(403).json({ error: { code: 'ORIGIN_DENIED', message: 'Origin not allowed', requestId: req.requestId } });
  const key = req.ip || 'local';
  const rate = rates.get(key);
  if (!rate || rate.until < Date.now()) rates.set(key, { count: 1, until: Date.now() + 60000 });
  else if (++rate.count > 180) return res.status(429).json({ error: { code: 'RATE_LIMIT', message: 'Too many requests. Try again shortly.' } });
  if (rates.size > 10000) for (const [k, v] of rates) if (v.until < Date.now()) rates.delete(k);
  next();
});
api.get('/health', (_req, res) => res.json({ status: 'ok', modelConfigured: !!process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', runtimeVersion: '1.0.0' }));
const credentials = z.object({ email: z.string().trim().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(10).max(128), name: z.string().trim().min(2).max(100).optional() }).strict();
for (const action of ['register', 'login']) api.post(`/auth/${action}`, wrap((req: any, res: any) => {
  const c = credentials.parse(req.body);
  let user: any = db.prepare('SELECT * FROM users WHERE email=?').get(c.email);
  if (action === 'register') {
    if (user) fail('Unable to register this email.', 409);
    user = { id: id(), email: c.email, name: c.name || c.email.split('@')[0] };
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(user.id, user.email, user.name, passwordHash(c.password));
  } else if (!user || !passwordMatches(c.password, user.password)) fail('Invalid email or password', 401);
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token), user.id, Date.now() + 7 * 86400000);
  res.cookie('omni_session', token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 86400000, path: '/' });
  audit(user.id, `auth.${action}`, user.id);
  res.json({ user: { id: user.id, email: user.email, name: user.name } });
}));
api.use(wrap((req: any, _res: any, next: any) => {
  const bearer = req.headers.authorization?.replace(/^Bearer /, '');
  if (bearer) {
    const row: any = db.prepare("SELECT owner,data FROM records WHERE kind='devices' AND json_extract(data,'$.tokenHash')=?").get(hash(bearer));
    if (!row || JSON.parse(row.data).revoked) fail('Device credential revoked or invalid', 401);
    req.device = JSON.parse(row.data);
    req.user = db.prepare('SELECT id,email,name FROM users WHERE id=?').get(row.owner);
  } else {
    req.user = sessionUser(req);
  }
  if (!req.user) fail('Sign in to continue', 401);
  if (req.device && !req.path.startsWith('/runtime/')) fail('Device tokens only authorize Runtime operations', 403);
  next();
}));
api.get('/me', (req: any, res) => res.json(req.user));
api.post('/auth/logout', (req, res) => {
  const token = sessionToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token));
  res.clearCookie('omni_session', { path: '/' }); res.json({ ok: true });
});
api.get('/dashboard', (req: any, res) => {
  const own = owner(req);
  const all = tasks(own);
  res.json({ agents: list('agents', own).length, tasks: all.length, completed: all.filter(t => t.status === 'COMPLETED').length, active: all.filter(t => ['QUEUED', 'RUNNING', 'WAITING_APPROVAL'].includes(t.status)).length, devices: list('devices', own).filter(d => !d.revoked).length, activity: list('audit', own).slice(0, 20) });
});
api.get('/agents', (req, res) => res.json(list('agents', owner(req))));
api.post('/agents/bootstrap', wrap((req: any, res: any) => res.json(bootstrapAgents(owner(req)))));
api.post('/agents/builtin/:key/activate', wrap((req: any, res: any) => {
  if (!catalogEntry(req.params.key)) fail('Unknown wheel agent.', 404);
  const agent = bootstrapAgents(owner(req)).find(a => a.builtinKey === req.params.key);
  res.json(changeAgentStatus(owner(req), agent.id, 'activate'));
}));
api.post('/agents/generate', wrap(async (req: any, res: any) => {
  const prompt = z.string().min(10).max(8000).parse(req.body.prompt);
  const output = await generate(prompt, 'Return ONLY JSON with name, description, instructions, mode ("cloud"), tools (["text.generate"] or ["knowledge.answer"]), maxSteps (6), timeout (120). Design an agent for the requested goal. Do not invent supported tools.');
  const config = configSchema.parse(JSON.parse(output.text.replace(/^```(?:json)?\s*|\s*```$/g, '')));
  res.json(config);
}));
api.post('/agents', wrap((req: any, res: any) => {
  const config = configSchema.parse(req.body);
  const a = { id: id(), config, status: 'DRAFT', version: 1, createdAt: now() };
  transaction(() => {
    put('agents', owner(req), a);
    put('versions', owner(req), { id: id(), agentId: a.id, number: 1, config, createdAt: now() });
    audit(owner(req), 'agent.created', a.id);
  });
  res.status(201).json(a);
}));
api.get('/agents/:id/versions', wrap((req: any, res: any) => {
  get('agents', req.params.id, owner(req));
  res.json(list('versions', owner(req)).filter(v => v.agentId === req.params.id));
}));
api.patch('/agents/:id', wrap((req: any, res: any) => {
  const config = configSchema.parse(req.body);
  const a = transaction(() => {
    const a = get('agents', req.params.id, owner(req));
    a.config = config; a.version++; a.status = 'DRAFT'; delete a.testedVersion;
    put('versions', owner(req), { id: id(), agentId: a.id, number: a.version, config, createdAt: now() });
    audit(owner(req), 'agent.versioned', a.id);
    return put('agents', owner(req), a);
  });
  res.json(a);
}));
api.post('/agents/:id/test', wrap(async (req: any, res: any) => {
  const a = get('agents', req.params.id, owner(req));
  configSchema.parse(a.config);
  const output = a.config.mode === 'local'
    ? { text: 'Schema and local tool compatibility passed. Actual file execution requires Runtime and approval.' }
    : await generate(z.string().min(1).max(8000).parse(req.body.input || 'Describe your purpose.'), `${a.config.instructions}\nSandbox: text response only; no tool actions.`, a.config.timeout * 1000);
  const latest = get('agents', a.id, owner(req));
  if (latest.version !== a.version) fail('Agent changed during testing. Test the new version.', 409);
  latest.testedVersion = a.version;
  if (latest.status === 'DRAFT') latest.status = 'TESTED';
  put('agents', owner(req), latest); res.json(output);
}));
for (const action of ['activate', 'pause', 'archive']) api.post(`/agents/:id/${action}`, wrap((req: any, res: any) => {
  res.json(changeAgentStatus(owner(req), req.params.id, action as 'activate' | 'pause' | 'archive'));
}));
api.post('/agents/:id/packages', wrap((req: any, res: any) => {
  const a = get('agents', req.params.id, owner(req));
  const version = list('versions', owner(req)).find(v => v.agentId === a.id && v.number === a.version);
  const envelope = buildPackage(a, version);
  const pkg = put('packages', owner(req), { id: id(), agentId: a.id, name: a.config.name, version: a.version, createdAt: now(), ...envelope });
  audit(owner(req), 'package.built', pkg.id); res.json(pkg);
}));
api.get('/packages', (req, res) => res.json(list('packages', owner(req))));
api.get('/packages/:id/download', wrap((req: any, res: any) => {
  const p = get('packages', req.params.id, owner(req));
  res.setHeader('Content-Disposition', `attachment; filename="${p.agentId}-v${p.version}.omniagent"`);
  res.json({ payload: p.payload, checksum: p.checksum });
}));
api.get('/tasks', (req, res) => res.json(tasks(owner(req))));
api.get('/tasks/:id', wrap((req: any, res: any) => res.json(taskGet(req.params.id, owner(req)))));
api.post('/tasks', wrap((req: any, res: any) => {
  const body = z.object({ input: z.string().min(1).max(20000), agentId: z.string().optional(), deviceId: z.string().optional(), tool: z.enum(['text.generate', 'knowledge.answer', 'files.write', 'files.list']).default('text.generate'), fileIds: z.array(z.string()).max(5).default([]), path: z.string().max(200).optional(), content: z.string().max(100000).optional(), idempotencyKey: z.string().max(100).optional() }).strict().parse(req.body);
  const own = owner(req);
  // Direct DANER submissions share the same lifecycle gate as its workspace.
  const resolvedId = body.agentId || bootstrapAgents(own).find(a => a.builtinKey === 'daner').id;
  const agent = activeAgentForTask(own, resolvedId);
  if (!agent.config.tools.includes(body.tool)) fail('Tool is not allowed by this agent.', 403);
  body.fileIds.forEach(key => get('files', key, own));
  const local = body.tool.startsWith('files.');
  if (local) {
    if (!body.deviceId) fail('Select a registered Runtime device.');
    const device = get('devices', body.deviceId!, own);
    if (device.revoked) fail('Device has been revoked.', 403);
    if (body.tool === 'files.write' && (!body.path || body.content === undefined)) fail('File path and content are required.');
  }
  const task = transaction(() => {
    if (body.idempotencyKey) {
      const row: any = db.prepare("SELECT data FROM jobs WHERE owner=? AND json_extract(data,'$.idempotencyKey')=?").get(own, body.idempotencyKey);
      if (row) {
        const old = JSON.parse(row.data);
        if (old.requestHash !== hash(JSON.stringify(body))) fail('Idempotency key already used for another request.', 409);
        return old;
      }
    }
    const task = { ...body, agentId: resolvedId, id: id(), owner: own, requestHash: hash(JSON.stringify(body)), mode: local ? 'local' : 'cloud', status: local ? 'WAITING_APPROVAL' : 'QUEUED', instructions: agent.config.instructions, timeout: agent.config.timeout, version: agent.version, createdAt: now(), events: [{ at: now(), status: 'CREATED', message: local ? 'Review the exact file operation before approval. Files are scoped to Runtime workspace.' : 'Accepted for durable cloud execution.' }] };
    db.prepare('INSERT INTO jobs(id,owner,status,data) VALUES(?,?,?,?)').run(task.id, own, task.status, JSON.stringify(task));
    audit(own, 'task.created', task.id); return task;
  });
  res.status(202).json(task);
}));
api.post('/tasks/:id/:action', wrap((req: any, res: any) => {
  const task = transaction(() => {
    const t = taskGet(req.params.id, owner(req));
    if (req.params.action === 'approval' && t.status === 'WAITING_APPROVAL') {
      if (t.agentId) activeAgentForTask(owner(req), t.agentId);
      taskEvent(t, 'QUEUED', 'User approved the exact operation.');
    }
    else if (req.params.action === 'cancel' && ['QUEUED', 'WAITING_APPROVAL', 'RUNNING'].includes(t.status)) taskEvent(t, 'CANCELLED', 'Cancellation requested. A local operation already in progress may have completed; inspect Runtime workspace.');
    else fail('Invalid task transition.', 409);
    return t;
  }); res.json(task);
}));
api.get('/devices', (req, res) => res.json(list('devices', owner(req)).map(({ tokenHash, ...d }) => d)));
api.post('/devices/register', wrap((req: any, res: any) => {
  const name = z.string().min(2).max(100).parse(req.body.name);
  const token = randomBytes(32).toString('hex');
  const device = put('devices', owner(req), { id: id(), name, tokenHash: hash(token), revoked: false, createdAt: now(), installations: [], lastSeen: null });
  audit(owner(req), 'device.registered', device.id);
  res.status(201).json({ id: device.id, token, name });
}));
api.post('/devices/:id/revoke', wrap((req: any, res: any) => {
  const d = get('devices', req.params.id, owner(req)); d.revoked = true;
  put('devices', owner(req), d); audit(owner(req), 'device.revoked', d.id); res.json({ ok: true });
}));
api.use('/runtime', (req: any, res, next) => req.device ? next() : res.status(403).json({ error: { message: 'Runtime device token required.' } }));
api.post('/runtime/heartbeat', wrap((req: any, res: any) => {
  const d = get('devices', req.device.id, owner(req)); d.lastSeen = now();
  put('devices', owner(req), d); res.json({ ok: true });
}));
api.get('/runtime/sync', (req: any, res) => {
  res.json({ agents: list('agents', owner(req)).filter(a => a.status !== 'ARCHIVED').map(a => ({ id: a.id, name: a.config.name, version: a.version })), installations: req.device.installations });
});
api.get('/runtime/pending', (req: any, res) => res.json(tasks(owner(req)).filter(t => t.deviceId === req.device.id && t.status === 'RUNNING')));
api.post('/runtime/installations', wrap((req: any, res: any) => {
  const envelope = validatePackage(req.body);
  const a = get('agents', envelope.payload.agentId, owner(req));
  const v = list('versions', owner(req)).find(v => v.agentId === a.id && v.number === envelope.payload.version);
  if (!v || buildPackage(a, v).checksum !== envelope.checksum) fail('Package does not match an authorized immutable version.', 403);
  const d = get('devices', req.device.id, owner(req));
  d.installations = [...d.installations.filter((i: any) => i.agentId !== a.id), { agentId: a.id, version: v.number, permissions: envelope.payload.permissions, installedAt: now() }];
  put('devices', owner(req), d); audit(owner(req), 'runtime.installed', a.id);
  res.json({ ok: true });
}));
api.post('/runtime/claim', wrap((req: any, res: any) => {
  const task = transaction(() => {
    const candidates = tasks(owner(req)).reverse().filter(t => t.deviceId === req.device.id && t.status === 'QUEUED');
    const activeIds = new Set(list('agents', owner(req)).filter(a => a.status === 'ACTIVE').map(a => a.id));
    const t = candidates.find(t => !t.agentId || (activeIds.has(t.agentId) && req.device.installations.some((i: any) => i.agentId === t.agentId && i.version === t.version && i.permissions.includes(t.tool))));
    if (!t) return null;
    taskEvent(t, 'RUNNING', 'Registered Runtime claimed approved operation.');
    return t;
  }); res.json(task);
}));
api.post('/runtime/tasks/:id/result', wrap((req: any, res: any) => {
  const report = z.object({ success: z.boolean(), output: z.string().max(200000), checksum: z.string().optional() }).strict().parse(req.body);
  transaction(() => {
    const t = taskGet(req.params.id, owner(req));
    if (t.deviceId !== req.device.id || t.status !== 'RUNNING') fail('Task cannot accept this result.', 409);
    if (report.success && t.tool === 'files.write' && report.checksum !== hash(t.content)) fail('File verification checksum mismatch.');
    t.result = { text: report.output, checksum: report.checksum };
    taskEvent(t, report.success ? 'COMPLETED' : 'FAILED', report.success ? 'Runtime reported verified tool result.' : report.output);
  }); res.json({ ok: true });
}));
api.get('/files', (req, res) => res.json(list('files', owner(req))));
api.post('/files', wrap((req: any, res: any) => {
  const data = z.object({ name: z.string().min(1).max(200), content: z.string().min(1).max(100000) }).strict().parse(req.body);
  if (list('files', owner(req)).length >= 100) fail('Knowledge document limit reached.');
  res.status(201).json(put('files', owner(req), { ...data, id: id(), createdAt: now() }));
}));
api.delete('/files/:id', wrap((req: any, res: any) => { get('files', req.params.id, owner(req)); remove('files', req.params.id, owner(req)); res.json({ ok: true }); }));
api.get('/conversations', (req, res) => res.json(list('conversations', owner(req))));
api.post('/conversations', (req, res) => res.status(201).json(put('conversations', owner(req), { id: id(), title: 'New conversation', messages: [], createdAt: now() })));
api.post('/conversations/:id/messages', wrap(async (req: any, res: any) => {
  const text = z.string().min(1).max(20000).parse(req.body.text);
  const c = get('conversations', req.params.id, owner(req));
  const result = await generate([...c.messages.slice(-12), { role: 'user', text }].map(m => `${m.role}: ${m.text}`).join('\n'));
  const current = get('conversations', c.id, owner(req));
  current.title = text.slice(0, 60);
  current.messages.push({ role: 'user', text, at: now() }, { role: 'assistant', text: result.text, at: now(), usage: result.usage });
  put('conversations', owner(req), current); res.json(current);
}));
api.get('/integrations', (_req, res) => res.json([
  { id: 'gemini', name: 'Google Gemini', status: process.env.GEMINI_API_KEY ? 'Configured (not connection-tested)' : 'Requires GEMINI_API_KEY', scopes: ['text generation'] },
  ...['Web search', 'Email / Calendar', 'Telephony', 'Speech provider'].map(name => ({ id: name, name, status: 'Not implemented', scopes: [] })),
]));
api.get('/account/export', (req: any, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="omnitrix-account.json"');
  res.json({ user: req.user, records: db.prepare("SELECT kind,data FROM records WHERE owner=? AND kind!='devices'").all(owner(req)).map((r: any) => ({ kind: r.kind, data: JSON.parse(r.data) })), tasks: tasks(owner(req)) });
});
api.delete('/account', wrap((req: any, res: any) => {
  const user: any = db.prepare('SELECT * FROM users WHERE id=?').get(owner(req));
  if (!passwordMatches(z.string().max(128).parse(req.body.password), user.password)) fail('Password incorrect.', 403);
  transaction(() => {
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
    db.prepare('DELETE FROM records WHERE owner=?').run(user.id);
    db.prepare('DELETE FROM jobs WHERE owner=?').run(user.id);
    db.prepare('DELETE FROM users WHERE id=?').run(user.id);
  });
  res.clearCookie('omni_session', { path: '/' }); res.json({ ok: true });
}));
api.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found' } }));
api.use((err: any, req: any, res: any, _next: any) => {
  const status = err instanceof z.ZodError ? 400 : err.status || 500;
  res.status(status).json({ error: { code: status === 400 ? 'VALIDATION_ERROR' : status === 401 ? 'UNAUTHORIZED' : 'REQUEST_FAILED', message: err instanceof z.ZodError ? err.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') : err.message || 'Request failed', requestId: req.requestId } });
});
