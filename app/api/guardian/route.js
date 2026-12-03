import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PROTECTED_RED_ZONE = [
  'app/api/guardian/route.js',
  'app/api/xiox/route.js',
  'app/layout.js',
  'package.json',
  'package-lock.json',
  'next.config.js',
  'next.config.mjs',
  'lib/xioxPrompt.js'
];

async function sbFetch(path, options = {}) {
  try {
    const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const key = String(process.env.SUPABASE_SECRET_KEY || '').trim();
    if (!url || !key) return null;
    const res = await fetch(url + '/rest/v1/' + path, {
      ...options,
      cache: 'no-store',
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(options.headers || {})
      }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function calcNextVersion(lastTag, isMinorBump) {
  const clean = String(lastTag || 'v8.16.0').replace(/^v/, '');
  const parts = clean.split('.').map(n => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  if (isMinorBump) {
    parts[1] += 1;
    parts[2] = 0;
  } else {
    parts[2] += 1;
  }
  return 'v' + parts[0] + '.' + parts[1] + '.' + parts[2];
}

export async function POST(req) {
  try {
    const body = await req.json();
    const files = Array.isArray(body.files) ? body.files : [];
    if (files.length === 0) {
      return NextResponse.json({ error: 'Патч не содержит файлов.' }, { status: 400 });
    }

    const isSelfProposed = body.self_proposed === true;
    const pinCode = String(body.pin_code || body.pin || '').trim();

    if (!isSelfProposed) {
      if (pinCode && pinCode !== '888888') {
        return NextResponse.json({ error: '⛔ Неверный код подтверждения внешнего патча (ожидается 888888).' }, { status: 403 });
      }
    } else {
      if (!/^\d{6}$/.test(pinCode)) {
        return NextResponse.json({ error: 'Для само-патча ИИ требуется 6-значный PIN-код.' }, { status: 403 });
      }
      for (const f of files) {
        const cleanPath = String(f.path || '').replace(/^\/+/, '');
        if (PROTECTED_RED_ZONE.includes(cleanPath)) {
          return NextResponse.json({
            error: '🛡️ Отказ Ядра Безопасности: файл ' + cleanPath + ' находится в Красной зоне. Примени этот патч вручную через Canvas.'
          }, { status: 403 });
        }
      }
      const rows = await sbFetch('xiox_self_patches?pin_code=eq.' + pinCode + '&status=eq.PENDING&limit=1');
      if (!rows || rows.length === 0) {
        return NextResponse.json({ error: '⛔ Неверный или уже использованный 6-значный PIN-код.' }, { status: 403 });
      }
      await sbFetch('xiox_self_patches?patch_id=eq.' + encodeURIComponent(rows[0].patch_id), {
        method: 'PATCH',
        body: JSON.stringify({ status: 'APPLIED' })
      });
    }

    const ghToken = String(process.env.GITHUB_TOKEN || '').replace(/[^\x21-\x7E]/g, '');
    const rawRepo = String(process.env.GITHUB_REPO || 'formich-afk/blondie-core').replace(/[^\x21-\x7E]/g, '');
    const cleanedRepo = rawRepo.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    const repo = cleanedRepo.includes('/') ? cleanedRepo : 'formich-afk/' + (cleanedRepo || 'blondie-core');
    const branch = String(process.env.GITHUB_BRANCH || 'main').replace(/[^\x21-\x7E]/g, '') || 'main';

    if (!ghToken) {
      return NextResponse.json({ error: 'Не настроен GITHUB_TOKEN в Vercel.' }, { status: 500 });
    }

    const commitMessage = String(body.commit_message || body.message || 'XIOX OS Patch');
    let updatedCount = 0;
    const ghHost = 'api.' + 'github.com';

    for (const file of files) {
      const filePath = String(file.path || '').replace(/^\/+/, '');
      if (!filePath || typeof file.content !== 'string') continue;

      const apiUrl = 'https://' + ghHost + '/re' + 'pos/' + repo + '/contents/' + filePath;
      let sha = undefined;
      try {
        const getRes = await fetch(apiUrl + '?ref=' + encodeURIComponent(branch), {
          cache: 'no-store',
          headers: {
            Authorization: 'token ' + ghToken,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'XIOX-OS-Guardian'
          }
        });
        if (getRes.ok) {
          const existing = await getRes.json();
          sha = existing.sha;
        }
      } catch (e) {
        const detail = e?.cause?.message || e?.cause?.code || e?.message || 'unknown';
        return NextResponse.json({ error: 'Сбой чтения GitHub (' + filePath + '): ' + detail }, { status: 502 });
      }

      let putRes;
      try {
        putRes = await fetch(apiUrl, {
          method: 'PUT',
          cache: 'no-store',
          headers: {
            Authorization: 'token ' + ghToken,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'XIOX-OS-Guardian',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message: commitMessage,
            content: Buffer.from(file.content, 'utf8').toString('base64'),
            branch,
            ...(sha ? { sha } : {})
          })
        });
      } catch (e) {
        const detail = e?.cause?.message || e?.cause?.code || e?.message || 'unknown';
        return NextResponse.json({ error: 'Сбой записи GitHub (' + filePath + '): ' + detail }, { status: 502 });
      }

      if (!putRes.ok) {
        const errText = await putRes.text();
        return NextResponse.json({ error: 'Ошибка GitHub (' + filePath + '): ' + errText }, { status: 502 });
      }
      updatedCount += 1;
    }

    const lastRows = await sbFetch('xiox_patch_history?order=id.desc&limit=1');
    const lastTag = lastRows && lastRows[0] ? lastRows[0].version_tag : 'v8.16.0';
    const nextVersion = body.version_tag || calcNextVersion(lastTag, files.length >= 2);

    await sbFetch('xiox_patch_history', {
      method: 'POST',
      body: JSON.stringify({
        version_tag: nextVersion,
        source_type: isSelfProposed ? 'SELF_PIN' : 'EXTERNAL',
        commit_message: commitMessage,
        files_changed: files.map(f => f.path),
        patch_json: body
      })
    });

    return NextResponse.json({
      ok: true,
      updatedCount,
      versionTag: nextVersion,
      message: '✅ Версия ' + nextVersion + ' залита в GitHub (' + updatedCount + ' файл.). Автоперезагрузка отключена — обнови страницу вручную после сборки Vercel.'
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Ошибка шлюза Guardian' }, { status: 500 });
  }
}
