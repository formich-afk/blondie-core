import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { makeGeminiUrl, importExcelToDb, invalidateDbCache } from '../../../lib/xioxEngine';
import { applyPinCommands, runChatTurn } from '../../../lib/xioxPrompt';

function getDb() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
}
const pack = (obj, status = 200) => NextResponse.json(obj, { status });

function checkAuth(req) {
  const expected = process.env.OWNER_PASSWORD || '';
  if (!expected) return true;
  const u = new URL(req.url);
  return (req.headers.get('x-xiox-pass') || u.searchParams.get('pass') || '') === expected;
}

export async function GET(req) {
  if (!checkAuth(req)) return pack({ ok: false, error: 'UNAUTHORIZED' }, 401);
  try {
    const db = getDb();
    const u = new URL(req.url);
    const mode = u.searchParams.get('mode') || '';
    let sessionId = req.headers.get('x-xiox-session') || u.searchParams.get('sessionId') || '';

    const { data: nodes } = await db.from('xiox_nodes').select('*').order('node_key');
    const { data: sheets } = await db.from('xiox_sheets').select('node_key, sheet_name, rows_json, updated_at');

    if (mode === 'xray') {
      const { data: dirs } = await db.from('xiox_directives').select('*');
      const { data: patches } = await db.from('xiox_patches').select('patch_id, description, status, created_at').order('created_at', { ascending: false }).limit(20);
      const totalChars = (sheets || []).reduce((acc, s) => acc + (s.rows_json || []).map(r => (r || []).map(c => String(c ?? '').trim()).filter(Boolean).join('|')).join('\n').length, 0);

      const anomalies = [];
      for (const s of (sheets || [])) {
        const rows = s.rows_json || [];
        if (rows.length <= 1) anomalies.push('Пустой лист: [' + s.node_key + '] ' + s.sheet_name);
        rows.forEach((r, i) => {
          if (i > 0 && /critical|blocker|требует апрува|ошибка/i.test(r.join(' '))) {
            anomalies.push('Внимание [' + s.node_key + ' · ' + s.sheet_name + ' R' + (i + 1) + ']: ' + r.slice(0, 4).join(' | '));
          }
        });
      }
      return pack({
        ok: true,
        xray_time: new Date().toISOString(),
        telemetry: { models: ['gemini-3-flash-preview', 'gemini-3.8-flash', 'gemini-3.1-flash-lite-preview'], context_chars: totalChars, context_pct: Math.min(100, Math.round((totalChars / 150000) * 100)), nodes: (nodes || []).length, sheets: (sheets || []).length },
        anomalies,
        recent_patches: patches || [],
        directives: dirs || []
      });
    }

    const { data: dbSessions } = await db.from('xiox_chat_sessions').select('*').order('updated_at', { ascending: false });
    const { data: histIds } = await db.from('xiox_chat_history').select('session_id, created_at').order('id', { ascending: false });
    const sesMap = new Map((dbSessions || []).map(s => [s.session_id, { ...s, msg_count: 0 }]));
    for (const h of (histIds || [])) {
      if (!h.session_id) continue;
      if (!sesMap.has(h.session_id)) sesMap.set(h.session_id, { session_id: h.session_id, title: 'Ветка ' + h.session_id.replace('SES-', ''), updated_at: h.created_at, msg_count: 0 });
      sesMap.get(h.session_id).msg_count += 1;
    }
    let sessions = Array.from(sesMap.values());
    if (sessions.length === 0) {
      const defSid = 'SES-' + Date.now();
      await db.from('xiox_chat_sessions').insert({ session_id: defSid, title: 'Чуча OS · Старт', summary: '' });
      sessions = [{ session_id: defSid, title: 'Чуча OS · Старт', updated_at: new Date().toISOString(), msg_count: 0 }];
    }
    if (!sessionId || !sesMap.has(sessionId)) sessionId = sessions.at(0).session_id;

    const { data: dirs } = await db.from('xiox_directives').select('*').eq('status', 'ACTIVE');
    const { data: msgs } = await db.from('xiox_chat_history').select('*').eq('session_id', sessionId).order('id', { ascending: true }).limit(120);
    const { data: canvases } = await db.from('xiox_canvas_history').select('*').eq('session_id', sessionId).order('version_num', { ascending: false }).limit(25);
    const { data: pinned } = await db.from('xiox_pinned_memory').select('*').order('id', { ascending: false }).limit(50);

    return pack({ ok: true, activeSessionId: sessionId, sessions, nodes: nodes || [], sheets: sheets || [], directives: dirs || [], messages: msgs || [], canvases: canvases || [], pinnedMemory: pinned || [] });
  } catch (e) {
    return pack({ ok: false, error: e.message }, 500);
  }
}

export async function POST(req) {
  if (!checkAuth(req)) return pack({ ok: false, error: 'UNAUTHORIZED' }, 401);
  try {
    const db = getDb();
    if ((req.headers.get('content-type') || '').includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      if (!file) return pack({ ok: false, error: 'Файл не выбран' }, 400);
      return pack({ ok: true, ...(await importExcelToDb(db, file)) });
    }

    const body = await req.json();
    const { action } = body;

    if (action === 'PURGE_LEGACY_DATA') {
      await db.from('xiox_chat_history').delete().neq('session_id', '__NONE__');
      await db.from('xiox_canvas_history').delete().neq('session_id', '__NONE__');
      await db.from('xiox_chat_sessions').delete().neq('session_id', '__NONE__');
      await db.from('xiox_pinned_memory').delete().neq('note_text', '__NONE__');
      await db.from('xiox_sheets').delete().neq('node_key', '__NONE__');
      await db.from('xiox_nodes').delete().neq('node_key', '__NONE__');
      await db.from('xiox_directives').delete().neq('dir_id', '__NONE__');
      await db.from('xiox_patches').delete().neq('patch_id', '__NONE__');
      invalidateDbCache();
      const defSid = 'SES-' + Date.now();
      await db.from('xiox_chat_sessions').insert({ session_id: defSid, title: 'Чуча OS · Старт', summary: '' });
      return pack({ ok: true, session_id: defSid });
    }

    if (action === 'TRANSCRIBE_AUDIO') {
      const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
      const { audioBase64 = '', mimeType = 'audio/webm' } = body;
      if (!audioBase64) return pack({ ok: false, error: 'Пустое аудио' });
      let lastErr = 'Ошибка распознавания аудио';
      for (const m of ['gemini-3-flash-preview', 'gemini-3.8-flash', 'gemini-3.1-flash-lite-preview']) {
        const res = await fetch(makeGeminiUrl(m, apiKey), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Дословно расшифруй речь на русском или английском (сохраняя термины Чуча, XIOX, Ofakim, SAP, OEM). Верни ТОЛЬКО текст без кавычек.' }, { inlineData: { mimeType, data: audioBase64 } }] }],
            generationConfig: { temperature: 0.0 }
          })
        });
        const j = await res.json();
        if (res.ok) return pack({ ok: true, transcript: (j.candidates || []).at(0)?.content?.parts?.map(p => p.text || '').join('').trim() || '' });
        lastErr = j.error?.message || lastErr;
      }
      return pack({ ok: false, error: lastErr });
    }

    if (action === 'PIN_MEMORY') { await db.from('xiox_pinned_memory').insert({ source_session: body.sessionId || '', role_label: body.roleLabel || 'OWNER', note_text: String(body.text || '').trim() }); return pack({ ok: true }); }
    if (action === 'UNPIN_MEMORY') { await db.from('xiox_pinned_memory').delete().eq('id', body.id); return pack({ ok: true }); }
    if (action === 'SESSION_CREATE') { const sid = 'SES-' + Date.now(); const title = String(body.title || 'Новая ветка').trim(); await db.from('xiox_chat_sessions').insert({ session_id: sid, title, summary: '' }); return pack({ ok: true, session_id: sid, title }); }
    if (action === 'SESSION_RENAME') { await db.from('xiox_chat_sessions').update({ title: String(body.title || '').trim(), updated_at: new Date().toISOString() }).eq('session_id', body.sessionId); return pack({ ok: true }); }
    if (action === 'SESSION_DELETE') { if (body.sessionId) { await db.from('xiox_chat_sessions').delete().eq('session_id', body.sessionId); await db.from('xiox_chat_history').delete().eq('session_id', body.sessionId); } return pack({ ok: true }); }
    if (action === 'APPLY_PIN_PATCH') return pack(await applyPinCommands(db, body.sessionId || '', String(body.pin || '').trim()));

    return pack(await runChatTurn(db, body));
  } catch (e) {
    return pack({ ok: false, error: 'Server err: ' + e.message });
  }
}