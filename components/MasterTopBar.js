'use client';
import React from 'react';
import AvatarStage from './AvatarStage';

export default function MasterTopBar({
  avatarState = 'SLEEP',
  sourceBadge = 'Чуча OS',
  wins,
  onToggleWin,
  onOpenXray,
  onTile,
  routerMode,
  onChangeRouter,
  isSpeaking,
  onShutUp,
  onUploadExcel,
  pinCount = 0,
  speechText = '',
  audioLevel = 0
}) {
  const modeLabel = routerMode === 'DEV' ? '💻 Инженер' : routerMode === 'COUNCIL' ? '⚖️ Совет' : '⚡ Чуча';

  const navBtn = (key, label) => {
    const active = wins[key]?.open && !wins[key]?.minimized;
    return (
      <button
        key={key}
        onClick={() => onToggleWin(key)}
        style={{
          padding: '5px 9px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer',
          border: active ? '1px solid #3b82f6' : '1px solid #1e293b',
          background: active ? '#1e3a8a' : '#0f172a', color: active ? '#fff' : '#94a3b8'
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, height: 54, zIndex: 999,
      background: '#070b14', borderBottom: '1px solid #1e293b',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px', gap: 8
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <AvatarStage mode={routerMode} state={avatarState} speechText={speechText} audioLevel={audioLevel} size={40} />
        <div>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#f8fafc', letterSpacing: 0.4 }}>
            {modeLabel}
          </div>
          <div style={{ fontSize: 10, color: '#64748b' }}>
            {avatarState} · {sourceBadge}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        {navBtn('chat', '💬 Чат')}
        {navBtn('canvas', '📋 Canvas')}
        {navBtn('db', '🗄️ Базы')}
        {navBtn('pin', `📌 Память (${pinCount})`)}
        <button onClick={onOpenXray} style={{ padding: '5px 9px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: '1px solid #1e293b', background: '#0f172a', color: '#94a3b8' }}>🔬 Рентген</button>
        <button onClick={onTile} style={{ padding: '5px 9px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: '1px solid #1e293b', background: '#0f172a', color: '#94a3b8' }}>⊞ Плиткой</button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        {[
          { id: 'AUTO', label: '⚡ Чуча' },
          { id: 'DEV', label: '💻 Инженер' },
          { id: 'COUNCIL', label: '⚖️ Совет' }
        ].map(m => (
          <button
            key={m.id}
            onClick={() => onChangeRouter(m.id)}
            style={{
              padding: '5px 9px', borderRadius: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer',
              border: routerMode === m.id ? '1px solid #6366f1' : '1px solid #1e293b',
              background: routerMode === m.id ? '#312e81' : '#0f172a',
              color: routerMode === m.id ? '#e0e7ff' : '#94a3b8'
            }}
          >
            {m.label}
          </button>
        ))}

        {isSpeaking && (
          <button onClick={onShutUp} title="Замолчать" style={{ padding: '5px 9px', borderRadius: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer', border: '1px solid #ef4444', background: '#7f1d1d', color: '#fecaca' }}>
            🤫
          </button>
        )}

        <label style={{ padding: '5px 9px', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: '1px solid #1e293b', background: '#0f172a', color: '#94a3b8' }}>
          📥 .xlsx
          <input type="file" accept=".xlsx,.xls" onChange={onUploadExcel} style={{ display: 'none' }} />
        </label>
      </div>
    </div>
  );
}
