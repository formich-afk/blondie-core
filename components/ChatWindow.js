'use client';
import React, { useState, useRef, useEffect } from 'react';

export default function ChatWindow({
  sessions = [], activeSession, onSelectSession, onCreateBranch, onRenameBranch, onDeleteBranch,
  messages = [], onSendMessage, onSpeakText, isSpeaking, onPinNote, onRetryMsg, pass, setAvatarState, setStatusLog,
  onMicLevel, onChangeRouter
}) {
  const [input, setInput] = useState('');
  const [attachCanvas, setAttachCanvas] = useState(false);

  const [pttActive, setPttActive] = useState(false);
  const [pttLiveText, setPttLiveText] = useState('');

  const [wakeActive, setWakeActive] = useState(false);
  const [wakePhase, setWakePhase] = useState('WAIT_WAKE');
  const [wakeLiveText, setWakeLiveText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [noiseGate, setNoiseGate] = useState(0.14);
  const [silenceLeft, setSilenceLeft] = useState(null);

  const chatEndRef = useRef(null);

  const pttRecRef = useRef(null);
  const pttHoldRef = useRef(false);
  const pttFinalRef = useRef('');
  const pttInterimRef = useRef('');

  const wakeActiveRef = useRef(false);
  const wakeRecRef = useRef(null);
  const wakePhaseRef = useRef('WAIT_WAKE');
  const wakeCapturedRef = useRef('');
  const wakeInterimRef = useRef('');
  const wakeTargetModeRef = useRef(null);
  const isSpeakingRef = useRef(false);
  const noiseGateRef = useRef(0.14);

  const audioCtxRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const lastVoiceTsRef = useRef(0);
  const voiceBurstMsRef = useRef(0);

  useEffect(() => { isSpeakingRef.current = isSpeaking; }, [isSpeaking]);
  useEffect(() => { noiseGateRef.current = noiseGate; }, [noiseGate]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, pttLiveText, wakeLiveText]);

  useEffect(() => {
    return () => {
      pttHoldRef.current = false;
      wakeActiveRef.current = false;
      try { pttRecRef.current?.stop(); } catch (_) {}
      try { wakeRecRef.current?.stop(); } catch (_) {}
      stopAudioMonitor();
    };
  }, []);

  function getSpeechRecognitionCtor() {
    if (typeof window === 'undefined') return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function interruptBotSpeech() {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    isSpeakingRef.current = false;
  }

  function startPttHold(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (pttHoldRef.current) return;
    if (wakeActiveRef.current) stopWakeLoop();

    const SR = getSpeechRecognitionCtor();
    if (!SR) {
      setStatusLog('Браузер не поддерживает синхронный SpeechRecognition');
      return;
    }

    interruptBotSpeech();
    pttHoldRef.current = true;
    pttFinalRef.current = '';
    pttInterimRef.current = '';
    setPttLiveText('');
    setPttActive(true);
    setAvatarState('LISTENING');

    const rec = new SR();
    rec.lang = 'ru-RU';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (ev) => {
      let fin = '';
      let intr = '';
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = res[0]?.transcript || '';
        if (res.isFinal) fin += txt + ' ';
        else intr += txt;
      }
      pttFinalRef.current = fin.trim();
      pttInterimRef.current = intr.trim();
      setPttLiveText((fin + ' ' + intr).trim());
    };

    rec.onerror = (ev) => {
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setStatusLog('Ошибка рации: ' + ev.error);
      }
    };

    rec.onend = () => {
      if (pttHoldRef.current) {
        try { rec.start(); } catch (_) {}
        return;
      }
      const full = (pttFinalRef.current + ' ' + pttInterimRef.current).trim();
      setPttActive(false);
      setPttLiveText('');
      setAvatarState('SLEEP');
      if (full) {
        onSendMessage(full, true, attachCanvas, null, null);
        setAttachCanvas(false);
      }
    };

    pttRecRef.current = rec;
    try { rec.start(); } catch (err) {
      pttHoldRef.current = false;
      setPttActive(false);
      setStatusLog('Не удалось запустить микрофон: ' + err.message);
    }
  }

  function endPttHold(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!pttHoldRef.current) return;
    pttHoldRef.current = false;
    setTimeout(() => {
      try { pttRecRef.current?.stop(); } catch (_) {}
    }, 220);
  }

  async function startAudioMonitor() {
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
      const data = new Uint8Array(analyser.fftSize);

      let lastTick = performance.now();
      const loop = (now) => {
        if (!wakeActiveRef.current) return;
        const dt = now - lastTick;
        lastTick = now;

        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.min(1, Math.sqrt(sum / data.length) * 3.0);
        setMicLevel(rms);
        if (onMicLevel) onMicLevel(rms);

        const baseGate = noiseGateRef.current;
        const effectiveGate = isSpeakingRef.current ? Math.min(0.65, baseGate + 0.08) : baseGate;

        if (rms > effectiveGate) {
          voiceBurstMsRef.current += dt;
          if (isSpeakingRef.current && voiceBurstMsRef.current >= 180) {
            interruptBotSpeech();
          }
          if (wakePhaseRef.current === 'CAPTURING') {
            lastVoiceTsRef.current = Date.now();
            setSilenceLeft(2.5);
          }
        } else {
          voiceBurstMsRef.current = 0;
        }

        if (wakePhaseRef.current === 'CAPTURING') {
          const silentSec = (Date.now() - lastVoiceTsRef.current) / 1000;
          const rem = Math.max(0, 2.5 - silentSec);
          setSilenceLeft(rem);
          if (rem <= 0) {
            flushWakeCommand();
          }
        } else {
          setSilenceLeft(null);
        }

        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch (e) {
      setStatusLog('Нет доступа к микрофону: ' + e.message);
      stopWakeLoop();
    }
  }

  function stopAudioMonitor() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    try { streamRef.current?.getTracks().forEach(t => t.stop()); } catch (_) {}
    streamRef.current = null;
    try { audioCtxRef.current?.close(); } catch (_) {}
    audioCtxRef.current = null;
    setMicLevel(0);
    if (onMicLevel) onMicLevel(0);
  }

  function flushWakeCommand() {
    if (wakePhaseRef.current !== 'CAPTURING') return;
    const raw = (wakeCapturedRef.current + ' ' + wakeInterimRef.current).trim();
    const targetMode = wakeTargetModeRef.current;

    wakePhaseRef.current = 'WAIT_WAKE';
    setWakePhase('WAIT_WAKE');
    wakeCapturedRef.current = '';
    wakeInterimRef.current = '';
    wakeTargetModeRef.current = null;
    setWakeLiveText('');
    setSilenceLeft(null);

    try { wakeRecRef.current?.stop(); } catch (_) {}

    const cleaned = raw.replace(/^(?:чуча|умник)[,\s.!?:;-]*/i, '').trim() || raw;
    if (cleaned) {
      if (targetMode && onChangeRouter) onChangeRouter(targetMode);
      onSendMessage(cleaned, true, attachCanvas, targetMode, null);
      setAttachCanvas(false);
    }
  }

  function startWakeRecognition() {
    const SR = getSpeechRecognitionCtor();
    if (!SR) {
      setStatusLog('Браузер не поддерживает постоянный SpeechRecognition');
      return;
    }
    const rec = new SR();
    rec.lang = 'ru-RU';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (ev) => {
      if (!wakeActiveRef.current) return;
      let latestChunk = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        latestChunk += ev.results[i][0]?.transcript || '';
      }
      const low = latestChunk.toLowerCase();

      if (wakePhaseRef.current === 'WAIT_WAKE') {
        const mChucha = low.match(/чуча[\s,!?.:-]*(.*)/i);
        const mUmnik = low.match(/умник[\s,!?.:-]*(.*)/i);
        if (mChucha || mUmnik) {
          interruptBotSpeech();
          const isEngineer = Boolean(mUmnik && (!mChucha || low.indexOf('умник') < low.indexOf('чуча')));
          const newMode = isEngineer ? 'DEV' : 'AUTO';
          wakeTargetModeRef.current = newMode;
          if (onChangeRouter) onChangeRouter(newMode);

          const tail = (isEngineer ? mUmnik[1] : mChucha[1]) || '';
          wakePhaseRef.current = 'CAPTURING';
          setWakePhase('CAPTURING');
          wakeCapturedRef.current = tail.trim();
          wakeInterimRef.current = '';
          setWakeLiveText(tail.trim());
          lastVoiceTsRef.current = Date.now();
          setSilenceLeft(2.5);
          setAvatarState('LISTENING');
        }
      } else if (wakePhaseRef.current === 'CAPTURING') {
        interruptBotSpeech();
        let fin = '';
        let intr = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          const t = r[0]?.transcript || '';
          if (r.isFinal) fin += t + ' ';
          else intr += t;
        }
        if (fin.trim()) {
          wakeCapturedRef.current = (wakeCapturedRef.current + ' ' + fin.trim()).trim();
        }
        wakeInterimRef.current = intr.trim();
        setWakeLiveText((wakeCapturedRef.current + ' ' + wakeInterimRef.current).trim());
        lastVoiceTsRef.current = Date.now();
        setSilenceLeft(2.5);
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed') {
        setStatusLog('Доступ к микрофону запрещён');
        stopWakeLoop();
      }
    };

    rec.onend = () => {
      if (wakeActiveRef.current) {
        setTimeout(() => {
          if (wakeActiveRef.current) startWakeRecognition();
        }, 120);
      }
    };

    wakeRecRef.current = rec;
    try { rec.start(); } catch (_) {}
  }

  async function toggleWakeLoop() {
    if (wakeActiveRef.current) {
      stopWakeLoop();
      return;
    }
    wakeActiveRef.current = true;
    wakePhaseRef.current = 'WAIT_WAKE';
    setWakeActive(true);
    setWakePhase('WAIT_WAKE');
    setWakeLiveText('');
    setSilenceLeft(null);
    setAvatarState('LISTENING');
    await startAudioMonitor();
    startWakeRecognition();
  }

  function stopWakeLoop() {
    wakeActiveRef.current = false;
    wakePhaseRef.current = 'WAIT_WAKE';
    setWakeActive(false);
    setWakePhase('WAIT_WAKE');
    setWakeLiveText('');
    setSilenceLeft(null);
    try { wakeRecRef.current?.stop(); } catch (_) {}
    stopAudioMonitor();
    setAvatarState('SLEEP');
  }

  function handleSend() {
    const t = input.trim();
    if (!t) return;
    setInput('');
    onSendMessage(t, false, attachCanvas, null, null);
    setAttachCanvas(false);
  }

  const pct = Math.min(100, Math.round(micLevel * 100));
  const gatePct = Math.min(100, Math.round(noiseGate * 100));

  return (
    <div style={{ display: 'flex', flex: 1, height: '100%', overflow: 'hidden', background: '#070b14', color: '#e2e8f0' }}>
      <div style={{ width: 205, borderRight: '1px solid #1e293b', background: '#090f1d', display: 'flex', flexDirection: 'column', padding: 8, gap: 6, flexShrink: 0 }}>
        <button onClick={onCreateBranch} style={{ padding: '7px 10px', borderRadius: 7, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
          + Новая ветка
        </button>
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {sessions.map(s => {
            const act = s.session_id === activeSession;
            return (
              <div key={s.session_id} onClick={() => onSelectSession(s.session_id)} style={{ padding: '7px 8px', borderRadius: 7, background: act ? '#1e293b' : 'transparent', border: act ? '1px solid #3b82f6' : '1px solid transparent', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, fontWeight: act ? 700 : 400 }}>{s.title}</span>
                {act && (
                  <span style={{ display: 'flex', gap: 4, marginLeft: 4 }}>
                    <button onClick={e => { e.stopPropagation(); onRenameBranch(); }} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 11 }}>✏️</button>
                    <button onClick={e => { e.stopPropagation(); onDeleteBranch(s.session_id); }} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 11 }}>🗑️</button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {messages.length === 0 && (
            <div style={{ color: '#64748b', fontSize: 13, textAlign: 'center', marginTop: 40 }}>
              Ветка пуста. Зажмите 🎙️ для быстрой рации или включите 🎧 для фонового эфира по позывным «Чуча» / «Умник».
            </div>
          )}
          {messages.map((m, idx) => {
            const isUser = m.role === 'user';
            const cleanBody = String(m.message || '').replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '').trim();
            return (
              <div key={idx} style={{ alignSelf: isUser ? 'flex-end' : 'flex-start', maxWidth: '84%', background: isUser ? '#1d4ed8' : '#111827', border: isUser ? 'none' : '1px solid #1f2937', padding: '9px 12px', borderRadius: 12, fontSize: 13, lineHeight: 1.48, whiteSpace: 'pre-wrap' }}>
                {!isUser && !m.isTemp && (m.roleLabel || m.model) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: '#94a3b8', marginBottom: 5, paddingBottom: 4, borderBottom: '1px solid #1e293b', fontFamily: 'monospace' }}>
                    <span style={{ color: m.speakerGender === 'male' ? '#38bdf8' : '#f472b6', fontWeight: 700 }}>{m.roleLabel || '⚡ Чуча'}</span>
                    {m.model && <span>· {m.model}</span>}
                    {m.elapsedSec && <span>· ⏱ {m.elapsedSec}с</span>}
                  </div>
                )}
                <div>{cleanBody}</div>
                {!isUser && !m.isTemp && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 6, opacity: 0.85 }}>
                    <button onClick={() => onSpeakText && onSpeakText(cleanBody, null, m.speakerGender || 'female')} title="Озвучить" style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 5, color: '#38bdf8', cursor: 'pointer', fontSize: 11, padding: '2px 7px' }}>🔊</button>
                    <button onClick={() => onPinNote(cleanBody, m.roleLabel || 'CHUCHA')} title="В память" style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 11 }}>📌</button>
                    <button onClick={() => onRetryMsg(idx)} title="Повторить" style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 11 }}>🔄</button>
                  </div>
                )}
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {pttActive && (
          <div style={{ margin: '0 10px 6px', padding: '8px 12px', borderRadius: 8, background: '#3b0764', border: '1px solid #ec4899', color: '#fdf2f8', fontSize: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 3 }}>🎙️ Рация PTT активна — отпустите кнопку для мгновенной отправки:</div>
            <div style={{ color: '#f9a8d4', minHeight: 16 }}>{pttLiveText || 'Говорите...'}</div>
          </div>
        )}

        {wakeActive && (
          <div style={{ margin: '0 10px 6px', padding: '8px 12px', borderRadius: 8, background: wakePhase === 'CAPTURING' ? '#064e3b' : '#0f172a', border: wakePhase === 'CAPTURING' ? '1px solid #10b981' : '1px solid #334155', color: '#ecfdf5', fontSize: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
              <span style={{ fontWeight: 700 }}>
                {wakePhase === 'CAPTURING'
                  ? `🟢 Позывной принят! Отправка через: ${(silenceLeft ?? 2.5).toFixed(1)}с`
                  : '🎧 Фоновый эфир — скажите «Чуча» или «Умник»...'}
              </span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {wakePhase === 'CAPTURING' && (
                  <button onClick={flushWakeCommand} style={{ padding: '2px 8px', borderRadius: 5, background: '#10b981', color: '#022c22', border: 'none', fontWeight: 800, fontSize: 11, cursor: 'pointer' }}>⚡ Отправить сейчас</button>
                )}
                <span style={{ fontSize: 11, opacity: 0.85 }}>Громкость: {pct}%</span>
              </div>
            </div>

            <div style={{ position: 'relative', height: 7, background: '#1e293b', borderRadius: 4, overflow: 'hidden', marginBottom: 6 }}>
              <div style={{ width: pct + '%', height: '100%', background: pct >= gatePct ? '#34d399' : '#64748b', transition: 'width 0.08s' }} />
              <div style={{ position: 'absolute', top: 0, bottom: 0, left: gatePct + '%', width: 2, background: '#facc15' }} />
            </div>

            {wakePhase === 'CAPTURING' && (
              <div style={{ color: '#a7f3d0', fontSize: 12, marginBottom: 5, fontStyle: 'italic' }}>
                «{wakeLiveText || 'слушаю команду...'}»
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: '#cbd5e1' }}>
              <span>Порог шума ({gatePct}%):</span>
              <input type="range" min="5" max="45" value={gatePct} onChange={e => setNoiseGate(Number(e.target.value) / 100)} style={{ flex: 1, cursor: 'pointer' }} />
            </div>
          </div>
        )}

        <div style={{ padding: 10, borderTop: '1px solid #1e293b', background: '#090f1d', display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            onPointerDown={startPttHold}
            onPointerUp={endPttHold}
            onPointerLeave={endPttHold}
            onPointerCancel={endPttHold}
            onContextMenu={e => e.preventDefault()}
            title="Зажмите мышкой или пальцем для синхронной диктовки, отпустите для отправки"
            style={{
              padding: '8px 11px', borderRadius: 8, border: pttActive ? '1px solid #f472b6' : '1px solid #334155',
              background: pttActive ? '#db2777' : '#1e293b', color: '#fff', cursor: 'pointer',
              userSelect: 'none', touchAction: 'none', fontWeight: pttActive ? 800 : 500
            }}
          >
            {pttActive ? '🔴 Говорите...' : '🎙️'}
          </button>

          <button
            onClick={toggleWakeLoop}
            title="Постоянный эфир: реагирует только на позывные «Чуча» и «Умник»"
            style={{
              padding: '8px 10px', borderRadius: 8, border: '1px solid #334155',
              background: wakeActive ? '#059669' : '#1e293b', color: '#fff', cursor: 'pointer'
            }}
          >
            {wakeActive ? '🟢🎧' : '🎧'}
          </button>

          <button onClick={() => setAttachCanvas(!attachCanvas)} title="Прикрепить Canvas" style={{ padding: '8px 9px', borderRadius: 8, border: '1px solid #334155', background: attachCanvas ? '#4f46e5' : '#1e293b', color: '#fff', cursor: 'pointer', fontSize: 12 }}>
            📎
          </button>

          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSend())}
            placeholder="Напишите сообщение или зажмите 🎙️..."
            style={{ flex: 1, padding: '9px 12px', borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: 13 }}
          />
          <button onClick={handleSend} style={{ padding: '9px 14px', borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>➤</button>
        </div>
      </div>
    </div>
  );
}
