import * as XLSX from 'xlsx';
import fs from 'fs';
import path from 'path';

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
      return { ok: true, text: txt, usedModel: m };
    }
    lastErr = 'Gemini (' + res.status + '): ' + (j.error?.message || JSON.stringify(j));
  }
  return { ok: false, error: lastErr };
}

export function parseStance(text, prevSummary) {
  let st = { temp: 0.25, role: '🩷 Блонди', persona: '' };
  try { if (prevSummary && prevSummary.startsWith('{')) st = { ...st, ...JSON.parse(prevSummary) }; } catch (_) {}
  const t = String(text || '');
  if (/вернись в обычный|сбрось режим|стандартный режим/i.test(t)) return { temp: 0.25, role: '🩷 Блонди', persona: '' };
  const tm = t.match(/(?:температур[уаы]?|temp|\bt\b)\s*(?:на|=|:)?\s*(0(?:\.\d+)?|1(?:\.0+)?)/i);
  if (tm) st.temp = Math.min(1.0, Math.max(0.0, parseFloat(tm)));
  const rm = t.match(/(?:веди себя как|будь|режим|роль)\s+([^.!?\n]{3,65})/i);
  if (rm && !/совет/i.test(rm)) { st.persona = rm.trim(); st.role = '🎭 Блонди (' + st.persona.slice(0, 26) + ')'; }
  return st;
}

export function readSelfCode(text) {
  if (!/код|пульт|интерфейс|баг|почини|улучш|page\.js|route\.js|winbox|chatwindow|canvaswindow|dataandxray/i.test(text)) return '';
  const files = ['app/page.js', 'app/api/xiox/route.js', 'lib/xioxEngine.js', 'components/WinBox.js', 'components/ChatWindow.js', 'components/CanvasWindow.js', 'components/DataAndXray.js'];
  const out = [];
  for (const rel of files) {
    try {
      const p = path.join(process.cwd(), rel);
      if (fs.existsSync(p)) out.push('=== FILE: ' + rel + ' ===\n' + fs.readFileSync(p, 'utf8'));
    } catch (_) {}
  }
  return out.length ? '\nИСХОДНЫЙ КОД ПУЛЬТА XIOX OS:\n' + out.join('\n\n').slice(0, 48000) : '';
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
  return { imported, node: defNode };
}

export async function applyPinCommands(db, sid, pin) {
  if (!/^\d{6}$/.test(pin)) return { ok: false, error: 'Нужны 6 цифр PIN' };
  const { data: patch } = await db.from('xiox_patches').select('*').eq('session_id', sid).eq('pin_code', pin).eq('status', 'PENDING_PIN').maybeSingle();
  if (!patch) return { ok: false, error: 'Неверный PIN или патч уже применён' };
  const { data: nodes } = await db.from('xiox_nodes').select('node_key, rights');
  const nodeMap = new Map((nodes || []).map(n => [n.node_key, n.rights]));
  const report = [];
  for (const cmd of (patch.payload_json || [])) {
    if (cmd.type === 'DIRECTIVE') {
      await db.from('xiox_directives').upsert({ dir_id: cmd.dir_id, scope: cmd.scope, rule_text: cmd.rule_text, status: 'ACTIVE' });
      report.push('✅ Директива ' + cmd.dir_id + ' активирована');
    } else if (cmd.type === 'APPEND' || cmd.type === 'UPDATE') {
      const nk = String(cmd.node_key || '').toUpperCase();
      const sn = String(cmd.sheet_name || '').trim();
      if (!nodeMap.has(nk) || nodeMap.get(nk) === 'READ_ONLY') { report.push('⛔ Узел ' + nk + ' недоступен для записи'); continue; }
      const { data: ex } = await db.from('xiox_sheets').select('rows_json').eq('node_key', nk).eq('sheet_name', sn).maybeSingle();
      let rows = ex ? [...ex.rows_json] : [];
      const idx = cmd.type === 'UPDATE' ? rows.findIndex(r => r.some(c => String(c).toLowerCase().includes(String(cmd.match_key || '').toLowerCase()))) : -1;
      if (idx >= 0) { rows[idx] = cmd.values; report.push('✅ Обновлено в [' + nk + '] ' + sn); }
      else { rows.push(cmd.values); report.push('✅ Записано в [' + nk + '] ' + sn); }
      await db.from('xiox_sheets').upsert({ node_key: nk, sheet_name: sn, rows_json: rows, updated_at: new Date().toISOString() }, { onConflict: 'node_key,sheet_name' });
    }
  }
  await db.from('xiox_patches').update({ status: 'APPLIED', applied_at: new Date().toISOString() }).eq('patch_id', patch.patch_id);
  return { ok: true, report: report.join('\n') || 'Выполнено' };
}
