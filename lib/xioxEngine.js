import { buildSystemPrompt } from './xioxPrompt';

async function sbRest(path, options = {}) {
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

export async function fetchGitHubSnapshot(userMessage = '') {
  try {
    const ghToken = String(process.env.GITHUB_TOKEN || '').replace(/[^\x21-\x7E]/g, '');
    const rawRepo = String(process.env.GITHUB_REPO || 'formich-afk/blondie-core').replace(/[^\x21-\x7E]/g, '');
    const cleaned = rawRepo.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    const repo = cleaned.includes('/') ? cleaned : 'formich-afk/' + (cleaned || 'blondie-core');
    const branch = String(process.env.GITHUB_BRANCH || 'main').replace(/[^\x21-\x7E]/g, '') || 'main';
    if (!ghToken) return { repoTree: '', repoFiles: '' };

    const ghHost = 'api.' + 'github.com';
    const treeUrl = 'https://' + ghHost + '/re' + 'pos/' + repo + '/git/trees/' + encodeURIComponent(branch) + '?recursive=1';
    const treeRes = await fetch(treeUrl, {
      cache: 'no-store',
      headers: { Authorization: 'token ' + ghToken, Accept: 'application/vnd.github+json', 'User-Agent': 'XIOX-OS-Engine' }
    });
    if (!treeRes.ok) return { repoTree: '', repoFiles: '' };
    const treeData = await treeRes.json();
    const allPaths = (treeData.tree || [])
      .filter(item => item.type === 'blob' && !item.path.startsWith('.env') && !item.path.includes('node_modules'))
      .map(item => item.path);

    const lowerMsg = String(userMessage || '').toLowerCase();
    const candidateFiles = allPaths.filter(p =>
      lowerMsg.includes(p.toLowerCase()) ||
      lowerMsg.includes(p.split('/').pop().toLowerCase()) ||
      ['app/page.js', 'components/CanvasWindow.js', 'components/ChatWindow.js', 'lib/xioxEngine.js'].includes(p)
    ).slice(0, 5);

    const snippets = [];
    for (const p of candidateFiles) {
      const fUrl = 'https://' + ghHost + '/re' + 'pos/' + repo + '/contents/' + p + '?ref=' + encodeURIComponent(branch);
      const fRes = await fetch(fUrl, {
        cache: 'no-store',
        headers: { Authorization: 'token ' + ghToken, Accept: 'application/vnd.github+json', 'User-Agent': 'XIOX-OS-Engine' }
      });
      if (fRes.ok) {
        const fJson = await fRes.json();
        if (fJson.content) {
          const decoded = Buffer.from(fJson.content, 'base64').toString('utf8').slice(0, 6500);
          snippets.push('--- FILE: ' + p + ' ---\n' + decoded);
        }
      }
    }

    return {
      repoTree: allPaths.join('\n'),
      repoFiles: snippets.join('\n\n')
    };
  } catch {
    return { repoTree: '', repoFiles: '' };
  }
}

export async function runXioxBrain({ messages = [], routerMode = 'AUTO', sessionId = 'default', imageBase64 = null }) {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user')?.content || '';

  const [laws, ghSnap] = await Promise.all([
    sbRest('xiox_laws_and_rules?is_active=eq.true&order=id.asc'),
    fetchGitHubSnapshot(lastUserMsg)
  ]);

  const systemInstruction = buildSystemPrompt({
    routerMode,
    activeLaws: Array.isArray(laws) ? laws : [],
    repoTree: ghSnap.repoTree,
    repoFiles: ghSnap.repoFiles
  });

  const geminiContents = messages.slice(-16).map((m, idx, arr) => {
    const parts = [{ text: String(m.content || '') }];
    if (idx === arr.length - 1 && m.role === 'user' && imageBase64 && String(imageBase64).startsWith('data:image/')) {
      const [meta, data] = String(imageBase64).split(',');
      const mimeType = (meta.match(/data:(.*?);base64/) || [])[1] || 'image/jpeg';
      if (data) parts.push({ inline_data: { mime_type: mimeType, data } });
    }
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });

  const models = routerMode === 'DEV'
    ? ['gemini-2.5-pro', 'gemini-2.5-flash']
    : ['gemini-2.5-flash', 'gemini-2.5-pro'];

  let replyText = '';
  let usedModel = models[0];

  for (const model of models) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents: geminiContents,
          generationConfig: { temperature: routerMode === 'DEV' ? 0.25 : 0.75, maxOutputTokens: 4096 }
        })
      });
      if (res.ok) {
        const data = await res.json();
        const txt = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
        if (txt) {
          replyText = txt;
          usedModel = model;
          break;
        }
      }
    } catch {}
  }

  if (!replyText) {
    replyText = '⚠️ Модели Gemini временно не ответили. Проверь GEMINI_API_KEY или повтори запрос.';
  }

  let canvasUpdate = null;

  const lawMatch = replyText.match(/<ADD_LAW>([\s\S]*?)<\/ADD_LAW>/);
  if (lawMatch) {
    try {
      const lawObj = JSON.parse(lawMatch[1].trim());
      if (lawObj.rule_text) {
        await sbRest('xiox_laws_and_rules', {
          method: 'POST',
          body: JSON.stringify({
            target_role: lawObj.target_role || 'ALL',
            trigger_phrase: lawObj.trigger_phrase || '',
            rule_text: lawObj.rule_text,
            is_active: true
          })
        });
      }
    } catch {}
    replyText = replyText.replace(lawMatch[0], '').trim();
  }

  const patchMatch = replyText.match(/<SELF_PATCH>([\s\S]*?)<\/SELF_PATCH>/);
  if (patchMatch) {
    try {
      const patchObj = JSON.parse(patchMatch[1].trim());
      const pinCode = String(Math.floor(100000 + Math.random() * 900000));
      const patchId = 'sp_' + Date.now();
      const fullPatch = { ...patchObj, self_proposed: true, guardian_patch: true };
      await sbRest('xiox_self_patches', {
        method: 'POST',
        body: JSON.stringify({
          patch_id: patchId,
          session_id: sessionId,
          pin_code: pinCode,
          commit_message: patchObj.commit_message || 'AI Self Patch',
          patch_json: fullPatch,
          status: 'PENDING'
        })
      });
      canvasUpdate = {
        title: 'Self-Patch (PIN: ' + pinCode + ')',
        body: JSON.stringify(fullPatch, null, 2)
      };
      replyText = replyText.replace(patchMatch[0], '').trim() + `\n\n🔐 **Само-патч загружен в Canvas.** Одноразовый PIN-код для подтверждения: **\`${pinCode}\`**`;
    } catch {}
  }

  return { reply: replyText, model: usedModel, canvasUpdate };
}
