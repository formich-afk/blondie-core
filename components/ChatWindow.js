'use client';
import React, { useState, useRef, useEffect } from 'react';

function compressImageFile(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 1024;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w > h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(ev.target?.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function ChatWindow({
  sessions = [], activeSessionId, onSelectSession, onNewSession, onRenameSession,
  messages = [], input, onChangeInput, attachedImage, onChangeImage, onSend, isThinking, routerMode
}) {
  const [editingId, setEditingId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  async function handlePaste(e) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        e.preventDefault();
        const file = items[i].getAsFile();
        if (file && onChangeImage) {
          const dataUrl = await compressImageFile(file);
          onChangeImage(dataUrl);
        }
        break;
      }
    }
  }

  async function handlePickImage(e) {
    const file = e.target.files?.[0];
    if (!file || !onChangeImage) return;
    const dataUrl = await compressImageFile(file);
    onChangeImage(dataUrl);
    e.target.value = '';
  }

  function startRename(sess, e) {
    e.stopPropagation();
    setEditingId(sess.session_id);
    setDraftTitle(sess.title || '');
  }

  function commitRename(sid) {
    if (draftTitle.trim() && onRenameSession) {
      onRenameSession(sid, draftTitle.trim());
    }
    setEditingId(null);
  }

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden', height: '100%' }}>
      <div style={{ width: 175, borderRight: '1px solid #1e293b', background: '#050914', display: 'flex', flexDirection: 'column', padding: 8, gap: 6 }}>
        <button
          onClick={onNewSession}
          style={{ padding: '7px 8px', borderRadius: 7, border: '1px solid #334155', background: '#0f172a', color: '#38bdf8', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
        >
          ➕ Новая ветка
        </button>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {sessions.map((s) => {
            const active = s.session_id === activeSessionId;
            const isEditing = editingId === s.session_id;
            return (
              <div
                key={s.session_id}
                onClick={() => onSelectSession && onSelectSession(s.session_id)}
                onDoubleClick={(e) => startRename(s, e)}
                style={{
                  padding: '6px 7px', borderRadius: 6, cursor: 'pointer',
                  background: active ? '#1e293b' : 'transparent',
                  border: active ? '1px solid #38bdf8' : '1px solid transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4
                }}
              >
                {isEditing ? (
                  <input
                    autoFocus
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onBlur={() => commitRename(s.session_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(s.session_id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    style={{ width: '100%', background: '#020617', color: '#fff', border: '1px solid #38bdf8', borderRadius: 4, padding: '2px 4px', fontSize: 11 }}
                  />
                ) : (
                  <>
                    <span style={{ fontSize: 11, color: active ? '#f8fafc' : '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {s.title || s.session_id}
                    </span>
                    <button
                      onClick={(e) => startRename(s, e)}
                      title="Переименовать ветку"
                      style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: 11, padding: '0 2px' }}
                    >
                      ✏️
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#020617' }}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {messages.length === 0 && (
            <div style={{ color: '#64748b', fontSize: 12, textAlign: 'center', marginTop: 30 }}>
              Ветка готова к работе. Можно вставлять скриншоты через Ctrl+V.
            </div>
          )}
          {messages.map((m, i) => {
            const isUser = m.role === 'user';
            return (
              <div
                key={m.id || i}
                style={{
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '84%',
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: isUser ? '#1d4ed8' : '#0f172a',
                  border: isUser ? 'none' : '1px solid #1e293b',
                  color: '#f8fafc',
                  fontSize: 13,
                  lineHeight: 1.48,
                  whiteSpace: 'pre-wrap'
                }}
              >
                {m.image_data && (
                  <img src={m.image_data} alt="attachment" style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 6, marginBottom: 6, display: 'block' }} />
                )}
                {m.content}
              </div>
            );
          })}
          {isThinking && (
            <div style={{ alignSelf: 'flex-start', padding: '8px 12px', borderRadius: 10, background: '#0f172a', border: '1px solid #334155', color: '#38bdf8', fontSize: 12 }}>
              ⏳ {routerMode === 'DEV' ? 'Инженер анализирует код...' : routerMode === 'COUNCIL' ? 'Совет формирует решение...' : 'Чуча думает...'}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {attachedImage && (
          <div style={{ padding: '6px 10px', background: '#0f172a', borderTop: '1px solid #1e293b', display: 'flex', alignItems: 'center', gap: 8 }}>
            <img src={attachedImage} alt="preview" style={{ height: 42, borderRadius: 5, border: '1px solid #38bdf8' }} />
            <span style={{ fontSize: 11, color: '#94a3b8', flex: 1 }}>Скриншот прикреплён</span>
            <button onClick={() => onChangeImage && onChangeImage(null)} style={{ background: '#ef4444', color: '#fff', border: 'none', borderRadius: 5, padding: '3px 7px', fontSize: 11, cursor: 'pointer' }}>✕</button>
          </div>
        )}

        <div style={{ padding: 9, borderTop: '1px solid #1e293b', background: '#070b14', display: 'flex', gap: 7, alignItems: 'center' }}>
          <label title="Прикрепить скриншот" style={{ padding: '7px 9px', borderRadius: 7, background: '#1e293b', color: '#cbd5e1', fontSize: 13, cursor: 'pointer' }}>
            🖼️
            <input type="file" accept="image/*" onChange={handlePickImage} style={{ display: 'none' }} />
          </label>
          <input
            value={input}
            onChange={(e) => onChangeInput && onChangeInput(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onSend && onSend();
              }
            }}
            placeholder="Команда, вопрос или Ctrl+V для вставки скриншота..."
            style={{ flex: 1, padding: '8px 11px', borderRadius: 8, border: '1px solid #334155', background: '#020617', color: '#f8fafc', fontSize: 13 }}
          />
          <button
            disabled={isThinking}
            onClick={() => onSend && onSend()}
            style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
          >
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}
