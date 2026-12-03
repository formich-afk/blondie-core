'use client';
import React from 'react';

export default function MasterTopBar({
  avatarState, sourceBadge, appVersion, wins, onToggleWin, onOpenXray, onTile,
  routerMode, onChangeRouter, isSpeaking, onShutUp, onUploadExcel, pinCount
}) {
  const isEng = routerMode === 'DEV';
  const isCouncil = routerMode === 'COUNCIL';
  const isThink = avatarState === 'THINKING';
  const isErr = avatarState === 'ERROR';

  const label = isErr
    ? '⚠️ СБОЙ СИСТЕМЫ'
    : isThink
      ? (isEng ? '💻 ИНЖЕНЕР ДУМАЕТ...' : isCouncil ? '⚖️ СОВЕТ ДУМАЕТ...' : '⚡ ЧУЧА ДУМАЕТ...')
      : (isEng ? '💻 ИНЖЕНЕР · ONLINE' : isCouncil ? '⚖️ СОВЕТ · ACTIVE' : '⚡ ЧУЧА · ONLINE');

  const statusBg = isErr
    ? undefined
    : isThink
      ? undefined
      : isEng ? 'rgba(56, 189, 248, 0.14)' : isCouncil ? 'rgba(168, 85, 247, 0.14)' : 'rgba(236, 72, 153, 0.14)';

  const statusColor = isErr ? '#fecaca' : isThink ? '#ffffff' : isEng ? '#38bdf8' : isCouncil ? '#d8b4fe' : '#f472b6';

  const btn = (active, bg = '#1e293b') => ({
    padding: '5px 10px', borderRadius: 7, border: active ? '1px solid #38bdf8' : '1px solid #334155',
    background: active ? '#0f172a' : bg, color: active ? '#38bdf8' : '#e2e8f0',
    fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5
  });

  return (
    <div style={{
      height: 52, background: '#070b14', borderBottom: '1px solid #1e293b',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '0 14px', position: 'fixed', top: 0, left: 0, right: 0, zIndex: 999, gap: 10
    }}>
      <style>{`
        @keyframes chuchaRainbow {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }
        @keyframes chuchaErrBlink {
          0%, 100% { background-color: #991b1b; box-shadow: 0 0 12px rgba(239,68,68,0.7); }
          50% { background-color: #ef4444; box-shadow: 0 0 2px rgba(239,68,68,0.2); }
        }
        .status-rainbow {
          background: linear-gradient(270deg, #ec4899, #8b5cf6, #38bdf8, #10b981, #f59e0b, #ec4899);
          background-size: 400% 400%;
          animation: chuchaRainbow 2.2s ease infinite;
        }
        .status-err-blink {
          animation: chuchaErrBlink 0.7s ease-in-out infinite;
        }
      `}</style>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          className={isErr ? 'status-err-blink' : isThink ? 'status-rainbow' : ''}
          style={{
            padding: '5px 12px', borderRadius: 8, border: 'none',
            background: statusBg, color: statusColor,
            fontSize: 12, fontWeight: 800, letterSpacing: 0.4, whiteSpace: 'nowrap'
          }}
        >
          {label}
        </div>
        <span style={{ padding: '2px 7px', borderRadius: 6, background: '#0f172a', border: '1px solid #334155', color: '#38bdf8', fontSize: 11, fontWeight: 700, fontFamily: 'monospace' }}>
          {appVersion || 'v8.16.0'}
        </span>
        <span style={{ fontSize: 11, color: '#64748b' }}>{sourceBadge || 'Чуча OS'}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <button style={btn(wins.chat?.open && !wins.chat?.minimized)} onClick={() => onToggleWin('chat')}>💬 Чат</button>
        <button style={btn(wins.canvas?.open && !wins.canvas?.minimized)} onClick={() => onToggleWin('canvas')}>📋 Canvas</button>
        <button style={btn(wins.db?.open && !wins.db?.minimized)} onClick={() => onToggleWin('db')}>🗄️ Базы</button>
        <button style={btn(wins.pin?.open && !wins.pin?.minimized)} onClick={() => onToggleWin('pin')}>📌 Память ({pinCount || 0})</button>
        <button style={btn(wins.xray?.open && !wins.xray?.minimized)} onClick={onOpenXray}>🔬 Рентген</button>
        <button style={btn(false)} onClick={onTile}>⊞ Плиткой</button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {[
          ['AUTO', '⚡ Чуча', '#ec4899'],
          ['DEV', '💻 Инженер', '#38bdf8'],
          ['COUNCIL', '⚖️ Совет', '#a855f7']
        ].map(([m, txt, col]) => {
          const act = routerMode === m;
          return (
            <button
              key={m}
              onClick={() => onChangeRouter(m)}
              style={{
                padding: '5px 10px', borderRadius: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                border: act ? `1px solid ${col}` : '1px solid #334155',
                background: act ? '#0f172a' : '#1e293b',
                color: act ? col : '#94a3b8'
              }}
            >
              {txt}
            </button>
          );
        })}

        {isSpeaking && (
          <button onClick={onShutUp} title="Замолчать" style={{ padding: '5px 9px', borderRadius: 7, border: 'none', background: '#ef4444', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            🤫
          </button>
        )}

        <label style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid #334155', background: '#1e293b', color: '#cbd5e1', fontSize: 12, cursor: 'pointer' }}>
          📥 .xlsx
          <input type="file" accept=".xlsx,.xls" onChange={onUploadExcel} style={{ display: 'none' }} />
        </label>
      </div>
    </div>
  );
}
