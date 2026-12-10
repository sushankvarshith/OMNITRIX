import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  History,
  Maximize2,
  Minimize2,
  Monitor,
  PanelLeft,
  Play,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Smartphone,
  Square,
  Tablet,
  Terminal as TerminalIcon,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  codepartnerApi,
  type CodePartnerApproval,
  type CodePartnerMessage,
  type CodePartnerMode,
  type CodePartnerProject,
  type CodePartnerSession,
  type CodePartnerStatusPayload,
  type CodePartnerToolEvent,
} from '../../services/codepartnerApi';
import { CodePartnerConversation } from './CodePartnerConversation';
import { CodePartnerComposer, type ComposerAttachment } from './CodePartnerComposer';

export type WorkspacePreset = 'focus' | 'build' | 'preview' | 'developer';

interface OpenTab {
  path: string;
  content: string;
  savedContent: string;
  language: string;
}

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: TreeNode[];
}

interface CodePartnerIDEProps {
  project: CodePartnerProject;
  status: CodePartnerStatusPayload;
  session: CodePartnerSession | null;
  messages: CodePartnerMessage[];
  toolEvents: CodePartnerToolEvent[];
  approvals: CodePartnerApproval[];
  agentState: string;
  streamingText?: string;
  liveChangedFiles?: { path: string; ts: number }[];
  busy: boolean;
  preset: WorkspacePreset;
  onPresetChange: (p: WorkspacePreset) => void;
  onSendPrompt: (opts: {
    text: string;
    mode: CodePartnerMode;
    modelId: string;
    attachments?: ComposerAttachment[];
  }) => Promise<void>;
  onStopPrompt: () => void;
  onResolveApproval: (id: string, approved: boolean) => Promise<void>;
  onOpenDiffModal: (checkpointId: string, label: string) => void;
  onOpenFolder: () => void;
  onRefreshStatus: () => Promise<void>;
}

function guessMonacoLang(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  return (
    {
      py: 'python',
      ts: 'typescript',
      tsx: 'typescript',
      js: 'javascript',
      jsx: 'javascript',
      json: 'json',
      html: 'html',
      css: 'css',
      md: 'markdown',
      sql: 'sql',
      java: 'java',
      c: 'c',
      cpp: 'cpp',
      sh: 'shell',
      yml: 'yaml',
      yaml: 'yaml',
    }[ext] || 'plaintext'
  );
}

function buildFileTree(items: { path: string; name: string; is_dir: boolean }[]): TreeNode[] {
  const root: TreeNode[] = [];
  const map = new Map<string, TreeNode>();

  const ensureDir = (dirPath: string): TreeNode[] => {
    if (!dirPath) return root;
    const existing = map.get(dirPath);
    if (existing) return existing.children;
    const parts = dirPath.split('/');
    const name = parts[parts.length - 1];
    const parentPath = parts.slice(0, -1).join('/');
    const parentChildren = ensureDir(parentPath);
    const node: TreeNode = { name, path: dirPath, isDir: true, children: [] };
    map.set(dirPath, node);
    parentChildren.push(node);
    return node.children;
  };

  for (const item of items) {
    const clean = item.path.replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    if (item.is_dir) {
      ensureDir(clean);
    } else {
      const parts = clean.split('/');
      const name = parts[parts.length - 1];
      const parentPath = parts.slice(0, -1).join('/');
      const parentChildren = ensureDir(parentPath);
      if (!parentChildren.some((n) => n.path === clean)) {
        parentChildren.push({ name, path: clean, isDir: false, children: [] });
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.isDir) sortNodes(n.children);
    }
  };
  sortNodes(root);
  return root;
}

export const CodePartnerIDE: React.FC<CodePartnerIDEProps> = ({
  project,
  status,
  session,
  messages,
  toolEvents,
  approvals,
  agentState,
  streamingText = '',
  liveChangedFiles = [],
  busy,
  preset,
  onPresetChange,
  onSendPrompt,
  onStopPrompt,
  onResolveApproval,
  onOpenDiffModal,
  onOpenFolder,
}) => {
  const [activityTab, setActivityTab] = useState<'explorer' | 'search' | 'git' | 'checkpoints'>('explorer');
  const [mobileTab, setMobileTab] = useState<'chat' | 'files' | 'code' | 'terminal' | 'preview'>('chat');
  const [files, setFiles] = useState<{ path: string; name: string; is_dir: boolean; size: number }[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({ src: true, components: true });
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState<string>('');
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [problems, setProblems] = useState<string[]>([]);

  // Resizable panel widths/heights persisted in localStorage
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => Number(localStorage.getItem('cp_w_sidebar') || 230));
  const [aiPaneWidth, setAiPaneWidth] = useState<number>(() => Number(localStorage.getItem('cp_w_ai') || 410));
  const [bottomHeight, setBottomHeight] = useState<number>(() => Number(localStorage.getItem('cp_h_bottom') || 195));
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [bottomCollapsed, setBottomCollapsed] = useState(false);
  const [maximizedPane, setMaximizedPane] = useState<'none' | 'editor' | 'preview' | 'ai'>('none');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<{ path: string; line: number; preview: string }[]>([]);
  const [gitState, setGitState] = useState<{ initialized: boolean; branch: string; branches: string[]; changes: { code: string; path: string }[] }>({
    initialized: false,
    branch: 'main',
    branches: [],
    changes: [],
  });
  const [commitMsg, setCommitMsg] = useState('');
  const [checkpoints, setCheckpoints] = useState<{ id: string; label: string; created_at: string }[]>([]);
  const [profile, setProfile] = useState<{ frameworks?: string[]; dev_cmd?: string; build_cmd?: string }>({});

  const [bottomTab, setBottomTab] = useState<'terminal' | 'output' | 'problems' | 'runtime'>('terminal');
  const [outputLog, setOutputLog] = useState('');
  const [termConnected, setTermConnected] = useState(false);
  const [termReconnectTick, setTermReconnectTick] = useState(0);
  const termContainerRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewRunning, setPreviewRunning] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(`/api/codepartner/preview/${project.id}/index.html`);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'tablet' | 'mobile' | 'custom'>('desktop');
  const [customWidth, setCustomWidth] = useState(1024);
  const [previewKey, setPreviewKey] = useState(0);
  const [previewErr, setPreviewErr] = useState('');

  const [mode, setMode] = useState<CodePartnerMode>(session?.mode || status.preferences.default_mode || 'agent');
  const [modelId, setModelId] = useState(session?.model_id || status.preferences.default_model || 'gemini/gemini-3.5-flash-lite');
  const [composerSeed, setComposerSeed] = useState('');
  const [inlinePrompt, setInlinePrompt] = useState('');
  const [inlineOpen, setInlineOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const uploadRef = useRef<HTMLInputElement>(null);

  const activeTab = useMemo(() => tabs.find((t) => t.path === activePath) || null, [tabs, activePath]);
  const fileTree = useMemo(() => buildFileTree(files), [files]);

  const loadFilesAndMeta = useCallback(async () => {
    const [fl, pj] = await Promise.all([
      codepartnerApi.listFiles(project.id),
      fetch(`/api/codepartner/projects/${encodeURIComponent(project.id)}`)
        .then((r) => (r.ok ? (r.json() as Promise<any>) : ({} as any)))
        .catch(() => ({} as any)),
    ]);
    setFiles(fl.items);
    if (pj?.profile) setProfile(pj.profile);
    if (pj?.preview?.running) setPreviewRunning(true);
    return fl.items;
  }, [project.id]);

  const openFile = useCallback(
    async (filePath: string) => {
      const existing = tabs.find((t) => t.path === filePath);
      if (existing) {
        setActivePath(filePath);
        return;
      }
      try {
        const res = await codepartnerApi.readFile(project.id, filePath);
        setTabs((prev) => [
          ...prev,
          {
            path: res.path,
            content: res.content,
            savedContent: res.content,
            language: guessMonacoLang(res.path),
          },
        ]);
        setActivePath(res.path);
        setMobileTab('code');
      } catch (e) {
        setOutputLog((p) => `${p}\n[Read Error] ${(e as Error).message}`);
      }
    },
    [project.id, tabs]
  );

  useEffect(() => {
    setTabs([]);
    setActivePath('');
    void loadFilesAndMeta().then((items) => {
      const preferred =
        items.find((f) => !f.is_dir && /^(index\.html|src\/App\.tsx|src\/App\.jsx|main\.py|app\.py|index\.js)$/.test(f.path)) ||
        items.find((f) => !f.is_dir);
      if (preferred) {
        void codepartnerApi.readFile(project.id, preferred.path).then((res) => {
          setTabs([
            {
              path: res.path,
              content: res.content,
              savedContent: res.content,
              language: guessMonacoLang(res.path),
            },
          ]);
          setActivePath(res.path);
        });
      }
    });
    void codepartnerApi.gitStatus(project.id).then(setGitState).catch(() => undefined);
    void codepartnerApi.listCheckpoints(project.id).then((r) => setCheckpoints(r.items)).catch(() => undefined);
  }, [project.id, loadFilesAndMeta]);

  // Live sync: refresh tree & auto-open/update files written by CODEPARTNER
  useEffect(() => {
    if (liveChangedFiles.length === 0) return;
    const latest = liveChangedFiles[liveChangedFiles.length - 1];
    void loadFilesAndMeta().then((items) => {
      if (!activePath && items.length > 0) {
        const first = items.find((f) => !f.is_dir && /^(index\.html|src\/App\.tsx|main\.py|app\.py|index\.js)$/.test(f.path)) || items.find((f) => !f.is_dir);
        if (first) void openFile(first.path);
      }
    });
    void codepartnerApi.listCheckpoints(project.id).then((r) => setCheckpoints(r.items)).catch(() => undefined);
    void codepartnerApi.gitStatus(project.id).then(setGitState).catch(() => undefined);
    if (!latest?.path) return;
    // Expand parent folders automatically for newly created files
    const parts = latest.path.split('/').slice(0, -1);
    if (parts.length > 0) {
      setExpandedDirs((prev) => {
        const next = { ...prev };
        let cur = '';
        for (const p of parts) {
          cur = cur ? `${cur}/${p}` : p;
          next[cur] = true;
        }
        return next;
      });
    }
    void codepartnerApi
      .readFile(project.id, latest.path)
      .then((res) => {
        setTabs((prev) => {
          const idx = prev.findIndex((t) => t.path === res.path);
          if (idx === -1) {
            return [...prev, { path: res.path, content: res.content, savedContent: res.content, language: guessMonacoLang(res.path) }];
          }
          if (prev[idx].content !== prev[idx].savedContent) {
            setNotice(`AI updated ${latest.path} on disk (kept your unsaved tab edits).`);
            return prev;
          }
          const next = [...prev];
          next[idx] = { ...next[idx], content: res.content, savedContent: res.content };
          return next;
        });
        setActivePath((cur) => cur || res.path);
      })
      .catch(() => undefined);
  }, [liveChangedFiles, project.id, loadFilesAndMeta, activePath, openFile]);

  useEffect(() => {
    if (preset === 'preview') setPreviewOpen(true);
  }, [preset]);

  // Interactive xterm.js WebSocket Terminal
  useEffect(() => {
    if (!termContainerRef.current) return;
    const term = new XTerm({
      fontSize: 12,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: { background: '#090C10', foreground: '#E6EDF3', cursor: '#58A6FF', selectionBackground: '#245BFF44' },
      cursorBlink: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(termContainerRef.current);
    setTimeout(() => {
      try {
        fit.fit();
      } catch {
        // ignore
      }
    }, 60);

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/api/codepartner/ws/terminal/${encodeURIComponent(project.id)}`);
    ws.onopen = () => setTermConnected(true);
    ws.onclose = () => setTermConnected(false);
    ws.onmessage = (ev) => term.write(String(ev.data));
    term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(data);
    });

    const onResize = () => {
      try {
        fit.fit();
      } catch {
        // ignore
      }
    };
    window.addEventListener('resize', onResize);
    xtermRef.current = term;

    return () => {
      window.removeEventListener('resize', onResize);
      ws.close();
      term.dispose();
    };
  }, [project.id, termReconnectTick]);

  const startDrag = (kind: 'sidebar' | 'ai' | 'bottom', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initSidebar = sidebarWidth;
    const initAi = aiPaneWidth;
    const initBottom = bottomHeight;

    const onMove = (mv: MouseEvent) => {
      if (kind === 'sidebar') {
        const w = Math.max(175, Math.min(360, initSidebar + (mv.clientX - startX)));
        setSidebarWidth(w);
        localStorage.setItem('cp_w_sidebar', String(w));
      } else if (kind === 'ai') {
        const w = Math.max(310, Math.min(660, initAi - (mv.clientX - startX)));
        setAiPaneWidth(w);
        localStorage.setItem('cp_w_ai', String(w));
      } else {
        const h = Math.max(115, Math.min(440, initBottom - (mv.clientY - startY)));
        setBottomHeight(h);
        localStorage.setItem('cp_h_bottom', String(h));
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const saveActiveTab = useCallback(async () => {
    if (!activeTab) return;
    await codepartnerApi.writeFile(project.id, activeTab.path, activeTab.content);
    setTabs((prev) => prev.map((t) => (t.path === activeTab.path ? { ...t, savedContent: t.content } : t)));
    setNotice(`Saved ${activeTab.path}`);
    setTimeout(() => setNotice(''), 2000);
    await loadFilesAndMeta();
    if (previewRunning) setPreviewKey((k) => k + 1);
  }, [activeTab, project.id, previewRunning, loadFilesAndMeta]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveActiveTab();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveActiveTab]);

  const handleRunProject = async () => {
    setBottomTab('output');
    setBottomCollapsed(false);
    setOutputLog((p) => `${p}\n$ Running project (${profile.frameworks?.join(', ') || project.language})...\n`);
    const cmd =
      profile.build_cmd ||
      (files.some((f) => f.path === 'main.py') ? 'python main.py' : files.some((f) => f.path === 'index.js') ? 'node index.js' : '');
    if (cmd) {
      const res = await codepartnerApi.runCommand(project.id, cmd);
      setOutputLog((p) => `${p}${res.stdout}${res.stderr ? `\n[stderr]\n${res.stderr}` : ''}\n[exit ${res.exit_code} · ${res.duration_ms}ms]\n`);
    } else {
      await handleStartPreview();
    }
  };

  const handleStartPreview = async () => {
    setPreviewOpen(true);
    setPreviewErr('');
    try {
      const res = await codepartnerApi.startPreview(project.id, profile.dev_cmd || undefined);
      setPreviewRunning(Boolean(res.running));
      setPreviewUrl(`/api/codepartner/preview/${encodeURIComponent(project.id)}/index.html`);
      setPreviewKey((k) => k + 1);
    } catch (e) {
      setPreviewErr((e as Error).message);
    }
  };

  const handleStopPreview = async () => {
    await codepartnerApi.stopPreview(project.id);
    setPreviewRunning(false);
  };

  const handleNewEntry = async (isDir: boolean) => {
    const name = window.prompt(isDir ? 'New folder path:' : 'New file path (e.g. src/app.py):');
    if (!name?.trim()) return;
    await codepartnerApi.createEntry(project.id, name.trim(), isDir, '');
    await loadFilesAndMeta();
    if (!isDir) await openFile(name.trim());
  };

  const handleDeploy = async (provider: 'vercel' | 'netlify') => {
    if (!window.confirm(`Deploy "${project.name}" to ${provider.toUpperCase()}?`)) return;
    try {
      const res = await codepartnerApi.deployProject(project.id, provider, true);
      setNotice(res.url ? `Deployed: ${res.url}` : `Deploy status: ${res.status || 'ok'}`);
    } catch (e) {
      setNotice(`Deploy error: ${(e as Error).message}`);
    }
  };

  const renderTreeNodes = (nodes: TreeNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      if (node.isDir) {
        const open = Boolean(expandedDirs[node.path]);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => setExpandedDirs((p) => ({ ...p, [node.path]: !open }))}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className="w-full flex items-center gap-1.5 py-1 pr-2 rounded hover:bg-[#161B22] text-[12px] text-[#E6EDF3] cursor-pointer"
            >
              {open ? <ChevronDown className="w-3.5 h-3.5 text-[#8B949E] shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-[#8B949E] shrink-0" />}
              {open ? <FolderOpen className="w-3.5 h-3.5 text-[#58A6FF] shrink-0" /> : <Folder className="w-3.5 h-3.5 text-[#58A6FF] shrink-0" />}
              <span className="truncate">{node.name}</span>
            </button>
            {open && <div>{renderTreeNodes(node.children, depth + 1)}</div>}
          </div>
        );
      }
      return (
        <div
          key={node.path}
          style={{ paddingLeft: `${22 + depth * 12}px` }}
          className={`group flex items-center justify-between py-1 pr-1.5 rounded text-[12px] cursor-pointer ${
            activePath === node.path ? 'bg-[#1F6FEB]/20 text-[#58A6FF]' : 'text-[#C9D1D9] hover:bg-[#161B22]'
          }`}
        >
          <button
            type="button"
            onClick={() => void openFile(node.path)}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5 text-[#8B949E] shrink-0" />
            <span className="truncate font-mono text-[11px]">{node.name}</span>
          </button>
          <button
            type="button"
            title="Delete file"
            onClick={async () => {
              if (!window.confirm(`Delete ${node.path}?`)) return;
              await codepartnerApi.deleteEntry(project.id, node.path);
              setTabs((p) => p.filter((t) => t.path !== node.path));
              await loadFilesAndMeta();
            }}
            className="opacity-0 group-hover:opacity-100 p-0.5 text-[#8B949E] hover:text-[#F85149] cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      );
    });

  const projectFileList = useMemo(() => files.filter((f) => !f.is_dir).map((f) => f.path), [files]);

  const showExplorer = preset === 'developer' && maximizedPane === 'none' && !sidebarCollapsed;
  const showEditor = (preset === 'build' || preset === 'developer') && (maximizedPane === 'none' || maximizedPane === 'editor');
  const showPreview = (preset === 'preview' || (preset === 'developer' && previewOpen)) && (maximizedPane === 'none' || maximizedPane === 'preview');
  const showAiPane = maximizedPane === 'none' || maximizedPane === 'ai';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#090C10] text-[#E6EDF3] overflow-hidden">
      {/* Slim Antigravity-style IDE Sub-Toolbar */}
      <div className="px-3 py-1 border-b border-[#1E2530] bg-[#0D1117] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {preset === 'developer' && (
            <button
              type="button"
              title="Toggle file explorer"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="h-6 px-1.5 rounded hover:bg-[#161B22] text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="inline-flex rounded-md bg-[#090C10] border border-[#1E2530] p-0.5">
            {(
              [
                ['focus', 'Focus'],
                ['build', 'Build'],
                ['preview', 'Preview'],
                ['developer', 'Developer'],
              ] as [WorkspacePreset, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMaximizedPane('none');
                  onPresetChange(id);
                }}
                className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                  preset === id ? 'bg-[#1F6FEB] text-white' : 'text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono text-[#8B949E]">
            <GitBranch className="w-3 h-3 text-[#58A6FF]" /> {gitState.branch || 'main'}
          </span>

          <button
            type="button"
            onClick={onOpenFolder}
            className="h-6 px-2 rounded bg-[#161B22] border border-[#1E2530] hover:border-[#58A6FF] text-[11px] text-[#E6EDF3] inline-flex items-center gap-1 cursor-pointer"
          >
            <FolderOpen className="w-3 h-3 text-[#58A6FF]" /> Open Folder
          </button>

          {profile.frameworks && profile.frameworks.length > 0 && (
            <span className="hidden lg:inline-flex px-2 py-0.5 rounded bg-[#161B22] border border-[#1E2530] text-[10px] font-mono text-[#8B949E]">
              {profile.frameworks.join(' + ')}
            </span>
          )}
          {notice && <span className="text-[11px] font-mono text-[#3FB950]">{notice}</span>}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeTab && activeTab.content !== activeTab.savedContent && (
            <button
              type="button"
              onClick={() => void saveActiveTab()}
              className="h-6 px-2 rounded bg-[#1F6FEB] text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Save className="w-3 h-3" /> Save
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRunProject()}
            className="h-6 px-2.5 rounded bg-[#238636] hover:bg-[#2EA043] text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Play className="w-3 h-3" /> Run
          </button>
          <button
            type="button"
            onClick={() => (previewRunning ? void handleStopPreview() : void handleStartPreview())}
            className={`h-6 px-2 rounded border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
              previewRunning
                ? 'bg-[#238636]/20 border-[#3FB950]/50 text-[#3FB950]'
                : 'bg-[#161B22] border-[#1E2530] text-[#E6EDF3] hover:border-[#58A6FF]'
            }`}
          >
            {previewRunning ? <Square className="w-3 h-3" /> : <Monitor className="w-3 h-3" />}
            {previewRunning ? 'Stop Preview' : 'Preview'}
          </button>
          <a
            href={`/api/codepartner/projects/${encodeURIComponent(project.id)}/export`}
            className="h-6 px-2 rounded bg-[#161B22] border border-[#1E2530] hover:border-[#58A6FF] inline-flex items-center gap-1 text-[11px] text-[#E6EDF3]"
          >
            <Download className="w-3 h-3" /> Save Project ZIP
          </a>
          <button
            type="button"
            onClick={() => void handleDeploy('vercel')}
            className="hidden sm:inline-flex h-6 px-2 rounded bg-[#161B22] border border-[#1E2530] hover:border-[#58A6FF] items-center gap-1 text-[11px] text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
          >
            <Rocket className="w-3 h-3" /> Deploy
          </button>
        </div>
      </div>

      {/* Mobile Tabs (<768px) */}
      <div className="flex md:hidden border-b border-[#1E2530] bg-[#0D1117] px-2 py-1 gap-1 text-xs overflow-x-auto">
        {(['chat', 'files', 'code', 'terminal', 'preview'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setMobileTab(t)}
            className={`px-3 py-1 rounded capitalize cursor-pointer ${
              mobileTab === t ? 'bg-[#1F6FEB] text-white' : 'text-[#8B949E]'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Main 3-Column IDE Stage */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LEFT ACTIVITY BAR + NESTED EXPLORER */}
        {(showExplorer || mobileTab === 'files') && (
          <div
            style={{ '--sb-w': `${sidebarWidth}px` } as React.CSSProperties}
            className={`${showExplorer ? 'hidden md:flex md:w-[var(--sb-w)]' : 'flex w-full md:hidden'} shrink-0 border-r border-[#1E2530] bg-[#0D1117] overflow-hidden`}
          >
            <div className="w-10 shrink-0 border-r border-[#1E2530] bg-[#090C10] flex flex-col items-center py-2 gap-1.5">
              {(
                [
                  ['explorer', FileCode2, 'Explorer'],
                  ['search', Search, 'Search'],
                  ['git', FolderGit2, 'Source Control'],
                  ['checkpoints', History, 'Checkpoints'],
                ] as const
              ).map(([id, Icon, label]) => (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => setActivityTab(id)}
                  className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                    activityTab === id ? 'bg-[#1F6FEB]/20 text-[#58A6FF]' : 'text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </button>
              ))}
            </div>

            <div className="flex-1 min-w-0 flex flex-col overflow-hidden text-xs">
              {activityTab === 'explorer' && (
                <>
                  <div className="px-2.5 py-1.5 border-b border-[#1E2530] flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#8B949E] truncate">
                      {project.name}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button type="button" title="New file" onClick={() => void handleNewEntry(false)} className="p-1 text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"><FilePlus className="w-3.5 h-3.5" /></button>
                      <button type="button" title="New folder" onClick={() => void handleNewEntry(true)} className="p-1 text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"><FolderPlus className="w-3.5 h-3.5" /></button>
                      <button type="button" title="Upload file" onClick={() => uploadRef.current?.click()} className="p-1 text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"><Upload className="w-3.5 h-3.5" /></button>
                      <input
                        ref={uploadRef}
                        type="file"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          await codepartnerApi.writeFile(project.id, f.name, await f.text());
                          await loadFilesAndMeta();
                          e.target.value = '';
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto p-1 space-y-0.5">
                    {fileTree.length === 0 ? (
                      <div className="px-2 py-4 text-[11px] text-[#8B949E] space-y-2">
                        <p>Blank workspace.</p>
                        <p>Ask CODEPARTNER to create your app, or open an existing folder:</p>
                        <button
                          type="button"
                          onClick={onOpenFolder}
                          className="w-full h-7 rounded bg-[#161B22] border border-[#1E2530] hover:border-[#58A6FF] text-[#E6EDF3] inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <FolderOpen className="w-3 h-3 text-[#58A6FF]" /> Open Folder
                        </button>
                      </div>
                    ) : (
                      renderTreeNodes(fileTree)
                    )}
                  </div>
                </>
              )}

              {activityTab === 'search' && (
                <div className="p-2 space-y-2 flex-1 flex flex-col overflow-hidden">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!searchQuery.trim()) return;
                      const res = await codepartnerApi.searchFiles(project.id, searchQuery.trim());
                      setSearchHits(res.items);
                    }}
                    className="flex gap-1"
                  >
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search files…"
                      className="flex-1 min-w-0 h-7 px-2 rounded bg-[#090C10] border border-[#1E2530] text-[11px]"
                    />
                    <button type="submit" className="h-7 px-2 rounded bg-[#1F6FEB] text-white text-[11px] cursor-pointer">Go</button>
                  </form>
                  <div className="flex-1 overflow-y-auto space-y-1">
                    {searchHits.map((h, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => void openFile(h.path)}
                        className="w-full text-left p-1.5 rounded bg-[#090C10] border border-[#1E2530] hover:border-[#58A6FF] cursor-pointer"
                      >
                        <div className="font-mono text-[10px] text-[#58A6FF]">{h.path}:{h.line}</div>
                        <div className="text-[11px] text-[#8B949E] truncate">{h.preview}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activityTab === 'git' && (
                <div className="p-2.5 space-y-2.5 overflow-y-auto">
                  {!gitState.initialized ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await codepartnerApi.gitInit(project.id);
                        setGitState(await codepartnerApi.gitStatus(project.id));
                      }}
                      className="w-full h-7 rounded bg-[#1F6FEB] text-white font-medium text-xs cursor-pointer"
                    >
                      Initialize Git Repository
                    </button>
                  ) : (
                    <>
                      <div className="font-mono text-[11px] text-[#58A6FF]">Branch: {gitState.branch}</div>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!commitMsg.trim()) return;
                          await codepartnerApi.gitCommit(project.id, commitMsg.trim());
                          setCommitMsg('');
                          setGitState(await codepartnerApi.gitStatus(project.id));
                        }}
                        className="space-y-1.5"
                      >
                        <input
                          value={commitMsg}
                          onChange={(e) => setCommitMsg(e.target.value)}
                          placeholder="Commit message…"
                          className="w-full h-7 px-2 rounded bg-[#090C10] border border-[#1E2530] text-[11px]"
                        />
                        <button type="submit" className="w-full h-7 rounded bg-[#238636] text-white font-medium text-[11px] cursor-pointer">
                          Commit Changes
                        </button>
                      </form>
                      <div className="space-y-1">
                        {gitState.changes.map((c, idx) => (
                          <div key={idx} className="font-mono text-[11px] text-[#8B949E] truncate">
                            [{c.code}] {c.path}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {activityTab === 'checkpoints' && (
                <div className="p-2.5 space-y-2 overflow-y-auto">
                  <button
                    type="button"
                    onClick={async () => {
                      await codepartnerApi.createCheckpoint(project.id, 'Manual checkpoint');
                      setCheckpoints((await codepartnerApi.listCheckpoints(project.id)).items);
                    }}
                    className="w-full h-7 rounded bg-[#1F6FEB] text-white text-[11px] font-medium cursor-pointer"
                  >
                    + Save Checkpoint
                  </button>
                  {checkpoints.map((cp) => (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => onOpenDiffModal(cp.id, cp.label)}
                      className="w-full text-left p-2 rounded bg-[#090C10] border border-[#1E2530] hover:border-[#58A6FF] text-[11px] cursor-pointer"
                    >
                      <div className="font-medium text-[#E6EDF3] truncate">{cp.label}</div>
                      <div className="text-[10px] text-[#8B949E]">{new Date(cp.created_at).toLocaleString()}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {showExplorer && (
          <div
            role="separator"
            aria-orientation="vertical"
            onMouseDown={(e) => startDrag('sidebar', e)}
            className="hidden md:block w-1 bg-[#1E2530]/40 hover:bg-[#58A6FF] cursor-col-resize shrink-0"
          />
        )}

        {/* CENTER WORKSPACE */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {preset === 'focus' && showAiPane && (
            <div className="flex-1 min-h-0 flex flex-col max-w-3xl w-full mx-auto">
              <CodePartnerConversation
                messages={messages}
                toolEvents={toolEvents}
                approvals={approvals}
                agentState={agentState}
                streamingText={streamingText}
                busy={busy}
                onOpenFile={(p) => {
                  onPresetChange('developer');
                  void openFile(p);
                }}
                onResolveApproval={(id, ok) => void onResolveApproval(id, ok)}
                onRegenerate={(txt) => void onSendPrompt({ text: txt, mode, modelId })}
                onEditResend={(txt) => setComposerSeed(txt)}
                onQuickPrompt={(txt) => void onSendPrompt({ text: txt, mode: 'agent', modelId })}
              />
              <div className="p-3 border-t border-[#1E2530]">
                <CodePartnerComposer
                  mode={mode}
                  onModeChange={setMode}
                  modelId={modelId}
                  onModelChange={setModelId}
                  models={status.readiness.models}
                  projectFiles={projectFileList}
                  activeFile={activePath}
                  busy={busy}
                  initialValue={composerSeed}
                  onStop={onStopPrompt}
                  onSend={(t, att) => onSendPrompt({ text: t, mode, modelId, attachments: att })}
                />
              </div>
            </div>
          )}

          {(showEditor || mobileTab === 'code' || mobileTab === 'terminal') && preset !== 'focus' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {(showEditor || mobileTab === 'code') && (
                <div className="h-8 bg-[#0D1117] border-b border-[#1E2530] flex items-center justify-between px-2 overflow-x-auto">
                  <div className="flex items-center gap-0.5">
                    {tabs.map((t) => {
                      const dirty = t.content !== t.savedContent;
                      return (
                        <div
                          key={t.path}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-t text-xs font-mono cursor-pointer ${
                            activePath === t.path ? 'bg-[#090C10] text-[#E6EDF3] border-t-2 border-t-[#58A6FF]' : 'text-[#8B949E]'
                          }`}
                        >
                          <button type="button" onClick={() => setActivePath(t.path)} className="cursor-pointer">
                            {t.path.split('/').pop()} {dirty ? '●' : ''}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const rem = tabs.filter((x) => x.path !== t.path);
                              setTabs(rem);
                              if (activePath === t.path) setActivePath(rem[0]?.path || '');
                            }}
                            className="hover:text-[#F85149] cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {activeTab && (
                      <button
                        type="button"
                        onClick={() => setInlineOpen((v) => !v)}
                        className="h-6 px-2 rounded bg-[#161B22] border border-[#1E2530] hover:border-[#58A6FF] text-[10px] font-mono text-[#58A6FF] cursor-pointer"
                      >
                        AI Edit
                      </button>
                    )}
                    <button
                      type="button"
                      title={maximizedPane === 'editor' ? 'Restore editor' : 'Maximize editor'}
                      onClick={() => setMaximizedPane((p) => (p === 'editor' ? 'none' : 'editor'))}
                      className="p-1 text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
                    >
                      {maximizedPane === 'editor' ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}

              {activeTab && (showEditor || mobileTab === 'code') && (
                <div className="px-3 py-0.5 bg-[#090C10] border-b border-[#1E2530]/60 text-[11px] font-mono text-[#8B949E] truncate">
                  {activeTab.path.split('/').join(' › ')}
                </div>
              )}

              {inlineOpen && activeTab && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!inlinePrompt.trim()) return;
                    setInlineOpen(false);
                    const p = `Edit \`${activeTab.path}\`: ${inlinePrompt.trim()}`;
                    setInlinePrompt('');
                    await onSendPrompt({ text: p, mode: 'agent', modelId });
                  }}
                  className="px-3 py-1.5 bg-[#0D1117] border-b border-[#58A6FF]/50 flex gap-2"
                >
                  <input
                    value={inlinePrompt}
                    onChange={(e) => setInlinePrompt(e.target.value)}
                    placeholder={`Instruct CODEPARTNER to modify ${activeTab.path}…`}
                    className="flex-1 h-7 px-2.5 rounded bg-[#090C10] border border-[#1E2530] text-xs"
                  />
                  <button type="submit" className="h-7 px-3 rounded bg-[#1F6FEB] text-white font-medium text-xs cursor-pointer">
                    Apply
                  </button>
                </form>
              )}

              {(showEditor || mobileTab === 'code') && (
                <div className={`flex-1 min-h-[160px] ${mobileTab === 'terminal' ? 'hidden md:block' : 'block'}`}>
                  {activeTab ? (
                    <Editor
                      height="100%"
                      theme="vs-dark"
                      language={activeTab.language}
                      value={activeTab.content}
                      onChange={(val) => {
                        const next = val ?? '';
                        setTabs((prev) => prev.map((t) => (t.path === activeTab.path ? { ...t, content: next } : t)));
                      }}
                      onMount={(editor) => {
                        editor.onDidChangeCursorPosition((ev) =>
                          setCursorPos({ line: ev.position.lineNumber, col: ev.position.column })
                        );
                      }}
                      onValidate={(markers) => {
                        setProblems(markers.map((m) => `${activeTab.path}:${m.startLineNumber} ${m.message}`));
                      }}
                      options={{
                        minimap: { enabled: false },
                        fontSize: 13,
                        automaticLayout: true,
                        wordWrap: 'on',
                      }}
                    />
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3 text-[#8B949E]">
                      <FileCode2 className="w-8 h-8 text-[#58A6FF]/60" />
                      <p className="text-sm font-medium text-[#E6EDF3]">{project.name}</p>
                      <p className="text-xs max-w-sm">
                        Ask CODEPARTNER on the right to build your application or feature, open an existing folder, or create a new file.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={onOpenFolder}
                          className="h-8 px-3 rounded-lg bg-[#161B22] border border-[#1E2530] hover:border-[#58A6FF] text-xs text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#58A6FF]" /> Open Folder
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleNewEntry(false)}
                          className="h-8 px-3 rounded-lg bg-[#161B22] border border-[#1E2530] hover:border-[#58A6FF] text-xs text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FilePlus className="w-3.5 h-3.5" /> New File
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Bottom Terminal / Output / Problems */}
              {!bottomCollapsed && maximizedPane === 'none' && (
                <>
                  <div
                    role="separator"
                    aria-orientation="horizontal"
                    onMouseDown={(e) => startDrag('bottom', e)}
                    className="hidden md:block h-1 bg-[#1E2530]/40 hover:bg-[#58A6FF] cursor-row-resize shrink-0"
                  />
                  <div
                    style={{ height: mobileTab === 'terminal' ? '100%' : bottomHeight }}
                    className={`${mobileTab === 'terminal' ? 'flex' : 'hidden md:flex'} flex-col bg-[#090C10] border-t border-[#1E2530] shrink-0`}
                  >
                    <div className="px-3 py-1 bg-[#0D1117] border-b border-[#1E2530] flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-3">
                        {(['terminal', 'output', 'problems', 'runtime'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setBottomTab(t)}
                            className={`uppercase font-mono cursor-pointer ${
                              bottomTab === t ? 'text-[#58A6FF] font-semibold' : 'text-[#8B949E] hover:text-[#E6EDF3]'
                            }`}
                          >
                            {t} {t === 'problems' && problems.length > 0 ? `(${problems.length})` : ''}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 text-[#8B949E]">
                        <span className={termConnected ? 'text-[#3FB950]' : 'text-[#F85149]'}>
                          ● {termConnected ? 'Shell Ready' : 'Disconnected'}
                        </span>
                        <button type="button" onClick={() => xtermRef.current?.clear()} className="hover:text-[#E6EDF3] cursor-pointer">
                          Clear
                        </button>
                        <button type="button" onClick={() => setTermReconnectTick((v) => v + 1)} className="hover:text-[#E6EDF3] cursor-pointer">
                          Reconnect
                        </button>
                        <button type="button" onClick={() => setBottomCollapsed(true)} className="hover:text-[#E6EDF3] cursor-pointer">
                          ×
                        </button>
                      </div>
                    </div>
                    <div className={`flex-1 min-h-0 p-1.5 ${bottomTab === 'terminal' ? 'block' : 'hidden'}`}>
                      <div ref={termContainerRef} className="w-full h-full" />
                    </div>
                    {bottomTab === 'output' && (
                      <pre className="flex-1 p-2.5 overflow-auto font-mono text-xs text-[#E6EDF3] whitespace-pre-wrap">
                        {outputLog || 'Run a build or command to view output.'}
                      </pre>
                    )}
                    {bottomTab === 'problems' && (
                      <div className="flex-1 p-2.5 overflow-auto font-mono text-xs space-y-1">
                        {problems.length === 0 ? (
                          <div className="text-[#3FB950] inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> No editor problems detected.
                          </div>
                        ) : (
                          problems.map((pr, idx) => (
                            <div key={idx} className="text-[#F85149]">{pr}</div>
                          ))
                        )}
                      </div>
                    )}
                    {bottomTab === 'runtime' && (
                      <div className="flex-1 p-2.5 overflow-auto font-mono text-xs text-[#8B949E] space-y-1">
                        <div>Isolation: {status.readiness.runtime_isolation_mode}</div>
                        <div>Frameworks: {profile.frameworks?.join(', ') || 'Auto-detect'}</div>
                        <div>Build cmd: {profile.build_cmd || 'n/a'} | Dev cmd: {profile.dev_cmd || 'Static / Auto'}</div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* LIVE APPLICATION PREVIEW */}
          {(showPreview || mobileTab === 'preview') && (
            <div className="flex-1 min-h-0 flex flex-col bg-[#0D1117] border-l border-[#1E2530]">
              <div className="px-3 py-1 border-b border-[#1E2530] flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[#58A6FF]">LIVE PREVIEW</span>
                  {(
                    [
                      ['desktop', Monitor],
                      ['tablet', Tablet],
                      ['mobile', Smartphone],
                    ] as const
                  ).map(([vp, Icon]) => (
                    <button
                      key={vp}
                      type="button"
                      onClick={() => setPreviewViewport(vp)}
                      className={`p-1 rounded cursor-pointer ${previewViewport === vp ? 'bg-[#1F6FEB] text-white' : 'text-[#8B949E]'}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                  {previewViewport === 'custom' && (
                    <input
                      type="number"
                      min={320}
                      max={1920}
                      value={customWidth}
                      onChange={(e) => setCustomWidth(Number(e.target.value) || 800)}
                      className="w-16 h-6 px-1 rounded bg-[#090C10] border border-[#1E2530] text-[11px]"
                    />
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" title="Refresh preview" onClick={() => setPreviewKey((k) => k + 1)} className="p-1 text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer">
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" title="Restart preview" onClick={() => void handleStartPreview()} className="px-2 py-0.5 rounded bg-[#161B22] border border-[#1E2530] text-[11px] cursor-pointer">
                    Restart
                  </button>
                  <a href={previewUrl} target="_blank" rel="noreferrer" title="Open in new tab" className="p-1 text-[#8B949E] hover:text-[#E6EDF3]">
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    title="Maximize preview"
                    onClick={() => setMaximizedPane((p) => (p === 'preview' ? 'none' : 'preview'))}
                    className="p-1 text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
                  >
                    {maximizedPane === 'preview' ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              {previewErr && (
                <div className="px-3 py-1.5 bg-[#F85149]/10 text-[#F85149] text-xs">{previewErr}</div>
              )}
              <div className="flex-1 min-h-0 flex items-center justify-center bg-[#090C10] p-2 overflow-auto">
                {previewRunning ? (
                  <iframe
                    key={previewKey}
                    title="CODEPARTNER Live App Preview"
                    src={previewUrl}
                    sandbox="allow-scripts allow-forms allow-modals"
                    style={{
                      width:
                        previewViewport === 'desktop'
                          ? '100%'
                          : previewViewport === 'tablet'
                            ? '768px'
                            : previewViewport === 'mobile'
                              ? '390px'
                              : `${customWidth}px`,
                    }}
                    className="h-full max-w-full rounded-md bg-white border border-[#1E2530]"
                  />
                ) : (
                  <div className="text-center space-y-2">
                    <p className="text-xs text-[#8B949E]">Preview server is stopped.</p>
                    <button
                      type="button"
                      onClick={() => void handleStartPreview()}
                      className="h-8 px-3.5 rounded-lg bg-[#238636] text-white font-medium text-xs cursor-pointer"
                    >
                      Start Live Preview
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {preset !== 'focus' && showAiPane && (
          <div
            role="separator"
            aria-orientation="vertical"
            onMouseDown={(e) => startDrag('ai', e)}
            className="hidden md:block w-1 bg-[#1E2530]/40 hover:bg-[#58A6FF] cursor-col-resize shrink-0"
          />
        )}

        {/* RIGHT ANTIGRAVITY-STYLE CODEPARTNER AI PANEL */}
        {preset !== 'focus' && (showAiPane || mobileTab === 'chat') && (
          <aside
            style={{ '--ai-w': maximizedPane === 'ai' ? '100%' : `${aiPaneWidth}px` } as React.CSSProperties}
            className={`${mobileTab === 'chat' ? 'flex w-full md:w-[var(--ai-w)]' : 'hidden md:flex md:w-[var(--ai-w)]'} shrink-0 flex-col border-l border-[#1E2530] bg-[#0D1117]`}
          >
            <div className="px-3 py-1.5 border-b border-[#1E2530] flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#E6EDF3]">CODEPARTNER</span>
                <span className="px-1.5 py-0.5 rounded bg-[#161B22] border border-[#1E2530] text-[10px] font-mono text-[#8B949E] uppercase">
                  {mode}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-mono text-[#8B949E]">{agentState}</span>
                <button
                  type="button"
                  title="Maximize AI panel"
                  onClick={() => setMaximizedPane((p) => (p === 'ai' ? 'none' : 'ai'))}
                  className="p-1 text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
                >
                  {maximizedPane === 'ai' ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <CodePartnerConversation
              messages={messages}
              toolEvents={toolEvents}
              approvals={approvals}
              agentState={agentState}
              streamingText={streamingText}
              busy={busy}
              onOpenFile={(p) => void openFile(p)}
              onResolveApproval={(id, ok) => void onResolveApproval(id, ok)}
              onRegenerate={(txt) => void onSendPrompt({ text: txt, mode, modelId })}
              onEditResend={(txt) => setComposerSeed(txt)}
              onQuickPrompt={(txt) => void onSendPrompt({ text: txt, mode: 'agent', modelId })}
            />

            <div className="p-2.5 border-t border-[#1E2530]">
              <CodePartnerComposer
                compact
                placeholder="Ask CODEPARTNER to build, edit, or debug… (@file)"
                mode={mode}
                onModeChange={setMode}
                modelId={modelId}
                onModelChange={setModelId}
                models={status.readiness.models}
                projectFiles={projectFileList}
                activeFile={activePath}
                busy={busy}
                initialValue={composerSeed}
                onStop={onStopPrompt}
                onSend={(t, att) => onSendPrompt({ text: t, mode, modelId, attachments: att })}
              />
            </div>
          </aside>
        )}
      </div>

      {/* Calm Status Bar */}
      <footer className="px-3 py-1 border-t border-[#1E2530] bg-[#0D1117] flex items-center justify-between text-[11px] font-mono text-[#8B949E]">
        <div className="flex items-center gap-3 truncate">
          <span className={status.opencode.connected ? 'text-[#3FB950]' : 'text-[#58A6FF]'}>
            ● {status.opencode.connected ? 'OpenCode v1.19.6' : 'Compat Engine'}
          </span>
          <span>{project.name}</span>
          {bottomCollapsed && (
            <button type="button" onClick={() => setBottomCollapsed(false)} className="text-[#E6EDF3] hover:text-[#58A6FF] inline-flex items-center gap-1 cursor-pointer">
              <TerminalIcon className="w-3 h-3" /> Show Terminal
            </button>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {activeTab && (
            <span>
              {activeTab.language} · Ln {cursorPos.line}, Col {cursorPos.col}
            </span>
          )}
          <span className="hidden sm:inline">{preset.toUpperCase()}</span>
        </div>
      </footer>
    </div>
  );
};
