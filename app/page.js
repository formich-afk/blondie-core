'use client';
import React, { useState, useEffect, useRef } from 'react';

export default function BlondieMasterConsole() {
  const [pass, setPass] = useState('');
  const [authed, setAuthed] = useState(false);
  const [avatarState, setAvatarState] = useState('SLEEP');
  const [sourceBadge, setSourceBadge] = useState('База XIOX');
  const [screen, setScreen] = useState('CHAT_CANVAS');
  const [routerMode, setRouterMode] = useState('AUTO');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);

  const [sessions, setSessions] = useState([]);
  const [branchSearch, setBranchSearch] = useState('');
  const [activeSession, setActiveSession] = useState('SES-MAIN');
  const [messages, setMessages] = useState([]);
  const [pinnedMemory, setPinnedMemory] = useState([]);
  const [showPinnedDrawer, setShowPinnedDrawer] = useState(false);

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

  const mediaRecRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioCtxRef = useRef(null);
  const animFrameRef = useRef(null);
  const isSpeakingRef = useRef(false);
  const chatEndRef = useRef(null);

  useEffect(() => { isSpeakingRef.current = isSpeaking; }, [isSpeaking]);
  useEffect(() => {
    const saved = localStorage.getItem('xiox_owner_pass') || '';
    if (saved) { setPass(saved); loadState(saved, 'SES-MAIN'); }
  }, []);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  async function loadState(pw, sid) {
    try {
      setAvatarState('THINKING');
      const res = await fetch('/api/xiox', {
        method: 'GET',
        headers: { 'x-xiox-pass': pw, 'x-xiox-session': sid || 'SES-MAIN' }
      });
      if (res.status === 401) { setAvatarState('ERROR'); setStatusLog('Неверный пароль владельца'); return; }
      const j = await res.json();
      if (!j.ok) { setAvatarState('ERROR'); setStatusLog(j.error || 'Ошибка входа'); return; }
      setAuthed(true);
      localStorage.setItem('xiox_owner_pass', pw);
      setSessions(j.sessions || []);
      setMessages(j.messages || []);
      setPinnedMemory(j.pinnedMemory || []);
      const cList = j.canvases || [];
      setCanvases(cList);
      setSelectedCanvasIdx(0);
      if (cList.length > 0) { setCanvasTitle(cList.at(0).title); setCanvasBody(cList.at(0).body); }
      else { setCanvasTitle('Рабочий Canvas'); setCanvasBody(''); }
      setNodes(j.nodes || []);
      const sList = j.sheets || [];
      setSheets(sList);
      if (sList.length > 0 && !selectedSheetKey) setSelectedSheetKey(sList.at(0).node_key + '::' + sList.at(0).sheet_name);
      setAvatarState('SLEEP');
    } catch (e) {
      setAvatarState('ERROR');
      setStatusLog(e.message);
    }
  }

  function stopAudioMeter() {
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    setAudioLevel(0);
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch (_) {}
      audioCtxRef.current = null;
    }
  }

  async function toggleMicRecord() {
    if (isSpeakingRef.current) {
      shutUpNow();
    }
    if (isRecording) {
      try { mediaRecRef.current?.stop(); } catch (_) {}
      setIsRecording(false);
      stopAudioMeter();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      audioCtxRef.current = ctx;
      const dataArr = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(dataArr);
        let sum = 0;
        for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
        setAudioLevel(Math.min(100, Math.round((sum / dataArr.length) * 1.8)));
        animFrameRef.current = requestAnimationFrame(tick);
      };
      tick();

      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const mr = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => { if (ev.data.size > 0) audioChunksRef.current.push(ev.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        stopAudioMeter();
        setAvatarState('THINKING');
        setStatusLog('🎙️ Расшифровка речи через Gemini Audio...');
        try {
          const blob = new Blob(audioChunksRef.current, { type: mimeType });
          const reader = new FileReader();
          reader.onloadend = async () => {
            const b64 = String(reader.result || '').split(',')[1] || '';
            const res = await fetch('/api/xiox', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
              body: JSON.stringify({ action: 'TRANSCRIBE_AUDIO', audioBase64: b64, mimeType })
            });
            const j = await res.json();
            if (!j.ok || !j.transcript) {
              setAvatarState('ERROR');
              setStatusLog(j.error || 'Речь не распознана, попробуйте ещё раз');
              return;
            }
            setStatusLog('');
            await sendMessage(j.transcript, true);
          };
          reader.readAsDataURL(blob);
        } catch (err) {
          setAvatarState('ERROR');
          setStatusLog(err.message);
        }
      };
      mediaRecRef.current = mr;
      mr.start();
      setIsRecording(true);
      setAvatarState('LISTENING');
    } catch (e) {
      setAvatarState('ERROR');
      setStatusLog('Нет доступа к микрофону: ' + e.message);
    }
  }

  function shutUpNow() {
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
    setIsSpeaking(false);
    isSpeakingRef.current = false;
    setAvatarState('SLEEP');
  }

  function speakByRole(rawText, roleLabel = '') {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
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
    u.onstart = () => { setIsSpeaking(true); isSpeakingRef.current = true; setAvatarState('SPEAKING'); };
    u.onend = () => { setIsSpeaking(false); isSpeakingRef.current = false; setAvatarState('SLEEP'); };
    u.onerror = () => { setIsSpeaking(false); isSpeakingRef.current = false; setAvatarState('SLEEP'); };
    window.speechSynthesis.speak(u);
  }

    async function sendMessage(overrideText, fromVoice = false, forcedRouter = null) {
    const msg = String(overrideText !== undefined ? overrideText : inputText).trim();
    if (!msg) return;
    if (overrideText === undefined) setInputText('');

    const activeMode = forcedRouter || routerMode;
    const thinkLabels = {
      COO_DB: '🟢 COO Офаким сверяет остатки и таблицы',
      RND_ARCH: '🟣 Глава R&D проверяет канон и Кладбище идей',
      BRAND: '🟠 Глава Бренда BRAND-01 анализирует рынок США',
      COUNCIL: '⚖️ Совет Глав собирает позиции 3 подразделений',
      BLONDIE_LIVE: '🩷 Блонди формулирует ответ',
      AUTO: '🧠 Маршрутизатор XIOX подключает профильный узел'
    };

    let sec = 0;
    const startLabel = thinkLabels[activeMode] || thinkLabels.AUTO;
    setMessages(prev => [...prev, { role: 'user', message: msg }, { role: 'model', message: '⏳ ' + startLabel + ' (0.0с)...', isTemp: true }]);
    setAvatarState('THINKING');

    const timer = setInterval(() => {
      sec += 0.2;
      setMessages(prev => prev.map((m, idx) => idx === prev.length - 1 && m.isTemp ? { ...m, message: '⏳ ' + startLabel + ' (' + sec.toFixed(1) + 'с)...' } : m));
    }, 200);

    try {
      const res = await fetch('/api/xiox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
        body: JSON.stringify({ sessionId: activeSession, text: msg, routerMode: activeMode })
      });
      const j = await res.json();
      clearInterval(timer);
      if (!j.ok) {
        setMessages(prev => prev.filter(m => !m.isTemp));
        setAvatarState('ERROR');
        setStatusLog(j.error || 'Ошибка');
        return;
      }
      if (j.meta?.sourceBadge) setSourceBadge(j.meta.sourceBadge);

      const fullText = '[' + (j.meta?.roleLabel || 'XIOX') + ' · ' + (j.meta?.usedModel || '') + ' · T=' + (j.meta?.usedTemp ?? '') + ' · ' + (j.meta?.sourceBadge || '') + ']\n' + (j.reply || '');
      let cursor = 0;
      const step = Math.max(12, Math.ceil(fullText.length / 28));
      await new Promise(resolve => {
        const typer = setInterval(() => {
          cursor += step;
          setMessages(prev => prev.map((m, idx) => idx === prev.length - 1 && m.isTemp ? { ...m, message: fullText.slice(0, cursor) } : m));
          if (cursor >= fullText.length) {
            clearInterval(typer);
            resolve();
          }
        }, 25);
      });

      await loadState(pass, activeSession);
      if (fromVoice) speakByRole(j.reply, j.meta?.roleLabel);
    } catch (e) {
      clearInterval(timer);
      setMessages(prev => prev.filter(m => !m.isTemp));
      setAvatarState('ERROR');
      setStatusLog(e.message);
    }
  }

  async function pinNote(text, roleLabel = 'XIOX') {
    const clean = String(text || '').replace(/^\[.*?\]\n/, '').trim();
    if (!clean) return;
    await fetch('/api/xiox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
      body: JSON.stringify({ action: 'PIN_MEMORY', sessionId: activeSession, roleLabel, text: clean })
    });
    setStatusLog('📌 Сохранено в Золотую память (видно во всех ветках)');
    await loadState(pass, activeSession);
  }

  async function unpinNote(id) {
    await fetch('/api/xiox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
      body: JSON.stringify({ action: 'UNPIN_MEMORY', id })
    });
    await loadState(pass, activeSession);
  }

   function downloadMsgMd(text, idx) {
    const blob = new Blob([String(text || '')], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'xiox_' + activeSession + '_msg_' + (idx + 1) + '.md';
    a.click();
  }

  function retryFromMsg(idx) {
    for (let i = idx; i >= 0; i--) {
      if (messages[i]?.role === 'user') {
        sendMessage(messages[i].message, false);
        return;
      }
    }
  }

  async function applyPinPatch() {
    if (!/^\d{6}$/.test(pinInput.trim())) { setAvatarState('ERROR'); setStatusLog('Введите ровно 6 цифр PIN'); return; }
    setAvatarState('THINKING');
    const res = await fetch('/api/xiox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
      body: JSON.stringify({ action: 'APPLY_PIN_PATCH', sessionId: activeSession, pin: pinInput.trim() })
    });
    const j = await res.json();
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
    const t = window.prompt('Название новой ветки (или оставьте пустым для авто-имени):');
    if (t === null) return;
    const res = await fetch('/api/xiox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
      body: JSON.stringify({ action: 'SESSION_CREATE', title: t || 'Новая ветка' })
    });
    const j = await res.json();
    if (j.ok) { setActiveSession(j.session_id); await loadState(pass, j.session_id); }
  }

  async function renameBranch() {
    const t = window.prompt('Новое имя текущей ветки:');
    if (!t) return;
    await fetch('/api/xiox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
      body: JSON.stringify({ action: 'SESSION_RENAME', sessionId: activeSession, title: t })
    });
    await loadState(pass, activeSession);
  }

  async function deleteBranch(sid) {
    if (sid === 'SES-MAIN') return;
    if (!window.confirm('Удалить эту ветку чата?')) return;
    await fetch('/api/xiox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
      body: JSON.stringify({ action: 'SESSION_DELETE', sessionId: sid })
    });
    setActiveSession('SES-MAIN');
    await loadState(pass, 'SES-MAIN');
  }

  async function uploadExcel(ev) {
    const file = ev.target.files ? ev.target.files.item(0) : null;
    if (!file) return;
    setAvatarState('THINKING');
    setStatusLog('⏳ Импорт ' + file.name + '...');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/xiox', { method: 'POST', headers: { 'x-xiox-pass': pass }, body: fd });
      const j = await res.json();
      setStatusLog(j.ok ? '✅ Импортировано листов: ' + j.imported + ' (узел ' + (j.node || '') + ')' : '❌ ' + j.error);
      await loadState(pass, activeSession);
    } catch (e) {
      setAvatarState('ERROR');
      setStatusLog('❌ ' + e.message);
    } finally {
      ev.target.value = '';
    }
  }

  async function openXray() {
    const res = await fetch('/api/xiox?mode=xray', { headers: { 'x-xiox-pass': pass } });
    const j = await res.json();
    setXrayData(j);
    setScreen('XRAY');
  }

  if (!authed) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ background: '#0f172a', padding: 28, borderRadius: 14, border: '1px solid #1e293b', width: 340 }}>
          <h3 style={{ margin: '0 0 12px', color: '#f8fafc' }}>XIOX OS · MASTER CONSOLE v7.3</h3>
          <input type="password" placeholder="OWNER_PASSWORD" value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => e.key === 'Enter' && loadState(pass, activeSession)} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', marginBottom: 12 }} />
          <button onClick={() => loadState(pass, activeSession)} style={{ width: '100%', padding: 10, borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer' }}>Войти в Мастер-Пульт</button>
          {statusLog && <div style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>{statusLog}</div>}
        </div>
      </div>
    );
  }

  const filteredSheets = sheets.filter(s => {
    if (screen === 'DOCS') return s.node_key === 'CORE-00' || s.node_key === 'STUDIO-00';
    if (screen === 'ERP') return s.node_key === 'REACTOR-01' || s.node_key === 'REACTOR-02-US' || s.node_key === 'BRAND-01';
    if (screen === 'FACTORY') return s.node_key === 'REACTOR-01';
    return true;
  });
  const activeSheet = filteredSheets.find(s => (s.node_key + '::' + s.sheet_name) === selectedSheetKey) || filteredSheets.at(0);
  const filteredSessions = sessions.filter(s => String(s.title || '').toLowerCase().includes(branchSearch.toLowerCase()));
  const avatarEmoji = { SLEEP: '😴', LISTENING: '🎙️', THINKING: '🧠', SPEAKING: '🗣️', ERROR: '🔥' }[avatarState] || '✨';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      {/* ВЕРХНИЙ НЕПРИКАСАЕМЫЙ МАСТЕР-ПУЛЬТ */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', background: '#0b1120', borderBottom: '1px solid #1e293b', flexWrap: 'wrap' }}>
        <div className={'av-' + avatarState} style={{ width: 40, height: 40, borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1e293b', fontSize: 19, flexShrink: 0 }}>
          {imgOk ? <img src={'/avatar/' + avatarState.toLowerCase() + '.png'} alt="Blondie" onError={() => setImgOk(false)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : avatarEmoji}
        </div>
        <div style={{ fontSize: 11, padding: '4px 8px', borderRadius: 6, background: '#1e293b', color: '#38bdf8', fontWeight: 600 }}>{sourceBadge}</div>
        {[
          ['CHAT_CANVAS', '💬 Чат + Canvas'],
          ['DOCS', '📚 Документация'],
          ['ERP', '🏭 ERP и Логистика'],
          ['FACTORY', '⚙️ Завод Офаким']
        ].map(([k, lbl]) => (
          <button key={k} onClick={() => { setScreen(k); const first = sheets.find(s => k === 'DOCS' ? (s.node_key === 'CORE-00' || s.node_key === 'STUDIO-00') : k === 'ERP' ? (s.node_key === 'REACTOR-01' || s.node_key === 'REACTOR-02-US' || s.node_key === 'BRAND-01') : s.node_key === 'REACTOR-01'); if (first) setSelectedSheetKey(first.node_key + '::' + first.sheet_name); }} style={{ padding: '6px 10px', borderRadius: 7, border: 'none', background: screen === k ? '#2563eb' : '#1e293b', color: '#fff', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>{lbl}</button>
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

        <button onClick={toggleMicRecord} disabled={isSpeaking} style={{ padding: '6px 12px', borderRadius: 7, border: 'none', background: isRecording ? '#ef4444' : isSpeaking ? '#334155' : '#059669', color: '#fff', fontSize: 12, fontWeight: 700, cursor: isSpeaking ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
          {isRecording ? '⏹️ Стоп и отправить (' + audioLevel + '%)' : isSpeaking ? '🔇 Блонди говорит...' : '🎙️ Говорить (Gemini Audio)'}
        </button>

        <button onClick={shutUpNow} style={{ padding: '6px 10px', borderRadius: 7, border: 'none', background: isSpeaking ? '#dc2626' : '#334155', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>🤫 Заткнись</button>
        <button onClick={() => setShowPinnedDrawer(!showPinnedDrawer)} style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid #eab308', background: showPinnedDrawer ? '#854d0e' : '#0f172a', color: '#fde047', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>📌 Золотая память ({pinnedMemory.length})</button>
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

           {showPinnedDrawer && (
        <div style={{ background: '#1c1917', borderBottom: '1px solid #eab308', padding: '10px 14px', maxHeight: 180, overflowY: 'auto' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#fde047', marginBottom: 6 }}>📌 ЗОЛОТАЯ ПАМЯТЬ ОСНОВАТЕЛЯ (ВИДНА ВСЕМ АГЕНТАМ ВО ВСЕХ ВЕТКАХ 24/7):</div>
          {pinnedMemory.length === 0 ? <div style={{ fontSize: 12, color: '#a8a29e' }}>Пока нет закреплённых пометок. Нажмите «📌 В пометки» под любым важным ответом в чате.</div> : pinnedMemory.map(p => (
            <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#292524', padding: '5px 10px', borderRadius: 6, marginBottom: 4, fontSize: 12 }}>
              <span>{p.note_text}</span>
              <button onClick={() => unpinNote(p.id)} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', marginLeft: 10 }}>✕</button>
            </div>
          ))}
        </div>
      )}

      {/* РАБОЧЕЕ ПРОСТРАНСТВО */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {screen === 'CHAT_CANVAS' ? (
          <>
            {/* СПИСОК ПРОШЛЫХ ЧАТОВ С ПОИСКОМ */}
            <div style={{ width: 235, background: '#090e1a', borderRight: '1px solid #1e293b', display: 'flex', flexDirection: 'column', padding: 10, gap: 6, overflowY: 'auto' }}>
              <button onClick={createBranch} style={{ padding: '7px 10px', borderRadius: 7, background: '#1d4ed8', color: '#fff', border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>+ Новая ветка</button>
              <button onClick={renameBranch} style={{ padding: '5px 8px', borderRadius: 6, background: '#1e293b', color: '#cbd5e1', border: 'none', fontSize: 11, cursor: 'pointer' }}>✏️ Переименовать текущую</button>
              <input value={branchSearch} onChange={e => setBranchSearch(e.target.value)} placeholder="🔍 Поиск по веткам..." style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: 11 }} />
              {filteredSessions.map(s => (
                <div key={s.session_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 9px', borderRadius: 7, background: s.session_id === activeSession ? '#1e293b' : 'transparent', border: s.session_id === activeSession ? '1px solid #3b82f6' : '1px solid transparent', fontSize: 12 }}>
                  <div onClick={() => { setActiveSession(s.session_id); loadState(pass, s.session_id); }} style={{ flex: 1, cursor: 'pointer' }}>
                    <div style={{ fontWeight: s.session_id === activeSession ? 700 : 400 }}>{s.title}</div>
                    <div style={{ fontSize: 10, color: '#64748b' }}>Сообщений: {s.msg_count || 0}</div>
                  </div>
                  {s.session_id !== 'SES-MAIN' && (
                    <button onClick={() => deleteBranch(s.session_id)} title="Удалить ветку" style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: 11 }}>🗑️</button>
                  )}
                </div>
              ))}
            </div>

            {/* ЦЕНТРАЛЬНЫЙ ЧАТ С 4 УТИЛИТАРНЫМИ КНОПКАМИ */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRight: '1px solid #1e293b' }}>
              <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {messages.map((m, i) => (
                  <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', background: m.role === 'user' ? '#1e3a8a' : '#0f172a', border: '1px solid #1e293b', padding: '10px 14px', borderRadius: 12, fontSize: 13, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                    <div>{m.message}</div>
                    {m.role === 'model' && (
                      <div style={{ display: 'flex', gap: 6, marginTop: 8, paddingTop: 6, borderTop: '1px solid #1e293b', flexWrap: 'wrap' }}>
                        <button onClick={() => pinNote(m.message, m.model || 'XIOX')} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#fde047', border: 'none', cursor: 'pointer' }}>📌 В пометки</button>
                        <button onClick={() => sendMessage('Проведите жёсткий консилиум Совета Глав по этому выводу:\n' + m.message, false, 'COUNCIL')} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#c084fc', border: 'none', cursor: 'pointer' }}>⚖️ В Совет Глав</button>
                        <button onClick={() => downloadMsgMd(m.message, i)} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#38bdf8', border: 'none', cursor: 'pointer' }}>📄 .md</button>
                        <button onClick={() => retryFromMsg(i)} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#34d399', border: 'none', cursor: 'pointer' }}>🔄 Повтор</button>
                      </div>
                    )}
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
              <div style={{ padding: 10, borderTop: '1px solid #1e293b', display: 'flex', gap: 8 }}>
                <input value={inputText} onChange={e => setInputText(e.target.value)} onKeyDown={e => e.key === 'Enter' && sendMessage()} placeholder="Команда Блонди или Совету Глав..." style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: 13 }} />
                <button onClick={() => sendMessage()} style={{ padding: '0 18px', borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>➤</button>
              </div>
            </div>

            {/* ПРАВЫЙ CANVAS + 6-ЗНАЧНЫЙ PIN */}
            <div style={{ width: '36%', display: 'flex', flexDirection: 'column', background: '#090e1a', padding: 12, gap: 8 }}>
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
            <div style={{ width: 245, background: '#090e1a', borderRight: '1px solid #1e293b', padding: 10, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, marginBottom: 4 }}>
                {screen === 'DOCS' ? 'ДОКУМЕНТАЦИЯ И КАНОН' : screen === 'ERP' ? 'ERP, СКЛАДЫ И P&L' : 'ЗАВОД ОФАКИМ (REACTOR-01)'} ({filteredSheets.length})
              </div>
              {filteredSheets.map(s => {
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


