import React, { useEffect, useRef, useState } from 'react';
import { AtSign, Mic, MicOff, Paperclip, Send, Square, X } from 'lucide-react';
import type { CodePartnerModel, CodePartnerMode, CodePartnerProject } from '../../services/codepartnerApi';

export interface ComposerAttachment {
  name: string;
  mime: string;
  size: number;
  content?: string;
  base64?: string;
  active_file?: string;
}

interface CodePartnerComposerProps {
  placeholder?: string;
  mode: CodePartnerMode;
  onModeChange: (m: CodePartnerMode) => void;
  modelId: string;
  onModelChange: (id: string) => void;
  models: CodePartnerModel[];
  projects?: CodePartnerProject[];
  activeProjectId?: string;
  onSelectProject?: (id: string) => void;
  projectFiles?: string[];
  activeFile?: string;
  busy: boolean;
  onSend: (text: string, attachments: ComposerAttachment[]) => Promise<void> | void;
  onStop?: () => void;
  compact?: boolean;
  initialValue?: string;
}

const MODE_LABELS: { id: CodePartnerMode; label: string }[] = [
  { id: 'agent', label: 'Agent' },
  { id: 'plan', label: 'Plan' },
  { id: 'ask', label: 'Ask' },
  { id: 'debug', label: 'Debug' },
  { id: 'learn', label: 'Learn' },
  { id: 'review', label: 'Review' },
];

export const CodePartnerComposer: React.FC<CodePartnerComposerProps> = ({
  placeholder = 'Describe what you want to build, fix or improve...',
  mode,
  onModeChange,
  modelId,
  onModelChange,
  models,
  projects,
  activeProjectId,
  onSelectProject,
  projectFiles = [],
  activeFile = '',
  busy,
  onSend,
  onStop,
  compact = false,
  initialValue = '',
}) => {
  const [text, setText] = useState(initialValue);
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [listening, setListening] = useState(false);
  const [atQuery, setAtQuery] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (initialValue) setText(initialValue);
  }, [initialValue]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, compact ? 150 : 220)}px`;
  }, [text, compact]);

  const handleTextChange = (val: string) => {
    setText(val);
    const m = val.match(/@([A-Za-z0-9_.\-/]*)$/);
    if (m && projectFiles.length > 0) {
      setAtQuery(m[1].toLowerCase());
    } else {
      setAtQuery(null);
    }
  };

  const insertAtFile = (filePath: string) => {
    setText((prev) => prev.replace(/@([A-Za-z0-9_.\-/]*)$/, `@${filePath} `));
    setAtQuery(null);
    textareaRef.current?.focus();
  };

  const addFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    const next: ComposerAttachment[] = [];
    for (const f of Array.from(fileList).slice(0, 5)) {
      if (f.size > 1_500_000) continue;
      if (f.type.startsWith('image/')) {
        const b64 = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
          reader.readAsDataURL(f);
        });
        next.push({ name: f.name, mime: f.type, size: f.size, base64: b64 });
      } else {
        const content = await f.text();
        next.push({ name: f.name, mime: f.type || 'text/plain', size: f.size, content: content.slice(0, 60000) });
      }
    }
    if (next.length > 0) setAttachments((prev) => [...prev, ...next]);
  };

  const toggleVoice = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (ev: any) => {
      const tr = ev.results?.[0]?.[0]?.transcript || '';
      if (tr) setText((p) => (p ? `${p} ${tr}` : tr));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const submit = async () => {
    if (busy) return;
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) return;
    const payloadText = attachments.some((a) => a.content)
      ? `${trimmed}\n\n${attachments
          .filter((a) => a.content)
          .map((a) => `--- File: ${a.name} ---\n${a.content}`)
          .join('\n\n')}`
      : trimmed || 'Inspect attached files.';
    const finalAttachments = activeFile
      ? [...attachments, { name: activeFile, mime: 'text/plain', size: 0, active_file: activeFile }]
      : attachments;
    setText('');
    setAttachments([]);
    setAtQuery(null);
    await onSend(payloadText, finalAttachments);
  };

  const filteredFiles =
    atQuery !== null
      ? projectFiles.filter((f) => f.toLowerCase().includes(atQuery)).slice(0, 8)
      : [];

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void addFiles(e.dataTransfer.files);
      }}
      className={`relative rounded-xl border transition-colors bg-[#11151D] ${
        dragOver ? 'border-[#B8FF36] bg-[#171E29]' : 'border-[#252D39] focus-within:border-[#245BFF]/80'
      }`}
    >
      {atQuery !== null && filteredFiles.length > 0 && (
        <div className="absolute left-3 bottom-full mb-1.5 w-72 max-h-48 overflow-y-auto rounded-lg bg-[#171E29] border border-[#252D39] shadow-xl z-30 p-1 space-y-0.5">
          <div className="px-2 py-1 text-[10px] font-mono text-[#8490A3] uppercase">Reference file</div>
          {filteredFiles.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => insertAtFile(f)}
              className="w-full text-left px-2 py-1 rounded text-xs font-mono text-[#E8EDF5] hover:bg-[#245BFF]/20 truncate cursor-pointer"
            >
              @{f}
            </button>
          ))}
        </div>
      )}

      {attachments.length > 0 && (
        <div className="px-3 pt-2.5 flex flex-wrap gap-1.5">
          {attachments.map((att, idx) => (
            <span
              key={`${att.name}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#171E29] border border-[#252D39] text-[11px] font-mono text-[#E8EDF5]"
            >
              {att.name}
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))}
                className="text-[#8490A3] hover:text-[#EF4444] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={compact ? 2 : 3}
        value={text}
        onChange={(e) => handleTextChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder={placeholder}
        className={`w-full bg-transparent text-sm text-[#E8EDF5] placeholder-[#8490A3] focus:outline-none resize-none ${
          compact ? 'px-3 pt-2.5 pb-1.5 min-h-[54px]' : 'px-4 pt-3.5 pb-2 min-h-[84px]'
        }`}
      />

      <div className="px-2.5 pb-2.5 pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[#252D39]/60">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            title="Attach file or image"
            onClick={() => fileInputRef.current?.click()}
            className="h-7 px-2 rounded-lg bg-[#171E29] hover:border-[#245BFF] border border-[#252D39] text-[#8490A3] hover:text-[#E8EDF5] text-xs inline-flex items-center gap-1 cursor-pointer"
          >
            <Paperclip className="w-3.5 h-3.5" />
          </button>

          {projectFiles.length > 0 && (
            <button
              type="button"
              title="Reference project file (@file)"
              onClick={() => {
                setText((p) => `${p}${p && !p.endsWith(' ') ? ' ' : ''}@`);
                setAtQuery('');
                textareaRef.current?.focus();
              }}
              className="h-7 px-2 rounded-lg bg-[#171E29] hover:border-[#245BFF] border border-[#252D39] text-[#8490A3] hover:text-[#E8EDF5] text-xs inline-flex items-center cursor-pointer"
            >
              <AtSign className="w-3.5 h-3.5" />
            </button>
          )}

          {speechSupported && (
            <button
              type="button"
              title={listening ? 'Stop voice input' : 'Voice input'}
              onClick={toggleVoice}
              className={`h-7 px-2 rounded-lg border text-xs inline-flex items-center cursor-pointer ${
                listening
                  ? 'bg-[#B8FF36]/15 border-[#B8FF36] text-[#B8FF36]'
                  : 'bg-[#171E29] border-[#252D39] text-[#8490A3] hover:text-[#E8EDF5]'
              }`}
            >
              {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
          )}

          <select
            aria-label="Agent Mode"
            value={mode}
            onChange={(e) => onModeChange(e.target.value as CodePartnerMode)}
            className="h-7 px-2 rounded-lg bg-[#171E29] border border-[#252D39] text-xs text-[#E8EDF5] focus:outline-none focus:border-[#245BFF]"
          >
            {MODE_LABELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            aria-label="AI Model"
            value={modelId}
            onChange={(e) => onModelChange(e.target.value)}
            className="h-7 px-2 max-w-[190px] rounded-lg bg-[#171E29] border border-[#252D39] text-xs text-[#E8EDF5] focus:outline-none focus:border-[#245BFF]"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} {!m.available ? '(Needs key)' : ''}
              </option>
            ))}
          </select>

          {projects && onSelectProject && (
            <select
              aria-label="Project Context"
              value={activeProjectId || ''}
              onChange={(e) => onSelectProject(e.target.value)}
              className="h-7 px-2 max-w-[160px] rounded-lg bg-[#171E29] border border-[#252D39] text-xs text-[#8490A3] focus:outline-none focus:border-[#245BFF]"
            >
              <option value="">No project (Quick)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {text && !busy && (
            <button
              type="button"
              onClick={() => setText('')}
              className="h-7 px-2 rounded-lg text-[11px] text-[#8490A3] hover:text-[#E8EDF5] cursor-pointer"
            >
              Clear
            </button>
          )}
          {busy && onStop ? (
            <button
              type="button"
              onClick={onStop}
              className="h-8 px-3 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/50 text-[#EF4444] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" /> Stop
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || (!text.trim() && attachments.length === 0)}
              onClick={() => void submit()}
              className="h-8 px-3.5 rounded-lg bg-[#B8FF36] hover:bg-[#c8ff62] text-[#080A0F] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
