import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  FileCode2,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Wrench,
} from 'lucide-react';
import type {
  CodePartnerApproval,
  CodePartnerMessage,
  CodePartnerToolEvent,
} from '../../services/codepartnerApi';

interface CodePartnerConversationProps {
  messages: CodePartnerMessage[];
  toolEvents: CodePartnerToolEvent[];
  approvals: CodePartnerApproval[];
  agentState: string;
  streamingText?: string;
  busy: boolean;
  onCopyCode?: (code: string) => void;
  onRunCode?: (lang: string, code: string) => void;
  onOpenFile?: (path: string) => void;
  onResolveApproval?: (approvalId: string, approved: boolean) => void;
  onRegenerate?: (promptText: string) => void;
  onEditResend?: (text: string) => void;
  onQuickPrompt?: (text: string) => void;
}

const TOOL_PHASE_LABEL: Record<string, string> = {
  read_file: 'Reading relevant files',
  read: 'Reading relevant files',
  list_files: 'Analyzing project structure',
  glob_files: 'Analyzing project structure',
  glob: 'Analyzing project structure',
  grep_search: 'Searching codebase symbols',
  grep: 'Searching codebase symbols',
  inspect_dependencies: 'Analyzing project dependencies',
  write_file: 'Implementing requested changes',
  write: 'Implementing requested changes',
  edit_file: 'Implementing requested changes',
  edit: 'Implementing requested changes',
  run_command: 'Running command',
  bash: 'Running command',
  run_tests: 'Validating results',
};

function renderFormattedText(
  text: string,
  onCopyCode?: (c: string) => void,
  onRunCode?: (lang: string, code: string) => void,
  onOpenFile?: (path: string) => void
) {
  const segments = text.split(/(```[\s\S]*?```)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith('```') && seg.endsWith('```')) {
      const inner = seg.slice(3, -3);
      const nl = inner.indexOf('\n');
      const lang = nl >= 0 ? inner.slice(0, nl).trim() || 'text' : 'text';
      const code = nl >= 0 ? inner.slice(nl + 1) : inner;
      const runnable = ['python', 'py', 'javascript', 'js', 'typescript', 'ts', 'java', 'sql', 'html'].includes(
        lang.toLowerCase()
      );
      return (
        <div key={i} className="my-2.5 rounded-lg border border-[#252D39] bg-[#080A0F] overflow-hidden">
          <div className="px-3 py-1.5 bg-[#171E29] border-b border-[#252D39] flex items-center justify-between text-[11px] font-mono text-[#8490A3]">
            <span>{lang}</span>
            <div className="flex items-center gap-2">
              {runnable && onRunCode && (
                <button
                  type="button"
                  onClick={() => onRunCode(lang, code)}
                  className="text-[#B8FF36] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Play className="w-3 h-3" /> Run
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(code);
                  onCopyCode?.(code);
                }}
                className="text-[#E8EDF5] hover:text-[#B8FF36] inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" /> Copy
              </button>
            </div>
          </div>
          <pre className="p-3 overflow-x-auto text-xs font-mono text-[#E8EDF5] leading-5">{code}</pre>
        </div>
      );
    }
    return (
      <div key={i} className="whitespace-pre-wrap text-[13px] leading-6 text-[#E8EDF5]/95 space-y-1">
        {seg.split(/(`[^`\n]+`)/g).map((tok, j) => {
          if (tok.startsWith('`') && tok.endsWith('`')) {
            const inner = tok.slice(1, -1);
            const looksLikeFile =
              onOpenFile &&
              /^[A-Za-z0-9_.\-/]+\.[A-Za-z0-9]{1,8}$/.test(inner) &&
              !inner.startsWith('http');
            if (looksLikeFile) {
              return (
                <button
                  key={j}
                  type="button"
                  onClick={() => onOpenFile(inner)}
                  className="px-1.5 py-0.5 mx-0.5 rounded bg-[#245BFF]/15 border border-[#245BFF]/40 text-[#B8FF36] font-mono text-xs hover:underline cursor-pointer"
                >
                  {inner}
                </button>
              );
            }
            return (
              <code key={j} className="px-1.5 py-0.5 rounded bg-[#171E29] text-[#B8FF36] font-mono text-xs">
                {inner}
              </code>
            );
          }
          return <React.Fragment key={j}>{tok}</React.Fragment>;
        })}
      </div>
    );
  });
}

export const CodePartnerConversation: React.FC<CodePartnerConversationProps> = ({
  messages,
  toolEvents,
  approvals,
  agentState,
  streamingText = '',
  busy,
  onCopyCode,
  onRunCode,
  onOpenFile,
  onResolveApproval,
  onRegenerate,
  onEditResend,
  onQuickPrompt,
}) => {
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, toolEvents.length, streamingText]);

  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const pendingApprovals = approvals.filter((a) => a.status === 'pending');

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
      {messages.length === 0 && !busy && (
        <div className="py-8 text-center space-y-3 max-w-md mx-auto">
          <p className="text-sm font-medium text-[#E8EDF5]">CODEPARTNER AI Builder</p>
          <p className="text-xs text-[#8490A3]">
            Ask CODEPARTNER to build an app, add features, run commands, or debug errors. Use <span className="font-mono text-[#B8FF36]">@filename</span> to reference files.
          </p>
          {onQuickPrompt && (
            <div className="flex flex-wrap justify-center gap-1.5 pt-1">
              {[
                ['Build Web App', 'Build a modern, responsive web app with clean UI and interactive features in this workspace.'],
                ['Build Python App', 'Build a clean Python application with structured code and tests in this workspace.'],
                ['Add Feature', 'Inspect the current project and add a useful new feature cleanly.'],
                ['Fix & Test', 'Inspect this workspace, run checks, fix any errors, and verify it passes.'],
              ].map(([label, prompt]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => onQuickPrompt(prompt)}
                  className="px-2.5 py-1 rounded-md bg-[#161B22] hover:bg-[#1F6FEB]/20 border border-[#1E2530] hover:border-[#58A6FF] text-[11px] text-[#E6EDF3] cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {messages.map((m) => (
        <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
          <div
            className={`group max-w-[92%] rounded-xl px-4 py-3 border ${
              m.role === 'user'
                ? 'bg-[#171E29] border-[#245BFF]/40 text-[#E8EDF5]'
                : 'bg-[#11151D] border-[#252D39] text-[#E8EDF5] w-full'
            }`}
          >
            <div className="flex items-center justify-between gap-3 mb-1.5 text-[10px] font-mono text-[#8490A3]">
              <span className="uppercase tracking-wider">
                {m.role === 'user' ? 'You' : `CODEPARTNER · ${m.mode}`}
              </span>
              <div className="flex items-center gap-2 opacity-80 group-hover:opacity-100">
                {m.role === 'user' && onEditResend && !busy && (
                  <button
                    type="button"
                    title="Edit & resend"
                    onClick={() => onEditResend(m.content)}
                    className="hover:text-[#B8FF36] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" /> Edit
                  </button>
                )}
                {m.role === 'assistant' && (
                  <button
                    type="button"
                    title="Copy response"
                    onClick={() => {
                      void navigator.clipboard.writeText(m.content);
                      setCopiedMsgId(m.id);
                      setTimeout(() => setCopiedMsgId(null), 1500);
                    }}
                    className="hover:text-[#B8FF36] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedMsgId === m.id ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3" />}
                  </button>
                )}
              </div>
            </div>
            {renderFormattedText(m.content, onCopyCode, onRunCode, onOpenFile)}
          </div>
        </div>
      ))}

      {toolEvents.length > 0 && (
        <div className="rounded-xl border border-[#252D39] bg-[#0D1016] overflow-hidden">
          <button
            type="button"
            onClick={() => setToolsExpanded((v) => !v)}
            className="w-full px-3.5 py-2 flex items-center justify-between text-xs hover:bg-[#11151D] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 font-medium text-[#E8EDF5]">
              <Wrench className="w-3.5 h-3.5 text-[#245BFF]" />
              Execution Activity ({toolEvents.length} {toolEvents.length === 1 ? 'operation' : 'operations'})
              {toolEvents[toolEvents.length - 1] && (
                <span className="text-[#8490A3] font-normal">
                  · {TOOL_PHASE_LABEL[toolEvents[toolEvents.length - 1].tool_name] || toolEvents[toolEvents.length - 1].tool_name}
                </span>
              )}
            </span>
            {toolsExpanded ? <ChevronDown className="w-4 h-4 text-[#8490A3]" /> : <ChevronRight className="w-4 h-4 text-[#8490A3]" />}
          </button>
          {toolsExpanded && (
            <div className="border-t border-[#252D39] divide-y divide-[#252D39]/60 max-h-64 overflow-y-auto">
              {toolEvents.map((ev) => (
                <div key={ev.id} className="px-3.5 py-2 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[#E8EDF5]">
                      {ev.tool_name.includes('command') || ev.tool_name === 'bash' ? (
                        <Terminal className="w-3.5 h-3.5 text-[#B8FF36]" />
                      ) : (
                        <FileCode2 className="w-3.5 h-3.5 text-[#245BFF]" />
                      )}
                      {ev.tool_name}
                      {ev.args?.path && (
                        <button
                          type="button"
                          onClick={() => onOpenFile?.(String(ev.args.path))}
                          className="text-[#B8FF36] hover:underline cursor-pointer"
                        >
                          {String(ev.args.path)}
                        </button>
                      )}
                    </span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                        ev.status === 'completed'
                          ? 'bg-[#22C55E]/15 text-[#22C55E]'
                          : ev.status === 'failed'
                            ? 'bg-[#EF4444]/15 text-[#EF4444]'
                            : 'bg-[#245BFF]/15 text-[#E8EDF5]'
                      }`}
                    >
                      {ev.status} {ev.duration_ms ? `· ${ev.duration_ms}ms` : ''}
                    </span>
                  </div>
                  {(ev.output_text || ev.error_text) && (
                    <pre className="p-2 rounded bg-[#080A0F] border border-[#252D39] text-[11px] font-mono text-[#8490A3] max-h-28 overflow-auto whitespace-pre-wrap">
                      {(ev.error_text || ev.output_text).slice(0, 800)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {pendingApprovals.map((apr) => (
        <div key={apr.id} className="rounded-xl border border-[#B8FF36]/40 bg-[#171E29] p-3.5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#B8FF36]">
            <ShieldAlert className="w-4 h-4" /> Approval Required: {apr.action_type}
          </div>
          <p className="text-xs text-[#E8EDF5]">{apr.summary}</p>
          {onResolveApproval && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onResolveApproval(apr.id, true)}
                className="h-7 px-3 rounded-lg bg-[#B8FF36] text-[#080A0F] font-semibold text-xs cursor-pointer"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() => onResolveApproval(apr.id, false)}
                className="h-7 px-3 rounded-lg bg-[#080A0F] border border-[#252D39] text-[#EF4444] text-xs cursor-pointer"
              >
                Reject
              </button>
            </div>
          )}
        </div>
      ))}

      {(busy || streamingText) && (
        <div className="rounded-xl border border-[#245BFF]/40 bg-[#11151D] p-3.5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-mono text-[#B8FF36]">
            <span className="w-2 h-2 rounded-full bg-[#B8FF36] animate-pulse" />
            {agentState === 'planning'
              ? 'Analyzing project structure & planning…'
              : agentState === 'reading'
                ? 'Reading relevant files…'
                : agentState === 'editing'
                  ? 'Implementing requested changes…'
                  : agentState === 'executing'
                    ? 'Running command / build…'
                    : agentState === 'testing'
                      ? 'Validating results…'
                      : 'Thinking & generating response…'}
          </div>
          {streamingText && renderFormattedText(streamingText, onCopyCode, onRunCode, onOpenFile)}
        </div>
      )}

      {!busy && lastUserMsg && onRegenerate && messages.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onRegenerate(lastUserMsg.content)}
            className="h-7 px-2.5 rounded-lg bg-[#11151D] border border-[#252D39] hover:border-[#245BFF] text-[11px] text-[#8490A3] hover:text-[#E8EDF5] inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Regenerate last response
          </button>
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
};
