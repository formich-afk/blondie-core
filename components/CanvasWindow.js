'use client';
import React, { useState } from 'react';

export default function CanvasWindow({
  canvases, selectedIdx, onSelectIdx, title, onChangeTitle, body, onChangeBody, onApplyPin, onApplyGuardian
}) {
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);

  const isImageData = String(body || '').trim().startsWith('data:image/');

  function downloadFile(ext) {
    const cleanName = (title || 'xiox_canvas').replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '_');
    if (isImageData) {
      const a = document.createElement('a');
      a.href = String(body || '').trim();
      a.download = cleanName + '.png';
      a.click();
      return;
    }
    const content = ext === 'md' ? '# ' + title + '\n\n' + body : body;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cleanName + '.' + ext;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleFileLoad(ev) {
    const f = ev.target.files ? ev.target.files.item(0) : null;
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      onChangeTitle(f.name);
      onChangeBody(String(reader.result || ''));
    };
    reader.readAsText(f);
    ev.target.value = '';
  }

  let parsedPatch = null;
  const trimmedBody = String(body || '').trim();
  if (trimmedBody.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmedBody);
      if (obj && Array.isArray(obj.files) && (obj.guardian_patch || obj.action === 'guardian_patch' || obj.files.length > 0)) {
        parsedPatch = { ...obj, guardian_patch: true };
      }
    } catch (_) {}
  }

  const isSelfProposed = Boolean(parsedPatch && parsedPatch.self_proposed === true);
  const isExternalPatch = Boolean(parsedPatch && !isSelfProposed);

  async function handleExecute() {
    if (parsedPatch) {
      if (!onApplyGuardian) return;
      setBusy(true);
      try {
        await onApplyGuardian(parsedPatch, pinInput);
        setPinInput('');
      } finally {
        setBusy(false);
      }
      return;
    }
    if (onApplyPin) {
      onApplyPin(pinInput);
      setPinInput('');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: 10, gap: 7, overflow: 'hidden' }}>
      <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
        <select value={selectedIdx} onChange={e => onSelectIdx(Number(e.target.value))} style={{ flex: 1, minWidth: 120, padding: 5, borderRadius: 6, background: '#0f172a', color: '#fff', border: '1px solid #334155', fontSize: 11 }}>
          {canvases.length === 0 && <option value={0}>Canvas v1 (пусто)</option>}
          {canvases.map((c, idx) => <option key={c.id || idx} value={idx}>v{c.version_num}: {c.title}</option>)}
        </select>
        <label title="Загрузить файл в Canvas" style={{ padding: '5px 8px', borderRadius: 6, background: '#1e293b', color: '#cbd5e1', fontSize: 11, cursor: 'pointer' }}>
          📂 Файл<input type="file" accept=".txt,.md,.js,.jsx,.json,.csv" onChange={handleFileLoad} style={{ display: 'none' }} />
        </label>
        {isImageData ? (
          <button onClick={() => downloadFile('png')} style={{ padding: '5px 8px', borderRadius: 6, background: '#059669', color: '#fff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>🖼️ Скачать PNG</button>
        ) : (
          <>
            <button onClick={() => downloadFile('js')} style={{ padding: '5px 8px', borderRadius: 6, background: '#059669', color: '#fff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>📥 .js</button>
            <button onClick={() => downloadFile('md')} style={{ padding: '5px 8px', borderRadius: 6, background: '#1e293b', color: '#e2e8f0', border: 'none', fontSize: 11, cursor: 'pointer' }}>📄 .md</button>
            <button onClick={() => navigator.clipboard?.writeText(body)} style={{ padding: '5px 8px', borderRadius: 6, background: '#1e293b', color: '#e2e8f0', border: 'none', fontSize: 11, cursor: 'pointer' }}>📋 Копия</button>
          </>
        )}
      </div>

      {isImageData ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#020617', border: '1px solid #1e293b', borderRadius: 8, padding: 10, overflow: 'auto' }}>
          <img src={trimmedBody} alt={title || 'Canvas Image'} style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 6 }} />
        </div>
      ) : (
        <textarea value={body} onChange={e => onChangeBody(e.target.value)} placeholder="Спецификации, код модулей или JSON-патч Хранителя (загрузи .json через «📂 Файл» и нажми «🚀 Залить патч в GitHub»)..." style={{ flex: 1, background: '#020617', color: '#38bdf8', border: '1px solid #1e293b', borderRadius: 8, padding: 10, fontFamily: 'monospace', fontSize: 12, resize: 'none' }} />
      )}

      <div style={{ display: 'flex', gap: 7, alignItems: 'center', background: '#0f172a', padding: 7, borderRadius: 8, border: '1px solid #334155' }}>
        <input
          value={pinInput}
          onChange={e => setPinInput(e.target.value)}
          maxLength={6}
          placeholder={isSelfProposed ? "PIN ИИ (6 цифр)" : "Код (888888)"}
          style={{ width: 125, padding: '6px 8px', borderRadius: 6, border: '1px solid #475569', background: '#020617', color: '#fbbf24', fontWeight: 700, letterSpacing: 2, textAlign: 'center', fontSize: 12 }}
        />
        <button disabled={busy} onClick={handleExecute} style={{ flex: 1, padding: '7px 10px', borderRadius: 6, background: isExternalPatch ? '#7c3aed' : isSelfProposed ? '#d97706' : '#16a34a', color: '#fff', border: 'none', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
          {busy ? '⏳ Запись в GitHub...' : isExternalPatch ? '🚀 Залить патч в GitHub' : isSelfProposed ? '🔐 Подтвердить само-патч (PIN)' : '⚡ Реализуй'}
        </button>
      </div>
    </div>
  );
}
