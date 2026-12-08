import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';
import { HolographicAssistant } from '../HolographicAssistant';
import type { AiChatMessage } from '../RightAiPanel';

interface OmnitrixAiConsoleViewProps {
  messages: AiChatMessage[];
  isThinking: boolean;
  onSendMessage: (prompt: string) => Promise<void>;
  glowIntensity: number;
}

const SUGGESTED_PROMPTS = [
  'Compare Heatblast and Diamondhead combat advantages',
  'How does the Omnitrix Codon Stream store DNA?',
  'Explain Alien X consensus mechanics',
  'Recommend the best alien for high-speed reconnaissance',
];

export const OmnitrixAiConsoleView: React.FC<OmnitrixAiConsoleViewProps> = ({
  messages,
  isThinking,
  onSendMessage,
  glowIntensity,
}) => {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isThinking) return;
    setDraft('');
    soundEngine.playTick();
    await onSendMessage(trimmed);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Left Hologram & Quick Prompts */}
      <div className="lg:col-span-4 rounded-2xl border border-[#006BFF]/35 bg-[#050A14]/90 p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="font-display text-xs tracking-widest text-white">NEURAL CORE</span>
            <span className="font-mono-tech text-xs text-[#B7FF00]">
              {isThinking ? '● Processing' : '● Online'}
            </span>
          </div>
          <HolographicAssistant
            variant="panel"
            isThinking={isThinking}
            accentIntensity={glowIntensity}
          />
        </div>

        <div className="space-y-2 mt-3">
          <p className="text-[11px] font-display tracking-wider text-[#9FB3CE] uppercase">
            Quick Diagnostics
          </p>
          {SUGGESTED_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={isThinking}
              onClick={() => {
                soundEngine.playTick();
                onSendMessage(q);
              }}
              className="w-full text-left px-3 py-2 rounded-xl bg-[#081224] border border-[#006BFF]/30 hover:border-[#B7FF00]/70 text-xs text-[#D7E4F8] transition-colors cursor-pointer disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Right Full Conversation Console */}
      <div className="lg:col-span-8 rounded-2xl border border-[#006BFF]/35 bg-[#060C18]/85 p-5 flex flex-col h-[460px]">
        <div className="flex-1 overflow-y-auto omni-scroll pr-2 space-y-3">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-[#006BFF]/25 border border-[#006BFF]/60 text-white'
                    : msg.isError
                      ? 'bg-rose-950/40 border border-rose-500/50 text-rose-200'
                      : 'bg-[#091224]/90 border border-[#B7FF00]/30 text-[#E5EEFB]'
                }`}
              >
                <span className="block font-mono-tech text-[10px] mb-1 opacity-75">
                  {msg.role === 'user' ? 'WIELDER' : 'OMNITRIX AI'}
                </span>
                <p className="whitespace-pre-wrap">{msg.text}</p>
              </div>
            </div>
          ))}
          {isThinking && (
            <div className="flex justify-start">
              <div className="rounded-2xl px-4 py-3 bg-[#091224]/90 border border-[#B7FF00]/35 text-xs font-mono-tech text-[#B7FF00]">
                Synthesizing galactic telemetry...
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={handleSubmit} className="mt-4 relative flex items-center">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask Omnitrix AI anything..."
            disabled={isThinking}
            className="w-full h-12 pl-5 pr-14 rounded-full bg-[#040811] border border-[#006BFF]/45 text-sm text-white placeholder:text-[#8499B8] focus:outline-none focus:border-[#B7FF00]/80"
          />
          <button
            type="submit"
            disabled={isThinking || !draft.trim()}
            aria-label="Send message"
            className="absolute right-2 w-9 h-9 rounded-full bg-[#B7FF00] text-[#030407] flex items-center justify-center shadow-[0_0_16px_rgba(183,255,0,0.65)] hover:bg-[#CAFF4D] disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-4 h-4 stroke-[2.3]" />
          </button>
        </form>
      </div>
    </div>
  );
};
