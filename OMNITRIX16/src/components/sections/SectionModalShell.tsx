import React from 'react';
import { ModalDialog } from '../ui/ModalDialog';
import { ArrowLeft, X } from 'lucide-react';
import type { OmnitrixOption } from '../../data/omnitrixData';
import { soundEngine } from '../../utils/soundEngine';
import { OptionIcon } from '../OmnitrixIcons';

interface SectionModalShellProps {
  option: OmnitrixOption;
  onClose: () => void;
  children: React.ReactNode;
}

export const SectionModalShell: React.FC<SectionModalShellProps> = ({
  option,
  onClose,
  children,
}) => {
  return (
    <ModalDialog label={option.label} onClose={onClose}
      className="fixed inset-0 m-0 w-full h-full max-w-none max-h-none text-white z-50 flex items-center justify-center p-3 sm:p-6 bg-[#02040A]/92 animate-[fadeIn_260ms_ease-out]"
    >
      <div className="omni-glass-panel relative w-full max-w-5xl max-h-[90vh] rounded-[28px] flex flex-col overflow-hidden">
        {/* Top Luminous Edge */}
        <div
          className="absolute top-0 inset-x-10 h-[1.5px] bg-gradient-to-r from-transparent via-[#B7FF00]/80 to-transparent pointer-events-none"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 sm:px-7 py-4 border-b border-white/10 bg-[#050A14]/70">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#091529] border border-[#B7FF00]/65 flex items-center justify-center text-[#B7FF00] shadow-[0_0_16px_rgba(183,255,0,0.35)] shrink-0">
              <OptionIcon id={option.id} className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold tracking-wider text-white uppercase truncate">
                  {option.label}
                </h2>
                <span className="font-mono-tech text-[11px] text-[#B7FF00] hidden sm:inline">
                  [{option.code}]
                </span>
              </div>
              <p className="text-xs text-[#9FB3CE] truncate">{option.description}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                onClose();
              }}
              aria-label="Return to dial"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#081224] border border-[#006BFF]/45 text-xs font-medium text-white hover:border-[#B7FF00] transition-colors cursor-pointer"
            >
              <ArrowLeft aria-hidden="true" className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Return to Dial</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.playTick();
                onClose();
              }}
              aria-label="Close section"
              className="w-9 h-9 rounded-full bg-[#081224] border border-white/15 flex items-center justify-center text-[#9FB3CE] hover:text-white hover:border-[#B7FF00] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Section Content */}
        <div className="flex-1 overflow-y-auto omni-scroll p-5 sm:p-7">{children}</div>
      </div>
    </ModalDialog>
  );
};
