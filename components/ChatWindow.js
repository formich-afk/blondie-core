'use client';
import React, { useState, useRef, useEffect } from 'react';

export default function ChatWindow({
  sessions, activeSession, onSelectSession, onCreateBranch, onRenameBranch, onDeleteBranch,
  messages, onSendMessage, onSpeakText, isSpeaking, onPinNote, onRetryMsg, pass, setAvatarState, setStatusLog, onMicLevel
}) {
  const [input, setInput] = useState('');
  const [attachCanvas, setAttachCanvas] = useState(false);
  const [isRecSingle, setIsRecSingle] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [silenceLeft, setSilenceLeft] = useState(null);

  const endRef = useRef(null);
  const recRef = useRef(null);
  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);
  const chunksRef = useRef([]);
  const liveRef = useRef(false);
  const speakingRef = useRef(false);
  const silenceStartRef = useRef(null);
  const hasSpokenRef = useRef(false);

  useEffect(() => {
    speakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    return () => {
      liveRef.current = false;
      stopCapture();
    };
  }, []);

  function stopCapture() {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (recRef.current && recRef.current.state !== 'inactive') {
      try { recRef.current.stop(); } catch (_) {}
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch (_) {}
      audioCtxRef.current = null;
    }
    setMicLevel(0);
    setSilenceLeft(null);
    if (onMicLevel) onMicLevel(0);
  }

  async function transcribeBlob(blob) {
    const reader = new FileReader();
    return new Promise((resolve) => {
      reader.onloadend = async () => {
        const b64 = String(reader.result || '').split(',')[1] || '';
        if (!b64) return resolve('');
        try {
          const res = await fetch('/api/xiox', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
            body: JSON.stringify({ action: 'TRANSCRIBE_AUDIO', audioBase64: b64, mimeType: blob.type || 'audio/webm' })
          });
          const j = await res.json();
          resolve(j.ok ? (j.transcript || '').trim() : '');
        } catch (_) {
          resolve('');
        }
      };
      reader.readAsDataURL(blob);
    });
  }

  async function toggleSingleMic() {
    if (liveMode) stopLive();
    if (isRecSingle) {
      setIsRecSingle(false);
      if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      recRef.current = mr;
      mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        setAvatarState('THINKING');
        setStatusLog('🎙️ Расшифровываю диктовку...');
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        const txt = await transcribeBlob(blob);
        setAvatarState('SLEEP');
        setStatusLog('');
        if (txt) setInput(prev => (prev ? prev + ' ' + txt : txt));
      };
      mr.start();
      setIsRecSingle(true);
      setAvatarState('LISTENING');
    } catch (e) {
      setStatusLog('❌ Нет доступа к микрофону: ' + e.message);
    }
  }

  async function startLiveCycle() {
    if (!liveRef.current) return;
    if (speakingRef.current) {
      setTimeout(startLiveCycle, 300);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!liveRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
      streamRef.current = stream;
      chunksRef.current = [];
      silenceStartRef.current = null;
      hasSpokenRef.current = false;

      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      audioCtxRef.current = audioCtx;
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const dataArr = new Uint8Array(analyser.frequencyBinCount);

      const mr = new MediaRecorder(stream);
      recRef.current = mr;
      mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };

      mr.onstop = async () => {
        stopCapture();
        if (!liveRef.current) { setAvatarState('SLEEP'); return; }
        if (!hasSpokenRef.current) {
          setTimeout(startLiveCycle, 250);
          return;
        }
        setAvatarState('THINKING');
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        const txt = await transcribeBlob(blob);
        if (!txt) {
          setAvatarState('SLEEP');
          if (liveRef.current) setTimeout(startLiveCycle, 300);
          return;
        }
        onSendMessage(txt, true, attachCanvas, null, () => {
          if (liveRef.current) setTimeout(startLiveCycle, 400);
        });
      };

      mr.start(250);
      setAvatarState('LISTENING');

      const monitor = () => {
        if (!liveRef.current || mr.state === 'inactive') return;
        analyser.getByteFrequencyData(dataArr);
        let sum = 0;
        for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
        const avg = sum / dataArr.length;
        const pct = Math.min(100, Math.round((avg / 65) * 100));
        setMicLevel(pct);
        if (onMicLevel) onMicLevel(pct);

        if (pct > 14) {
          hasSpokenRef.current = true;
          silenceStartRef.current = null;
          setSilenceLeft(null);
        } else if (hasSpokenRef.current) {
          if (!silenceStartRef.current) silenceStartRef.current = Date.now();
          const elapsed = (Date.now() - silenceStartRef.current) / 1000;
          const rem = Math.max(0, 5.0 - elapsed);
          setSilenceLeft(rem.toFixed(1));
          if (rem <= 0) {
            mr.stop();
            return;
          }
        }
        rafRef.current = requestAnimationFrame(monitor);
      };
      rafRef.current = requestAnimationFrame(monitor);
    } catch (e) {
      liveRef.current = false;
      setLiveMode(false);
      setStatusLog('❌ Ошибка живого эфира: ' + e.message);
    }
  }

  function stopLive() {
    liveRef.current = false;
    setLiveMode(false);
    stopCapture();
    setAvatarState('SLEEP');
  }

  function toggleLive() {
    if (liveMode) {
      stopLive();
    } else {
      if (isRecSingle) { setIsRecSingle(false); stopCapture(); }
      liveRef.current = true;
      setLiveMode(true);
      startLiveCycle();
    }
  }

  function submitText() {
    const t = input.trim();
    if (!t) return;
    setInput('');
    onSendMessage(t, false, attachCanvas);
  }

  return (
    <div style={{ display: 'flex', flex: 1, height: '100%', overflow: 'hidden', background: '#090d16' }}>
      {/* Левая колонка веток */}
      <div style={{ width: 175, borderRight: '1px solid #1e293b', background: '#070b14', display: 'flex', flexDirection: 'column', padding: 8, gap: 6 }}>
        <button onClick={onCreateBranch} style={{ padding: '7px 8px', borderRadius: 6, background: '#1d4ed8', color: '#fff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
          + Новая ветка
        </button>
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {sessions.map(s => {
            const active = s.session_id === activeSession;
            return (
              <div key={s.session_id} onClick={() => onSelectSession(s.session_id)} style={{ padding: '6px 8px', borderRadius: 6, background: active ? '#1e293b' : 'transparent', border: active ? '1px solid #3b82f6' : '1px solid transparent', color: active ? '#f8fafc' : '#94a3b8', fontSize: 11, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{s.title}</span>
                {active && (
                  <span style={{ display: 'flex', gap: 4, marginLeft: 4 }}>
                    <span onClick={(e) => { e.stopPropagation(); onRenameBranch(); }} title="Переименовать">✏️</span>
                    {sessions.length > 1 && <span onClick={(e) => { e.stopPropagation(); onDeleteBranch(s.session_id); }} title="Удалить">🗑️</span>}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Правая область диалога */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {messages.length === 0 && (
            <div style={{ color: '#64748b', fontSize: 12, textAlign: 'center', marginTop: 40 }}>
              Чуча на связи. Напиши сообщение или нажми 🎧 для живого голосового эфира.
            </div>
          )}
          {messages.map((m, idx) => {
            const isUser = m.role === 'user';
            return (
              <div key={idx} style={{ alignSelf: isUser ? 'flex-end' : 'flex-start', maxWidth: '86%', background: isUser ? '#1e3a8a' : '#111827', border: isUser ? '1px solid #2563eb' : '1px solid #1f2937', borderRadius: 10, padding: '8px 12px', color: '#f1f5f9', fontSize: 13, lineHeight: 1.45 }}>
                {!isUser && m.meta && (
                  <div style={{ fontSize: 10, color: '#60a5fa', marginBottom: 4, fontFamily: 'monospace', display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #1e293b', paddingBottom: 3 }}>
                    <span>{m.meta.roleLabel} · {m.meta.usedModel}</span>
                    <span>⏱ {m.meta.elapsedSec}с</span>
                  </div>
                )}
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.message}</div>
                {!isUser && !m.isTemp && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 6, opacity: 0.75, fontSize: 11 }}>
                    <button onClick={() => onSpeakText(m.message, null, m.meta?.speakerGender || 'female')} style={{ background: 'none', border: 'none', color: '#93c5fd', cursor: 'pointer', padding: 0 }}>🔊 Озвучить</button>
                    <button onClick={() => onPinNote(m.message, m.meta?.roleLabel || 'Чуча')} style={{ background: 'none', border: 'none', color: '#fbbf24', cursor: 'pointer', padding: 0 }}>📌 В память</button>
                    <button onClick={() => onRetryMsg(idx)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}>🔄 Повтор</button>
                  </div>
                )}
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        {/* Индикатор Живого Эфира (VU-метр + таймер тишины 5.0с) */}
        {liveMode && (
          <div style={{ padding: '6px 12px', background: '#052e16', borderTop: '1px solid #166534', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#86efac' }}>
              <span>
                {isSpeaking ? '🗣️ Спикер говорит (микрофон ждёт)...' : silenceLeft !== null ? `⏳ Пауза тишины — отправка через ${silenceLeft}с...` : '🎧 Живой эфир: говорите, я слушаю...'}
              </span>
              <span style={{ fontFamily: 'monospace' }}>{micLevel}%</span>
            </div>
            <div style={{ width: '100%', height: 5, background: '#064e3b', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: `${micLevel}%`, height: '100%', background: micLevel > 14 ? '#22c55e' : '#059669', transition: 'width 0.08s linear' }} />
            </div>
          </div>
        )}

        {/* Нижняя панель ввода */}
        <div style={{ padding: 8, borderTop: '1px solid #1e293b', background: '#0b1120', display: 'flex', gap: 6, alignItems: 'center' }}>
          <button onClick={toggleLive} title="Живой эфир (авто-отправка после 5с тишины)" style={{ padding: '7px 9px', borderRadius: 7, background: liveMode ? '#16a34a' : '#1e293b', color: '#fff', border: liveMode ? '1px solid #4ade80' : '1px solid #334155', cursor: 'pointer', fontSize: 13 }}>
            🎧
          </button>
          <button onClick={toggleSingleMic} title="Диктовка в строку ввода" style={{ padding: '7px 9px', borderRadius: 7, background: isRecSingle ? '#dc2626' : '#1e293b', color: '#fff', border: '1px solid #334155', cursor: 'pointer', fontSize: 13 }}>
            {isRecSingle ? '⏹️' : '🎙️'}
          </button>
          <button onClick={() => setAttachCanvas(v => !v)} title="Прикрепить текст из Canvas" style={{ padding: '7px 8px', borderRadius: 7, background: attachCanvas ? '#4f46e5' : '#1e293b', color: '#fff', border: '1px solid #334155', cursor: 'pointer', fontSize: 11 }}>
            📎
          </button>
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), submitText())}
            placeholder="Напишите Чуче..."
            style={{ flex: 1, padding: '8px 10px', borderRadius: 7, border: '1px solid #334155', background: '#020617', color: '#f8fafc', fontSize: 13 }}
          />
          <button onClick={submitText} style={{ padding: '8px 14px', borderRadius: 7, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}
