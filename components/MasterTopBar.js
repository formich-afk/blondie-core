'use client';
import React from 'react';

function ChuchaAvatar({ state }) {
  const colors = {
    SLEEP: '#38bdf8',
    LISTENING: '#34d399',
    THINKING: '#fbbf24',
    SPEAKING: '#f472b6',
    ERROR: '#f87171'
  };
  const stroke = colors[state] || '#38bdf8';
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      {state === 'SLEEP' ? (
        <>
          <path d="M8 10h2" />
          <path d="M14 10h2" />
          <path d="M9 15c1.5 1 4.5 1 6 0" />
        </>
      ) : state === 'SPEAKING' ? (
        <>
          <circle cx="9" cy="10" r="1" fill={stroke} />
          <circle cx="15" cy="10" r="1" fill={stroke} />
          <ellipse cx="12" cy="15" rx="2.5" ry="2" />
        </>
      ) : state === 'ERROR' ? (
        <>
          <path d="M8 9l2 2m0-2l-2 2" />
          <path d="M14 9l2 2m0-2l-2 2" />
          <path d="M9 16c1.5-1.5 4.5-1.5 6 0" />
        </>
      ) : (
        <>
          <circle cx="9" cy="10" r="1.2" fill={stroke} />
          <circle cx="15" cy="10" r="1.2" fill={stroke} />
          <path d="M8.5 14.5c1.5 1.5 5.5 1.5 7 0" />
        </>
      )}
    </svg>
  );
}

export default function MasterTopBar({
  avatarState, sourceBadge, wins, onToggleWin, onOpenXray, onTile,
  routerMode, onChangeRouter, isSpeaking, onShutUp, onUploadExcel, pinCount
}) {
  return (
    <div style={{ height: 54, display: 'flex', alignItems: 'center', gap: 7, padding: '0 12px', background: '#0b1120', borderBottom: '1px solid #1e293b', position: 'fixed', top: 0, left: 0, right: 0, zIndex: 999 }}>
      <div className={'av-' + avatarState} style={{ width: 36, height: 36, borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a' }}>
        <ChuchaAvatar state={avatarState} />
      </div>
      <span style={{ fontSize: 11, padding: '3px 7px', borderRadius: 5, background: '#1e293b', color: '#38bdf8', fontWeight: 700 }}>{sourceBadge}</span>

      {[['chat', '💬 Чат'], ['canvas', '📋 Canvas'], ['db', '🗄️ Базы'], ['pin', '📌 Память (' + pinCount + ')']].map(([k, lbl]) => (
        <button key={k} onClick={() => onToggleWin(k)} style={{ padding: '5px 9px', borderRadius: 6, border: 'none', background: wins[k].open && !wins[k].minimized ? '#2563eb' : '#1e293b', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>{lbl}</button>
      ))}
      <button onClick={onOpenXray} style={{ padding: '5px 9px', borderRadius: 6, border: 'none', background: wins.xray.open && !wins.xray.minimized ? '#7c3aed' : '#1e293b', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>🔬 Рентген</button>
      <button onClick={onTile} title="Разложить открытые окна плиткой" style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #334155', background: '#0f172a', color: '#94a3b8', fontSize: 11, cursor: 'pointer' }}>⊞ Плиткой</button>

      <div style={{ marginLeft: 'auto', display: 'flex', gap: 5, alignItems: 'center' }}>
        {[['AUTO', '⚡ Чуча'], ['DEV', '💻 Инженер'], ['COUNCIL', '⚖️ Совет']].map(([m, lbl]) => (
          <button key={m} onClick={() => onChangeRouter(m)} style={{ padding: '5px 8px', borderRadius: 6, border: routerMode === m ? '1px solid #38bdf8' : '1px solid #1e293b', background: routerMode === m ? '#1e3a8a' : '#0f172a', color: '#fff', fontSize: 11, cursor: 'pointer' }}>{lbl}</button>
        ))}
        <button onClick={onShutUp} title="Остановить речь" style={{ padding: '5px 8px', borderRadius: 6, border: 'none', background: isSpeaking ? '#dc2626' : '#334155', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>🤫</button>
        <label style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #334155', background: '#0f172a', color: '#cbd5e1', fontSize: 11, cursor: 'pointer' }}>
          📥 .xlsx<input type="file" accept=".xlsx,.xls" onChange={onUploadExcel} style={{ display: 'none' }} />
        </label>
      </div>
    </div>
  );
}