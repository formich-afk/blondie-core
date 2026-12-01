'use client';
import React, { useState, useEffect, useRef } from 'react';
import WinBox from '../components/WinBox';
import ChatWindow from '../components/ChatWindow';
import CanvasWindow from '../components/CanvasWindow';
import { DatabaseExplorer, XrayPanel } from '../components/DataAndXray';

export default function BlondieDesktopOS() {
  const [pass, setPass] = useState('');
  const [authed, setAuthed] = useState(false);
  const [avatarState, setAvatarState] = useState('SLEEP');
  const [sourceBadge, setSourceBadge] = useState('База XIOX');
  const [routerMode, setRouterMode] = useState('AUTO');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [statusLog, setStatusLog] = useState('');
  const [imgOk, setImgOk] = useState(true);

  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState('');
  const [messages, setMessages] = useState([]);
  const [pinnedMemory, setPinnedMemory] = useState([]);

  const [canvases, setCanvases] = useState([]);
  const [selectedCanvasIdx, setSelectedCanvasIdx] = useState(0);
  const [canvasTitle, setCanvasTitle] = useState('Рабочий Canvas');
  const [canvasBody, setCanvasBody] = useState('');

  const [nodes, setNodes] = useState([]);
  const [sheets, setSheets] = useState([]);
  const [xrayData, setXrayData] = useState(null);

  const [wins, setWins] = useState({
    chat: { open: true, minimized: false, maximized: false, x: 10, y: 62, w: 760, h: 640, z: 12 },
    canvas: { open: true, minimized: false, maximized: false, x: 780, y: 62, w: 460, h: 640, z: 11 },
    db: { open: false, minimized: false, maximized: false, x: 60, y: 82, w: 860, h: 560, z: 10 },
    xray: { open: false, minimized: false, maximized: false, x: 120, y: 95, w: 740, h: 520, z: 9 },
    pin: { open: false, minimized: false, maximized: false, x: 180, y: 110, w: 540, h: 420, z: 8 }
  });
  const topZ = useRef(20);

  useEffect(() => {
    const saved = localStorage.getItem('xiox_owner_pass') || '';
    if (saved) { setPass(saved); loadState(saved, ''); }
  }, []);

  function focusWin(key) {
    topZ.current += 1;
    setWins(prev => ({ ...prev, [key]: { ...prev[key], open: true, minimized: false, z: topZ.current } }));
  }

  function toggleWin(key) {
    setWins(prev => {
      const cur = prev[key];
      if (!cur.open || cur.minimized) {
        topZ.current += 1;
        return { ...prev, [key]: { ...cur, open: true, minimized: false, z: topZ.current } };
      }
      return { ...prev, [key]: { ...cur, minimized: true } };
    });
  }

  function updateWin(key, patch) {
    setWins(prev => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }

  function tileOpenWindows() {
    const keys = Object.keys(wins).filter(k => wins[k].open && !wins[k].minimized);
    if (!keys.length) return;
    const W = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const H = (typeof window !== 'undefined' ? window.innerHeight : 760) - 62;
    const cols = keys.length === 1 ? 1 : 2;
    const rows = Math.ceil(keys.length / cols);
    const cellW = Math.floor((W - 20) / cols);
    const cellH = Math.floor((H - 12) / rows);
    setWins(prev => {
      const next = { ...prev };
      keys.forEach((k, idx) => {
        const c = idx % cols, r = Math.floor(idx / cols);
        next[k] = { ...next[k], maximized: false, x: 8 + c * cellW, y: 60 + r * cellH, w: cellW - 8, h: cellH - 8 };
      });
      return next;
    });
  }

  async function loadState(pw, sid, keepCanvas = false) {
    try {
      setAvatarState('THINKING');
      const res = await fetch('/api/xiox', { headers: { 'x-xiox-pass': pw, 'x-xiox-session': sid || '' } });
      if (res.status === 401) { setAvatarState('ERROR'); setStatusLog('Неверный пароль'); return; }
      const j = await res.json();
      if (!j.ok) { setAvatarState('ERROR'); setStatusLog(j.error || 'Ошибка'); return; }
      setAuthed(true);
      localStorage.setItem('xiox_owner_pass', pw);
      if (j.activeSessionId) setActiveSession(j.activeSessionId);
      setSessions(j.sessions || []);
      setMessages(j.messages || []);
      setPinnedMemory(j.pinnedMemory || []);
      const cList = j.canvases || [];
      setCanvases(cList);
      if (!keepCanvas) {
        setSelectedCanvasIdx(0);
        if (cList.length > 0) { setCanvasTitle(cList.at(0).title); setCanvasBody(cList.at(0).body); }
        else { setCanvasTitle('Рабочий Canvas'); setCanvasBody(''); }
      }
      setNodes(j.nodes || []);
      setSheets(j.sheets || []);
      setAvatarState('SLEEP');
    } catch (e) { setAvatarState('ERROR'); setStatusLog(e.message); }
  }

  function shutUpNow() {
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
    setIsSpeaking(false);
    setAvatarState('SLEEP');
  }

  function speakText(raw) {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const clean = String(raw || '').replace(/\[\[[\s\S]*?\]\]/g, '').replace(/[#*`_]/g, '').slice(0, 750);
    if (!clean.trim()) return;
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = 'ru-RU'; u.pitch = 1.12; u.rate = 1.08;
    u.onstart = () => { setIsSpeaking(true); setAvatarState('SPEAKING'); };
    u.onend = () => { setIsSpeaking(false); setAvatarState('SLEEP'); };
    window.speechSynthesis.speak(u);
  }

  async function sendMessage(msg, fromVoice = false, includeCanvas = false, forcedMode = null) {
    const activeMode = forcedMode || routerMode;
    let sec = 0;
    setMessages(prev => [...prev, { role: 'user', message: includeCanvas ? msg + ' 📎[+Canvas]' : msg }, { role: 'model', message: '⏳ Блонди думает (0.0с)...', isTemp: true }]);
    setAvatarState('THINKING');
    const timer = setInterval(() => {
      sec += 0.2;
      setMessages(prev => prev.map((m, idx) => idx === prev.length - 1 && m.isTemp ? { ...m, message: '⏳ Блонди думает (' + sec.toFixed(1) + 'с)...' } : m));
    }, 200);

    try {
      const res = await fetch('/api/xiox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
        body: JSON.stringify({ sessionId: activeSession, text: msg, canvasContext: includeCanvas ? canvasBody : '', routerMode: activeMode })
      });
      const j = await res.json();
      clearInterval(timer);
      if (!j.ok) { setMessages(prev => prev.filter(m => !m.isTemp)); setAvatarState('ERROR'); setStatusLog(j.error || 'Ошибка'); return; }
      if (j.meta?.sourceBadge) setSourceBadge(j.meta.sourceBadge);
      if (j.canvas) { setCanvasTitle(j.canvas.title); setCanvasBody(j.canvas.body); focusWin('canvas'); }
      await loadState(pass, activeSession, Boolean(j.canvas));
      if (fromVoice) speakText(j.reply);
    } catch (e) { clearInterval(timer); setMessages(prev => prev.filter(m => !m.isTemp)); setAvatarState('ERROR'); setStatusLog(e.message); }
  }

  async function applyPin(pin) {
    if (!/^\d{6}$/.test(pin.trim())) { setStatusLog('Введите ровно 6 цифр PIN'); return; }
    const res = await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'APPLY_PIN_PATCH', sessionId: activeSession, pin: pin.trim() }) });
    const j = await res.json();
    setStatusLog(j.ok ? j.report : '❌ ' + j.error);
    if (j.ok) await loadState(pass, activeSession);
  }

  async function uploadExcel(ev) {
    const file = ev.target.files ? ev.target.files.item(0) : null;
    if (!file) return;
    setStatusLog('⏳ Импорт ' + file.name + '...');
    const fd = new FormData(); fd.append('file', file);
    const res = await fetch('/api/xiox', { method: 'POST', headers: { 'x-xiox-pass': pass }, body: fd });
    const j = await res.json();
    setStatusLog(j.ok ? '✅ Импортировано листов: ' + j.imported : '❌ ' + j.error);
    await loadState(pass, activeSession);
    ev.target.value = '';
  }

  async function openXray() {
    focusWin('xray');
    const res = await fetch('/api/xiox?mode=xray', { headers: { 'x-xiox-pass': pass } });
    setXrayData(await res.json());
  }

  if (!authed) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ background: '#0f172a', padding: 28, borderRadius: 14, border: '1px solid #1e293b', width: 340 }}>
          <h3 style={{ margin: '0 0 12px', color: '#f8fafc' }}>XIOX DESKTOP OS · v8.0</h3>
          <input type="password" placeholder="OWNER_PASSWORD" value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => e.key === 'Enter' && loadState(pass, '')} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', marginBottom: 12 }} />
          <button onClick={() => loadState(pass, '')} style={{ width: '100%', padding: 10, borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>Войти в Мастер-Пульт</button>
          {statusLog && <div style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>{statusLog}</div>}
        </div>
      </div>
    );
  }

  const avatarEmoji = { SLEEP: '😴', LISTENING: '🎙️', THINKING: '🧠', SPEAKING: '🗣️', ERROR: '🔥' }[avatarState] || '✨';

  return (
    <div style={{ height: '100vh', overflow: 'hidden', background: '#050811' }}>
      {/* НЕПРИКАСАЕМЫЙ ВЕРХНИЙ МАСТЕР-ПУЛЬТ */}
      <div style={{ height: 54, display: 'flex', alignItems: 'center', gap: 7, padding: '0 12px', background: '#0b1120', borderBottom: '1px solid #1e293b', position: 'fixed', top: 0, left: 0, right: 0, zIndex: 999 }}>
        <div className={'av-' + avatarState} style={{ width: 36, height: 36, borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1e293b', fontSize: 17 }}>
{imgOk ? <img src={'/avatar/' + avatarState.toLowerCase() + '.png'} alt="Blondie" onError={() => setImgOk(false)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : avatarEmoji}

<span style={{ fontSize: 11, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#38bdf8', fontWeight: 700 }}>{sourceBadge}
{[['chat', '💬 Чат'], ['canvas', '📋 Canvas'], ['db', '🗄️ Базы'], ['pin', '📌 Память (' + pinnedMemory.length + ')']].map(([k, lbl]) => (
<button key={k} onClick={() => toggleWin(k)} style={{ padding: '5px 9px', borderRadius: 6, border: 'none', background: wins[k].open && !wins[k].minimized ? '#2563eb' : '#1e293b', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>{lbl}
))}
<button onClick={openXray} style={{ padding: '5px 9px', borderRadius: 6, border: 'none', background: wins.xray.open && !wins.xray.minimized ? '#7c3aed' : '#1e293b', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>🔬 Рентген
<button onClick={tileOpenWindows} title="Разложить открытые окна плиткой" style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #334155', background: '#0f172a', color: '#94a3b8', fontSize: 11, cursor: 'pointer' }}>⊞ Плиткой
<div style={{ marginLeft: 'auto', display: 'flex', gap: 5, alignItems: 'center' }}>
{[['AUTO', '🩷 Блонди'], ['DEV', '💻 Инженер'], ['COUNCIL', '⚖️ Совет']].map(([m, lbl]) => (
<button key={m} onClick={() => setRouterMode(m)} style={{ padding: '5px 8px', borderRadius: 6, border: routerMode === m ? '1px solid #38bdf8' : '1px solid #1e293b', background: routerMode === m ? '#1e3a8a' : '#0f172a', color: '#fff', fontSize: 11, cursor: 'pointer' }}>{lbl}
))}
<button onClick={shutUpNow} style={{ padding: '5px 8px', borderRadius: 6, border: 'none', background: isSpeaking ? '#dc2626' : '#334155', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>🤫
📥 .xlsx<input type="file" accept=".xlsx,.xls" onChange={uploadExcel} style={{ display: 'none' }} />
{statusLog && (
<div style={{ position: 'fixed', top: 54, left: 0, right: 0, zIndex: 998, background: '#172554', color: '#93c5fd', fontSize: 12, padding: '4px 14px', display: 'flex', justifyContent: 'space-between' }}>
{statusLog}
<button onClick={() => setStatusLog('')} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>✕

)}
<WinBox title="💬 Командный центр · Блонди" winState={wins.chat} onFocus={() => focusWin('chat')} onChange={p => updateWin('chat', p)} onMinimize={() => updateWin('chat', { minimized: true })}>
<ChatWindow
sessions={sessions} activeSession={activeSession}
onSelectSession={sid => { setActiveSession(sid); loadState(pass, sid); }}
onCreateBranch={async () => { const t = window.prompt('Имя ветки:'); if (t === null) return; const r = await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_CREATE', title: t || 'Новая ветка' }) }); const j = await r.json(); if (j.ok) { setActiveSession(j.session_id); loadState(pass, j.session_id); } }}
onRenameBranch={async () => { const t = window.prompt('Новое имя:'); if (!t) return; await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_RENAME', sessionId: activeSession, title: t }) }); loadState(pass, activeSession); }}
onDeleteBranch={async sid => { if (!window.confirm('Удалить ветку?')) return; await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_DELETE', sessionId: sid }) }); loadState(pass, ''); }}
messages={messages} onSendMessage={sendMessage}
onPinNote={async (txt, rl) => { await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'PIN_MEMORY', sessionId: activeSession, roleLabel: rl, text: txt.replace(/^\(.*?\)\n/, '') }) }); setStatusLog('📌 Сохранено в Золотую память'); loadState(pass, activeSession, true); }}
onRetryMsg={idx => { for (let i = idx; i >= 0; i--) if (messages[i]?.role === 'user') { sendMessage(messages[i].message, false); break; } }}
pass={pass} setAvatarState={setAvatarState} setStatusLog={setStatusLog}
/>
<WinBox title={'📋 Canvas · ' + canvasTitle} winState={wins.canvas} onFocus={() => focusWin('canvas')} onChange={p => updateWin('canvas', p)} onMinimize={() => updateWin('canvas', { minimized: true })}>
<CanvasWindow
canvases={canvases} selectedIdx={selectedCanvasIdx}
onSelectIdx={idx => { setSelectedCanvasIdx(idx); if (canvases.at(idx)) { setCanvasTitle(canvases.at(idx).title); setCanvasBody(canvases.at(idx).body); } }}
title={canvasTitle} onChangeTitle={setCanvasTitle} body={canvasBody} onChangeBody={setCanvasBody} onApplyPin={applyPin}
/>
<WinBox title="🗄️ Универсальные Базы Данных (все узлы и станции)" winState={wins.db} onFocus={() => focusWin('db')} onChange={p => updateWin('db', p)} onMinimize={() => updateWin('db', { minimized: true })}>

<WinBox title="🔬 Рентген и Аудит Системы (X-Ray)" winState={wins.xray} onFocus={() => focusWin('xray')} onChange={p => updateWin('xray', p)} onMinimize={() => updateWin('xray', { minimized: true })}>

<WinBox title="📌 Золотая Память Основателя" winState={wins.pin} onFocus={() => focusWin('pin')} onChange={p => updateWin('pin', p)} onMinimize={() => updateWin('pin', { minimized: true })}>
<div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
{pinnedMemory.length === 0 ? <div style={{ color: '#94a3b8' }}>Пока нет закреплённых пометок. : pinnedMemory.map(p => (
<div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', background: '#1e293b', padding: '6px 10px', borderRadius: 6 }}>
{p.note_text}
<button onClick={async () => { await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'UNPIN_MEMORY', id: p.id }) }); loadState(pass, activeSession, true); }} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer' }}>✕

))}



);
}
