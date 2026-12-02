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

export async function runChatTurn(db, { sessionId, text, canvasContext, routerMode }) {
  const ses = sessionId || ('SES-' + Date.now());
  const cleanUserText = String(text || '').trim() || 'Привет';

  try {
    const { data: curSes } = await db.from('xiox_chat_sessions').select('*').eq('session_id', ses).maybeSingle();
    const stance = parseStance(cleanUserText, curSes?.summary || '');
    const { count: prevCnt } = await db.from('xiox_chat_history').select('*', { count: 'exact', head: true }).eq('session_id', ses);

    await db.from('xiox_chat_history').insert({ session_id: ses, role: 'user', model: '', message: canvasContext ? cleanUserText + '\n\n📎 [Прикреплён документ из Canvas]' : cleanUserText });
    const autoTitle = (prevCnt || 0) === 0 ? (cleanUserText.slice(0, 38) + (cleanUserText.length > 38 ? '...' : '')) : (curSes?.title || 'Чуча OS · Диалог');
    await db.from('xiox_chat_sessions').upsert({ session_id: ses, title: autoTitle, summary: JSON.stringify(stance), updated_at: new Date().toISOString() }, { onConflict: 'session_id' });

    const { dirs, pinned } = await getCachedDbSnapshot(db);
    const { data: recentChat } = await db.from('xiox_chat_history').select('role, message').eq('session_id', ses).order('id', { ascending: false }).limit(14);

    const selfCodeDump = readSelfCode(cleanUserText + ' ' + canvasContext);
    const pinnedDump = (pinned || []).map(p => '- [' + p.role_label + ']: ' + p.note_text).join('\n');
    const isCouncil = routerMode === 'COUNCIL' || /совет|консилиум/i.test(cleanUserText);
    const sourceBadge = 'Чуча OS';

    const rules = [
      'ПРАВИЛА ЧУЧА OS:',
      '1. Ты — Чуча (женский род, уверенный и живой характер главного ассистента-босса и инженера). Отвечай по делу, без канцелярита и без обрыва мыслей.',
      '2. КОД: Оборачивай готовые файлы в [[FILE: имя.js]] ... [[/FILE]] или [[CANVAS: Заголовок]] ... [[/CANVAS]].',
      '3. НИКОГДА не пиши в начале ответа служебную шапку в квадратных скобках.',
      '\nЗОЛОТАЯ ПАМЯТЬ:\n' + (pinnedDump || 'Пусто'),
      '\nДИРЕКТИВЫ:\n' + (dirs || []).map(d => '- [' + d.dir_id + ']: ' + d.rule_text).join('\n'),
      selfCodeDump
    ].join('\n');

    const rawTurns = (recentChat || []).reverse().map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      text: String(m.message || '').replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '').trim()
    })).filter(x => x.text.length > 0);

    const userFullText = canvasContext ? cleanUserText + '\n\n=== CANVAS ===\n' + canvasContext : cleanUserText;
    if (!rawTurns.length || rawTurns[rawTurns.length - 1].role !== 'user') {
      rawTurns.push({ role: 'user', text: userFullText });
    } else {
      rawTurns[rawTurns.length - 1].text = userFullText;
    }

    const cleanHistory = [];
    for (const turn of rawTurns) {
      if (!cleanHistory.length && turn.role !== 'user') continue;
      if (cleanHistory.length && cleanHistory[cleanHistory.length - 1].role === turn.role) {
        cleanHistory[cleanHistory.length - 1].parts[0].text += '\n\n' + turn.text;
      } else {
        cleanHistory.push({ role: turn.role, parts: [{ text: turn.text }] });
      }
    }

    const activeModels = ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
    let finalReply = '', roleLabel = stance.role, usedModel = '', usedTemp = routerMode === 'DEV' ? 0.1 : stance.temp;

    if (isCouncil) {
      roleLabel = '⚖️ Совет Директоров'; usedTemp = 0.25;
      const [rOps, rRnd, rBiz] = await Promise.all([
        callGemini(activeModels, 'Ты — Операционный директор. Отвечай строго по фактам (3-4 предложения).\n' + rules, cleanHistory, 0.05),
        callGemini(activeModels, 'Ты — Главный Инженер. Оцени архитектуру и риски (3-4 предложения).\n' + rules, cleanHistory, 0.2),
        callGemini(activeModels, 'Ты — Стратег и Финансист. Оцени выгоду (3-4 предложения).\n' + rules, cleanHistory, 0.35)
      ]);
      usedModel = rRnd.usedModel || 'gemini-3.8-flash';
      finalReply = '### ⚖️ Консилиум Чуча OS\n\n**🏭 Операционный блок:**\n' + (rOps.text || rOps.error) + '\n\n**🧬 Инженерный блок:**\n' + (rRnd.text || rRnd.error) + '\n\n**💼 Стратегия:**\n' + (rBiz.text || rBiz.error);
    } else {
      if (routerMode === 'DEV') roleLabel = '💻 Чуча · Системный Инженер';
      const pBlock = routerMode === 'DEV'
        ? 'Ты — Чуча, Главный Full-Stack Инженер. Правь ТОЛЬКО реальные файлы из блока РЕАЛЬНЫЙ КОД, сохраняя inline-стили. ЗАПРЕЩЕНО использовать Tailwind, framer-motion, lucide-react.'
        : stance.persona ? 'Ты — Чуча (женский род). Активная стойка: ' + stance.persona + '.' : 'Ты — Чуча (женский род), Главный Ассистент и Со-Архитектор: живая, остроумная в диалоге и железобетонно точная в делах.';

      const res = await callGemini(activeModels, pBlock + '\n' + rules, cleanHistory, usedTemp);
      if (!res.ok) return { ok: false, error: res.error };
      finalReply = res.text; usedModel = res.usedModel;
    }

    finalReply = finalReply.replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '').trim();
    let freshCanvas = null;
    const cm = finalReply.match(/\[\[CANVAS:\s*([^\]]+)\]\]([\s\S]*?)(?:\[\[\/CANVAS\]\]|$)/i);
    if (cm) {
      const cTitle = cm.at(1).trim(), cBody = cm.at(2).trim();
      finalReply = finalReply.replace(cm.at(0), '\n📋 **[Передано в окно Canvas →]**').trim();
      freshCanvas = { title: cTitle, body: cBody, pin: '' };
    }

    await db.from('xiox_chat_history').insert({ session_id: ses, role: 'model', model: usedModel, message: '[' + roleLabel + ' · ' + usedModel + ' · T=' + usedTemp + ' · ' + sourceBadge + ']\n' + finalReply });
    return { ok: true, reply: finalReply, canvas: freshCanvas, meta: { roleLabel, usedModel, usedTemp, sourceBadge } };
  } catch (err) {
    return { ok: false, error: 'Chat err: ' + err.message };
  }
}