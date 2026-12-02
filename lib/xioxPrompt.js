import { callGemini, parseStance, readSelfCode, getCachedDbSnapshot, invalidateDbCache } from './xioxEngine';

export async function applyPinCommands(db, sid, pin) {
  return { ok: false, error: 'Используйте JSON-патч Хранителя' };
}

export async function runChatTurn(db, { sessionId, text, canvasContext, routerMode }) {
  const ses = sessionId || ('SES-' + Date.now());
  const cleanUserText = String(text || '').trim() || 'Привет';

  try {
    const { data: curSes } = await db.from('xiox_chat_sessions').select('*').eq('session_id', ses).maybeSingle();
    const stance = parseStance(cleanUserText, curSes?.summary || '');
    await db.from('xiox_chat_history').insert({ session_id: ses, role: 'user', model: '', message: cleanUserText });
    await db.from('xiox_chat_sessions').upsert({ session_id: ses, title: curSes?.title || cleanUserText.slice(0, 36), summary: JSON.stringify(stance), updated_at: new Date().toISOString() }, { onConflict: 'session_id' });

    const { pinned } = await getCachedDbSnapshot(db);
    const { data: recentChat } = await db.from('xiox_chat_history').select('role, message').eq('session_id', ses).order('id', { ascending: false }).limit(12);

    const isDev = routerMode === 'DEV';
    const isCouncil = routerMode === 'COUNCIL';
    const selfCodeDump = isDev ? readSelfCode(cleanUserText + ' ' + canvasContext) : '';
    const pinnedDump = (pinned || []).map(p => '- ' + p.note_text).join('\n');

    const baseIdentity = isDev
      ? 'Ты — Главный Системный Инженер (мужской род, строго НЕ Чуча и никогда не представляйся Чучей). Отвечай как опытный Full-Stack архитектор: лаконично, технически точно, без лирики.'
      : stance.persona
        ? 'Ты — Чуча (женский род). Активная роль: ' + stance.persona + '.'
        : 'Ты — Чуча (женский род, энергичный и умный ассистент-босс). Отвечай живо, чётко и по делу, без канцелярита.';

    const rules = [
      baseIdentity,
      pinnedDump ? '\nЗАКРЕПЛЁННЫЕ ЗАМЕТКИ:\n' + pinnedDump : '',
      selfCodeDump
    ].filter(Boolean).join('\n');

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

    const activeModels = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview'];
    let finalReply = '', roleLabel = stance.role, usedModel = '', usedTemp = isDev ? 0.1 : stance.temp;
    let speakerGender = isDev ? 'male' : 'female';

    if (isCouncil) {
      roleLabel = '⚖️ Совет'; usedTemp = 0.25; speakerGender = 'female';
      const [rOps, rRnd] = await Promise.all([
        callGemini(activeModels, 'Ты — Практик и Операционист. Ответь коротко по фактам (2-3 предложения).\n' + rules, cleanHistory, 0.1),
        callGemini(activeModels, 'Ты — Главный Инженер (мужской род). Оцени идею и риски (2-3 предложения).\n' + rules, cleanHistory, 0.25)
      ]);
      usedModel = rRnd.usedModel || 'gemini-3.8-flash';
      finalReply = '### ⚖️ Консилиум\n\n**🏭 Практик:**\n' + (rOps.text || rOps.error) + '\n\n**🧬 Инженер:**\n' + (rRnd.text || rRnd.error);
    } else {
      if (isDev) roleLabel = '💻 Главный Инженер';
      const res = await callGemini(activeModels, rules, cleanHistory, usedTemp);
      if (!res.ok) return { ok: false, error: res.error };
      finalReply = res.text; usedModel = res.usedModel;
    }

    finalReply = finalReply.replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '').trim();
    await db.from('xiox_chat_history').insert({ session_id: ses, role: 'model', model: usedModel, message: finalReply });
    return { ok: true, reply: finalReply, meta: { roleLabel, usedModel, usedTemp, speakerGender, sourceBadge: 'Чуча OS' } };
  } catch (err) {
    return { ok: false, error: 'Chat err: ' + err.message };
  }
}
