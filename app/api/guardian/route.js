import { NextResponse } from 'next/server';

const RED_ZONE_FILES = [
  'app/api/guardian/route.js',
  'app/api/xiox/route.js',
  'app/layout.js',
  'package.json',
  'package-lock.json',
  'next.config.js',
  'next.config.mjs',
  'jsconfig.json',
  'lib/xioxPrompt.js'
];

export async function POST(req) {
  try {
    const body = await req.json();
    const { password, patch, pinConfirmed } = body;

    if (!password || password !== process.env.OWNER_PASSWORD) {
      return NextResponse.json({ error: 'Неверный пароль владельца' }, { status: 401 });
    }

    if (!patch || !Array.isArray(patch.files) || patch.files.length === 0) {
      return NextResponse.json({ error: 'Неверный формат патча: нужен массив files' }, { status: 400 });
    }

    const isSelfProposed = Boolean(patch.self_proposed || patch.selfProposed);

    if (isSelfProposed) {
      if (!pinConfirmed) {
        return NextResponse.json(
          { error: '🛡️ Блокировка: само-патч ИИ требует подтверждения 6-значным PIN-кодом.' },
          { status: 403 }
        );
      }

      const blocked = patch.files.filter((f) => {
        const cleanPath = String(f.path || '').replace(/^\/+/, '');
        return (
          RED_ZONE_FILES.includes(cleanPath) ||
          cleanPath.startsWith('.env') ||
          cleanPath.startsWith('.git')
        );
      });

      if (blocked.length > 0) {
        return NextResponse.json(
          {
            error: `🛡️ Отказ Красной Зоны: файлы [${blocked.map((b) => b.path).join(', ')}] защищены от самомодификации ИИ. Примени их вручную через Canvas.`
          },
          { status: 403 }
        );
      }
    }

    const token = process.env.GITHUB_TOKEN;
    const owner = process.env.GITHUB_OWNER || 'formich-afk';
    const repo = process.env.GITHUB_REPO || 'blondie-core';
    const branch = process.env.GITHUB_BRANCH || 'main';

    if (!token) {
      return NextResponse.json({ error: 'GITHUB_TOKEN не задан в Vercel' }, { status: 500 });
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28'
    };

    const refRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${branch}`, { headers });
    if (!refRes.ok) {
      const errTxt = await refRes.text();
      return NextResponse.json({ error: `Ошибка чтения ветки GitHub: ${errTxt}` }, { status: 500 });
    }
    const refData = await refRes.json();
    const latestCommitSha = refData.object.sha;

    const commitRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/commits/${latestCommitSha}`, { headers });
    const commitData = await commitRes.json();
    const baseTreeSha = commitData.tree.sha;

    const treeItems = [];
    for (const file of patch.files) {
      const cleanPath = String(file.path || '').replace(/^\/+/, '');
      if (!cleanPath) continue;

      if (file.delete || file.action === 'delete') {
        treeItems.push({
          path: cleanPath,
          mode: '100644',
          type: 'blob',
          sha: null
        });
      } else {
        const blobRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/blobs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            content: String(file.content ?? ''),
            encoding: 'utf-8'
          })
        });
        const blobData = await blobRes.json();
        treeItems.push({
          path: cleanPath,
          mode: '100644',
          type: 'blob',
          sha: blobData.sha
        });
      }
    }

    const newTreeRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeItems
      })
    });
    const newTreeData = await newTreeRes.json();

    const message = patch.commit_message || patch.commitMessage || 'Chucha OS Guardian Patch v16';
    const newCommitRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/commits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message,
        tree: newTreeData.sha,
        parents: [latestCommitSha]
      })
    });
    const newCommitData = await newCommitRes.json();

    const updateRefRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        sha: newCommitData.sha,
        force: false
      })
    });

    if (!updateRefRes.ok) {
      const errTxt = await updateRefRes.text();
      return NextResponse.json({ error: `Ошибка обновления ветки: ${errTxt}` }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      sha: newCommitData.sha,
      message,
      filesCount: treeItems.length
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Ошибка Guardian' }, { status: 500 });
  }
}
