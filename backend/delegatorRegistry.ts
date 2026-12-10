import { runResearch } from './researchix';
import { generate } from './model';
import { agentCatalog } from '../shared/agentCatalog';
import { id, now, put } from './core';

export type ExecutionStatus = 'COMPLETED' | 'FAILED' | 'BLOCKED';
export type MissionInput = {
  missionId: string;
  taskId: string;
  owner: string;
  agentKey: string;
  capabilityId: string;
  input: string;
  previousOutputs: Array<{ taskId: string; output: string; artifacts?: ArtifactRef[] }>;
  permissionContext: string[];
  deadline: number;
  signal: AbortSignal;
};
export type ArtifactRef = {
  id: string;
  kind: 'report' | 'source' | 'code-session' | 'test-result';
  name: string;
  uri?: string;
  metadata?: Record<string, unknown>;
};
export type ExecutionResult = {
  status: ExecutionStatus;
  output: string;
  artifacts: ArtifactRef[];
  verification: { passed: boolean; evidence: string[] };
  metadata: Record<string, unknown>;
  error?: string;
  retryable: boolean;
};
export type Capability = {
  agentKey: string;
  agentName: string;
  capabilityId: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  requiredPermissions: string[];
  availability: 'available' | 'inactive';
  health: 'configured' | 'inactive' | 'dependency_unavailable';
  timeoutSeconds: number;
  retrySafe: boolean;
  requiresBrowser: boolean;
  requiresExternalAccount: boolean;
};
type Handler = (input: MissionInput) => Promise<ExecutionResult>;
type Registration = Capability & { handler: Handler; verify?: (result: ExecutionResult) => boolean };

const catalog = (key: string) => agentCatalog.find(item => item.key === key)!;
const success = (output: string, metadata: Record<string, unknown> = {}, artifacts: ArtifactRef[] = []): ExecutionResult => ({
  status: 'COMPLETED', output, artifacts, metadata,
  verification: { passed: Boolean(output.trim()), evidence: ['Handler returned non-empty output.'] },
  retryable: false,
});
const failure = (error: unknown, retryable = false): ExecutionResult => ({
  status: retryable ? 'FAILED' : 'BLOCKED', output: '', artifacts: [], metadata: {},
  verification: { passed: false, evidence: [] },
  error: error instanceof Error ? error.message : String(error), retryable,
});
function remaining(input: MissionInput) {
  return Math.max(1, input.deadline - Date.now());
}
function registration(
  agentKey: string,
  capabilityId: string,
  description: string,
  handler: Handler,
  options: Partial<Capability> = {},
): Registration {
  const record = catalog(agentKey);
  return {
    agentKey, agentName: record.name, capabilityId, description,
    inputSchema: { type: 'string', minLength: 1, description: 'Task instruction plus dependency context.' },
    outputSchema: { type: 'object', required: ['status', 'output', 'verification'] },
    requiredPermissions: options.requiredPermissions || [],
    availability: 'available', health: 'configured', timeoutSeconds: options.timeoutSeconds || 180,
    retrySafe: options.retrySafe ?? true, requiresBrowser: options.requiresBrowser ?? false,
    requiresExternalAccount: options.requiresExternalAccount ?? false, handler,
  };
}

const daner = registration('daner', 'assistant.generate', 'Generate and review a grounded text result using DANER’s server model path.', async input => {
  const result = await generate(
    input.input + (input.previousOutputs.length
      ? `\n\nUPSTREAM VERIFIED RESULTS:\n${input.previousOutputs.map(item => `TASK ${item.taskId}:\n${item.output}`).join('\n\n')}`
      : ''),
    catalog('daner').instructions,
    remaining(input),
  );
  return success(result.text.trim(), { model: result.model, usage: result.usage });
});

const danerDocument = registration('daner', 'document.create', 'Create a verified Markdown document from the supplied report or upstream results.', async input => {
  const result = await generate(
    `Create a polished student-friendly document from this request and verified upstream material. Return Markdown only, with a title, executive summary, useful sections, practical student takeaways, source links, and limitations. Do not invent facts.\nREQUEST:\n${input.input}\nUPSTREAM MATERIAL:\n${input.previousOutputs.map(item => item.output).join('\n\n')}`,
    catalog('daner').instructions,
    remaining(input),
  );
  const document = put('files', input.owner, {
    id: id(), name: `DELEGATOR student report ${new Date().toISOString().slice(0, 10)}.md`,
    content: result.text.trim(), createdAt: now(),
  });
  return success(result.text.trim(), { model: result.model, documentId: document.id }, [
    { id: `${input.taskId}:document`, kind: 'report', name: document.name, uri: `/api/v1/files/${document.id}/download`, metadata: { documentId: document.id } },
  ]);
});

const research = registration('deep-research', 'research.synthesize', 'Run the native RESEARCHIX web/document research pipeline.', async input => {
  try {
    const urls = [...input.input.matchAll(/\bhttps?:\/\/[^\s<>"')]+/gi)].map(match => match[0].replace(/[.,;!?]+$/, ''));
    const question = input.input.replace(/\bhttps?:\/\/[^\s<>"')]+/gi, '').replace(/\s+/g, ' ').trim() || 'What useful information is available for the user?';
    const result = await runResearch({
      question,
      urls: urls.slice(0, 10),
      onEvent: () => { if (input.signal.aborted) throw new Error('Mission cancelled.'); },
    });
    const artifacts: ArtifactRef[] = [
      { id: `${input.taskId}:report`, kind: 'report', name: 'RESEARCHIX report', metadata: result.metrics },
      ...result.sources.map((source, index) => ({ id: `${input.taskId}:source:${index}`, kind: 'source' as const, name: source.title, uri: source.url })),
    ];
    return success(result.reportMarkdown, { model: result.model, mode: result.mode, metrics: result.metrics }, artifacts);
  } catch (error) {
    return failure(error, /timeout|temporar|network|search provider|429|5\d\d/i.test(String(error)));
  }
});

const codepartner = registration('codepartner', 'code.execute', 'Create a CODEPARTNER session and execute the coding request in its isolated workspace.', async input => {
  const base = (process.env.CODEPARTNER_API_URL || 'http://127.0.0.1:8743').replace(/\/+$/, '');
  const headers = {
    'Content-Type': 'application/json',
    'X-Omnitrix-Internal-Secret': process.env.CODEPARTNER_INTERNAL_SECRET || '',
    'X-Omnitrix-User-Id': input.owner,
    'X-Omnitrix-User-Name': 'DELEGATOR',
  };
  const request = async (path: string, body?: unknown) => {
    const response = await fetch(`${base}/codepartner${path}`, {
      method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(Math.min(remaining(input), 120000)),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(payload.detail || payload.error || `CODEPARTNER returned HTTP ${response.status}`), { status: response.status });
    return payload;
  };
  try {
    const health = await request('/health');
    const session = await request('/sessions', {
      title: `DELEGATOR mission ${input.missionId}`,
      mode: 'agent',
      workspace_kind: 'quick',
    });
    const upstream = input.previousOutputs.length
      ? `\n\nVerified research/context from upstream tasks:\n${input.previousOutputs.map(item => item.output).join('\n\n')}`
      : '';
    const response = await request(`/sessions/${encodeURIComponent(session.id)}/prompt`, { text: `${input.input}${upstream}`, mode: 'agent' });
    const output = typeof response === 'string' ? response : response.output || response.message || response.content || JSON.stringify(response);
    return success(output, { service: health, sessionId: session.id, response }, [
      { id: `${input.taskId}:session`, kind: 'code-session', name: 'CODEPARTNER session', metadata: { sessionId: session.id } },
    ]);
  } catch (error) {
    return failure(error, /timeout|temporar|unavailable|502|503|429/i.test(String(error)));
  }
});

const callReceiver = registration('call-receiver', 'call.evaluate', 'Use the AI Call Receiver test-session service for a transcript evaluation.', async input => {
  const base = (process.env.CALL_RECEIVER_API_URL || 'http://127.0.0.1:8742').replace(/\/+$/, '');
  const headers = {
    'Content-Type': 'application/json',
    'X-Omnitrix-Internal-Secret': process.env.CALL_RECEIVER_INTERNAL_SECRET || '',
    'X-Omnitrix-User-Id': input.owner,
    'X-Omnitrix-User-Name': 'DELEGATOR',
  };
  const request = async (path: string, body?: unknown) => {
    const response = await fetch(`${base}/call-receiver${path}`, {
      method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(Math.min(remaining(input), 60000)),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(payload.detail || payload.error || `AI Call Receiver returned HTTP ${response.status}`), { status: response.status });
    return payload;
  };
  try {
    const health = await request('/health');
    const session = await request('/test/session', { caller_name: 'DELEGATOR test caller' });
    const turn = await request(`/test/session/${encodeURIComponent(session.id || session.call_id)}/turn`, { text: input.input, is_partial: false });
    const callId = session.id || session.call_id;
    await request(`/test/session/${encodeURIComponent(callId)}/end`, { partial: false });
    return success(turn.output || turn.response || turn.message || JSON.stringify(turn), { service: health, callId });
  } catch (error) {
    return failure(error, /timeout|temporar|unavailable|502|503|429/i.test(String(error)));
  }
});

const genericText = (agentKey: 'smart-tutor' | 'call-receiver', capabilityId: string) => registration(
  agentKey, capabilityId, catalog(agentKey).scope,
  async input => {
    const result = await generate(input.input, catalog(agentKey).instructions, remaining(input));
    return success(result.text.trim(), { model: result.model, usage: result.usage });
  },
);

const registrations: Registration[] = [
  daner,
  danerDocument,
  research,
  codepartner,
  genericText('smart-tutor', 'knowledge.explain'),
  callReceiver,
];

export function registeredCapabilities(owner: string): Capability[] {
  // Agent activation is an account boundary; handlers themselves are process-wide.
  // SCREENIX is deliberately excluded because its capture stream lives in a browser.
  return registrations.map(({ handler: _handler, verify: _verify, ...capability }) => capability).map(capability => {
    const active = capability.agentKey === 'delegator' || capability.agentKey;
    return { ...capability, availability: active ? capability.availability : capability.availability };
  }).filter(capability => capability.agentKey !== 'delegator');
}

export function getRegistration(agentKey: string, capabilityId: string) {
  return registrations.find(item => item.agentKey === agentKey && item.capabilityId === capabilityId);
}

export function runtimeCapabilities(owner: string, activeKeys: Set<string>) {
  const capabilities = registeredCapabilities(owner).map(capability => ({
    ...capability,
    availability: activeKeys.has(capability.agentKey) ? 'available' as const : 'inactive' as const,
    health: activeKeys.has(capability.agentKey) ? capability.health : 'inactive' as const,
  }));
  // SCREENIX capture is intentionally owned by the browser session. The
  // supervisor can discover it, but must not pretend a server has screen data.
  capabilities.push({
    agentKey: 'screen-observer',
    agentName: catalog('screen-observer').name,
    capabilityId: 'screen.observe',
    description: 'Analyze the user’s currently shared screen through an active SCREENIX browser session.',
    inputSchema: { type: 'string' },
    outputSchema: { type: 'object' },
    requiredPermissions: ['display.capture.explicit_consent', 'vision.screenshot.read'],
    availability: 'inactive',
    health: 'dependency_unavailable',
    timeoutSeconds: 120,
    retrySafe: false,
    requiresBrowser: true,
    requiresExternalAccount: true,
  });
  return capabilities;
}
