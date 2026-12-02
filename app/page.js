'use client';
import React, { useState, useEffect, useRef } from 'react';
import MasterTopBar from '../components/MasterTopBar';
import HudPerimeter from '../components/HudPerimeter';
import WinBox from '../components/WinBox';
import ChatWindow from '../components/ChatWindow';
import CanvasWindow from '../components/CanvasWindow';
import { DatabaseExplorer, XrayPanel } from '../components/DataAndXray';

const LS_SESSIONS_KEY = 'chucha_os_sessions_v1';
const LS_MSGS_PREFIX = 'chucha_os_msgs_v1_';
const LS_CANVAS_PREFIX = 'chucha_os_canvas_v1_';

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
    chat: { open: true, minimized: false, maximized: false, x: 12, y: 64, w: 760, h: 635, z: 12 },
    canvas: { open: true, minimized: false, maximized: false, x: 782, y: 64, w: 460, h: 635, z: 11 },
    db: { open: false, minimized: false, maximized: false, x: 60, y: 82, w: 860, h: 560, z: 10 },
    xray: { open: false, minimized: false, maximized: false, x: 120, y: 95, w: 740, h: 520, z: 9 },
    pin: { open: false, minimized: false, maximized: false, x: 180, y: 110, w: 540, h: 420, z: 8 }
  });
  const topZ = useRef(20);
  const muteVoiceRef = useRef(false);
  const voicesRef = useRef([]);

  useEffect(() => {
    const saved = localStorage.getItem('xiox_owner_pass') || '';
    if (saved) { setPass(saved); initFreshSessionOnBoot(saved); }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      const loadVoices = () => { voicesRef.current = window.speechSynthesis.getVoices() || []; };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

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

  function getLocalSessions() {
    try { return JSON.parse(localStorage.getItem(LS_SESSIONS_KEY) || '[]'); } catch (_) { return []; }
  }
  function saveLocalSessions(list) {
    try { localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(list.slice(0, 60))); } catch (_) {}
  }
  function getLocalMsgs(sid) {
    try { return JSON.parse(localStorage.getItem(LS_MSGS_PREFIX + sid) || '[]'); } catch (_) { return []; }
  }
  function saveLocalMsgs(sid, list) {
    if (!sid) return;
    try { localStorage.setItem(LS_MSGS_PREFIX + sid, JSON.stringify(list.filter(m => !m.isTemp).slice(-120))); } catch (_) {}
  }

  async function initFreshSessionOnBoot(pw) {
    try {
      setAvatarState('THINKING');
      const now = new Date();
      const stamp = String(now.getDate()).padStart(2, '0') + '.' + String(now.getMonth() + 1).padStart(2, '0') + ' ' + String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      const defaultTitle = 'Новая ветка · ' + stamp;
      const newSid = 'SES-' + Date.now();

      const res = await fetch('/api/xiox', { headers: { 'x-xiox-pass': pw, 'x-xiox-session': '' } });
      if (res.status === 401) { setAvatarState('ERROR'); setStatusLog('Неверный пароль'); return; }
      const j = await res.json();
      if (!j.ok) { setAvatarState('ERROR'); setStatusLog(j.error || 'Ошибка'); return; }

      setAuthed(true);
      localStorage.setItem('xiox_owner_pass', pw);

      const remoteSessions = j.sessions || [];
      const localSessions = getLocalSessions();
      const mergedMap = new Map();
      [...remoteSessions, ...localSessions].forEach(s => { if (s?.session_id) mergedMap.set(s.session_id, s); });

      const freshObj = { session_id: newSid, title: defaultTitle, updated_at: new Date().toISOString() };
      const allSessions = [freshObj, ...Array.from(mergedMap.values())];

      setActiveSession(newSid);
      setSessions(allSessions);
      saveLocalSessions(allSessions);
      setMessages([]);
      setPinnedMemory(j.pinnedMemory || []);
      setCanvases([]);
      setCanvasTitle('Рабочий Canvas');
      setCanvasBody('');
      setNodes(j.nodes || []);
      setSheets(j.sheets || []);
      setAvatarState('SLEEP');
    } catch (e) { setAvatarState('ERROR'); setStatusLog(e.message); }
  }

  async function loadSessionBranch(pw, sid) {
    try {
      setAvatarState('THINKING');
      setActiveSession(sid);
      const localM = getLocalMsgs(sid);
      if (localM.length) setMessages(localM);

      const res = await fetch('/api/xiox', { headers: { 'x-xiox-pass': pw, 'x-xiox-session': sid } });
      const j = await res.json();
      if (j.ok) {
        const remoteM = j.messages || [];
        const finalM = remoteM.length >= localM.length ? remoteM : localM;
        setMessages(finalM);
        saveLocalMsgs(sid, finalM);

        const remoteSessions = j.sessions || [];
        const localSessions = getLocalSessions();
        const mergedMap = new Map();
        [...localSessions, ...remoteSessions].forEach(s => { if (s?.session_id) mergedMap.set(s.session_id, s); });
        const mergedList = Array.from(mergedMap.values());
        setSessions(mergedList);
        saveLocalSessions(mergedList);

        const cList = j.canvases || [];
        setCanvases(cList);
        setSelectedCanvasIdx(0);
        if (cList.length > 0) { setCanvasTitle(cList.at(0).title); setCanvasBody(cList.at(0).body); }
        else {
          try {
            const savedC = JSON.parse(localStorage.getItem(LS_CANVAS_PREFIX + sid) || 'null');
            if (savedC) { setCanvasTitle(savedC.title || 'Рабочий Canvas'); setCanvasBody(savedC.body || ''); }
            else { setCanvasTitle('Рабочий Canvas'); setCanvasBody(''); }
          } catch (_) { setCanvasTitle('Рабочий Canvas'); setCanvasBody(''); }
        }
      }
      setAvatarState('SLEEP');
    } catch (e) { setAvatarState('ERROR'); setStatusLog(e.message); }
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

  function shutUpNow() {
    muteVoiceRef.current = true;
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setSpeechText('');
    setAvatarState('SLEEP');
  }

  function pickVoiceByGender(gender) {
    const list = voicesRef.current.length ? voicesRef.current : (typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis.getVoices() : []);
    const ru = list.filter(v => /ru/i.test(v.lang));
    if (gender === 'male') {
      return ru.find(v => /pavel|yuri|dmitr|maxim|alex|male|муж/i.test(v.name)) || ru[1] || ru[0] || null;
    }
    return ru.find(v => /irina|svetlana|milena|katya|google|female|жен/i.test(v.name)) || ru[0] || null;
  }

  function speakText(raw, onDone = null, gender = 'female') {
    muteVoiceRef.current = false;
    if (typeof window === 'undefined' || !window.speechSynthesis) { if (onDone) onDone(); return; }
    window.speechSynthesis.cancel();
    const clean = String(raw || '').replace(/\[\[[\s\S]*?\]\]/g, '').replace(/[#*`_\[\]>~]/g, '').replace(/\s+/g, ' ').trim();
    if (!clean) { if (onDone) onDone(); return; }
    const chunks = clean.match(/[^.!?]+[.!?]*/g)?.map(s => s.trim()).filter(Boolean) || [clean];
    const voice = pickVoiceByGender(gender);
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
      if (gender === 'male') {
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
      u.onerror = () => { setIsSpeaking(false); setSpeechText(''); setAvatarState('SLEEP'); if (onDone) onDone(); };
      window.speechSynthesis.speak(u);
    };
    speakNext();
  }

  async function sendMessage(msg, fromVoice = false, includeCanvas = false, forcedMode = null, onSpeechDone = null) {
    const activeMode = forcedMode || routerMode;
    const t0 = performance.now();
    let sec = 0;
    const userMsgObj = { role: 'user', message: includeCanvas ? msg + ' 📎[+Canvas]' : msg };
    const isFirstInSession = messages.length === 0;

    setMessages(prev => [
      ...prev,
      userMsgObj,
      { role: 'model', message: '⏳ Думает (0.0с)...', isTemp: true }
    ]);
    setAvatarState('THINKING');

    if (isFirstInSession && activeSession) {
      const smartTitle = msg.slice(0, 34) + (msg.length > 34 ? '...' : '');
      setSessions(prev => {
        const next = prev.map(s => s.session_id === activeSession ? { ...s, title: smartTitle, updated_at: new Date().toISOString() } : s);
        saveLocalSessions(next);
        return next;
      });
    }

    const timer = setInterval(() => {
      sec += 0.2;
      setMessages(prev => prev.map((m, idx) => idx === prev.length - 1 && m.isTemp ? { ...m, message: '⏳ Думает (' + sec.toFixed(1) + 'с)...' } : m));
    }, 200);

    try {
      const res = await fetch('/api/xiox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
        body: JSON.stringify({ sessionId: activeSession, text: msg, canvasContext: includeCanvas ? canvasBody : '', routerMode: activeMode })
      });
      const rawText = await res.text();
      clearInterval(timer);
      let j;
      try { j = JSON.parse(rawText); } catch (_) { throw new Error('Сервер вернул таймаут или HTML (' + res.status + ')'); }
      if (!j.ok) {
        setMessages(prev => prev.filter(m => !m.isTemp));
        setAvatarState('ERROR');
        setStatusLog(j.error || 'Ошибка');
        if (onSpeechDone) onSpeechDone();
        return;
      }
      const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
      const replyText = String(j.reply || '').trim() || '✅ Готово.';
      const gender = j.meta?.speakerGender || (activeMode === 'DEV' ? 'male' : 'female');
      const modelMsgObj = {
        role: 'model',
        model: j.meta?.usedModel || 'gemini-3.8-flash',
        roleLabel: j.meta?.roleLabel || (activeMode === 'DEV' ? '💻 Главный Инженер' : '⚡ Чуча'),
        elapsedSec,
        speakerGender: gender,
        message: replyText
      };

      setMessages(prev => {
        const updated = [...prev.filter(m => !m.isTemp), modelMsgObj];
        saveLocalMsgs(activeSession, updated);
        return updated;
      });
      setAvatarState('SLEEP');
      if (j.meta?.sourceBadge) setSourceBadge(j.meta.sourceBadge);
      if (j.canvas) {
        setCanvasTitle(j.canvas.title);
        setCanvasBody(j.canvas.body);
        try { localStorage.setItem(LS_CANVAS_PREFIX + activeSession, JSON.stringify({ title: j.canvas.title, body: j.canvas.body })); } catch (_) {}
        focusWin('canvas');
      }
      if (fromVoice) speakText(replyText, onSpeechDone, gender);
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

  if (!authed) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#050811' }}>
        <div style={{ background: '#0f172a', padding: 28, borderRadius: 14, border: '1px solid #1e293b', width: 340 }}>
          <h3 style={{ margin: '0 0 12px', color: '#f8fafc' }}>CHUCHA OS · COMMAND CENTER</h3>
          <input type="password" placeholder="OWNER_PASSWORD" value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => e.key === 'Enter' && initFreshSessionOnBoot(pass)} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', marginBottom: 12 }} />
          <button onClick={() => initFreshSessionOnBoot(pass)} style={{ width: '100%', padding: 10, borderRadius: 8, background: '#ec4899', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>Войти в Мастер-Пульт</button>
          {statusLog && <div style={{ color: '#f87171', fontSize: 12, marginTop: 10 }}>{statusLog}</div>}
        </div>
      </div>
    );
  }

  return (
    <div style={{ height: '100vh', overflow: 'hidden', background: '#050811', position: 'relative' }}>
      <HudPerimeter routerMode={routerMode} avatarState={avatarState} speechText={speechText} micLevel={micLevel} />

      <MasterTopBar
        avatarState={avatarState} sourceBadge={sourceBadge} wins={wins}
        onToggleWin={toggleWin} onOpenXray={openXray} onTile={tileOpenWindows}
        routerMode={routerMode} onChangeRouter={setRouterMode}
        isSpeaking={isSpeaking} onShutUp={shutUpNow}
        onUploadExcel={uploadExcel} pinCount={pinnedMemory.length}
      />

      {(statusLog || reloadCountdown !== null) && (
        <div style={{ position: 'fixed', top: 54, left: 10, right: 10, zIndex: 998, background: reloadCountdown !== null ? '#1e1b4b' : '#172554', color: '#93c5fd', fontSize: 12, padding: '5px 14px', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
          onSelectSession={sid => loadSessionBranch(pass, sid)}
          onCreateBranch={async () => {
            const t = window.prompt('Имя новой ветки:');
            if (t === null) return;
            const newSid = 'SES-' + Date.now();
            const title = t || 'Новая ветка';
            const next = [{ session_id: newSid, title, updated_at: new Date().toISOString() }, ...sessions];
            setSessions(next);
            saveLocalSessions(next);
            setActiveSession(newSid);
            setMessages([]);
            fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_CREATE', title }) }).catch(() => {});
          }}
          onRenameBranch={async () => {
            const t = window.prompt('Новое имя:');
            if (!t) return;
            const next = sessions.map(s => s.session_id === activeSession ? { ...s, title: t } : s);
            setSessions(next);
            saveLocalSessions(next);
            fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_RENAME', sessionId: activeSession, title: t }) }).catch(() => {});
          }}
          onDeleteBranch={async sid => {
            if (!window.confirm('Удалить ветку?')) return;
            const next = sessions.filter(s => s.session_id !== sid);
            setSessions(next);
            saveLocalSessions(next);
            try { localStorage.removeItem(LS_MSGS_PREFIX + sid); localStorage.removeItem(LS_CANVAS_PREFIX + sid); } catch (_) {}
            if (sid === activeSession) {
              if (next.length) loadSessionBranch(pass, next[0].session_id);
              else initFreshSessionOnBoot(pass);
            }
            fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'SESSION_DELETE', sessionId: sid }) }).catch(() => {});
          }}
          messages={messages} onSendMessage={sendMessage} onSpeakText={speakText} isSpeaking={isSpeaking} onShutUp={shutUpNow}
          onChangeRouter={setRouterMode}
          onPinNote={async (txt, rl) => { await fetch('/api/xiox', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass }, body: JSON.stringify({ action: 'PIN_MEMORY', sessionId: activeSession, roleLabel: rl, text: txt }) }); setStatusLog('📌 Сохранено в память'); }}
          onRetryMsg={idx => { for (let i = idx; i >= 0; i--) if (messages[i]?.role === 'user') { sendMessage(messages[i].message, false); break; } }}
          pass={pass} setAvatarState={setAvatarState} setStatusLog={setStatusLog} onMicLevel={setMicLevel}
        />
      </WinBox>

      <WinBox title={'📋 Canvas · ' + canvasTitle} winState={wins.canvas} onFocus={() => focusWin('canvas')} onChange={p => updateWin('canvas', p)} onMinimize={() => updateWin('canvas', { minimized: true })}>
        <CanvasWindow
          canvases={canvases} selectedIdx={selectedCanvasIdx}
          onSelectIdx={idx => { setSelectedCanvasIdx(idx); if (canvases.at(idx)) { setCanvasTitle(canvases.at(idx).title); setCanvasBody(canvases.at(idx).body); } }}
          title={canvasTitle} onChangeTitle={setCanvasTitle} body={canvasBody} onChangeBody={b => { setCanvasBody(b); try { localStorage.setItem(LS_CANVAS_PREFIX + activeSession, JSON.stringify({ title: canvasTitle, body: b })); } catch (_) {} }} onApplyPin={applyPin} onApplyGuardian={applyGuardianPatch}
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
