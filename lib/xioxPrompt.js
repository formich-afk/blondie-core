import { callGemini, parseStance, readSelfCode, getCachedDbSnapshot, invalidateDbCache, packSheetDense } from './xioxEngine';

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
  invalidateDbCache();
  return { ok: true, report: report.join('\n') || 'Выполнено' };
}

function selectRelevantSheets(sheets, queryText, isDevCodeOnly) {
  if (isDevCodeOnly) return [];
  const words = String(queryText || '').toLowerCase().replace(/[^a-zа-яё0-9_-]+/gi, ' ').split(/\s+/).filter(w => w.length > 2);
  if (!words.length) return (sheets || []).filter(s => /в_работу|work_queue|canon|kpi/i.test(s.sheet_name)).slice(0, 6);
  const scored = (sheets || []).map(s => {
    const titleLow = (s.node_key + ' ' + s.sheet_name).toLowerCase();
    const bodyLow = JSON.stringify(s.rows_json || []).toLowerCase();
    let score = /в_работу|work_queue/i.test(s.sheet_name) ? 2 : 0;
    for (const w of words) {
      if (titleLow.includes(w)) score += 6;
      else if (bodyLow.includes(w)) score += 2;
    }
    return { s, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  return (scored.length ? scored.slice(0, 8).map(x => x.s) : (sheets || []).slice(0, 6));
}

export async function runChatTurn(db, { sessionId, text, canvasContext, routerMode }) {
  const ses = sessionId || ('SES-' + Date.now());
  const { data: curSes } = await db.from('xiox_chat_sessions').select('*').eq('session_id', ses).maybeSingle();
  const stance = parseStance(text, curSes?.summary || '');
  const { count: prevCnt } = await db.from('xiox_chat_history').select('*', { count: 'exact', head: true }).eq('session_id', ses);

  await db.from('xiox_chat_history').insert({ session_id: ses, role: 'user', model: '', message: canvasContext ? text + '\n\n📎 [Прикреплён документ из Canvas]' : text });
  const autoTitle = (prevCnt || 0) === 0 ? (text.slice(0, 38) + (text.length > 38 ? '...' : '')) : (curSes?.title || 'Рабочий диалог');
  await db.from('xiox_chat_sessions').upsert({ session_id: ses, title: autoTitle, summary: JSON.stringify(stance), updated_at: new Date().toISOString() }, { onConflict: 'session_id' });

  // ЭТАП 4: RAM-Кэш снимка БД
  const { nodes, sheets, dirs, pinned, cacheHit } = await getCachedDbSnapshot(db);
  const { data: recentChat } = await db.from('xiox_chat_history').select('role, message').eq('session_id', ses).order('id', { ascending: false }).limit(14);

  // ЭТАП 1: L1 Компактный Манифест всех 37 листов (~2 КБ вместо 120 КБ)
  const manifestDump = nodes.map(n => {
    const ns = sheets.filter(s => s.node_key === n.node_key).map(s => s.sheet_name + '(' + (s.rows_json?.length || 0) + 'р)').join(', ');
    return '- ' + n.node_key + ' [' + n.rights + ']: ' + (ns || 'пусто');
  }).join('\n');

  // ЭТАП 2 + 3: L2 Умная выборка + L3 Плотная упаковка
  const selfCodeDump = readSelfCode(text + ' ' + canvasContext);
  const targetSheets = selectRelevantSheets(sheets, text + ' ' + canvasContext, Boolean(selfCodeDump) && routerMode === 'DEV');
  const memDump = targetSheets.map(s => '=== [' + s.node_key + '] ' + s.sheet_name + ' ===\n' + packSheetDense(s.rows_json)).join('\n\n').slice(0, 32000);
  const pinnedDump = pinned.map(p => '- [' + p.role_label + ']: ' + p.note_text).join('\n');

  const isCouncil = routerMode === 'COUNCIL' || /совет глав|совет директор|директор|консилиум/i.test(text);
  const sourceBadge = targetSheets.length > 0 ? 'База (' + targetSheets.length + '/' + sheets.length + (cacheHit ? '⚡' : '') + ')' : 'Пульт / Мир';

  const rules = [
    'КОНСТИТУЦИЯ XIOX OS v8.1 (4-ЭТАПНЫЙ КОНВЕЙЕР):',
    '1. ДАННЫЕ XIOX: Цифры и коды бери СТРОГО из ВЫБРАННЫХ ТАБЛИЦ. Если нужный лист виден в МАНИФЕСТЕ, но не подгружен, попроси назвать его имя.',
    '2. КОД ПУЛЬТА: Оборачивай готовые файлы в [[FILE: имя.js]] ... [[/FILE]] или [[CANVAS: Заголовок]] ... [[/CANVAS]].',
    '3. ПРАВКИ БД: Оформляй в [[CANVAS: Заголовок]] ... [[/CANVAS]] командами [[APPEND: УЗЕЛ | ЛИСТ | Знач1 | Знач2]] или [[UPDATE: УЗЕЛ | ЛИСТ | Ключ | Знач1 | Знач2]].',
    '4. НИКОГДА не пиши в начале ответа служебную шапку в квадратных скобках.',
    '\nL1 МАНИФЕСТ УЗЛОВ:\n' + manifestDump, '\nЗОЛОТАЯ ПАМЯТЬ:\n' + (pinnedDump || 'Пусто'),
    '\nДИРЕКТИВЫ:\n' + dirs.map(d => '- [' + d.dir_id + ']: ' + d.rule_text).join('\n'),
    '\nL2/L3 ВЫБРАННЫЕ ТАБЛИЦЫ:\n' + (memDump || '[Не требуются для данного запроса]'), selfCodeDump
  ].join('\n');

  const cleanHistory = (recentChat || []).reverse().map((m, idx, arr) => {
    let b = String(m.message || '').replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '');
    if (idx === arr.length - 1 && canvasContext) b += '\n\n=== CANVAS ===\n' + canvasContext;
    return { role: m.role === 'user' ? 'user' : 'model', parts: [{ text: b }] };
  });

  let finalReply = '', roleLabel = stance.role, usedModel = '', usedTemp = routerMode === 'DEV' ? 0.1 : stance.temp;
  if (isCouncil) {
    roleLabel = '⚖️ Совет Директоров'; usedTemp = 0.25;
    const [rCoo, rRnd, rBrd] = await Promise.all([
      callGemini(['gemini-3-flash-preview', 'gemini-3.8-flash'], 'Ты — COO XIOX (Офаким, 107 катушек, P&L). Отвечай строго по цифрам из базы (3-4 предложения).\n' + rules, cleanHistory, 0.05),
      callGemini(['gemini-3-flash-preview', 'gemini-3.8-flash'], 'Ты — Глава R&D и Системный Архитектор XIOX. Оцени инженерию и Gate 1 (3-4 предложения).\n' + rules, cleanHistory, 0.2),
      callGemini(['gemini-3-flash-preview', 'gemini-3.8-flash'], 'Ты — Глава Бренда BRAND-01 (США). Оцени экономику (3-4 предложения).\n' + rules, cleanHistory, 0.35)
    ]);
    usedModel = rRnd.usedModel || 'gemini-3-flash-preview';
    finalReply = '### ⚖️ Консилиум Совета Директоров XIOX\n\n**🏭 COO (T=0.05):**\n' + (rCoo.text || rCoo.error) + '\n\n**🧬 Глава R&D (T=0.20):**\n' + (rRnd.text || rRnd.error) + '\n\n**🇺🇸 Глава Бренда (T=0.35):**\n' + (rBrd.text || rBrd.error);
  } else {
    if (routerMode === 'DEV') roleLabel = '💻 Блонди · Системный Инженер';
        const pBlock = routerMode === 'DEV'
      ? 'Ты — Блонди, Главный Full-Stack Инженер XIOX OS. Правь ТОЛЬКО реальные файлы из блока РЕАЛЬНЫЙ КОД ПУЛЬТА XIOX OS, сохраняя inline-стили и существующие пропсы. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО использовать Tailwind, framer-motion, lucide-react или react-markdown (их нет в package.json).'
      : stance.persona ? 'Ты — Блонди. Активная стойка: ' + stance.persona + '.' : 'Ты — Блонди, Главный Ассистент и Со-Архитектор XIOX: живая и остроумная в диалоге, железобетонно точная по данным XIOX.';

    const res = await callGemini(['gemini-3-flash-preview', 'gemini-3.8-flash', 'gemini-3.1-flash-lite-preview'], pBlock + '\n' + rules, cleanHistory, usedTemp);
    if (!res.ok) return { ok: false, error: res.error };
    finalReply = res.text; usedModel = res.usedModel;
  }

  finalReply = finalReply.replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '').trim();
  let generatedPin = '', freshCanvas = null;
  const cm = finalReply.match(/\[\[CANVAS:\s*([^\]]+)\]\]([\s\S]*?)(?:\[\[\/CANVAS\]\]|$)/i);
  if (cm) {
    const cTitle = cm.at(1).trim(), cBody = cm.at(2).trim(), cmds = [];
    for (const m of cBody.matchAll(/\[\[DIRECTIVE:\s*([^|]+)\|\s*([^|]+)\|\s*(.+)\]\]/gi)) cmds.push({ type: 'DIRECTIVE', dir_id: m.at(1).trim(), scope: m.at(2).trim(), rule_text: m.at(3).trim() });
    for (const m of cBody.matchAll(/\[\[APPEND:\s*([^|]+)\|\s*([^|]+)\|\s*(.+)\]\]/gi)) cmds.push({ type: 'APPEND', node_key: m.at(1).trim(), sheet_name: m.at(2).trim(), values: m.at(3).split('|').map(v => v.trim()) });
    for (const m of cBody.matchAll(/\[\[UPDATE:\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|\s*(.+)\]\]/gi)) cmds.push({ type: 'UPDATE', node_key: m.at(1).trim(), sheet_name: m.at(2).trim(), match_key: m.at(3).trim(), values: m.at(4).split('|').map(v => v.trim()) });
    if (cmds.length > 0) {
      generatedPin = String(Math.floor(100000 + Math.random() * 900000));
      await db.from('xiox_patches').insert({ patch_id: 'PATCH-' + Date.now(), session_id: ses, target_basket: 'XIOX_VAULT', description: cTitle, payload_json: cmds, pin_code: generatedPin, status: 'PENDING_PIN' });
    }
        const { data: lastV } = await db.from('xiox_canvas_history').select('version_num').eq('session_id', ses).order('version_num', { ascending: false }).limit(1).maybeSingle();
    const fullCanvasBody = cBody + (generatedPin ? '\n\n🔐 ТРЕБУЕТСЯ 6-ЗНАЧНЫЙ PIN OWNER: ' + generatedPin : '');
    await db.from('xiox_canvas_history').insert({ session_id: ses, version_num: (lastV?.version_num || 0) + 1, title: cTitle, body: fullCanvasBody });
    finalReply = finalReply.replace(cm.at(0), '\n📋 **[Передано в окно Canvas' + (generatedPin ? ' · 🔐 PIN: ' + generatedPin : '') + ' →]**').trim();
    freshCanvas = { title: cTitle, body: fullCanvasBody, pin: generatedPin };
  }

  await db.from('xiox_chat_history').insert({ session_id: ses, role: 'model', model: usedModel, message: '[' + roleLabel + ' · ' + usedModel + ' · T=' + usedTemp + ' · ' + sourceBadge + ']\n' + finalReply });
  return { ok: true, reply: finalReply, canvas: freshCanvas, meta: { roleLabel, usedModel, usedTemp, sourceBadge, generatedPin } };
}
