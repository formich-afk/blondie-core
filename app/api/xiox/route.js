import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';

function getDb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
}

function packResp(obj, status = 200) {
  return NextResponse.json(obj, { status });
}

function checkAuth(req) {
  const expected = process.env.OWNER_PASSWORD || '';
  if (!expected) return true;
  const u = new URL(req.url);
  return (req.headers.get('x-xiox-pass') || u.searchParams.get('pass') || '') === expected;
}

function makeGeminiUrl(modelName, apiKey) {
  const proto = ['ht', 'tps', '://'].join('');
  const domain = ['generative', 'language', '.', 'google', 'apis', '.', 'com'].join('');
  return proto + domain + ['/v1beta', '/models/', modelName, ':generateContent?key=', apiKey].join('');
}

async function callGeminiWithFallback(chain, sysPrompt, contents, temp) {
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

function detectRoute(text, forcedMode) {
  const t = String(text || '').toLowerCase();
  if (forcedMode && forcedMode !== 'AUTO') return forcedMode;
  if (/совет глав|спор глав|консилиум|дебаты/i.test(t)) return 'COUNCIL';
  if (/архитектур|r&d|rnd|split-toe|нить|лаб|тест|pfas|трибометр|пульт|оркестратор|патч/i.test(t)) return 'RND_ARCH';
  if (/бренд|brand-01|маркетинг|упаковк|сша|клиент|продаж|цена|позиционир/i.test(t)) return 'BRAND';
  if (/баз|остат|склад|stock|lot|парти|офаким|катуш|p&l|пошлин|логист|таблиц|директив|wrk|в_работу/i.test(t)) return 'COO_DB';
  return 'BLONDIE_LIVE';
}

export async function GET(req) {
  if (!checkAuth(req)) return packResp({ ok: false, error: 'UNAUTHORIZED' }, 401);
  try {
    const db = getDb();
    const u = new URL(req.url);
    const mode = u.searchParams.get('mode') || '';
    const sessionId = req.headers.get('x-xiox-session') || u.searchParams.get('sessionId') || 'SES-MAIN';

    if (mode === 'xray') {
      const { data: nodes } = await db.from('xiox_nodes').select('*').order('node_key');
      const { data: sheets } = await db.from('xiox_sheets').select('node_key, sheet_name, updated_at');
      const { data: dirs } = await db.from('xiox_directives').select('*');
      const { data: patches } = await db.from('xiox_patches').select('patch_id, target_basket, status, created_at').order('created_at', { ascending: false }).limit(20);
      return packResp({
        ok: true,
        xray_time: new Date().toISOString(),
        env_check: {
          SUPABASE_URL: Boolean(process.env.SUPABASE_URL),
          SUPABASE_SECRET_KEY: Boolean(process.env.SUPABASE_SECRET_KEY),
          GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
          OWNER_PASSWORD: Boolean(process.env.OWNER_PASSWORD),
          GITHUB_TOKEN_ORCHESTRATOR: Boolean(process.env.GITHUB_TOKEN_ORCHESTRATOR || process.env.GITHUB_TOKEN),
          VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA || 'local'
        },
        nodes: nodes || [],
        sheets_index: sheets || [],
        directives: dirs || [],
        recent_patches: patches || []
      });
    }

    await db.from('xiox_chat_sessions').upsert({ session_id: 'SES-MAIN', title: 'Главная ветка (Core)' }, { onConflict: 'session_id', ignoreDuplicates: true });
    const { data: dbSessions } = await db.from('xiox_chat_sessions').select('*').order('updated_at', { ascending: false });
    const { data: histIds } = await db.from('xiox_chat_history').select('session_id, created_at').order('id', { ascending: false });
    const sesMap = new Map((dbSessions || []).map(s => [s.session_id, { ...s, msg_count: 0 }]));
    if (!sesMap.has('SES-MAIN')) sesMap.set('SES-MAIN', { session_id: 'SES-MAIN', title: 'Главная ветка (Core)', updated_at: new Date().toISOString(), msg_count: 0 });
    for (const h of (histIds || [])) {
      if (!h.session_id) continue;
      if (!sesMap.has(h.session_id)) {
        sesMap.set(h.session_id, { session_id: h.session_id, title: 'Ветка ' + h.session_id.replace('SES-', ''), updated_at: h.created_at, msg_count: 0 });
      }
      sesMap.get(h.session_id).msg_count += 1;
    }
    const sessions = Array.from(sesMap.values());

    const { data: nodes } = await db.from('xiox_nodes').select('*').order('node_key');
    const { data: sheets } = await db.from('xiox_sheets').select('node_key, sheet_name, rows_json, updated_at');
    const { data: dirs } = await db.from('xiox_directives').select('*').eq('status', 'ACTIVE');
    const { data: msgs } = await db.from('xiox_chat_history').select('*').eq('session_id', sessionId).order('id', { ascending: true }).limit(100);
    const { data: canvases } = await db.from('xiox_canvas_history').select('*').eq('session_id', sessionId).order('version_num', { ascending: false }).limit(25);
    const { data: pinned } = await db.from('xiox_pinned_memory').select('*').order('id', { ascending: false }).limit(50);

    return packResp({
      ok: true,
      sessions,
      nodes: nodes || [],
      sheets: sheets || [],
      directives: dirs || [],
      messages: msgs || [],
      canvases: canvases || [],
      pinnedMemory: pinned || []
    });
  } catch (e) {
    return packResp({ ok: false, error: e.message }, 500);
  }
}
export async function POST(req) {
  if (!checkAuth(req)) return packResp({ ok: false, error: 'UNAUTHORIZED' }, 401);
  try {
    const db = getDb();
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      if (!file) return packResp({ ok: false, error: 'Файл не выбран' }, 400);
      const fname = String(file.name || '').toUpperCase();
      let defaultNode = 'STUDIO-00';
      if (fname.includes('CORE-00') || fname.includes('CANON')) defaultNode = 'CORE-00';
      else if (fname.includes('REACTOR-01') || fname.includes('OFAQIM')) defaultNode = 'REACTOR-01';
      else if (fname.includes('REACTOR-02') || fname.includes('PACKAGING')) defaultNode = 'REACTOR-02-US';
      else if (fname.includes('BRAND-01') || fname.includes('TRADE')) defaultNode = 'BRAND-01';

      const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' });
      let imported = 0;
      for (const sName of wb.SheetNames) {
        if (sName === '_SYS_CACHE' || sName === 'SYSTEM_CODE' || sName === 'CHAT_HISTORY') continue;
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sName], { header: 1, defval: '' });
        let nodeKey = defaultNode, pureName = sName;
        const m = sName.match(/^\[([^\]]+)\]\s*(.+)$/);
        if (m) { nodeKey = m.at(1).trim(); pureName = m.at(2).trim(); }
        await db.from('xiox_sheets').upsert({ node_key: nodeKey, sheet_name: pureName, rows_json: rows, updated_at: new Date().toISOString() }, { onConflict: 'node_key,sheet_name' });
        imported++;
      }
      return packResp({ ok: true, imported, node: defaultNode });
    }

    const body = await req.json();
    const { action } = body;

    if (action === 'TRANSCRIBE_AUDIO') {
      const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
      const audioBase64 = String(body.audioBase64 || '');
      const mimeType = String(body.mimeType || 'audio/webm');
      if (!audioBase64) return packResp({ ok: false, error: 'Пустое аудио' });
      const res = await fetch(makeGeminiUrl('gemini-2.5-flash', apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: 'Дословно расшифруй голосовое сообщение на русском или английском языке (сохраняя термины XIOX, Ofakim, COVERT, PRISM-PACK, Gate 1, P&L, BOM, IQC). Верни ТОЛЬКО распознанный текст без кавычек и комментариев.' },
              { inlineData: { mimeType, data: audioBase64 } }
            ]
          }],
          generationConfig: { temperature: 0.0 }
        })
      });
      const j = await res.json();
      if (!res.ok) return packResp({ ok: false, error: j.error?.message || 'Ошибка распознавания аудио' });
      const transcript = (j.candidates || []).at(0)?.content?.parts?.map(p => p.text || '').join('').trim() || '';
      return packResp({ ok: true, transcript });
    }

    if (action === 'PIN_MEMORY') {
      await db.from('xiox_pinned_memory').insert({
        source_session: body.sessionId || 'SES-MAIN',
        role_label: body.roleLabel || 'OWNER',
        note_text: String(body.text || '').trim()
      });
      return packResp({ ok: true });
    }

    if (action === 'UNPIN_MEMORY') {
      await db.from('xiox_pinned_memory').delete().eq('id', body.id);
      return packResp({ ok: true });
    }

    if (action === 'SESSION_CREATE') {
      const sid = 'SES-' + Date.now();
      const title = String(body.title || 'Новая ветка').trim();
      await db.from('xiox_chat_sessions').insert({ session_id: sid, title, summary: '' });
      return packResp({ ok: true, session_id: sid, title });
    }

    if (action === 'SESSION_RENAME') {
      await db.from('xiox_chat_sessions').update({ title: String(body.title || '').trim(), updated_at: new Date().toISOString() }).eq('session_id', body.sessionId);
      return packResp({ ok: true });
    }

    if (action === 'SESSION_DELETE') {
      const sid = body.sessionId;
      if (sid && sid !== 'SES-MAIN') {
        await db.from('xiox_chat_sessions').delete().eq('session_id', sid);
        await db.from('xiox_chat_history').delete().eq('session_id', sid);
      }
      return packResp({ ok: true });
    }

    if (action === 'APPLY_PIN_PATCH') {
      const pin = String(body.pin || '').trim();
      const sid = body.sessionId || 'SES-MAIN';
      if (!/^\d{6}$/.test(pin)) return packResp({ ok: false, error: 'Требуется ровно 6 цифр PIN-кода' });

      const { data: patch } = await db.from('xiox_patches').select('*').eq('session_id', sid).eq('pin_code', pin).eq('status', 'PENDING_PIN').maybeSingle();
      if (!patch) return packResp({ ok: false, error: 'Неверный 6-значный PIN или патч уже применён' });

      const { data: validNodes } = await db.from('xiox_nodes').select('node_key, rights');
      const nodeMap = new Map((validNodes || []).map(n => [n.node_key, n.rights]));

      const commands = Array.isArray(patch.payload_json) ? patch.payload_json : [];
      const report = [];

      for (const cmd of commands) {
        if (cmd.type === 'DIRECTIVE') {
          const { data: prevDirs } = await db.from('xiox_directives').select('*');
          await db.from('xiox_core_snapshots').insert({ patch_id: patch.patch_id, basket_name: 'XIOX_VAULT', target_key: 'xiox_directives', snapshot_json: prevDirs || [] });
          await db.from('xiox_directives').upsert({ dir_id: cmd.dir_id, scope: cmd.scope, rule_text: cmd.rule_text, status: 'ACTIVE' });
          report.push('✅ Директива ' + cmd.dir_id + ' активирована');
        } else if (cmd.type === 'APPEND' || cmd.type === 'UPDATE') {
          const nk = String(cmd.node_key || '').toUpperCase();
          const sn = String(cmd.sheet_name || '').trim();
          if (!nodeMap.has(nk)) {
            report.push('⛔ Узел ' + nk + ' не существует (доступны: ' + Array.from(nodeMap.keys()).join(', ') + ')');
            continue;
          }
          if (nodeMap.get(nk) === 'READ_ONLY') {
            report.push('⛔ Узел ' + nk + ' защищён от записи (READ_ONLY)');
            continue;
          }
          const { data: ex } = await db.from('xiox_sheets').select('rows_json').eq('node_key', nk).eq('sheet_name', sn).maybeSingle();
          await db.from('xiox_core_snapshots').insert({ patch_id: patch.patch_id, basket_name: 'XIOX_VAULT', target_key: nk + '::' + sn, snapshot_json: ex?.rows_json || [] });
          let nextRows = ex ? [...ex.rows_json] : [];
          if (cmd.type === 'UPDATE' && nextRows.length > 0) {
            const matchKey = String(cmd.match_key || '').toLowerCase();
            const idx = nextRows.findIndex(r => r.some(c => String(c).toLowerCase().includes(matchKey)));
            if (idx >= 0) {
              nextRows[idx] = cmd.values;
              report.push('✅ Обновлена строка в [' + nk + '] ' + sn);
            } else {
              nextRows.push(cmd.values);
              report.push('✅ Строка не найдена по ключу, добавлена как новая в [' + nk + '] ' + sn);
            }
          } else {
            nextRows.push(cmd.values);
            report.push((ex ? '✅ Добавлена строка в [' : '✅ Создан новый лист [') + nk + '] ' + sn);
          }
          await db.from('xiox_sheets').upsert({ node_key: nk, sheet_name: sn, rows_json: nextRows, updated_at: new Date().toISOString() }, { onConflict: 'node_key,sheet_name' });
        } else if (cmd.type === 'ORCHESTRATOR_UI') {
          const filePath = String(cmd.file_path || '');
          if (!filePath.startsWith('components/orchestrator/')) {
            report.push('⛔ ЗАБЛОКИРОВАНО: запись только в components/orchestrator/*');
            continue;
          }
          const ghToken = process.env.GITHUB_TOKEN_ORCHESTRATOR || process.env.GITHUB_TOKEN || '';
          if (!ghToken) { report.push('⚠️ GITHUB_TOKEN_ORCHESTRATOR не задан в Vercel'); continue; }
          const ghApi = ['ht', 'tps', '://api.', 'github', '.com/repos/formich-afk/blondie-core/contents/', filePath].join('');
          const curRes = await fetch(ghApi, { headers: { Authorization: 'Bearer ' + ghToken, Accept: 'application/vnd.github+json' } });
          const curJson = curRes.ok ? await curRes.json() : null;
          if (curJson?.content) {
            await db.from('xiox_core_snapshots').insert({ patch_id: patch.patch_id, basket_name: 'ORCHESTRATOR_DECK', target_key: filePath, snapshot_json: { sha: curJson.sha, content: curJson.content } });
          }
          const putRes = await fetch(ghApi, {
            method: 'PUT',
            headers: { Authorization: 'Bearer ' + ghToken, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: 'OWNER PIN-approved patch: ' + patch.patch_id,
              content: Buffer.from(String(cmd.code || ''), 'utf8').toString('base64'),
              sha: curJson?.sha || undefined
            })
          });
          report.push(putRes.ok ? '✅ Модуль Оркестратора ' + filePath + ' задеплоен' : '❌ Ошибка GitHub: ' + putRes.status);
        }
      }

      await db.from('xiox_patches').update({ status: 'APPLIED', applied_at: new Date().toISOString() }).eq('patch_id', patch.patch_id);
      return packResp({ ok: true, report: report.join('\n') || 'Патч выполнен' });
    }

    const ses = body.sessionId || 'SES-MAIN';
    const text = String(body.text || '').trim();
    const forcedMode = body.routerMode || 'AUTO';
    const { count: prevMsgCount } = await db.from('xiox_chat_history').select('*', { count: 'exact', head: true }).eq('session_id', ses);
    await db.from('xiox_chat_history').insert({ session_id: ses, role: 'user', model: '', message: text });
    if ((prevMsgCount || 0) === 0 && ses !== 'SES-MAIN') {
      const autoTitle = text.slice(0, 38) + (text.length > 38 ? '...' : '');
      await db.from('xiox_chat_sessions').upsert({ session_id: ses, title: autoTitle, updated_at: new Date().toISOString() }, { onConflict: 'session_id' });
    } else {
      await db.from('xiox_chat_sessions').update({ updated_at: new Date().toISOString() }).eq('session_id', ses);
    }

    const { data: dirs } = await db.from('xiox_directives').select('*').eq('status', 'ACTIVE');
    const { data: nodes } = await db.from('xiox_nodes').select('node_key, title, rights');
    const { data: sheets } = await db.from('xiox_sheets').select('node_key, sheet_name, rows_json');
    const { data: pinned } = await db.from('xiox_pinned_memory').select('*').order('id', { ascending: false }).limit(40);
    const { data: recentChat } = await db.from('xiox_chat_history').select('role, message').eq('session_id', ses).order('id', { ascending: false }).limit(16);

    const catalogDump = (nodes || []).map(n => {
      const list = (sheets || []).filter(s => s.node_key === n.node_key).map(s => s.sheet_name);
      return '- Узел ' + n.node_key + ' (' + n.title + ', права: ' + n.rights + '): ' + (list.length ? list.join(' | ') : '[пока без листов]');
    }).join('\n');

    const pinnedDump = (pinned || []).map(p => '- [' + p.role_label + ']: ' + p.note_text).join('\n');
    const graveyardSheets = (sheets || []).filter(s => /кладбищ|graveyard/i.test(s.sheet_name));
    const graveyardDump = graveyardSheets.map(s => '[' + s.node_key + '] ' + s.sheet_name + ':\n' + (s.rows_json || []).map(r => r.join(' | ')).join('\n')).join('\n');
    const memDump = (sheets || []).map(s => '=== [' + s.node_key + '] ' + s.sheet_name + ' ===\n' + (s.rows_json || []).slice(0, 70).map((r, i) => 'R' + (i + 1) + ': ' + r.join(' | ')).join('\n')).join('\n\n').slice(0, 115000);

    let archiveBlock = '';
    let sourceBadge = 'База XIOX';
    if (/проверь историю чатов/i.test(text)) {
      sourceBadge = 'Архив чатов';
      const { data: oldMsgs } = await db.from('xiox_chat_history').select('session_id, role, message').neq('session_id', ses).order('id', { ascending: false }).limit(50);
      archiveBlock = '\n=== АРХИВ ДРУГИХ ВЕТОК ===\n' + (oldMsgs || []).reverse().map(m => '[' + m.session_id + '] ' + m.role + ': ' + m.message).join('\n');
    }

    const route = detectRoute(text, forcedMode);
    if (route === 'BLONDIE_LIVE' && !archiveBlock) sourceBadge = 'Внешний мир';

    const commonRules = [
      'КОНСТИТУЦИЯ XIOX OS v7.3:',
      '1. Для записи или обновления таблиц используй ТОЛЬКО существующие узлы из КАТАЛОГА УЗЛОВ ниже (запрещено придумывать несуществующие узлы). Внутри существующего READ_WRITE узла ты можешь как писать в существующий лист, так и создавать новый лист, если нужного ещё нет.',
      '2. Оформляй изменения в [[CANVAS: Заголовок]] ... [[/CANVAS]] с командами:',
      '   - Добавить строку или создать новый лист: [[APPEND: УЗЕЛ | ИМЯ_ЛИСТА | Знач1 | Знач2]]',
      '   - Обновить существующую строку по ключевому слову: [[UPDATE: УЗЕЛ | ИМЯ_ЛИСТА | КлючПоиска | НовоеЗнач1 | НовоеЗнач2]]',
      '   - Новая директива: [[DIRECTIVE: DIR-XXX | SCOPE | Текст правила]]',
      '   - Модуль UI (только по прямому запросу на код интерфейса!): [[ORCHESTRATOR_UI: components/orchestrator/Имя.js]] ...код... [[/ORCHESTRATOR_UI]]',
      '3. ВСЕГДА учитывай ЗОЛОТУЮ ПАМЯТЬ (закреплённые пометки Основателя) и КЛАДБИЩЕ ИДЕЙ.',
      '4. НИКОГДА не пиши в начале ответа служебную строку в квадратных скобках [Роль · модель · T=...], её добавляет сервер.',
      '\nКАТАЛОГ УЗЛОВ И ТЕКУЩИХ ЛИСТОВ В REAL-TIME:\n' + catalogDump,
      '\nЗОЛОТАЯ ПАМЯТЬ (ПОСТОЯННЫЕ ПОМЕТКИ OWNER):\n' + (pinnedDump || 'Пока нет закреплённых пометок'),
      '\nАКТИВНЫЕ ДИРЕКТИВЫ:\n' + (dirs || []).map(d => '- [' + d.dir_id + '] (' + d.scope + '): ' + d.rule_text).join('\n'),
      '\nКЛАДБИЩЕ ИДЕЙ:\n' + (graveyardDump || 'Записей пока нет'),
      '\nПАМЯТЬ БАЗ XIOX (POSTGRES):\n' + memDump,
      archiveBlock
    ].join('\n');

    const historyContents = (recentChat || []).reverse().map(m => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.message }]
    }));

    let finalReply = '';
    let roleLabel = '';
    let usedModel = '';
    let usedTemp = 0.2;

    if (route === 'COUNCIL') {
      roleLabel = '⚖️ Совет Глав (COO + R&D + Бренд)';
      usedTemp = 0.3;
      const [rCoo, rRnd, rBrd] = await Promise.all([
        callGeminiWithFallback(['gemini-3.1-flash-lite-preview', 'gemini-2.5-flash'], 'Ты — COO XIOX (Офаким, 107 катушек, P&L). Отвечай жёстко по цифрам и фактам из базы (3-4 предложения).\n' + commonRules, historyContents, 0.05),
        callGeminiWithFallback(['gemini-3-flash-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'], 'Ты — Глава R&D и Системный Архитектор XIOX. Оцени инженерную сторону, риски Gate 1 и сверься с Кладбищем идей (3-4 предложения).\n' + commonRules, historyContents, 0.25),
        callGeminiWithFallback(['gemini-3-flash-preview', 'gemini-2.5-flash'], 'Ты — Глава Бренда и Коммерции BRAND-01 (США). Оцени ценность для клиента, возвраты и позиционирование (3-4 предложения).\n' + commonRules, historyContents, 0.45)
      ]);
      usedModel = rRnd.usedModel || 'gemini-3-flash-preview';
      finalReply = [
        '### ⚖️ Консилиум Глав Подразделений XIOX\n',
        '**🏭 COO (Операции и Цифры, T=0.05):**\n' + (rCoo.text || rCoo.error) + '\n',
        '**🧬 Глава R&D (Инженерия и Канон, T=0.25):**\n' + (rRnd.text || rRnd.error) + '\n',
        '**🇺🇸 Глава Бренда (Рынок США, T=0.45):**\n' + (rBrd.text || rBrd.error)
      ].join('\n');
    } else {
      let rolePrompt = '';
      let chain = ['gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview', 'gemini-2.5-flash'];
      if (route === 'COO_DB') {
        roleLabel = '🟢 COO Офаким'; usedTemp = 0.05;
        rolePrompt = 'Ты — Блонди, COO XIOX. Отвечай предельно точно по цифрам, остаткам, партиям и логистике из базы Postgres.\n' + commonRules;
      } else if (route === 'RND_ARCH') {
        roleLabel = '🟣 Глава R&D и Архитектор'; usedTemp = 0.25;
        chain = ['gemini-3-flash-preview', 'gemini-2.5-pro', 'gemini-2.5-flash'];
        rolePrompt = 'Ты — Глава R&D и Системный Архитектор XIOX. Глубоко прорабатывай инженерные задачи, материалы, лабораторные тесты и патчи. Проверяй Кладбище идей.\n' + commonRules;
      } else if (route === 'BRAND') {
        roleLabel = '🟠 Глава Бренда BRAND-01'; usedTemp = 0.45;
        chain = ['gemini-3-flash-preview', 'gemini-2.5-flash'];
        rolePrompt = 'Ты — Глава Бренда и Коммерции XIOX (США). Фокусируйся на продукте, упаковке, позиционировании и клиентском опыте.\n' + commonRules;
      } else {
        roleLabel = '🩷 Блонди'; usedTemp = 0.85;
        rolePrompt = 'Ты — Блонди, живой, остроумный и обаятельный партнёр Основателя XIOX. На общие и бытовые вопросы отвечай свободно, ярко и с юмором, без канцелярита.\n' + commonRules;
      }
      const res = await callGeminiWithFallback(chain, rolePrompt, historyContents, usedTemp);
      if (!res.ok) return packResp({ ok: false, error: res.error });
      finalReply = res.text;
      usedModel = res.usedModel;
    }

    let generatedPin = '';
    const cmds = [];
    const canvasMatch = finalReply.match(/\[\[CANVAS:\s*([^\]]+)\]\]([\s\S]*?)(?:\[\[\/CANVAS\]\]|$)/i);
    if (canvasMatch) {
      const cTitle = canvasMatch.at(1).trim();
      const cBody = canvasMatch.at(2).trim();
      for (const m of cBody.matchAll(/\[\[DIRECTIVE:\s*([^|]+)\|\s*([^|]+)\|\s*(.+)\]\]/gi)) {
        cmds.push({ type: 'DIRECTIVE', dir_id: m.at(1).trim(), scope: m.at(2).trim(), rule_text: m.at(3).trim() });
      }
      for (const m of cBody.matchAll(/\[\[APPEND:\s*([^|]+)\|\s*([^|]+)\|\s*(.+)\]\]/gi)) {
        cmds.push({ type: 'APPEND', node_key: m.at(1).trim(), sheet_name: m.at(2).trim(), values: m.at(3).split('|').map(v => v.trim()) });
      }
      for (const m of cBody.matchAll(/\[\[UPDATE:\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|\s*(.+)\]\]/gi)) {
        cmds.push({ type: 'UPDATE', node_key: m.at(1).trim(), sheet_name: m.at(2).trim(), match_key: m.at(3).trim(), values: m.at(4).split('|').map(v => v.trim()) });
      }
      for (const m of cBody.matchAll(/\[\[ORCHESTRATOR_UI:\s*([^\]]+)\]\]([\s\S]*?)(?:\[\[\/ORCHESTRATOR_UI\]\]|$)/gi)) {
        cmds.push({ type: 'ORCHESTRATOR_UI', file_path: m.at(1).trim(), code: m.at(2).trim() });
      }
      if (cmds.length > 0) {
        generatedPin = String(Math.floor(100000 + Math.random() * 900000));
        await db.from('xiox_patches').insert({
          patch_id: 'PATCH-' + Date.now(),
          session_id: ses,
          target_basket: cmds.some(c => c.type === 'ORCHESTRATOR_UI') ? 'ORCHESTRATOR_DECK' : 'XIOX_VAULT',
          description: cTitle,
          payload_json: cmds,
          pin_code: generatedPin,
          status: 'PENDING_PIN'
        });
      }
      const { data: lastV } = await db.from('xiox_canvas_history').select('version_num').eq('session_id', ses).order('version_num', { ascending: false }).limit(1).maybeSingle();
      await db.from('xiox_canvas_history').insert({
        session_id: ses,
        version_num: (lastV?.version_num || 0) + 1,
        title: cTitle,
        body: cBody + (generatedPin ? '\n\n🔐 ТРЕБУЕТСЯ 6-ЗНАЧНЫЙ PIN OWNER: ' + generatedPin : ''),
        pin_code: generatedPin,
        patch_status: generatedPin ? 'PENDING_PIN' : 'INFO'
      });
      finalReply = finalReply.replace(canvasMatch.at(0), '\n📋 **[Передано в правый Canvas' + (generatedPin ? ' · 🔐 PIN: ' + generatedPin : '') + ' →]**').trim();
    }

    const badgeHeader = '[' + roleLabel + ' · ' + usedModel + ' · T=' + usedTemp + ' · ' + sourceBadge + ']\n';
    await db.from('xiox_chat_history').insert({ session_id: ses, role: 'model', model: usedModel, message: badgeHeader + finalReply });

    return packResp({ ok: true, reply: finalReply, meta: { roleLabel, usedModel, usedTemp, sourceBadge, generatedPin } });
  } catch (e) {
    return packResp({ ok: false, error: 'Server err: ' + e.message });
  }
}

