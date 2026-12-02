export const metadata = {
  title: 'CHUCHA OS · Command & Engineering Console',
  description: 'Chucha AI & Guardian Engineering Workspace',
  icons: {
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='15' fill='%230f172a' stroke='%2338bdf8' stroke-width='2'/><text x='16' y='22' font-size='18' text-anchor='middle' fill='%2338bdf8'>⚡</text></svg>"
  }
};

export default function RootLayout({ children }) {
  return (
    <html lang="ru">
      <head>
        <style>{`
          * { box-sizing: border-box; }
          body { margin: 0; background: #070b14; color: #e2e8f0; font-family: system-ui, -apple-system, sans-serif; }
          @keyframes flamePulse {
            0% { box-shadow: 0 0 8px #ff1e1e, 0 0 18px #ff5500, inset 0 0 8px #ff0000; transform: scale(1); }
            50% { box-shadow: 0 0 18px #ff0000, 0 0 34px #ff7700, inset 0 0 14px #ff2200; transform: scale(1.07); }
            100% { box-shadow: 0 0 8px #ff1e1e, 0 0 18px #ff5500, inset 0 0 8px #ff0000; transform: scale(1); }
          }
          @keyframes speakWave {
            0%, 100% { box-shadow: 0 0 8px #ec4899, 0 0 16px #f43f5e; transform: scale(1); }
            50% { box-shadow: 0 0 16px #ec4899, 0 0 28px #fb7185; transform: scale(1.05); }
          }
          @keyframes listenGlow {
            0%, 100% { box-shadow: 0 0 8px #10b981; }
            50% { box-shadow: 0 0 20px #34d399; }
          }
          @keyframes thinkSpin {
            0% { border-color: #f59e0b transparent #f59e0b transparent; }
            100% { border-color: transparent #fbbf24 transparent #fbbf24; }
          }
          .av-SLEEP { border: 2px solid #3b82f6; box-shadow: 0 0 8px rgba(59,130,246,0.4); }
          .av-LISTENING { border: 2px solid #10b981; animation: listenGlow 1.5s infinite; }
          .av-THINKING { border: 3px solid #f59e0b; animation: thinkSpin 0.9s linear infinite; }
          .av-SPEAKING { border: 2px solid #ec4899; animation: speakWave 0.7s infinite; }
          .av-ERROR { border: 2px solid #ff2a2a; animation: flamePulse 0.65s infinite; background: #3b0505 !important; }
        `}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}