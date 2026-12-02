'use client';
import React, { useEffect, useRef } from 'react';

export default function AvatarStage({ mode = 'AUTO', state = 'SLEEP', speechText = '', audioLevel = 0, size = 44 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext('2d');
    let rafId;
    const startTs = performance.now();

    const render = (now) => {
      const t = (now - startTs) / 1000;
      const w = cvs.width;
      const h = cvs.height;
      ctx.clearRect(0, 0, w, h);

      const isEng = mode === 'DEV';
      const isCouncil = mode === 'COUNCIL';

      // Фоны и цвета
      let ringColor = '#3b82f6';
      if (state === 'LISTENING') ringColor = '#22c55e';
      else if (state === 'THINKING') ringColor = '#f59e0b';
      else if (state === 'SPEAKING') ringColor = isEng ? '#38bdf8' : '#ec4899';
      else if (state === 'ERROR') ringColor = '#ef4444';

      const cx = w / 2;
      const cy = h / 2;
      const r = w * 0.44;

      // Пульс вокруг головы
      const pulse = state === 'LISTENING'
        ? Math.min(6, (audioLevel / 100) * 8)
        : state === 'SPEAKING'
          ? Math.abs(Math.sin(t * 14)) * 3.5
          : Math.sin(t * 2.2) * 1.2;

      ctx.beginPath();
      ctx.arc(cx, cy, r + pulse, 0, Math.PI * 2);
      ctx.fillStyle = isEng ? '#0f172a' : isCouncil ? '#1e1b4b' : '#1f122b';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = ringColor;
      ctx.stroke();

      // Лёгкое покачивание головы
      const bobY = Math.sin(t * 2.5) * 1.1;
      const lookX = state === 'THINKING' ? Math.sin(t * 3.5) * 2.5 : 0;
      const lookY = state === 'THINKING' ? -1.8 : 0;

      ctx.save();
      ctx.translate(cx, cy + bobY);

      if (isEng) {
        // Аватар Инженера (строгий, в визоре/очках)
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(0, -1, r * 0.56, 0, Math.PI * 2);
        ctx.fill();

        // Причёска
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(0, -r * 0.25, r * 0.56, Math.PI, Math.PI * 2);
        ctx.fill();

        // Техно-очки
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 1.8;
        ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
        ctx.fillRect(-r * 0.42, -r * 0.22, r * 0.36, r * 0.22);
        ctx.strokeRect(-r * 0.42, -r * 0.22, r * 0.36, r * 0.22);
        ctx.fillRect(r * 0.06, -r * 0.22, r * 0.36, r * 0.22);
        ctx.strokeRect(r * 0.06, -r * 0.22, r * 0.36, r * 0.22);
      } else {
        // Аватар Чучи (женский силуэт)
        ctx.fillStyle = isCouncil ? '#a855f7' : '#f43f5e';
        ctx.beginPath();
        ctx.arc(0, -2, r * 0.68, Math.PI * 0.85, Math.PI * 2.15);
        ctx.fill();

        // Лицо
        ctx.fillStyle = '#ffe4e6';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.54, 0, Math.PI * 2);
        ctx.fill();

        // Моргание глаз
        const blink = (t % 3.8) > 3.65;
        ctx.fillStyle = '#1e1b4b';
        if (blink) {
          ctx.fillRect(-r * 0.28 + lookX, -r * 0.1 + lookY, r * 0.18, 1.5);
          ctx.fillRect(r * 0.1 + lookX, -r * 0.1 + lookY, r * 0.18, 1.5);
        } else {
          ctx.beginPath();
          ctx.arc(-r * 0.19 + lookX, -r * 0.1 + lookY, r * 0.08, 0, Math.PI * 2);
          ctx.arc(r * 0.19 + lookX, -r * 0.1 + lookY, r * 0.08, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Рот и липсинк
      let mouthOpen = 0;
      if (state === 'SPEAKING') {
        const idx = Math.floor(t * 14) % Math.max(1, speechText.length);
        const ch = (speechText[idx] || 'а').toLowerCase();
        if ('аоуыэяёюиеaeiouy'.includes(ch)) mouthOpen = r * 0.22;
        else if ('бпмвфbpmvf'.includes(ch)) mouthOpen = 1;
        else mouthOpen = r * 0.11;
      }

      ctx.fillStyle = isEng ? '#0f172a' : '#be123c';
      ctx.beginPath();
      if (mouthOpen > 1.5) {
        ctx.ellipse(0, r * 0.24, r * 0.16, mouthOpen * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = isEng ? '#0f172a' : '#be123c';
        ctx.lineWidth = 1.8;
        ctx.moveTo(-r * 0.16, r * 0.24);
        ctx.quadraticCurveTo(0, r * 0.29, r * 0.16, r * 0.24);
        ctx.stroke();
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [mode, state, speechText, audioLevel]);

  return (
    <canvas
      ref={canvasRef}
      width={size * 2}
      height={size * 2}
      style={{ width: size, height: size, borderRadius: '50%', display: 'block', flexShrink: 0 }}
    />
  );
}
