import * as XLSX from 'xlsx';
import fs from 'fs';
import path from 'path';

let dbCache = { ts: 0, nodes: null, sheets: null, dirs: null, pinned: null };

export function invalidateDbCache() {
  dbCache = { ts: 0, nodes: null, sheets: null, dirs: null, pinned: null };
}

export async function getCachedDbSnapshot(db) {
  const now = Date.now();
  if (dbCache.sheets && (now - dbCache.ts) < 120000) {
    return { ...dbCache, cacheHit: true };
  }
  const [{ data: nodes }, { data: sheets }, { data: dirs }, { data: pinned }] = await Promise.all([
    db.from('xiox_nodes').select('node_key, title, rights'),
    db.from('xiox_sheets').select('node_key, sheet_name, rows_json'),
    db.from('xiox_directives').select('*').eq('status', 'ACTIVE'),
    db.from('xiox_pinned_memory').select('*').order('id', { ascending: false }).limit(40)
  ]);
  dbCache = { ts: now, nodes: nodes || [], sheets: sheets || [], dirs: dirs || [], pinned: pinned || [] };
  return { ...dbCache, cacheHit: false };
}

export function packSheetDense(rows) {
  return (rows || [])
    .map((r, i) => {
      const clean = (r || []).map(c => String(c ?? '').trim().replace(/\s+/g, ' '));
      return clean.some(Boolean) ? 'R' + (i + 1) + ':' + clean.join('|') : '';
    })
    .filter(Boolean)
    .join('\n');
}

export function makeGeminiUrl(modelName, apiKey) {
  const proto = ['ht', 'tps', '://'].join('');
  const domain = ['generative', 'language', '.', 'google', 'apis', '.', 'com'].join('');
  return proto + domain + ['/v1beta', '/models/', modelName, ':generateContent?key=', apiKey].join('');
}

export async function callGemini(chain, sysPrompt, contents, temp) {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  let lastErr = '';
  for (const m of chain) {
    const res = await fetch(makeGeminiUrl(m, apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sysPrompt }] },
        contents,
        generationConfig: { temperature: temp, maxOutputTokens: 8192 }
      })
    });
    const j = await res.json();
    if (res.ok) {
      const txt = (j.candidates || []).at(0)?.content?.parts?.map(p => p.text || '').join('').trim() || '';
      if (txt) return { ok: true, text: txt, usedModel: m };
      lastErr = 'Пустой ответ от модели ' + m;
      continue;
    }
    lastErr = 'Gemini (' + res.status + '): ' + (j.error?.message || JSON.stringify(j));
  }
  return { ok: false, error: lastErr };
}

export function parseStance(text, prevSummary) {
  let st = { temp: 0.25, role: '⚡ Чуча', persona: '' };
  try {
    if (prevSummary && prevSummary.startsWith('{')) {
      const parsed = JSON.parse(prevSummary);
      if (parsed.role && parsed.role.includes('Блонди')) parsed.role = '⚡ Чуча';
      st = { ...st, ...parsed };
    }
  } catch (_) {}
  const t = String(text || '');
  if (/вернись в обычный|сбрось режим|стандартный режим/i.test(t)) return { temp: 0.25, role: '⚡ Чуча', persona: '' };
  const tm = t.match(/(?:температур[уаы]?|temp|\bt\b)\s*(?:на|=|:)?\s*(0(?:\.\d+)?|1(?:\.0+)?)/i);
  if (tm) st.temp = Math.min(1.0, Math.max(0.0, parseFloat(tm)));
  const rm = t.match(/(?:веди себя как|будь|режим|роль)\s+([^.!?\n]{3,65})/i);
  if (rm && !/совет/i.test(rm)) { st.persona = rm.trim(); st.role = '🎭 Чуча (' + st.persona.slice(0, 26) + ')'; }
  return st;
}

export function readSelfCode(text) {
  if (!/код|файл|скрипт|репозитор|капот|пульт|интерфейс|баг|почини|улучш|page\.js|route\.js|winbox|chatwindow|canvaswindow|dataandxray|topbar|engine|prompt/i.test(text)) return '';
  const all = [
    ['page', 'app/page.js'], ['route', 'app/api/xiox/route.js'],
    ['guardian', 'app/api/guardian/route.js'], ['engine', 'lib/xioxEngine.js'],
    ['prompt', 'lib/xioxPrompt.js'], ['topbar', 'components/MasterTopBar.js'],
    ['winbox', 'components/WinBox.js'], ['chatwindow', 'components/ChatWindow.js'],
    ['canvaswindow', 'components/CanvasWindow.js'], ['dataandxray', 'components/DataAndXray.js']
  ];
  const low = text.toLowerCase();
  const matched = all.filter(([k, rel]) => low.includes(k) || low.includes(rel.toLowerCase()));
  const targets = (matched.length ? matched : all.slice(0, 4)).map(([, rel]) => rel);
  const out = [];
  for (const rel of targets) {
    try {
      const p = path.join(process.cwd(), rel);
      if (fs.existsSync(p)) out.push('=== REAL_FILE: ' + rel + ' ===\n' + fs.readFileSync(p, 'utf8'));
    } catch (_) {}
  }
  return out.length ? '\nРЕАЛЬНЫЙ КОД ПУЛЬТА CHUCHA OS (ПРАВЬ ТОЛЬКО ЕГО):\n' + out.join('\n\n') : '';
}

export async function importExcelToDb(db, file) {
  const fname = String(file.name || '').toUpperCase();
  let defNode = 'STUDIO-00';
  if (fname.includes('CORE-00') || fname.includes('CANON')) defNode = 'CORE-00';
  else if (fname.includes('REACTOR-01') || fname.includes('OFAQIM')) defNode = 'REACTOR-01';
  else if (fname.includes('REACTOR-02') || fname.includes('PACKAGING')) defNode = 'REACTOR-02-US';
  else if (fname.includes('BRAND-01') || fname.includes('TRADE')) defNode = 'BRAND-01';

  const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' });
  let imported = 0;
  for (const sName of wb.SheetNames) {
    if (sName === '_SYS_CACHE' || sName === 'SYSTEM_CODE' || sName === 'CHAT_HISTORY') continue;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sName], { header: 1, defval: '' });
    let nk = defNode, pn = sName;
    const m = sName.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (m) { nk = m.at(1).trim(); pn = m.at(2).trim(); }
    await db.from('xiox_sheets').upsert({ node_key: nk, sheet_name: pn, rows_json: rows, updated_at: new Date().toISOString() }, { onConflict: 'node_key,sheet_name' });
    imported++;
  }
  invalidateDbCache();
  return { imported, node: defNode };
}