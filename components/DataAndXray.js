'use client';
import React, { useState } from 'react';

export function DatabaseExplorer({ nodes, sheets }) {
  const [selectedNode, setSelectedNode] = useState('ALL');
  const [selectedSheetKey, setSelectedSheetKey] = useState('');

  const filtered = (sheets || []).filter(s => selectedNode === 'ALL' || s.node_key === selectedNode);
  const activeSheet = filtered.find(s => (s.node_key + '::' + s.sheet_name) === selectedSheetKey) || filtered.at(0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
      <div style={{ display: 'flex', gap: 5, padding: '7px 10px', background: '#070b14', borderBottom: '1px solid #1e293b', overflowX: 'auto', flexShrink: 0 }}>
        <button onClick={() => setSelectedNode('ALL')} style={{ padding: '4px 9px', borderRadius: 6, border: 'none', background: selectedNode === 'ALL' ? '#2563eb' : '#1e293b', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>Все узлы ({(sheets || []).length})</button>
        {(nodes || []).map(n => (
          <button key={n.node_key} onClick={() => setSelectedNode(n.node_key)} style={{ padding: '4px 9px', borderRadius: 6, border: 'none', background: selectedNode === n.node_key ? '#2563eb' : '#1e293b', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
            {n.node_key} · {n.title}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <div style={{ width: 210, background: '#070b14', borderRight: '1px solid #1e293b', padding: 8, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {filtered.map(s => {
            const k = s.node_key + '::' + s.sheet_name;
            const isSel = activeSheet && (activeSheet.node_key + '::' + activeSheet.sheet_name) === k;
            return (
              <div key={k} onClick={() => setSelectedSheetKey(k)} style={{ padding: '6px 8px', borderRadius: 6, background: isSel ? '#1e293b' : 'transparent', fontSize: 11, cursor: 'pointer', color: isSel ? '#38bdf8' : '#cbd5e1' }}>
                <span style={{ color: '#64748b', fontSize: 10 }}>[{s.node_key}]</span> {s.sheet_name}
              </div>
            );
          })}
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: 10 }}>
          {activeSheet ? (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <tbody>
                {(activeSheet.rows_json || []).map((row, rIdx) => (
                  <tr key={rIdx} style={{ background: rIdx === 0 ? '#1e293b' : 'transparent', borderBottom: '1px solid #1e293b' }}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} style={{ padding: '5px 8px', fontWeight: rIdx === 0 ? 700 : 400, whiteSpace: 'nowrap' }}>{String(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div style={{ color: '#64748b', fontSize: 12 }}>Нет листов в выбранном узле.</div>}
        </div>
      </div>
    </div>
  );
}

export function XrayPanel({ xrayData, onRefresh }) {
  if (!xrayData) return <div style={{ padding: 14, color: '#94a3b8', fontSize: 12 }}>Загрузка телеметрии...</div>;
  const tel = xrayData.telemetry || {};
  const anomalies = xrayData.anomalies || [];
  const patches = xrayData.recent_patches || [];

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 700, color: '#34d399' }}>🔬 Живая телеметрия · {xrayData.xray_time}</span>
        <button onClick={onRefresh} style={{ padding: '4px 9px', borderRadius: 6, background: '#1e293b', color: '#fff', border: 'none', fontSize: 11, cursor: 'pointer' }}>🔄 Обновить</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        <div style={{ background: '#0f172a', padding: 8, borderRadius: 8, border: '1px solid #1e293b' }}>
          <div style={{ color: '#94a3b8', fontSize: 10 }}>Модели Gemini</div>
          <div style={{ fontWeight: 700, color: '#38bdf8', marginTop: 2 }}>{(tel.models || []).join(' → ')}</div>
        </div>
        <div style={{ background: '#0f172a', padding: 8, borderRadius: 8, border: '1px solid #1e293b' }}>
          <div style={{ color: '#94a3b8', fontSize: 10 }}>Загрузка контекста БД</div>
          <div style={{ fontWeight: 700, color: tel.context_pct > 85 ? '#f87171' : '#34d399', marginTop: 2 }}>{tel.context_pct || 0}% ({tel.context_chars || 0} симв.)</div>
        </div>
        <div style={{ background: '#0f172a', padding: 8, borderRadius: 8, border: '1px solid #1e293b' }}>
          <div style={{ color: '#94a3b8', fontSize: 10 }}>Узлов / Листов</div>
          <div style={{ fontWeight: 700, color: '#fbbf24', marginTop: 2 }}>{tel.nodes || 0} узлов · {tel.sheets || 0} листов</div>
        </div>
      </div>

      <div style={{ background: '#0f172a', padding: 9, borderRadius: 8, border: '1px solid #1e293b' }}>
        <div style={{ fontWeight: 700, color: anomalies.length ? '#fbbf24' : '#34d399', marginBottom: 5 }}>⚠️ Детектор аномалий и критических статусов ({anomalies.length})</div>
        {anomalies.length === 0 ? <div style={{ color: '#94a3b8' }}>Критических отклонений не обнаружено.</div> : anomalies.map((a, i) => <div key={i} style={{ padding: '3px 0', borderBottom: '1px solid #1e293b', color: '#fde047' }}>• {a}</div>)}
      </div>

      <div style={{ background: '#0f172a', padding: 9, borderRadius: 8, border: '1px solid #1e293b' }}>
        <div style={{ fontWeight: 700, color: '#c084fc', marginBottom: 5 }}>📜 Журнал последних PIN-патчей ({patches.length})</div>
        {patches.map((p, i) => <div key={i} style={{ padding: '3px 0', borderBottom: '1px solid #1e293b' }}>[{p.status}] {p.description}</div>)}
      </div>
    </div>
  );
}
