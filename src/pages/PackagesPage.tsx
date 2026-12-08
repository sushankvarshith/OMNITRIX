import React, { useState } from 'react';
import { Box, CheckCircle2, Download, ShieldCheck } from 'lucide-react';
import { OmniCore3D } from '../components/3d/OmniCore3D';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { OmniAgentPackage } from '../types/os';
import {
  OmniGlassPanel,
  OmniMetalButton,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';

const PACKAGING_PIPELINE = [
  'Configuration',
  'Manifest',
  'Permission specification',
  'Validation',
  'Integrity check',
  'Package ready',
];

export const PackagesPage: React.FC<{ reducedMotion?: boolean }> = ({
  reducedMotion = false,
}) => {
  const { agents, packages, buildAgentPackage } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const [selectedAgentId, setSelectedAgentId] = useState(agents[0]?.id ?? '');
  const [building, setBuilding] = useState(false);
  const [stageIdx, setStageIdx] = useState(-1);
  const [inspectedPkg, setInspectedPkg] = useState<OmniAgentPackage | null>(packages[0] ?? null);

  const handleBuildPackage = async () => {
    const agent = agents.find((a) => a.id === selectedAgentId);
    if (!agent || building) return;
    setBuilding(true);
    setStageIdx(0);

    for (let i = 0; i < PACKAGING_PIPELINE.length - 1; i++) {
      setStageIdx(i);
      await new Promise((r) => window.setTimeout(r, 220));
    }

    const built = await buildAgentPackage(agent);
    setStageIdx(PACKAGING_PIPELINE.length - 1);
    setInspectedPkg(built);
    setBuilding(false);
    pushToast(`Verified package ${built.packageName} ready.`, 'green');
  };

  const downloadPackageFile = (pkg: OmniAgentPackage) => {
    const content = JSON.stringify(
      {
        ...pkg.manifestJson,
        integrity: { algorithm: 'SHA-256', sha256: pkg.checksumSha256 },
        exportedAt: new Date().toISOString(),
      },
      null,
      2
    );
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = pkg.packageName;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(`Downloaded ${pkg.packageName}`, 'green');
  };

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="lime" className="p-5">
        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-center">
          <div className="flex flex-col items-center">
            <OmniCore3D
              variant="package"
              sizeClass="w-48 h-48"
              reducedMotion={reducedMotion}
            />
            <span className="font-mono-tech text-[10px] text-[#B6FF12] uppercase">
              .OMNIAGENT CONTAINER
            </span>
          </div>

          <div className="space-y-4">
            <div>
              <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
                PACKAGES & DEPLOYMENT CENTER
              </h1>
              <p className="text-xs text-[#94A4AE] mt-1">
                Bundle agent configurations, permission manifests, and SHA-256 integrity hashes into portable .omniagent artifacts. Private credentials are strictly excluded.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="h-9 px-3 rounded-xl bg-[#080C10] border border-white/15 text-xs text-[#F2F6F8]"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} (v{a.currentVersion})
                  </option>
                ))}
              </select>
              <OmniMetalButton
                variant="lime"
                loading={building}
                disabled={!selectedAgentId}
                onClick={() => void handleBuildPackage()}
              >
                <Box className="w-3.5 h-3.5" /> Build Verified Package
              </OmniMetalButton>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PACKAGING_PIPELINE.map((st, idx) => (
                <span
                  key={st}
                  className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono-tech ${
                    idx <= stageIdx
                      ? 'bg-[#102016] border-[#B6FF12]/60 text-[#B6FF12]'
                      : 'bg-[#080C10] border-white/10 text-[#94A4AE]'
                  }`}
                >
                  {st}
                </span>
              ))}
            </div>
          </div>
        </div>
      </OmniGlassPanel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <OmniGlassPanel className="p-4 space-y-3">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Built .omniagent Artifacts ({packages.length})
          </h2>
          <div className="space-y-2.5">
            {packages.map((pkg) => (
              <div
                key={pkg.id}
                onClick={() => setInspectedPkg(pkg)}
                className={`p-3.5 rounded-xl border cursor-pointer transition-colors ${
                  inspectedPkg?.id === pkg.id
                    ? 'bg-[#102026] border-[#B6FF12]/60'
                    : 'bg-[#080C10]/85 border-white/10 hover:border-[#008CFF]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-xs font-semibold text-[#B6FF12] truncate">
                    {pkg.packageName}
                  </span>
                  <OmniStatusIndicator
                    label={pkg.integrityVerified ? 'SHA-256 Verified' : 'Unverified'}
                    tone={pkg.integrityVerified ? 'green' : 'amber'}
                  />
                </div>
                <p className="text-[11px] text-[#94A4AE] mt-1">
                  {pkg.agentName} · v{pkg.agentVersion} · {pkg.sizeBytes.toLocaleString()} bytes ·{' '}
                  {pkg.compatibility}
                </p>
                <div className="mt-2.5 flex gap-2">
                  <OmniMetalButton
                    size="sm"
                    variant="lime"
                    onClick={(e) => {
                      e.stopPropagation();
                      downloadPackageFile(pkg);
                    }}
                  >
                    <Download className="w-3 h-3" /> Download .omniagent
                  </OmniMetalButton>
                </div>
              </div>
            ))}
          </div>
        </OmniGlassPanel>

        <OmniGlassPanel className="p-4 space-y-3 text-xs">
          <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
            Package Manifest & Permission Inspector
          </h2>
          {inspectedPkg ? (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-[#080C10] border border-white/10 font-mono-tech text-[10.5px] space-y-1">
                <p className="text-[#58DFFF] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#A6FF36]" /> Checksum (SHA-256)
                </p>
                <p className="text-[#94A4AE] break-all">{inspectedPkg.checksumSha256}</p>
              </div>
              <div>
                <p className="font-mono-tech text-[10px] text-[#FFB547] uppercase mb-1 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Declared Permissions (No Secrets Included)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {inspectedPkg.requiredPermissions.map((p) => (
                    <span key={p} className="px-2 py-0.5 rounded bg-[#1F1706] border border-[#FFB547]/45 font-mono-tech text-[10px] text-[#FFB547]">
                      {p}
                    </span>
                  ))}
                </div>
              </div>
              <pre className="p-3 rounded-xl bg-[#030506] border border-white/10 font-mono-tech text-[11px] text-[#D7E6F5] overflow-x-auto max-h-56">
                {JSON.stringify(inspectedPkg.manifestJson, null, 2)}
              </pre>
            </div>
          ) : (
            <p className="text-[#94A4AE]">Select or build a package to inspect its manifest.</p>
          )}
        </OmniGlassPanel>
      </div>
    </div>
  );
};
