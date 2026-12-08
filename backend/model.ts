import { GoogleGenAI } from '@google/genai';

export async function generate(prompt: string, instructions = 'Answer accurately. Never claim external actions were executed.', timeout = 120000) {
  if (!process.env.GEMINI_API_KEY) throw new Error('Set GEMINI_API_KEY in .env to enable model-backed tasks.');
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { timeout } });
  const result = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    contents: prompt,
    config: { systemInstruction: instructions },
  });
  if (!result.text?.trim()) throw new Error('Provider returned no content.');
  return { text: result.text, usage: result.usageMetadata || null, model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' };
}
