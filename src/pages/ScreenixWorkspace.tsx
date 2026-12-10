import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { screenix, useScreenix } from '../screenix/session';
import { useAgentLifecycle } from '../store/AgentLifecycle';
import './screenix.css';

const Optic = lazy(() => import('../screenix/Optic'));
const clock = (at: number) => at ? new Date(at).toLocaleTimeString() : '—';
function Waveform() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const samples = new Uint8Array(160);
    const draw = () => {
      if (document.hidden) return;
      const state = screenix.state;
      const analyser = state.speaking ? screenix.analyser : state.muted ? undefined : screenix.micAnalyser;
      samples.fill(128); analyser?.getByteTimeDomainData(samples);
      ctx.clearRect(0, 0, 320, 40); ctx.beginPath();
      ctx.strokeStyle = state.speaking ? '#b5ff39' : '#7399ff';
      samples.forEach((value,i) => ctx.lineTo(i * 2, 20 + (value-128)*.15));
      ctx.stroke();
    };
    draw(); const timer = window.setInterval(draw, 66);
    return () => clearInterval(timer);
  }, []);
  return <canvas aria-label="Live audio waveform" ref={ref} width="320" height="40" style={{width:'100%',height:40}} />;
}
export default function ScreenixWorkspace() {
  const s = useScreenix();
  const { activateBuiltin, agents, setStatus } = useAgentLifecycle();
  const root = useRef<HTMLElement>(null), preview = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState(Date.now);
  const [text, setText] = useState(''), [notice, setNotice] = useState('');
  const [lite, setLite] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [full, setFull] = useState(false);
  const active = !['Standby', 'Error'].includes(s.phase);
  const shared = screenix.stream;
  useEffect(() => { if (preview.current) preview.current.srcObject = shared || null; }, [shared]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 800);
    const change = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', change);
    return () => { clearInterval(timer); document.removeEventListener('fullscreenchange', change); };
  }, []);
  const run = async (fn: () => unknown) => { setNotice(''); try { await fn(); } catch (e) { setNotice(e instanceof Error ? e.message : 'Control unavailable.'); } };
  const toggle = () => run(async () => {
    if (active) {
      screenix.stop();
      const agent = agents.find(a => a.builtinKey === 'screen-observer');
      if (agent?.status === 'ACTIVE') await setStatus(agent, false);
    } else await screenix.start(() => activateBuiltin('screen-observer'));
  });
  const activity = !s.connected ? `SCREENIX ${s.phase}` : s.speaking ? 'SCREENIX is speaking' : s.analyzing ? 'Analyzing your request' : s.paused ? 'Observation paused' :
    !s.muted && now - s.voiceAt < 700 ? 'Listening' : !s.frameAt || now - s.frameAt > 3500 ? 'Waiting for a fresh screen frame' : 'Observing shared screen';
  const duration = Math.max(0, Math.floor((now - s.started) / 1000));
  return <section ref={root} className="sx">
    <header><small>OMNITRIX / OPTICAL INTELLIGENCE</small><h2>SCREENIX</h2><p>Share what you see. Ask what it means.</p></header>
    <div className="sx-grid">
      <details open className="sx-panel"><summary>Session controls</summary>
        <dl>{Object.entries({ Connection: s.phase, Screen: s.source || 'Not shared', Microphone: !s.mic ? 'Off' : s.muted ? 'Muted' : s.micAt && now-s.micAt > 3000 ? 'Input stalled' : 'On', Speaker: s.quiet ? 'Muted' : s.speaking ? 'Playing' : 'Idle', Duration: s.started ? `${Math.floor(duration/60)}m ${duration%60}s` : '—' }).map(([k,v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
        <label>Observation mode<select value={s.mode} onChange={e => screenix.mode(e.target.value as typeof s.mode)}>{['Smart','Continuous','On demand'].map(x=><option key={x}>{x}</option>)}</select></label>
        <p>{s.mode === 'Continuous' ? 'Sends up to one frame per second.' : s.mode === 'Smart' ? 'Sends changed frames and refreshes when you ask.' : 'Sends a frame when you type or start speaking.'}</p>
        <label><input type="checkbox" checked={lite} onChange={e=>setLite(e.target.checked)} /> Lightweight display</label>
      </details>
      <article className="sx-core"><small>VISUAL UPLINK / {s.connected ? 'ONLINE' : 'OFFLINE'}</small>
        {lite ? <div className="sx-optic">◎</div> : <Suspense fallback={<div className="sx-optic">◎</div>}><Optic /></Suspense>}
        <h3 role="status">{activity}</h3>
        <Waveform />
        <p>Choose <strong>Entire Screen</strong> to follow visible tabs and applications on that display. A shared tab stays on that tab.</p>
        <p>Your shared frames and microphone audio go to Google for processing. OMNITRIX keeps no recordings; transcripts stay in this session.</p>
        <button onClick={toggle}>{active ? 'Deactivate SCREENIX' : 'Activate SCREENIX'}</button>
        <div className="sx-controls">
          <button disabled={!s.mic} onClick={()=>screenix.mute()}>{s.muted ? 'Unmute' : 'Mute'} mic</button>
          <button disabled={!active} onClick={()=>screenix.speaker()}>{s.quiet ? 'Unmute' : 'Mute'} sound</button>
          <button disabled={!s.connected} onClick={()=>screenix.pause()}>{s.paused ? 'Resume' : 'Pause'} observation</button>
          <button disabled={!s.connected} onClick={()=>run(()=>screenix.changeSource())}>Change source</button>
          <button disabled={!s.speaking} onClick={()=>screenix.interrupt()}>Interrupt audio</button>
          <button onClick={()=>run(()=>full ? document.exitFullscreen() : root.current?.requestFullscreen())}>{full ? 'Exit full screen' : 'Full screen'}</button>
        </div>
        {(s.message || notice) && <p role="alert">{notice || s.message}</p>}
      </article>
      <div className="sx-panel"><details open><summary>Shared view</summary><video ref={preview} autoPlay muted playsInline aria-label="Live local screen preview" /><button disabled={!shared} onClick={()=>run(()=>preview.current?.requestFullscreen())}>Expand preview</button></details>
        <details open><summary>Conversation</summary><div className="sx-lines">{!s.lines.length && <p>Your questions and SCREENIX’s responses appear here.</p>}{s.lines.map((line,i)=><p key={i}><b>{line.who}</b><br/>{line.text}</p>)}</div>
          <form onSubmit={e=>{e.preventDefault(); void run(()=>{screenix.ask(text);setText('');});}}><input aria-label="Question about the shared screen" placeholder="Ask about this screen…" value={text} maxLength={4000} onChange={e=>setText(e.target.value)} /><button disabled={!s.connected || !text.trim()}>Ask</button></form>
          <button disabled={!s.lines.some(l=>l.who==='SCREENIX')} onClick={()=>run(()=>navigator.clipboard.writeText(s.lines.filter(l=>l.who==='SCREENIX').at(-1)!.text))}>Copy last reply</button> <button onClick={screenix.clear}>Clear transcript</button></details>
      </div>
    </div>
    <details className="sx-panel"><summary>Connection diagnostics</summary><dl>{Object.entries({ Model:s.model || '—', WebSocket:screenix.socketState, Resolution:s.resolution || '—', 'Last capture':clock(s.frameAt), 'Frame age':s.frameAt ? `${Math.max(0,now-s.frameAt)} ms` : '—', 'Last transmission':clock(s.sentAt), 'Frames sent':s.sent, 'Average FPS':duration && s.started ? (s.sent/duration).toFixed(2) : '—', 'Audio context':screenix.sampleRate ? `${screenix.sampleRate} Hz` : '—', 'Last microphone data':clock(s.micAt), 'First playback latency':s.latency ? `${s.latency} ms` : '—', Reconnects:s.attempts, Error:s.phase==='Error' ? s.message : '—' }).map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl></details>
  </section>;
}
