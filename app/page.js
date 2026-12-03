'use client';
import React, { useState, useEffect, useRef } from 'react';
import MasterTopBar from '../components/MasterTopBar';
import WinBox from '../components/WinBox';
import ChatWindow from '../components/ChatWindow';
import CanvasWindow from '../components/CanvasWindow';
import DataAndXray from '../components/DataAndXray';
import HudPerimeter from '../components/HudPerimeter';

function formatBranchDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function XioxPage() {
  const [appVersion, setAppVersion] = useState('v8.16.0');
  const [routerMode, setRouterMode] = useState('AUTO');
  const [avatarState, setAvatarState] = useState('IDLE');
  const [sourceBadge, setSourceBadge] = useState('Чуча OS');
  const [isSpeaking, setIsSpeaking] = useState(false);

  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState('default');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState(null);
  const [isThinking, setIsThinking] = useState(false);

  const [canvases, setCanvases] = useState([]);
  const [selectedCanvasIdx, setSelectedCanvasIdx] = useState(0);
  const [canvasTitle, setCanvasTitle] = useState('Canvas v1');
  const [canvasBody, setCanvasBody] = useState('');

  const [dbRecords, setDbRecords] = useState([]);
  const [pinMemories, setPinMemories] = useState([]);
  const [xrayData, setXrayData] = useState(null);
  const [sysNotice, setSysNotice] = useState('');

  const [wins, setWins] = useState({
    chat: { open: true, minimized: false, x: 24, y: 68, w: 620, h: 640, z: 10 },
    canvas: { open: true, minimized: false, x: 660, y: 68, w: 560, h: 640, z: 9 },
    db: { open: false, minimized: false, x: 120, y: 110, w: 520, h: 460, z: 8 },
    pin: { open: false, minimized: false, x: 180, y: 140, w: 480, h: 420, z: 7 },
    xray: { open: false, minimized: false, x: 240, y: 90, w: 720, h: 560, z: 6 }
  });

  const topZRef = useRef(12);

  useEffect(() => {
    loadInitialState();
  }, []);

  async function loadInitialState() {
    try {
      const res = await fetch('/api/xiox?action=init');
      if (!res.ok) return;
      const data = await res.json();
      if (data.versionTag) setAppVersion(data.versionTag);
      if (Array.isArray(data.sessions) && data.sessions.length > 0) {
        setSessions(data.sessions);
        const firstId = data.sessions[0].session_id || 'default';
        setActiveSessionId(firstId);
        loadSessionMessages(firstId);
      } else {
        const initTitle = `Ветка ${formatBranchDate()}`;
        setSessions([{ session_id: 'default', title: initTitle, created_at: new Date().toISOString() }]);
      }
      if (Array.isArray(data.canvases)) {
        setCanvases(data.canvases);
        if (data.canvases.length > 0) {
          setSelectedCanvasIdx(0);
          setCanvasTitle(data.canvases[0].title || 'Canvas v1');
          setCanvasBody(data.canvases[0].body || '');
        }
      }
      if (Array.isArray(data.memories)) setPinMemories(data.memories);
      if (Array.isArray(data.records)) setDbRecords(data.records);
    } catch (_) {}
  }

  async function loadSessionMessages(sid) {
    try {
      const res = await fetch(`/api/xiox?action=messages&session_id=${encodeURIComponent(sid)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.messages)) setMessages(data.messages);
    } catch (_) {}
  }

  function handleSelectSession(sid) {
    setActiveSessionId(sid);
    loadSessionMessages(sid);
  }

  async function handleNewSession() {
    const newId = 'sess_' + Date.now();
    const createdTitle = `Ветка ${formatBranchDate(new Date())}`;
    const newSess = { session_id: newId, title: createdTitle, created_at: new Date().toISOString() };
    setSessions((prev) => [newSess, ...prev]);
    setActiveSessionId(newId);
    setMessages([]);
    try {
      await fetch('/api/xiox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_session', session_id: newId, title: createdTitle })
      });
    } catch (_) {}
  }

  async function handleRenameSession(sid, newTitle) {
    const clean = String(newTitle || '').trim();
    if (!clean) return;
    setSessions((prev) => prev.map((s) => (s.session_id === sid ? { ...s, title: clean } : s)));
    try {
      await fetch('/api/xiox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rename_session', session_id: sid, title: clean })
      });
    } catch (_) {}
  }

  function toggleWin(key) {
    topZRef.current += 1;
    setWins((prev) => {
      const cur = prev[key] || { open: false, minimized: false, x: 100, y: 100, w: 540, h: 480 };
      const willOpen = !cur.open || cur.minimized;
      return {
        ...prev,
        [key]: { ...cur, open: willOpen, minimized: false, z: topZRef.current }
      };
    });
  }

  function focusWin(key) {
    topZRef.current += 1;
    setWins((prev) => ({
      ...prev,
      [key]: { ...prev[key], z: topZRef.current }
    }));
  }

  function tileWindows() {
    setWins((prev) => ({
      ...prev,
      chat: { ...prev.chat, open: true, minimized: false, x: 16, y: 64, w: 640, h: 660, z: 11 },
      canvas: { ...prev.canvas, open: true, minimized: false, x: 670, y: 64, w: 580, h: 660, z: 10 }
    }));
  }

  async function openXray() {
    toggleWin('xray');
    try {
      const res = await fetch('/api/xiox?action=xray');
      if (res.ok) {
        const data = await res.json();
        setXrayData(data);
      }
    } catch (_) {}
  }

  async function handleSendMessage(customText) {
    const textToSend = String(customText !== undefined ? customText : input).trim();
    if ((!textToSend && !attachedImage) || isThinking) return;

    const userMsg = {
      id: 'u_' + Date.now(),
      role: 'user',
      content: textToSend || '[Изображение]',
      image_data: attachedImage || null,
      created_at: new Date().toISOString()
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    const imagePayload = attachedImage;
    setAttachedImage(null);
    setIsThinking(true);
    setAvatarState('THINKING');

    try {
      const res = await fetch('/api/xiox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'chat',
          session_id: activeSessionId,
          router_mode: routerMode,
          message: textToSend,
          image_data: imagePayload,
          canvas_context: { title: canvasTitle, body: canvasBody }
        })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setAvatarState('ERROR');
        setMessages((prev) => [
          ...prev,
          { id: 'err_' + Date.now(), role: 'assistant', content: `⚠️ ${data.error || 'Ошибка ответа ядра'}` }
        ]);
      } else {
        setAvatarState('IDLE');
        if (data.sourceBadge) setSourceBadge(data.sourceBadge);
        const replyText = data.reply || data.content || '';
        setMessages((prev) => [
          ...prev,
          { id: 'a_' + Date.now(), role: 'assistant', content: replyText, router_mode: routerMode }
        ]);
        if (data.canvasUpdate) {
          const nextVer = canvases.length + 1;
          const newItem = {
            id: 'c_' + Date.now(),
            version_num: nextVer,
            title: data.canvasUpdate.title || `Canvas v${nextVer}`,
            body: data.canvasUpdate.body || ''
          };
          setCanvases((prev) => [newItem, ...prev]);
          setSelectedCanvasIdx(0);
          setCanvasTitle(newItem.title);
          setCanvasBody(newItem.body);
          setWins((prev) => ({ ...prev, canvas: { ...prev.canvas, open: true, minimized: false } }));
        }
      }
    } catch (err) {
      setAvatarState('ERROR');
      setMessages((prev) => [
        ...prev,
        { id: 'err_' + Date.now(), role: 'assistant', content: `⚠️ Сбой сети: ${err.message}` }
      ]);
    } finally {
      setIsThinking(false);
    }
  }

  async function handleApplyGuardian(patchObj, pinCode) {
    setSysNotice('⏳ Отправляю патч в GitHub...');
    try {
      const res = await fetch('/api/guardian', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...patchObj,
          pin_code: String(pinCode || '').trim()
        })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setSysNotice(`❌ ${data.error || 'Ошибка заливки патча'}`);
        return;
      }
      if (data.versionTag) setAppVersion(data.versionTag);
      setSysNotice(
        data.message ||
          `✅ Патч ${data.versionTag || ''} залит в GitHub. Обнови страницу вручную после сборки Vercel.`
      );
    } catch (err) {
      setSysNotice(`❌ Сбой отправки патча: ${err.message}`);
    }
  }

  async function handleApplyPin(pinCode) {
    const cleanPin = String(pinCode || '').trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      setSysNotice('⚠️ Введи ровно 6 цифр кода подтверждения.');
      return;
    }
    let parsed = null;
    try {
      parsed = JSON.parse(String(canvasBody || '').trim());
    } catch (_) {}

    if (parsed && Array.isArray(parsed.files)) {
      await handleApplyGuardian({ ...parsed, self_proposed: true }, cleanPin);
      return;
    }
    setSysNotice('⏳ Применяю само-патч по PIN...');
    try {
      const res = await fetch('/api/guardian', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'apply_pin', self_proposed: true, pin_code: cleanPin })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setSysNotice(`❌ ${data.error || 'Неверный PIN'}`);
        return;
      }
      if (data.versionTag) setAppVersion(data.versionTag);
      setSysNotice(data.message || '✅ Само-патч применён! Обнови страницу вручную после сборки.');
    } catch (err) {
      setSysNotice(`❌ Ошибка PIN: ${err.message}`);
    }
  }

  return (
    <div style={{ width: '100vw', height: '100vh', overflow: 'hidden', background: '#030712', color: '#f8fafc', position: 'relative' }}>
      <HudPerimeter avatarState={avatarState} routerMode={routerMode} />
      <MasterTopBar
        appVersion={appVersion}
        avatarState={avatarState}
        sourceBadge={sourceBadge}
        wins={wins}
        onToggleWin={toggleWin}
        onOpenXray={openXray}
        onTile={tileWindows}
        routerMode={routerMode}
        onChangeRouter={setRouterMode}
        isSpeaking={isSpeaking}
        onShutUp={() => setIsSpeaking(false)}
        onUploadExcel={() => {}}
        pinCount={pinMemories.length}
      />

      {sysNotice && (
        <div style={{
          position: 'fixed', top: 58, left: '50%', transform: 'translateX(-50%)', zIndex: 1200,
          background: '#0f172a', border: '1px solid #38bdf8', color: '#e0f2fe',
          padding: '7px 14px', borderRadius: 10, fontSize: 12, fontWeight: 600,
          display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.6)'
        }}>
          <span>{sysNotice}</span>
          <button
            onClick={() => setSysNotice('')}
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 13 }}
          >
            ✕
          </button>
        </div>
      )}

      {wins.chat?.open && !wins.chat?.minimized && (
        <WinBox
          title="💬 Терминал Чучи и Совета"
          win={wins.chat}
          onFocus={() => focusWin('chat')}
          onClose={() => toggleWin('chat')}
          onChange={(next) => setWins((prev) => ({ ...prev, chat: { ...prev.chat, ...next } }))}
        >
          <ChatWindow
            sessions={sessions}
            activeSessionId={activeSessionId}
            onSelectSession={handleSelectSession}
            onNewSession={handleNewSession}
            onRenameSession={handleRenameSession}
            messages={messages}
            input={input}
            onChangeInput={setInput}
            attachedImage={attachedImage}
            onChangeImage={setAttachedImage}
            onSend={handleSendMessage}
            isThinking={isThinking}
            routerMode={routerMode}
          />
        </WinBox>
      )}

      {wins.canvas?.open && !wins.canvas?.minimized && (
        <WinBox
          title="📋 Canvas · Спецификации и Патчи"
          win={wins.canvas}
          onFocus={() => focusWin('canvas')}
          onClose={() => toggleWin('canvas')}
          onChange={(next) => setWins((prev) => ({ ...prev, canvas: { ...prev.canvas, ...next } }))}
        >
          <CanvasWindow
            canvases={canvases}
            selectedIdx={selectedCanvasIdx}
            onSelectIdx={(idx) => {
              setSelectedCanvasIdx(idx);
              if (canvases[idx]) {
                setCanvasTitle(canvases[idx].title);
                setCanvasBody(canvases[idx].body);
              }
            }}
            title={canvasTitle}
            onChangeTitle={setCanvasTitle}
            body={canvasBody}
            onChangeBody={setCanvasBody}
            onApplyPin={handleApplyPin}
            onApplyGuardian={handleApplyGuardian}
          />
        </WinBox>
      )}

      {(wins.db?.open || wins.pin?.open || wins.xray?.open) && (
        <WinBox
          title="🔬 Рентген · Память · Базы"
          win={wins.xray?.open ? wins.xray : wins.db?.open ? wins.db : wins.pin}
          onFocus={() => focusWin('xray')}
          onClose={() => setWins((prev) => ({
            ...prev,
            db: { ...prev.db, open: false },
            pin: { ...prev.pin, open: false },
            xray: { ...prev.xray, open: false }
          }))}
          onChange={(next) => setWins((prev) => ({ ...prev, xray: { ...prev.xray, ...next } }))}
        >
          <DataAndXray dbRecords={dbRecords} pinMemories={pinMemories} xrayData={xrayData} />
        </WinBox>
      )}
    </div>
  );
}
