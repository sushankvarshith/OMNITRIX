export type CodePartnerMode = 'agent' | 'plan' | 'ask' | 'debug' | 'learn' | 'review';

export interface CodePartnerModel {
  id: string;
  provider: string;
  model: string;
  label: string;
  available: boolean;
  platform_managed: boolean;
  byok: boolean;
}

export interface CodePartnerProject {
  id: string;
  user_id: string;
  name: string;
  description: string;
  language: string;
  framework: string;
  workspace_path: string;
  git_remote: string;
  git_branch: string;
  status: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface CodePartnerSession {
  id: string;
  user_id: string;
  project_id: string;
  title: string;
  mode: CodePartnerMode;
  model_id: string;
  workspace_kind: 'quick' | 'ide';
  opencode_session_id: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface CodePartnerMessage {
  id: string;
  session_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments: { name: string; type?: string; size?: number }[];
  model_id: string;
  mode: string;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
  created_at: string;
}

export interface CodePartnerToolEvent {
  id: string;
  session_id: string;
  tool_name: string;
  status: string;
  args: Record<string, any>;
  output_text: string;
  error_text: string;
  duration_ms: number;
  created_at: string;
}

export interface CodePartnerApproval {
  id: string;
  session_id: string;
  project_id: string;
  action_type: string;
  summary: string;
  details: Record<string, any>;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface CodePartnerStatusPayload {
  user: { id: string; name: string };
  preferences: {
    activated: boolean;
    default_mode: CodePartnerMode;
    default_model: string;
    learning_hints: boolean;
    permission_policy: 'ask_sensitive' | 'allow_workspace' | 'read_only' | 'ask_all';
    last_project_id: string;
    last_session_id: string;
  };
  readiness: {
    service: string;
    version: string;
    opencode_attribution: string;
    opencode_server_configured: boolean;
    runtime_isolation_mode: string;
    any_model_available: boolean;
    models: CodePartnerModel[];
    modes: { id: CodePartnerMode; label: string; summary: string; mutating: boolean }[];
  };
  runtimes: Record<string, string | null>;
  opencode: { connected: boolean; reason?: string; url?: string };
  usage: {
    daily_requests: number;
    daily_requests_limit: number;
    monthly_tokens: number;
    monthly_tokens_limit: number;
    monthly_spend_usd: number;
    monthly_spend_limit_usd: number;
    exec_seconds: number;
    credits_remaining_usd: number;
  };
  provider_keys: { id: string; provider: string; key_hint: string; enabled: boolean; updated_at: string }[];
  projects: CodePartnerProject[];
  sessions: CodePartnerSession[];
}

async function cpReq<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api/codepartner${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (typeof data?.detail === 'string' && data.detail) ||
      (typeof data?.error?.message === 'string' && data.error.message) ||
      (typeof data?.error === 'string' && data.error) ||
      `CODEPARTNER request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

async function v1Req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const codepartnerApi = {
  ensureRunning: () => cpReq<{ status: string }>('/ensure-running', 'POST', {}),
  getStatus: () => cpReq<CodePartnerStatusPayload>('/status'),
  activate: () => cpReq<{ activated: boolean; preferences: CodePartnerStatusPayload['preferences'] }>('/activate', 'POST', {}),
  deactivate: () => cpReq<{ activated: boolean; preferences: CodePartnerStatusPayload['preferences'] }>('/deactivate', 'POST', {}),
  patchPreferences: (patch: Partial<CodePartnerStatusPayload['preferences']>) =>
    cpReq<CodePartnerStatusPayload['preferences']>('/preferences', 'PATCH', patch),

  // Providers & OAuth status
  upsertProviderKey: (provider: string, secret_key: string) => cpReq<any>('/providers', 'POST', { provider, secret_key }),
  deleteProviderKey: (provider: string) => cpReq<{ deleted: boolean }>(`/providers/${encodeURIComponent(provider)}`, 'DELETE'),
  getGoogleOAuthStatus: () => v1Req<{ configured: boolean; redirectUri: string }>('/auth/google/status'),
  getGithubStatus: () => v1Req<{ oauthConfigured: boolean; connected: boolean; username: string; updatedAt: string | null }>('/auth/github/status'),
  connectGithubToken: (token: string) => v1Req<{ connected: boolean; username: string }>('/auth/github/token', 'POST', { token }),
  disconnectGithub: () => v1Req<{ connected: boolean }>('/auth/github/disconnect', 'POST', {}),
  listGithubRepos: () =>
    v1Req<{ items: { id: number; name: string; full_name: string; private: boolean; default_branch: string; clone_url: string; html_url: string; language: string; updated_at: string }[] }>('/auth/github/repos'),

  // Projects & Files
  createProject: (data: { name: string; description?: string; language: string; framework?: string; template?: string; initial_files?: Record<string, string> }) =>
    cpReq<CodePartnerProject>('/projects', 'POST', data),
  importGithub: (data: { repo_url: string; name?: string; branch?: string }) =>
    cpReq<CodePartnerProject>('/projects/import-github', 'POST', data),
  browseLocal: (path = '') =>
    cpReq<{ current: string; parent: string; home?: string; dirs: { name: string; path: string }[] }>(
      `/local/browse?path=${encodeURIComponent(path)}`
    ),
  openLocalFolder: (path: string, name = '') =>
    cpReq<CodePartnerProject>('/projects/open-local', 'POST', { path, name }),
  uploadBatchFiles: (projectId: string, files: { path: string; content: string }[]) =>
    cpReq<{ uploaded: number; paths: string[] }>(`/projects/${encodeURIComponent(projectId)}/files/upload-batch`, 'POST', { files }),
  patchProject: (projectId: string, patch: { name?: string; description?: string; archived?: boolean }) =>
    cpReq<CodePartnerProject>(`/projects/${encodeURIComponent(projectId)}`, 'PATCH', patch),
  duplicateProject: (projectId: string) => cpReq<CodePartnerProject>(`/projects/${encodeURIComponent(projectId)}/duplicate`, 'POST', {}),
  deleteProject: (projectId: string) => cpReq<{ deleted: boolean }>(`/projects/${encodeURIComponent(projectId)}`, 'DELETE'),

  listFiles: (projectId: string) => cpReq<{ items: { path: string; name: string; is_dir: boolean; size: number }[] }>(`/projects/${encodeURIComponent(projectId)}/files`),
  readFile: (projectId: string, path: string) => cpReq<{ path: string; content: string }>(`/projects/${encodeURIComponent(projectId)}/files/read?path=${encodeURIComponent(path)}`),
  writeFile: (projectId: string, path: string, content: string) => cpReq<{ saved: boolean; path: string }>(`/projects/${encodeURIComponent(projectId)}/files/write`, 'PUT', { path, content }),
  createEntry: (projectId: string, path: string, is_dir = false, content = '') =>
    cpReq<{ created: boolean; path: string; is_dir: boolean }>(`/projects/${encodeURIComponent(projectId)}/files/create`, 'POST', { path, is_dir, content }),
  renameEntry: (projectId: string, old_path: string, new_path: string) =>
    cpReq<{ renamed: boolean; path: string }>(`/projects/${encodeURIComponent(projectId)}/files/rename`, 'POST', { old_path, new_path }),
  deleteEntry: (projectId: string, path: string) => cpReq<{ deleted: boolean }>(`/projects/${encodeURIComponent(projectId)}/files?path=${encodeURIComponent(path)}`, 'DELETE'),
  searchFiles: (projectId: string, q: string) => cpReq<{ items: { path: string; line: number; preview: string }[] }>(`/projects/${encodeURIComponent(projectId)}/files/search?q=${encodeURIComponent(q)}`),

  // Execution & Live Preview
  quickExecute: (data: { language: string; code: string; stdin?: string }) =>
    cpReq<{ ok: boolean; language: string; stdout: string; stderr: string; exit_code: number; duration_ms: number; runtime?: string; preview_html?: string }>('/quick/execute', 'POST', data),
  runCommand: (projectId: string, command: string) =>
    cpReq<{ ok: boolean; stdout: string; stderr: string; exit_code: number; duration_ms: number; isolation_mode?: string }>(`/projects/${encodeURIComponent(projectId)}/run`, 'POST', { command }),
  startPreview: (projectId: string, command?: string) =>
    cpReq<{ ok: boolean; running: boolean; ready?: boolean; port?: number; command?: string }>(`/projects/${encodeURIComponent(projectId)}/preview/start`, 'POST', command ? { command } : {}),
  stopPreview: (projectId: string) => cpReq<{ running: boolean }>(`/projects/${encodeURIComponent(projectId)}/preview/stop`, 'POST', {}),
  getPreviewStatus: (projectId: string) => cpReq<{ running: boolean; port: number | null; command: string }>(`/projects/${encodeURIComponent(projectId)}/preview/status`),

  // Git & Checkpoints & Deploy
  gitStatus: (projectId: string) => cpReq<{ initialized: boolean; branch: string; branches: string[]; changes: { code: string; path: string }[]; clean: boolean }>(`/projects/${encodeURIComponent(projectId)}/git/status`),
  gitInit: (projectId: string) => cpReq<any>(`/projects/${encodeURIComponent(projectId)}/git/init`, 'POST', {}),
  gitBranch: (projectId: string, branch: string, create = true) => cpReq<any>(`/projects/${encodeURIComponent(projectId)}/git/branch`, 'POST', { branch, create }),
  gitDiff: (projectId: string) => cpReq<{ ok: boolean; diff: string; error?: string }>(`/projects/${encodeURIComponent(projectId)}/git/diff`),
  gitCommit: (projectId: string, message: string) => cpReq<any>(`/projects/${encodeURIComponent(projectId)}/git/commit`, 'POST', { message }),
  gitPull: (projectId: string) => cpReq<any>(`/projects/${encodeURIComponent(projectId)}/git/pull`, 'POST', {}),
  gitPush: (projectId: string, branch = '', confirmed = false) => cpReq<any>(`/projects/${encodeURIComponent(projectId)}/git/push`, 'POST', { branch, confirmed }),
  gitCreatePr: (projectId: string, data: { repo_full_name: string; title: string; body: string; head: string; base: string; confirmed: boolean }) =>
    cpReq<{ ok: boolean; url?: string; number?: number; error?: string }>(`/projects/${encodeURIComponent(projectId)}/git/pr`, 'POST', data),

  listCheckpoints: (projectId: string) => cpReq<{ items: { id: string; label: string; summary: { file_count?: number }; created_at: string }[] }>(`/projects/${encodeURIComponent(projectId)}/checkpoints`),
  createCheckpoint: (projectId: string, label: string) => cpReq<any>(`/projects/${encodeURIComponent(projectId)}/checkpoints`, 'POST', { label }),
  getCheckpointDiff: (projectId: string, checkpointId: string) =>
    cpReq<{ files: { path: string; status: string; lines_added: number; lines_removed: number; unified_diff: string; before_preview: string; after_preview: string }[]; total_changed: number; lines_added: number; lines_removed: number }>(
      `/projects/${encodeURIComponent(projectId)}/checkpoints/${encodeURIComponent(checkpointId)}/diff`
    ),
  restoreCheckpoint: (projectId: string, checkpointId: string) =>
    cpReq<{ restored_files: number; removed_new_files: number }>(`/projects/${encodeURIComponent(projectId)}/checkpoints/${encodeURIComponent(checkpointId)}/restore`, 'POST', {}),
  revertFile: (projectId: string, checkpointId: string, path: string) =>
    cpReq<{ reverted: string; action: string }>(`/projects/${encodeURIComponent(projectId)}/checkpoints/${encodeURIComponent(checkpointId)}/revert-file`, 'POST', { path }),
  deployProject: (projectId: string, provider: 'vercel' | 'netlify', confirmed = true) =>
    cpReq<{ ok: boolean; url?: string; deployment_id?: string; status?: string; error?: string }>(`/projects/${encodeURIComponent(projectId)}/deploy`, 'POST', { provider, confirmed }),

  // Sessions & Prompt Streaming
  createSession: (data: { project_id?: string; title?: string; mode?: CodePartnerMode; model_id?: string; workspace_kind?: 'quick' | 'ide' }) =>
    cpReq<CodePartnerSession>('/sessions', 'POST', data),
  getSessionDetail: (sessionId: string) =>
    cpReq<{ session: CodePartnerSession; messages: CodePartnerMessage[]; tool_events: CodePartnerToolEvent[]; approvals: CodePartnerApproval[] }>(`/sessions/${encodeURIComponent(sessionId)}`),
  patchSession: (sessionId: string, patch: { project_id?: string; title?: string; mode?: CodePartnerMode; model_id?: string; workspace_kind?: 'quick' | 'ide' }) =>
    cpReq<CodePartnerSession>(`/sessions/${encodeURIComponent(sessionId)}`, 'PATCH', patch),
  submitPrompt: (sessionId: string, data: { text: string; mode?: CodePartnerMode; model_id?: string; learning_hints?: boolean; attachments?: any[] }) =>
    cpReq<{ ok: boolean; state: string; message: CodePartnerMessage; tool_events: CodePartnerToolEvent[]; checkpoint_created: boolean; engine: string }>(
      `/sessions/${encodeURIComponent(sessionId)}/prompt`,
      'POST',
      data
    ),
  cancelSession: (sessionId: string) => cpReq<{ cancelled: boolean; status: string }>(`/sessions/${encodeURIComponent(sessionId)}/cancel`, 'POST', {}),
  resolveApproval: (approvalId: string, approved: boolean) => cpReq<CodePartnerApproval>(`/approvals/${encodeURIComponent(approvalId)}/resolve`, 'POST', { approved }),

  subscribeSessionEvents(sessionId: string, onEvent: (ev: { type: string; data: any }) => void): () => void {
    const es = new EventSource(`/api/codepartner/sessions/${encodeURIComponent(sessionId)}/events`);
    es.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data);
        if (parsed?.type) onEvent(parsed);
      } catch {
        // ignore keepalive
      }
    };
    return () => es.close();
  },
};
