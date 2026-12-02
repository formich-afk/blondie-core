'use client';
import React from 'react';

export default function MasterTopBar({
  avatarState, sourceBadge, wins, onToggleWin, onOpenXray, onTile,
  routerMode, onChangeRouter, isSpeaking, onShutUp, onUploadExcel, pinCount,
  speechText = '', micLevel = 0
}) {
  const modeMeta = {
    AUTO: { label: '⚡ ЧУЧА · ONLINE', color: '#f43f5e', bg: 'rgba(244,63,94,0.14)' },
    DEV: { label: '💻 ИНЖЕНЕР · CORE', color: '#06b6d4', bg: 'rgba(6,182,212,0.14)' },
    COUNCIL: { label: '⚖️ СОВЕТ · ACTIVE', color: '#a855f7', bg: 'rgba(168,85,247,0.14)' }
  }[routerMode] || { label: '⚡ ЧУЧА · ONLINE', color: '#f43f5e', bg: 'rgba(244,63,94,0.14)' };

  const stateBadge = {
    SLEEP: 'IDLE',
    LISTENING: `MIC ${Math.round(micLevel * 100)}%`,
    THINKING: 'SCAN...',
    SPEAKING: 'VOICE TX',
    ERROR: 'ALERT'
  }[avatarState] || 'IDLE';

  const navBtns = [
    { key: 'chat', label: '💬 Чат' },
    { key: 'canvas', label: '📋 Canvas' },
    { key: 'db', label: '🗄️ Базы' },
    { key: 'pin', label: `📌 Память (${pinCount})` }
  ];

  const modes = [
    { id: 'AUTO', label: '⚡ Чуча', activeBg: '#be123c' },
    { id: 'DEV', label: '💻 Инженер', activeBg: '#0e7490' },
    { id: 'COUNCIL', label: '⚖️ Совет', activeBg: '#7e22ce' }
  ];

  return (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 54, zIndex: 1000, background: 'rgba(7,11,22,0.94)', backdropFilter: 'blur(10px)', borderBottom: '1px solid #1e293b', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 11px', borderRadius: 8, border: `1px solid ${modeMeta.color}`, background: modeMeta.bg }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: avatarState === 'LISTENING' ? '#10b981' : avatarState === 'ERROR' ? '#ef4444' : modeMeta.color, boxShadow: `0 0 8px ${modeMeta.color}` }} />
          <span style={{ fontWeight: 800, fontSize: 12, letterSpacing: 0.7, color: '#f8fafc' }}>{modeMeta.label}</span>
          <span style={{ fontSize: 10, fontFamily: 'monospace', padding: '1px 6px', borderRadius: 4, background: 'rgba(15,23,42,0.8)', color: '#94a3b8' }}>{stateBadge}</span>
        </div>
        <span style={{ fontSize: 11, color: '#64748b', fontFamily: 'monospace' }}>{sourceBadge}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        {navBtns.map(b => {
          const isOpen = wins[b.key]?.open && !wins[b.key]?.minimized;
          return (
            <button key={b.key} onClick={() => onToggleWin(b.key)} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid ' + (isOpen ? '#3b82f6' : '#1e293b'), background: isOpen ? '#1e3a8a' : '#0f172a', color: isOpen ? '#fff' : '#94a3b8', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              {b.label}
            </button>
          );
        })}
        <button onClick={onOpenXray} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid #1e293b', background: '#0f172a', color: '#38bdf8', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>🔬 Рентген</button>
        <button onClick={onTile} title="Разложить окна плиткой" style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid #1e293b', background: '#0f172a', color: '#cbd5e1', fontSize: 12, cursor: 'pointer' }}>⊞ Плиткой</button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <div style={{ display: 'flex', background: '#020617', padding: 3, borderRadius: 8, border: '1px solid #1e293b' }}>
          {modes.map(m => (
            <button key={m.id} onClick={() => onChangeRouter(m.id)} style={{ padding: '4px 9px', borderRadius: 6, border: 'none', background: routerMode === m.id ? m.activeBg : 'transparent', color: routerMode === m.id ? '#fff' : '#94a3b8', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
              {m.label}
            </button>
          ))}
        </div>

        {isSpeaking && (
          <button onClick={onShutUp} title="Остановить озвучку" style={{ padding: '5px 9px', borderRadius: 7, border: 'none', background: '#dc2626', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>🤫</button>
        )}

        <label title="Импорт Excel" style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid #1e293b', background: '#0f172a', color: '#34d399', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
          📥 .xlsx
          <input type="file" accept=".xlsx,.xls" onChange={onUploadExcel} style={{ display: 'none' }} />
        </label>
      </div>
    </div>
  );
}
