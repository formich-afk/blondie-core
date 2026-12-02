'use client';
import React, { useEffect, useRef } from 'react';

export default function HudPerimeter({ state = 'SLEEP', mode = 'AUTO', speechText = '', micLevel = 0 }) {
  const canvasRef = useRef(null);
  const propsRef = useRef({ state, mode, speechText, micLevel });
  propsRef.current = { state, mode, speechText, micLevel };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let rafId;
    let phase = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const getPalette = (st, md) => {
      if (st === 'ERROR') return { main: '#ef4444', sec: '#f97316', glow: 'rgba(239,68,68,0.45)' };
      if (st === 'LISTENING') return { main: '#10b981', sec: '#34d399', glow: 'rgba(16,185,129,0.45)' };
      if (md === 'DEV') return { main: '#06b6d4', sec: '#38bdf8', glow: 'rgba(6,182,212,0.45)' };
      if (md === 'COUNCIL') return { main: '#a855f7', sec: '#34d399', glow: 'rgba(168,85,247,0.45)' };
      return { main: '#f43f5e', sec: '#fbbf24', glow: 'rgba(244,63,94,0.42)' };
    };

    const draw = () => {
      const { state: st, mode: md, speechText: txt, micLevel: mic } = propsRef.current;
      const W = window.innerWidth;
      const H = window.innerHeight;
      ctx.clearRect(0, 0, W, H);

      const pal = getPalette(st, md);
      const speed = st === 'THINKING' ? 0.14 : st === 'SPEAKING' ? 0.11 : st === 'LISTENING' ? 0.08 : 0.025;
      phase += speed;

      const amp =
        st === 'LISTENING' ? 4 + mic * 26 :
        st === 'SPEAKING' ? 6 + (Math.sin(phase * 2.7) * 0.5 + 0.5) * 18 + (txt.length % 7) :
        st === 'THINKING' ? 8 : 2.5;

      // Subtle outer border frame
      ctx.save();
      ctx.strokeStyle = pal.main;
      ctx.lineWidth = st === 'SLEEP' ? 1 : 1.8;
      ctx.globalAlpha = st === 'SLEEP' ? 0.28 : 0.72;
      ctx.shadowColor = pal.main;
      ctx.shadowBlur = st === 'SLEEP' ? 4 : 14;
      ctx.strokeRect(2, 2, W - 4, H - 4);

      // Tactical corner brackets
      const cLen = 28;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = st === 'SLEEP' ? 0.55 : 0.95;
      const corners = [
        [2, 2 + cLen, 2, 2, 2 + cLen, 2],
        [W - 2 - cLen, 2, W - 2, 2, W - 2, 2 + cLen],
        [2, H - 2 - cLen, 2, H - 2, 2 + cLen, H - 2],
        [W - 2 - cLen, H - 2, W - 2, H - 2, W - 2, H - 2 - cLen]
      ];
      corners.forEach(([x1, y1, x2, y2, x3, y3]) => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x3, y3);
        ctx.stroke();
      });

      // Top & Bottom live waveform
      if (st !== 'SLEEP') {
        ctx.beginPath();
        ctx.strokeStyle = pal.sec;
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.85;
        const step = 10;
        for (let x = 36; x <= W - 36; x += step) {
          const norm = (x - W / 2) / (W / 2);
          const env = Math.max(0, 1 - norm * norm);
          const wave = Math.sin(x * 0.025 + phase * 3.2) * Math.cos(x * 0.011 - phase * 1.9);
          const y = 3 + Math.abs(wave) * amp * env;
          if (x === 36) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        ctx.beginPath();
        for (let x = 36; x <= W - 36; x += step) {
          const norm = (x - W / 2) / (W / 2);
          const env = Math.max(0, 1 - norm * norm);
          const wave = Math.cos(x * 0.023 - phase * 3.0) * Math.sin(x * 0.013 + phase * 2.1);
          const y = H - 3 - Math.abs(wave) * amp * env;
          if (x === 36) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Thinking scanner beam around perimeter
      if (st === 'THINKING') {
        const perim = 2 * (W + H);
        const pos = ((phase * 420) % perim);
        let sx = 0, sy = 0;
        if (pos < W) { sx = pos; sy = 2; }
        else if (pos < W + H) { sx = W - 2; sy = pos - W; }
        else if (pos < 2 * W + H) { sx = W - (pos - W - H); sy = H - 2; }
        else { sx = 2; sy = H - (pos - 2 * W - H); }

        const grad = ctx.createRadialGradient(sx, sy, 1, sx, sy, 70);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.3, pal.sec);
        grad.addColorStop(1, 'transparent');
        ctx.fillStyle = grad;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(sx, sy, 70, 0, Math.PI * 2);
        ctx.fill();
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
