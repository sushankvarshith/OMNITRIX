import React, { useState } from 'react';
import {
  Code2,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { CodePartnerEmblem } from './CodePartnerEmblem';
import { CodePartnerComposer, type ComposerAttachment } from './CodePartnerComposer';
import type {
  CodePartnerMode,
  CodePartnerProject,
  CodePartnerStatusPayload,
} from '../../services/codepartnerApi';

interface CodePartnerLandingProps {
  status: CodePartnerStatusPayload;
  busy: boolean;
  onSubmitPrompt: (opts: {
    text: string;
    mode: CodePartnerMode;
    modelId: string;
    projectId?: string;
    attachments?: ComposerAttachment[];
  }) => Promise<void>;
  onCreateProject: (opts: { name: string; language: string; template: string }) => Promise<void>;
  onOpenProjectIde: (projectId: string) => void;
  onOpenQuickWorkspace: (sessionId?: string) => void;
  onOpenFolder: () => void;
  onOpenGithubImport: () => void;
  onDeleteProject: (projectId: string) => Promise<void>;
  onStop?: () => void;
}

export const CodePartnerLanding: React.FC<CodePartnerLandingProps> = ({
  status,
  busy,
  onSubmitPrompt,
  onCreateProject,
  onOpenProjectIde,
  onOpenQuickWorkspace,
  onOpenFolder,
  onOpenGithubImport,
  onDeleteProject,
  onStop,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mode, setMode] = useState<CodePartnerMode>(status.preferences.default_mode || 'agent');
  const [modelId, setModelId] = useState(
    status.preferences.default_model || status.readiness.models[0]?.id || 'gemini/gemini-3.5-flash-lite'
  );
  const [selectedProjectId, setSelectedProjectId] = useState(status.preferences.last_project_id || '');
  const [composerSeed, setComposerSeed] = useState('');
  const [creatingEmpty, setCreatingEmpty] = useState(false);
  const [newProjName, setNewProjName] = useState('');

  const recentProjects = status.projects.filter((p) => !p.archived).slice(0, 10);
  const recentSessions = status.sessions.slice(0, 10);

  const handleCreateEmpty = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newProjName.trim();
    if (!clean) return;
    await onCreateProject({ name: clean, language: 'general', template: 'empty' });
    setNewProjName('');
    setCreatingEmpty(false);
  };

  return (
    <div className="flex-1 min-h-0 flex bg-[#090C10] text-[#E6EDF3] relative overflow-hidden">
      {/* Calm Antigravity-style Workspace Sidebar */}
      {sidebarOpen && (
        <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-[#1E2530] bg-[#0D1117]">
          <div className="px-3 py-2 border-b border-[#1E2530] flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#8B949E]">Workspaces</span>
            <button
              type="button"
              title="Collapse sidebar"
              onClick={() => setSidebarOpen(false)}
              className="p-1 rounded hover:bg-[#161B22] text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-4">
            <div className="space-y-0.5">
              <div className="px-2 py-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-[#8B949E]">
                <span>Projects</span>
                <button
                  type="button"
                  onClick={() => setCreatingEmpty((v) => !v)}
                  className="text-[#58A6FF] hover:underline cursor-pointer"
                >
                  + New
                </button>
              </div>
              {recentProjects.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-[#8B949E]">No workspaces yet.</p>
              ) : (
                recentProjects.map((proj: CodePartnerProject) => (
                  <div
                    key={proj.id}
                    className="group flex items-center justify-between gap-1 px-2 py-1.5 rounded-md hover:bg-[#161B22] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProjectIde(proj.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-[#E6EDF3] truncate">{proj.name}</div>
                    </button>
                    <button
                      type="button"
                      title="Delete project"
                      onClick={() => {
                        if (window.confirm(`Delete project "${proj.name}"?`)) void onDeleteProject(proj.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 text-[#8B949E] hover:text-[#F85149] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-0.5">
              <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-[#8B949E]">
                Recent Threads
              </div>
              {recentSessions.length === 0 ? (
                <p className="px-2 py-1.5 text-[11px] text-[#8B949E]">No threads yet.</p>
              ) : (
                recentSessions.map((ses) => (
                  <button
                    key={ses.id}
                    type="button"
                    onClick={() =>
                      ses.project_id ? onOpenProjectIde(ses.project_id) : onOpenQuickWorkspace(ses.id)
                    }
                    className="w-full text-left px-2 py-1.5 rounded-md hover:bg-[#161B22] text-xs text-[#8B949E] hover:text-[#E6EDF3] truncate cursor-pointer"
                  >
                    {ses.title}
                  </button>
                ))
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Minimal Antigravity-Style Centered Prompt Stage */}
      <div className="flex-1 overflow-y-auto relative flex flex-col items-center justify-center px-4 sm:px-6 py-8">
        {!sidebarOpen && (
          <button
            type="button"
            title="Show workspaces"
            onClick={() => setSidebarOpen(true)}
            className="hidden md:inline-flex absolute left-3 top-3 h-7 px-2.5 rounded-md bg-[#0D1117] border border-[#1E2530] text-xs text-[#8B949E] hover:text-[#E6EDF3] items-center gap-1.5 cursor-pointer"
          >
            <PanelLeftOpen className="w-3.5 h-3.5" /> Workspaces
          </button>
        )}

        <div className="w-full max-w-2xl space-y-6">
          <div className="flex flex-col items-center text-center space-y-2">
            <CodePartnerEmblem size="md" />
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#E6EDF3]">
              What are we building today?
            </h1>
            <p className="text-xs text-[#8B949E]">
              Describe any app, API, script, or fix — CODEPARTNER creates the files, runs commands, and previews it live.
            </p>
          </div>

          <CodePartnerComposer
            placeholder="Describe what you want to build, fix or improve..."
            mode={mode}
            onModeChange={setMode}
            modelId={modelId}
            onModelChange={setModelId}
            models={status.readiness.models}
            projects={recentProjects}
            activeProjectId={selectedProjectId}
            onSelectProject={setSelectedProjectId}
            busy={busy}
            initialValue={composerSeed}
            onStop={onStop}
            onSend={async (text, attachments) => {
              await onSubmitPrompt({
                text,
                mode,
                modelId,
                projectId: selectedProjectId || undefined,
                attachments,
              });
            }}
          />

          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <button
              type="button"
              onClick={onOpenFolder}
              className="h-8 px-3 rounded-lg bg-[#1F6FEB] hover:bg-[#1E4FE0] text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Open Folder
            </button>
            <button
              type="button"
              onClick={() => setCreatingEmpty((v) => !v)}
              className="h-8 px-3 rounded-lg bg-[#0D1117] hover:bg-[#161B22] border border-[#1E2530] text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#58A6FF]" /> New Blank Workspace
            </button>
            <button
              type="button"
              onClick={onOpenGithubImport}
              className="h-8 px-3 rounded-lg bg-[#0D1117] hover:bg-[#161B22] border border-[#1E2530] text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FolderGit2 className="w-3.5 h-3.5 text-[#8B949E]" /> Import Repository
            </button>
            <button
              type="button"
              onClick={() => onOpenQuickWorkspace()}
              className="h-8 px-3 rounded-lg bg-[#0D1117] hover:bg-[#161B22] border border-[#1E2530] text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#B8FF36]" /> Quick Sandbox
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('agent');
                setComposerSeed('Build a modern responsive ');
              }}
              className="h-8 px-3 rounded-lg bg-[#0D1117] hover:bg-[#161B22] border border-[#1E2530] text-[#8B949E] hover:text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5" /> Prompt an App
            </button>
          </div>

          {creatingEmpty && (
            <form
              onSubmit={handleCreateEmpty}
              className="rounded-xl bg-[#0D1117] border border-[#1E2530] p-3 flex items-center gap-2"
            >
              <input
                aria-label="Workspace Name"
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="Enter workspace name (e.g. expense-tracker)…"
                required
                className="flex-1 h-9 px-3 rounded-lg bg-[#090C10] border border-[#1E2530] text-xs text-[#E6EDF3] focus:outline-none focus:border-[#58A6FF]"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#245BFF] hover:bg-[#1E4FE0] text-white font-medium text-xs cursor-pointer"
              >
                Open IDE
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
