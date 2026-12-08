import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  MessageSquarePlus,
  Paperclip,
  RotateCcw,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import {
  OmniGlassPanel,
  OmniMetalButton,
  OmniSearch,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';
import { omnitrixApi } from '../services/omnitrixApi';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { ChatAttachment, ChatMessage } from '../types/os';

const CodeBlockWithCopy: React.FC<{ code: string; lang: string }> = ({ code, lang }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-2 rounded-xl overflow-hidden border border-[#008CFF]/35 bg-[#030506]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#0A111A] border-b border-white/10 text-[10px] font-mono-tech text-[#94A4AE]">
        <span>{lang || 'code'}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(code);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          }}
          className="inline-flex items-center gap-1 text-[#B6FF12] hover:text-white cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[11.5px] font-mono-tech text-[#D7E6F5] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const MarkdownContent: React.FC<{ text: string }> = ({ text }) => {
  const segments = useMemo(() => {
    const parts: { type: 'text' | 'code'; content: string; lang?: string }[] = [];
    const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > last) {
        parts.push({ type: 'text', content: text.slice(last, match.index) });
      }
      parts.push({ type: 'code', lang: match[1], content: match[2].trimEnd() });
      last = regex.lastIndex;
    }
    if (last < text.length) {
      parts.push({ type: 'text', content: text.slice(last) });
    }
    return parts;
  }, [text]);

  return (
    <div className="space-y-2 text-[13px] leading-relaxed text-[#F2F6F8]">
      {segments.map((seg, i) =>
        seg.type === 'code' ? (
          <CodeBlockWithCopy key={i} code={seg.content} lang={seg.lang ?? ''} />
        ) : (
          <div key={i} className="whitespace-pre-wrap break-words">
            {seg.content}
          </div>
        )
      )}
    </div>
  );
};

export const MainChatPage: React.FC = () => {
  const {
    chatThreads,
    activeThreadId,
    setActiveThreadId,
    createChatThread,
    updateChatThread,
    deleteChatThread,
    recordMeasuredUsage,
  } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const [threadSearch, setThreadSearch] = useState('');
  const [composer, setComposer] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const activeThread =
    chatThreads.find((t) => t.id === activeThreadId) ?? chatThreads[0];

  const filteredThreads = chatThreads.filter((t) =>
    t.title.toLowerCase().includes(threadSearch.trim().toLowerCase())
  );

  const sendMessage = async (promptText: string, baseMessages?: ChatMessage[]) => {
    if (!promptText.trim() || !activeThread) return;
    const threadId = activeThread.id;
    const historySource = baseMessages ?? activeThread.messages;

    const userMsg: ChatMessage = {
      id: `m-${Date.now()}`,
      role: 'user',
      text: promptText.trim(),
      createdAt: new Date().toISOString(),
      attachments: pendingAttachments.length > 0 ? [...pendingAttachments] : undefined,
    };

    const assistantId = `m-a-${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      createdAt: new Date().toISOString(),
      model: activeThread.model,
    };

    const nextTitle =
      historySource.length === 0
        ? promptText.trim().slice(0, 34) + (promptText.trim().length > 34 ? '…' : '')
        : activeThread.title;

    updateChatThread(threadId, (t) => ({
      ...t,
      title: nextTitle,
      updatedAt: new Date().toISOString(),
      messages: [...historySource, userMsg, assistantPlaceholder],
    }));

    const attachmentsSnapshot = [...pendingAttachments];
    setPendingAttachments([]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const started = Date.now();
    let accumulated = '';

    try {
      await omnitrixApi.streamChat({
        message: promptText.trim(),
        history: historySource.map((m) => ({ role: m.role, text: m.text })),
        model: activeThread.model,
        attachments: attachmentsSnapshot.map((a) => ({ name: a.name, content: a.content })),
        signal: controller.signal,
        onDelta: (delta) => {
          accumulated += delta;
          updateChatThread(threadId, (t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantId ? { ...m, text: accumulated } : m
            ),
          }));
        },
      });

      recordMeasuredUsage(
        Math.ceil((promptText.length + accumulated.length) / 4),
        Date.now() - started
      );
    } catch (err: unknown) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Streaming failed.';
        updateChatThread(threadId, (t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.id === assistantId ? { ...m, text: msg, isError: true } : m
          ),
        }));
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleFileAttach = async (files: FileList | null) => {
    if (!files) return;
    const added: ChatAttachment[] = [];
    for (const f of Array.from(files).slice(0, 3)) {
      const content = await f.text().catch(() => '[Binary file]');
      added.push({
        id: `att-${Date.now()}-${f.name}`,
        name: f.name,
        sizeBytes: f.size,
        mimeType: f.type || 'text/plain',
        content: content.slice(0, 12000),
      });
    }
    setPendingAttachments((prev) => [...prev, ...added]);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[250px_1fr_250px] gap-4 items-stretch min-h-[72vh]">
      {/* LEFT: Conversation History */}
      <OmniGlassPanel className="p-4 flex flex-col gap-3">
        <OmniMetalButton
          variant="lime"
          className="w-full"
          onClick={() => createChatThread()}
        >
          <MessageSquarePlus className="w-4 h-4" /> New Conversation
        </OmniMetalButton>
        <OmniSearch
          value={threadSearch}
          onChange={setThreadSearch}
          placeholder="Search threads..."
        />
        <div className="flex-1 overflow-y-auto omni-scroll space-y-1.5 max-h-[54vh]">
          {filteredThreads.map((t) => {
            const active = t.id === activeThread?.id;
            return (
              <div
                key={t.id}
                className={`group rounded-xl p-2.5 border transition-colors ${
                  active
                    ? 'bg-[#102026] border-[#B6FF12]/55'
                    : 'bg-[#080C10]/80 border-white/8 hover:border-[#008CFF]/45'
                }`}
              >
                {renamingId === t.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      updateChatThread(t.id, (cur) => ({
                        ...cur,
                        title: renameDraft.trim() || cur.title,
                      }));
                      setRenamingId(null);
                    }}
                  >
                    <input
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => setRenamingId(null)}
                      className="w-full px-2 py-1 rounded bg-[#030506] border border-[#008CFF] text-xs text-white"
                    />
                  </form>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveThreadId(t.id)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <p className="text-xs font-medium text-[#F2F6F8] truncate">{t.title}</p>
                      <p className="text-[10px] font-mono-tech text-[#94A4AE]">
                        {t.messages.length} msgs
                      </p>
                    </button>
                    <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100">
                      <button
                        type="button"
                        aria-label="Rename thread"
                        onClick={() => {
                          setRenamingId(t.id);
                          setRenameDraft(t.title);
                        }}
                        className="p-1 text-[#94A4AE] hover:text-white cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete thread"
                        onClick={() => deleteChatThread(t.id)}
                        className="p-1 text-[#94A4AE] hover:text-[#FF4545] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </OmniGlassPanel>

      {/* CENTER: Conversation Stream & Composer */}
      <OmniGlassPanel className="p-5 flex flex-col justify-between min-h-[70vh]">
        <div className="flex-1 overflow-y-auto omni-scroll pr-1 space-y-4">
          {activeThread?.messages.length === 0 ? (
            <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center px-4">
              <div className="w-20 h-20 rounded-full omni-orb-capsule-active border border-[#B6FF12]/70 flex items-center justify-center mb-4 animate-omni-float">
                <div className="w-8 h-8 rounded-full bg-[#B6FF12]/80 blur-[1px] shadow-[0_0_24px_#B6FF12]" />
              </div>
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-wider text-[#F2F6F8]">
                Your intelligence. Your possibilities.
              </h1>
              <p className="text-xs text-[#94A4AE] mt-2 max-w-md">
                Conversational productivity workspace powered by Gemini streaming. Attach code, notes, or specs to analyze together.
              </p>
            </div>
          ) : (
            activeThread?.messages.map((msg, idx) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 border ${
                    msg.role === 'user'
                      ? 'bg-[#09182D]/90 border-[#008CFF]/50 text-[#F2F6F8]'
                      : msg.isError
                        ? 'bg-[#24090B]/85 border-[#FF4545]/50 text-[#FFD0D0]'
                        : 'bg-[#080C10]/90 border-white/12'
                  }`}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {msg.attachments.map((att) => (
                        <span
                          key={att.id}
                          className="px-2 py-0.5 rounded bg-[#101820] border border-[#58DFFF]/40 text-[10px] font-mono-tech text-[#58DFFF]"
                        >
                          {att.name}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.role === 'assistant' ? (
                    msg.text ? (
                      <MarkdownContent text={msg.text} />
                    ) : (
                      <span className="text-xs font-mono-tech text-[#B6FF12]">
                        Streaming response...
                      </span>
                    )
                  ) : (
                    <p className="text-[13px] whitespace-pre-wrap">{msg.text}</p>
                  )}

                  <div className="mt-2 pt-1.5 border-t border-white/8 flex items-center gap-3 text-[10px] font-mono-tech text-[#94A4AE]">
                    <span>{msg.model ?? activeThread.model}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(msg.text);
                        pushToast('Copied message to clipboard.', 'green');
                      }}
                      className="hover:text-[#B6FF12] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                    {msg.role === 'user' && !isStreaming && (
                      <button
                        type="button"
                        onClick={() => setComposer(msg.text)}
                        className="hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                    )}
                    {msg.role === 'assistant' &&
                      idx === activeThread.messages.length - 1 &&
                      !isStreaming && (
                        <button
                          type="button"
                          onClick={() => {
                            const prevUser = [...activeThread.messages]
                              .slice(0, idx)
                              .reverse()
                              .find((m) => m.role === 'user');
                            if (prevUser) {
                              void sendMessage(prevUser.text, activeThread.messages.slice(0, idx - 1));
                            }
                          }}
                          className="hover:text-[#B6FF12] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Regenerate
                        </button>
                      )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pending Attachment Chips + Curved-Glass Composer */}
        <div className="mt-4 pt-3 border-t border-white/10">
          {pendingAttachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {pendingAttachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#101820] border border-[#008CFF]/45 text-[11px] font-mono-tech text-[#58DFFF]"
                >
                  {att.name}
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((p) => p.filter((x) => x.id !== att.id))
                    }
                    className="text-[#94A4AE] hover:text-white cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const text = composer;
              setComposer('');
              void sendMessage(text);
            }}
            className="flex items-center gap-2 p-1.5 rounded-2xl bg-[#080C10]/95 border border-[#008CFF]/45 shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)]"
          >
            <label
              title="Attach text/code file"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#94A4AE] hover:text-[#B6FF12] hover:bg-[#101820] cursor-pointer shrink-0"
            >
              <Paperclip className="w-4 h-4" />
              <input
                type="file"
                accept=".txt,.md,.json,.csv,.ts,.tsx,.py,.js"
                multiple
                className="hidden"
                onChange={(e) => void handleFileAttach(e.target.files)}
              />
            </label>
            <input
              type="text"
              value={composer}
              onChange={(e) => setComposer(e.target.value)}
              placeholder="Ask anything or paste code for analysis..."
              className="flex-1 bg-transparent text-xs sm:text-sm text-[#F2F6F8] placeholder:text-[#94A4AE] focus:outline-none px-2"
            />
            {isStreaming ? (
              <OmniMetalButton
                variant="danger"
                onClick={() => abortRef.current?.abort()}
              >
                <Square className="w-3.5 h-3.5" /> Stop
              </OmniMetalButton>
            ) : (
              <OmniMetalButton type="submit" variant="lime" disabled={!composer.trim()}>
                <Send className="w-3.5 h-3.5" /> Send
              </OmniMetalButton>
            )}
          </form>
        </div>
      </OmniGlassPanel>

      {/* RIGHT: Model & Context Configuration */}
      <OmniGlassPanel className="p-4 space-y-4 text-xs">
        <div>
          <h2 className="font-display text-[11px] font-semibold tracking-[0.18em] text-[#F2F6F8] uppercase mb-2">
            Model Selector
          </h2>
          <select
            value={activeThread?.model ?? 'gemini-4-hydrogen'}
            onChange={(e) => {
              const nextModel = e.target.value as 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
              if (activeThread) {
                updateChatThread(activeThread.id, (t) => ({ ...t, model: nextModel }));
              }
            }}
            className="w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs text-[#F2F6F8]"
          >
            <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Balanced)</option>
            <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (Fast)</option>
          </select>
        </div>

        <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10 space-y-2">
          <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
            Safety Boundary
          </p>
          <OmniStatusIndicator label="Conversational Only" tone="blue" />
          <p className="text-[11px] text-[#94A4AE] leading-relaxed">
            Main Chatbot prioritizes Markdown clarity and code analysis. Local device control is disabled here—use DANER for action plans.
          </p>
        </div>
      </OmniGlassPanel>
    </div>
  );
};
