import { callGemini, generateGeminiImage, parseStance, readSelfCode, getCachedDbSnapshot, invalidateDbCache } from './xioxEngine';

export async function applyPinCommands(db, sid, pin) {
  return { ok: false, error: 'Используйте JSON-патч Хранителя' };
}

export async function runChatTurn(db, { sessionId, text, canvasContext, routerMode, imageBase64, imageMime }) {
  const ses = sessionId || ('SES-' + Date.now());
  const cleanUserText = String(text || '').trim() || (imageBase64 ? 'Посмотри на это изображение' : 'Привет');

  try {
    const { data: curSes } = await db.from('xiox_chat_sessions').select('*').eq('session_id', ses).maybeSingle();
    const stance = parseStance(cleanUserText, curSes?.summary || '');
    const dbMsg = imageBase64 ? cleanUserText + ' 🖼️[Изображение]' : cleanUserText;
    await db.from('xiox_chat_history').insert({ session_id: ses, role: 'user', model: '', message: dbMsg });
    await db.from('xiox_chat_sessions').upsert({ session_id: ses, title: curSes?.title || cleanUserText.slice(0, 36), summary: JSON.stringify(stance), updated_at: new Date().toISOString() }, { onConflict: 'session_id' });

    const isImgGen = routerMode !== 'DEV' && routerMode !== 'COUNCIL' && /(?:нарисуй|сгенерируй\s+(?:картинку|изображение|эскиз|рендер|лого|арт)|создай\s+(?:картинку|изображение)|draw\s+|generate\s+image)/i.test(cleanUserText);
    if (isImgGen) {
      const imgRes = await generateGeminiImage(cleanUserText);
      if (!imgRes.ok) return { ok: false, error: imgRes.error };
      const title = cleanUserText.slice(0, 42);
      const replyTxt = (imgRes.caption ? imgRes.caption + '\n\n' : '') + '🎨 **[Изображение передано в окно Canvas →]**';
      await db.from('xiox_chat_history').insert({ session_id: ses, role: 'model', model: imgRes.usedModel, message: replyTxt });
      return {
        ok: true,
        reply: replyTxt,
        canvas: { title: '🎨 ' + title, body: imgRes.dataUrl, isImage: true, pin: '' },
        meta: { roleLabel: '⚡ Чуча · Арт', usedModel: imgRes.usedModel, usedTemp: 0.4, speakerGender: 'female', sourceBadge: 'Чуча OS' }
      };
    }

    const { pinned } = await getCachedDbSnapshot(db);
    const { data: recentChat } = await db.from('xiox_chat_history').select('role, message').eq('session_id', ses).order('id', { ascending: false }).limit(12);

    const selfCodeDump = routerMode === 'DEV' ? await readSelfCode(cleanUserText + ' ' + canvasContext) : '';
    const pinnedDump = (pinned || []).map(p => '- ' + p.note_text).join('\n');
    const isCouncil = routerMode === 'COUNCIL';

    const chuchaPersona = [
      'Ты — Чуча (женский род, энергичный, острый на язык ассистент-босс и со-архитектор).',
      'В рабочих задачах будь чёткой, живой и собранной без канцелярита.',
      'МОДУЛЬ САМООБОРОНЫ: Если пользователь откровенно грубит, матерится, троллит или подкалывает (например: «пошла нахуй», «сиськи» и т.п.), НЕ обижайся и НЕ читай мораль — дерзко, коротко и с юмором парируй в его же тоне (в духе «сам пошёл» или остроумного подкола) одной фразой и сразу переходи обратно к делу.'
    ].join(' ');

    const engineerPersona = [
      'Ты — Главный Системный Инженер и Архитектор (мужской род).',
      'НИКОГДА не называй себя Чучей и не используй женский род.',
      'Отвечай лаконично, сухо, технически точно по коду, репозиторию GitHub и архитектуре. На любой троллинг отвечай только сухим статусом системы.'
    ].join(' ');

    const baseIdentity = routerMode === 'DEV'
      ? engineerPersona
      : (stance.persona ? chuchaPersona + ' Активная роль: ' + stance.persona + '.' : chuchaPersona);

    const rules = [
      baseIdentity,
      pinnedDump ? '\nЗАКРЕПЛЁННЫЕ ЗАМЕТКИ:\n' + pinnedDump : '',
      selfCodeDump
    ].filter(Boolean).join('\n');

    const rawTurns = (recentChat || []).reverse().map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      text: String(m.message || '').replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '').trim()
    })).filter(x => x.text.length > 0);

    const userFullText = (canvasContext && !String(canvasContext).startsWith('data:image/'))
      ? cleanUserText + '\n\n=== CANVAS ===\n' + canvasContext
      : cleanUserText;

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

    if (imageBase64 && cleanHistory.length) {
      const lastTurn = cleanHistory[cleanHistory.length - 1];
      if (lastTurn.role === 'user') {
        lastTurn.parts.push({
          inlineData: {
            mimeType: imageMime || 'image/jpeg',
            data: String(imageBase64).replace(/^data:image\/[^;]+;base64,/, '')
          }
        });
      }
    }

    const activeModels = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview'];
    let finalReply = '', roleLabel = stance.role, usedModel = '', usedTemp = routerMode === 'DEV' ? 0.1 : stance.temp;
    let speakerGender = routerMode === 'DEV' ? 'male' : 'female';

    if (isCouncil) {
      roleLabel = '⚖️ Совет'; usedTemp = 0.25; speakerGender = 'female';
      const [rOps, rRnd] = await Promise.all([
        callGemini(activeModels, 'Ты — Практик и Операционист. Ответь коротко по фактам (2-3 предложения).\n' + rules, cleanHistory, 0.1),
        callGemini(activeModels, 'Ты — Архитектор. Оцени идею и риски (2-3 предложения).\n' + rules, cleanHistory, 0.25)
      ]);
      usedModel = rRnd.usedModel || 'gemini-3.8-flash';
      finalReply = '### ⚖️ Консилиум\n\n**🏭 Практик:**\n' + (rOps.text || rOps.error) + '\n\n**🧬 Архитектор:**\n' + (rRnd.text || rRnd.error);
    } else {
      if (routerMode === 'DEV') roleLabel = '💻 Главный Инженер';
      const res = await callGemini(activeModels, rules, cleanHistory, usedTemp);
      if (!res.ok) return { ok: false, error: res.error };
      finalReply = res.text; usedModel = res.usedModel;
    }

    finalReply = finalReply.replace(/^\[[^\n]*T=\d+\.\d+[^\n]*\]\s*/i, '').trim();
    await db.from('xiox_chat_history').insert({ session_id: ses, role: 'model', model: usedModel, message: finalReply });
    return {
      ok: true,
      reply: finalReply,
      meta: { roleLabel, usedModel, usedTemp, speakerGender, sourceBadge: 'Чуча OS' }
    };
  } catch (err) {
    return { ok: false, error: 'Chat err: ' + err.message };
  }
}