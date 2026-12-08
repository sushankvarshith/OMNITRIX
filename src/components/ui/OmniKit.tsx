import { ModalDialog } from './ModalDialog';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Loader2,
  Search,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';

/* 1. OmniGlassPanel — Smoked Obsidian Hardware Module with Subtle Cursor Sheen */
interface OmniGlassPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  accent?: 'blue' | 'lime' | 'amber' | 'red' | 'neutral';
  elevated?: boolean;
  interactiveSheen?: boolean;
}

export const OmniGlassPanel: React.FC<OmniGlassPanelProps> = ({
  accent = 'blue',
  elevated = false,
  interactiveSheen = false,
  className = '',
  children,
  onMouseMove,
  ...rest
}) => {
  const [sheen, setSheen] = useState<{ x: number; y: number } | null>(null);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (interactiveSheen) {
      const rect = e.currentTarget.getBoundingClientRect();
      setSheen({
        x: ((e.clientX - rect.left) / rect.width) * 100,
        y: ((e.clientY - rect.top) / rect.height) * 100,
      });
    }
    onMouseMove?.(e);
  };

  const borderTone =
    accent === 'lime'
      ? 'border-[#B6FF12]/40'
      : accent === 'amber'
        ? 'border-[#FFB547]/45'
        : accent === 'red'
          ? 'border-[#FF4545]/45'
          : accent === 'neutral'
            ? 'border-white/12'
            : 'border-[#008CFF]/35';

  const topHighlight =
    accent === 'lime'
      ? 'via-[#B6FF12]/70'
      : accent === 'amber'
        ? 'via-[#FFB547]/70'
        : accent === 'red'
          ? 'via-[#FF4545]/70'
          : 'via-[#58DFFF]/65';

  return (
    <div
      onMouseMove={handleMove}
      onMouseLeave={() => setSheen(null)}
      className={`omni-glass-panel relative rounded-[22px] border ${borderTone} ${
        elevated ? 'bg-[#101820]/90' : ''
      } ${className}`}
      {...rest}
    >
      <div
        className={`pointer-events-none absolute top-0 inset-x-8 h-[1px] bg-gradient-to-r from-transparent ${topHighlight} to-transparent`}
        aria-hidden="true"
      />
      {interactiveSheen && sheen && (
        <div
          className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200"
          style={{
            background: `radial-gradient(240px circle at ${sheen.x}% ${sheen.y}%, rgba(88, 223, 255, 0.08), transparent 70%)`,
          }}
          aria-hidden="true"
        />
      )}
      {children}
    </div>
  );
};

/* 2. OmniMetalButton */
interface OmniMetalButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'lime' | 'cobalt' | 'gunmetal' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export const OmniMetalButton: React.FC<OmniMetalButtonProps> = ({
  variant = 'gunmetal',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  onClick,
  ...rest
}) => {
  const sizes =
    size === 'sm'
      ? 'h-8 px-3 text-xs gap-1.5'
      : size === 'lg'
        ? 'h-11 px-5 text-sm gap-2'
        : 'h-9 px-4 text-xs gap-2';

  const variants = {
    lime: 'bg-[#B6FF12] text-[#030506] font-semibold border border-[#DCFF7A] shadow-[0_0_18px_rgba(182,255,18,0.38)] hover:bg-[#C8FF4D] active:scale-[0.98]',
    cobalt:
      'bg-[#081A36] text-[#F2F6F8] border border-[#008CFF]/65 shadow-[0_0_16px_rgba(0,140,255,0.22),inset_0_1px_0_rgba(255,255,255,0.2)] hover:border-[#58DFFF] hover:bg-[#0D254D] active:scale-[0.98]',
    gunmetal:
      'bg-[#101820]/90 text-[#F2F6F8] border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] hover:border-[#008CFF]/60 hover:bg-[#18232B] active:scale-[0.98]',
    danger:
      'bg-[#2B0C10]/90 text-[#FFD2D2] border border-[#FF4545]/60 hover:bg-[#3F1117] hover:border-[#FF4545] active:scale-[0.98]',
    ghost:
      'bg-transparent text-[#94A4AE] border border-transparent hover:text-[#F2F6F8] hover:bg-white/5',
  };

  return (
    <button
      type={rest.type ?? 'button'}
      disabled={disabled || loading}
      onClick={(e) => {
        if (!disabled && !loading) soundEngine.playTick();
        onClick?.(e);
      }}
      className={`inline-flex items-center justify-center rounded-xl font-medium whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B6FF12] disabled:opacity-45 disabled:pointer-events-none ${sizes} ${variants[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {children}
    </button>
  );
};

/* 3. OmniIconButton */
interface OmniIconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
}

export const OmniIconButton: React.FC<OmniIconButtonProps> = ({
  label,
  active = false,
  className = '',
  children,
  onClick,
  ...rest
}) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={(e) => {
      soundEngine.playTick();
      onClick?.(e);
    }}
    className={`w-9 h-9 rounded-xl inline-flex items-center justify-center border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B6FF12] ${
      active
        ? 'bg-[#091A2E] border-[#B6FF12]/70 text-[#B6FF12] shadow-[0_0_12px_rgba(182,255,18,0.25)]'
        : 'bg-[#101820]/80 border-white/12 text-[#94A4AE] hover:text-[#F2F6F8] hover:border-[#008CFF]/60'
    } ${className}`}
    {...rest}
  >
    {children}
  </button>
);

/* 4. OmniStatusIndicator — Explicit Glyph + Label (Non-hue-only accessibility) */
export type SemanticTone = 'green' | 'blue' | 'amber' | 'red' | 'silver';

export const OmniStatusIndicator: React.FC<{
  label: string;
  tone?: SemanticTone;
  className?: string;
}> = ({ label, tone = 'silver', className = '' }) => {
  const styles: Record<SemanticTone, { text: string; glyph: string }> = {
    green: { text: 'text-[#A6FF36] border-[#A6FF36]/35 bg-[#081A0E]/80', glyph: '●' },
    blue: { text: 'text-[#58DFFF] border-[#008CFF]/40 bg-[#061426]/80', glyph: '◆' },
    amber: { text: 'text-[#FFB547] border-[#FFB547]/45 bg-[#201606]/80', glyph: '▲' },
    red: { text: 'text-[#FF6B6B] border-[#FF4545]/45 bg-[#24090B]/80', glyph: '✖' },
    silver: { text: 'text-[#94A4AE] border-white/15 bg-[#101820]/80', glyph: '○' },
  };
  const s = styles[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-mono-tech whitespace-nowrap shrink-0 ${s.text} ${className}`}
    >
      <span aria-hidden="true" className="text-[9px] leading-none">
        {s.glyph}
      </span>
      <span>{label}</span>
    </span>
  );
};

/* 5. OmniTabs */
export const OmniTabs: React.FC<{
  tabs: { id: string; label: string; count?: number }[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}> = ({ tabs, activeId, onChange, className = '' }) => (
  <div
    role="tablist"
    className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#080C10]/90 border border-white/10 ${className}`}
  >
    {tabs.map((tab) => {
      const active = tab.id === activeId;
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => {
            soundEngine.playTick();
            onChange(tab.id);
          }}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
            active
              ? 'bg-[#18232B] text-[#B6FF12] border border-[#B6FF12]/45 shadow-[0_0_12px_rgba(182,255,18,0.16)]'
              : 'text-[#94A4AE] border border-transparent hover:text-[#F2F6F8]'
          }`}
        >
          {tab.label}
          {typeof tab.count === 'number' && (
            <span className="ml-1.5 font-mono-tech text-[10px] opacity-75">
              {tab.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

/* 6. OmniSearch */
export const OmniSearch: React.FC<{
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
}> = ({ value, onChange, placeholder = 'Search...', className = '' }) => (
  <div className={`relative flex items-center ${className}`}>
    <Search className="w-3.5 h-3.5 text-[#94A4AE] absolute left-3 pointer-events-none" />
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full h-9 pl-9 pr-8 rounded-xl bg-[#080C10]/90 border border-white/14 text-xs text-[#F2F6F8] placeholder:text-[#94A4AE] focus:outline-none focus:border-[#008CFF] transition-colors"
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        aria-label="Clear search"
        className="absolute right-2.5 text-[#94A4AE] hover:text-white cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    )}
  </div>
);

/* 7. OmniDropdown */
export const OmniDropdown: React.FC<{
  label?: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (val: string) => void;
  className?: string;
}> = ({ label, value, options, onChange, className = '' }) => (
  <div className={`relative inline-flex items-center ${className}`}>
    {label && (
      <span className="text-[11px] font-mono-tech text-[#94A4AE] mr-2 whitespace-nowrap">
        {label}
      </span>
    )}
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none h-9 pl-3 pr-8 rounded-xl bg-[#080C10]/90 border border-white/15 text-xs text-[#F2F6F8] focus:outline-none focus:border-[#008CFF] cursor-pointer"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-[#080C10] text-[#F2F6F8]">
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="w-3.5 h-3.5 text-[#94A4AE] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
    </div>
  </div>
);

/* 8. OmniTooltip */
export const OmniTooltip: React.FC<{
  content: string;
  children: React.ReactNode;
}> = ({ content, children }) => (
  <div className="group/tip relative inline-flex">
    {children}
    <span
      role="tooltip"
      className="pointer-events-none absolute left-full ml-2.5 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-lg bg-[#080C10]/95 border border-[#008CFF]/45 text-[11px] text-[#F2F6F8] whitespace-nowrap opacity-0 group-hover/tip:opacity-100 transition-opacity shadow-xl"
    >
      {content}
    </span>
  </div>
);

/* 9. OmniProgress (Determinate or Honest Indeterminate) */
export const OmniProgress: React.FC<{
  percent: number | null;
  label?: string;
  tone?: 'lime' | 'blue' | 'amber';
}> = ({ percent, label, tone = 'lime' }) => {
  const barColor =
    tone === 'amber' ? 'bg-[#FFB547]' : tone === 'blue' ? 'bg-[#008CFF]' : 'bg-[#B6FF12]';
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <div className="flex items-center justify-between text-[11px] font-mono-tech text-[#94A4AE]">
          <span>{label}</span>
          <span>{percent === null ? 'Indeterminate' : `${Math.round(percent)}%`}</span>
        </div>
      )}
      <div className="h-1.5 w-full rounded-full bg-[#101820] overflow-hidden border border-white/10">
        {percent === null ? (
          <div
            className={`h-full w-1/3 rounded-full ${barColor} animate-[pulse_1.4s_ease-in-out_infinite]`}
          />
        ) : (
          <div
            className={`h-full rounded-full ${barColor} transition-all duration-300`}
            style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
          />
        )}
      </div>
    </div>
  );
};

/* 10. OmniEmptyState / OmniErrorState / OmniLoadingSkeleton */
export const OmniEmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-10 px-6 rounded-2xl border border-dashed border-white/15 bg-[#080C10]/50">
    {icon && (
      <div className="w-11 h-11 rounded-full bg-[#101820] border border-[#008CFF]/35 flex items-center justify-center text-[#58DFFF] mb-3">
        {icon}
      </div>
    )}
    <h3 className="text-sm font-semibold text-[#F2F6F8]">{title}</h3>
    <p className="text-xs text-[#94A4AE] mt-1 max-w-md">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const OmniErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = 'Subsystem Error', message, onRetry }) => (
  <div
    role="alert"
    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border border-[#FF4545]/45 bg-[#22090D]/75 text-xs"
  >
    <div className="flex items-start gap-3">
      <AlertTriangle className="w-4 h-4 text-[#FF4545] shrink-0 mt-0.5" />
      <div>
        <p className="font-semibold text-[#FFD5D5]">{title}</p>
        <p className="text-[#F5B0B0] mt-0.5">{message}</p>
      </div>
    </div>
    {onRetry && (
      <OmniMetalButton variant="danger" size="sm" onClick={onRetry}>
        Retry
      </OmniMetalButton>
    )}
  </div>
);

export const OmniLoadingSkeleton: React.FC<{ lines?: number; className?: string }> = ({
  lines = 3,
  className = '',
}) => (
  <div className={`space-y-2.5 animate-pulse ${className}`}>
    {Array.from({ length: lines }).map((_, idx) => (
      <div
        key={idx}
        className="h-3.5 rounded-lg bg-[#18232B]/70"
        style={{ width: `${92 - idx * 14}%` }}
      />
    ))}
  </div>
);

/* 11. OmniFileUploader */
export const OmniFileUploader: React.FC<{
  accept?: string;
  label?: string;
  helperText?: string;
  onFilesSelected: (files: FileList) => void;
}> = ({
  accept = '.txt,.md,.json,.csv,image/*',
  label = 'Drop files or click to upload',
  helperText = 'Processed locally in browser and sent only to active Gemini endpoints when invoked.',
  onFilesSelected,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) onFilesSelected(e.dataTransfer.files);
      }}
      onClick={() => inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
      }}
      className={`rounded-2xl border border-dashed p-5 text-center transition-colors cursor-pointer ${
        dragging
          ? 'border-[#B6FF12] bg-[#0B1C10]/60'
          : 'border-[#008CFF]/40 bg-[#080C10]/70 hover:border-[#58DFFF]/75'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <Upload className="w-5 h-5 text-[#B6FF12] mx-auto mb-2" />
      <p className="text-xs font-medium text-[#F2F6F8]">{label}</p>
      <p className="text-[11px] text-[#94A4AE] mt-1">{helperText}</p>
    </div>
  );
};

/* 12. OmniConfirmationDialog */
export const OmniConfirmationDialog: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <ModalDialog label={title} onClose={onCancel}
      className="fixed inset-0 w-full h-full m-0 max-h-none max-w-none overflow-y-auto z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    >
      <OmniGlassPanel accent={danger ? 'red' : 'amber'} className="w-full max-w-md p-6">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
              danger
                ? 'bg-[#2C0B0F] border-[#FF4545]/50 text-[#FF4545]'
                : 'bg-[#261A06] border-[#FFB547]/50 text-[#FFB547]'
            }`}
          >
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-[#F2F6F8] tracking-wide">
              {title}
            </h3>
            <p className="text-xs text-[#94A4AE] mt-1.5 leading-relaxed">{description}</p>
          </div>
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <OmniMetalButton variant="gunmetal" onClick={onCancel}>
            Cancel
          </OmniMetalButton>
          <OmniMetalButton variant={danger ? 'danger' : 'lime'} onClick={onConfirm}>
            {confirmLabel}
          </OmniMetalButton>
        </div>
      </OmniGlassPanel>
    </ModalDialog>
  );
};

/* 13. OmniApprovalModal (DANER Consequential Action Authorization) */
export const OmniApprovalModal: React.FC<{
  open: boolean;
  proposedAction: string;
  targetResource: string;
  recipient?: string;
  dataAccessed: string;
  requiredPermissions: string[];
  expectedResult: string;
  riskExplanation: string;
  onApprove: () => void;
  onReject: () => void;
  onEditPlan?: () => void;
}> = ({
  open,
  proposedAction,
  targetResource,
  recipient,
  dataAccessed,
  requiredPermissions,
  expectedResult,
  riskExplanation,
  onApprove,
  onReject,
  onEditPlan,
}) => {
  if (!open) return null;
  return (
    <ModalDialog label="Action Authorization Required" onClose={onReject}
      className="fixed inset-0 w-full h-full m-0 max-h-none max-w-none overflow-y-auto z-[70] flex items-center justify-center p-4 bg-black/82 backdrop-blur-md"
    >
      <OmniGlassPanel accent="amber" className="w-full max-w-lg p-6">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FFB547] shadow-[0_0_10px_#FFB547]" />
            <h3 className="font-display text-sm font-bold tracking-[0.14em] text-[#FFB547] uppercase">
              Authorization Required
            </h3>
          </div>
          <OmniStatusIndicator label="Waiting for approval" tone="amber" />
        </div>

        <div className="mt-4 space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-[#080C10]/90 border border-white/10">
            <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Proposed Action</p>
            <p className="text-[#F2F6F8] font-medium mt-1">{proposedAction}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10">
              <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Target Application / Device</p>
              <p className="text-[#F2F6F8] mt-1">{targetResource}</p>
            </div>
            <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10">
              <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">
                {recipient ? 'Affected Resource / Recipient' : 'Data Accessed'}
              </p>
              <p className="text-[#F2F6F8] mt-1">{recipient || dataAccessed}</p>
            </div>
          </div>

          {recipient && (
            <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10">
              <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Data Accessed</p>
              <p className="text-[#F2F6F8] mt-1">{dataAccessed}</p>
            </div>
          )}

          <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10">
            <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Required Permissions</p>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {requiredPermissions.map((perm) => (
                <span
                  key={perm}
                  className="px-2 py-0.5 rounded-md bg-[#18232B] border border-[#FFB547]/40 font-mono-tech text-[10px] text-[#FFB547]"
                >
                  {perm}
                </span>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/10">
            <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Expected Result</p>
            <p className="text-[#F2F6F8] mt-1">{expectedResult}</p>
          </div>

          <div className="p-3 rounded-xl bg-[#241806]/70 border border-[#FFB547]/40 text-[#FFE2B3]">
            <p className="font-mono-tech text-[10px] text-[#FFB547] uppercase">Risk Assessment</p>
            <p className="mt-1 leading-relaxed">{riskExplanation}</p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {onEditPlan && (
            <OmniMetalButton variant="ghost" onClick={onEditPlan}>
              Edit Plan
            </OmniMetalButton>
          )}
          <OmniMetalButton variant="danger" onClick={onReject}>
            Reject
          </OmniMetalButton>
          <OmniMetalButton variant="lime" onClick={onApprove}>
            <Check className="w-3.5 h-3.5" />
            Approve Execution
          </OmniMetalButton>
        </div>
      </OmniGlassPanel>
    </ModalDialog>
  );
};

/* 14. OmniDataTable */
export function OmniDataTable<T>({
  columns,
  rows,
  keyExtractor,
  onRowClick,
  emptyState,
}: {
  columns: { key: string; header: string; render: (row: T) => React.ReactNode; alignRight?: boolean }[];
  rows: T[];
  keyExtractor: (row: T) => string;
  onRowClick?: (row: T) => void;
  emptyState?: React.ReactNode;
}) {
  if (rows.length === 0 && emptyState) return <>{emptyState}</>;
  return (
    <div className="w-full overflow-x-auto rounded-2xl border border-white/10 bg-[#080C10]/75">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="border-b border-white/10 text-[10.5px] font-mono-tech uppercase tracking-wider text-[#94A4AE]">
            {columns.map((c) => (
              <th key={c.key} className={`py-3 px-4 font-medium ${c.alignRight ? 'text-right' : ''}`}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/6">
          {rows.map((row) => (
            <tr
              key={keyExtractor(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`transition-colors ${
                onRowClick ? 'hover:bg-[#101820]/90 cursor-pointer' : ''
              }`}
            >
              {columns.map((c) => (
                <td key={c.key} className={`py-3 px-4 text-[#F2F6F8] ${c.alignRight ? 'text-right font-mono-tech' : ''}`}>
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* 15. OmniChart — Precision SVG Telemetry Line/Bar Chart */
export const OmniChart: React.FC<{
  data: { label: string; value: number; secondary?: number }[];
  unit?: string;
  emptyLabel?: string;
}> = ({ data, unit = '', emptyLabel = 'No measured usage recorded in this session yet.' }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-xs font-mono-tech text-[#94A4AE] border border-dashed border-white/10 rounded-xl">
        {emptyLabel}
      </div>
    );
  }

  const maxVal = Math.max(...data.map((d) => d.value), 1);
  const w = 520;
  const h = 160;
  const padX = 28;
  const padY = 18;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const points = data.map((d, i) => {
    const x = padX + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
    const y = padY + innerH - (d.value / maxVal) * innerH;
    return { x, y, ...d };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${padY + innerH} L ${points[0].x.toFixed(1)} ${padY + innerH} Z`
      : '';

  return (
    <div className="relative">
      {hoverIdx !== null && points[hoverIdx] && (
        <div className="mb-1 flex items-center justify-between text-[11px] font-mono-tech text-[#B6FF12]">
          <span>{points[hoverIdx].label}</span>
          <span>
            {points[hoverIdx].value.toLocaleString()} {unit}
          </span>
        </div>
      )}
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44 overflow-visible">
        <defs>
          <linearGradient id="omniChartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#B6FF12" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#008CFF" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((r) => {
          const y = padY + innerH * (1 - r);
          return (
            <line
              key={r}
              x1={padX}
              y1={y}
              x2={w - padX}
              y2={y}
              stroke="rgba(255,255,255,0.08)"
              strokeDasharray="3 3"
            />
          );
        })}
        <path d={areaPath} fill="url(#omniChartFill)" />
        <path d={linePath} fill="none" stroke="#B6FF12" strokeWidth="2" />
        {points.map((p, i) => (
          <g key={i} onMouseEnter={() => setHoverIdx(i)} onMouseLeave={() => setHoverIdx(null)}>
            <circle
              cx={p.x}
              cy={p.y}
              r={hoverIdx === i ? 5 : 3.2}
              fill={hoverIdx === i ? '#B6FF12' : '#008CFF'}
              stroke="#030506"
              strokeWidth="1.5"
              className="cursor-pointer transition-all"
            />
            <text
              x={p.x}
              y={h - 2}
              textAnchor="middle"
              fill="#94A4AE"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {p.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};

/* 16. Toast Notification Provider */
interface ToastItem {
  id: string;
  message: string;
  tone: SemanticTone;
}

const ToastCtx = createContext<{ pushToast: (message: string, tone?: SemanticTone) => void } | null>(
  null
);

export const OmniToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, tone: SemanticTone = 'green') => {
    const id = `tst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  return (
    <ToastCtx.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-16 right-4 z-[80] flex flex-col gap-2 max-w-sm pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto omni-glass-panel px-4 py-2.5 rounded-xl border border-[#008CFF]/45 flex items-center justify-between gap-3 text-xs shadow-2xl"
          >
            <OmniStatusIndicator label={t.tone.toUpperCase()} tone={t.tone} />
            <span className="text-[#F2F6F8] flex-1">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
};

export function useOmniToast() {
  const ctx = useContext(ToastCtx);
  return ctx ?? { pushToast: () => undefined };
}

/* Hook helper to avoid stale timeouts on unmount */
export function useMountedRef() {
  const ref = useRef(true);
  useEffect(() => {
    ref.current = true;
    return () => {
      ref.current = false;
    };
  }, []);
  return ref;
}
