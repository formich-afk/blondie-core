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
  try {
    const [{ data: nodes }, { data: sheets }, { data: dirs }, { data: pinned }] = await Promise.all([
      db.from('xiox_nodes').select('node_key, title, rights'),
      db.from('xiox_sheets').select('node_key, sheet_name, rows_json'),
      db.from('xiox_directives').select('*').eq('status', 'ACTIVE'),
      db.from('xiox_pinned_memory').select('*').order('id', { ascending: false }).limit(40)
    ]);
    dbCache = { ts: now, nodes: nodes || [], sheets: sheets || [], dirs: dirs || [], pinned: pinned || [] };
  } catch (_) {
    dbCache = { ts: now, nodes: [], sheets: [], dirs: [], pinned: [] };
  }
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
  if (!apiKey) return { ok: false, error: 'Не задан GEMINI_API_KEY в Vercel' };
  let lastErr = '';
  for (const m of chain) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 22000);
    try {
      const res = await fetch(makeGeminiUrl(m, apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysPrompt }] },
          contents,
          generationConfig: { temperature: temp, maxOutputTokens: 4096 }
        })
      });
      clearTimeout(timer);
      const j = await res.json();
      if (res.ok) {
        const txt = (j.candidates || []).at(0)?.content?.parts?.map(p => p.text || '').join('').trim() || '';
        if (txt) return { ok: true, text: txt, usedModel: m };
        lastErr = 'Пустой ответ от ' + m;
      } else {
        lastErr = 'Gemini (' + res.status + '): ' + (j.error?.message || m);
      }
    } catch (e) {
      clearTimeout(timer);
      lastErr = e.name === 'AbortError' ? 'Таймаут модели ' + m + ' (>22с)' : e.message;
    }
  }
  return { ok: false, error: lastErr || 'Все модели недоступны' };
}

export async function generateGeminiImage(promptText) {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return { ok: false, error: 'Не задан GEMINI_API_KEY в Vercel' };
  const imgModels = ['gemini-3.1-flash-image-preview', 'gemini-3-pro-image-preview', 'gemini-2.5-flash-image'];
  let lastErr = '';
  for (const m of imgModels) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 28000);
    try {
      const res = await fetch(makeGeminiUrl(m, apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
        })
      });
      clearTimeout(timer);
      const j = await res.json();
      if (res.ok) {
        const parts = (j.candidates || []).at(0)?.content?.parts || [];
        const imgPart = parts.find(p => p.inlineData && p.inlineData.data);
        const txtPart = parts.map(p => p.text || '').join('').trim();
        if (imgPart) {
          const mime = imgPart.inlineData.mimeType || 'image/png';
          return { ok: true, imageUrl: 'data:' + mime + ';base64,' + imgPart.inlineData.data, caption: txtPart, usedModel: m };
        }
        lastErr = 'Модель ' + m + ' не вернула картинку';
      } else {
        lastErr = 'Image (' + res.status + '): ' + (j.error?.message || m);
      }
    } catch (e) {
      clearTimeout(timer);
      lastErr = e.name === 'AbortError' ? 'Таймаут генерации (' + m + ')' : e.message;
    }
  }
  return { ok: false, error: lastErr || 'Генерация изображений недоступна' };
}

export function parseStance(text, prevSummary) {
  let st = { temp: 0.35, role: '⚡ Чуча', persona: '' };
  try { if (prevSummary && prevSummary.startsWith('{')) st = { ...st, ...JSON.parse(prevSummary) }; } catch (_) {}
  const t = String(text || '');
  if (/вернись в обычный|сбрось режим|стандартный режим/i.test(t)) return { temp: 0.35, role: '⚡ Чуча', persona: '' };
  const tm = t.match(/(?:температур[уаы]?|temp|\bt\b)\s*(?:на|=|:)?\s*(0(?:\.\d+)?|1(?:\.0+)?)/i);
  if (tm) st.temp = Math.min(1.0, Math.max(0.0, parseFloat(tm)));
  const rm = t.match(/(?:веди себя как|будь|режим|роль)\s+([^.!?\n]{3,65})/i);
  if (rm && !/совет/i.test(rm)) { st.persona = rm.trim(); st.role = '🎭 Чуча (' + st.persona.slice(0, 26) + ')'; }
  return st;
}

export async function readSelfCode(text) {
  const all = [
    ['page', 'app/page.js'], ['route', 'app/api/xiox/route.js'],
    ['engine', 'lib/xioxEngine.js'], ['prompt', 'lib/xioxPrompt.js'],
    ['topbar', 'components/MasterTopBar.js'], ['hud', 'components/HudPerimeter.js'],
    ['chatwindow', 'components/ChatWindow.js'], ['canvaswindow', 'components/CanvasWindow.js'],
    ['dataandxray', 'components/DataAndXray.js']
  ];
  const low = String(text || '').toLowerCase();
  const matched = all.filter(([k, rel]) => low.includes(k) || low.includes(rel.toLowerCase()));
  const targets = (matched.length ? matched : all.slice(0, 3)).map(([, rel]) => rel);
  const out = [];
  const ghToken = String(process.env.GITHUB_TOKEN || '').trim();
  const ghRepo = String(process.env.GITHUB_REPO || 'formich-afk/blondie-core').trim();
  if (ghToken) {
    try {
      const cRes = await fetch('https://api.github.com/repos/' + ghRepo + '/commits?per_page=4', {
        headers: { Authorization: 'Bearer ' + ghToken, Accept: 'application/vnd.github+json' }
      });
      if (cRes.ok) {
        const commits = await cRes.json();
        out.push('=== GITHUB_COMMITS (' + ghRepo + ') ===\n' + commits.map(c => c.sha.slice(0, 7) + ': ' + c.commit.message).join('\n'));
      }
      for (const rel of targets) {
        const fRes = await fetch('https://api.github.com/repos/' + ghRepo + '/contents/' + rel, {
          headers: { Authorization: 'Bearer ' + ghToken, Accept: 'application/vnd.github+json' }
        });
        if (fRes.ok) {
          const fj = await fRes.json();
          if (fj.content) out.push('=== GITHUB_FILE: ' + rel + ' ===\n' + Buffer.from(fj.content, 'base64').toString('utf8'));
        }
      }
      if (out.length) return '\nРЕАЛЬНЫЙ КОД ИЗ GITHUB:\n' + out.join('\n\n').slice(0, 22000);
    } catch (_) {}
  }
  for (const rel of targets) {
    try {
      const p = path.join(process.cwd(), rel);
      if (fs.existsSync(p)) out.push('=== LOCAL_FILE: ' + rel + ' ===\n' + fs.readFileSync(p, 'utf8'));
    } catch (_) {}
  }
  return out.length ? '\nРЕАЛЬНЫЙ КОД ПУЛЬТА:\n' + out.join('\n\n').slice(0, 18000) : '';
}

export async function importExcelToDb(db, file) {
  const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' });
  let imported = 0;
  for (const sName of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sName], { header: 1, defval: '' });
    await db.from('xiox_sheets').upsert({ node_key: 'STUDIO-00', sheet_name: sName, rows_json: rows, updated_at: new Date().toISOString() }, { onConflict: 'node_key,sheet_name' });
    imported++;
  }
  invalidateDbCache();
  return { imported, node: 'STUDIO-00' };
}
