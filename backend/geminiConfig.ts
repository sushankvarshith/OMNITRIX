import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

export const GEMINI_API_VERSION = process.env.GEMINI_API_VERSION || 'v1';
export const GEMINI_FAST_MODEL = process.env.GEMINI_FAST_MODEL || 'gemini-3.5-flash-lite';
export const GEMINI_REASONING_MODEL = process.env.GEMINI_REASONING_MODEL || 'gemini-3.8-flash';
export const GEMINI_MODEL = process.env.GEMINI_MODEL || GEMINI_FAST_MODEL;
export const GEMINI_FALLBACK_MODELS = [GEMINI_FAST_MODEL, GEMINI_REASONING_MODEL];

type ListedModel = { name?: string; supportedGenerationMethods?: string[] };
let modelCache: { at: number; names: Set<string> } | null = null;

function modelName(name: string) {
  return name.replace(/^models\//, '');
}

export async function listGeminiModels(force = false): Promise<Set<string>> {
  if (!process.env.GEMINI_API_KEY) return new Set();
  if (!force && modelCache && Date.now() - modelCache.at < 5 * 60_000) return modelCache.names;
  const response = await fetch(`https://generativelanguage.googleapis.com/${GEMINI_API_VERSION}/models?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`, {
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Gemini model discovery failed (${response.status}): ${body.error?.message || 'provider error'}`);
  const names = new Set<string>(
    (Array.isArray(body.models) ? body.models : [])
      .filter((model: ListedModel) => model.supportedGenerationMethods?.includes('generateContent'))
      .map((model: ListedModel) => modelName(String(model.name || '')))
      .filter(Boolean),
  );
  modelCache = { at: Date.now(), names };
  return names;
}

export async function verifiedModelCandidates(requested = GEMINI_MODEL): Promise<string[]> {
  const preferred = [requested, ...GEMINI_FALLBACK_MODELS].filter(Boolean);
  try {
    const available = await listGeminiModels();
    const verified = preferred.filter(model => available.has(model));
    return verified.length ? verified : preferred;
  } catch {
    // A discovery outage should not hide a provider that can still serve requests.
    return [...new Set(preferred)];
  }
}

export function isRetryableGeminiError(error: unknown) {
  const message = String(error);
  return /\b(404|408|409|429|500|502|503|504)\b|NOT_FOUND|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED|TIMEOUT/i.test(message);
}

export function isAuthGeminiError(error: unknown) {
  return /\b(401|403)\b|UNAUTHENTICATED|PERMISSION_DENIED|API key/i.test(String(error));
}

export async function geminiStatus() {
  if (!process.env.GEMINI_API_KEY) return { configured: false, apiVersion: GEMINI_API_VERSION, model: GEMINI_MODEL, verifiedModels: [] };
  try {
    const names = await listGeminiModels();
    return { configured: true, apiVersion: GEMINI_API_VERSION, model: GEMINI_MODEL, verifiedModels: [...names].filter(name => GEMINI_FALLBACK_MODELS.includes(name)) };
  } catch (error) {
    return { configured: true, apiVersion: GEMINI_API_VERSION, model: GEMINI_MODEL, verifiedModels: [], discoveryError: String(error) };
  }
}

export function newGeminiClient(timeout: number) {
  if (!process.env.GEMINI_API_KEY) throw new Error('Set GEMINI_API_KEY in .env to enable model-backed tasks.');
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, apiVersion: GEMINI_API_VERSION, httpOptions: { timeout } });
}
