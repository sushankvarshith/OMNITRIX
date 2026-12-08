import dotenv from 'dotenv';
import { spawn, type ChildProcess } from 'node:child_process';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, sessionUser } from './backend/api';
import { startWorker } from './backend/worker';

const root = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(root, '.env') });
if (!process.env.GEMINI_API_KEY) {
  dotenv.config({ path: path.join(root, 'daner', '.env') });
}
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:"
    );
    if ((_req as express.Request).secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '256kb', strict: true }));
app.use('/api/v1', api);

// DANER automation backend proxy (Python FastAPI at port 8741)
const DANER_BACKEND = process.env.DANER_API_URL || 'http://127.0.0.1:8741';
// DANER acts on the operator's desktop and has process-wide task and voice state.
// Never expose the desktop bridge through a network-facing API listener.
const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
app.use('/api/daner', (req, res, next) => {
  if (!localHosts.has(process.env.HOST || '127.0.0.1') || !localHosts.has(req.hostname)) {
    return res.status(403).json({ error: 'Desktop automation requires a local-only server.' });
  }
  if (req.headers.origin && req.headers.origin !== `${req.protocol}://${req.get('host')}`) {
    return res.status(403).json({ error: 'Desktop request origin denied.' });
  }
  if (!sessionUser(req)) return res.status(401).json({ error: 'Sign in to use the desktop assistant.' });
  next();
});
let danerProcess: ChildProcess | null = null;
let danerStarting: Promise<boolean> | null = null;

async function isDanerHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${DANER_BACKEND}/daner/api/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureDanerBackend(): Promise<boolean> {
  if (await isDanerHealthy()) return true;
  if (danerStarting) return danerStarting;

  danerStarting = (async () => {
    const venvPython = path.join(root, '.venv311', 'Scripts', 'python.exe');
    const pythonCmd = fs.existsSync(venvPython) ? venvPython : 'python';
    const danerScript = path.join(root, 'daner', 'main.py');

    if (!danerProcess || danerProcess.killed) {
      danerProcess = spawn(pythonCmd, [danerScript], {
        cwd: root,
        env: { ...process.env, PYTHONPATH: root },
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      danerProcess.stderr?.on('data', (chunk) => {
        const msg = String(chunk).trim();
        if (msg && /error|traceback|exception/i.test(msg)) {
          console.error('[DANER]', msg);
        }
      });
      danerProcess.once('error', error => console.error('[DANER] Could not launch Python:', error.message));
      danerProcess.on('close', () => {
        danerProcess = null;
      });
    }

    for (let i = 0; i < 70; i++) {
      if (await isDanerHealthy()) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  })().finally(() => {
    danerStarting = null;
  });

  return danerStarting;
}

app.post('/api/daner/ensure-running', async (_req, res) => {
  const ok = await ensureDanerBackend();
  if (ok) {
    res.json({ status: 'ok' });
  } else {
    res.status(503).json({ error: 'Unable to start DANER backend automatically.' });
  }
});

async function proxyDaner(req: express.Request, res: express.Response) {
  const subPath = req.originalUrl.replace(/^\/api\/daner/, '');
  const targetPath =
    subPath.startsWith('/ws/') || subPath.startsWith('/api/')
      ? `/daner${subPath}`
      : `/daner/api${subPath}`;
  const targetUrl = `${DANER_BACKEND}${targetPath}`;
  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      redirect: 'error',
      signal: AbortSignal.timeout(180000),
      headers: { 'Content-Type': req.headers['content-type'] || 'application/json' },
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : JSON.stringify(req.body),
    });
    const body = await upstream.text();
    res.status(upstream.status).type(upstream.headers.get('content-type') || 'application/json').send(body);
  } catch (e) {
    res.status(502).json({ error: { code: 'DANER_BACKEND_UNAVAILABLE', message: 'DANER automation backend is not running. Start it with: cd daner && python main.py' } });
  }
}
app.all('/api/daner/*', proxyDaner);

app.use('/api', (_req, res) => res.status(410).json({ error: 'Use the authenticated /api/v1 workspace.' }));
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get('*', (_req, res) => res.sendFile(path.join(root, 'dist/index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
app.use((error: any, _req: any, res: any, _next: any) => {
  const status = error.status || 500;
  res.status(status).json({ error: { code: status === 413 ? 'PAYLOAD_TOO_LARGE' : error instanceof SyntaxError ? 'INVALID_JSON' : 'REQUEST_FAILED', message: status === 413 ? 'Request exceeds 256 KB.' : error instanceof SyntaxError ? 'Invalid JSON.' : 'Server error.' } });
});
const stopWorker = process.env.EMBEDDED_WORKER === 'false' ? () => {} : startWorker();
const port = Number(process.env.PORT || 3000);
const server = app.listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log(`OMNITRIX ready at http://localhost:${port}`);
});
// Windows clients differ in localhost IPv4/IPv6 resolution; support both loopbacks.
const ipv6 = process.env.HOST ? null : app.listen(port, '::1');
ipv6?.on('error', (error: NodeJS.ErrnoException) => {
  if (!['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(error.code || '')) console.error('IPv6 listener:', error.message);
});
function shutdown() {
  stopWorker();
  if (danerProcess && !danerProcess.killed) {
    danerProcess.kill();
  }
  ipv6?.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
