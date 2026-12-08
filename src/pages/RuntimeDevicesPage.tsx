import React, { useState } from 'react';
import {
  Cloud,
  Download,
  Laptop,
  Monitor,
  Plus,
  RefreshCw,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { RegisteredDevice } from '../types/os';
import {
  OmniConfirmationDialog,
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';

const RUNTIME_STEPS = [
  '1. Download the supported OMNITRIX Runtime installer for desktop.',
  '2. Install the Runtime daemon once with standard user privileges.',
  '3. Sign into your OMNITRIX operator identity.',
  '4. Register and pair this workstation node.',
  '5. Import a verified .omniagent configuration package.',
  '6. Validate OS and hardware compatibility.',
  '7. Review and approve requested host permissions.',
  '8. Activate the agent in Local or Hybrid execution mode.',
  '9. Synchronize live state back to Command Center.',
];

export const RuntimeDevicesPage: React.FC = () => {
  const {
    devices,
    agents,
    registerDevice,
    syncDevice,
    installAgentOnDevice,
    revokeDevice,
  } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const [selectedDevId, setSelectedDevId] = useState<string>(devices[0]?.id ?? 'dev-cloud-core');
  const [showRegister, setShowRegister] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPlatform, setNewPlatform] = useState('Windows 11 / x64');
  const [newKind, setNewKind] = useState<RegisteredDevice['kind']>('desktop');
  const [revokeTarget, setRevokeTarget] = useState<RegisteredDevice | null>(null);
  const [agentToInstall, setAgentToInstall] = useState(agents[0]?.id ?? '');

  const selectedDevice = devices.find((d) => d.id === selectedDevId) ?? devices[0];

  const deviceIcon = (kind: RegisteredDevice['kind']) => {
    if (kind === 'cloud') return <Cloud className="w-5 h-5" />;
    if (kind === 'laptop') return <Laptop className="w-5 h-5" />;
    if (kind === 'smartphone') return <Smartphone className="w-5 h-5" />;
    return <Monitor className="w-5 h-5" />;
  };

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="blue" className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
            OMNITRIX RUNTIME & DEVICE CENTER
          </h1>
          <p className="text-xs text-[#94A4AE] mt-1">
            Inspect paired execution nodes, supported Runtime capabilities, and strict permission boundaries.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <OmniMetalButton
            size="sm"
            variant="cobalt"
            onClick={() =>
              pushToast(
                'Desktop Runtime installer specification manifest generated. Web browsers cannot run native OS daemons directly.',
                'blue'
              )
            }
          >
            <Download className="w-3.5 h-3.5" /> Download Runtime Spec
          </OmniMetalButton>
          <OmniMetalButton size="sm" variant="lime" onClick={() => setShowRegister((v) => !v)}>
            <Plus className="w-3.5 h-3.5" /> Register Device
          </OmniMetalButton>
        </div>
      </OmniGlassPanel>

      {showRegister && (
        <OmniGlassPanel accent="lime" className="p-4 flex flex-wrap items-end gap-3 text-xs">
          <label className="flex-1 min-w-[180px]">
            <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Device Name</span>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Lab Workstation"
              className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15"
            />
          </label>
          <label className="w-44">
            <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Hardware Type</span>
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as RegisteredDevice['kind'])}
              className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15"
            >
              <option value="desktop">Desktop</option>
              <option value="laptop">Laptop</option>
              <option value="smartphone">Smartphone (Limited)</option>
            </select>
          </label>
          <label className="w-48">
            <span className="font-mono-tech text-[10px] text-[#94A4AE] uppercase">Platform</span>
            <select
              value={newPlatform}
              onChange={(e) => setNewPlatform(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-xl bg-[#080C10] border border-white/15"
            >
              <option value="Windows 11 / x64">Windows 11 / x64</option>
              <option value="macOS Sequoia / ARM64">macOS Sequoia / ARM64</option>
              <option value="Linux x64">Linux x64</option>
              <option value="iOS / Android">iOS / Android</option>
            </select>
          </label>
          <OmniMetalButton
            variant="lime"
            onClick={() => {
              if (!newName.trim()) return;
              const supported = newKind !== 'smartphone';
              registerDevice({
                name: newName.trim(),
                kind: newKind,
                platform: newPlatform,
                online: false,
                runtimeSupported: supported,
                runtimeVersion: null,
                lastSyncAt: null,
                installedAgentIds: [],
                capabilities: supported ? ['sandbox-queued'] : ['notifications-only'],
                grantedPermissions: [],
                pendingUpdates: 0,
                unavailableReason: supported
                  ? 'Registered in Demo Directory. Pair with desktop Runtime to bring online.'
                  : 'Mobile OS does not permit autonomous local Runtime execution.',
                isDemoNode: true,
              });
              setNewName('');
              setShowRegister(false);
              pushToast('Device node registered.', 'green');
            }}
          >
            Save Node
          </OmniMetalButton>
        </OmniGlassPanel>
      )}

      {/* Holographic Network Topology Row */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 items-start">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {devices.map((dev) => {
            const selected = dev.id === selectedDevice?.id;
            return (
              <OmniGlassPanel
                key={dev.id}
                accent={selected ? 'lime' : dev.online ? 'blue' : 'neutral'}
                onClick={() => setSelectedDevId(dev.id)}
                className="p-4 cursor-pointer space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-full omni-orb-capsule flex items-center justify-center ${
                        dev.online ? 'text-[#B6FF12]' : 'text-[#94A4AE]'
                      }`}
                    >
                      {deviceIcon(dev.kind)}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#F2F6F8]">{dev.name}</p>
                      <p className="text-[11px] text-[#94A4AE]">{dev.platform}</p>
                    </div>
                  </div>
                  <OmniStatusIndicator
                    label={
                      !dev.runtimeSupported
                        ? 'Unsupported'
                        : dev.online
                          ? 'Connected'
                          : 'Offline'
                    }
                    tone={!dev.runtimeSupported ? 'amber' : dev.online ? 'green' : 'silver'}
                  />
                </div>

                <div className="text-[11px] font-mono-tech text-[#94A4AE] flex justify-between">
                  <span>{dev.runtimeVersion ?? 'No Runtime'}</span>
                  <span>{dev.installedAgentIds.length} agents installed</span>
                </div>

                {dev.unavailableReason && (
                  <p className="text-[11px] text-[#FFB547] bg-[#1E1506]/70 border border-[#FFB547]/30 rounded-lg p-2">
                    {dev.unavailableReason}
                  </p>
                )}
              </OmniGlassPanel>
            );
          })}
        </div>

        {/* Selected Device Inspector */}
        {selectedDevice && (
          <OmniGlassPanel className="p-4 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h2 className="font-display text-xs font-bold text-[#F2F6F8]">
                {selectedDevice.name}
              </h2>
              <div className="flex gap-1.5">
                <OmniMetalButton
                  size="sm"
                  onClick={() => {
                    syncDevice(selectedDevice.id);
                    pushToast(
                      selectedDevice.runtimeSupported
                        ? 'Synchronized node telemetry.'
                        : 'Node platform unsupported for live sync.',
                      selectedDevice.runtimeSupported ? 'green' : 'amber'
                    );
                  }}
                >
                  <RefreshCw className="w-3 h-3" /> Sync
                </OmniMetalButton>
                {selectedDevice.isDemoNode && (
                  <OmniMetalButton
                    size="sm"
                    variant="danger"
                    onClick={() => setRevokeTarget(selectedDevice)}
                  >
                    <Trash2 className="w-3 h-3" />
                  </OmniMetalButton>
                )}
              </div>
            </div>

            <div>
              <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase mb-1.5 flex items-center gap-1">
                <Shield className="w-3 h-3 text-[#FFB547]" /> Granted Permissions
              </p>
              {selectedDevice.grantedPermissions.length === 0 ? (
                <p className="text-[#94A4AE]">No elevated host permissions granted.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedDevice.grantedPermissions.map((p) => (
                    <span key={p} className="px-2 py-0.5 rounded bg-[#101820] border border-white/10 font-mono-tech text-[10px] text-[#B6FF12]">
                      {p}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {selectedDevice.runtimeSupported && agents.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-white/10">
                <p className="font-mono-tech text-[10px] text-[#58DFFF] uppercase">
                  Deploy Agent to Node
                </p>
                <div className="flex gap-2">
                  <select
                    value={agentToInstall}
                    onChange={(e) => setAgentToInstall(e.target.value)}
                    className="flex-1 h-8 px-2 rounded-lg bg-[#080C10] border border-white/15"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <OmniMetalButton
                    size="sm"
                    variant="lime"
                    onClick={() => {
                      installAgentOnDevice(selectedDevice.id, agentToInstall);
                      pushToast(`Assigned agent to ${selectedDevice.name}.`, 'green');
                    }}
                  >
                    Install
                  </OmniMetalButton>
                </div>
              </div>
            )}
          </OmniGlassPanel>
        )}
      </div>

      {/* 9-Step Runtime Installation Guide */}
      <OmniGlassPanel className="p-5">
        <h2 className="font-display text-xs font-semibold tracking-[0.18em] text-[#B6FF12] uppercase mb-3">
          OMNITRIX Runtime Installation Guide
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          {RUNTIME_STEPS.map((st) => (
            <div key={st} className="p-3 rounded-xl bg-[#080C10]/85 border border-white/8 text-[#F2F6F8]">
              {st}
            </div>
          ))}
        </div>
      </OmniGlassPanel>

      <OmniConfirmationDialog
        open={Boolean(revokeTarget)}
        title="Revoke Device Access"
        description={`Remove "${revokeTarget?.name}" and disconnect its registered capabilities?`}
        confirmLabel="Revoke Device"
        danger
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) {
            revokeDevice(revokeTarget.id);
            setRevokeTarget(null);
            pushToast('Device revoked.', 'amber');
          }
        }}
      />
    </div>
  );
};
