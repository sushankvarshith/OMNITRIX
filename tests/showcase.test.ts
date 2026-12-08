import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { demoRequest } from '../OMNITRIX16/src/services/staticDemo';

test('showcase: generate a reception agent, test, export, run, and reopen its history', async t => {
  const saved = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  } });
  const config = await demoRequest('/agents/generate', 'POST', { prompt: 'Create a call receiver for a school.' });
  assert.equal(config.name, 'Call Reception Assistant');
  const agent = await demoRequest('/agents', 'POST', config);
  const base = `/agents/${agent.id}`;
  await assert.rejects(demoRequest(`${base}/activate`, 'POST'), /Test this version/);
  await demoRequest(`${base}/test`, 'POST');
  await demoRequest(`${base}/activate`, 'POST');
  const pkg = await demoRequest(`${base}/packages`, 'POST');
  const downloaded = await demoRequest(`/packages/${pkg.id}/download`);
  assert.equal(downloaded.checksum, createHash('sha256').update(JSON.stringify(downloaded.payload)).digest('hex'));
  const task = await demoRequest('/tasks', 'POST', { agentId: agent.id, tool: 'text.generate', input: 'Admissions hours?' });
  assert.match(task.result.text, /Caller note: Admissions hours\?/);
  assert.equal((await demoRequest('/tasks'))[0].status, 'COMPLETED');
  await assert.rejects(demoRequest(`/tasks/${task.id}/cancel`, 'POST'), /no longer awaiting/);
});
