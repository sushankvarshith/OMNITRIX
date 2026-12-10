import type { ExecutionMode } from '../types/os';

// Configurable API base URL for FastAPI backend readiness; defaults to same-origin Express server
export const OMNITRIX_API_BASE =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_OMNITRIX_API_URL) ||
  '';

function apiUrl(path: string): string {
  return `${OMNITRIX_API_BASE}${path}`;
}

function extractApiError(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') return fallback;
  const obj = data as Record<string, unknown>;
  if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail;
  if (Array.isArray(obj.detail) && obj.detail.length > 0) {
    const first = obj.detail[0] as Record<string, unknown> | undefined;
    if (first && typeof first.msg === 'string') {
      const loc = Array.isArray(first.loc) ? first.loc.join('.') : '';
      return loc ? `${loc}: ${first.msg}` : first.msg;
    }
  }
  if (typeof obj.error === 'string' && obj.error.trim()) return obj.error;
  if (obj.error && typeof obj.error === 'object') {
    const nested = obj.error as Record<string, unknown>;
    if (typeof nested.message === 'string' && nested.message.trim()) return nested.message;
  }
  return fallback;
}

export interface HealthResponse {
  status: string;
  system: string;
  geminiConfigured: boolean;
  availableModels: string[];
  timestamp: string;
}

export interface DanerPlanResponse {
  taskId?: string;
  assistantSummary: string;
  requiresApproval: boolean;
  proposedAction: string;
  targetResource: string;
  dataAccessed: string;
  expectedResult: string;
  riskExplanation: string;
  requiredPermissions: string[];
  selectedTools: string[];
  steps: {
    title: string;
    purpose: string;
    tool: string;
    requiresApproval: boolean;
    canExecuteInCloud: boolean;
  }[];
}

export interface GeneratedAgentConfig {
  name: string;
  description: string;
  symbol: string;
  systemInstructions: string;
  model: string;
  executionMode: ExecutionMode;
  memoryPolicy: 'session' | 'persistent-vault' | 'stateless';
  maxSteps: number;
  timeoutSec: number;
  enabledTools: string[];
  permissions: string[];
  supportedPlatforms: string[];
  validationNotes: string[];
}

export const omnitrixApi = {
  async checkHealth(): Promise<HealthResponse> {
    const res = await fetch(apiUrl('/api/v1/health'));
    if (!res.ok) throw new Error('Backend health endpoint unreachable.');
    const health = await res.json();
    return { status: health.status, system: 'omnitrix', geminiConfigured: health.modelConfigured, availableModels: [health.model], timestamp: new Date().toISOString() };
  },

  async streamChat(params: {
    message: string;
    history: { role: 'user' | 'assistant'; text: string }[];
    model: string;
    attachments?: { name: string; content: string }[];
    signal?: AbortSignal;
    onDelta: (chunk: string) => void;
  }): Promise<{ model: string; chunks: number }> {
    const res = await fetch(apiUrl('/api/chat/stream'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: params.message,
        history: params.history,
        model: params.model,
        attachments: params.attachments,
      }),
      signal: params.signal,
    });

    if (!res.ok || !res.body) {
      throw new Error('Failed to open response stream.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let resultMeta = { model: params.model, chunks: 0 };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop() ?? '';

      for (const block of lines) {
        const line = block.trim();
        if (!line.startsWith('data:')) continue;
        const jsonText = line.slice(5).trim();
        if (!jsonText) continue;
        const parsed = JSON.parse(jsonText) as {
          type: 'delta' | 'done' | 'error';
          text?: string;
          error?: string;
          model?: string;
          chunks?: number;
        };
        if (parsed.type === 'error') {
          throw new Error(parsed.error || 'Streaming error from Gemini Core.');
        }
        if (parsed.type === 'delta' && parsed.text) {
          params.onDelta(parsed.text);
        }
        if (parsed.type === 'done') {
          resultMeta = {
            model: parsed.model ?? params.model,
            chunks: parsed.chunks ?? 0,
          };
        }
      }
    }

    return resultMeta;
  },

  async ensureDanerRunning(): Promise<{ status: string }> {
    const res = await fetch(apiUrl('/api/daner/ensure-running'), { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'Failed to start DANER backend.'));
    return data as { status: string };
  },

  async planDanerCommand(params: {
    command: string;
    executionMode: ExecutionMode;
    deviceName: string;
    capabilities: string[];
    contextLabel: string;
    signal?: AbortSignal;
  }): Promise<DanerPlanResponse> {
    const res = await fetch(apiUrl('/api/daner/plan'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        command: params.command,
        execution_mode: params.executionMode === 'local' ? 'runtime' : params.executionMode,
        device_name: params.deviceName,
        capabilities: params.capabilities,
        context_label: params.contextLabel,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'DANER planner failed.'));
    return data as DanerPlanResponse;
  },

  async executeDanerCommand(params: {
    command: string;
    task_id?: string;
    execution_mode?: ExecutionMode;
    signal?: AbortSignal;
  }): Promise<{ task_id: string; status: string; result?: string; tool_calls?: any[] }> {
    const res = await fetch(apiUrl('/api/daner/execute'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        command: params.command,
        task_id: params.task_id,
        execution_mode: params.execution_mode,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'DANER execution failed.'));
    return data;
  },

  async approveDanerTask(task_id: string, approved: boolean): Promise<{ task_id: string; status: string; result?: string }> {
    const res = await fetch(apiUrl('/api/daner/approve'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task_id, approved }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'DANER approval failed.'));
    return data;
  },

  async cancelDanerTask(task_id: string): Promise<{ task_id: string; status: string }> {
    const res = await fetch(apiUrl('/api/daner/cancel'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task_id }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'DANER cancel failed.'));
    return data;
  },

  async getDanerTask(task_id: string): Promise<any> {
    const res = await fetch(apiUrl(`/api/daner/tasks/${task_id}`));
    if (!res.ok) throw new Error('Failed to get DANER task.');
    return res.json();
  },

  async listDanerTools(): Promise<any[]> {
    const res = await fetch(apiUrl('/api/daner/api/tools'));
    if (!res.ok) throw new Error('Failed to get DANER tools.');
    const data = await res.json();
    return data.tools || [];
  },

  async startDanerBgVoice(lastSpoken = ''): Promise<{ running: boolean; error?: string }> {
    const res = await fetch(apiUrl('/api/daner/voice/start'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ last_spoken: lastSpoken }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'DANER background microphone failed to start.'));
    return data;
  },

  async stopDanerBgVoice(): Promise<{ running: boolean }> {
    const res = await fetch(apiUrl('/api/daner/voice/stop'), { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'DANER background microphone failed to stop.'));
    return data;
  },

  async getDanerBgVoiceStatus(afterSeq = 0): Promise<{ running: boolean; phase: string; current_command: string; events: { seq: number; command: string; reply: string; timestamp: string }[] }> {
    const res = await fetch(apiUrl(`/api/daner/voice/status?after_seq=${afterSeq}`));
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'DANER background microphone status is unavailable.'));
    return data;
  },

  async getDanerGmailStatus(userId = 'default'): Promise<{ connected: boolean; mode: string; address: string; oauth_client_available: boolean }> {
    const res = await fetch(apiUrl(`/api/daner/gmail/status?user_id=${encodeURIComponent(userId)}`));
    return res.json();
  },

  async configureDanerGmail(address: string, appPassword: string, userId = 'default'): Promise<{ success: boolean; message?: string }> {
    const res = await fetch(apiUrl('/api/daner/gmail/configure'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address, app_password: appPassword, user_id: userId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data as { detail?: string; error?: string }).detail || (data as { error?: string }).error || 'Gmail connection failed.');
    return data;
  },

  async oauthDanerGmail(userId = 'default'): Promise<{ success: boolean; message?: string }> {
    const res = await fetch(apiUrl(`/api/daner/gmail/oauth?user_id=${encodeURIComponent(userId)}`), { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error((data as { detail?: string; error?: string }).detail || (data as { error?: string }).error || 'Gmail OAuth failed.');
    return data;
  },

  async executeDanerCloudStep(params: {
    command: string;
    stepTitle: string;
    stepPurpose: string;
    tool: string;
  }): Promise<{ output: string }> {
    const res = await fetch(apiUrl('/api/daner/execute-step'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data as { error?: string }).error || 'Step execution failed.');
    return data as { output: string };
  },

  async generateAgent(params: {
    prompt: string;
    references?: { name: string; content: string }[];
    referenceUrls?: string[];
  }): Promise<GeneratedAgentConfig> {
    const res = await fetch(apiUrl('/api/v1/agents/generate'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'Agent generation failed.'));
    const config = data as { name: string; description: string; instructions: string; mode: string; tools: string[]; maxSteps: number; timeout: number };
    return {
      name: config.name,
      description: config.description,
      symbol: 'dna-core',
      systemInstructions: config.instructions,
      model: 'gemini-4-hydrogen',
      executionMode: config.mode === 'local' ? 'local' : 'cloud',
      memoryPolicy: 'session',
      maxSteps: config.maxSteps,
      timeoutSec: config.timeout,
      enabledTools: config.tools,
      permissions: config.tools.filter((tool) => tool.startsWith('files.')).map((tool) => `tool.${tool}`),
      supportedPlatforms: config.mode === 'local' ? ['Windows Runtime', 'macOS Runtime', 'Linux Runtime'] : ['Web Cloud'],
      validationNotes: [],
    };
  },

  async testAgent(params: {
    agentName: string;
    systemInstructions: string;
    model: string;
    tools: string[];
    testInput: string;
  }): Promise<{ output: string; latencyMs: number; model: string }> {
    const res = await fetch(apiUrl('/api/v1/agents/studio/test'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(extractApiError(data, 'Agent test failed.'));
    return data as { output: string; latencyMs: number; model: string };
  },

  connectDanerWebSocket(task_id: string, onEvent: (event: any) => void): WebSocket | null {
    const isLocal = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const wsUrl = isLocal
      ? `ws://127.0.0.1:8741/daner/ws/${task_id}`
      : (OMNITRIX_API_BASE || '')
          .replace(/^http/, 'ws')
          .replace(/\/api\/v1$/, '') + `/api/daner/ws/${task_id}`;
    try {
      const ws = new WebSocket(wsUrl);
      ws.onmessage = (ev) => {
        try { onEvent(JSON.parse(ev.data)); } catch { /* ignore malformed */ }
      };
      ws.onerror = () => { /* connection errors handled by caller */ };
      return ws;
    } catch {
      return null;
    }
  },

  async runSpecializedAgent<T>(
    agentType: 'research' | 'tutor' | 'observer' | 'call-receiver',
    payload: Record<string, unknown>
  ): Promise<T> {
    const res = await fetch(apiUrl('/api/agents/specialized'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentType, payload }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data as { error?: string }).error || 'Specialized agent call failed.');
    return data as T;
  },

  async ensureCodePartnerRunning(): Promise<{ status: string }> {
    const res = await fetch(apiUrl('/api/codepartner/ensure-running'), { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(extractApiError(data, 'Failed to start CODEPARTNER backend.'));
    return data as { status: string };
  },
};
