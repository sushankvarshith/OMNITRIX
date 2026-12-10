import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Code2,
  Expand,
  FolderOpen,
  Home,
  Maximize2,
  Minimize2,
  Power,
  RefreshCw,
  Settings,
  Shrink,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../auth/AuthGate';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import { useAgentLifecycle } from '../store/AgentLifecycle';
import {
  codepartnerApi,
  type CodePartnerApproval,
  type CodePartnerMessage,
  type CodePartnerMode,
  type CodePartnerProject,
  type CodePartnerSession,
  type CodePartnerStatusPayload,
  type CodePartnerToolEvent,
} from '../services/codepartnerApi';
import { CodePartnerLanding } from '../components/codepartner/CodePartnerLanding';
import type { WorkspacePreset } from '../components/codepartner/CodePartnerIDE';
const QuickCodingWorkspace = React.lazy(() =>
  import('../components/codepartner/QuickCodingWorkspace').then((m) => ({ default: m.QuickCodingWorkspace }))
);
const CodePartnerIDE = React.lazy(() =>
  import('../components/codepartner/CodePartnerIDE').then((m) => ({ default: m.CodePartnerIDE }))
);
import {
  CodePartnerSettingsModal,
  DiffReviewModal,
  GithubImportModal,
  OpenFolderModal,
} from '../components/codepartner/CodePartnerModals';

export const CodePartnerWorkspacePage: React.FC = () => {
  const { user } = useAuth();
  const { navigate } = useOmnitrixOS();
  const { agents, activateBuiltin, setStatus: setAgentLifecycleStatus } = useAgentLifecycle();

  const [status, setStatus] = useState<CodePartnerStatusPayload | null>(null);
  const [view, setView] = useState<'landing' | 'quick' | 'ide'>(() => {
    const saved = localStorage.getItem('cp_view_v1');
    return saved === 'quick' || saved === 'ide' ? saved : 'landing';
  });
  const [preset, setPreset] = useState<WorkspacePreset>(() => {
    const saved = localStorage.getItem('cp_preset_v1');
    return saved === 'focus' || saved === 'build' || saved === 'preview' || saved === 'developer' ? saved : 'developer';
  });
  const [immersive, setImmersive] = useState<boolean>(() => localStorage.getItem('cp_immersive_v1') === 'true');
  const [nativeFullscreen, setNativeFullscreen] = useState(false);

  const [activeProject, setActiveProject] = useState<CodePartnerProject | null>(null);
  const [activeSession, setActiveSession] = useState<CodePartnerSession | null>(null);
  const [messages, setMessages] = useState<CodePartnerMessage[]>([]);
  const [toolEvents, setToolEvents] = useState<CodePartnerToolEvent[]>([]);
  const [approvals, setApprovals] = useState<CodePartnerApproval[]>([]);
  const [agentState, setAgentState] = useState('idle');
  const [streamingText, setStreamingText] = useState('');
  const [liveChangedFiles, setLiveChangedFiles] = useState<{ path: string; ts: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [githubModalOpen, setGithubModalOpen] = useState(false);
  const [openFolderModalOpen, setOpenFolderModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diffModal, setDiffModal] = useState<{ open: boolean; checkpointId: string; label: string }>({
    open: false,
    checkpointId: '',
    label: '',
  });

  const changeView = (next: 'landing' | 'quick' | 'ide') => {
    setView(next);
    localStorage.setItem('cp_view_v1', next);
  };

  const changePreset = (next: WorkspacePreset) => {
    setPreset(next);
    localStorage.setItem('cp_preset_v1', next);
  };

  const toggleImmersive = useCallback(() => {
    setImmersive((prev) => {
      const next = !prev;
      localStorage.setItem('cp_immersive_v1', String(next));
      return next;
    });
  }, []);

  const toggleNativeFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
        setImmersive(true);
        localStorage.setItem('cp_immersive_v1', 'true');
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Graceful fallback when browser blocks Fullscreen API
      toggleImmersive();
    }
  }, [toggleImmersive]);

  const goBack = useCallback(() => {
    const previousPath = window.history.state?.omnitrixPreviousPath;
    if (typeof previousPath === 'string' && previousPath.startsWith('/')) window.history.back();
    else navigate('/');
  }, [navigate]);

  useEffect(() => {
    const onFs = () => setNativeFullscreen(Boolean(document.fullscreenElement));
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void toggleNativeFullscreen();
      } else if (e.key === 'Escape' && immersive && !document.fullscreenElement) {
        setImmersive(false);
        localStorage.setItem('cp_immersive_v1', 'false');
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('keydown', onKey);
    };
  }, [immersive, toggleNativeFullscreen]);

  const refreshStatus = useCallback(async () => {
    await codepartnerApi.ensureRunning();
    const st = await codepartnerApi.getStatus();
    setStatus(st);
    return st;
  }, []);

  const loadSession = useCallback(async (sessionId: string) => {
    const detail = await codepartnerApi.getSessionDetail(sessionId);
    setActiveSession(detail.session);
    setMessages(detail.messages);
    setToolEvents(detail.tool_events);
    setApprovals(detail.approvals);
    setStreamingText('');
  }, []);

  useEffect(() => {
    let mounted = true;
    void activateBuiltin('codepartner').catch(() => undefined);
    (async () => {
      try {
        const st = await refreshStatus();
        if (!mounted) return;
        if (st.preferences.last_project_id) {
          const p = st.projects.find((x) => x.id === st.preferences.last_project_id);
          if (p) setActiveProject(p);
        }
        if (st.preferences.last_session_id) {
          await loadSession(st.preferences.last_session_id).catch(() => undefined);
        }
      } catch (e) {
        if (mounted) setError((e as Error).message);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshStatus, loadSession]);

  // Live SSE subscription for active session (deltas, tool cards, file updates)
  useEffect(() => {
    if (!activeSession?.id) return;
    const unsub = codepartnerApi.subscribeSessionEvents(activeSession.id, (ev) => {
      if (ev.type === 'state' && ev.data?.state) {
        setAgentState(ev.data.state);
      } else if (ev.type === 'message_delta' && ev.data?.delta) {
        setStreamingText((prev) => prev + String(ev.data.delta));
      } else if (ev.type === 'message' && ev.data?.id) {
        setStreamingText('');
        setMessages((prev) => (prev.some((m) => m.id === ev.data.id) ? prev : [...prev, ev.data]));
      } else if (ev.type === 'tool_event' && ev.data?.id) {
        setToolEvents((prev) => {
          const idx = prev.findIndex((t) => t.id === ev.data.id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = { ...copy[idx], ...ev.data };
            return copy;
          }
          return [...prev, ev.data];
        });
      } else if (ev.type === 'file_changed') {
        setLiveChangedFiles((prev) => [...prev.slice(-15), { path: String(ev.data?.path || ''), ts: Date.now() }]);
      } else if (ev.type === 'approval_required' && ev.data?.id) {
        setApprovals((prev) => (prev.some((a) => a.id === ev.data.id) ? prev : [ev.data, ...prev]));
      }
    });
    return unsub;
  }, [activeSession?.id]);

  const handleToggleActivate = async () => {
    if (!status) return;
    const builtin = agents.find((a) => a.builtinKey === 'codepartner');
    if (status.preferences.activated) {
      await codepartnerApi.deactivate();
      if (builtin) await setAgentLifecycleStatus(builtin, false).catch(() => undefined);
    } else {
      await codepartnerApi.activate();
      await activateBuiltin('codepartner').catch(() => undefined);
    }
    await refreshStatus();
  };

  const openProjectIde = async (projectId: string, sessionId?: string, knownProj?: CodePartnerProject, freshStatus?: CodePartnerStatusPayload) => {
    const st = freshStatus || status || (await refreshStatus());
    let proj = knownProj || st.projects.find((p) => p.id === projectId);
    if (!proj) {
      const latest = await refreshStatus();
      proj = latest.projects.find((p) => p.id === projectId);
      if (!proj) return;
    }
    setActiveProject(proj);
    if (sessionId) {
      await loadSession(sessionId);
    } else {
      const existing = st.sessions.find((s) => s.project_id === projectId && s.workspace_kind === 'ide');
      if (existing) {
        await loadSession(existing.id);
      } else {
        const ses = await codepartnerApi.createSession({
          project_id: projectId,
          title: `${proj.name} Workspace`,
          mode: st.preferences.default_mode,
          model_id: st.preferences.default_model,
          workspace_kind: 'ide',
        });
        await loadSession(ses.id);
      }
    }
    changeView('ide');
    await refreshStatus();
  };

  const openQuickWorkspace = async (sessionId?: string) => {
    const st = status || (await refreshStatus());
    if (sessionId) {
      await loadSession(sessionId);
    } else {
      const ses = await codepartnerApi.createSession({
        title: 'Quick Coding Session',
        mode: 'ask',
        model_id: st.preferences.default_model,
        workspace_kind: 'quick',
      });
      await loadSession(ses.id);
    }
    changeView('quick');
    await refreshStatus();
  };

  const createAndOpenProject = async (opts: { name: string; language: string; template: string }) => {
    setBusy(true);
    setError('');
    try {
      const proj = await codepartnerApi.createProject(opts);
      const st = await refreshStatus();
      await openProjectIde(proj.id, undefined, proj, st);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLandingSubmit = async (opts: {
    text: string;
    mode: CodePartnerMode;
    modelId: string;
    projectId?: string;
    attachments?: any[];
  }) => {
    setBusy(true);
    setError('');
    setStreamingText('');
    try {
      let targetProjectId = opts.projectId || '';
      if (!targetProjectId && opts.mode === 'agent') {
        const slug = opts.text
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .split('-')
          .slice(0, 3)
          .join('-') || 'workspace';
        const proj = await codepartnerApi.createProject({
          name: `${slug}-${Date.now().toString().slice(-4)}`,
          language: 'general',
          template: 'empty',
        });
        targetProjectId = proj.id;
        setActiveProject(proj);
      }

      const ses = await codepartnerApi.createSession({
        project_id: targetProjectId,
        title: opts.text.slice(0, 64),
        mode: opts.mode,
        model_id: opts.modelId,
        workspace_kind: targetProjectId ? 'ide' : 'quick',
      });
      setActiveSession(ses);
      setMessages([]);
      setToolEvents([]);
      setApprovals([]);

      if (targetProjectId) {
        const st = await refreshStatus();
        const proj = st.projects.find((p) => p.id === targetProjectId);
        if (proj) setActiveProject(proj);
        changePreset(opts.mode === 'agent' ? 'developer' : 'focus');
        changeView('ide');
      } else {
        changeView('quick');
      }

      // Allow EventSource to attach before starting the prompt turn
      await new Promise((r) => setTimeout(r, 120));

      await codepartnerApi.submitPrompt(ses.id, {
        text: opts.text,
        mode: opts.mode,
        model_id: opts.modelId,
        attachments: opts.attachments || [],
      });
      await loadSession(ses.id);
      setLiveChangedFiles((p) => [...p.slice(-10), { path: '', ts: Date.now() }]);
      await refreshStatus();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setStreamingText('');
    }
  };

  const handleWorkspacePrompt = async (opts: {
    text: string;
    mode: CodePartnerMode;
    modelId: string;
    learningHints?: boolean;
    attachments?: any[];
  }) => {
    if (!status) return;
    setBusy(true);
    setError('');
    setStreamingText('');
    try {
      let sid = activeSession?.id;
      if (!sid) {
        const ses = await codepartnerApi.createSession({
          project_id: view === 'ide' && activeProject ? activeProject.id : '',
          title: opts.text.slice(0, 64),
          mode: opts.mode,
          model_id: opts.modelId,
          workspace_kind: view === 'ide' ? 'ide' : 'quick',
        });
        sid = ses.id;
        setActiveSession(ses);
        await new Promise((r) => setTimeout(r, 120));
      }
      await codepartnerApi.submitPrompt(sid, {
        text: opts.text,
        mode: opts.mode,
        model_id: opts.modelId,
        learning_hints: opts.learningHints,
        attachments: opts.attachments || [],
      });
      await loadSession(sid);
      setLiveChangedFiles((p) => [...p.slice(-10), { path: '', ts: Date.now() }]);
      await refreshStatus();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setStreamingText('');
    }
  };

  const handleStopPrompt = async () => {
    if (!activeSession?.id) return;
    await codepartnerApi.cancelSession(activeSession.id).catch(() => undefined);
    setBusy(false);
    setAgentState('cancelled');
  };

  if (!status) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center bg-[#080A0F] text-[#E8EDF5] gap-3 p-6">
        <div className="w-8 h-8 rounded-full border-2 border-[#245BFF] border-t-[#B8FF36] animate-spin" />
        <p className="text-xs font-mono text-[#8490A3]">Initializing CODEPARTNER Intelligence Engine…</p>
        {error && (
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs text-[#EF4444]">{error}</p>
            <button
              type="button"
              onClick={() => {
                setError('');
                void refreshStatus().catch((e) => setError((e as Error).message));
              }}
              className="h-8 px-3 rounded-lg bg-[#245BFF] text-white text-xs cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={
        immersive
          ? 'codepartner-workspace fixed inset-0 z-50 flex flex-col bg-[#080A0F] text-[#E8EDF5] overflow-hidden'
          : 'codepartner-workspace flex flex-col h-[calc(100vh-88px)] min-h-[640px] bg-[#080A0F] text-[#E8EDF5] rounded-xl border border-[#252D39] overflow-hidden'
      }
    >
      {/* Top Workspace Bar */}
      <header className="px-3 py-2 border-b border-[#252D39] bg-[#0D1016] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Go back"
            className="h-7 px-2.5 rounded-lg bg-[#11151D] hover:border-[#245BFF] border border-[#252D39] text-xs text-[#E8EDF5] inline-flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="hidden sm:inline-flex h-7 px-2.5 rounded-lg bg-[#11151D] hover:border-[#245BFF] border border-[#252D39] text-xs text-[#8490A3] items-center gap-1 cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" /> OMNITRIX Home
          </button>

          <button
            type="button"
            onClick={() => changeView('landing')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold tracking-tight text-[#E8EDF5] cursor-pointer"
          >
            <span className="w-6 h-6 rounded-md bg-[#171E29] border border-[#245BFF]/60 flex items-center justify-center text-[#B8FF36] font-mono text-[11px]">
              &lt;/&gt;
            </span>
            CODEPARTNER
          </button>

          <div className="inline-flex rounded-lg bg-[#11151D] border border-[#252D39] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => changeView('landing')}
              className={`px-2 py-0.5 rounded inline-flex items-center gap-1 cursor-pointer ${
                view === 'landing' ? 'bg-[#245BFF] text-white' : 'text-[#8490A3] hover:text-[#E8EDF5]'
              }`}
            >
              <Home className="w-3 h-3" /> Home
            </button>
            <button
              type="button"
              onClick={() => void openQuickWorkspace(activeSession?.workspace_kind === 'quick' ? activeSession.id : undefined)}
              className={`px-2 py-0.5 rounded inline-flex items-center gap-1 cursor-pointer ${
                view === 'quick' ? 'bg-[#245BFF] text-white' : 'text-[#8490A3] hover:text-[#E8EDF5]'
              }`}
            >
              <Sparkles className="w-3 h-3" /> Quick Coding
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeProject) changeView('ide');
                else if (status.projects[0]) void openProjectIde(status.projects[0].id);
                else void createAndOpenProject({ name: `workspace-${Date.now().toString().slice(-4)}`, language: 'general', template: 'empty' });
              }}
              className={`px-2 py-0.5 rounded inline-flex items-center gap-1 cursor-pointer ${
                view === 'ide' ? 'bg-[#245BFF] text-white' : 'text-[#8490A3] hover:text-[#E8EDF5]'
              }`}
            >
              <Code2 className="w-3 h-3" /> Pro IDE
            </button>
          </div>

          <button
            type="button"
            onClick={() => setOpenFolderModalOpen(true)}
            className="h-7 px-2.5 rounded-lg bg-[#11151D] hover:border-[#245BFF] border border-[#252D39] text-xs text-[#E8EDF5] inline-flex items-center gap-1 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#58A6FF]" /> Open Folder
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border font-mono ${
              status.readiness.any_model_available
                ? 'bg-[#22C55E]/10 border-[#22C55E]/30 text-[#22C55E]'
                : 'bg-[#EF4444]/10 border-[#EF4444]/30 text-[#EF4444]'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {status.opencode.connected ? 'OpenCode Live' : status.readiness.any_model_available ? 'Gemini Ready' : 'No Model Key'}
          </span>

          <button
            type="button"
            onClick={() => void handleToggleActivate()}
            className={`h-7 px-2.5 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer ${
              status.preferences.activated
                ? 'bg-[#B8FF36]/15 border-[#B8FF36]/50 text-[#B8FF36]'
                : 'bg-[#11151D] border-[#252D39] text-[#8490A3]'
            }`}
          >
            <Power className="w-3 h-3" />
            {status.preferences.activated ? 'Active' : 'Paused'}
          </button>

          <button
            type="button"
            title={immersive ? 'Exit immersive view' : 'Expand workspace'}
            onClick={toggleImmersive}
            className={`h-7 px-2 rounded-lg border inline-flex items-center gap-1 cursor-pointer ${
              immersive ? 'bg-[#245BFF]/20 border-[#245BFF] text-[#E8EDF5]' : 'bg-[#11151D] border-[#252D39] text-[#8490A3] hover:text-[#E8EDF5]'
            }`}
          >
            {immersive ? <Shrink className="w-3.5 h-3.5" /> : <Expand className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            title={nativeFullscreen ? 'Exit Full Screen (Esc)' : 'Enter Full Screen (Alt+F)'}
            onClick={() => void toggleNativeFullscreen()}
            className="h-7 px-2 rounded-lg bg-[#11151D] border border-[#252D39] hover:border-[#245BFF] text-[#E8EDF5] inline-flex items-center gap-1 cursor-pointer"
          >
            {nativeFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{nativeFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
          </button>

          <button
            type="button"
            title="Settings & Integrations"
            onClick={() => setSettingsOpen(true)}
            className="h-7 px-2 rounded-lg bg-[#11151D] border border-[#252D39] hover:border-[#245BFF] text-[#E8EDF5] inline-flex items-center cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <span className="hidden lg:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#171E29] border border-[#252D39] font-mono text-[#8490A3]">
            {user.isDemo ? 'Demo' : user.name}
          </span>
        </div>
      </header>

      {error && (
        <div className="px-4 py-2 bg-[#EF4444]/10 border-b border-[#EF4444]/30 text-xs text-[#EF4444] flex items-center justify-between gap-2 shrink-0">
          <span>{error}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setError('');
                void refreshStatus();
              }}
              className="inline-flex items-center gap-1 underline cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> Retry
            </button>
            <button type="button" onClick={() => setError('')} className="underline cursor-pointer">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {!status.preferences.activated ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
          <p className="text-sm font-semibold">CODEPARTNER is paused</p>
          <p className="text-xs text-[#8490A3] max-w-md">
            Saved projects, conversations, and files remain preserved. Activate CODEPARTNER to resume coding.
          </p>
          <button
            type="button"
            onClick={() => void handleToggleActivate()}
            className="h-9 px-4 rounded-xl bg-[#B8FF36] text-[#080A0F] font-semibold text-xs cursor-pointer"
          >
            Activate CODEPARTNER
          </button>
        </div>
      ) : view === 'landing' ? (
        <CodePartnerLanding
          status={status}
          busy={busy}
          onSubmitPrompt={handleLandingSubmit}
          onCreateProject={createAndOpenProject}
          onOpenProjectIde={(pid) => void openProjectIde(pid)}
          onOpenQuickWorkspace={(sid) => void openQuickWorkspace(sid)}
          onOpenFolder={() => setOpenFolderModalOpen(true)}
          onOpenGithubImport={() => setGithubModalOpen(true)}
          onDeleteProject={async (pid) => {
            await codepartnerApi.deleteProject(pid);
            if (activeProject?.id === pid) setActiveProject(null);
            await refreshStatus();
          }}
          onStop={() => void handleStopPrompt()}
        />
      ) : view === 'quick' ? (
        <React.Suspense fallback={<div className="flex-1 flex items-center justify-center text-xs font-mono text-[#8490A3]">Loading Quick Coding Sandbox…</div>}>
        <QuickCodingWorkspace
          status={status}
          session={activeSession}
          messages={messages}
          agentState={agentState}
          busy={busy}
          onSendPrompt={async (opts) => await handleWorkspacePrompt(opts)}
          onCancel={() => void handleStopPrompt()}
          onSelectSession={(sid) => void loadSession(sid)}
          onNewSession={async (m) => {
            const ses = await codepartnerApi.createSession({
              title: 'Quick Coding Session',
              mode: m || 'ask',
              model_id: status.preferences.default_model,
              workspace_kind: 'quick',
            });
            await loadSession(ses.id);
            await refreshStatus();
            return ses;
          }}
          onTransitionToIde={async (code, lang) => {
            const ext =
              {
                python: 'py',
                javascript: 'js',
                typescript: 'ts',
                java: 'java',
                sql: 'sql',
                html: 'html',
                c: 'c',
                cpp: 'cpp',
              }[lang] || 'txt';
            const fname = lang === 'java' ? 'Main.java' : lang === 'html' ? 'index.html' : `main.${ext}`;
            const proj = await codepartnerApi.createProject({
              name: `quick-${lang}-${Date.now().toString().slice(-4)}`,
              language: lang,
              template: 'custom',
              initial_files: { [fname]: code },
            });
            await refreshStatus();
            await openProjectIde(proj.id);
          }}
        />
        </React.Suspense>
      ) : activeProject ? (
        <React.Suspense fallback={<div className="flex-1 flex items-center justify-center text-xs font-mono text-[#8490A3]">Loading IDE & Monaco Editor…</div>}>
        <CodePartnerIDE
          project={activeProject}
          status={status}
          session={activeSession}
          messages={messages}
          toolEvents={toolEvents}
          approvals={approvals}
          agentState={agentState}
          streamingText={streamingText}
          liveChangedFiles={liveChangedFiles}
          busy={busy}
          preset={preset}
          onPresetChange={changePreset}
          onSendPrompt={handleWorkspacePrompt}
          onStopPrompt={() => void handleStopPrompt()}
          onResolveApproval={async (id, ok) => {
            await codepartnerApi.resolveApproval(id, ok);
            if (activeSession?.id) await loadSession(activeSession.id);
          }}
          onOpenDiffModal={(checkpointId, label) => setDiffModal({ open: true, checkpointId, label })}
          onOpenFolder={() => setOpenFolderModalOpen(true)}
          onRefreshStatus={async () => {
            await refreshStatus();
          }}
        />
        </React.Suspense>
      ) : null}

      <GithubImportModal
        open={githubModalOpen}
        onClose={() => setGithubModalOpen(false)}
        onImported={async (proj) => {
          await refreshStatus();
          await openProjectIde(proj.id, undefined, proj);
        }}
      />
      <OpenFolderModal
        open={openFolderModalOpen}
        onClose={() => setOpenFolderModalOpen(false)}
        onOpened={async (proj) => {
          const st = await refreshStatus();
          await openProjectIde(proj.id, undefined, proj, st);
        }}
      />
      <CodePartnerSettingsModal
        open={settingsOpen}
        status={status}
        projectId={activeProject?.id || ''}
        onClose={() => setSettingsOpen(false)}
        onRefresh={async () => {
          await refreshStatus();
        }}
      />
      {activeProject && (
        <DiffReviewModal
          open={diffModal.open}
          projectId={activeProject.id}
          checkpointId={diffModal.checkpointId}
          checkpointLabel={diffModal.label}
          onClose={() => setDiffModal({ open: false, checkpointId: '', label: '' })}
          onChanged={async () => {
            setLiveChangedFiles((p) => [...p.slice(-5), { path: '', ts: Date.now() }]);
            await refreshStatus();
          }}
        />
      )}
    </div>
  );
};
