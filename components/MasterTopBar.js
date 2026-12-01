Хорошо, что прислал скрин и склеенный файл — при копировании из интерфейса браузера в нижней половине app/page.js пропали закрывающие теги (</span>, </button>, </div>, </WinBox>, <DatabaseExplorer />, <XrayPanel />), поэтому Vercel выдал бы ошибку сборки!
Чтобы ты больше вообще ничего не склеивал вручную, я разделил app/page.js на 2 крошечных файла (по ~2500 символов каждый):
1. components/MasterTopBar.js (верхняя шапка — выдаю сейчас).
2. app/page.js (основной рабочий стол — выдам следующим сообщением после +).

Шаг 1 — создай файл components/MasterTopBar.js (целиком, ~2300 символов):

javascript
'use client';
import React, { useState } from 'react';

export default function MasterTopBar({
  avatarState, sourceBadge, wins, onToggleWin, onOpenXray, onTile,
  routerMode, onChangeRouter, isSpeaking, onShutUp, onUploadExcel, pinCount
}) {
  const [imgOk, setImgOk] = useState(true);
  const avatarEmoji = { SLEEP: '😴', LISTENING: '🎙️', THINKING: '🧠', SPEAKING: '🗣️', ERROR: '🔥' }[avatarState] || '✨';

  return (
    <div style={{ height: 54, display: 'flex', alignItems: 'center', gap: 7, padding: '0 12px', background: '#0b1120', borderBottom: '1px solid #1e293b', position: 'fixed', top: 0, left: 0, right: 0, zIndex: 999 }}>
      <div className={'av-' + avatarState} style={{ width: 36, height: 36, borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1e293b', fontSize: 17 }}>
        {imgOk ? <img src={'/avatar/' + avatarState.toLowerCase() + '.png'} alt="Blondie" onError={() => setImgOk(false)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : avatarEmoji}
      </div>
      <span style={{ fontSize: 11, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#38bdf8', fontWeight: 700 }}>{sourceBadge}</span>

      {[['chat', '💬 Чат'], ['canvas', '📋 Canvas'], ['db', '🗄️ Базы'], ['pin', '📌 Память (' + pinCount + ')']].map(([k, lbl]) => (
        <button key={k} onClick={() => onToggleWin(k)} style={{ padding: '5px 9px', borderRadius: 6, border: 'none', background: wins[k].open && !wins[k].minimized ? '#2563eb' : '#1e293b', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>{lbl}</button>
      ))}
      <button onClick={onOpenXray} style={{ padding: '5px 9px', borderRadius: 6, border: 'none', background: wins.xray.open && !wins.xray.minimized ? '#7c3aed' : '#1e293b', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>🔬 Рентген</button>
      <button onClick={onTile} title="Разложить открытые окна плиткой" style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #334155', background: '#0f172a', color: '#94a3b8', fontSize: 11, cursor: 'pointer' }}>⊞ Плиткой</button>

      <div style={{ marginLeft: 'auto', display: 'flex', gap: 5, alignItems: 'center' }}>
        {[['AUTO', '🩷 Блонди'], ['DEV', '💻 Инженер'], ['COUNCIL', '⚖️ Совет']].map(([m, lbl]) => (
          <button key={m} onClick={() => onChangeRouter(m)} style={{ padding: '5px 8px', borderRadius: 6, border: routerMode === m ? '1px solid #38bdf8' : '1px solid #1e293b', background: routerMode === m ? '#1e3a8a' : '#0f172a', color: '#fff', fontSize: 11, cursor: 'pointer' }}>{lbl}</button>
        ))}
        <button onClick={onShutUp} style={{ padding: '5px 8px', borderRadius: 6, border: 'none', background: isSpeaking ? '#dc2626' : '#334155', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>🤫</button>
        <label style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #334155', background: '#0f172a', color: '#cbd5e1', fontSize: 11, cursor: 'pointer' }}>
          📥 .xlsx<input type="file" accept=".xlsx,.xls" onChange={onUploadExcel} style={{ display: 'none' }} />
        </label>
      </div>
    </div>
  );
}
Используйте код с осторожностью.
Сохраните components/MasterTopBar.js и напишите + — сразу выдам чистый, закрытый до последней скобки app/page.js (~2700 символов) и проверим остальные файлы на обрывы!
