import { geminiStatus, GEMINI_MODEL, GEMINI_REASONING_MODEL, isAuthGeminiError, isRetryableGeminiError, newGeminiClient, verifiedModelCandidates } from './geminiConfig';

export async function generate(
  prompt: string,
  instructions = 'Answer accurately. Never claim external actions were executed.',
  timeout = 120000,
  options: { maxOutputTokens?: number; model?: string } = {},
) {
  const candidates = await verifiedModelCandidates(options.model || GEMINI_MODEL);
  let lastError: unknown;
  for (const model of candidates) {
    try {
      const result = await newGeminiClient(timeout).models.generateContent({
        model, contents: prompt,
        config: { systemInstruction: instructions, maxOutputTokens: options.maxOutputTokens || Number(process.env.GEMINI_MAX_OUTPUT_TOKENS || 4096) },
      });
      if (!result.text?.trim()) throw new Error('Provider returned no content.');
      return { text: result.text, usage: result.usageMetadata || null, model };
    } catch (error) {
      lastError = error;
      if (isAuthGeminiError(error) || !isRetryableGeminiError(error)) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Gemini generation failed using ${GEMINI_MODEL}.`);
}

// Planning uses a server-side function declaration so the model can only emit
// the validated mission-plan operation, rather than inventing endpoint names.
export async function generateMissionPlan(prompt: string, timeout = 30000) {
  const candidates = await verifiedModelCandidates(GEMINI_MODEL);
  let lastError: unknown;
  for (const model of candidates) {
    try {
      const response = await newGeminiClient(timeout).models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: 'You are a planning component. Call create_mission_plan exactly once. Never execute tools or claim that tasks ran.',
          tools: [{
            functionDeclarations: [{
              name: 'create_mission_plan',
              description: 'Return the validated dependency graph for the available capabilities.',
              parameters: {
                type: 'object',
                properties: {
                  tasks: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        agentKey: { type: 'string' },
                        capabilityId: { type: 'string' },
                        input: { type: 'string' },
                        dependencies: { type: 'array', items: { type: 'integer' } },
                      },
                      required: ['agentKey', 'capabilityId', 'input', 'dependencies'],
                    },
                  },
                },
                required: ['tasks'],
              },
            }],
          }],
          toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['create_mission_plan'] } },
        },
      } as any);
      const call = (response as any).functionCalls?.[0];
      if (!call?.args || typeof call.args !== 'object') throw new Error('Planner did not return a function call.');
      return { plan: call.args as { tasks: unknown[] }, model };
    } catch (error) {
      lastError = error;
      if (isAuthGeminiError(error) || !isRetryableGeminiError(error)) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini mission planning failed.');
}

export { geminiStatus };
