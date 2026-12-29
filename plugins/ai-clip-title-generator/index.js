const HISTORY_KEY = 'generatedTitles';
const LIMIT = 50;
const TAB_ID = 'ai-titles';
const REQUEST_DEADLINE_MS = 8000;

let busy = false;
let lastClip = null;

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const tones = ['hype', 'chill', 'funny', 'competitive'];
  const apiUrl = typeof raw.apiUrl === 'string' ? raw.apiUrl.trim() : '';
  const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
  return {
    apiUrl,
    apiUrlValid: /^https:\/\/[^\s]+$/i.test(apiUrl),
    apiKey,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : 'gpt-4o-mini',
    tone: tones.indexOf(raw.tone) !== -1 ? raw.tone : 'hype',
    autoGenerate: raw.autoGenerate === true
  };
}

function redactSecrets(text, s) {
  let msg = String(text || '');
  if (s.apiKey) msg = msg.split(s.apiKey).join('[REDACTED_KEY]');
  if (s.apiUrl) msg = msg.split(s.apiUrl).join('[REDACTED_URL]');
  return msg;
}

function buildLocalIdeas(clip, tone) {
  const baseName = String(clip && clip.name ? clip.name : 'Insane Moment').replace(/[_-]+/g, ' ').trim();
  const dur = Math.max(0, Math.round(Number(clip && clip.duration) || 0));
  const tags = '#gaming #clips #highlights #shorts #' + tone;
  if (tone === 'funny') {
    return {
      source: 'local',
      clipName: baseName,
      titles: [
        'I really thought that would work — ' + baseName,
        'Wait for the ending (' + dur + 's) | ' + baseName,
        'How did we survive this?! ' + baseName
      ],
      hashtags: tags + ' #funny #fails',
      createdAt: new Date().toISOString()
    };
  }
  if (tone === 'chill') {
    return {
      source: 'local',
      clipName: baseName,
      titles: [
        'Late night vibes: ' + baseName,
        'Clean little ' + dur + 's moment — ' + baseName,
        baseName + ' (cozy highlight)'
      ],
      hashtags: tags + ' #chill #gameplay',
      createdAt: new Date().toISOString()
    };
  }
  if (tone === 'competitive') {
    return {
      source: 'local',
      clipName: baseName,
      titles: [
        'Pure discipline in ' + dur + 's — ' + baseName,
        'High-ELO read: ' + baseName,
        'How to punish mistakes | ' + baseName
      ],
      hashtags: tags + ' #competitive #ranked',
      createdAt: new Date().toISOString()
    };
  }
  return {
    source: 'local',
    clipName: baseName,
    titles: [
      'UNREAL ' + dur + 's play — ' + baseName + '!',
      'Still cannot believe this happened: ' + baseName,
      'Peak timing | ' + baseName
    ],
    hashtags: tags + ' #clutch #viral',
    createdAt: new Date().toISOString()
  };
}

async function loadHistory(context) {
  const items = await context.storage.get(HISTORY_KEY, []);
  return Array.isArray(items) ? items : [];
}

async function saveIdea(context, idea) {
  const items = await loadHistory(context);
  items.push(idea);
  await context.storage.set(HISTORY_KEY, items.slice(-LIMIT));
}

async function generateWithApi(clip, context) {
  const s = readSettings(context);
  if (!s.apiUrlValid || !s.apiKey) {
    throw new Error('Configure a valid HTTPS apiUrl and apiKey first (or use Offline Ideas).');
  }
  if (busy) return { skipped: true };

  busy = true;
  let timer = null;
  const clipName = String(clip && clip.name ? clip.name : 'HydroClips Moment');
  const dur = Math.max(0, Math.round(Number(clip && clip.duration) || 0));

  try {
    const req = context.fetch(s.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + s.apiKey
      },
      body: JSON.stringify({
        model: s.model,
        messages: [
          {
            role: 'system',
            content: 'Generate 3 short punchy gaming clip titles and 1 line of hashtags. Tone: ' + s.tone + '. Return plain text lines.'
          },
          {
            role: 'user',
            content: 'Clip name: ' + clipName + ', type: ' + String(clip && clip.type || 'manual') + ', duration: ' + dur + 's'
          }
        ]
      })
    }).then(
      function (r) { busy = false; return r; },
      function (e) { busy = false; throw e; }
    );

    const deadline = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        reject(new Error('AI request wait exceeded 8 seconds.'));
      }, REQUEST_DEADLINE_MS);
    });

    const resp = await Promise.race([req, deadline]);
    if (!resp || !resp.ok) {
      throw new Error('HTTP ' + (resp ? resp.status : 0));
    }
    const json = await resp.json();
    const content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content
      ? String(json.choices[0].message.content)
      : '';
    const lines = content.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    const idea = {
      source: 'api',
      clipName,
      titles: lines.slice(0, 4),
      hashtags: '',
      createdAt: new Date().toISOString()
    };
    await saveIdea(context, idea);
    await renderPanel(context);
    return idea;
  } catch (error) {
    throw new Error(redactSecrets(error && error.message ? error.message : String(error), s));
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function renderPanel(context) {
  const s = readSettings(context);
  const items = await loadHistory(context);
  const blocks = items.slice(-6).reverse().map(function (it) {
    const titleList = (it.titles || []).map(function (t) { return '<li>' + escapeHTML(t) + '</li>'; }).join('');
    return (
      '<div class="hcat-card">' +
        '<div><strong>' + escapeHTML(it.clipName) + '</strong> <span style="opacity:.65">(' + escapeHTML(it.source) + ')</span></div>' +
        '<ul style="margin:6px 0;padding-left:18px">' + titleList + '</ul>' +
        (it.hashtags ? '<div style="opacity:.8;font-size:11px">' + escapeHTML(it.hashtags) + '</div>' : '') +
      '</div>'
    );
  }).join('');

  await context.ui.setTabContent(
    TAB_ID,
    '<div class="hcat-wrap"><style>.hcat-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:12px}' +
    '.hcat-card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:8px;padding:10px;margin-top:8px}</style>' +
      '<div><strong>API:</strong> ' + escapeHTML(s.apiUrlValid && s.apiKey ? 'Configured' : 'Not configured (offline templates ready)') + ' &middot; <strong>Tone:</strong> ' + escapeHTML(s.tone) + '</div>' +
      (blocks || '<div style="opacity:.65;margin-top:10px">No title ideas generated yet.</div>') +
    '</div>'
  );
  return { count: items.length, apiConfigured: s.apiUrlValid && Boolean(s.apiKey) };
}

module.exports = {
  async onInit(context) {
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'AI Titles',
      icon: 'bot',
      actions: [
        { id: 'gen-api', label: 'Generate (API)', location: 'custom_tab', actionId: 'generate_latest', variant: 'primary' },
        { id: 'gen-local', label: 'Offline Ideas', location: 'custom_tab', actionId: 'generate_local_ideas', variant: 'accent' },
        { id: 'clear-hist', label: 'Clear', location: 'custom_tab', actionId: 'clear_history', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-ai-titles',
      label: 'AI Titles',
      icon: 'bot',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await renderPanel(context);
  },
  onClipSaved(clip, context) {
    lastClip = clip;
    const s = readSettings(context);
    if (!s.autoGenerate || !s.apiUrlValid || !s.apiKey) return;
    generateWithApi(clip, context).catch(function (err) {
      context.log('AI title generation error: ' + redactSecrets(err.message, s), 'error');
    });
  },
  async onAction(actionId, context) {
    const s = readSettings(context);
    if (actionId === 'generate_latest') {
      let target = lastClip;
      if (!target) {
        const list = await context.clips.list(1);
        target = list && list[0] ? list[0] : { name: 'Latest Highlight', duration: 15, type: 'instant_replay' };
      }
      return generateWithApi(target, context);
    }
    if (actionId === 'generate_local_ideas') {
      let target = lastClip;
      if (!target) {
        const list = await context.clips.list(1);
        target = list && list[0] ? list[0] : { name: 'Latest Highlight', duration: 15, type: 'instant_replay' };
      }
      const idea = buildLocalIdeas(target, s.tone);
      await saveIdea(context, idea);
      await renderPanel(context);
      return idea;
    }
    if (actionId === 'clear_history') {
      await context.storage.remove(HISTORY_KEY);
      return renderPanel(context);
    }
    if (actionId === 'refresh') return renderPanel(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
