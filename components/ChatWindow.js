'use client';
import React, { useState, useEffect, useRef } from 'react';

export default function ChatWindow({
  sessions, activeSession, onSelectSession, onCreateBranch, onRenameBranch, onDeleteBranch,
  messages, onSendMessage, onSpeakMsg, isSpeaking, onPinNote, onRetryMsg, pass, setAvatarState, setStatusLog
}) {
  const [branchSearch, setBranchSearch] = useState('');
  const [inputText, setInputText] = useState('');
  const [micActive, setMicActive] = useState(false);
  const [liveHandsFree, setLiveHandsFree] = useState(false);
  const chatEndRef = useRef(null);
  const recRef = useRef(null);
  const chunksRef = useRef([]);
  const liveRef = useRef(false);

  useEffect(() => { liveRef.current = liveHandsFree; }, [liveHandsFree]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  function downloadBlob(filename, content) {
    const blob = new Blob([String(content || '')], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
  }

  function extractDownloadables(text) {
    const items = [];
    for (const m of String(text || '').matchAll(/\[\[FILE:\s*([^\]]+)\]\]([\s\S]*?)\[\[\/FILE\]\]/gi)) {
      items.push({ name: m.at(1).trim(), code: m.at(2).trim() });
    }
    return items;
  }

  function stopLiveSession() {
    setLiveHandsFree(false);
    liveRef.current = false;
    try { recRef.current?.stop(); } catch (_) {}
    setMicActive(false);
    setAvatarState('SLEEP');
  }

  async function toggleMic(autoLoop = false) {
    if (micActive) {
      if (autoLoop) stopLiveSession();
      else {
        try { recRef.current?.stop(); } catch (_) {}
        setMicActive(false);
      }
      return;
    }
    if (isSpeaking) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const mr = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };

      let silenceTimer = null;
      let idleTimer = null;
      let ctx = null;
      if (autoLoop || liveRef.current) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const analyser = ctx.createAnalyser();
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        let spoke = false;
        idleTimer = setTimeout(() => {
          if (!spoke && mr.state === 'recording') {
            try { mr.stop(); } catch (_) {}
          }
        }, 12000);

        const checkSilence = () => {
          if (mr.state !== 'recording') return;
          analyser.getByteFrequencyData(buf);
          const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
          if (avg > 15) {
            spoke = true;
            clearTimeout(idleTimer);
            clearTimeout(silenceTimer);
            silenceTimer = null;
          } else if (spoke && !silenceTimer) {
            silenceTimer = setTimeout(() => { try { mr.stop(); } catch (_) {} }, 1500);
          }
          requestAnimationFrame(checkSilence);
        };
        checkSilence();
      }

      mr.onstop = async () => {
        clearTimeout(silenceTimer);
        clearTimeout(idleTimer);
        stream.getTracks().forEach(t => t.stop());
        if (ctx) { try { ctx.close(); } catch (_) {} }
        setMicActive(false);

        if (!chunksRef.current.length) {
          if (liveRef.current) setTimeout(() => toggleMic(true), 400);
          else setAvatarState('SLEEP');
          return;
        }

        setAvatarState('THINKING');
        setStatusLog('🎙️ Расшифровка речи...');
        try {
          const blob = new Blob(chunksRef.current, { type: mimeType });
          const reader = new FileReader();
          reader.onloadend = async () => {
            const b64 = String(reader.result || '').split(',')[1] || '';
            const res = await fetch('/api/xiox', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
              body: JSON.stringify({ action: 'TRANSCRIBE_AUDIO', audioBase64: b64, mimeType })
            });
            const j = await res.json();
            setAvatarState('SLEEP');
            const cleanTranscript = String(j.transcript || '').trim();
            if (!j.ok || !cleanTranscript) {
              setStatusLog('');
              if (liveRef.current) setTimeout(() => toggleMic(true), 450);
              return;
            }
            setStatusLog('');
            if (liveRef.current) {
              await onSendMessage(cleanTranscript, true, false, null, () => {
                if (liveRef.current) setTimeout(() => toggleMic(true), 400);
              });
            } else {
              setInputText(prev => (prev ? prev + ' ' + cleanTranscript : cleanTranscript));
            }
          };
          reader.readAsDataURL(blob);
        } catch (err) {
          setAvatarState('ERROR');
          setStatusLog(err.message);
        }
      };

      recRef.current = mr;
      mr.start();
      setMicActive(true);
      setAvatarState('LISTENING');
    } catch (e) {
      setAvatarState('ERROR');
      setStatusLog('Нет доступа к микрофону: ' + e.message);
      setLiveHandsFree(false);
    }
  }

  function handleSend(includeCanvas = false) {
    const t = inputText.trim();
    if (!t) return;
    setInputText('');
    onSendMessage(t, false, includeCanvas);
  }

  const filtered = (sessions || []).filter(s => String(s.title || '').toLowerCase().includes(branchSearch.toLowerCase()));

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
      <div style={{ width: 195, background: '#070b14', borderRight: '1px solid #1e293b', display: 'flex', flexDirection: 'column', padding: 8, gap: 5, overflowY: 'auto' }}>
        <button onClick={onCreateBranch} style={{ padding: '6px 8px', borderRadius: 6, background: '#1d4ed8', color: '#fff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>+ Новая ветка</button>
        <button onClick={onRenameBranch} style={{ padding: '4px 8px', borderRadius: 6, background: '#1e293b', color: '#cbd5e1', border: 'none', fontSize: 10, cursor: 'pointer' }}>✏️ Переименовать</button>
        <input value={branchSearch} onChange={e => setBranchSearch(e.target.value)} placeholder="🔍 Поиск веток..." style={{ padding: '5px 7px', borderRadius: 6, border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: 11 }} />
        {filtered.map(s => (
          <div key={s.session_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 7px', borderRadius: 6, background: s.session_id === activeSession ? '#1e293b' : 'transparent', border: s.session_id === activeSession ? '1px solid #3b82f6' : '1px solid transparent', fontSize: 11 }}>
            <div onClick={() => onSelectSession(s.session_id)} style={{ flex: 1, cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <div style={{ fontWeight: s.session_id === activeSession ? 700 : 400 }}>{s.title}</div>
              <div style={{ fontSize: 9, color: '#64748b' }}>Сообщений: {s.msg_count || 0}</div>
            </div>
            <button onClick={() => onDeleteBranch(s.session_id)} title="Удалить" style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: 11 }}>🗑️</button>
          </div>
        ))}
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
          {messages.map((m, i) => {
            const files = m.role === 'model' ? extractDownloadables(m.message) : [];
            const cleanBody = String(m.message || '').replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '');
            return (
              <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%', background: m.role === 'user' ? '#1e3a8a' : '#0f172a', border: '1px solid #1e293b', padding: '9px 12px', borderRadius: 11, fontSize: 13, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                <div>{cleanBody}</div>
                {files.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    {files.map((f, fi) => (
                      <button key={fi} onClick={() => downloadBlob(f.name, f.code)} style={{ padding: '5px 10px', borderRadius: 6, background: '#059669', color: '#fff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>📥 Скачать {f.name}</button>
                    ))}
                  </div>
                )}
                {m.role === 'model' && !m.isTemp && (
                  <div style={{ display: 'flex', gap: 5, marginTop: 7, paddingTop: 5, borderTop: '1px solid #1e293b', flexWrap: 'wrap' }}>
                    <button onClick={() => onSpeakMsg && onSpeakMsg(cleanBody)} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#f472b6', border: 'none', cursor: 'pointer', fontWeight: 700 }}>🔊 Озвучить</button>
                    <button onClick={() => navigator.clipboard?.writeText(cleanBody)} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#e2e8f0', border: 'none', cursor: 'pointer' }}>📋 Копия</button>
                    <button onClick={() => onPinNote(m.message, m.model || 'CHUCHA')} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#fde047', border: 'none', cursor: 'pointer' }}>📌 В пометки</button>
                    <button onClick={() => onSendMessage('Проведите консилиум Совета по этому выводу:\n' + cleanBody, false, false, 'COUNCIL')} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#c084fc', border: 'none', cursor: 'pointer' }}>⚖️ В Совет</button>
                    <button onClick={() => downloadBlob('chucha_msg_' + (i + 1) + '.md', cleanBody)} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#38bdf8', border: 'none', cursor: 'pointer' }}>📄 .md</button>
                    <button onClick={() => onRetryMsg(i)} style={{ fontSize: 10, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#34d399', border: 'none', cursor: 'pointer' }}>🔄 Повтор</button>
                  </div>
                )}
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {liveHandsFree && (
          <div style={{ padding: '5px 12px', background: isSpeaking ? '#4c1d95' : '#064e3b', color: '#ecfdf5', fontSize: 11, fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{isSpeaking ? '🗣️ Чуча говорит (микрофон на паузе без эха)...' : micActive ? '🎙️ Живой эфир: Чуча слушает вас...' : '⏳ Обработка реплики...'}</span>
            <button onClick={stopLiveSession} style={{ background: '#dc2626', border: 'none', color: '#fff', borderRadius: 4, padding: '2px 8px', fontSize: 10, cursor: 'pointer' }}>Выключить эфир</button>
          </div>
        )}

        <div style={{ padding: 8, borderTop: '1px solid #1e293b', display: 'flex', gap: 6, alignItems: 'flex-end', background: '#070b14' }}>
          <button onClick={() => toggleMic(false)} title="Диктовать в строку ввода" style={{ padding: '9px 10px', borderRadius: 7, border: 'none', background: micActive && !liveHandsFree ? '#ef4444' : '#1e293b', color: '#fff', fontSize: 13, cursor: 'pointer' }}>{micActive && !liveHandsFree ? '⏹️' : '🎙️'}</button>
          <button onClick={() => { const next = !liveHandsFree; if (next) { setLiveHandsFree(true); liveRef.current = true; toggleMic(true); } else { stopLiveSession(); } }} title="Живой эфир с Чучей (авто-пауза 1.5с + защита от эха)" style={{ padding: '9px 10px', borderRadius: 7, border: liveHandsFree ? '1px solid #10b981' : '1px solid #334155', background: liveHandsFree ? '#059669' : '#0f172a', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{liveHandsFree ? '🎧 ЭФИР' : '🎧'}</button>
          <textarea
            rows={2}
            value={inputText}
            onChange={e => setInputText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(false); } }}
            placeholder="Команда Чуче (🎙️ диктует, 🎧 живой эфир, Enter — отправить)..."
            style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: 13, resize: 'vertical', minHeight: 42, maxHeight: 140, lineHeight: 1.4 }}
          />
          <button onClick={() => handleSend(false)} title="Отправить сообщение" style={{ padding: '10px 14px', borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>➤</button>
          <button onClick={() => handleSend(true)} title="Отправить вместе с Canvas" style={{ padding: '10px 10px', borderRadius: 8, background: '#7c3aed', color: '#fff', border: 'none', fontWeight: 700, fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap' }}>➤ +Canvas</button>
        </div>
      </div>
    </div>
  );
}
