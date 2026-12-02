'use client';
import React, { useState, useRef, useEffect } from 'react';

export default function ChatWindow({
  sessions, activeSession, onSelectSession, onCreateBranch, onRenameBranch, onDeleteBranch,
  messages, onSendMessage, onSpeakText, isSpeaking, onShutUp, onPinNote, onRetryMsg,
  pass, setAvatarState, setStatusLog, onMicLevelChange
}) {
  const [input, setInput] = useState('');
  const [attachCanvas, setAttachCanvas] = useState(false);

  // Режимы голоса: 'OFF' | 'PTT' (удержание) | 'WAKE' (постоянный эфир по позывному Чуча/Умник)
  const [voiceMode, setVoiceMode] = useState('OFF');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [wakeTriggered, setWakeTriggered] = useState(false);
  const [wakeTargetRole, setWakeTargetRole] = useState(null); // 'AUTO' (Чуча) | 'DEV' (Умник)
  const [silenceLeft, setSilenceLeft] = useState(null);
  const [micLevel, setMicLevel] = useState(0);
  const [noiseThreshold, setNoiseThreshold] = useState(0.16);

  const endRef = useRef(null);
  const voiceModeRef = useRef('OFF');
  const recRef = useRef(null);
  const pttFinalRef = useRef('');
  const pttInterimRef = useRef('');
  const wakeActiveRef = useRef(false);
  const wakeRoleRef = useRef(null);
  const wakeCommandRef = useRef('');
  const wakeInterimRef = useRef('');

  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);
  const lastSoundTsRef = useRef(0);
  const noiseThreshRef = useRef(0.16);
  const isSpeakingRef = useRef(false);

  useEffect(() => { noiseThreshRef.current = noiseThreshold; }, [noiseThreshold]);
  useEffect(() => { isSpeakingRef.current = isSpeaking; }, [isSpeaking]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  useEffect(() => {
    return () => {
      cleanupAllAudio();
    };
  }, []);

  function updateMicLevel(val) {
    setMicLevel(val);
    if (onMicLevelChange) onMicLevelChange(val);
  }

  function cleanupAudioMeter() {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (audioCtxRef.current) { try { audioCtxRef.current.close(); } catch (_) {} audioCtxRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
    updateMicLevel(0);
  }

  function cleanupRecognition() {
    if (recRef.current) {
      try { recRef.current.onend = null; recRef.current.onerror = null; recRef.current.onresult = null; recRef.current.stop(); } catch (_) {}
      recRef.current = null;
    }
  }

  function cleanupAllAudio() {
    voiceModeRef.current = 'OFF';
    setVoiceMode('OFF');
    wakeActiveRef.current = false;
    setWakeTriggered(false);
    setWakeTargetRole(null);
    setSilenceLeft(null);
    setLiveTranscript('');
    cleanupRecognition();
    cleanupAudioMeter();
    setAvatarState('SLEEP');
  }

  function getSpeechRecognitionCtor() {
    if (typeof window === 'undefined') return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  // ==================== РЕЖИМ 1: PTT (Удержание кнопкой мышью / пальцем) ====================
  function startPTT(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (voiceModeRef.current === 'WAKE') cleanupAllAudio();
    const SR = getSpeechRecognitionCtor();
    if (!SR) {
      setStatusLog('Браузер не поддерживает потоковый SpeechRecognition');
      return;
    }
    if (onShutUp) onShutUp();
    pttFinalRef.current = '';
    pttInterimRef.current = '';
    setLiveTranscript('');
    voiceModeRef.current = 'PTT';
    setVoiceMode('PTT');
    setAvatarState('LISTENING');

    const rec = new SR();
    rec.lang = 'ru-RU';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (ev) => {
      let fin = '';
      let inter = '';
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) fin += res[0].transcript + ' ';
        else inter += res[0].transcript;
      }
      pttFinalRef.current = fin.trim();
      pttInterimRef.current = inter.trim();
      setLiveTranscript((fin + ' ' + inter).trim());
    };

    rec.onerror = (ev) => {
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setStatusLog('PTT микрофон: ' + ev.error);
      }
    };

    rec.onend = () => {
      if (voiceModeRef.current === 'PTT') {
        try { rec.start(); } catch (_) {}
      }
    };

    recRef.current = rec;
    try { rec.start(); } catch (_) {}
  }

  function stopAndSendPTT(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (voiceModeRef.current !== 'PTT') return;
    voiceModeRef.current = 'OFF';
    setVoiceMode('OFF');
    setAvatarState('SLEEP');

    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      try { rec.onend = null; rec.stop(); } catch (_) {}
    }

    setTimeout(() => {
      const fullText = (pttFinalRef.current + ' ' + pttInterimRef.current).replace(/\s+/g, ' ').trim();
      pttFinalRef.current = '';
      pttInterimRef.current = '';
      setLiveTranscript('');
      if (fullText) {
        onSendMessage(fullText, true, attachCanvas);
        setAttachCanvas(false);
      }
    }, 180);
  }

  // ==================== РЕЖИМ 2: WAKE-WORD (Постоянный эфир + позывные Чуча / Умник + 5с таймер) ====================
  async function startWakeMode() {
    const SR = getSpeechRecognitionCtor();
    if (!SR) {
      setStatusLog('Браузер не поддерживает потоковый SpeechRecognition');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const dataArr = new Uint8Array(analyser.fftSize);

      voiceModeRef.current = 'WAKE';
      setVoiceMode('WAKE');
      wakeActiveRef.current = false;
      wakeRoleRef.current = null;
      wakeCommandRef.current = '';
      wakeInterimRef.current = '';
      setWakeTriggered(false);
      setWakeTargetRole(null);
      setSilenceLeft(null);
      setLiveTranscript('');
      setAvatarState('LISTENING');
      lastSoundTsRef.current = Date.now();

      const monitorLoop = () => {
        if (voiceModeRef.current !== 'WAKE') return;
        analyser.getByteTimeDomainData(dataArr);
        let sum = 0;
        for (let i = 0; i < dataArr.length; i++) {
          const v = (dataArr[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / dataArr.length);
        const norm = Math.min(1, rms * 3.8);
        updateMicLevel(norm);

        const activeThresh = isSpeakingRef.current
          ? Math.min(0.65, noiseThreshRef.current + 0.12)
          : noiseThreshRef.current;

        if (norm > activeThresh) {
          lastSoundTsRef.current = Date.now();
          if (wakeActiveRef.current) setSilenceLeft(5.0);
        } else if (wakeActiveRef.current) {
          const silentSec = (Date.now() - lastSoundTsRef.current) / 1000;
          const rem = Math.max(0, 5.0 - silentSec);
          setSilenceLeft(Number(rem.toFixed(1)));
          if (silentSec >= 5.0) {
            flushWakeCommand();
          }
        }
        rafRef.current = requestAnimationFrame(monitorLoop);
      };
      rafRef.current = requestAnimationFrame(monitorLoop);

      launchWakeRecognition(SR);
    } catch (e) {
      setStatusLog('Ошибка микрофона: ' + e.message);
      cleanupAllAudio();
    }
  }

  function launchWakeRecognition(SR) {
    if (voiceModeRef.current !== 'WAKE') return;
    cleanupRecognition();
    const rec = new SR();
    rec.lang = 'ru-RU';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (ev) => {
      if (voiceModeRef.current !== 'WAKE') return;
      let chunk = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        chunk += ev.results[i][0].transcript + ' ';
      }
      const cleanChunk = chunk.replace(/\s+/g, ' ').trim();
      if (!cleanChunk) return;

      // Поиск позывных "Чуча" или "Умник"
      const wakeMatch = cleanChunk.match(/(?:^|\s|[,.!?])(чуч[ауеио]?|умник[ауеи]?)(?:[\s,.!?]+(.*))?$/i);
      if (wakeMatch) {
        const rawCall = wakeMatch[1].toLowerCase();
        const role = rawCall.startsWith('умник') ? 'DEV' : 'AUTO';
        const tail = (wakeMatch[2] || '').trim();

        if (onShutUp) onShutUp(); // Перебивание, если бот говорил
        wakeActiveRef.current = true;
        wakeRoleRef.current = role;
        wakeCommandRef.current = '';
        wakeInterimRef.current = tail;
        lastSoundTsRef.current = Date.now();

        setWakeTriggered(true);
        setWakeTargetRole(role);
        setSilenceLeft(5.0);
        setLiveTranscript(tail);
        return;
      }

      if (wakeActiveRef.current) {
        lastSoundTsRef.current = Date.now();
        setSilenceLeft(5.0);

        let fullSinceWake = '';
        for (let i = 0; i < ev.results.length; i++) {
          fullSinceWake += ev.results[i][0].transcript + ' ';
        }
        const mAll = fullSinceWake.match(/(?:чуч[ауеио]?|умник[ауеи]?)[\s,.!?]*(.*)$/i);
        const extracted = mAll ? mAll[1].replace(/\s+/g, ' ').trim() : cleanChunk;
        wakeCommandRef.current = extracted;
        setLiveTranscript(extracted);
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed') {
        setStatusLog('Доступ к микрофону запрещён браузером');
        cleanupAllAudio();
      }
    };

    rec.onend = () => {
      if (voiceModeRef.current === 'WAKE') {
        setTimeout(() => launchWakeRecognition(SR), 150);
      }
    };

    recRef.current = rec;
    try { rec.start(); } catch (_) {}
  }

  function flushWakeCommand() {
    if (!wakeActiveRef.current) return;
    const cmdText = (wakeCommandRef.current || wakeInterimRef.current || '').replace(/\s+/g, ' ').trim();
    const targetRole = wakeRoleRef.current || 'AUTO';

    wakeActiveRef.current = false;
    wakeRoleRef.current = null;
    wakeCommandRef.current = '';
    wakeInterimRef.current = '';
    setWakeTriggered(false);
    setWakeTargetRole(null);
    setSilenceLeft(null);
    setLiveTranscript('');

    // Перезапускаем распознаватель, чтобы очистить внутренний буфер результатов
    const SR = getSpeechRecognitionCtor();
    if (SR && voiceModeRef.current === 'WAKE') launchWakeRecognition(SR);

    if (cmdText) {
      onSendMessage(cmdText, true, attachCanvas, targetRole);
      setAttachCanvas(false);
    }
  }

  function toggleWakeMode() {
    if (voiceModeRef.current === 'WAKE') cleanupAllAudio();
    else {
      if (voiceModeRef.current === 'PTT') cleanupAllAudio();
      startWakeMode();
    }
  }

  function sendText() {
    const t = input.trim();
    if (!t) return;
    onSendMessage(t, false, attachCanvas);
    setInput('');
    setAttachCanvas(false);
  }

  return (
    <div style={{ flex: 1, display: 'flex', overflow: 'hidden', background: '#0b0f19', color: '#e2e8f0' }}>
      {/* ЛЕВАЯ ПАНЕЛЬ ВЕТОК */}
      <div style={{ width: 205, borderRight: '1px solid #1e293b', background: '#070b14', display: 'flex', flexDirection: 'column', padding: 8, gap: 6, flexShrink: 0 }}>
        <div style={{ display: 'flex', gap: 4 }}>
          <button onClick={onCreateBranch} style={{ flex: 1, padding: '6px 8px', borderRadius: 6, background: '#2563eb', color: '#fff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>+ Новая ветка</button>
          <button onClick={onRenameBranch} title="Переименовать" style={{ padding: '6px 7px', borderRadius: 6, background: '#1e293b', color: '#cbd5e1', border: 'none', fontSize: 11, cursor: 'pointer' }}>✏️</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {(sessions || []).map(s => {
            const active = s.session_id === activeSession;
            return (
              <div key={s.session_id} onClick={() => onSelectSession(s.session_id)} style={{
                padding: '6px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 11,
                background: active ? '#1e3a8a' : '#0f172a', border: active ? '1px solid #3b82f6' : '1px solid #1e293b',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4
              }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: active ? '#fff' : '#94a3b8' }}>{s.title}</span>
                {sessions.length > 1 && (
                  <button onClick={e => { e.stopPropagation(); onDeleteBranch(s.session_id); }} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: 10 }}>✕</button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ПРАВАЯ ЧАСТЬ: ЛЕНТА ЧАТА И УПРАВЛЕНИЕ */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {messages.length === 0 && (
            <div style={{ color: '#64748b', fontSize: 12, textAlign: 'center', marginTop: 40 }}>
              Ветка готова. Зажми <b>🎙️</b> для прямой рации или включи <b>🎧</b> и позови <b>«Чуча...»</b> или <b>«Умник...»</b>.
            </div>
          )}
          {messages.map((m, idx) => {
            const isUser = m.role === 'user';
            return (
              <div key={idx} style={{
                alignSelf: isUser ? 'flex-end' : 'flex-start',
                maxWidth: '84%',
                background: isUser ? '#1d4ed8' : '#111827',
                border: isUser ? 'none' : '1px solid #1f2937',
                borderRadius: 12,
                padding: '9px 13px',
                fontSize: 13,
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap'
              }}>
                {!isUser && m.meta && (
                  <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 4, display: 'flex', gap: 8, alignItems: 'center', borderBottom: '1px solid #1e293b', paddingBottom: 3 }}>
                    <span style={{ fontWeight: 700, color: m.meta.speakerGender === 'male' ? '#38bdf8' : '#f472b6' }}>{m.meta.roleLabel}</span>
                    <span>·</span>
                    <span>{m.meta.usedModel}</span>
                    {m.meta.elapsedSec && <><span>·</span><span>⏱ {m.meta.elapsedSec}с</span></>}
                  </div>
                )}
                <div>{m.message}</div>
                {!isUser && !m.isTemp && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 6, opacity: 0.85 }}>
                    <button onClick={() => onSpeakText(m.message, null, m.meta?.speakerGender || 'female')} title="Озвучить" style={{ background: '#1e293b', border: 'none', color: '#cbd5e1', borderRadius: 5, padding: '2px 7px', fontSize: 11, cursor: 'pointer' }}>🔊</button>
                    <button onClick={() => onPinNote(m.message, m.meta?.roleLabel || 'CHUCHA')} title="В память" style={{ background: '#1e293b', border: 'none', color: '#cbd5e1', borderRadius: 5, padding: '2px 7px', fontSize: 11, cursor: 'pointer' }}>📌</button>
                    <button onClick={() => onRetryMsg(idx)} title="Повторить" style={{ background: '#1e293b', border: 'none', color: '#cbd5e1', borderRadius: 5, padding: '2px 7px', fontSize: 11, cursor: 'pointer' }}>🔄</button>
                  </div>
                )}
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        {/* ПАНЕЛЬ ЖИВОГО СЛУХА / ДАТЧИК ГРОМКОСТИ / ПОЗЫВНЫЕ / 5с ТАЙМЕР */}
        {voiceMode !== 'OFF' && (
          <div style={{ padding: '8px 12px', background: '#090d16', borderTop: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
              {voiceMode === 'PTT' ? (
                <span style={{ color: '#f472b6', fontWeight: 700 }}>🎙️ РАЦИЯ (PTT): говорите, отпустите кнопку для отправки в чат...</span>
              ) : wakeTriggered ? (
                <span style={{ color: wakeTargetRole === 'DEV' ? '#38bdf8' : '#f472b6', fontWeight: 700 }}>
                  {wakeTargetRole === 'DEV' ? '💻 УМНИК СЛУШАЕТ' : '⚡ ЧУЧА СЛУШАЕТ'} · отправка через: <b style={{ fontSize: 13 }}>{silenceLeft !== null ? silenceLeft.toFixed(1) : '5.0'}с</b>
                </span>
              ) : (
                <span style={{ color: '#34d399', fontWeight: 700 }}>🎧 ЭФИР АКТИВЕН — жду позывной «Чуча» или «Умник»...</span>
              )}

              {voiceMode === 'WAKE' && wakeTriggered && (
                <button onClick={flushWakeCommand} style={{ padding: '2px 8px', borderRadius: 5, background: '#10b981', color: '#022c22', border: 'none', fontWeight: 700, fontSize: 10, cursor: 'pointer' }}>⚡ Отправить сейчас</button>
              )}
            </div>

            {/* ШКАЛА ГРОМКОСТИ И ПОРОГ ШУМА ДЛЯ РЕЖИМА WAKE */}
            {voiceMode === 'WAKE' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 10, color: '#94a3b8', whiteSpace: 'nowrap' }}>Громкость:</span>
                <div style={{ flex: 1, height: 8, background: '#1e293b', borderRadius: 4, position: 'relative', overflow: 'hidden' }}>
                  <div style={{
                    width: Math.round(micLevel * 100) + '%',
                    height: '100%',
                    background: micLevel > noiseThreshold ? '#10b981' : '#475569',
                    transition: 'width 60ms linear'
                  }} />
                  <div style={{
                    position: 'absolute', top: 0, bottom: 0,
                    left: Math.round(noiseThreshold * 100) + '%',
                    width: 2, background: '#fbbf24'
                  }} title="Порог срабатывания тишины" />
                </div>
                <span style={{ fontSize: 10, color: '#94a3b8', whiteSpace: 'nowrap' }}>Порог: {Math.round(noiseThreshold * 100)}%</span>
                <input
                  type="range" min="0.05" max="0.45" step="0.01"
                  value={noiseThreshold}
                  onChange={e => setNoiseThreshold(parseFloat(e.target.value))}
                  style={{ width: 75, accentColor: '#fbbf24', cursor: 'pointer' }}
                />
              </div>
            )}

            {/* СИНХРОННАЯ РАСШИФРОВКА В РЕАЛЬНОМ ВРЕМЕНИ */}
            {liveTranscript && (
              <div style={{ fontSize: 12, color: '#f8fafc', background: '#1e293b', padding: '5px 9px', borderRadius: 6, borderLeft: '3px solid #ec4899' }}>
                💬 {liveTranscript}
              </div>
            )}
          </div>
        )}

        {/* НИЖНЯЯ ПАНЕЛЬ ВВОДА И КНОПОК ГОЛОСА */}
        <div style={{ padding: 10, borderTop: '1px solid #1e293b', background: '#070b14', display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            onClick={() => setAttachCanvas(v => !v)}
            title="Прикрепить содержимое Canvas"
            style={{ padding: '8px 9px', borderRadius: 8, background: attachCanvas ? '#4f46e5' : '#1e293b', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 12 }}
          >📎</button>

          {/* КНОПКА PTT: ТОЛЬКО УДЕРЖАНИЕ МЫШКОЙ ИЛИ ПАЛЬЦЕМ */}
          <button
            onPointerDown={startPTT}
            onPointerUp={stopAndSendPTT}
            onPointerCancel={stopAndSendPTT}
            onContextMenu={e => e.preventDefault()}
            title="Зажмите мышкой или пальцем для прямой речи (отпустите для отправки в чат)"
            style={{
              padding: '8px 12px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
              userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'none',
              background: voiceMode === 'PTT' ? '#ec4899' : '#1e293b',
              color: '#fff',
              boxShadow: voiceMode === 'PTT' ? '0 0 12px #ec4899' : 'none'
            }}
          >{voiceMode === 'PTT' ? '🎙️ Говорите...' : '🎙️'}</button>

          {/* КНОПКА ПОСТОЯННОГО ЭФИРА ПО ПОЗЫВНОМУ ЧУЧА / УМНИК */}
          <button
            onClick={toggleWakeMode}
            title="Постоянный эфир по позывному «Чуча» или «Умник»"
            style={{
              padding: '8px 11px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
              background: voiceMode === 'WAKE' ? '#10b981' : '#1e293b',
              color: voiceMode === 'WAKE' ? '#022c22' : '#fff',
              boxShadow: voiceMode === 'WAKE' ? '0 0 12px #10b981' : 'none'
            }}
          >{voiceMode === 'WAKE' ? '🎧 Эфир' : '🎧'}</button>

          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && sendText()}
            placeholder="Напишите сообщение или зажмите 🎙️..."
            style={{ flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc', fontSize: 13 }}
          />
          <button onClick={sendText} style={{ padding: '8px 14px', borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>Отправить</button>
        </div>
      </div>
    </div>
  );
}
