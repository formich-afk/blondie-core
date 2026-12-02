'use client';
import React, { useState, useEffect, useRef } from 'react';
import MasterTopBar from '../components/MasterTopBar';
import WinBox from '../components/WinBox';
import ChatWindow from '../components/ChatWindow';
import CanvasWindow from '../components/CanvasWindow';
import { DatabaseExplorer, XrayPanel } from '../components/DataAndXray';

const LS_SESSIONS_KEY = 'chucha_os_sessions_v1';
const LS_MSGS_PREFIX = 'chucha_os_msgs_v1_';

export default function ChuchaDesktopOS() {
  const [pass, setPass] = useState('');
  const [authed, setAuthed] = useState(false);
  const [avatarState, setAvatarState] = useState('SLEEP');
  const [sourceBadge, setSourceBadge] = useState('Чуча OS');
  const [routerMode, setRouterMode] = useState('AUTO');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechText, setSpeechText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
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
    chat: { open: true, minimized: false, maximized: false, x: 10, y: 66, w: 760, h: 636, z: 12 },
    canvas: { open: true, minimized: false, maximized: false, x: 780, y: 66, w: 460, h: 636, z: 11 },
    db: { open: false, minimized: false, maximized: false, x: 60, y: 84, w: 860, h: 560, z: 10 },
    xray: { open: false, minimized: false, maximized: false, x: 120, y: 96, w: 740, h: 520, z: 9 },
    pin: { open: false, minimized: false, maximized: false, x: 180, y: 112, w: 540, h: 420, z: 8 }
  });
  const topZ = useRef(20);
  const muteVoiceRef = useRef(false);
  const voicesRef = useRef([]);

  useEffect(() => {
    const saved = localStorage.getItem('xiox_owner_pass') || '';
    if (saved) { setPass(saved); loadState(saved, ''); }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      const loadVoices = () => { voicesRef.current = window.speechSynthesis.getVoices() || []; };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

  useEffect(() => {
    if (!authed || !sessions.length) return;
    try { localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(sessions)); } catch (_) {}
  }, [sessions, authed]);

  useEffect(() => {
    if (!authed || !activeSession) return;
    try {
      const cleanMsgs = messages.filter(m => !m.isTemp);
      localStorage.setItem(LS_MSGS_PREFIX + activeSession, JSON.stringify(cleanMsgs));
      setSessions(prev => prev.map(s => s.session_id === activeSession ? { ...s, msg_count: cleanMsgs.length, updated_at: new Date().toISOString() } : s));
    } catch (_) {}
  }, [messages, activeSession, authed]);

  useEffect(() => {
    if (reloadCountdown === null) return;
    if (reloadCountdown <= 0) {
      const u = new URL(window.location.href);
      u.searchParams.set('_v', String(Date.now()));
      window.location.replace(u.toString());
      return;
    }
    const t = setTimeout(() => setReloadCountdown(c => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(t);
  }, [reloadCountdown]);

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
    const H = (typeof window !== 'undefined' ? window.innerHeight : 760) - 66;
    const cols = keys.length === 1 ? 1 : 2;
    const rows = Math.ceil(keys.length / cols);
    const cellW = Math.floor((W - 20) / cols);
    const cellH = Math.floor((H - 12) / rows);
    setWins(prev => {
      const next = { ...prev };
      keys.forEach((k, idx) => {
        const c = idx % cols, r = Math.floor(idx / cols);
        next[k] = { ...next[k], maximized: false, x: 8 + c * cellW, y: 64 + r * cellH, w: cellW - 8, h: cellH - 8 };
      });
      return next;
    });
  }

  function getLocalSessions() {
    try {
      const raw = localStorage.getItem(LS_SESSIONS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
  }

  function getLocalMsgs(sid) {
    try {
      const raw = localStorage.getItem(LS_MSGS_PREFIX + sid);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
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

      const localSes = getLocalSessions();
      const serverSes = j.sessions || [];
      const mergedMap = new Map();
      [...localSes, ...serverSes].forEach(s => { if (s && s.session_id) mergedMap.set(s.session_id, s); });
      let finalSessions = Array.from(mergedMap.values());
      if (!finalSessions.length) {
        const defId = 'SES-' + Date.now();
        finalSessions = [{ session_id: defId, title: 'Чуча OS · Старт', updated_at: new Date().toISOString(), msg_count: 0 }];
      }
      const targetSid = sid && mergedMap.has(sid) ? sid : (finalSessions[0]?.session_id || j.activeSessionId);
      setSessions(finalSessions);
      setActiveSession(targetSid);

      const localMsgs = getLocalMsgs(targetSid);
      const serverMsgs = j.messages || [];
      setMessages(localMsgs.length >= serverMsgs.length ? localMsgs : serverMsgs);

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
    muteVoiceRef.current = true;
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setSpeechText('');
    setAvatarState('SLEEP');
  }

  function pickVoiceByGender(gender = 'female') {
    const list = voicesRef.current.length ? voicesRef.current : (typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis.getVoices() : []);
    const ru = list.filter(v => /ru/i.test(v.lang));
    if (gender === 'male') {
      return ru.find(v => /pavel|yuri|dmitri|maxim|aleksandr|male|муж/i.test(v.name)) || ru[0] || null;
    }
    return ru.find(v => /irina|svetlana|milena|katya|google|female|жен/i.test(v.name)) || ru[0] || null;
  }

  function speakText(raw, onDone = null, gender = null) {
    muteVoiceRef.current = false;
    const activeGender = gender || (routerMode === 'DEV' ? 'male' : 'female');
    if (typeof window === 'undefined' || !window.speechSynthesis) { if (onDone) onDone(); return; }
    window.speechSynthesis.cancel();
    const clean = String(raw || '').replace(/\[\[[\s\S]*?\]\]/g, '').replace(/[#*`_\[\]>~]/g, '').replace(/\s+/g, ' ').trim();
    if (!clean) { if (onDone) onDone(); return; }
    const chunks = clean.match(/[^.!?]+[.!?]*/g)?.map(s => s.trim()).filter(Boolean) || [clean];
    const voice = pickVoiceByGender(activeGender);
    let idx = 0;
    const speakNext = () => {
      if (muteVoiceRef.current || idx >= chunks.length) {
        setIsSpeaking(false);
        setSpeechText('');
        setAvatarState('SLEEP');
        if (!muteVoiceRef.current && onDone) onDone();
        return;
      }
      const phrase = chunks[idx++];
      const u = new SpeechSynthesisUtterance(phrase);
      u.lang = 'ru-RU';
      if (voice) u.voice = voice;
      if (activeGender === 'male') {
        u.pitch = 0.85;
        u.rate = 1.22;
      } else {
        u.pitch = 1.08;
        u.rate = 1.28;
      }
      u.onstart = () => {
        if (!muteVoiceRef.current) {
          setIsSpeaking(true);
          setSpeechText(phrase);
          setAvatarState('SPEAKING');
        }
      };
      u.onend = () => speakNext();
      u.onerror = () => {
        setIsSpeaking(false);
        setSpeechText('');
        setAvatarState('SLEEP');
        if (onDone) onDone();
      };
      window.speechSynthesis.speak(u);
    };
    speakNext();
  }

  async function sendMessage(msg, fromVoice = false, includeCanvas = false, forcedMode = null, onSpeechDone = null) {
    const activeMode = forcedMode || routerMode;
    const t0 = performance.now();
    let sec = 0;
    setMessages(prev => [
      ...prev,
      { role: 'user', message: includeCanvas ? msg + ' 📎[+Canvas]' : msg },
      { role: 'model', message: '⏳ Думаю (0.0с)...', isTemp: true }
    ]);
    setAvatarState('THINKING');
    const timer = setInterval(() => {
      sec += 0.2;
      setMessages(prev => prev.map((m, idx) => idx === prev.length - 1 && m.isTemp ? { ...m, message: '⏳ Думаю (' + sec.toFixed(1) + 'с)...' } : m));
    }, 200);

    try {
      const res = await fetch('/api/xiox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
        body: JSON.stringify({ sessionId: activeSession, text: msg, canvasContext: includeCanvas ? canvasBody : '', routerMode: activeMode })
      });
      const rawText = await res.text();
      clearInterval(timer);
      const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
      let j;
      try { j = JSON.parse(rawText); } catch (_) { throw new Error('Сервер вернул таймаут или HTML вместо JSON (' + res.status + ')'); }
      if (!j.ok) {
        setMessages(prev => prev.filter(m => !m.isTemp));
        setAvatarState('ERROR');
        setStatusLog(j.error || 'Ошибка');
        if (onSpeechDone) onSpeechDone();
        return;
      }
      const replyText = String(j.reply || '').trim() || '✅ Готово.';
      const meta = {
        roleLabel: j.meta?.roleLabel || (activeMode === 'DEV' ? '💻 Главный Инженер' : '⚡ Чуча'),
        usedModel: j.meta?.usedModel || 'gemini',
        elapsedSec,
        speakerGender: j.meta?.speakerGender || (activeMode === 'DEV' ? 'male' : 'female')
      };
      setMessages(prev => [...prev.filter(m => !m.isTemp), { role: 'model', model: meta.usedModel, meta, message: replyText }]);
      setSessions(prev => prev.map(s => s.session_id === activeSession && (s.title === 'Чуча OS · Старт' || s.title === 'Новая ветка') ? { ...s, title: msg.slice(0, 32) + (msg.length > 32 ? '...' : '') } : s));
      setAvatarState('SLEEP');
      if (j.meta?.sourceBadge) setSourceBadge(j.meta.sourceBadge);
      if (j.canvas) { setCanvasTitle(j.canvas.title); setCanvasBody(j.canvas.body); focusWin('canvas'); }
      if (fromVoice) speakText(replyText, onSpeechDone, meta.speakerGender);
      else if (onSpeechDone) onSpeechDone();
    } catch (e) {
      clearInterval(timer);
      setMessages(prev => prev.filter(m => !m.isTemp));
      setAvatarState('ERROR');
      setStatusLog(e.message);
      if (onSpeechDone) onSpeechDone();
    }
  }

  async function applyPin(pin) {
    if (!/^\d{6}$/.test(pin.trim())) { setStatusLog('Введите ровно 6 цифр PIN'); return; }
    const res = await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'APPLY_PIN_PATCH', sessionId: activeSession, pin: pin.trim() }) });
    const j = await res.json();
    setStatusLog(j.ok ? j.report : '❌ ' + j.error);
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
    ev.target.value = '';
  }

  async function openXray() {
    focusWin('xray');
    const res = await fetch('/api/xiox?mode=xray', { headers: { 'x-xiox-pass': pass } });
    setXrayData(await res.json());
  }

  function handleSelectSession(sid) {
    setActiveSession(sid);
    setMessages(getLocalMsgs(sid));
    loadState(pass, sid);
  }

  async function handleCreateBranch() {
    const t = window.prompt('Имя ветки:');
    if (t === null) return;
    const title = t.trim() || 'Новая ветка';
    const localId = 'SES-' + Date.now();
    const newSes = { session_id: localId, title, updated_at: new Date().toISOString(), msg_count: 0 };
    setSessions(prev => [newSes, ...prev]);
    setActiveSession(localId);
    setMessages([]);
    try {
      await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_CREATE', title }) });
    } catch (_) {}
  }

  async function handleRenameBranch() {
    const t = window.prompt('Новое имя:');
    if (!t) return;
    const title = t.trim();
    setSessions(prev => prev.map(s => s.session_id === activeSession ? { ...s, title } : s));
    try {
      await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_RENAME', sessionId: activeSession, title }) });
    } catch (_) {}
  }

  async function handleDeleteBranch(sid) {
    if (!window.confirm('Удалить ветку?')) return;
    try { localStorage.removeItem(LS_MSGS_PREFIX + sid); } catch (_) {}
    setSessions(prev => {
      const next = prev.filter(s => s.session_id !== sid);
      if (sid === activeSession) {
        const nextActive = next[0]?.session_id || ('SES-' + Date.now());
        if (!next.length) next.push({ session_id: nextActive, title: 'Чуча OS · Старт', updated_at: new Date().toISOString(), msg_count: 0 });
        setActiveSession(nextActive);
        setMessages(getLocalMsgs(nextActive));
      }
      return next;
    });
    try {
      await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_DELETE', sessionId: sid }) });
    } catch (_) {}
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
        isSpeaking={isSpeaking} speechText={speechText} micLevel={micLevel} onShutUp={shutUpNow}
        onUploadExcel={uploadExcel} pinCount={pinnedMemory.length}
      />

      {(statusLog || reloadCountdown !== null) && (
        <div style={{ position: 'fixed', top: 60, left: 0, right: 0, zIndex: 998, background: reloadCountdown !== null ? '#1e1b4b' : '#172554', color: '#93c5fd', fontSize: 12, padding: '5px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>
            {statusLog} {reloadCountdown !== null ? `⏳ Vercel собирает билд — автообновление без кэша через ${reloadCountdown}с...` : ''}
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {reloadCountdown !== null && (
              <button onClick={() => setReloadCountdown(0)} style={{ padding: '2px 8px', borderRadius: 5, background: '#4f46e5', color: '#fff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>🔄 Обновить сейчас</button>
            )}
            <button onClick={() => { setStatusLog(''); setReloadCountdown(null); }} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>✕</button>
          </div>
        </div>
      )}

      <WinBox title="💬 Командный центр · Чуча OS" winState={wins.chat} onFocus={() => focusWin('chat')} onChange={p => updateWin('chat', p)} onMinimize={() => updateWin('chat', { minimized: true })}>
        <ChatWindow
          sessions={sessions} activeSession={activeSession}
          onSelectSession={handleSelectSession}
          onCreateBranch={handleCreateBranch}
          onRenameBranch={handleRenameBranch}
          onDeleteBranch={handleDeleteBranch}
          messages={messages} onSendMessage={sendMessage} onSpeakText={speakText} isSpeaking={isSpeaking}
          onMicLevel={setMicLevel}
          onPinNote={async (txt, rl) => { await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'PIN_MEMORY', sessionId: activeSession, roleLabel: rl, text: txt }) }); setStatusLog('📌 Сохранено в память'); }}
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

      <WinBox title="🗄️ Базы Данных" winState={wins.db} onFocus={() => focusWin('db')} onChange={p => updateWin('db', p)} onMinimize={() => updateWin('db', { minimized: true })}>
        <DatabaseExplorer nodes={nodes} sheets={sheets} />
      </WinBox>

      <WinBox title="🔬 Рентген и Аудит Системы (X-Ray)" winState={wins.xray} onFocus={() => focusWin('xray')} onChange={p => updateWin('xray', p)} onMinimize={() => updateWin('xray', { minimized: true })}>
        <XrayPanel xrayData={xrayData} onRefresh={openXray} pass={pass} />
      </WinBox>

      <WinBox title="📌 Закреплённая Память" winState={wins.pin} onFocus={() => focusWin('pin')} onChange={p => updateWin('pin', p)} onMinimize={() => updateWin('pin', { minimized: true })}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
          {pinnedMemory.length === 0 ? <div style={{ color: '#94a3b8' }}>Пока нет закреплённых пометок.</div> : pinnedMemory.map(p => (
            <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', background: '#1e293b', padding: '6px 10px', borderRadius: 6 }}>
              <span>{p.note_text}</span>
              <button onClick={async () => { await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'UNPIN_MEMORY', id: p.id }) }); }} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer' }}>✕</button>
            </div>
          ))}
        </div>
      </WinBox>
    </div>
  );
}