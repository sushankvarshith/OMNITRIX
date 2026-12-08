import 'dotenv/config';
import { mkdir, open, readFile, writeFile, readdir, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { z } from 'zod';

// Runtime deliberately does not import backend/core: devices never open the server database.
const base = process.env.OMNITRIX_API_URL || 'http://localhost:3000';
const token = process.env.OMNITRIX_DEVICE_TOKEN;
const root = path.resolve(process.env.OMNITRIX_WORKSPACE || 'runtime-workspace');
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
async function api(route: string, data?: unknown) {
  const res = await fetch(`${base}/api/v1/runtime${route}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  });
  const body: any = await res.json();
  if (!res.ok) throw new Error(body.error?.message || `HTTP ${res.status}`);
  return body;
}
const packageSchema = z.object({
  payload: z.object({
    schema: z.literal('omniagent/1'), agentId: z.string().uuid(), version: z.number().int().positive(),
    config: z.object({ name: z.string(), description: z.string(), instructions: z.string(), mode: z.enum(['cloud', 'local']), tools: z.array(z.enum(['text.generate', 'knowledge.answer', 'files.write', 'files.list'])), maxSteps: z.number().int().min(1).max(12), timeout: z.number().int().min(10).max(180) }).strict(),
    permissions: z.array(z.enum(['files.write', 'files.list'])),
  }).strict(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
async function readPackage(filename: string) {
  const limit = 1024 * 1024;
  const file = await open(filename, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new Error('Choose a regular .omniagent file.');
    if (stat.size > limit) throw new Error('Package exceeds 1 MB.');
    const buffer = Buffer.alloc(limit + 1);
    let offset = 0;
    while (offset <= limit) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > limit) throw new Error('Package exceeds 1 MB.');
    return JSON.parse(buffer.toString('utf8', 0, offset));
  } finally {
    await file.close();
  }
}
async function main() {
  if (!token) throw new Error('Set OMNITRIX_DEVICE_TOKEN to the token issued by Devices.');
  if (!base.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw new Error('Remote servers require HTTPS.');
  await mkdir(root, { recursive: true });
  if ((await lstat(root)).isSymbolicLink()) throw new Error('Runtime workspace cannot be a symlink.');
  const command = process.argv[2] || 'run';
  if (command === 'import') {
    const filename = process.argv[3];
    if (!filename) throw new Error('Usage: npm run runtime -- import <file.omniagent> --grant-files');
    const unparsed = await readPackage(filename);
    const pkg = packageSchema.parse(unparsed);
    if (digest(JSON.stringify(unparsed.payload)) !== pkg.checksum) throw new Error('Checksum mismatch.');
    if (pkg.payload.config.mode !== 'local') throw new Error('This Runtime currently hosts local agents only.');
    const permissions = pkg.payload.config.tools.filter(t => t.startsWith('files.'));
    if (JSON.stringify(permissions) !== JSON.stringify(pkg.payload.permissions)) throw new Error('Permissions mismatch.');
    if (!process.argv.includes('--grant-files')) throw new Error(`Requested permissions: ${permissions.join(', ')} within ${root}. Re-run with --grant-files to approve.`);
    // Server verifies provenance against the authenticated owner's immutable version.
    await api('/installations', unparsed);
    console.log(`Installed ${pkg.payload.config.name} v${pkg.payload.version}. Workspace: ${root}`);
    return;
  }
  if (command === 'sync') { console.log(JSON.stringify(await api('/sync'), null, 2)); return; }
  if (command !== 'run') throw new Error('Commands: run, import, sync');
  if (process.env.OMNITRIX_ALLOW_FILES !== 'true') throw new Error('Set OMNITRIX_ALLOW_FILES=true to enable scoped local file tools.');
  console.log(`OMNITRIX Runtime active. File scope: ${root}. Ctrl+C to stop.`);
  // Recover persisted receipts after a network disconnect; never replay file writes.
  async function recover() {
    for (const task of await api('/pending')) {
      let report;
      try { report = JSON.parse(await readFile(path.join(root, '.receipts', `${task.id}.json`), 'utf8')); }
      catch { report = { success: false, output: 'Runtime interrupted before a verified receipt was persisted. Inspect the workspace; operation was not replayed.' }; }
      await api(`/tasks/${task.id}/result`, report);
    }
  }
  let stopped = false;
  process.on('SIGINT', () => { stopped = true; });
  while (!stopped) {
    try {
      await api('/heartbeat', {});
      await recover();
      const task = await api('/claim', {});
      if (task) {
        let report: { success: boolean; output: string; checksum?: string };
        try {
          if (task.tool === 'files.list') {
            report = { success: true, output: (await readdir(root)).join('\n') || '(empty workspace)' };
          } else if (task.tool === 'files.write') {
            // Flat filenames eliminate traversal and intermediate-directory symlinks.
            if (typeof task.path !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,120}\.(txt|md|json|csv)$/i.test(task.path) || task.path.includes('..')) throw new Error('Use a simple .txt, .md, .json, or .csv filename without directories.');
            if (typeof task.content !== 'string' || Buffer.byteLength(task.content) > 100000) throw new Error('Invalid content.');
            const filename = path.join(await realpath(root), task.path);
            // wx never follows or overwrites existing files; no destructive actions.
            await writeFile(filename, task.content, { flag: 'wx', mode: 0o600 });
            const actual = await readFile(filename, 'utf8');
            if (digest(actual) !== digest(task.content)) throw new Error('Post-write verification failed.');
            report = { success: true, output: `Created and verified ${task.path} (${Buffer.byteLength(actual)} bytes).`, checksum: digest(actual) };
          } else throw new Error('Unsupported local tool.');
        } catch (e) { report = { success: false, output: (e as Error).message }; }
        // Persist receipt before reporting; interrupted claims are never replayed.
        await mkdir(path.join(root, '.receipts'), { recursive: true });
        await writeFile(path.join(root, '.receipts', `${task.id}.json`), JSON.stringify(report), { mode: 0o600 });
        await api(`/tasks/${task.id}/result`, report);
        console.log(`${task.id}: ${report.output}`);
      }
    } catch (e) { console.error((e as Error).message); }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
