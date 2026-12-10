import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export interface AgentStudioReference {
  name: string;
  content: string;
  source?: string;
}

const MAX_REFERENCE_CHARS = 24_000;
const MAX_RESPONSE_BYTES = 160_000;
const MAX_REDIRECTS = 4;

function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const octets = address.split('.').map(Number);
    const [a, b] = octets;
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (isIP(address) === 6) {
    const normalized = address.toLowerCase();
    // Permit globally routable IPv6 only; reject ULA, link-local, mapped IPv4,
    // multicast, and unspecified addresses.
    return normalized.startsWith('2') || normalized.startsWith('3');
  }
  return false;
}

async function validatePublicHttps(url: URL): Promise<void> {
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !url.hostname ||
    url.hostname === 'localhost' ||
    url.hostname.endsWith('.localhost') ||
    url.hostname.endsWith('.local')
  ) {
    throw new Error('Reference links must use a public HTTPS website.');
  }
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(record => !isPublicAddress(record.address))) {
    throw new Error('That reference host does not resolve exclusively to public addresses.');
  }
}

async function readBoundedBody(response: Response): Promise<string> {
  const contentType = response.headers.get('content-type')?.toLowerCase() || '';
  if (!/(text\/|application\/(json|xml|xhtml|javascript|vnd\.github\.raw\+json))/.test(contentType)) {
    throw new Error('Reference is not a supported text, Markdown, code, or HTML document.');
  }
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error('Reference is too large to import (limit 160 KB per source).');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

async function fetchPublicText(input: string, accept = 'text/html,text/plain,application/json;q=0.9,*/*;q=0.1') {
  let url = new URL(input);
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    await validatePublicHttps(url);
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
      headers: {
        Accept: accept,
        'User-Agent': 'OMNITRIX-AgentStudio/1.0 (+reference-import)',
      },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location || redirect === MAX_REDIRECTS) throw new Error('Reference redirected too many times.');
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) throw new Error(`Reference server returned HTTP ${response.status}.`);
    return { text: await readBoundedBody(response), contentType: response.headers.get('content-type') || '' };
  }
  throw new Error('Unable to follow the reference URL.');
}

function readableText(raw: string, contentType: string): string {
  let text = raw;
  if (contentType.toLowerCase().includes('text/html') || /<!doctype html|<html[\s>]/i.test(raw)) {
    text = raw
      .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
  }
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_REFERENCE_CHARS);
}

async function resolveGithubReference(rawUrl: URL): Promise<AgentStudioReference> {
  const parts = rawUrl.pathname.split('/').filter(Boolean);
  if (parts.length < 2) throw new Error('Use a GitHub repository or a direct file link.');
  const [owner, repository] = parts;
  if (!/^[\w.-]{1,100}$/.test(owner) || !/^[\w.-]{1,100}$/.test(repository)) {
    throw new Error('GitHub reference URL has an invalid owner or repository name.');
  }
  const repo = repository.replace(/\.git$/i, '');
  let apiUrl: string;
  let name: string;
  if (parts[2] === 'blob' && parts.length >= 5) {
    const branch = parts[3];
    const filePath = parts.slice(4).map(encodeURIComponent).join('/');
    apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath}?ref=${encodeURIComponent(branch)}`;
    name = parts[parts.length - 1];
  } else if (parts[2] === 'tree') {
    apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`;
    name = `${owner}/${repo} README`;
  } else {
    apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`;
    name = `${owner}/${repo} README`;
  }
  const fetched = await fetchPublicText(apiUrl, 'application/vnd.github.raw+json,application/json;q=0.9,text/plain;q=0.8');
  let content = fetched.text;
  if (fetched.contentType.includes('application/json')) {
    try {
      const payload = JSON.parse(content);
      if (payload.encoding === 'base64' && typeof payload.content === 'string') {
        content = Buffer.from(payload.content.replace(/\s/g, ''), 'base64').toString('utf8');
        name = payload.name || name;
      }
    } catch {
      throw new Error('GitHub returned an unreadable source file.');
    }
  }
  if (!content.trim()) throw new Error(`No readable content was found at ${rawUrl.hostname}/${owner}/${repo}.`);
  return { name, content: content.slice(0, MAX_REFERENCE_CHARS), source: rawUrl.href };
}

export async function resolveAgentStudioReferences(
  uploaded: Array<{ name: string; content: string }>,
  urls: string[],
): Promise<AgentStudioReference[]> {
  const references: AgentStudioReference[] = uploaded.map((reference) => {
    const name = reference.name.trim();
    const content = reference.content.trim();
    if (!name || !content) throw new Error('Every uploaded reference needs a filename and readable text.');
    if (Buffer.byteLength(content, 'utf8') > 100_000) throw new Error(`${name} exceeds the 100 KB reference limit.`);
    return { name: name.slice(0, 200), content: content.slice(0, MAX_REFERENCE_CHARS), source: 'uploaded file' };
  });
  if (uploaded.length > 5 || urls.length > 5 || uploaded.length + urls.length > 8) {
    throw new Error('Add up to five files and five links (eight references total).');
  }
  const seen = new Set<string>();
  for (const raw of urls) {
    const input = raw.trim();
    if (!input) continue;
    const url = new URL(input);
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    if (url.hostname === 'github.com') {
      references.push(await resolveGithubReference(url));
    } else {
      const fetched = await fetchPublicText(url.href);
      const content = readableText(fetched.text, fetched.contentType);
      if (!content) throw new Error(`No readable text was found at ${url.hostname}.`);
      references.push({ name: url.hostname, content, source: url.href });
    }
  }
  return references;
}
