import React, { useState } from 'react';
import { Maximize2, Send } from 'lucide-react';
import { soundEngine } from '../utils/soundEngine';
import { HolographicAssistant } from './HolographicAssistant';
import { AlienHeadIcon, DnaHelixIcon, TargetMissionIcon } from './OmnitrixIcons';
import type { OmnitrixSectionId } from '../data/omnitrixData';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isError?: boolean;
}

interface RightAiPanelProps {
  messages: AiChatMessage[];
  isThinking: boolean;
  onSendMessage: (prompt: string) => Promise<void>;
  onExpandConsole: () => void;
  onQuickNavigate: (sectionId: OmnitrixSectionId) => void;
  glowIntensity: number;
}

export const RightAiPanel: React.FC<RightAiPanelProps> = ({
  messages,
  isThinking,
  onSendMessage,
  onExpandConsole,
  onQuickNavigate,
  glowIntensity,
}) => {
  const [input, setInput] = useState('');

  const hasUserInteracted = messages.some((m) => m.role === 'user');
  const latestAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isThinking) return;
    setInput('');
    soundEngine.playTick();
    await onSendMessage(trimmed);
  };

  const quickActions: { id: OmnitrixSectionId; label: string; icon: React.ReactNode }[] = [
    { id: 'dna-scanner', label: 'DNA Scan', icon: <DnaHelixIcon className="w-4 h-4" /> },
    { id: 'alien-database', label: 'Alien Profiles', icon: <AlienHeadIcon className="w-4 h-4" /> },
    { id: 'games', label: 'Mission Hub', icon: <TargetMissionIcon className="w-4 h-4" /> },
  ];

  return (
    <aside
      aria-label="Omnitrix AI assistant"
      className="omni-glass-panel rounded-[26px] p-5 w-full flex flex-col justify-between overflow-hidden"
    >
      {/* Top Edge Specular Glint */}
      <div
        className="absolute top-0 inset-x-6 h-[1.5px] bg-gradient-to-r from-transparent via-[#7AC0FF]/75 to-transparent pointer-events-none"
        aria-hidden="true"
      />

      {/* Panel Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xs font-semibold tracking-[0.26em] text-[#F2F6FC] uppercase whitespace-nowrap">
            OMNITRIX AI
          </h2>
          <div className="mt-2 w-8 h-[2px] rounded-full bg-[#B7FF00] shadow-[0_0_8px_#B7FF00]" />
        </div>

        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#061314]/85 border border-[#B7FF00]/55 text-[9.5px] font-mono-tech tracking-wider text-[#D9FF66] whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#B7FF00] shadow-[0_0_6px_#B7FF00]" />
            {isThinking ? 'SYNCING' : 'ONLINE'}
          </span>
          <button
            type="button"
            onClick={() => {
              soundEngine.playSelect();
              onExpandConsole();
            }}
            title="Open Full Omnitrix AI Console"
            aria-label="Expand Omnitrix AI Console"
            className="p-1.5 rounded-lg text-[#9EB0C9] hover:text-[#B7FF00] hover:bg-[#0073FF]/15 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Prominent Cybernetic Wireframe Hologram Hero */}
      <div className="-my-1">
        <HolographicAssistant
          variant="panel"
          isThinking={isThinking}
          accentIntensity={glowIntensity}
        />
      </div>

      {/* Live AI Response Readout when Active */}
      {(hasUserInteracted || isThinking) && (
        <div
          aria-live="polite"
          className={`mb-2.5 px-3 py-2 rounded-[14px] border text-[11.5px] leading-relaxed max-h-[76px] overflow-y-auto omni-scroll transition-colors ${
            latestAssistantMsg?.isError
              ? 'bg-rose-950/45 border-rose-500/50 text-rose-200'
              : 'bg-[#050A14]/86 border-[#0073FF]/40 text-[#E0EBFA]'
          }`}
        >
          {isThinking ? (
            <span className="inline-flex items-center gap-2 text-[#B7FF00] font-mono-tech text-[11px]">
              Processing neural query...
            </span>
          ) : (
            <span>{latestAssistantMsg?.text}</span>
          )}
        </div>
      )}

      {/* Glass Capsule Input Bar ("Ask anything...") */}
      <form onSubmit={handleSubmit} className="relative flex items-center mt-1">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask anything..."
          aria-label="Ask Omnitrix AI anything"
          disabled={isThinking}
          className="w-full h-10 pl-4 pr-11 rounded-full bg-[#040812]/88 border border-[#4E92FF]/55 text-[12.5px] italic placeholder:italic text-white placeholder:text-[#96ABC9] shadow-[inset_0_1px_1px_rgba(255,255,255,0.18)] focus:outline-none focus:border-[#B7FF00]/85 focus:shadow-[0_0_20px_rgba(0,115,255,0.34)] transition-all disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={isThinking || !input.trim()}
          aria-label="Send query to Omnitrix AI"
          className="absolute right-1.5 w-7 h-7 rounded-full flex items-center justify-center bg-[#B7FF00] text-[#030407] shadow-[0_0_14px_rgba(183,255,0,0.8)] hover:bg-[#CAFF4D] hover:scale-105 active:scale-95 transition-all disabled:opacity-45 disabled:hover:scale-100 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
      </form>

      {/* Bottom 3 Quick Action Tiles (DNA Scan, Alien Profiles, Mission Hub) */}
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        {quickActions.map((act) => (
          <button
            key={act.id}
            type="button"
            onClick={() => {
              soundEngine.playSelect();
              onQuickNavigate(act.id);
            }}
            className="group flex items-center gap-1.5 px-2 py-2 rounded-[12px] bg-[#060E1C]/80 border border-[#2C61A8]/55 hover:border-[#B7FF00]/80 hover:bg-[#0B1933]/90 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7FF00]"
          >
            <span className="shrink-0 text-[#B7FF00] group-hover:scale-110 transition-transform">
              {act.icon}
            </span>
            <span className="text-[10px] leading-tight font-medium text-[#DDE9FA] text-left">
              {act.label}
            </span>
          </button>
        ))}
      </div>
    </aside>
  );
};
