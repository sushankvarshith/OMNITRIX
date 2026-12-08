import React, { useMemo, useState } from 'react';
import { ArrowRight, Plus, ShieldCheck, X } from 'lucide-react';
import { EXPLORE_AGENT_CATALOG } from '../data/osSeedData';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { AgentRecord, ExploreTemplate } from '../types/os';
import { AgentSymbolVisual } from '../components/ui/AgentSymbols';
import {
  OmniDropdown,
  OmniEmptyState,
  OmniGlassPanel,
  OmniMetalButton,
  OmniSearch,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';

export const ExploreAgentsPage: React.FC = () => {
  const { navigate, upsertAgent } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [platformFilter, setPlatformFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('All');
  const [previewTpl, setPreviewTpl] = useState<ExploreTemplate | null>(null);

  const filtered = useMemo(() => {
    return EXPLORE_AGENT_CATALOG.filter((tpl) => {
      const matchText =
        !search.trim() ||
        tpl.name.toLowerCase().includes(search.toLowerCase()) ||
        tpl.tagline.toLowerCase().includes(search.toLowerCase());
      const matchCat = categoryFilter === 'All' || tpl.category === categoryFilter;
      const matchPlat =
        platformFilter === 'All' || tpl.platforms.includes(platformFilter);
      const matchMode =
        modeFilter === 'All' || tpl.executionModes.includes(modeFilter as 'cloud' | 'local' | 'hybrid');
      return matchText && matchCat && matchPlat && matchMode;
    });
  }, [categoryFilter, modeFilter, platformFilter, search]);

  const handleCreateFromTemplate = (tpl: ExploreTemplate) => {
    const created: AgentRecord = {
      id: `agt-${Date.now().toString(36)}`,
      name: `${tpl.name} Instance`,
      description: tpl.tagline,
      symbol: tpl.symbol,
      systemInstructions: tpl.defaultInstructions,
      modelProvider: 'Google Gemini',
      model: 'gemini-4-hydrogen',
      enabledTools: [...tpl.defaultTools],
      knowledgeIds: [],
      supportedPlatforms: ['Web Cloud'],
      executionMode: tpl.executionModes[0] ?? 'cloud',
      memoryPolicy: 'session',
      maxSteps: 8,
      timeoutSec: 90,
      permissions: [...tpl.requiredPermissions],
      status: 'Draft',
      currentVersion: '1.0.0',
      versions: [],
      installedDeviceIds: [],
      lastActivityAt: null,
      logs: [
        {
          id: `log-${Date.now()}`,
          timestamp: new Date().toISOString(),
          level: 'info',
          message: `Instantiated from catalogue template "${tpl.name}".`,
        },
      ],
      sourceTemplateId: tpl.id,
    };
    upsertAgent(created);
    pushToast(`Created "${created.name}" as Draft in My Agents.`, 'green');
    navigate('/my-agents', { agentId: created.id });
  };

  return (
    <div className="space-y-4">
      <OmniGlassPanel className="p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
              EXPLORE AGENTS — INTELLIGENCE CATALOGUE
            </h1>
            <p className="text-xs text-[#94A4AE] mt-1">
              Specialized containment chambers. Inspect required permissions and provider readiness before launching or cloning.
            </p>
          </div>
          <OmniMetalButton variant="lime" size="sm" onClick={() => navigate('/studio')}>
            <Plus className="w-3.5 h-3.5" /> Build Custom in Studio
          </OmniMetalButton>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <OmniSearch
            value={search}
            onChange={setSearch}
            placeholder="Search specialized agents..."
            className="flex-1 min-w-[200px]"
          />
          <OmniDropdown
            label="Category"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: 'All', label: 'All Categories' },
              { value: 'Research', label: 'Research' },
              { value: 'Education', label: 'Education' },
              { value: 'Vision', label: 'Vision' },
              { value: 'Communications', label: 'Communications' },
            ]}
          />
          <OmniDropdown
            label="Platform"
            value={platformFilter}
            onChange={setPlatformFilter}
            options={[
              { value: 'All', label: 'All Platforms' },
              { value: 'Web Cloud', label: 'Web Cloud' },
              { value: 'Windows Runtime', label: 'Windows Runtime' },
              { value: 'macOS Runtime', label: 'macOS Runtime' },
              { value: 'Mobile Companion', label: 'Mobile Companion' },
            ]}
          />
          <OmniDropdown
            label="Mode"
            value={modeFilter}
            onChange={setModeFilter}
            options={[
              { value: 'All', label: 'All Modes' },
              { value: 'cloud', label: 'Cloud' },
              { value: 'local', label: 'Local' },
              { value: 'hybrid', label: 'Hybrid' },
            ]}
          />
        </div>
      </OmniGlassPanel>

      {filtered.length === 0 ? (
        <OmniEmptyState
          title="No Matching Intelligence Chambers"
          description="Clear or adjust your filters to inspect available OMNITRIX specialized agents."
          action={
            <OmniMetalButton
              size="sm"
              onClick={() => {
                setSearch('');
                setCategoryFilter('All');
                setPlatformFilter('All');
                setModeFilter('All');
              }}
            >
              Reset Filters
            </OmniMetalButton>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((tpl) => {
            const operational = tpl.availability.startsWith('Operational');
            return (
              <OmniGlassPanel
                key={tpl.id}
                accent={operational ? 'blue' : 'amber'}
                interactiveSheen
                className="p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-4">
                  <AgentSymbolVisual symbol={tpl.symbol} size="lg" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h2 className="font-display text-sm font-bold text-[#F2F6F8] tracking-wide">
                        {tpl.name}
                      </h2>
                      <span className="font-mono-tech text-[10px] text-[#94A4AE]">
                        v{tpl.version}
                      </span>
                    </div>
                    <p className="text-xs text-[#94A4AE] leading-relaxed">{tpl.tagline}</p>
                    <div className="pt-1">
                      <OmniStatusIndicator
                        label={tpl.availability}
                        tone={operational ? 'green' : 'amber'}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#080C10]/85 p-3 rounded-xl border border-white/8">
                  <div>
                    <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase mb-1">
                      Capabilities
                    </p>
                    <ul className="space-y-0.5 text-[#F2F6F8]">
                      {tpl.capabilities.slice(0, 3).map((c) => (
                        <li key={c} className="truncate">
                          · {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase mb-1">
                      Required Permissions
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {tpl.requiredPermissions.map((p) => (
                        <span
                          key={p}
                          className="px-1.5 py-0.5 rounded bg-[#101820] border border-white/10 font-mono-tech text-[9.5px] text-[#58DFFF]"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex gap-2">
                    <OmniMetalButton
                      size="sm"
                      variant="gunmetal"
                      onClick={() => setPreviewTpl(tpl)}
                    >
                      Inspect Chamber
                    </OmniMetalButton>
                    <OmniMetalButton
                      size="sm"
                      variant="cobalt"
                      onClick={() => handleCreateFromTemplate(tpl)}
                    >
                      Clone Template
                    </OmniMetalButton>
                  </div>
                  {tpl.workspaceRoute && (
                    <OmniMetalButton
                      size="sm"
                      variant="lime"
                      onClick={() => navigate(tpl.workspaceRoute!)}
                    >
                      Open Workspace <ArrowRight className="w-3.5 h-3.5" />
                    </OmniMetalButton>
                  )}
                </div>
              </OmniGlassPanel>
            );
          })}
        </div>
      )}

      {/* Expanded Containment Chamber Modal */}
      {previewTpl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/82 backdrop-blur-md"
          onClick={() => setPreviewTpl(null)}
        >
          <OmniGlassPanel
            accent="lime"
            className="w-full max-w-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-white/10">
              <div className="flex items-center gap-3.5">
                <AgentSymbolVisual symbol={previewTpl.symbol} size="md" />
                <div>
                  <h3 className="font-display text-base font-bold text-[#F2F6F8]">
                    {previewTpl.name}
                  </h3>
                  <p className="text-xs text-[#94A4AE]">
                    {previewTpl.category} · v{previewTpl.version} ·{' '}
                    {previewTpl.executionModes.join(' / ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTpl(null)}
                className="p-1 text-[#94A4AE] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#F2F6F8] leading-relaxed">{previewTpl.tagline}</p>

            <div className="p-3.5 rounded-xl bg-[#080C10]/90 border border-[#008CFF]/35 text-xs space-y-1">
              <p className="font-mono-tech text-[10px] text-[#58DFFF] uppercase">
                Operational Readiness
              </p>
              <p className="text-[#F2F6F8]">{previewTpl.availabilityNote}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#080C10] border border-white/10">
                <p className="font-mono-tech text-[10px] text-[#B6FF12] uppercase mb-1.5">
                  Capabilities
                </p>
                <ul className="space-y-1 text-[#F2F6F8]">
                  {previewTpl.capabilities.map((c) => (
                    <li key={c}>· {c}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3 rounded-xl bg-[#080C10] border border-white/10">
                <p className="font-mono-tech text-[10px] text-[#FFB547] uppercase mb-1.5 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Required Permissions
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {previewTpl.requiredPermissions.map((p) => (
                    <span
                      key={p}
                      className="px-2 py-0.5 rounded bg-[#18232B] font-mono-tech text-[10px] text-[#FFB547]"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <OmniMetalButton variant="cobalt" onClick={() => handleCreateFromTemplate(previewTpl)}>
                Customize & Clone to Vault
              </OmniMetalButton>
              {previewTpl.workspaceRoute && (
                <OmniMetalButton
                  variant="lime"
                  onClick={() => {
                    const r = previewTpl.workspaceRoute!;
                    setPreviewTpl(null);
                    navigate(r);
                  }}
                >
                  Enter Containment Workspace
                </OmniMetalButton>
              )}
            </div>
          </OmniGlassPanel>
        </div>
      )}
    </div>
  );
};
