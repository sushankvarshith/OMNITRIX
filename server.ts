import dotenv from 'dotenv';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, getDecryptedGithubTokenForUser, sessionUser } from './backend/api';
import { Readable } from 'node:stream';
import { startWorker } from './backend/worker';
import { runResearch } from './backend/researchix';
import { get, id, list, now, put } from './backend/core';
import JSZip from 'jszip';
import { geminiStatus } from './backend/geminiConfig';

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
      "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' ws: wss:; worker-src 'self' blob:"
    );
    if ((_req as express.Request).secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.urlencoded({ extended: false, limit: '256kb' }));
app.use(express.json({ limit: '60mb', strict: true }));
app.use('/api/v1', api);

// ── AI Call Receiver automation backend proxy (Python FastAPI at port 8742) ──
const CALL_RECEIVER_BACKEND = process.env.CALL_RECEIVER_API_URL || 'http://127.0.0.1:8742';
const CALL_RECEIVER_PORT = Number(process.env.CALL_RECEIVER_PORT || 8742);
const CALL_RECEIVER_INTERNAL_SECRET = process.env.CALL_RECEIVER_INTERNAL_SECRET || randomBytes(24).toString('hex');
if (!process.env.CALL_RECEIVER_INTERNAL_SECRET) {
  process.env.CALL_RECEIVER_INTERNAL_SECRET = CALL_RECEIVER_INTERNAL_SECRET;
}
let crProcess: ChildProcess | null = null;
let crStarting: Promise<boolean> | null = null;

async function isCallReceiverHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${CALL_RECEIVER_BACKEND}/call-receiver/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureCallReceiverBackend(): Promise<boolean> {
  if (await isCallReceiverHealthy()) return true;
  if (crStarting) return crStarting;

  crStarting = (async () => {
    const venvPython = path.join(root, '.venv311', 'Scripts', 'python.exe');
    const pythonCmd = fs.existsSync(venvPython) ? venvPython : 'python';
    const crScript = path.join(root, 'call_receiver', 'main.py');

    if (!crProcess || crProcess.killed) {
      crProcess = spawn(pythonCmd, [crScript], {
        cwd: root,
        env: { ...process.env, PYTHONPATH: root, CALL_RECEIVER_INTERNAL_SECRET },
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      crProcess.stderr?.on('data', (chunk) => {
        const msg = String(chunk).trim();
        if (msg && /error|traceback|exception/i.test(msg)) {
          console.error('[CALL-RECEIVER]', msg);
        }
      });
      crProcess.once('error', (error) => console.error('[CALL-RECEIVER] Could not launch Python:', error.message));
      crProcess.on('close', () => {
        crProcess = null;
      });
    }

    for (let i = 0; i < 60; i++) {
      if (await isCallReceiverHealthy()) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  })().finally(() => {
    crStarting = null;
  });

  return crStarting;
}

app.post('/api/call-receiver/ensure-running', async (req, res) => {
  if (!sessionUser(req)) return res.status(401).json({ error: 'Sign in to start Call Receiver.' });
  const ok = await ensureCallReceiverBackend();
  if (ok) res.json({ status: 'ok' });
  else res.status(503).json({ error: 'Unable to start Call Receiver backend automatically.' });
});

async function proxyCallReceiver(req: express.Request, res: express.Response) {
  const isTelephonyWebhook = req.originalUrl.startsWith('/api/call-receiver/telephony/') || req.originalUrl.startsWith('/call-receiver/telephony/');
  const u = isTelephonyWebhook ? null : sessionUser(req);
  if (!isTelephonyWebhook && !u) {
    return res.status(401).json({ error: 'Sign in to access AI Call Receiver.' });
  }
  const subPath = req.originalUrl.replace(/^(\/api)?\/call-receiver/, '');
  const targetUrl = `${CALL_RECEIVER_BACKEND}/call-receiver${subPath}`;
  const fwdHeaders: Record<string, string> = {
    'X-Omnitrix-Internal-Secret': CALL_RECEIVER_INTERNAL_SECRET,
  };
  if (u) {
    fwdHeaders['X-Omnitrix-User-Id'] = String(u.id);
    fwdHeaders['X-Omnitrix-User-Name'] = String(u.name || 'Owner');
  }
  for (const h of ['content-type', 'x-plivo-signature-v2', 'x-plivo-signature-v2-nonce', 'x-plivo-signature-v3', 'x-plivo-signature-v3-nonce', 'x-exotel-signature', 'x-omnitrix-webhook-token', 'x-forwarded-host', 'x-forwarded-proto']) {
    const val = req.headers[h];
    if (typeof val === 'string') fwdHeaders[h] = val;
  }
  if (!fwdHeaders['x-forwarded-host'] && typeof req.headers.host === 'string') {
    fwdHeaders['x-forwarded-host'] = req.headers.host;
  }
  if (!fwdHeaders['x-forwarded-proto']) {
    fwdHeaders['x-forwarded-proto'] = req.protocol || 'http';
  }
  let body: string | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (req.is('application/x-www-form-urlencoded') && req.body && typeof req.body === 'object') {
      body = new URLSearchParams(req.body as Record<string, string>).toString();
    } else {
      body = JSON.stringify(req.body ?? {});
      if (!fwdHeaders['content-type']) fwdHeaders['content-type'] = 'application/json';
    }
  }
  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
      headers: fwdHeaders,
      body,
    });
    const text = await upstream.text();
    res.status(upstream.status).type(upstream.headers.get('content-type') || 'application/json').send(text);
  } catch {
    res.status(502).json({ error: { code: 'CALL_RECEIVER_UNAVAILABLE', message: 'AI Call Receiver backend is not running.' } });
  }
}
app.all('/api/call-receiver/*', proxyCallReceiver);
app.all('/call-receiver/telephony/*', proxyCallReceiver);
app.get('/favicon.ico', (_req, res) => res.status(204).end());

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
// ── CODEPARTNER Autonomous Coding Engine Proxy (Python FastAPI at port 8743) ──
const CODEPARTNER_BACKEND = process.env.CODEPARTNER_API_URL || 'http://127.0.0.1:8743';
const CODEPARTNER_PORT = Number(process.env.CODEPARTNER_PORT || 8743);
const OPENCODE_PORT = Number(process.env.OPENCODE_PORT || 8744);
const OPENCODE_DEFAULT_URL = `http://127.0.0.1:${OPENCODE_PORT}`;
const CODEPARTNER_INTERNAL_SECRET =
  process.env.CODEPARTNER_INTERNAL_SECRET ||
  process.env.CALL_RECEIVER_INTERNAL_SECRET ||
  randomBytes(24).toString('hex');
if (!process.env.CODEPARTNER_INTERNAL_SECRET) {
  process.env.CODEPARTNER_INTERNAL_SECRET = CODEPARTNER_INTERNAL_SECRET;
}
let cpProcess: ChildProcess | null = null;
let cpStarting: Promise<boolean> | null = null;
let opencodeProcess: ChildProcess | null = null;
let opencodeStarting: Promise<string> | null = null;

async function isOpenCodeHealthy(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/global/health`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureOpenCodeServer(): Promise<string> {
  const configured = (process.env.OPENCODE_SERVER_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    if (await isOpenCodeHealthy(configured)) return configured;
    return configured;
  }
  if (process.env.OPENCODE_AUTO_START === 'false') return '';
  if (await isOpenCodeHealthy(OPENCODE_DEFAULT_URL)) return OPENCODE_DEFAULT_URL;
  if (opencodeStarting) return opencodeStarting;

  opencodeStarting = (async () => {
    const binName = process.platform === 'win32' ? 'opencode.cmd' : 'opencode';
    const localBin = path.join(root, 'node_modules', '.bin', binName);
    if (!fs.existsSync(localBin)) return '';
    if (!opencodeProcess || opencodeProcess.killed) {
      const ocRuntimeDir = path.join(root, 'data', 'opencode_runtime');
      fs.mkdirSync(ocRuntimeDir, { recursive: true });
      opencodeProcess = spawn(
        localBin,
        ['serve', '--port', String(OPENCODE_PORT), '--hostname', '127.0.0.1', '--pure'],
        {
          cwd: root,
          shell: process.platform === 'win32',
          env: {
            ...process.env,
            XDG_DATA_HOME: ocRuntimeDir,
            XDG_STATE_HOME: ocRuntimeDir,
            XDG_CONFIG_HOME: ocRuntimeDir,
            XDG_CACHE_HOME: ocRuntimeDir,
            GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || '',
          },
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true,
        }
      );
      opencodeProcess.stderr?.on('data', (chunk) => {
        const msg = String(chunk).trim();
        if (msg && /error|fatal|panic/i.test(msg)) console.error('[OPENCODE]', msg);
      });
      opencodeProcess.once('error', (error) => console.error('[OPENCODE] Launch failed:', error.message));
      opencodeProcess.on('close', () => {
        opencodeProcess = null;
      });
    }
    for (let i = 0; i < 30; i++) {
      if (await isOpenCodeHealthy(OPENCODE_DEFAULT_URL)) return OPENCODE_DEFAULT_URL;
      await new Promise((r) => setTimeout(r, 300));
    }
    return '';
  })().finally(() => {
    opencodeStarting = null;
  });

  return opencodeStarting;
}

async function isCodePartnerHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${CODEPARTNER_BACKEND}/codepartner/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureCodePartnerBackend(): Promise<boolean> {
  if (await isCodePartnerHealthy()) return true;
  if (cpStarting) return cpStarting;

  cpStarting = (async () => {
    const ocConfigured = (process.env.OPENCODE_SERVER_URL || '').trim();
    const hasLocalOc =
      process.env.OPENCODE_AUTO_START !== 'false' &&
      fs.existsSync(path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'opencode.cmd' : 'opencode'));
    const ocUrl = ocConfigured || (hasLocalOc ? OPENCODE_DEFAULT_URL : '');
    if (hasLocalOc && !ocConfigured) {
      void ensureOpenCodeServer();
    }
    const venvPython = path.join(root, '.venv311', 'Scripts', 'python.exe');
    const pythonCmd = fs.existsSync(venvPython) ? venvPython : 'python';
    const cpScript = path.join(root, 'codepartner', 'main.py');

    if (!cpProcess || cpProcess.killed) {
      cpProcess = spawn(pythonCmd, [cpScript], {
        cwd: root,
        env: {
          ...process.env,
          PYTHONPATH: root,
          CODEPARTNER_INTERNAL_SECRET,
          ...(ocUrl ? { OPENCODE_SERVER_URL: ocUrl } : {}),
        },
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      cpProcess.stderr?.on('data', (chunk) => {
        const msg = String(chunk).trim();
        if (msg && /error|traceback|exception/i.test(msg)) {
          console.error('[CODEPARTNER]', msg);
        }
      });
      cpProcess.once('error', (error) => console.error('[CODEPARTNER] Could not launch Python:', error.message));
      cpProcess.on('close', () => {
        cpProcess = null;
      });
    }

    for (let i = 0; i < 60; i++) {
      if (await isCodePartnerHealthy()) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  })().finally(() => {
    cpStarting = null;
  });

  return cpStarting;
}

app.post('/api/codepartner/ensure-running', async (req, res) => {
  if (!sessionUser(req)) return res.status(401).json({ error: 'Sign in to start CODEPARTNER.' });
  const ok = await ensureCodePartnerBackend();
  if (ok) res.json({ status: 'ok' });
  else res.status(503).json({ error: 'Unable to start CODEPARTNER backend automatically.' });
});

app.use('/api/codepartner', express.json({ limit: '2mb' }));

async function proxyCodePartner(req: express.Request, res: express.Response) {
  const u = sessionUser(req);
  if (!u) {
    return res.status(401).json({ error: 'Sign in to access CODEPARTNER.' });
  }
  const subPath = req.originalUrl.replace(/^\/api\/codepartner/, '');
  const targetUrl = `${CODEPARTNER_BACKEND}/codepartner${subPath}`;
  const fwdHeaders: Record<string, string> = {
    'X-Omnitrix-Internal-Secret': CODEPARTNER_INTERNAL_SECRET,
    'X-Omnitrix-User-Id': String(u.id),
    'X-Omnitrix-User-Name': String(u.name || 'Operator'),
  };
  const ghToken = getDecryptedGithubTokenForUser(String(u.id));
  if (ghToken) fwdHeaders['X-Omnitrix-Github-Token'] = ghToken;
  if (typeof req.headers['content-type'] === 'string') fwdHeaders['content-type'] = req.headers['content-type'];
  if (typeof req.headers.accept === 'string') fwdHeaders.accept = req.headers.accept;

  let body: string | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    body = JSON.stringify(req.body ?? {});
    if (!fwdHeaders['content-type']) fwdHeaders['content-type'] = 'application/json';
  }
  try {
    const isSse = req.originalUrl.includes('/events');
    const upstream = await fetch(targetUrl, {
      method: req.method,
      redirect: 'error',
      // Coding tasks can run builds/tests, but the proxy must leave enough
      // time for the Python engine to fall back from OpenCode and return a
      // structured result instead of surfacing a gateway 504.
      signal: isSse ? undefined : AbortSignal.timeout(300000),
      headers: fwdHeaders,
      body,
    });
    const ct = upstream.headers.get('content-type') || 'application/json';
    if (req.originalUrl.startsWith('/api/codepartner/preview/')) {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }
    const disp = upstream.headers.get('content-disposition');
    if (disp) res.setHeader('Content-Disposition', disp);
    if (ct.includes('text/event-stream') && upstream.body) {
      res.status(upstream.status);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      const nodeStream = Readable.fromWeb(upstream.body as any);
      nodeStream.pipe(res);
      req.on('close', () => nodeStream.destroy());
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.status(upstream.status).type(ct).send(buf);
  } catch {
    res.status(502).json({ error: { code: 'CODEPARTNER_UNAVAILABLE', message: 'CODEPARTNER backend is not running.' } });
  }
}
app.all('/api/codepartner/*', proxyCodePartner);

app.all('/api/daner/*', proxyDaner);

function researchEvent(ownerId: string, sessionId: string, message: string, data: Record<string, unknown> = {}) {
  const event = put('researchix_events', ownerId, { id: id(), sessionId, message, data, at: now() });
  return event;
}

function researchSession(ownerId: string, sessionId: string) {
  return get('researchix_sessions', sessionId, ownerId);
}

function escapeXml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function makePdf(markdown: string) {
  const lines = markdown.replace(/\r/g, '').split('\n').flatMap(line => {
    const clean = line.replace(/[*_`#]/g, '').slice(0, 110);
    return clean ? [clean] : [''];
  });
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += 48) pages.push(lines.slice(i, i + 48));
  if (!pages.length) pages.push(['']);
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>'];
  const pageRefs: number[] = [];
  let next = 3;
  for (const page of pages) {
    const content = ['BT', '/F1 10 Tf', '50 750 Td', ...page.map(line => `(${line.replace(/[\\()]/g, '\\$&')}) Tj 0 -15 Td`), 'ET'].join('\n');
    const contentId = next++;
    const pageId = next++;
    objects[contentId - 1] = `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`;
    objects[pageId - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${next} 0 R >> >> /Contents ${contentId} 0 R >>`;
    pageRefs.push(pageId);
    objects.push('');
  }
  const fontId = next;
  objects[fontId - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[1] = `<< /Type /Pages /Kids [${pageRefs.map(ref => `${ref} 0 R`).join(' ')}] /Count ${pageRefs.length} >>`;
  let output = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((object, index) => { offsets[index + 1] = Buffer.byteLength(output); output += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(output);
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n `).join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(output, 'latin1');
}

async function makeDocx(markdown: string) {
  const zip = new JSZip();
  const paragraphs = markdown.split(/\r?\n/).map(line => `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line || ' ')}</w:t></w:r></w:p>`).join('');
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr/></w:body></w:document>`);
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
}

// RESEARCHIX native research service. Credentials stay server-side; uploaded
// material is request-scoped and is never persisted by this endpoint.
app.get('/api/researchix/health', async (_req, res) => res.json({
  ...(await geminiStatus()),
  provider: 'Google Gemini',
  search: 'DuckDuckGo HTML',
}));
app.post('/api/researchix', async (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to use RESEARCHIX.' });
  try {
    const body = req.body || {};
    const documents = Array.isArray(body.documents) ? body.documents.slice(0, 20) : [];
    const encodedBytes = documents.reduce((total: number, doc: any) => total + String(doc?.dataBase64 || '').length, 0);
    if (encodedBytes > 70 * 1024 * 1024) return res.status(413).json({ error: 'Research upload batch exceeds the 50 MB limit.' });
    const session = put('researchix_sessions', String(user.id), {
      id: id(), question: String(body.question || '').slice(0, 12000), mode: body.mode || 'auto',
      status: 'RUNNING', createdAt: now(), updatedAt: now(),
    });
    researchEvent(String(user.id), session.id, 'Research accepted', { status: 'RUNNING' });
    res.status(202).json({ sessionId: session.id });
    void (async () => {
      try {
        const result = await runResearch({
          question: session.question, mode: session.mode,
          urls: Array.isArray(body.urls) ? body.urls.map(String).slice(0, 10) : [],
          documents,
          onEvent: (message, data) => {
            researchEvent(String(user.id), session.id, message, data);
            const current = researchSession(String(user.id), session.id);
            current.updatedAt = now(); current.checkpoint = message; put('researchix_sessions', String(user.id), current);
          },
        });
        const current = researchSession(String(user.id), session.id);
        if (current.status === 'CANCELLED') {
          researchEvent(String(user.id), session.id, 'Research cancelled', { status: 'CANCELLED' });
          return;
        }
        current.status = 'COMPLETED'; current.result = result; current.updatedAt = now(); current.completedAt = now();
        put('researchix_sessions', String(user.id), current);
        researchEvent(String(user.id), session.id, 'Research completed', result.metrics);
      } catch (error) {
        const current = researchSession(String(user.id), session.id);
        current.status = 'FAILED'; current.error = error instanceof Error ? error.message : 'Research failed.'; current.updatedAt = now();
        put('researchix_sessions', String(user.id), current);
        researchEvent(String(user.id), session.id, current.error, { status: 'FAILED' });
      }
    })();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'RESEARCHIX research failed.';
    res.status(/required|question|provider/i.test(message) ? 400 : 502).json({ error: message });
  }
});
app.get('/api/researchix/sessions', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to use RESEARCHIX.' });
  res.json(list('researchix_sessions', String(user.id)).map(session => ({ ...session, result: undefined })));
});
app.get('/api/researchix/:id', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to use RESEARCHIX.' });
  const session = researchSession(String(user.id), req.params.id);
  res.json(session);
});
app.post('/api/researchix/:id/cancel', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to use RESEARCHIX.' });
  const session = researchSession(String(user.id), req.params.id);
  if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(session.status)) return res.json(session);
  session.status = 'CANCELLED'; session.updatedAt = now(); put('researchix_sessions', String(user.id), session);
  researchEvent(String(user.id), session.id, 'Research cancelled', { status: 'CANCELLED' });
  res.json(session);
});
app.get('/api/researchix/:id/events', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to use RESEARCHIX.' });
  const session = researchSession(String(user.id), req.params.id);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  let sent = 0;
  const send = () => {
    const events = list('researchix_events', String(user.id)).filter(event => event.sessionId === session.id).reverse();
    for (const event of events.slice(sent)) { res.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`); sent++; }
    const current = researchSession(String(user.id), session.id);
    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(current.status)) { res.write(`event: terminal\ndata: ${JSON.stringify({ status: current.status })}\n\n`); clearInterval(timer); res.end(); }
  };
  const timer = setInterval(send, 400);
  req.on('close', () => clearInterval(timer));
  send();
});
app.get('/api/researchix/:id/export', async (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to use RESEARCHIX.' });
  const session = researchSession(String(user.id), req.params.id);
  if (session.status !== 'COMPLETED' || !session.result?.reportMarkdown) return res.status(409).json({ error: 'This research report is not ready.' });
  const format = String(req.query.format || 'md');
  if (format === 'pdf') { res.type('application/pdf').setHeader('Content-Disposition', 'attachment; filename="researchix-report.pdf"').send(makePdf(session.result.reportMarkdown)); return; }
  if (format === 'docx') { res.type('application/vnd.openxmlformats-officedocument.wordprocessingml.document').setHeader('Content-Disposition', 'attachment; filename="researchix-report.docx"').send(await makeDocx(session.result.reportMarkdown)); return; }
  res.type('text/markdown').setHeader('Content-Disposition', 'attachment; filename="researchix-report.md"').send(session.result.reportMarkdown);
});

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
  res.status(status).json({ error: { code: status === 413 ? 'PAYLOAD_TOO_LARGE' : error instanceof SyntaxError ? 'INVALID_JSON' : 'REQUEST_FAILED', message: status === 413 ? 'Request exceeds the 60 MB request limit.' : error instanceof SyntaxError ? 'Invalid JSON.' : 'Server error.' } });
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

function attachCallReceiverWsProxy(httpSrv: import('node:http').Server | null | undefined) {
  if (!httpSrv) return;
  httpSrv.on('upgrade', (req, socket, head) => {
    const url = req.url || '';
    const isCodePartnerWs = url.startsWith('/api/codepartner/ws/');
    if (!url.startsWith('/api/call-receiver/') && !url.startsWith('/call-receiver/telephony/') && !isCodePartnerWs) return;
    const isMedia = !isCodePartnerWs && (url.startsWith('/api/call-receiver/telephony/media/') || url.startsWith('/call-receiver/telephony/media/'));
    const user = isMedia ? null : sessionUser(req as express.Request);
    if (!isMedia && !user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const targetPort = isCodePartnerWs ? CODEPARTNER_PORT : CALL_RECEIVER_PORT;
    const internalSecret = isCodePartnerWs ? CODEPARTNER_INTERNAL_SECRET : CALL_RECEIVER_INTERNAL_SECRET;
    const targetPath = isCodePartnerWs
      ? `/codepartner${url.replace(/^\/api\/codepartner/, '')}`
      : `/call-receiver${url.replace(/^(\/api)?\/call-receiver/, '')}`;
    const upstream = net.connect(targetPort, '127.0.0.1', () => {
      const headerLines: string[] = [`GET ${targetPath} HTTP/1.1`, `Host: 127.0.0.1:${targetPort}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        const v = req.rawHeaders[i + 1];
        if (!/^host$/i.test(k) && !/^x-omnitrix-/i.test(k)) {
          headerLines.push(`${k}: ${v}`);
        }
      }
      headerLines.push(`X-Omnitrix-Internal-Secret: ${internalSecret}`);
      if (user) {
        headerLines.push(`X-Omnitrix-User-Id: ${String(user.id)}`);
      }
      upstream.write(`${headerLines.join('\r\n')}\r\n\r\n`);
      if (head && head.length > 0) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    upstream.on('error', () => {
      try {
        socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
      } catch {
        // ignore
      }
      socket.destroy();
    });
    socket.on('error', () => upstream.destroy());
  });
}
attachCallReceiverWsProxy(server);
attachCallReceiverWsProxy(ipv6);

function shutdown() {
  stopWorker();
  if (danerProcess && !danerProcess.killed) {
    danerProcess.kill();
  }
  if (crProcess && !crProcess.killed) {
    crProcess.kill();
  }
  if (cpProcess && !cpProcess.killed) {
    cpProcess.kill();
  }
  if (opencodeProcess && !opencodeProcess.killed) {
    opencodeProcess.kill();
  }
  ipv6?.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
