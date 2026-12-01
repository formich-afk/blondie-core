'use client';
import React, { useState, useRef } from 'react';

export default function WinBox({ title, winState, onFocus, onChange, onMinimize, children }) {
  const [dragging, setDragging] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });

  if (!winState || !winState.open || winState.minimized) return null;

  const isMax = Boolean(winState.maximized);

  function startDrag(e) {
    if (isMax || e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) return;
    onFocus();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    dragOffset.current = { x: clientX - winState.x, y: clientY - winState.y };
    setDragging(true);

    const onMove = (ev) => {
      const cx = ev.touches ? ev.touches[0].clientX : ev.clientX;
      const cy = ev.touches ? ev.touches[0].clientY : ev.clientY;
      onChange({
        x: Math.max(0, Math.min(window.innerWidth - 180, cx - dragOffset.current.x)),
        y: Math.max(54, Math.min(window.innerHeight - 60, cy - dragOffset.current.y))
      });
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchmove', onMove);
    window.addEventListener('touchend', onUp);
  }

  function startResize(e) {
    e.stopPropagation();
    onFocus();
    const startX = e.touches ? e.touches[0].clientX : e.clientX;
    const startY = e.touches ? e.touches[0].clientY : e.clientY;
    const origW = winState.w;
    const origH = winState.h;

    const onMove = (ev) => {
      const cx = ev.touches ? ev.touches[0].clientX : ev.clientX;
      const cy = ev.touches ? ev.touches[0].clientY : ev.clientY;
      onChange({
        w: Math.max(280, Math.min(window.innerWidth - winState.x, origW + (cx - startX))),
        h: Math.max(220, Math.min(window.innerHeight - winState.y, origH + (cy - startY)))
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchmove', onMove);
    window.addEventListener('touchend', onUp);
  }

  const boxStyle = isMax
    ? { position: 'fixed', left: 0, top: 54, width: '100vw', height: 'calc(100vh - 54px)', zIndex: winState.z }
    : { position: 'fixed', left: winState.x, top: winState.y, width: winState.w, height: winState.h, zIndex: winState.z };

  return (
    <div onMouseDown={onFocus} style={{ ...boxStyle, background: '#090e1a', border: '1px solid #334155', borderRadius: isMax ? 0 : 10, boxShadow: '0 14px 36px rgba(0,0,0,0.65)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div onMouseDown={startDrag} onTouchStart={startDrag} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', background: '#0f172a', borderBottom: '1px solid #1e293b', cursor: isMax ? 'default' : dragging ? 'grabbing' : 'grab', userSelect: 'none' }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#e2e8f0' }}>{title}</span>
        <div style={{ display: 'flex', gap: 5 }}>
          <button onClick={onMinimize} title="Свернуть" style={{ width: 22, height: 22, borderRadius: 5, border: 'none', background: '#1e293b', color: '#cbd5e1', cursor: 'pointer', fontWeight: 700 }}>—</button>
          <button onClick={() => onChange({ maximized: !isMax })} title="Развернуть / Вернуть" style={{ width: 22, height: 22, borderRadius: 5, border: 'none', background: '#1e293b', color: '#38bdf8', cursor: 'pointer', fontWeight: 700 }}>{isMax ? '❐' : '□'}</button>
        </div>
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>{children}</div>
      {!isMax && (
        <div onMouseDown={startResize} onTouchStart={startResize} title="Потяните для изменения размера" style={{ position: 'absolute', right: 0, bottom: 0, width: 16, height: 16, cursor: 'nwse-resize', background: 'linear-gradient(135deg, transparent 50%, #3b82f6 50%)', borderBottomRightRadius: 10 }} />
      )}
    </div>
  );
}
