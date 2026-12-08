import React, { useMemo, useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import { useOmnitrixOS } from '../store/useOmnitrixOS';
import type { KnowledgeDocument } from '../types/os';
import {
  OmniDropdown,
  OmniEmptyState,
  OmniFileUploader,
  OmniGlassPanel,
  OmniMetalButton,
  OmniSearch,
  OmniStatusIndicator,
  useOmniToast,
} from '../components/ui/OmniKit';

export const KnowledgePage: React.FC = () => {
  const {
    knowledgeDocs,
    agents,
    addKnowledgeDoc,
    removeKnowledgeDoc,
    toggleDocAgentAccess,
  } = useOmnitrixOS();
  const { pushToast } = useOmniToast();

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('All');
  const [selectedDocId, setSelectedDocId] = useState(knowledgeDocs[0]?.id ?? '');

  const filtered = useMemo(() => {
    return knowledgeDocs.filter((d) => {
      const mText = !search.trim() || d.name.toLowerCase().includes(search.toLowerCase());
      const mCat = catFilter === 'All' || d.category === catFilter;
      return mText && mCat;
    });
  }, [catFilter, knowledgeDocs, search]);

  const selectedDoc =
    knowledgeDocs.find((d) => d.id === selectedDocId) ?? filtered[0] ?? null;

  const handleUpload = async (files: FileList) => {
    for (const file of Array.from(files)) {
      const isText =
        file.type.startsWith('text/') ||
        /\.(txt|md|json|csv|ts|tsx|py|js)$/i.test(file.name);
      const content = isText
        ? await file.text()
        : `Binary file (${file.type || 'unknown'}, ${file.size} bytes) — plain-text indexing unavailable in browser.`;

      const doc: KnowledgeDocument = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: file.name,
        category: file.name.endsWith('.json') || file.name.endsWith('.csv') ? 'Dataset' : 'Technical Spec',
        sizeBytes: file.size,
        uploadedAt: new Date().toISOString(),
        state: isText ? 'indexed' : 'unavailable',
        content,
        wordCount: content.split(/\s+/).filter(Boolean).length,
        assignedAgentIds: [],
      };
      addKnowledgeDoc(doc);
      setSelectedDocId(doc.id);
      pushToast(`Added "${file.name}" (${doc.state}).`, isText ? 'green' : 'amber');
    }
  };

  return (
    <div className="space-y-4">
      <OmniGlassPanel accent="blue" className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold tracking-wider text-[#F2F6F8]">
              KNOWLEDGE & FILES VAULT
            </h1>
            <p className="text-xs text-[#94A4AE] mt-1">
              Upload technical documents, inspect indexed text content, and control exactly which agents can read each source.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <OmniSearch value={search} onChange={setSearch} placeholder="Search documents..." className="w-48" />
            <OmniDropdown
              value={catFilter}
              onChange={setCatFilter}
              options={[
                { value: 'All', label: 'All Categories' },
                { value: 'Technical Spec', label: 'Technical Spec' },
                { value: 'Study Material', label: 'Study Material' },
                { value: 'Dataset', label: 'Dataset' },
                { value: 'Policy', label: 'Policy' },
              ]}
            />
          </div>
        </div>

        <OmniFileUploader
          accept=".txt,.md,.json,.csv,.ts,.py"
          label="Drag and drop documents (.txt, .md, .json, .csv) to index into Knowledge Vault"
          onFilesSelected={(fl) => void handleUpload(fl)}
        />
      </OmniGlassPanel>

      {filtered.length === 0 ? (
        <OmniEmptyState
          icon={<FileText className="w-5 h-5" />}
          title="No Matching Knowledge Sources"
          description="Upload a text or Markdown document above to assign grounding knowledge to your agents."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4 items-start">
          <OmniGlassPanel className="p-4 space-y-2.5">
            <h2 className="font-display text-xs font-semibold tracking-wider text-[#F2F6F8] uppercase">
              Indexed Sources ({filtered.length})
            </h2>
            <div className="space-y-2 max-h-[460px] overflow-y-auto omni-scroll">
              {filtered.map((d) => (
                <div
                  key={d.id}
                  onClick={() => setSelectedDocId(d.id)}
                  className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                    selectedDoc?.id === d.id
                      ? 'bg-[#102026] border-[#B6FF12]/60'
                      : 'bg-[#080C10]/85 border-white/10 hover:border-[#008CFF]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F2F6F8] truncate">{d.name}</span>
                    <OmniStatusIndicator
                      label={d.state}
                      tone={d.state === 'indexed' ? 'green' : d.state === 'failed' ? 'red' : 'amber'}
                    />
                  </div>
                  <p className="text-[10.5px] font-mono-tech text-[#94A4AE] mt-1">
                    {d.category} · {d.wordCount} words · {d.assignedAgentIds.length} agent(s)
                  </p>
                </div>
              ))}
            </div>
          </OmniGlassPanel>

          {selectedDoc && (
            <OmniGlassPanel className="p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-[#F2F6F8]">
                    {selectedDoc.name}
                  </h2>
                  <p className="font-mono-tech text-[10px] text-[#94A4AE]">
                    Uploaded {new Date(selectedDoc.uploadedAt).toLocaleString()} ·{' '}
                    {selectedDoc.sizeBytes.toLocaleString()} bytes
                  </p>
                </div>
                <OmniMetalButton
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    removeKnowledgeDoc(selectedDoc.id);
                    pushToast(`Removed ${selectedDoc.name}.`, 'amber');
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </OmniMetalButton>
              </div>

              <div>
                <p className="font-mono-tech text-[10px] text-[#58DFFF] uppercase mb-2">
                  Agent Knowledge Access Assignment
                </p>
                <div className="flex flex-wrap gap-2">
                  {agents.map((ag) => {
                    const granted = selectedDoc.assignedAgentIds.includes(ag.id);
                    return (
                      <button
                        key={ag.id}
                        type="button"
                        onClick={() => toggleDocAgentAccess(selectedDoc.id, ag.id)}
                        className={`px-3 py-1.5 rounded-xl border cursor-pointer transition-colors ${
                          granted
                            ? 'bg-[#102016] border-[#B6FF12]/65 text-[#B6FF12]'
                            : 'bg-[#080C10] border-white/12 text-[#94A4AE] hover:text-white'
                        }`}
                      >
                        {granted ? '✓ ' : '+ '}
                        {ag.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="font-mono-tech text-[10px] text-[#94A4AE] uppercase mb-1.5">
                  Document Preview
                </p>
                <pre className="p-3.5 rounded-xl bg-[#080C10] border border-white/10 text-xs text-[#D5E2F0] whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto omni-scroll">
                  {selectedDoc.content}
                </pre>
              </div>
            </OmniGlassPanel>
          )}
        </div>
      )}
    </div>
  );
};
