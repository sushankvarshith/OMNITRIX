import React, { useState } from 'react';
import { Download, Shield, Trash2 } from 'lucide-react';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { OmnitrixSettings } from '../components/sections/SettingsView';
import {
  OmniConfirmationDialog,
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';

interface SettingsSecurityPageProps {
  uiSettings: OmnitrixSettings;
  onUpdateUiSettings: (next: OmnitrixSettings) => void;
}

export const SettingsSecurityPage: React.FC<SettingsSecurityPageProps> = ({
  uiSettings,
  onUpdateUiSettings,
}) => {
  const {
    identity,
    permissions,
    revokePermission,
    agents,
    devices,
    packages,
    knowledgeDocs,
    resetAllWorkspaceData,
    navigate,
  } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const [confirmAction, setConfirmAction] = useState<null | 'revoke-all' | 'reset-workspace'>(
    null
  );
  const [revokeId, setRevokeId] = useState<string | null>(null);

  const exportWorkspaceJson = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      operator: { name: identity.name, email: identity.email },
      agents,
      devices,
      packages: packages.map((p) => ({ ...p, manifestJson: p.manifestJson })),
      knowledgeCount: knowledgeDocs.length,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'omnitrix-os-workspace-export.json';
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Exported workspace configuration JSON.', 'green');
  };

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="blue" className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
            SETTINGS & SECURITY CENTER
          </h1>
          <p className="text-xs text-[#94A4AE] mt-1">
            Operator identity, active sessions, audio/visual preferences, capability permissions, and data controls.
          </p>
        </div>
        <OmniMetalButton size="sm" variant="cobalt" onClick={exportWorkspaceJson}>
          <Download className="w-3.5 h-3.5" /> Export Data JSON
        </OmniMetalButton>
      </OmniGlassPanel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        {/* Profile & Active Session */}
        <OmniGlassPanel className="p-5 space-y-3">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Operator Identity & Session
          </h2>
          <div className="p-3 rounded-xl bg-[#080C10] border border-white/10 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[#94A4AE]">Name</span>
              <span className="text-[#F2F6F8] font-medium">{identity.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A4AE]">Email</span>
              <span className="font-mono-tech text-[#58DFFF]">{identity.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A4AE]">Session State</span>
              <OmniStatusIndicator
                label={identity.sessionState}
                tone={identity.authenticated ? 'green' : 'amber'}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <OmniMetalButton size="sm" onClick={() => navigate('/login')}>
              Switch / Re-Authenticate
            </OmniMetalButton>
          </div>
        </OmniGlassPanel>

        {/* Interface, Sound & Accessibility */}
        <OmniGlassPanel className="p-5 space-y-3">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Interface Audio, Lighting & Motion
          </h2>
          <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#080C10] border border-white/10 cursor-pointer">
            <span>Interface Sound Effects</span>
            <input
              type="checkbox"
              checked={uiSettings.soundEnabled}
              onChange={(e) =>
                onUpdateUiSettings({ ...uiSettings, soundEnabled: e.target.checked })
              }
            />
          </label>
          <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#080C10] border border-white/10 cursor-pointer">
            <span>Reduced Motion Mode</span>
            <input
              type="checkbox"
              checked={uiSettings.reducedMotion}
              onChange={(e) =>
                onUpdateUiSettings({ ...uiSettings, reducedMotion: e.target.checked })
              }
            />
          </label>
          <label className="block p-2.5 rounded-xl bg-[#080C10] border border-white/10">
            <div className="flex justify-between mb-1">
              <span>Illumination Intensity</span>
              <span className="font-mono-tech text-[#B6FF12]">
                {Math.round(uiSettings.glowIntensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={1.3}
              step={0.05}
              value={uiSettings.glowIntensity}
              onChange={(e) =>
                onUpdateUiSettings({
                  ...uiSettings,
                  glowIntensity: Number(e.target.value),
                })
              }
              className="w-full accent-[#B6FF12]"
            />
          </label>
        </OmniGlassPanel>
      </div>

      {/* Dedicated Permission Management Interface */}
      <OmniGlassPanel className="p-5 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#FFB547]" /> Permission Management Matrix
          </h2>
        </div>

        <div className="space-y-2">
          {permissions.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#080C10] border border-white/10"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono-tech text-[#B6FF12]">{p.capability}</span>
                  <span className="text-[#94A4AE]">→ {p.targetName}</span>
                </div>
                <p className="text-[11px] text-[#94A4AE] mt-0.5">
                  Scope: {p.scope} · Granted {new Date(p.grantedAt).toLocaleDateString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <OmniStatusIndicator
                  label={p.active ? 'Granted' : 'Revoked'}
                  tone={p.active ? 'green' : 'red'}
                />
                {p.active && (
                  <OmniMetalButton
                    size="sm"
                    variant="danger"
                    onClick={() => setRevokeId(p.id)}
                  >
                    Revoke
                  </OmniMetalButton>
                )}
              </div>
            </div>
          ))}
        </div>
      </OmniGlassPanel>

      {/* Danger Zone */}
      <OmniGlassPanel accent="red" className="p-5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <h2 className="font-display text-xs font-bold text-[#FFD2D2] uppercase">
            Workspace Reset & Session Wipe
          </h2>
          <p className="text-[#F5B0B0] mt-0.5">
            Clears custom local agents, chats, packages, and tasks back to initial factory state.
          </p>
        </div>
        <OmniMetalButton
          variant="danger"
          onClick={() => setConfirmAction('reset-workspace')}
        >
          <Trash2 className="w-3.5 h-3.5" /> Reset Local Workspace
        </OmniMetalButton>
      </OmniGlassPanel>

      <OmniConfirmationDialog
        open={Boolean(revokeId)}
        title="Revoke Capability Permission"
        description="Agents relying on this capability will prompt for re-authorization before executing gated steps."
        confirmLabel="Revoke Permission"
        danger
        onCancel={() => setRevokeId(null)}
        onConfirm={() => {
          if (revokeId) {
            revokePermission(revokeId);
            pushToast('Permission revoked.', 'amber');
            setRevokeId(null);
          }
        }}
      />

      <OmniConfirmationDialog
        open={confirmAction === 'reset-workspace'}
        title="Reset Workspace State"
        description="Are you sure you want to delete all locally stored custom agents, chat threads, packages, and task history?"
        confirmLabel="Reset Everything"
        danger
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          resetAllWorkspaceData();
          setConfirmAction(null);
          pushToast('Workspace restored to initial defaults.', 'amber');
        }}
      />
    </div>
  );
};
