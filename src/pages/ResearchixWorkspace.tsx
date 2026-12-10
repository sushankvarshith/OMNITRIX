import React, { useRef, useState } from 'react';
import { Download, FileText, Globe2, Loader2, Search, Square, Sparkles } from 'lucide-react';

type Mode = 'auto' | 'quick' | 'deep' | 'expert';
type Result = {
  reportMarkdown: string;
  sources: { title: string; url: string; domain: string; excerpt: string; retrieved: boolean }[];
  metrics: { searchesPerformed: number; sourcesDiscovered: number; sourcesRetrieved: number; documentsProcessed: number };
  model: string;
};
type DocumentInput = { name: string; mimeType: string; dataBase64: string };

function ReportMarkdown({ markdown }: { markdown: string }) {
  return <div className="mt-4 space-y-3 text-sm leading-7 text-[#D8E2E8]">
    {markdown.split(/\r?\n/).map((line, index) => {
      const trimmed = line.trim();
      if (!trimmed) return <div className="h-1" key={index} />;
      if (trimmed.startsWith('# ')) return <h1 className="text-xl font-display tracking-wide text-[#B6FF12] pt-2" key={index}>{trimmed.slice(2)}</h1>;
      if (trimmed.startsWith('## ')) return <h2 className="text-base font-display tracking-wider text-[#58DFFF] border-b border-white/10 pt-4 pb-1" key={index}>{trimmed.slice(3)}</h2>;
      if (trimmed.startsWith('### ')) return <h3 className="font-semibold text-[#F2F6F8] pt-2" key={index}>{trimmed.slice(4)}</h3>;
      if (/^[-*]\s+/.test(trimmed)) return <div className="pl-4 before:content-['•'] before:text-[#B6FF12] before:mr-2" key={index}>{trimmed.replace(/^[-*]\s+/, '')}</div>;
      if (trimmed.startsWith('|')) return <div className="font-mono-tech text-xs text-[#B8CBD5] bg-[#071016] rounded px-3 py-1 overflow-x-auto" key={index}>{trimmed}</div>;
      return <p key={index}>{trimmed}</p>;
    })}
  </div>;
}

function ResearchVisuals({ result }: { result: Result }) {
  const domains = result.sources.reduce<Record<string, number>>((all, source) => {
    all[source.domain] = (all[source.domain] || 0) + 1;
    return all;
  }, {});
  const domainRows = Object.entries(domains).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxDomain = Math.max(1, ...domainRows.map(([, count]) => count));
  const retrieved = result.metrics.sourcesRetrieved;
  const discovered = Math.max(retrieved, result.metrics.sourcesDiscovered);
  const coverage = discovered ? Math.round((retrieved / discovered) * 100) : 0;
  const phases = ['Question', 'Plan', 'Search', 'Retrieve', 'Verify', 'Synthesize'];
  return <section className="live-card space-y-5">
    <div className="live-row"><div><p className="eyebrow text-[#58DFFF]">VISUAL EVIDENCE MAP</p><h2>How RESEARCHIX reached this report</h2></div><span className="live-badge active">LIVE DATA</span></div>
    <div className="overflow-x-auto pb-2">
      <div className="flex items-center min-w-[720px]">
        {phases.map((phase, index) => <React.Fragment key={phase}>
          <div className="w-24 h-16 rounded-xl border border-[#008CFF]/50 bg-[#07131D] flex flex-col items-center justify-center shadow-[0_0_18px_rgba(0,140,255,.12)]"><span className="text-[10px] text-[#94A4AE]">{String(index + 1).padStart(2, '0')}</span><strong className="text-xs text-[#F2F6F8]">{phase}</strong></div>
          {index < phases.length - 1 && <div className="w-10 h-px bg-[#B6FF12] relative after:content-['›'] after:absolute after:-right-1.5 after:-top-3 after:text-xl after:text-[#B6FF12]" />}
        </React.Fragment>)}
      </div>
    </div>
    <div className="grid md:grid-cols-2 gap-4">
      <div className="rounded-xl border border-white/10 bg-[#071016] p-4">
        <div className="flex justify-between text-xs"><span className="text-[#94A4AE]">Evidence retrieval coverage</span><strong className="text-[#B6FF12]">{coverage}%</strong></div>
        <div className="h-3 mt-3 rounded-full bg-white/10 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-[#008CFF] to-[#B6FF12]" style={{ width: `${coverage}%` }} /></div>
        <p className="text-[11px] text-[#94A4AE] mt-2">{retrieved} of {discovered} discovered sources returned usable page evidence.</p>
      </div>
      <div className="rounded-xl border border-white/10 bg-[#071016] p-4">
        <p className="text-xs text-[#94A4AE] mb-3">Source domains</p>
        <div className="space-y-2">{domainRows.length ? domainRows.map(([domain, count]) => <div key={domain} className="grid grid-cols-[110px_1fr_24px] items-center gap-2 text-[11px]"><span className="truncate text-[#D8E2E8]">{domain}</span><div className="h-2 rounded-full bg-white/10"><div className="h-full rounded-full bg-[#58DFFF]" style={{ width: `${(count / maxDomain) * 100}%` }} /></div><strong className="text-right text-[#B6FF12]">{count}</strong></div>) : <span className="text-xs text-[#94A4AE]">No source domains available.</span>}</div>
      </div>
    </div>
  </section>;
}

export function ResearchixWorkspace() {
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<Mode>('auto');
  const [urlText, setUrlText] = useState('');
  const [documents, setDocuments] = useState<DocumentInput[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const eventsRef = useRef<EventSource | null>(null);

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [];
    for (const file of Array.from(list).slice(0, 20)) {
      if (file.size > 20 * 1024 * 1024) continue;
      if (/\.(env|pem|key)$/i.test(file.name)) continue;
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      next.push({ name: file.name, mimeType: file.type, dataBase64: btoa(binary) });
    }
    setDocuments(prev => [...prev, ...next]);
  }

  async function run() {
    if (!question.trim() || busy) return;
    setBusy(true); setError(''); setResult(null);
    setEvents(['Analyzing request', 'Preparing bounded research plan', 'Searching DuckDuckGo sources']);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch('/api/researchix', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          question, mode,
          urls: urlText.split(/\n|,/).map(v => v.trim()).filter(Boolean).slice(0, 10),
          documents,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'RESEARCHIX could not complete this run.');
      setSessionId(data.sessionId);
      await new Promise<void>((resolve, reject) => {
        const source = new EventSource(`/api/researchix/${data.sessionId}/events`);
        eventsRef.current = source;
        source.onmessage = event => {
          const payload = JSON.parse(event.data) as { message: string };
          setEvents(prev => [...prev, payload.message]);
        };
        source.addEventListener('terminal', async event => {
          const status = JSON.parse((event as MessageEvent).data).status;
          source.close(); eventsRef.current = null;
          const finalResponse = await fetch(`/api/researchix/${data.sessionId}`);
          const final = await finalResponse.json();
          if (status === 'CANCELLED') { setEvents(prev => [...prev, 'Research cancelled']); resolve(); }
          else if (status !== 'COMPLETED') reject(new Error(final.error || 'Research failed.'));
          else { setResult(final.result); resolve(); }
        });
        source.onerror = () => {
          source.close(); eventsRef.current = null;
          reject(new Error('The research event stream disconnected. Reopen the session to inspect its checkpoint.'));
        };
      });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e instanceof Error ? e.message : 'Research failed.');
      else setEvents(prev => [...prev, 'Research cancelled']);
    } finally { setBusy(false); abortRef.current = null; eventsRef.current?.close(); eventsRef.current = null; }
  }

  function download() {
    if (!result) return;
    void downloadFormat('md');
  }

  async function downloadFormat(format: 'md' | 'pdf' | 'docx') {
    if (!sessionId) return;
    setExporting(format);
    try {
      const response = await fetch(`/api/researchix/${sessionId}/export?format=${format}`);
      if (!response.ok) throw new Error('Report export is not ready yet.');
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `researchix-report.${format}`; a.click(); URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Report export failed.');
    } finally {
      setExporting(null);
    }
  }

  return <div className="space-y-4">
    <section className="live-card overflow-hidden relative">
      <div className="absolute -right-12 -top-16 w-56 h-56 rounded-full border border-[#008CFF]/30 bg-[radial-gradient(circle,#008CFF55,#07111F_58%,transparent_70%)] shadow-[0_0_80px_#008CFF33] animate-pulse" aria-hidden />
      <div className="relative flex flex-wrap justify-between gap-4 items-start">
        <div><p className="eyebrow text-[#58DFFF]">RESEARCHIX / AUTONOMOUS EVIDENCE CORE</p><h2 className="text-2xl font-display tracking-[.14em] text-[#F2F6F8]">Explore Beyond Answers</h2><p className="text-sm text-[#94A4AE] mt-2 max-w-xl">Native OMNITRIX research with bounded web retrieval, Gemini synthesis, source inspection, and honest uncertainty.</p></div>
        <span className="live-badge active"><Sparkles size={13} /> SERVER-DRIVEN</span>
      </div>
      <div className="relative grid gap-3 mt-6">
        <textarea value={question} onChange={e => setQuestion(e.target.value)} rows={4} maxLength={12000} placeholder="Ask a question, compare technologies, verify a document, or request a professional report…" />
        <div className="flex flex-wrap gap-2">
          {(['auto', 'quick', 'deep', 'expert'] as Mode[]).map(value => <button key={value} className={mode === value ? '' : 'secondary'} onClick={() => setMode(value)}>{value.toUpperCase()}</button>)}
        </div>
        <div className="grid md:grid-cols-2 gap-3">
          <label className="text-xs text-[#94A4AE]"><span className="flex items-center gap-2 mb-1"><Globe2 size={14} />Seed URLs (optional)</span><textarea rows={2} value={urlText} onChange={e => setUrlText(e.target.value)} placeholder="https://docs.example.com" /></label>
          <label className="text-xs text-[#94A4AE]"><span className="flex items-center gap-2 mb-1"><FileText size={14} />Reference files (PDF, DOCX, text)</span><input type="file" accept=".pdf,.docx,.txt,.md,.csv,.json,.html,.xml" multiple onChange={e => void addFiles(e.target.files)} /></label>
        </div>
        {!!documents.length && <div className="text-xs text-[#B6FF12]">{documents.length} document(s) staged: {documents.map(d => d.name).join(', ')}</div>}
        <div className="flex gap-2">
          {!busy ? <button disabled={!question.trim()} onClick={() => void run()}><Search size={15} /> Start research</button> : <button className="secondary" onClick={() => { if (sessionId) void fetch(`/api/researchix/${sessionId}/cancel`, { method: 'POST' }); }}><Square size={15} /> Cancel research</button>}
          {result && <><button className="secondary" onClick={download}><Download size={15} /> Markdown</button><button className="secondary" onClick={() => void downloadFormat('pdf')}>PDF</button><button className="secondary" onClick={() => void downloadFormat('docx')}>DOCX</button></>}
        </div>
      </div>
    </section>
    {error && <div className="live-error">{error}</div>}
    {(busy || events.length > 0) && <section className="live-card"><div className="live-row"><h3>Live research activity</h3>{busy && <Loader2 className="animate-spin" size={16} />}</div><div className="flex flex-wrap gap-2 mt-3">{events.map((event, i) => <span className="live-badge" key={`${event}-${i}`}>{event}</span>)}</div></section>}
    {result && <ResearchVisuals result={result} />}
    {result && <div className="grid xl:grid-cols-[minmax(0,1fr)_320px] gap-4">
      <article className="live-card"><div className="live-row flex-wrap"><div><p className="eyebrow text-[#58DFFF]">FINAL DELIVERABLE</p><h2>Research report</h2></div><div className="flex flex-wrap items-center gap-2"><span className="live-badge">{result.model}</span><button className="secondary" disabled={Boolean(exporting)} onClick={() => void downloadFormat('md')}>⬇ Markdown</button><button className="secondary" disabled={Boolean(exporting)} onClick={() => void downloadFormat('pdf')}>⬇ PDF</button><button className="secondary" disabled={Boolean(exporting)} onClick={() => void downloadFormat('docx')}>⬇ DOCX</button></div></div>{exporting && <p className="text-xs text-[#94A4AE] mt-2">Preparing {exporting.toUpperCase()} report…</p>}<ReportMarkdown markdown={result.reportMarkdown} /></article>
      <aside className="live-card"><h2>Evidence inspector</h2><div className="live-stats mt-3">{Object.entries(result.metrics).map(([key, value]) => <div key={key}><small>{key.replace(/[A-Z]/g, m => ` ${m}`)}</small><strong>{value}</strong></div>)}</div><div className="space-y-3 mt-4 max-h-[600px] overflow-auto">{result.sources.map((source, i) => <a className="block border border-white/10 rounded-xl p-3 hover:border-[#58DFFF]/60" href={source.url} target="_blank" rel="noreferrer" key={source.url}><small className="text-[#B6FF12]">[{i + 1}] {source.retrieved ? 'RETRIEVED' : 'DISCOVERED'}</small><strong className="block text-sm mt-1">{source.title}</strong><small>{source.domain}</small><p className="text-xs text-[#94A4AE] mt-2">{source.excerpt.slice(0, 220)}</p></a>)}</div></aside>
    </div>}
  </div>;
}
