'use client';
import React, { useState, useEffect, useRef } from 'react';
import MasterTopBar from '../components/MasterTopBar';
import WinBox from '../components/WinBox';
import ChatWindow from '../components/ChatWindow';
import CanvasWindow from '../components/CanvasWindow';
import { DatabaseExplorer, XrayPanel } from '../components/DataAndXray';

export default function ChuchaDesktopOS() {
  const [pass, setPass] = useState('');
  const [authed, setAuthed] = useState(false);
  const [avatarState, setAvatarState] = useState('SLEEP');
  const [sourceBadge, setSourceBadge] = useState('База XIOX');
  const [routerMode, setRouterMode] = useState('AUTO');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [statusLog, setStatusLog] = useState('');
  const [reloadCountdown, setReloadCountdown] = useState(null);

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

  useEffect(() => {
    if (reloadCountdown === null) return;
    if (reloadCountdown <= 0) {
      forceHardReload();
      return;
    }
    const timer = setTimeout(() => setReloadCountdown(prev => (prev !== null ? prev - 1 : null)), 1000);
    return () => clearTimeout(timer);
  }, [reloadCountdown]);

  function forceHardReload() {
    if (typeof window === 'undefined') return;
    const u = new URL(window.location.href);
    u.searchParams.set('_v', String(Date.now()));
    window.location.replace(u.toString());
  }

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

  const muteVoiceRef = useRef(false);

  function shutUpNow() {
    muteVoiceRef.current = true;
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.pause();
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setAvatarState('SLEEP');
  }

  function speakText(raw) {
    muteVoiceRef.current = false;
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const noTags = String(raw || '').replace(/\[\[[\s\S]*?\]\]/g, '').replace(/[#*`_[\]]/g, '').trim();
    const shortSummary = noTags.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 220);
    if (!shortSummary) return;
    const u = new SpeechSynthesisUtterance(shortSummary);
    u.lang = 'ru-RU'; u.pitch = 1.08; u.rate = 1.08;
    u.onstart = () => { if (!muteVoiceRef.current) { setIsSpeaking(true); setAvatarState('SPEAKING'); } };
    u.onend = () => { setIsSpeaking(false); setAvatarState('SLEEP'); };
    u.onerror = () => { setIsSpeaking(false); setAvatarState('SLEEP'); };
    window.speechSynthesis.speak(u);
  }

  async function sendMessage(msg, fromVoice = false, includeCanvas = false, forcedMode = null) {
    const activeMode = forcedMode || routerMode;
    let sec = 0;
    setMessages(prev => [...prev, { role: 'user', message: includeCanvas ? msg + ' 📎[+Canvas]' : msg }, { role: 'model', message: '⏳ Чуча думает (0.0с)...', isTemp: true }]);
    setAvatarState('THINKING');
    const timer = setInterval(() => {
      sec += 0.2;
      setMessages(prev => prev.map((m, idx) => idx === prev.length - 1 && m.isTemp ? { ...m, message: '⏳ Чуча думает (' + sec.toFixed(1) + 'с)...' } : m));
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

  async function applyGuardianPatch(patchObj) {
    setStatusLog('⏳ Хранитель записывает файлы в GitHub...');
    try {
      const res = await fetch('/api/guardian', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
        body: JSON.stringify(patchObj)
      });
      const j = await res.json();
      if (j.ok) {
        setStatusLog('✅ GitHub обновлён (' + (j.updated || []).join(', ') + ').');
        setReloadCountdown(60);
      } else {
        setStatusLog('❌ ' + j.error);
      }
    } catch (e) {
      setStatusLog('❌ Ошибка сети: ' + e.message);
    }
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
          <h3 style={{ margin: '0 0 12px', color: '#f8fafc' }}>CHUCHA OS · COMMAND CENTER</h3>
          <input type="password" placeholder="OWNER_PASSWORD" value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => e.key === 'Enter' && loadState(pass, '')} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', marginBottom: 12 }} />
          <button onClick={() => loadState(pass, '')} style={{ width: '100%', padding: 10, borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>Войти в Мастер-Пульт</button>
          {statusLog && <div style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>{statusLog}</div>}
        </div>
      </div>
    );
  }

  return (
    <div style={{ height: '100vh', overflow: 'hidden', background: '#050811' }}>
      <MasterTopBar
        avatarState={avatarState} sourceBadge={sourceBadge} wins={wins}
        onToggleWin={toggleWin} onOpenXray={openXray} onTile={tileOpenWindows}
        routerMode={routerMode} onChangeRouter={setRouterMode}
        isSpeaking={isSpeaking} onShutUp={shutUpNow}
        onUploadExcel={uploadExcel} pinCount={pinnedMemory.length}
      />

      {(statusLog || reloadCountdown !== null) && (
        <div style={{ position: 'fixed', top: 54, left: 0, right: 0, zIndex: 998, background: reloadCountdown !== null ? '#1e1b4b' : '#172554', color: '#93c5fd', fontSize: 12, padding: '5px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #312e81' }}>
          <span>
            {statusLog}
            {reloadCountdown !== null && (
              <strong style={{ color: '#fbbf24', marginLeft: 10 }}>
                ⏳ Сборка Vercel: автообновление без кэша через {reloadCountdown}с...
              </strong>
            )}
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {reloadCountdown !== null && (
              <>
                <button onClick={forceHardReload} style={{ background: '#16a34a', border: 'none', color: '#fff', borderRadius: 5, padding: '2px 8px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>🔄 Обновить сейчас</button>
                <button onClick={() => setReloadCountdown(null)} style={{ background: '#334155', border: 'none', color: '#cbd5e1', borderRadius: 5, padding: '2px 7px', fontSize: 11, cursor: 'pointer' }}>Отмена</button>
              </>
            )}
            <button onClick={() => { setStatusLog(''); setReloadCountdown(null); }} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>✕</button>
          </div>
        </div>
      )}

      <WinBox title="⚡ Командный центр · Чуча" winState={wins.chat} onFocus={() => focusWin('chat')} onChange={p => updateWin('chat', p)} onMinimize={() => updateWin('chat', { minimized: true })}>
        <ChatWindow
          sessions={sessions} activeSession={activeSession}
          onSelectSession={sid => { setActiveSession(sid); loadState(pass, sid); }}
          onCreateBranch={async () => { const t = window.prompt('Имя ветки:'); if (t === null) return; const r = await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_CREATE', title: t || 'Новая ветка' }) }); const j = await r.json(); if (j.ok) { setActiveSession(j.session_id); loadState(pass, j.session_id); } }}
          onRenameBranch={async () => { const t = window.prompt('Новое имя:'); if (!t) return; await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_RENAME', sessionId: activeSession, title: t }) }); loadState(pass, activeSession); }}
          onDeleteBranch={async sid => { if (!window.confirm('Удалить ветку?')) return; await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_DELETE', sessionId: sid }) }); loadState(pass, ''); }}
          messages={messages} onSendMessage={sendMessage}
          onPinNote={async (txt, rl) => { await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'PIN_MEMORY', sessionId: activeSession, roleLabel: rl, text: txt.replace(/^\[.*?\]\n/, '') }) }); setStatusLog('📌 Сохранено в Золотую память'); loadState(pass, activeSession, true); }}
          onRetryMsg={idx => { for (let i = idx; i >= 0; i--) if (messages[i]?.role === 'user') { sendMessage(messages[i].message, false); break; } }}
          pass={pass} setAvatarState={setAvatarState} setStatusLog={setStatusLog}
        />
      </WinBox>

      <WinBox title={'📋 Canvas · ' + canvasTitle} winState={wins.canvas} onFocus={() => focusWin('canvas')} onChange={p => updateWin('canvas', p)} onMinimize={() => updateWin('canvas', { minimized: true })}>
        <CanvasWindow
          canvases={canvases} selectedIdx={selectedCanvasIdx}
          onSelectIdx={idx => { setSelectedCanvasIdx(idx); if (canvases.at(idx)) { setCanvasTitle(canvases.at(idx).title); setCanvasBody(canvases.at(idx).body); } }}
          title={canvasTitle} onChangeTitle={setCanvasTitle} body={canvasBody} onChangeBody={setCanvasBody} onApplyPin={applyPin} onApplyGuardian={applyGuardianPatch}
        />
      </WinBox>

      <WinBox title="🗄️ Универсальные Базы Данных (все узлы и станции)" winState={wins.db} onFocus={() => focusWin('db')} onChange={p => updateWin('db', p)} onMinimize={() => updateWin('db', { minimized: true })}>
        <DatabaseExplorer nodes={nodes} sheets={sheets} />
      </WinBox>

      <WinBox title="🔬 Рентген и Аудит Системы (X-Ray)" winState={wins.xray} onFocus={() => focusWin('xray')} onChange={p => updateWin('xray', p)} onMinimize={() => updateWin('xray', { minimized: true })}>
        <XrayPanel xrayData={xrayData} onRefresh={openXray} />
      </WinBox>

      <WinBox title="📌 Золотая Память Основателя" winState={wins.pin} onFocus={() => focusWin('pin')} onChange={p => updateWin('pin', p)} onMinimize={() => updateWin('pin', { minimized: true })}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
          {pinnedMemory.length === 0 ? <div style={{ color: '#94a3b8' }}>Пока нет закреплённых пометок.</div> : pinnedMemory.map(p => (
            <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', background: '#1e293b', padding: '6px 10px', borderRadius: 6 }}>
              <span>{p.note_text}</span>
              <button onClick={async () => { await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'UNPIN_MEMORY', id: p.id }) }); loadState(pass, activeSession, true); }} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer' }}>✕</button>
            </div>
          ))}
        </div>
      </WinBox>
    </div>
  );
}
