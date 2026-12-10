import React, { useEffect, useState } from 'react';
import { ArrowUp, Check, ExternalLink, Folder, FolderGit2, FolderOpen, KeyRound, Lock, RotateCcw, Shield, Trash2, UploadCloud, X } from 'lucide-react';
import { codepartnerApi, type CodePartnerProject, type CodePartnerStatusPayload } from '../../services/codepartnerApi';

export const GithubImportModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onImported: (proj: CodePartnerProject) => void;
}> = ({ open, onClose, onImported }) => {
  const [ghStatus, setGhStatus] = useState<{ oauthConfigured: boolean; connected: boolean; username: string } | null>(null);
  const [repos, setRepos] = useState<{ id: number; full_name: string; clone_url: string; default_branch: string; private: boolean }[]>([]);
  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('');
  const [patToken, setPatToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const st = await codepartnerApi.getGithubStatus();
      setGhStatus(st);
      if (st.connected) {
        const list = await codepartnerApi.listGithubRepos();
        setRepos(list.items);
      } else {
        setRepos([]);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open]);

  if (!open) return null;

  const clone = async (url: string, br = '') => {
    setBusy(true);
    setError('');
    try {
      const proj = await codepartnerApi.importGithub({ repo_url: url.trim(), branch: br.trim() });
      onImported(proj);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Import GitHub repository">
      <div className="w-full max-w-xl rounded-2xl bg-[#11151D] border border-[#252D39] p-5 space-y-4 max-h-[88vh] overflow-y-auto text-xs text-[#E8EDF5]">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <FolderGit2 className="w-4 h-4 text-[#B8FF36]" /> GitHub Repository Import
          </h3>
          <button type="button" onClick={onClose} className="text-[#8490A3] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        {/* Clone Public URL directly */}
        <div className="p-3.5 rounded-xl bg-[#080A0F] border border-[#252D39] space-y-2.5">
          <p className="font-semibold text-[#E8EDF5]">Clone Public HTTPS GitHub Repository</p>
          <div className="flex gap-2">
            <input
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repository"
              className="flex-1 h-9 px-3 rounded-lg bg-[#11151D] border border-[#252D39]"
            />
            <input
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="Branch"
              className="w-24 h-9 px-2.5 rounded-lg bg-[#11151D] border border-[#252D39]"
            />
            <button
              type="button"
              disabled={busy || !repoUrl.trim()}
              onClick={() => void clone(repoUrl, branch)}
              className="h-9 px-3.5 rounded-lg bg-[#245BFF] text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Cloning…' : 'Clone'}
            </button>
          </div>
        </div>

        {/* Connect GitHub OAuth / PAT for private repos & push */}
        <div className="p-3.5 rounded-xl bg-[#080A0F] border border-[#252D39] space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="font-semibold">Authorized GitHub Account {ghStatus?.connected ? `(@${ghStatus.username})` : ''}</p>
            {ghStatus?.connected && (
              <button
                type="button"
                onClick={() => void codepartnerApi.disconnectGithub().then(load)}
                className="text-[#EF4444] hover:underline cursor-pointer"
              >
                Disconnect
              </button>
            )}
          </div>
          {!ghStatus?.connected ? (
            <div className="space-y-2">
              {ghStatus?.oauthConfigured ? (
                <button
                  type="button"
                  onClick={() => {
                    window.location.href = '/api/v1/auth/github/start?redirect=/agents/codepartner';
                  }}
                  className="h-9 px-4 rounded-lg bg-[#E8EDF5] text-[#080A0F] font-semibold cursor-pointer"
                >
                  Connect via GitHub OAuth
                </button>
              ) : (
                <p className="text-[11px] text-[#8490A3]">GitHub OAuth app env (`GITHUB_OAUTH_CLIENT_ID`) is not set on server. You can connect a personal access token (encrypted server-side):</p>
              )}
              <div className="flex gap-2">
                <input
                  type="password"
                  value={patToken}
                  onChange={(e) => setPatToken(e.target.value)}
                  placeholder="ghp_... (stored encrypted on server)"
                  className="flex-1 h-9 px-3 rounded-lg bg-[#11151D] border border-[#252D39]"
                />
                <button
                  type="button"
                  disabled={!patToken.trim()}
                  onClick={() => void codepartnerApi.connectGithubToken(patToken.trim()).then(() => { setPatToken(''); return load(); }).catch((e) => setError((e as Error).message))}
                  className="h-9 px-3.5 rounded-lg bg-[#171E29] border border-[#252D39] hover:border-[#245BFF] cursor-pointer"
                >
                  Connect Token
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {repos.map((r) => (
                <div key={r.id} className="flex items-center justify-between p-2 rounded-lg bg-[#11151D] border border-[#252D39]">
                  <span className="truncate">
                    {r.full_name} {r.private && <Lock className="inline w-3 h-3 text-[#8490A3] ml-1" />}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void clone(r.clone_url, r.default_branch)}
                    className="h-7 px-2.5 rounded bg-[#245BFF] text-white cursor-pointer"
                  >
                    Import
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {error && <p className="text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg p-2.5">{error}</p>}
      </div>
    </div>
  );
};

export const DiffReviewModal: React.FC<{
  open: boolean;
  projectId: string;
  checkpointId: string;
  checkpointLabel: string;
  onClose: () => void;
  onChanged: () => Promise<void>;
}> = ({ open, projectId, checkpointId, checkpointLabel, onClose, onChanged }) => {
  const [diffData, setDiffData] = useState<{
    files: { path: string; status: string; lines_added: number; lines_removed: number; unified_diff: string; before_preview: string; after_preview: string }[];
    total_changed: number;
    lines_added: number;
    lines_removed: number;
  } | null>(null);
  const [selectedPath, setSelectedPath] = useState('');
  const [viewMode, setViewMode] = useState<'unified' | 'side'>('unified');
  const [busy, setBusy] = useState(false);

  const loadDiff = async () => {
    const res = await codepartnerApi.getCheckpointDiff(projectId, checkpointId);
    setDiffData(res);
    if (res.files[0] && !selectedPath) setSelectedPath(res.files[0].path);
  };

  useEffect(() => {
    if (open && checkpointId) void loadDiff();
  }, [open, checkpointId]);

  if (!open) return null;
  const activeFile = diffData?.files.find((f) => f.path === selectedPath) || diffData?.files[0];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Change Review and Checkpoints">
      <div className="w-full max-w-5xl h-[82vh] flex flex-col rounded-2xl bg-[#11151D] border border-[#252D39] text-xs text-[#E8EDF5] overflow-hidden">
        <div className="px-5 py-3 border-b border-[#252D39] flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Checkpoint Review: {checkpointLabel}</h3>
            <p className="text-[11px] font-mono text-[#8490A3]">
              {diffData ? `${diffData.total_changed} file(s) changed · +${diffData.lines_added} / -${diffData.lines_removed}` : 'Computing diff…'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setViewMode(viewMode === 'unified' ? 'side' : 'unified')} className="h-8 px-2.5 rounded-lg bg-[#171E29] border border-[#252D39] cursor-pointer">
              {viewMode === 'unified' ? 'Side-by-Side' : 'Unified Diff'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await codepartnerApi.restoreCheckpoint(projectId, checkpointId);
                await onChanged();
                setBusy(false);
                onClose();
              }}
              className="h-8 px-3 rounded-lg bg-[#EF4444]/90 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Restore All
            </button>
            <button type="button" onClick={onClose} className="h-8 px-3 rounded-lg bg-[#22C55E] text-[#080A0F] font-semibold inline-flex items-center gap-1 cursor-pointer">
              <Check className="w-3.5 h-3.5" /> Keep Changes
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex">
          <div className="w-60 border-r border-[#252D39] bg-[#080A0F] p-2 overflow-y-auto space-y-1">
            {(diffData?.files || []).map((f) => (
              <div
                key={f.path}
                className={`p-2 rounded-lg border cursor-pointer ${f.path === activeFile?.path ? 'bg-[#171E29] border-[#245BFF]' : 'border-transparent hover:bg-[#171E29]/60'}`}
                onClick={() => setSelectedPath(f.path)}
              >
                <p className="font-mono truncate">{f.path}</p>
                <div className="flex items-center justify-between text-[10px] mt-1">
                  <span className={f.status === 'added' ? 'text-[#22C55E]' : f.status === 'deleted' ? 'text-[#EF4444]' : 'text-[#245BFF]'}>
                    {f.status} (+{f.lines_added}/-{f.lines_removed})
                  </span>
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await codepartnerApi.revertFile(projectId, checkpointId, f.path);
                      await loadDiff();
                      await onChanged();
                    }}
                    className="text-[#EF4444] hover:underline"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
            {diffData && diffData.files.length === 0 && (
              <p className="text-[#8490A3] p-3 text-center">Workspace matches checkpoint cleanly.</p>
            )}
          </div>
          <div className="flex-1 overflow-auto p-3 bg-[#080A0F] font-mono text-[11px]">
            {activeFile ? (
              viewMode === 'unified' ? (
                <pre className="whitespace-pre-wrap leading-5">{activeFile.unified_diff || '(binary or unchanged)'}</pre>
              ) : (
                <div className="grid grid-cols-2 gap-3 h-full">
                  <div className="p-2.5 rounded-lg bg-[#11151D] border border-[#252D39] overflow-auto">
                    <p className="text-[10px] text-[#EF4444] mb-1">BEFORE (Checkpoint)</p>
                    <pre className="whitespace-pre-wrap">{activeFile.before_preview}</pre>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#11151D] border border-[#252D39] overflow-auto">
                    <p className="text-[10px] text-[#22C55E] mb-1">AFTER (Current)</p>
                    <pre className="whitespace-pre-wrap">{activeFile.after_preview}</pre>
                  </div>
                </div>
              )
            ) : (
              <p className="text-[#8490A3]">Select a file to inspect differences.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const CodePartnerSettingsModal: React.FC<{
  open: boolean;
  status: CodePartnerStatusPayload;
  projectId: string;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}> = ({ open, status, projectId, onClose, onRefresh }) => {
  const [provider, setProvider] = useState('openai');
  const [secretKey, setSecretKey] = useState('');
  const [deployUrl, setDeployUrl] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="CODEPARTNER Settings and Providers">
      <div className="w-full max-w-2xl rounded-2xl bg-[#11151D] border border-[#252D39] p-5 space-y-4 max-h-[88vh] overflow-y-auto text-xs text-[#E8EDF5]">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">CODEPARTNER Settings, Providers & Quotas</h3>
          <button type="button" onClick={onClose} className="text-[#8490A3] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        {/* Usage & Quotas */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="p-3 rounded-xl bg-[#080A0F] border border-[#252D39]">
            <p className="text-[10px] text-[#8490A3]">DAILY REQUESTS</p>
            <p className="text-sm font-mono font-semibold">{status.usage.daily_requests} / {status.usage.daily_requests_limit}</p>
          </div>
          <div className="p-3 rounded-xl bg-[#080A0F] border border-[#252D39]">
            <p className="text-[10px] text-[#8490A3]">MONTHLY TOKENS</p>
            <p className="text-sm font-mono font-semibold">{status.usage.monthly_tokens.toLocaleString()}</p>
          </div>
          <div className="p-3 rounded-xl bg-[#080A0F] border border-[#252D39]">
            <p className="text-[10px] text-[#8490A3]">CREDITS LEFT</p>
            <p className="text-sm font-mono font-semibold text-[#B8FF36]">${status.usage.credits_remaining_usd.toFixed(2)}</p>
          </div>
          <div className="p-3 rounded-xl bg-[#080A0F] border border-[#252D39]">
            <p className="text-[10px] text-[#8490A3]">ENGINE / SANDBOX</p>
            <p className="text-[11px] font-mono">{status.opencode.connected ? 'opencode serve' : 'OpenCode compat'}</p>
          </div>
        </div>

        {/* Workspace Permission Policy */}
        <div className="p-3.5 rounded-xl bg-[#080A0F] border border-[#252D39] space-y-2">
          <label className="font-semibold flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-[#245BFF]" /> Permission Enforcement Policy
          </label>
          <select
            value={status.preferences.permission_policy}
            onChange={(e) => void codepartnerApi.patchPreferences({ permission_policy: e.target.value as any }).then(onRefresh)}
            className="w-full h-9 px-3 rounded-lg bg-[#11151D] border border-[#252D39]"
          >
            <option value="ask_sensitive">Ask before sensitive ops (delete, git push, deploy) — Recommended</option>
            <option value="allow_workspace">Allow routine ops inside isolated workspace</option>
            <option value="read_only">Read-Only (require approval for all mutations)</option>
            <option value="ask_all">Ask approval before every shell command</option>
          </select>
        </div>

        {/* Encrypted User Provider Keys (BYOK) */}
        <div className="p-3.5 rounded-xl bg-[#080A0F] border border-[#252D39] space-y-2.5">
          <p className="font-semibold flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5 text-[#B8FF36]" /> Connect Own AI Provider or Deploy Token (Encrypted Server-Side)</p>
          <div className="flex flex-wrap gap-2">
            <select value={provider} onChange={(e) => setProvider(e.target.value)} className="h-9 px-2.5 rounded-lg bg-[#11151D] border border-[#252D39]">
              <option value="gemini">Google Gemini API Key</option>
              <option value="openai">OpenAI API Key</option>
              <option value="anthropic">Anthropic API Key</option>
              <option value="openrouter">OpenRouter API Key</option>
              <option value="ollama">Local Ollama URL (http://127.0.0.1:11434)</option>
              <option value="vercel">Vercel Deploy Token</option>
              <option value="netlify">Netlify Deploy Token</option>
            </select>
            <input
              type="password"
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
              placeholder="Paste API key or URL..."
              className="flex-1 min-w-[180px] h-9 px-3 rounded-lg bg-[#11151D] border border-[#252D39]"
            />
            <button
              type="button"
              onClick={async () => {
                setErr('');
                setMsg('');
                try {
                  await codepartnerApi.upsertProviderKey(provider, secretKey.trim());
                  setSecretKey('');
                  setMsg(`Saved encrypted ${provider} credential.`);
                  await onRefresh();
                } catch (e) {
                  setErr((e as Error).message);
                }
              }}
              className="h-9 px-3.5 rounded-lg bg-[#245BFF] text-white font-semibold cursor-pointer"
            >
              Save
            </button>
          </div>
          {status.provider_keys.length > 0 && (
            <div className="space-y-1 pt-1">
              {status.provider_keys.map((k) => (
                <div key={k.id} className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#11151D] border border-[#252D39] font-mono">
                  <span>{k.provider}: {k.key_hint}</span>
                  <button type="button" onClick={() => void codepartnerApi.deleteProviderKey(k.provider).then(onRefresh)} className="text-[#EF4444] cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Real Project Deploy Action */}
        {projectId && (
          <div className="p-3.5 rounded-xl bg-[#080A0F] border border-[#252D39] space-y-2">
            <p className="font-semibold flex items-center gap-1.5"><UploadCloud className="w-3.5 h-3.5 text-[#22C55E]" /> Deploy Active Project</p>
            <div className="flex gap-2">
              {(['vercel', 'netlify'] as const).map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={async () => {
                    setErr('');
                    setMsg('');
                    try {
                      const res = await codepartnerApi.deployProject(projectId, prov, true);
                      setDeployUrl(res.url || '');
                      setMsg(`Deployment ${res.status || 'started'} on ${prov}.`);
                    } catch (e) {
                      setErr((e as Error).message);
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-[#171E29] border border-[#252D39] hover:border-[#245BFF] capitalize cursor-pointer"
                >
                  Deploy to {prov}
                </button>
              ))}
              {deployUrl && (
                <a href={deployUrl} target="_blank" rel="noreferrer" className="h-8 px-3 rounded-lg bg-[#22C55E]/15 text-[#22C55E] inline-flex items-center gap-1">
                  Open Deployment <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        )}

        {msg && <p className="text-[#22C55E]">{msg}</p>}
        {err && <p className="text-[#EF4444]">{err}</p>}
      </div>
    </div>
  );
};

export const OpenFolderModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onOpened: (proj: CodePartnerProject) => void;
}> = ({ open, onClose, onOpened }) => {
  const [tab, setTab] = useState<'local' | 'upload'>('local');
  const [currentPath, setCurrentPath] = useState('');
  const [parentPath, setParentPath] = useState('');
  const [dirs, setDirs] = useState<{ name: string; path: string }[]>([]);
  const [manualPath, setManualPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const browse = async (target = '') => {
    setBusy(true);
    setErr('');
    try {
      const res = await codepartnerApi.browseLocal(target);
      setCurrentPath(res.current);
      setParentPath(res.parent);
      setDirs(res.dirs);
      if (res.current) setManualPath(res.current);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (open && tab === 'local') {
      void browse('');
    }
  }, [open, tab]);

  if (!open) return null;

  const handleOpenLocal = async (pathToOpen: string) => {
    if (!pathToOpen.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const proj = await codepartnerApi.openLocalFolder(pathToOpen.trim());
      onOpened(proj);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadFolder = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setBusy(true);
    setErr('');
    try {
      const arr = Array.from(fileList);
      const firstRel = (arr[0] as any).webkitRelativePath || arr[0].name;
      const folderName = firstRel.includes('/') ? firstRel.split('/')[0] : 'uploaded-folder';
      const batch: { path: string; content: string }[] = [];
      let totalBytes = 0;
      for (const f of arr.slice(0, 220)) {
        const rel = String((f as any).webkitRelativePath || f.name);
        const stripped = rel.includes('/') ? rel.slice(rel.indexOf('/') + 1) : rel;
        if (!stripped || /(^|\/)(node_modules|\.git|__pycache__|\.venv|dist)\//.test(stripped) || f.size > 450_000 || totalBytes + f.size > 1_500_000) {
          continue;
        }
        try {
          batch.push({ path: stripped, content: await f.text() });
          totalBytes += f.size;
        } catch {
          // skip binary
        }
      }
      if (batch.length === 0) {
        setErr('No readable source files found in selected folder.');
        setBusy(false);
        return;
      }
      const proj = await codepartnerApi.createProject({ name: folderName, language: 'general', template: 'empty' });
      await codepartnerApi.uploadBatchFiles(proj.id, batch);
      onOpened(proj);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleNativeFolder = async () => {
    const picker = (window as any).showDirectoryPicker as (() => Promise<any>) | undefined;
    if (!picker) {
      setTab('upload');
      setErr('Native folder access is not supported in this browser. Use Choose Folder instead.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const root = await picker();
      const batch: { path: string; content: string }[] = [];
      let totalBytes = 0;
      const walk = async (dir: any, prefix = ''): Promise<void> => {
        for await (const [name, entry] of dir.entries()) {
          if (name === 'node_modules' || name === '.git' || name === 'dist' || name === '.venv' || name === '__pycache__' || name.startsWith('.env')) continue;
          const relative = prefix ? `${prefix}/${name}` : name;
          if (entry.kind === 'directory') await walk(entry, relative);
          else if (batch.length < 220) {
            const file = await entry.getFile();
            if (file.size <= 450_000 && totalBytes + file.size <= 1_500_000) {
              batch.push({ path: relative, content: await file.text() });
              totalBytes += file.size;
            }
          }
        }
      };
      await walk(root);
      // An empty folder is a valid starting point. Create a managed project
      // instead of rejecting it, so the first Agent prompt can generate the
      // complete application into a real workspace.
      const proj = await codepartnerApi.createProject({ name: String(root.name || 'local-project'), language: 'general', template: 'empty' });
      if (batch.length) await codepartnerApi.uploadBatchFiles(proj.id, batch);
      onOpened(proj);
      onClose();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Open Folder">
      <div className="w-full max-w-xl rounded-2xl bg-[#0D1117] border border-[#1E2530] p-5 space-y-4 text-xs text-[#E6EDF3]">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-[#58A6FF]" /> Open Project Folder
          </h3>
          <button type="button" onClick={onClose} className="text-[#8B949E] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="inline-flex rounded-lg bg-[#090C10] border border-[#1E2530] p-0.5">
          <button
            type="button"
            onClick={() => setTab('local')}
            className={`px-3 py-1 rounded-md cursor-pointer ${tab === 'local' ? 'bg-[#1F6FEB] text-white' : 'text-[#8B949E]'}`}
          >
            Browse Local Disk
          </button>
          <button
            type="button"
            onClick={() => setTab('upload')}
            className={`px-3 py-1 rounded-md cursor-pointer ${tab === 'upload' ? 'bg-[#1F6FEB] text-white' : 'text-[#8B949E]'}`}
          >
            Upload Folder from Device
          </button>
        </div>

        {tab === 'local' ? (
          <div className="space-y-3">
            <button type="button" onClick={() => void handleNativeFolder()} disabled={busy} className="w-full h-9 rounded-lg bg-[#1F6FEB] hover:bg-[#1E4FE0] text-white font-medium cursor-pointer disabled:opacity-50">
              Choose a folder from this device…
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleOpenLocal(manualPath);
              }}
              className="flex gap-2"
            >
              <input
                value={manualPath}
                onChange={(e) => setManualPath(e.target.value)}
                placeholder="Paste folder path (e.g. D:\my-project)…"
                className="flex-1 h-9 px-3 rounded-lg bg-[#090C10] border border-[#1E2530] font-mono text-xs text-[#E6EDF3] focus:outline-none focus:border-[#58A6FF]"
              />
              <button
                type="submit"
                disabled={busy || !manualPath.trim()}
                className="h-9 px-4 rounded-lg bg-[#238636] hover:bg-[#2EA043] text-white font-medium cursor-pointer disabled:opacity-50"
              >
                Open Folder
              </button>
            </form>

            <div className="flex items-center justify-between text-[11px] font-mono text-[#8B949E] px-1">
              <span className="truncate">{currentPath || 'Select a Drive or Folder'}</span>
              {currentPath && (
                <button
                  type="button"
                  onClick={() => void browse(parentPath)}
                  className="inline-flex items-center gap-1 text-[#58A6FF] hover:underline shrink-0 cursor-pointer"
                >
                  <ArrowUp className="w-3 h-3" /> Up
                </button>
              )}
            </div>

            <div className="max-h-60 overflow-y-auto rounded-lg border border-[#1E2530] bg-[#090C10] divide-y divide-[#1E2530]/60">
              {dirs.length === 0 ? (
                <p className="p-3 text-[#8B949E]">No subdirectories found.</p>
              ) : (
                dirs.map((d) => (
                  <div key={d.path} className="flex items-center justify-between px-3 py-2 hover:bg-[#161B22]">
                    <button
                      type="button"
                      onClick={() => void browse(d.path)}
                      className="flex-1 flex items-center gap-2 text-left text-[#E6EDF3] cursor-pointer"
                    >
                      <Folder className="w-3.5 h-3.5 text-[#58A6FF]" />
                      <span className="truncate">{d.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenLocal(d.path)}
                      className="px-2 py-0.5 rounded bg-[#161B22] border border-[#1E2530] hover:border-[#58A6FF] text-[11px] text-[#58A6FF] cursor-pointer"
                    >
                      Open
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="p-6 rounded-xl border border-dashed border-[#1E2530] bg-[#090C10] text-center space-y-3">
            <UploadCloud className="w-8 h-8 mx-auto text-[#58A6FF]" />
            <p className="text-[#8B949E]">Select any folder from your computer to import all source files into CODEPARTNER.</p>
            <label className="inline-flex h-9 px-4 rounded-lg bg-[#1F6FEB] hover:bg-[#1E4FE0] text-white font-medium items-center gap-2 cursor-pointer">
              Choose Folder…
              <input
                type="file"
                {...({ webkitdirectory: '', directory: '' } as any)}
                multiple
                className="hidden"
                onChange={(e) => void handleUploadFolder(e.target.files)}
              />
            </label>
            <button type="button" onClick={() => void handleNativeFolder()} disabled={busy} className="ml-2 h-9 px-4 rounded-lg border border-[#58A6FF]/50 text-[#58A6FF] font-medium cursor-pointer disabled:opacity-50">
              Native Folder Picker
            </button>
          </div>
        )}

        {err && <p className="text-[#F85149]">{err}</p>}
      </div>
    </div>
  );
};
