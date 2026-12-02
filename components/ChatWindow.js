'use client';
import React, { useState, useEffect, useRef } from 'react';

export default function ChatWindow({
  sessions, activeSession, onSelectSession, onCreateBranch, onRenameBranch, onDeleteBranch,
  messages, onSendMessage, onSpeakText, isSpeaking, onPinNote, onRetryMsg, pass, setAvatarState, setStatusLog, onMicLevelChange
}) {
  const [input, setInput] = useState('');
  const [attachCanvas, setAttachCanvas] = useState(false);
  const [recMode, setRecMode] = useState('OFF'); // 'OFF' | 'DICTATE' | 'LIVE'
  const [micLevel, setMicLevel] = useState(0);
  const [noiseThreshold, setNoiseThreshold] = useState(18);
  const [silenceLeft, setSilenceLeft] = useState(null);
  const [transcribing, setTranscribing] = useState(false);

  const endRef = useRef(null);
  const mediaRecRef = useRef(null);
  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);
  const chunksRef = useRef([]);
  const recModeRef = useRef('OFF');
  const noiseThresholdRef = useRef(18);
  const discardOnStopRef = useRef(false);
  const lastVoiceTsRef = useRef(0);
  const speechDetectedRef = useRef(false);

  useEffect(() => {
    noiseThresholdRef.current = noiseThreshold;
  }, [noiseThreshold]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, transcribing]);

  useEffect(() => {
    return () => cleanupAudio(true);
  }, []);

  function cleanupAudio(silent = false) {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try { mediaRecRef.current.stop(); } catch (_) {}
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
    if (onMicLevelChange) onMicLevelChange(0);
    if (!silent) {
      recModeRef.current = 'OFF';
      setRecMode('OFF');
      setAvatarState('SLEEP');
    }
  }

  async function processRecordedAudio(blob, modeAtStart) {
    if (!blob || blob.size < 400) {
      if (modeAtStart === 'LIVE' && recModeRef.current === 'LIVE') {
        startCapture('LIVE');
      }
      return;
    }
    setTranscribing(true);
    setAvatarState('THINKING');
    try {
      const reader = new FileReader();
      const base64 = await new Promise((resolve, reject) => {
        reader.onloadend = () => {
          const res = String(reader.result || '');
          resolve(res.split(',')[1] || '');
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

      const resp = await fetch('/api/xiox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-xiox-pass': pass },
        body: JSON.stringify({ action: 'TRANSCRIBE_AUDIO', audioBase64: base64, mimeType: blob.type || 'audio/webm' })
      });
      const j = await resp.json();
      setTranscribing(false);

      if (!j.ok || !j.transcript) {
        setStatusLog(j.error || 'Речь не распознана');
        setAvatarState('SLEEP');
        if (modeAtStart === 'LIVE' && recModeRef.current === 'LIVE') {
          setTimeout(() => { if (recModeRef.current === 'LIVE') startCapture('LIVE'); }, 500);
        }
        return;
      }

      const text = j.transcript.trim();
      if (modeAtStart === 'DICTATE') {
        setInput(prev => (prev ? prev + ' ' + text : text));
        setAvatarState('SLEEP');
      } else if (modeAtStart === 'LIVE') {
        onSendMessage(text, true, false, null, () => {
          if (recModeRef.current === 'LIVE') {
            setTimeout(() => { if (recModeRef.current === 'LIVE') startCapture('LIVE'); }, 450);
          }
        });
      }
    } catch (e) {
      setTranscribing(false);
      setAvatarState('ERROR');
      setStatusLog('Ошибка расшифровки: ' + e.message);
    }
  }

  async function startCapture(mode) {
    cleanupAudio(true);
    discardOnStopRef.current = false;
    chunksRef.current = [];
    speechDetectedRef.current = false;
    lastVoiceTsRef.current = Date.now();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      streamRef.current = stream;
      recModeRef.current = mode;
      setRecMode(mode);
      setAvatarState('LISTENING');

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const dataArr = new Uint8Array(analyser.frequencyBinCount);

      const recorder = new MediaRecorder(stream);
      mediaRecRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const shouldDiscard = discardOnStopRef.current;
        const recordedChunks = [...chunksRef.current];
        const mime = recorder.mimeType || 'audio/webm';
        chunksRef.current = [];

        if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
        if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
        if (audioCtxRef.current) { try { audioCtxRef.current.close(); } catch (_) {} audioCtxRef.current = null; }
        setMicLevel(0);
        setSilenceLeft(null);
        if (onMicLevelChange) onMicLevelChange(0);

        if (shouldDiscard) {
          recModeRef.current = 'OFF';
          setRecMode('OFF');
          setAvatarState('SLEEP');
          return;
        }

        if (mode === 'DICTATE') {
          recModeRef.current = 'OFF';
          setRecMode('OFF');
        }

        const blob = new Blob(recordedChunks, { type: mime });
        processRecordedAudio(blob, mode);
      };

      recorder.start(250);

      const SILENCE_LIMIT_MS = 5000;
      const tick = () => {
        if (!mediaRecRef.current || mediaRecRef.current.state !== 'recording') return;
        analyser.getByteTimeDomainData(dataArr);
        let sumSq = 0;
        for (let i = 0; i < dataArr.length; i++) {
          const v = (dataArr[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / dataArr.length);
        const pct = Math.min(100, Math.round(rms * 320));
        setMicLevel(pct);
        if (onMicLevelChange) onMicLevelChange(pct / 100);

        const now = Date.now();
        if (pct >= noiseThresholdRef.current) {
          speechDetectedRef.current = true;
          lastVoiceTsRef.current = now;
          setSilenceLeft(null);
        } else if (speechDetectedRef.current) {
          const silentFor = now - lastVoiceTsRef.current;
          const rem = Math.max(0, (SILENCE_LIMIT_MS - silentFor) / 1000);
          setSilenceLeft(rem.toFixed(1));
          if (silentFor >= SILENCE_LIMIT_MS) {
            try { mediaRecRef.current.stop(); } catch (_) {}
            return;
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (e) {
      setAvatarState('ERROR');
      setStatusLog('Нет доступа к микрофону: ' + e.message);
      cleanupAudio(false);
    }
  }

  function handleStopAndSend() {
    discardOnStopRef.current = false;
    if (recModeRef.current === 'LIVE') {
      recModeRef.current = 'OFF';
      setRecMode('OFF');
    }
    if (mediaRecRef.current && mediaRecRef.current.state === 'recording') {
      try { mediaRecRef.current.stop(); } catch (_) {}
    } else {
      cleanupAudio(false);
    }
  }

  function handleCancelRec() {
    discardOnStopRef.current = true;
    cleanupAudio(false);
  }

  function handleSend() {
    const txt = input.trim();
    if (!txt) return;
    setInput('');
    onSendMessage(txt, false, attachCanvas);
  }

  return (
    <div style={{ display: 'flex', flex: 1, height: '100%', overflow: 'hidden' }}>
      {/* Левая колонка веток */}
      <div style={{ width: 175, borderRight: '1px solid #1e293b', background: '#070b14', display: 'flex', flexDirection: 'column', padding: 8, gap: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>ВЕТКИ</span>
          <button onClick={onCreateBranch} style={{ padding: '2px 7px', borderRadius: 5, background: '#2563eb', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>+ Новая</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {(sessions || []).map(s => {
            const active = s.session_id === activeSession;
            return (
              <div key={s.session_id} onClick={() => onSelectSession(s.session_id)} style={{ padding: '6px 8px', borderRadius: 6, background: active ? '#1e293b' : 'transparent', border: active ? '1px solid #3b82f6' : '1px solid transparent', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: active ? '#f8fafc' : '#94a3b8' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{s.title}</span>
                {active && (
                  <span style={{ display: 'flex', gap: 3, marginLeft: 4 }}>
                    <button onClick={e => { e.stopPropagation(); onRenameBranch(); }} style={{ background: 'none', border: 'none', color: '#93c5fd', cursor: 'pointer', fontSize: 10, padding: 0 }}>✏️</button>
                    <button onClick={e => { e.stopPropagation(); onDeleteBranch(s.session_id); }} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 10, padding: 0 }}>✕</button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Правая область диалога */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#090e1a' }}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(messages || []).length === 0 && (
            <div style={{ color: '#64748b', fontSize: 12, textAlign: 'center', marginTop: 30 }}>
              Новая ветка готова. Напишите сообщение, нажмите 🎙️ для диктовки или 🎧 для Живого эфира.
            </div>
          )}
          {(messages || []).map((m, idx) => {
            const isUser = m.role === 'user';
            return (
              <div key={idx} style={{ alignSelf: isUser ? 'flex-end' : 'flex-start', maxWidth: '86%', background: isUser ? '#1d4ed8' : '#111827', border: isUser ? '1px solid #3b82f6' : '1px solid #1f2937', borderRadius: 10, padding: '8px 12px', color: '#f8fafc', fontSize: 13, lineHeight: 1.45 }}>
                {!isUser && m.metaLine && (
                  <div style={{ fontSize: 10, color: '#38bdf8', fontWeight: 700, marginBottom: 4, borderBottom: '1px solid #1e293b', paddingBottom: 3 }}>
                    {m.metaLine}
                  </div>
                )}
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.message}</div>
                {!isUser && !m.isTemp && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 6, paddingTop: 4, borderTop: '1px solid #1e293b' }}>
                    <button onClick={() => onSpeakText(m.message, null, m.speakerGender || 'female')} style={{ background: 'none', border: 'none', color: '#93c5fd', cursor: 'pointer', fontSize: 11, padding: 0 }}>🔊 Озвучить</button>
                    <button onClick={() => onPinNote(m.message, m.metaLine || 'ЧУЧА')} style={{ background: 'none', border: 'none', color: '#fbbf24', cursor: 'pointer', fontSize: 11, padding: 0 }}>📌 В память</button>
                    <button onClick={() => onRetryMsg(idx)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 11, padding: 0 }}>🔄 Повтор</button>
                  </div>
                )}
              </div>
            );
          })}
          {transcribing && (
            <div style={{ alignSelf: 'flex-end', background: '#1e293b', color: '#34d399', padding: '6px 12px', borderRadius: 8, fontSize: 12 }}>
              ⏳ Расшифровываю речь...
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Панель индикатора микрофона, порога шума и 5-секундного таймера */}
        {recMode !== 'OFF' && (
          <div style={{ padding: '8px 12px', background: '#064e3b', borderTop: '1px solid #10b981', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#ecfdf5' }}>
              <span style={{ fontWeight: 700 }}>
                {recMode === 'LIVE' ? '🎧 Живой эфир (сразу в чат)' : '🎙️ Диктовка в строку'}
                {silenceLeft !== null ? ` · Отправка через ${silenceLeft}с` : ' · Говорите...'}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={handleStopAndSend} style={{ padding: '3px 9px', borderRadius: 6, background: '#10b981', color: '#022c22', border: 'none', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>⏹️ Готово</button>
                <button onClick={handleCancelRec} style={{ padding: '3px 8px', borderRadius: 6, background: '#7f1d1d', color: '#fecaca', border: 'none', fontSize: 11, cursor: 'pointer' }}>✕ Отмена</button>
              </div>
            </div>
            {/* Шкала громкости с засечкой порога */}
            <div style={{ position: 'relative', height: 8, background: '#022c22', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ width: `${micLevel}%`, height: '100%', background: micLevel >= noiseThreshold ? '#34d399' : '#6ee7b7', transition: 'width 60ms linear' }} />
              <div style={{ position: 'absolute', left: `${noiseThreshold}%`, top: 0, bottom: 0, width: 2, background: '#facc15' }} title="Порог срабатывания голоса" />
            </div>
            {/* Ползунок порога шума */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: '#a7f3d0' }}>
              <span>Порог шума: {noiseThreshold}%</span>
              <input type="range" min={5} max={45} value={noiseThreshold} onChange={e => setNoiseThreshold(Number(e.target.value))} style={{ flex: 1, accentColor: '#34d399', cursor: 'pointer' }} />
            </div>
          </div>
        )}

        {/* Нижняя панель ввода */}
        <div style={{ padding: 10, borderTop: '1px solid #1e293b', background: '#070b14', display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            onClick={() => recMode === 'DICTATE' ? handleStopAndSend() : startCapture('DICTATE')}
            title="Диктовка фразы в строку ввода"
            style={{ padding: '8px 10px', borderRadius: 8, border: 'none', background: recMode === 'DICTATE' ? '#ef4444' : '#1e293b', color: '#fff', cursor: 'pointer', fontSize: 14 }}
          >
            {recMode === 'DICTATE' ? '⏹️' : '🎙️'}
          </button>

          <button
            onClick={() => recMode === 'LIVE' ? handleStopAndSend() : startCapture('LIVE')}
            title="Живой эфир (авто-отправка в чат после 5с тишины)"
            style={{ padding: '8px 10px', borderRadius: 8, border: 'none', background: recMode === 'LIVE' ? '#10b981' : '#1e293b', color: recMode === 'LIVE' ? '#022c22' : '#fff', fontWeight: 700, cursor: 'pointer', fontSize: 14 }}
          >
            🎧
          </button>

          <button
            onClick={() => setAttachCanvas(v => !v)}
            title="Прикрепить текст из окна Canvas"
            style={{ padding: '8px 9px', borderRadius: 8, border: attachCanvas ? '1px solid #3b82f6' : '1px solid #334155', background: attachCanvas ? '#1e3a8a' : '#0f172a', color: '#93c5fd', cursor: 'pointer', fontSize: 12 }}
          >
            📎
          </button>

          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
            placeholder="Напишите Чуче..."
            style={{ flex: 1, padding: '9px 12px', borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc', fontSize: 13 }}
          />

          <button onClick={handleSend} style={{ padding: '9px 14px', borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer', fontSize: 13 }}>
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}
