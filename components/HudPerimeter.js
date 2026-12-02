'use client';
import React, { useEffect, useRef } from 'react';

export default function HudPerimeter({ avatarState = 'SLEEP', routerMode = 'AUTO', speechText = '', micLevel = 0 }) {
  const canvasRef = useRef(null);
  const stateRef = useRef({ avatarState, routerMode, speechText, micLevel });
  stateRef.current = { avatarState, routerMode, speechText, micLevel };

  useEffect(() => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext('2d');
    let rafId = 0, phase = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cvs.width = window.innerWidth * dpr;
      cvs.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = () => {
      phase += 0.055;
      const { avatarState: st, routerMode: rm, speechText: sp, micLevel: ml } = stateRef.current;
      const W = window.innerWidth;
      const H = window.innerHeight;
      ctx.clearRect(0, 0, W, H);

      let c1 = '#ec4899', c2 = '#f472b6', glow = 'rgba(236,72,153,0.45)';
      if (rm === 'DEV') {
        c1 = '#38bdf8'; c2 = '#0ea5e9'; glow = 'rgba(56,189,248,0.45)';
      } else if (rm === 'COUNCIL') {
        c1 = '#a855f7'; c2 = '#10b981'; glow = 'rgba(168,85,247,0.45)';
      }

      if (st === 'LISTENING') {
        c1 = '#10b981'; c2 = '#34d399'; glow = 'rgba(16,185,129,0.55)';
      } else if (st === 'THINKING') {
        c1 = '#6366f1'; c2 = '#818cf8'; glow = 'rgba(99,102,241,0.55)';
      } else if (st === 'ERROR') {
        c1 = '#ef4444'; c2 = '#dc2626'; glow = 'rgba(239,68,68,0.65)';
      }

      const pad = 3;
      const corner = 24;
      const pulse = st === 'SLEEP' ? (0.35 + 0.15 * Math.sin(phase * 0.6)) : 0.85;

      ctx.save();
      ctx.strokeStyle = c1;
      ctx.shadowColor = glow;
      ctx.shadowBlur = st === 'SLEEP' ? 6 : 14;
      ctx.lineWidth = st === 'SLEEP' ? 1.5 : 2.5;
      ctx.globalAlpha = pulse;

      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

      ctx.lineWidth = 3.5;
      ctx.strokeStyle = c2;
      ctx.globalAlpha = Math.min(1, pulse + 0.2);

      const drawCorner = (x, y, dx, dy) => {
        ctx.beginPath();
        ctx.moveTo(x + dx * corner, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + dy * corner);
        ctx.stroke();
      };
      drawCorner(pad + 2, pad + 2, 1, 1);
      drawCorner(W - pad - 2, pad + 2, -1, 1);
      drawCorner(pad + 2, H - pad - 2, 1, -1);
      drawCorner(W - pad - 2, H - pad - 2, -1, -1);

      if (st === 'THINKING') {
        const scanX = ((phase * 140) % (W + 240)) - 120;
        const grad = ctx.createLinearGradient(scanX - 100, 0, scanX + 100, 0);
        grad.addColorStop(0, 'transparent');
        grad.addColorStop(0.5, c2);
        grad.addColorStop(1, 'transparent');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(Math.max(pad, scanX - 100), pad + 1);
        ctx.lineTo(Math.min(W - pad, scanX + 100), pad + 1);
        ctx.stroke();
      }

      if (st === 'SPEAKING' || st === 'LISTENING') {
        const amp = st === 'LISTENING' ? Math.max(4, ml * 28) : (sp ? 12 + 6 * Math.sin(phase * 2.2) : 6);
        const bars = 36;
        const span = Math.min(420, W * 0.42);
        const startX = (W - span) / 2;
        ctx.fillStyle = c2;
        ctx.globalAlpha = 0.85;
        for (let i = 0; i < bars; i++) {
          const norm = 1 - Math.abs((i - bars / 2) / (bars / 2));
          const wave = Math.abs(Math.sin(phase * 1.9 + i * 0.45)) * amp * norm;
          const bh = Math.max(2, wave);
          const bx = startX + (i / bars) * span;
          ctx.fillRect(bx, H - pad - bh - 2, Math.max(3, (span / bars) - 3), bh);
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 9999
      }}
    />
  );
}
