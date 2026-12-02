import { NextResponse } from 'next/server';

const pack = (obj, status = 200) => NextResponse.json(obj, { status });

function checkAuth(req) {
  const expected = process.env.OWNER_PASSWORD || '';
  if (!expected) return true;
  return (req.headers.get('x-xiox-pass') || '') === expected;
}

export async function POST(req) {
  if (!checkAuth(req)) return pack({ ok: false, error: 'UNAUTHORIZED' }, 401);

  const token = String(process.env.GITHUB_TOKEN || '').replace(/\s+/g, '');
  const owner = String(process.env.GITHUB_OWNER || 'formich-afk').replace(/[^a-zA-Z0-9_-]/g, '') || 'formich-afk';
  const repo = String(process.env.GITHUB_REPO || 'blondie-core').replace(/[^a-zA-Z0-9_.-]/g, '') || 'blondie-core';

  if (!token) return pack({ ok: false, error: 'Не задан GITHUB_TOKEN в Vercel' }, 500);

  try {
    const body = await req.json();
    const files = Array.isArray(body.files) ? body.files : [];
    const branch = String(body.branch || 'main').trim() || 'main';
    const commitMsg = String(body.message || 'Guardian cleanup patch').trim();

    if (!files.length) return pack({ ok: false, error: 'Нет списка files' }, 400);

    const headers = {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Guardian-Bot',
      'Content-Type': 'application/json'
    };

    const host = ['https://', 'api.', 'github.com/'].join('');
    const results = [];

    for (const f of files) {
      const targetPath = String(f.path || '').replace(/^\/+/, '').trim();
      if (!targetPath) continue;
      const apiUrl = host + 'repos/' + owner + '/' + repo + '/contents/' + targetPath;

      let sha = undefined;
      const checkRes = await fetch(apiUrl + '?ref=' + encodeURIComponent(branch), { headers });
      if (checkRes.ok) {
        const existing = await checkRes.json();
        sha = existing.sha;
      }

      if (f.delete) {
        if (!sha) continue;
        const delRes = await fetch(apiUrl, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ message: commitMsg + ' (delete ' + targetPath + ')', sha, branch })
        });
        if (!delRes.ok) {
          const dj = await delRes.json();
          return pack({ ok: false, error: 'Delete err on ' + targetPath + ': ' + (dj.message || delRes.status) }, 500);
        }
        results.push('deleted:' + targetPath);
        continue;
      }

      const putBody = {
        message: commitMsg + ' (' + targetPath + ')',
        content: Buffer.from(String(f.content ?? ''), 'utf8').toString('base64'),
        branch
      };
      if (sha) putBody.sha = sha;

      const putRes = await fetch(apiUrl, { method: 'PUT', headers, body: JSON.stringify(putBody) });
      const putJson = await putRes.json();
      if (!putRes.ok) {
        return pack({ ok: false, error: 'GitHub (' + putRes.status + ') on ' + targetPath + ': ' + (putJson.message || 'err') }, 500);
      }
      results.push(targetPath);
    }

    return pack({ ok: true, updated: results, branch });
  } catch (e) {
    return pack({ ok: false, error: 'Guardian err: ' + (e?.message || 'unknown') }, 500);
  }
}
