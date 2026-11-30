'use client';
import React, { useState, useEffect, useRef } from 'react';

export default function BlondieMasterConsole() {
  const [pass, setPass] = useState('');
  const [authed, setAuthed] = useState(false);
  const [avatarState, setAvatarState] = useState('SLEEP');
  const [sourceBadge, setSourceBadge] = useState('База XIOX');
  const [screen, setScreen] = useState('CHAT_CANVAS');
  const [routerMode, setRouterMode] = useState('AUTO');
  const [listenMode, setListenMode] = useState('OFF');
  const [isSpeaking, setIsSpeaking] = useState(false);

  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState('SES-MAIN');
  const [messages, setMessages] = useState([]);
  const [canvases, setCanvases] = useState([]);
  const [selectedCanvasIdx, setSelectedCanvasIdx] = useState(0);
  const [canvasTitle, setCanvasTitle] = useState('Рабочий Canvas');
  const [canvasBody, setCanvasBody] = useState('');
  const [pinInput, setPinInput] = useState('');

  const [nodes, setNodes] = useState([]);
  const [sheets, setSheets] = useState([]);
  const [selectedSheetKey, setSelectedSheetKey] = useState('');
  const [xrayData, setXrayData] = useState(null);

  const [inputText, setInputText] = useState('');
  const [statusLog, setStatusLog] = useState('');
  const [imgOk, setImgOk] = useState(true);

  const recogRef = useRef(null);
  const isSpeakingRef = useRef(false);
  const listenModeRef = useRef('OFF');
  const chatEndRef = useRef(null);
  const cooldownUntilRef = useRef(0);

  useEffect(() => { listenModeRef.current = listenMode; }, [listenMode]);
  useEffect(() => { isSpeakingRef.current = isSpeaking; }, [isSpeaking]);
  useEffect(() => {
    const saved = localStorage.getItem('xiox_owner_pass') || '';
    if (saved) { setPass(saved); loadState(saved, 'SES-MAIN'); }
  }, []);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  async function erpFetch(url, opts = {}) {
    const res = await fetch(url, opts);
    const raw = await res.json();
    if (raw && typeof raw.d === 'string') {
      const bin = atob(raw.d);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    }
    return raw;
  }

    async function loadState(pw, sid) {
    try {
      setAvatarState('THINKING');
      const j = await erpFetch('/api/ledger/sync?pass=' + encodeURIComponent(pw), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: packReq({ action: 'LOAD_STATE', sessionId: sid })
      });
      if (!j.ok) { setAvatarState('ERROR'); setStatusLog(j.error || 'Ошибка входа'); return; }
      setAuthed(true);
      localStorage.setItem('xiox_owner_pass', pw);
      setSessions(j.sessions || []);
      setMessages(j.messages || []);
      const cList = j.canvases || [];
      setCanvases(cList);
      setSelectedCanvasIdx(0);
      if (cList.length > 0) { setCanvasTitle(cList.at(0).title); setCanvasBody(cList.at(0).body); }
      else { setCanvasTitle('Рабочий Canvas'); setCanvasBody(''); }
      setNodes(j.nodes || []);
      const sList = j.sheets || [];
      setSheets(sList);
      if (sList.length > 0 && !selectedSheetKey) setSelectedSheetKey(sList.at(0).node_key + '::' + sList.at(0).sheet_name);
      setAvatarState(listenModeRef.current === 'OFF' ? 'SLEEP' : 'LISTENING');
    } catch (e) {
      setAvatarState('ERROR');
      setStatusLog(e.message);
    }
  }


  function hardStopMic() {
    if (recogRef.current) {
      try { recogRef.current.onend = null; recogRef.current.stop(); } catch (_) {}
      recogRef.current = null;
    }
  }

  function startMicLoop() {
    if (typeof window === 'undefined' || listenModeRef.current === 'OFF' || isSpeakingRef.current) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    hardStopMic();
    const r = new SR();
    r.lang = 'ru-RU';
    r.continuous = true;
    r.interimResults = false;
    r.onstart = () => { if (!isSpeakingRef.current) setAvatarState('LISTENING'); };
    r.onresult = (ev) => {
      if (isSpeakingRef.current || Date.now() < cooldownUntilRef.current) return;
      const last = ev.results[ev.results.length - 1].transcript.trim();
      if (!last) return;
      if (listenModeRef.current === 'WAKE') {
        if (!/^блонди[\s,!?.-]*/i.test(last)) return;
        const stripped = last.replace(/^блонди[\s,!?.-]*/i, '').trim();
        if (stripped) sendMessage(stripped, true);
      } else {
        sendMessage(last, true);
      }
    };
    r.onend = () => {
      if (listenModeRef.current !== 'OFF' && !isSpeakingRef.current) {
        setTimeout(() => startMicLoop(), 300);
      }
    };
    recogRef.current = r;
    try { r.start(); } catch (_) {}
  }

  function shutUpNow() {
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
    setIsSpeaking(false);
    isSpeakingRef.current = false;
    cooldownUntilRef.current = Date.now() + 900;
    setAvatarState(listenModeRef.current === 'OFF' ? 'SLEEP' : 'LISTENING');
    if (listenModeRef.current !== 'OFF') setTimeout(() => startMicLoop(), 950);
  }

  useEffect(() => {
    if (listenMode === 'OFF') {
      hardStopMic();
      if (!isSpeakingRef.current) setAvatarState('SLEEP');
    } else {
      startMicLoop();
    }
    return () => hardStopMic();
  }, [listenMode, activeSession]);
  function speakByRole(rawText, roleLabel = '') {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    hardStopMic();
    const clean = String(rawText || '').replace(/\[\[[\s\S]*?\]\]/g, '').replace(/[#*`_]/g, '').slice(0, 750);
    if (!clean.trim()) return;
    const voices = window.speechSynthesis.getVoices().filter(v => /ru/i.test(v.lang));
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = 'ru-RU';
    if (/R&D|Архитектор/i.test(roleLabel)) {
      u.voice = voices.find(v => /dmitry|pavel|yuri|male/i.test(v.name)) || voices.at(1) || voices.at(0) || null;
      u.pitch = 0.78; u.rate = 0.98;
    } else if (/COO/i.test(roleLabel)) {
      u.voice = voices.find(v => /irina|svetlana|female/i.test(v.name)) || voices.at(0) || null;
      u.pitch = 0.95; u.rate = 1.12;
    } else if (/Бренд/i.test(roleLabel)) {
      u.voice = voices.at(2) || voices.at(0) || null;
      u.pitch = 1.06; u.rate = 1.10;
    } else {
      u.voice = voices.find(v => /milena|elena|female/i.test(v.name)) || voices.at(0) || null;
      u.pitch = 1.15; u.rate = 1.08;
    }
    u.onstart = () => { hardStopMic(); setIsSpeaking(true); isSpeakingRef.current = true; setAvatarState('SPEAKING'); };
    u.onend = () => {
      setIsSpeaking(false); isSpeakingRef.current = false;
      cooldownUntilRef.current = Date.now() + 1200;
      setAvatarState(listenModeRef.current === 'OFF' ? 'SLEEP' : 'LISTENING');
      if (listenModeRef.current !== 'OFF') setTimeout(() => startMicLoop(), 1250);
    };
    u.onerror = () => {
      setIsSpeaking(false); isSpeakingRef.current = false;
      setAvatarState(listenModeRef.current === 'OFF' ? 'SLEEP' : 'LISTENING');
      if (listenModeRef.current !== 'OFF') setTimeout(() => startMicLoop(), 1000);
    };
    window.speechSynthesis.speak(u);
  }

  function packReq(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes.at(i));
    return JSON.stringify({ q: btoa(bin) });
  }

  async function sendMessage(overrideText, fromVoice = false) {
    const msg = String(overrideText !== undefined ? overrideText : inputText).trim();
    if (!msg) return;
    if (overrideText === undefined) setInputText('');
    setMessages(prev => [...prev, { role: 'user', message: msg }]);
    setAvatarState('THINKING');
    try {
      const j = await erpFetch('/api/ledger/sync?pass=' + encodeURIComponent(pass), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: packReq({ sessionId: activeSession, text: msg, routerMode })
      });
      if (!j.ok) { setAvatarState('ERROR'); setStatusLog(j.error || 'Ошибка'); return; }
      if (j.meta?.sourceBadge) setSourceBadge(j.meta.sourceBadge);
      await loadState(pass, activeSession);
      if (fromVoice || listenModeRef.current !== 'OFF') speakByRole(j.reply, j.meta?.roleLabel);
    } catch (e) {
      setAvatarState('ERROR');
      setStatusLog(e.message);
    }
  }

  async function applyPinPatch() {
    if (!/^\d{6}$/.test(pinInput.trim())) { setAvatarState('ERROR'); setStatusLog('Введите ровно 6 цифр PIN'); return; }
    setAvatarState('THINKING');
    const j = await erpFetch('/api/ledger/sync?pass=' + encodeURIComponent(pass), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: packReq({ action: 'APPLY_PIN_PATCH', sessionId: activeSession, pin: pinInput.trim() })
    });
    if (!j.ok) { setAvatarState('ERROR'); setStatusLog(j.error); return; }
    setPinInput('');
    setStatusLog(j.report);
    await loadState(pass, activeSession);
  }

  function exportCanvasMd() {
    const blob = new Blob(['# ' + canvasTitle + '\n\n' + canvasBody], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (canvasTitle || 'canvas').replace(/\s+/g, '_') + '.md';
    a.click();
  }

  async function createBranch() {
    const t = window.prompt('Название новой ветки:');
    if (!t) return;
    const j = await erpFetch('/api/ledger/sync?pass=' + encodeURIComponent(pass), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: packReq({ action: 'SESSION_CREATE', title: t })
    });
    if (j.ok) { setActiveSession(j.session_id); await loadState(pass, j.session_id); }
  }

  async function renameBranch() {
    const t = window.prompt('Новое имя текущей ветки:');
    if (!t) return;
    await erpFetch('/api/ledger/sync?pass=' + encodeURIComponent(pass), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: packReq({ action: 'SESSION_RENAME', sessionId: activeSession, title: t })
    });
    await loadState(pass, activeSession);
  }

  async function uploadExcel(ev) {
    const file = ev.target.files?.at(0);
    if (!file) return;
    setAvatarState('THINKING');
    const fd = new FormData();
    fd.append('file', file);
    const j = await erpFetch('/api/ledger/sync?pass=' + encodeURIComponent(pass), { method: 'POST', body: fd });
    setStatusLog(j.ok ? 'Импортировано листов: ' + j.imported : j.error);
    await loadState(pass, activeSession);
  }

    async function openXray() {
    const j = await erpFetch('/api/ledger/sync?pass=' + encodeURIComponent(pass), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: packReq({ action: 'XRAY' })
    });
    setXrayData(j);
    setScreen('XRAY');
  }

  if (!authed) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ background: '#0f172a', padding: 28, borderRadius: 14, border: '1px solid #1e293b', width: 340 }}>
          <h3 style={{ margin: '0 0 12px', color: '#f8fafc' }}>XIOX OS · MASTER CONSOLE v7.2</h3>
          <input type="password" placeholder="OWNER_PASSWORD" value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => e.key === 'Enter' && loadState(pass, activeSession)} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', marginBottom: 12 }} />
          <button onClick={() => loadState(pass, activeSession)} style={{ width: '100%', padding: 10, borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer' }}>Войти в Мастер-Пульт</button>
          {statusLog && <div style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>{statusLog}</div>}
        </div>
      </div>
    );
  }

  const activeSheet = sheets.find(s => (s.node_key + '::' + s.sheet_name) === selectedSheetKey);
  const avatarEmoji = { SLEEP: '😴', LISTENING: '👂', THINKING: '🧠', SPEAKING: '🗣️', ERROR: '🔥' }[avatarState] || '✨';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      {/* ВЕРХНИЙ НЕПРИКАСАЕМЫЙ МАСТЕР-ПУЛЬТ (ВИДЕН 24/7) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', background: '#0b1120', borderBottom: '1px solid #1e293b', flexWrap: 'wrap' }}>
        <div className={'av-' + avatarState} style={{ width: 42, height: 42, borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1e293b', fontSize: 20, flexShrink: 0 }} title={'Статус: ' + avatarState}>
          {imgOk ? <img src={'/avatar/' + avatarState.toLowerCase() + '.png'} alt="Blondie" onError={() => setImgOk(false)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : avatarEmoji}
        </div>
        <div style={{ fontSize: 11, padding: '4px 8px', borderRadius: 6, background: '#1e293b', color: '#38bdf8', fontWeight: 600 }}>{sourceBadge}</div>
        {[
          ['CHAT_CANVAS', '💬 Чат + Canvas'],
          ['DOCS', '📚 Документация XIOX'],
          ['ERP', '🏭 ERP и Логистика'],
          ['FACTORY', '⚙️ Панель завода']
        ].map(([k, lbl]) => (
          <button key={k} onClick={() => setScreen(k)} style={{ padding: '6px 10px', borderRadius: 7, border: 'none', background: screen === k ? '#2563eb' : '#1e293b', color: '#fff', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>{lbl}</button>
        ))}
        <button onClick={openXray} style={{ padding: '6px 10px', borderRadius: 7, border: 'none', background: screen === 'XRAY' ? '#7c3aed' : '#1e293b', color: '#fff', fontSize: 12, cursor: 'pointer' }}>🔬 Рентген</button>
        <select value={routerMode} onChange={e => setRouterMode(e.target.value)} style={{ padding: '6px 8px', borderRadius: 7, background: '#0f172a', color: '#e2e8f0', border: '1px solid #334155', fontSize: 12 }}>
          <option value="AUTO">🧠 Авто-маршрутизатор</option>
          <option value="COO_DB">🟢 COO (База T=0.05)</option>
          <option value="RND_ARCH">🟣 Глава R&D (T=0.25)</option>
          <option value="BRAND">🟠 Глава Бренда (T=0.45)</option>
          <option value="BLONDIE_LIVE">🩷 Живая Блонди (T=0.85)</option>
          <option value="COUNCIL">⚖️ Совет Глав</option>
        </select>
        <select value={listenMode} onChange={e => setListenMode(e.target.value)} style={{ padding: '6px 8px', borderRadius: 7, background: '#0f172a', color: '#10b981', border: '1px solid #334155', fontSize: 12 }}>
          <option value="OFF">🔇 Микрофон ВЫКЛ</option>
          <option value="WAKE">🎯 По имени «Блонди»</option>
          <option value="FREE">🎙️ Свободный диалог</option>
        </select>
        <button onClick={shutUpNow} style={{ padding: '6px 10px', borderRadius: 7, border: 'none', background: isSpeaking ? '#dc2626' : '#334155', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>🤫 Заткнись</button>
        <button onClick={() => sendMessage('Проверь историю чатов: ')} style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid #334155', background: '#0f172a', color: '#cbd5e1', fontSize: 11, cursor: 'pointer' }}>🗄️ История чатов</button>
        <label style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid #334155', background: '#0f172a', color: '#cbd5e1', fontSize: 11, cursor: 'pointer' }}>
          📥 .xlsx<input type="file" accept=".xlsx,.xls" onChange={uploadExcel} style={{ display: 'none' }} />
        </label>
      </div>

      {statusLog && (
        <div style={{ background: '#172554', color: '#93c5fd', fontSize: 12, padding: '5px 14px', display: 'flex', justifyContent: 'space-between' }}>
          <span>{statusLog}</span>
          <button onClick={() => setStatusLog('')} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>✕</button>
        </div>
      )}

      {/* РАБОЧЕЕ ПРОСТРАНСТВО ВНИЗУ */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {screen === 'CHAT_CANVAS' ? (
          <>
            <div style={{ width: 220, background: '#090e1a', borderRight: '1px solid #1e293b', display: 'flex', flexDirection: 'column', padding: 10, gap: 6, overflowY: 'auto' }}>
              <button onClick={createBranch} style={{ padding: '7px 10px', borderRadius: 7, background: '#1d4ed8', color: '#fff', border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>+ Новая ветка</button>
              <button onClick={renameBranch} style={{ padding: '5px 8px', borderRadius: 6, background: '#1e293b', color: '#cbd5e1', border: 'none', fontSize: 11, cursor: 'pointer' }}>✏️ Переименовать текущую</button>
              {sessions.map(s => (
                <div key={s.session_id} onClick={() => { setActiveSession(s.session_id); loadState(pass, s.session_id); }} style={{ padding: '8px 10px', borderRadius: 7, background: s.session_id === activeSession ? '#1e293b' : 'transparent', border: s.session_id === activeSession ? '1px solid #3b82f6' : '1px solid transparent', fontSize: 12, cursor: 'pointer' }}>
                  {s.title}
                </div>
              ))}
            </div>

            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRight: '1px solid #1e293b' }}>
              <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {messages.map((m, i) => (
                  <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '82%', background: m.role === 'user' ? '#1e3a8a' : '#0f172a', border: '1px solid #1e293b', padding: '10px 14px', borderRadius: 12, fontSize: 13, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                    {m.message}
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
              <div style={{ padding: 10, borderTop: '1px solid #1e293b', display: 'flex', gap: 8 }}>
                <input value={inputText} onChange={e => setInputText(e.target.value)} onKeyDown={e => e.key === 'Enter' && sendMessage()} placeholder="Команда Блонди или Совету Глав..." style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: 13 }} />
                <button onClick={() => sendMessage()} style={{ padding: '0 18px', borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>➤</button>
              </div>
            </div>

            <div style={{ width: '38%', display: 'flex', flexDirection: 'column', background: '#090e1a', padding: 12, gap: 8 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <select value={selectedCanvasIdx} onChange={e => { const idx = Number(e.target.value); setSelectedCanvasIdx(idx); if (canvases.at(idx)) { setCanvasTitle(canvases.at(idx).title); setCanvasBody(canvases.at(idx).body); } }} style={{ flex: 1, padding: 6, borderRadius: 6, background: '#0f172a', color: '#fff', border: '1px solid #334155', fontSize: 12 }}>
                  {canvases.length === 0 && <option value={0}>Canvas v1 (пусто)</option>}
                  {canvases.map((c, idx) => <option key={c.id} value={idx}>v{c.version_num}: {c.title}</option>)}
                </select>
                <button onClick={exportCanvasMd} style={{ padding: '6px 9px', borderRadius: 6, background: '#1e293b', color: '#e2e8f0', border: 'none', fontSize: 11, cursor: 'pointer' }}>📄 .md</button>
                <button onClick={() => navigator.clipboard?.writeText(canvasBody)} style={{ padding: '6px 9px', borderRadius: 6, background: '#1e293b', color: '#e2e8f0', border: 'none', fontSize: 11, cursor: 'pointer' }}>📋 Копия</button>
              </div>
              <textarea value={canvasBody} onChange={e => setCanvasBody(e.target.value)} placeholder="Спецификации, патчи и предложения..." style={{ flex: 1, background: '#020617', color: '#38bdf8', border: '1px solid #1e293b', borderRadius: 8, padding: 10, fontFamily: 'monospace', fontSize: 12, resize: 'none' }} />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', background: '#0f172a', padding: 8, borderRadius: 8, border: '1px solid #334155' }}>
                                <input value={pinInput} onChange={e => setPinInput(e.target.value)} maxLength={6} placeholder="6-значный PIN" style={{ width: 130, padding: '7px 10px', borderRadius: 6, border: '1px solid #475569', background: '#020617', color: '#fbbf24', fontWeight: 700, letterSpacing: 2, textAlign: 'center' }} />
                <button onClick={applyPinPatch} style={{ flex: 1, padding: '8px 12px', borderRadius: 6, background: '#16a34a', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>⚡ Реализуй</button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div style={{ width: 230, background: '#090e1a', borderRight: '1px solid #1e293b', padding: 10, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, marginBottom: 4 }}>ЛИСТЫ БАЗЫ XIOX ({sheets.length})</div>
              {sheets.map(s => {
                const k = s.node_key + '::' + s.sheet_name;
                return (
                  <div key={k} onClick={() => setSelectedSheetKey(k)} style={{ padding: '7px 9px', borderRadius: 6, background: k === selectedSheetKey ? '#1e293b' : 'transparent', fontSize: 12, cursor: 'pointer', color: k === selectedSheetKey ? '#38bdf8' : '#cbd5e1' }}>
                    [{s.node_key}] {s.sheet_name}
                  </div>
                );
              })}
            </div>

            <div style={{ flex: 1, overflow: 'auto', padding: 14 }}>
              {screen === 'XRAY' ? (
                <pre style={{ fontSize: 12, color: '#34d399', whiteSpace: 'pre-wrap' }}>{JSON.stringify(xrayData, null, 2)}</pre>
              ) : screen === 'FACTORY' ? (
                <div style={{ color: '#94a3b8', fontSize: 14 }}>⚙️ Панель управления заводом REACTOR-01 (Офаким: Busi Giovanni, синхронизация XIOX OS) — готова к подключению модулей через 6-значный PIN.</div>
              ) : activeSheet ? (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <tbody>
                    {(activeSheet.rows_json || []).map((row, rIdx) => (
                      <tr key={rIdx} style={{ background: rIdx === 0 ? '#1e293b' : 'transparent', borderBottom: '1px solid #1e293b' }}>
                        {row.map((cell, cIdx) => <td key={cIdx} style={{ padding: '6px 8px', fontWeight: rIdx === 0 ? 700 : 400 }}>{String(cell)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <div style={{ color: '#64748b' }}>Загрузите .xlsx через верхнюю панель «📥 .xlsx»</div>}
            </div>

            <div style={{ width: 320, background: '#090e1a', borderLeft: '1px solid #1e293b', display: 'flex', flexDirection: 'column', padding: 8, gap: 6 }}>
              <select value={activeSession} onChange={e => { setActiveSession(e.target.value); loadState(pass, e.target.value); }} style={{ padding: 6, borderRadius: 6, background: '#0f172a', color: '#fff', border: '1px solid #334155', fontSize: 12 }}>
                {sessions.map(s => <option key={s.session_id} value={s.session_id}>{s.title}</option>)}
              </select>
              <textarea value={canvasBody} onChange={e => setCanvasBody(e.target.value)} placeholder="Суженный Canvas ветки..." style={{ height: 130, background: '#020617', color: '#38bdf8', border: '1px solid #1e293b', borderRadius: 6, padding: 6, fontSize: 11, fontFamily: 'monospace' }} />
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid #1e293b', paddingTop: 6 }}>
                {messages.slice(-15).map((m, i) => (
                  <div key={i} style={{ background: m.role === 'user' ? '#1e3a8a' : '#0f172a', padding: '6px 8px', borderRadius: 8, fontSize: 11, whiteSpace: 'pre-wrap' }}>{m.message}</div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <input value={inputText} onChange={e => setInputText(e.target.value)} onKeyDown={e => e.key === 'Enter' && sendMessage()} placeholder="Спросить Блонди..." style={{ flex: 1, padding: '6px 8px', borderRadius: 6, border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: 12 }} />
                <button onClick={() => sendMessage()} style={{ padding: '0 10px', borderRadius: 6, background: '#2563eb', color: '#fff', border: 'none', cursor: 'pointer' }}>➤</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
