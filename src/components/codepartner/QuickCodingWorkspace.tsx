import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  Bug,
  Check,
  Copy,
  FileCode2,
  FolderOpen,
  Gauge,
  Paperclip,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  TestTube2,
  Wrench,
} from 'lucide-react';
import {
  codepartnerApi,
  type CodePartnerMessage,
  type CodePartnerMode,
  type CodePartnerSession,
  type CodePartnerStatusPayload,
} from '../../services/codepartnerApi';

interface QuickCodingWorkspaceProps {
  status: CodePartnerStatusPayload;
  session: CodePartnerSession | null;
  messages: CodePartnerMessage[];
  agentState: string;
  busy: boolean;
  onSelectSession: (sessionId: string) => void;
  onNewSession: (mode?: CodePartnerMode) => Promise<CodePartnerSession>;
  onSendPrompt: (opts: {
    text: string;
    mode: CodePartnerMode;
    modelId: string;
    learningHints: boolean;
    attachments: { name: string; type: string; size: number; content?: string }[];
  }) => Promise<void>;
  onCancel: () => void;
  onTransitionToIde: (code: string, language: string) => Promise<void>;
}

interface ParsedBlock {
  kind: 'text' | 'code';
  lang?: string;
  value: string;
}

function parseMarkdownBlocks(raw: string): ParsedBlock[] {
  const blocks: ParsedBlock[] = [];
  const regex = /```([a-zA-Z0-9_+#.-]*)\r?\n([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    if (match.index > last) {
      blocks.push({ kind: 'text', value: raw.slice(last, match.index) });
    }
    blocks.push({ kind: 'code', lang: (match[1] || 'python').toLowerCase(), value: match[2].trimEnd() });
    last = regex.lastIndex;
  }
  if (last < raw.length) {
    blocks.push({ kind: 'text', value: raw.slice(last) });
  }
  return blocks;
}

export const QuickCodingWorkspace: React.FC<QuickCodingWorkspaceProps> = ({
  status,
  session,
  messages,
  agentState,
  busy,
  onSelectSession,
  onNewSession,
  onSendPrompt,
  onCancel,
  onTransitionToIde,
}) => {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<CodePartnerMode>(session?.mode || 'ask');
  const [modelId, setModelId] = useState<string>(
    session?.model_id ||
      status.readiness.models.find((m) => m.available)?.id ||
      'gemini/gemini-3.5-flash-lite'
  );
  const [learningHints, setLearningHints] = useState(status.preferences.learning_hints);
  const [attachments, setAttachments] = useState<{ name: string; type: string; size: number; content?: string }[]>([]);

  // Interactive Sandbox Code Runner state
  const [runnerLang, setRunnerLang] = useState('python');
  const [runnerCode, setRunnerCode] = useState('def fibonacci(n: int) -> list[int]:\n    a, b = 0, 1\n    res = []\n    for _ in range(n):\n        res.append(a)\n        a, b = b, a + b\n    return res\n\nprint("First 8 Fibonacci:", fibonacci(8))');
  const [runnerStdin, setRunnerStdin] = useState('');
  const [execResult, setExecResult] = useState<{
    ok: boolean;
    stdout: string;
    stderr: string;
    exit_code: number;
    duration_ms: number;
    runtime?: string;
    preview_html?: string;
  } | null>(null);
  const [running, setRunning] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (session?.mode) setMode(session.mode);
    if (session?.model_id) setModelId(session.model_id);
  }, [session?.id]);

  // Automatically populate runner when AI generates a runnable code block
  useEffect(() => {
    const lastAi = [...messages].reverse().find((m) => m.role === 'assistant');
    if (!lastAi) return;
    const codeBlock = parseMarkdownBlocks(lastAi.content).find((b) => b.kind === 'code' && b.value.trim());
    if (codeBlock) {
      setRunnerCode(codeBlock.value);
      const langMap: Record<string, string> = { py: 'python', python: 'python', js: 'javascript', javascript: 'javascript', ts: 'typescript', typescript: 'typescript', java: 'java', sql: 'sql', html: 'html', css: 'css', c: 'c', cpp: 'cpp' };
      if (codeBlock.lang && langMap[codeBlock.lang]) setRunnerLang(langMap[codeBlock.lang]);
    }
  }, [messages.length]);

  const handleRunCode = async (lang = runnerLang, code = runnerCode) => {
    if (!code.trim() || running) return;
    setRunning(true);
    try {
      const res = await codepartnerApi.quickExecute({ language: lang, code, stdin: runnerStdin });
      setExecResult(res);
    } catch (e) {
      setExecResult({ ok: false, stdout: '', stderr: (e as Error).message, exit_code: 1, duration_ms: 0 });
    } finally {
      setRunning(false);
    }
  };

  const handleAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 4);
    const out: typeof attachments = [];
    for (const f of files) {
      if (f.size > 200_000) continue;
      out.push({ name: f.name, type: f.type || 'text/plain', size: f.size, content: (await f.text()).slice(0, 20000) });
    }
    setAttachments((p) => [...p, ...out]);
    e.target.value = '';
  };

  const sendWithTransform = async (prefixPrompt: string) => {
    if (busy) return;
    const text = `${prefixPrompt}\n\n\`\`\`${runnerLang}\n${runnerCode}\n\`\`\``;
    await onSendPrompt({ text, mode, modelId, learningHints, attachments });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || busy) return;
    const full = attachments.length
      ? `${input.trim()}\n\n${attachments.map((a) => `--- File: ${a.name} ---\n${a.content || ''}`).join('\n\n')}`
      : input.trim();
    const txt = input;
    setInput('');
    try {
      await onSendPrompt({ text: full, mode, modelId, learningHints, attachments });
      setAttachments([]);
    } catch {
      setInput(txt);
    }
  };

  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');

  return (
    <div className="h-[calc(100vh-170px)] min-h-[620px] flex flex-col lg:flex-row bg-[#080A0F] text-[#E8EDF5]">
      {/* LEFT CONVERSATION SIDEBAR */}
      <aside className="hidden xl:flex w-64 shrink-0 flex-col border-r border-[#252D39] bg-[#11151D] p-3 space-y-3">
        <button
          type="button"
          onClick={() => void onNewSession(mode)}
          className="h-9 px-3 rounded-xl bg-[#245BFF] hover:bg-[#1E4FE0] text-white text-xs font-semibold cursor-pointer"
        >
          + New Coding Thread
        </button>
        <div className="flex-1 overflow-y-auto space-y-1.5">
          {status.sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectSession(s.id)}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer ${
                s.id === session?.id
                  ? 'bg-[#171E29] border-[#245BFF]/70 text-[#E8EDF5]'
                  : 'bg-transparent border-transparent hover:bg-[#171E29]/60 text-[#8490A3]'
              }`}
            >
              <p className="font-medium truncate">{s.title}</p>
              <p className="text-[10px] font-mono opacity-80">{s.mode} · {s.workspace_kind}</p>
            </button>
          ))}
        </div>
      </aside>

      {/* CENTER CONVERSATION PANE */}
      <section className="flex-1 min-w-0 flex flex-col border-b lg:border-b-0 lg:border-r border-[#252D39]">
        <div className="px-4 py-2.5 border-b border-[#252D39] bg-[#11151D] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Quick Coding Mode" value={mode} onChange={(e) => setMode(e.target.value as CodePartnerMode)} className="h-8 px-2 rounded-lg bg-[#080A0F] border border-[#252D39] text-[#E8EDF5]">
              <option value="ask">Ask</option>
              <option value="learn">Learn (Hints)</option>
              <option value="debug">Debug</option>
              <option value="review">Review</option>
              <option value="plan">Plan</option>
              <option value="agent">Agent</option>
            </select>
            <select aria-label="Quick Coding Model" value={modelId} onChange={(e) => setModelId(e.target.value)} className="h-8 px-2 rounded-lg bg-[#080A0F] border border-[#252D39] text-[#E8EDF5]">
              {status.readiness.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} {!m.available ? '(Needs key)' : ''}
                </option>
              ))}
            </select>
            {mode === 'learn' && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#B8FF36] cursor-pointer">
                <input type="checkbox" checked={learningHints} onChange={(e) => setLearningHints(e.target.checked)} />
                <BookOpen className="w-3.5 h-3.5" /> Step hints
              </label>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-[#8490A3]">State: {agentState}</span>
            {lastUserMsg && !busy && (
              <button
                type="button"
                onClick={() => void onSendPrompt({ text: lastUserMsg.content, mode, modelId, learningHints, attachments: [] })}
                className="h-7 px-2.5 rounded-lg bg-[#171E29] border border-[#252D39] hover:border-[#245BFF] text-[11px] inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Regenerate
              </button>
            )}
            <button
              type="button"
              onClick={() => void onTransitionToIde(runnerCode, runnerLang)}
              className="h-7 px-2.5 rounded-lg bg-[#245BFF]/20 border border-[#245BFF]/60 hover:bg-[#245BFF]/30 text-[11px] text-[#E8EDF5] inline-flex items-center gap-1 cursor-pointer"
            >
              <FolderOpen className="w-3 h-3 text-[#B8FF36]" /> Open in IDE
            </button>
          </div>
        </div>

        {/* MESSAGES */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2 text-[#8490A3]">
              <Sparkles className="w-8 h-8 text-[#245BFF]" />
              <p className="text-sm font-medium text-[#E8EDF5]">Quick Coding & Live Sandbox</p>
              <p className="text-xs">Ask programming questions, generate Python/Java/JS/TS/SQL/HTML code, execute snippets with real output, or switch seamlessly into the full IDE.</p>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm space-y-2 border ${
                    m.role === 'user'
                      ? 'bg-[#245BFF]/15 border-[#245BFF]/45 text-[#E8EDF5]'
                      : 'bg-[#11151D] border-[#252D39] text-[#E8EDF5]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 text-[10px] font-mono text-[#8490A3]">
                    <span>{m.role === 'user' ? 'YOU' : `CODEPARTNER · ${m.mode || mode}`}</span>
                    <span>{m.tokens_out > 0 ? `${m.tokens_out} tok` : ''}</span>
                  </div>
                  {parseMarkdownBlocks(m.content).map((blk, i) =>
                    blk.kind === 'text' ? (
                      <div key={i} className="whitespace-pre-wrap leading-relaxed text-[13px]">{blk.value}</div>
                    ) : (
                      <div key={i} className="rounded-xl overflow-hidden border border-[#252D39] bg-[#080A0F]">
                        <div className="px-3 py-1.5 bg-[#171E29] border-b border-[#252D39] flex items-center justify-between text-[11px] font-mono">
                          <span className="text-[#B8FF36]">{blk.lang || 'code'}</span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRunnerCode(blk.value);
                                if (blk.lang) setRunnerLang(blk.lang === 'py' ? 'python' : blk.lang);
                              }}
                              className="text-[#8490A3] hover:text-[#E8EDF5] cursor-pointer"
                            >
                              Load in Runner
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(blk.value);
                                setCopiedId(`${m.id}-${i}`);
                                setTimeout(() => setCopiedId(''), 1200);
                              }}
                              className="inline-flex items-center gap-1 text-[#8490A3] hover:text-[#E8EDF5] cursor-pointer"
                            >
                              {copiedId === `${m.id}-${i}` ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3" />}
                              {copiedId === `${m.id}-${i}` ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>
                        <pre className="p-3 overflow-x-auto text-xs font-mono text-[#E8EDF5] leading-5">{blk.value}</pre>
                      </div>
                    )
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* PROMPT INPUT */}
        <form onSubmit={handleSubmit} className="p-3 border-t border-[#252D39] bg-[#11151D] space-y-2">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {attachments.map((a, idx) => (
                <span key={idx} className="px-2 py-0.5 rounded bg-[#171E29] border border-[#252D39]">
                  {a.name}
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input ref={fileRef} type="file" multiple accept=".py,.js,.ts,.java,.sql,.html,.css,.txt,.md,.json" className="hidden" onChange={handleAttach} />
            <button type="button" onClick={() => fileRef.current?.click()} aria-label="Attach code file" className="h-10 px-3 rounded-xl bg-[#171E29] border border-[#252D39] hover:border-[#245BFF] cursor-pointer">
              <Paperclip className="w-4 h-4 text-[#8490A3]" />
            </button>
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void handleSubmit(e);
              }}
              placeholder="Ask a coding question, request code, or paste an error..."
              className="flex-1 resize-none rounded-xl bg-[#080A0F] border border-[#252D39] focus:border-[#245BFF] px-3 py-2 text-xs text-[#E8EDF5] focus:outline-none"
            />
            {busy ? (
              <button type="button" onClick={onCancel} className="h-10 px-4 rounded-xl bg-[#EF4444] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                <Square className="w-3.5 h-3.5" /> Stop
              </button>
            ) : (
              <button type="submit" disabled={!input.trim()} className="h-10 px-4 rounded-xl bg-[#245BFF] hover:bg-[#1E4FE0] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            )}
          </div>
        </form>
      </section>

      {/* RIGHT LIVE CODE SANDBOX & ACTIONS */}
      <section className="w-full lg:w-[46%] shrink-0 flex flex-col bg-[#080A0F]">
        <div className="px-4 py-2.5 border-b border-[#252D39] bg-[#11151D] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-[#B8FF36]" />
            <select aria-label="Execution language" value={runnerLang} onChange={(e) => setRunnerLang(e.target.value)} className="h-8 px-2 rounded-lg bg-[#080A0F] border border-[#252D39] text-xs text-[#E8EDF5]">
              <option value="python">Python</option>
              <option value="javascript">JavaScript (Node)</option>
              <option value="typescript">TypeScript (tsx)</option>
              <option value="java">Java (JDK)</option>
              <option value="sql">SQL (SQLite)</option>
              <option value="html">HTML / CSS Preview</option>
              <option value="c">C</option>
              <option value="cpp">C++</option>
            </select>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunCode()}
            className="h-8 px-3.5 rounded-lg bg-[#B8FF36] hover:bg-[#c8ff62] text-[#080A0F] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" /> {running ? 'Running…' : 'Run Code'}
          </button>
        </div>

        {/* AI CODE ACTIONS BAR */}
        <div className="px-3 py-2 border-b border-[#252D39] bg-[#11151D]/60 flex flex-wrap gap-1.5 text-[11px]">
          <button type="button" disabled={busy} onClick={() => void sendWithTransform('Explain what this code does step-by-step:')} className="px-2.5 py-1 rounded bg-[#171E29] hover:border-[#245BFF] border border-[#252D39] inline-flex items-center gap-1 cursor-pointer">
            <BookOpen className="w-3 h-3 text-[#245BFF]" /> Explain
          </button>
          <button type="button" disabled={busy} onClick={() => void sendWithTransform('Debug any bugs or edge cases in this code:')} className="px-2.5 py-1 rounded bg-[#171E29] hover:border-[#245BFF] border border-[#252D39] inline-flex items-center gap-1 cursor-pointer">
            <Bug className="w-3 h-3 text-[#EF4444]" /> Debug
          </button>
          <button type="button" disabled={busy} onClick={() => void sendWithTransform('Optimize this algorithm and explain time/space complexity:')} className="px-2.5 py-1 rounded bg-[#171E29] hover:border-[#245BFF] border border-[#252D39] inline-flex items-center gap-1 cursor-pointer">
            <Gauge className="w-3 h-3 text-[#B8FF36]" /> Optimize & Complexity
          </button>
          <button type="button" disabled={busy} onClick={() => void sendWithTransform('Generate comprehensive unit test cases for this code:')} className="px-2.5 py-1 rounded bg-[#171E29] hover:border-[#245BFF] border border-[#252D39] inline-flex items-center gap-1 cursor-pointer">
            <TestTube2 className="w-3 h-3 text-[#22C55E]" /> Tests
          </button>
          <button type="button" disabled={busy} onClick={() => void sendWithTransform('Convert this code cleanly into Python / TypeScript (whichever is the alternate language):')} className="px-2.5 py-1 rounded bg-[#171E29] hover:border-[#245BFF] border border-[#252D39] inline-flex items-center gap-1 cursor-pointer">
            <ArrowRightLeft className="w-3 h-3 text-[#8490A3]" /> Convert
          </button>
          <button type="button" disabled={busy} onClick={() => void sendWithTransform('Refactor for readability and production safety:')} className="px-2.5 py-1 rounded bg-[#171E29] hover:border-[#245BFF] border border-[#252D39] inline-flex items-center gap-1 cursor-pointer">
            <Wrench className="w-3 h-3 text-[#8490A3]" /> Refactor
          </button>
        </div>

        <textarea
          aria-label="Editable code sandbox"
          value={runnerCode}
          onChange={(e) => setRunnerCode(e.target.value)}
          spellCheck={false}
          className="flex-1 p-3.5 bg-[#080A0F] font-mono text-xs text-[#E8EDF5] focus:outline-none resize-none leading-5"
        />

        <div className="border-t border-[#252D39] bg-[#11151D] p-3 space-y-2 max-h-[260px] overflow-y-auto">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono text-[#8490A3]">
              EXECUTION OUTPUT {execResult ? `· exit=${execResult.exit_code} · ${execResult.duration_ms}ms · ${execResult.runtime || runnerLang}` : ''}
            </span>
            <input
              value={runnerStdin}
              onChange={(e) => setRunnerStdin(e.target.value)}
              placeholder="Optional stdin..."
              className="h-6 px-2 rounded bg-[#080A0F] border border-[#252D39] text-[11px] font-mono w-36"
            />
          </div>
          {execResult?.preview_html ? (
            <iframe
              title="Quick HTML Preview"
              sandbox="allow-scripts"
              srcDoc={execResult.preview_html}
              className="w-full h-40 rounded-lg bg-white border border-[#252D39]"
            />
          ) : (
            <pre className="p-2.5 rounded-lg bg-[#080A0F] border border-[#252D39] font-mono text-xs whitespace-pre-wrap text-[#E8EDF5]">
              {execResult
                ? `${execResult.stdout}${execResult.stderr ? `\n[stderr]\n${execResult.stderr}` : ''}`.trim() || '(no output)'
                : 'Click "Run Code" to execute in the isolated backend runtime.'}
            </pre>
          )}
        </div>
      </section>
    </div>
  );
};
