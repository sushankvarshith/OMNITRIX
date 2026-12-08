import React from 'react';
import { Link2, RefreshCw } from 'lucide-react';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import {
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';

export const IntegrationsPage: React.FC = () => {
  const { integrations, toggleIntegration, testIntegration } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="blue" className="p-5">
        <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
          INTEGRATIONS — CONNECTION CENTER
        </h1>
        <p className="text-xs text-[#94A4AE] mt-1">
          External providers remain disconnected until explicitly authorized. Access tokens and API keys are never exposed in client logs.
        </p>
      </OmniGlassPanel>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {integrations.map((mod) => {
          const connected = mod.state === 'Connected';
          return (
            <OmniGlassPanel
              key={mod.id}
              accent={connected ? 'lime' : mod.state === 'Requires Setup' ? 'amber' : 'neutral'}
              className="p-5 flex flex-col justify-between gap-4 text-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-full omni-orb-capsule flex items-center justify-center shrink-0 ${
                      connected ? 'text-[#B6FF12]' : 'text-[#94A4AE]'
                    }`}
                  >
                    <Link2 className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-mono-tech text-[10px] text-[#58DFFF] uppercase">
                      {mod.category}
                    </p>
                    <h2 className="font-display text-sm font-bold text-[#F2F6F8] mt-0.5">
                      {mod.name}
                    </h2>
                    <p className="text-[#94A4AE]">{mod.provider}</p>
                  </div>
                </div>

                <OmniStatusIndicator
                  label={mod.state}
                  tone={connected ? 'green' : mod.state === 'Requires Setup' ? 'amber' : 'silver'}
                />
              </div>

              <div className="p-3 rounded-xl bg-[#080C10]/85 border border-white/8 space-y-1.5">
                <p className="text-[#94A4AE]">
                  <strong className="text-[#F2F6F8]">Required Auth:</strong> {mod.requiredAuth}
                </p>
                <div className="flex flex-wrap gap-1">
                  {mod.capabilities.map((c) => (
                    <span
                      key={c}
                      className="px-2 py-0.5 rounded bg-[#101820] border border-white/10 text-[10.5px] text-[#F2F6F8]"
                    >
                      {c}
                    </span>
                  ))}
                </div>
                {mod.lastTestSummary && (
                  <p className="text-[11px] font-mono-tech text-[#B6FF12] pt-1">
                    {mod.lastTestSummary}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <OmniMetalButton
                  size="sm"
                  onClick={async () => {
                    await testIntegration(mod.id);
                    pushToast(`Checked connection state for ${mod.name}.`, 'blue');
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Test Connection
                </OmniMetalButton>

                {mod.id !== 'int-gemini' && (
                  <OmniMetalButton
                    size="sm"
                    variant={connected ? 'danger' : 'cobalt'}
                    onClick={() => {
                      toggleIntegration(mod.id, !connected);
                      pushToast(
                        `${mod.name} ${!connected ? 'authorized in sandbox' : 'disconnected'}.`,
                        !connected ? 'green' : 'amber'
                      );
                    }}
                  >
                    {connected ? 'Disconnect' : 'Authorize Sandbox'}
                  </OmniMetalButton>
                )}
              </div>
            </OmniGlassPanel>
          );
        })}
      </div>
    </div>
  );
};
