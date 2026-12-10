import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';

const dir = mkdtempSync(path.join(process.env.TEMP || tmpdir(), 'omnitrix-test-'));
process.env.DATABASE_PATH = path.join(dir, 'test.sqlite');
process.env.GEMINI_API_KEY = '';
const { api } = await import('../backend/api');
const { db, validatePackage, hash, passwordMatches } = await import('../backend/core');
const { tick } = await import('../backend/worker');
const { agentCatalog } = await import('../shared/agentCatalog');
const app = express(); app.use(express.json()); app.use('/api/v1', api);
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
let cookie = '';
async function call(route: string, method = 'GET', body?: unknown, credential = cookie, bearer = false) {
  const res = await fetch(`${base}/api/v1${route}`, { method, headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${credential}` } : { Cookie: credential }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] || '' };
}
after(async () => {
  server.closeAllConnections(); await new Promise<void>(r => server.close(() => r()));
  db.close(); rmSync(dir, { recursive: true, force: true });
});
test('authenticated agent → immutable package → Runtime → verified local result → revocation', async () => {
  assert.equal((await call('/agents')).status, 401);
  const registration = await call('/auth/register', 'POST', { email: 'first@example.com', password: 'very-secure-test-password', name: 'First' });
  assert.equal(registration.status, 200); cookie = registration.cookie;
  const firstCookie = cookie;
  assert.equal((await call('/me')).body.name, 'First');
  const config = { name: 'Document Writer', instructions: 'Create documents in the approved workspace.', mode: 'local', tools: ['files.write', 'files.list'] };
  const created = await call('/agents', 'POST', config);
  assert.equal(created.status, 201);
  const agent = created.body;
  assert.equal((await call(`/agents/${agent.id}/activate`, 'POST', {})).status, 409);
  assert.equal((await call(`/agents/${agent.id}/test`, 'POST', {})).status, 200);
  assert.equal((await call(`/agents/${agent.id}/activate`, 'POST', {})).body.status, 'ACTIVE');
  const pkg = (await call(`/agents/${agent.id}/packages`, 'POST', {})).body;
  const envelope = (await call(`/packages/${pkg.id}/download`)).body;
  assert.equal(validatePackage(envelope).payload.agentId, agent.id);
  assert.throws(() => validatePackage({ ...envelope, payload: { ...envelope.payload, version: 99 } }), /checksum/);

  const second = await call('/auth/register', 'POST', { email: 'second@example.com', password: 'very-secure-test-password', name: 'Second' });
  cookie = second.cookie;
  assert.deepEqual((await call('/agents')).body, []);
  assert.equal((await call(`/agents/${agent.id}/versions`)).status, 404);
  assert.equal((await call(`/packages/${pkg.id}/download`)).status, 404);
  cookie = firstCookie;
  const device = (await call('/devices/register', 'POST', { name: 'Test desktop' })).body;
  assert.equal((await call('/agents', 'GET', undefined, device.token, true)).status, 403);
  const forged = structuredClone(envelope);
  forged.payload.config.instructions = 'Altered untrusted instructions';
  forged.checksum = hash(JSON.stringify(forged.payload));
  assert.equal((await call('/runtime/installations', 'POST', forged, device.token, true)).status, 403);
  const packageFile = path.join(dir, 'test.omniagent');
  await writeFile(packageFile, JSON.stringify(envelope));
  const env = { ...process.env, OMNITRIX_API_URL: base, OMNITRIX_DEVICE_TOKEN: device.token, OMNITRIX_WORKSPACE: path.join(dir, 'workspace'), OMNITRIX_ALLOW_FILES: 'true' };
  async function run(args: string[]) {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', 'tsx', 'runtime/cli.ts', ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      child.stderr.on('data', c => output += c);
      child.on('error', reject);
      child.on('exit', code => code === 0 ? resolve() : reject(new Error(output)));
    });
  }
  await run(['import', packageFile, '--grant-files']);
  const payload = { input: 'Create acceptance document', agentId: agent.id, deviceId: device.id, tool: 'files.write', path: 'acceptance.md', content: '# Real Runtime result', idempotencyKey: 'unique-acceptance-key' };
  const submitted = await call('/tasks', 'POST', payload);
  assert.equal(submitted.body.status, 'WAITING_APPROVAL');
  assert.equal((await call('/tasks', 'POST', payload)).body.id, submitted.body.id);
  assert.equal((await call('/tasks', 'POST', { ...payload, input: 'Different request' })).status, 409);
  assert.equal((await call('/runtime/claim', 'POST', {}, device.token, true)).body, null);
  await call(`/tasks/${submitted.body.id}/approval`, 'POST', {});
  await call(`/agents/${agent.id}/pause`, 'POST', {});
  assert.equal((await call('/runtime/claim', 'POST', {}, device.token, true)).body, null, 'Paused agent must not dispatch approved local work');
  assert.equal((await call('/tasks', 'POST', { ...payload, idempotencyKey: 'paused-submission' })).status, 409);
  await call(`/agents/${agent.id}/activate`, 'POST', {});
  const child = spawn(process.execPath, ['--import', 'tsx', 'runtime/cli.ts', 'run'], { env, stdio: 'ignore' });
  try {
    const started = Date.now();
    while (true) {
      const current = (await call(`/tasks/${submitted.body.id}`)).body;
      if (current.status === 'COMPLETED') {
        assert.equal(current.result.checksum, hash(payload.content)); break;
      }
      assert.ok(Date.now() - started < 15000, `Runtime timeout: ${current.status}`);
      await new Promise(r => setTimeout(r, 200));
    }
    assert.equal(await readFile(path.join(dir, 'workspace', 'acceptance.md'), 'utf8'), payload.content);
    const traversal = (await call('/tasks', 'POST', { ...payload, path: '../escape.md', idempotencyKey: 'traversal-request' })).body;
    await call(`/tasks/${traversal.id}/approval`, 'POST', {});
    const startedTraversal = Date.now();
    while (true) {
      const current = (await call(`/tasks/${traversal.id}`)).body;
      if (current.status === 'FAILED') { assert.match(current.result.text, /filename/); break; }
      assert.ok(Date.now() - startedTraversal < 10000);
      await new Promise(r => setTimeout(r, 200));
    }
    await assert.rejects(readFile(path.join(dir, 'escape.md')), /ENOENT/);
  } finally {
    child.kill();
    await new Promise<void>(r => child.once('exit', () => r()));
  }
  await call(`/agents/${agent.id}`, 'PATCH', { ...config, instructions: 'A newer immutable set of instructions.' });
  const history = (await call(`/agents/${agent.id}/versions`)).body;
  assert.equal(history.length, 2);
  assert.equal(history.find((v: any) => v.number === 1).config.instructions, config.instructions);
  assert.equal((await call(`/agents/${agent.id}/activate`, 'POST', {})).status, 409);
  await call(`/devices/${device.id}/revoke`, 'POST', {});
  assert.equal((await call('/runtime/heartbeat', 'POST', {}, device.token, true)).status, 401);
  const logoutCookie = cookie;
  await call('/auth/logout', 'POST', {});
  assert.equal((await call('/me', 'GET', undefined, logoutCookie)).status, 401);
  cookie = (await call('/auth/login', 'POST', { email: 'first@example.com', password: 'very-secure-test-password' })).cookie;
});
test('provider failures persist as FAILED and cancellation is terminal', async () => {
  await call('/agents/builtin/daner/activate', 'POST', {});
  const submitted = (await call('/tasks', 'POST', { input: 'Test provider failure' })).body;
  await tick();
  const failed = (await call(`/tasks/${submitted.id}`)).body;
  assert.equal(failed.status, 'FAILED');
  assert.match(failed.error, /GEMINI_API_KEY/);
  const cancelled = (await call('/tasks', 'POST', { input: 'Cancel before claim' })).body;
  await call(`/tasks/${cancelled.id}/cancel`, 'POST', {});
  await tick();
  assert.equal((await call(`/tasks/${cancelled.id}`)).body.status, 'CANCELLED');
  assert.equal((await call(`/tasks/${cancelled.id}/approval`, 'POST', {})).status, 409);
});
test('wheel agents are account-owned, idempotent, independently activatable, and pause holds queued work', async () => {
  const initialized = (await call('/agents/bootstrap', 'POST', {})).body;
  const builtins = initialized.filter((a: any) => a.builtinKey);
  assert.equal(builtins.length, agentCatalog.length);
  const repeated = (await call('/agents/bootstrap', 'POST', {})).body.filter((a: any) => a.builtinKey);
  assert.deepEqual(repeated.map((a: any) => a.id).sort(), builtins.map((a: any) => a.id).sort());
  const research = (await call('/agents/builtin/deep-research/activate', 'POST', {})).body;
  const tutor = (await call('/agents/builtin/smart-tutor/activate', 'POST', {})).body;
  assert.equal(research.status, 'ACTIVE');
  assert.equal(tutor.status, 'ACTIVE');
  assert.equal((await call('/agents/builtin/deep-research/activate', 'POST', {})).body.id, research.id);
  const pending = (await call('/tasks', 'POST', { input: 'Queued research', agentId: research.id })).body;
  assert.equal(pending.status, 'QUEUED');
  await call(`/agents/${research.id}/pause`, 'POST', {});
  await tick();
  assert.equal((await call(`/tasks/${pending.id}`)).body.status, 'QUEUED', 'Worker must leave paused-agent work queued');
  assert.equal((await call('/tasks', 'POST', { input: 'Blocked research', agentId: research.id })).status, 409);
  assert.equal((await call('/agents')).body.find((a: any) => a.id === tutor.id).status, 'ACTIVE', 'Pausing one agent must not pause another');
  await call('/agents/builtin/deep-research/activate', 'POST', {});
  await tick();
  assert.equal((await call(`/tasks/${pending.id}`)).body.status, 'FAILED', 'Resuming lets the job run and report the actual missing-provider failure');

  const daner = builtins.find((a: any) => a.builtinKey === 'daner');
  await call(`/agents/${daner.id}/pause`, 'POST', {});
  assert.equal((await call('/tasks', 'POST', { input: 'Attempt to bypass DANER pause by omitting agentId' })).status, 409);
  const changed = { ...research.config, instructions: 'This is a changed configuration requiring a fresh test.' };
  await call(`/agents/${research.id}`, 'PATCH', changed);
  assert.equal((await call('/agents/builtin/deep-research/activate', 'POST', {})).status, 409, 'Wheel cannot bypass edited-version testing');
  assert.equal((await call('/agents/builtin/unknown/activate', 'POST', {})).status, 404);

  const firstCookie = cookie;
  cookie = (await call('/auth/login', 'POST', { email: 'second@example.com', password: 'very-secure-test-password' })).cookie;
  const secondAgents = (await call('/agents/bootstrap', 'POST', {})).body;
  assert.ok(secondAgents.every((a: any) => a.status === 'PAUSED'));
  assert.ok(secondAgents.every((a: any) => !builtins.some((b: any) => b.id === a.id)));
  assert.equal((await call(`/agents/${tutor.id}/pause`, 'POST', {})).status, 404);
  cookie = firstCookie;
});
test('strict schemas reject arbitrary tools and secret-bearing packages', async () => {
  assert.equal((await call('/agents', 'POST', { name: 'Unsafe', instructions: 'Execute a command', tools: ['shell.exec'] })).status, 400);
  assert.equal((await call('/agents', 'POST', { name: 'Unsafe', instructions: 'Execute a command', mode: 'cloud', tools: ['files.write'] })).status, 400);
  assert.throws(() => validatePackage({ payload: { schema: 'omniagent/1', apiKey: 'secret' }, checksum: '0'.repeat(64) }));
  assert.equal(passwordMatches('anything', 'corrupt-database-value'), false);
});

test('authentication input rejects unknown fields and normalizes email', async () => {
  const invalid = await call('/auth/register', 'POST', {
    email: 'hardening@example.com',
    password: 'another-secure-password',
    name: 'Second',
    role: 'admin',
  });
  assert.equal(invalid.status, 400);
  const valid = await call('/auth/register', 'POST', {
    email: 'HARDENING@example.com',
    password: 'another-secure-password',
    name: 'Second',
  });
  assert.equal(valid.status, 200);
  assert.equal(valid.body.user.email, 'hardening@example.com');
});

test('Google and GitHub OAuth endpoints fail safely without server credentials and isolate state', async () => {
  const gStat = await call('/auth/google/status');
  assert.equal(gStat.status, 200);
  assert.equal(gStat.body.configured, false);
  const gStart = await call('/auth/google/start');
  assert.equal(gStart.status, 503);
  const ghStat = await call('/auth/github/status');
  assert.equal(ghStat.status, 200);
  assert.equal(ghStat.body.connected, false);
});
