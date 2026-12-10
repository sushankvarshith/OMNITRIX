import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const id = () => randomUUID();
export const now = () => new Date().toISOString();
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const dbPath = process.env.DATABASE_PATH || 'data/omnitrix.sqlite';
mkdirSync(dirname(dbPath), { recursive: true });
export const db = new DatabaseSync(dbPath);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,owner TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(kind,id));
CREATE INDEX IF NOT EXISTS records_owner ON records(owner,kind);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,owner TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL,lease INTEGER);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status);
CREATE TABLE IF NOT EXISTS oauth_accounts(provider TEXT NOT NULL,provider_id TEXT NOT NULL,user_id TEXT NOT NULL,email TEXT NOT NULL DEFAULT '',username TEXT NOT NULL DEFAULT '',access_token_enc TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(provider,provider_id));
CREATE INDEX IF NOT EXISTS oauth_user ON oauth_accounts(user_id,provider);
PRAGMA user_version=1;`);
const secretSeed = process.env.OMNITRIX_SECRET_KEY || process.env.CALL_RECEIVER_SECRET_KEY || process.env.CALL_RECEIVER_INTERNAL_SECRET || `omnitrix-local-${dbPath}`;
const aesKey = createHash('sha256').update(secretSeed).digest();
export function sealSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', aesKey, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `gcm:${iv.toString('hex')}:${enc.toString('hex')}:${tag.toString('hex')}`;
}
export function unsealSecret(token: string): string {
  const [ver, ivHex, encHex, tagHex] = String(token || '').split(':');
  if (ver !== 'gcm' || !ivHex || !encHex || !tagHex) throw new Error('Invalid sealed secret');
  const decipher = createDecipheriv('aes-256-gcm', aesKey, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]).toString('utf8');
}
export function transaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
export function list(kind: string, owner: string): any[] {
  return db.prepare('SELECT data FROM records WHERE kind=? AND owner=? ORDER BY rowid DESC').all(kind, owner).map((r: any) => JSON.parse(r.data));
}
export function get(kind: string, key: string, owner: string): any {
  const r: any = db.prepare('SELECT data FROM records WHERE kind=? AND id=? AND owner=?').get(kind, key, owner);
  if (!r) throw Object.assign(new Error('Record not found'), { status: 404 });
  return JSON.parse(r.data);
}
export function put(kind: string, owner: string, value: any) {
  const existing: any = db.prepare('SELECT owner FROM records WHERE kind=? AND id=?').get(kind, value.id);
  if (existing && existing.owner !== owner) throw Object.assign(new Error('Record not found'), { status: 404 });
  db.prepare('INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data').run(kind, value.id, owner, JSON.stringify(value));
  return value;
}
export function remove(kind: string, key: string, owner: string) {
  db.prepare('DELETE FROM records WHERE kind=? AND id=? AND owner=?').run(kind, key, owner);
}
export function audit(owner: string, action: string, target: string) {
  put('audit', owner, { id: id(), action, target, createdAt: now() });
}
export function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function passwordMatches(password: string, encoded: string) {
  const [salt, digest, ...extra] = String(encoded || '').split(':');
  if (!salt || !digest || extra.length || !/^[a-f0-9]{128}$/i.test(digest)) return false;
  try {
    return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(digest, 'hex'));
  } catch {
    return false;
  }
}
export const tools = ['text.generate', 'knowledge.answer', 'files.write', 'files.list'] as const;
export const configSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(2000).default(''),
  instructions: z.string().min(10).max(20000),
  mode: z.enum(['cloud', 'local']).default('cloud'),
  tools: z.array(z.enum(tools)).min(1).max(4).default(['text.generate']),
  maxSteps: z.number().int().min(1).max(12).default(6),
  timeout: z.number().int().min(10).max(180).default(120),
}).strict().superRefine((c, ctx) => {
  if (c.tools.some(t => t.startsWith('files.')) && c.mode !== 'local')
    ctx.addIssue({ code: 'custom', message: 'File tools require local execution.' });
  if (c.mode === 'local' && c.tools.some(t => !t.startsWith('files.')))
    ctx.addIssue({ code: 'custom', message: 'Local agents can only use Runtime file tools.' });
});
export function buildPackage(agent: any, version: any) {
  const payload = { schema: 'omniagent/1', agentId: agent.id, version: version.number, config: configSchema.parse(version.config), permissions: version.config.tools.filter((t: string) => t.startsWith('files.')) };
  return { payload, checksum: hash(JSON.stringify(payload)) };
}
export function validatePackage(input: any) {
  const envelope = z.object({ payload: z.object({ schema: z.literal('omniagent/1'), agentId: z.string().uuid(), version: z.number().int().positive(), config: configSchema, permissions: z.array(z.string()) }).strict(), checksum: z.string().regex(/^[a-f0-9]{64}$/) }).strict().parse(input);
  if (hash(JSON.stringify(input.payload)) !== envelope.checksum) throw new Error('Package checksum mismatch');
  const expected = envelope.payload.config.tools.filter(t => t.startsWith('files.'));
  if (JSON.stringify(expected) !== JSON.stringify(envelope.payload.permissions)) throw new Error('Package permissions mismatch');
  return envelope;
}
export function tasks(owner: string): any[] {
  return db.prepare('SELECT data FROM jobs WHERE owner=? ORDER BY rowid DESC LIMIT 200').all(owner).map((r: any) => JSON.parse(r.data));
}
export function taskGet(key: string, owner: string) {
  const row: any = db.prepare('SELECT data FROM jobs WHERE id=? AND owner=?').get(key, owner);
  if (!row) throw Object.assign(new Error('Task not found'), { status: 404 });
  return JSON.parse(row.data);
}
export function taskSave(task: any) {
  task.updatedAt = now();
  db.prepare('UPDATE jobs SET status=?,data=? WHERE id=? AND owner=?').run(task.status, JSON.stringify(task), task.id, task.owner);
}
export function taskEvent(task: any, status: string, message: string) {
  task.status = status;
  task.events.push({ at: now(), status, message });
  taskSave(task);
}
