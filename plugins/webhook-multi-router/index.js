const LOG_KEY = 'routerLog';
const LIMIT = 100;
const TAB_ID = 'webhook-router';
const DEADLINE_MS = 8000;

let busy = false;

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const formats = ['json', 'slack', 'ntfy'];
  const routes = [];
  for (let i = 1; i <= 3; i++) {
    const url = typeof raw['endpoint' + i + 'Url'] === 'string' ? raw['endpoint' + i + 'Url'].trim() : '';
    const name = typeof raw['endpoint' + i + 'Name'] === 'string' && raw['endpoint' + i + 'Name'].trim()
      ? raw['endpoint' + i + 'Name'].trim().slice(0, 40)
      : 'Route ' + i;
    if (/^https:\/\/[^\s]+$/i.test(url)) {
      routes.push({ name, url });
    }
  }
  return {
    autoSend: raw.autoSend === true,
    format: formats.indexOf(raw.format) !== -1 ? raw.format : 'json',
    routeEditedClips: raw.routeEditedClips !== false,
    routes
  };
}

function redactUrls(text, routes) {
  let msg = String(text || '');
  for (let i = 0; i < routes.length; i++) {
    msg = msg.split(routes[i].url).join('[REDACTED_URL]');
  }
  return msg;
}

function buildBody(clip, format, isTest) {
  const name = isTest ? 'HydroClips Router Test' : String(clip && clip.name || 'Unnamed');
  const type = isTest ? 'test' : String(clip && clip.type || 'manual');
  const dur = isTest ? 0 : (Number(clip && clip.duration) || 0);
  if (format === 'slack') {
    return {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'HydroClips [' + type + ']: ' + name + (dur ? ' (' + Math.round(dur) + 's)' : '') })
    };
  }
  if (format === 'ntfy') {
    return {
      headers: { 'Content-Type': 'text/plain', 'Title': 'HydroClips ' + type },
      body: name + (dur ? ' (' + Math.round(dur) + 's)' : '')
    };
  }
  return {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: isTest ? 'hydroclips-router-test' : 'clip-saved',
      id: isTest ? 'test' : String(clip && clip.id || ''),
      name,
      type,
      duration: dur,
      createdAt: String(clip && clip.createdAt || new Date().toISOString())
    })
  };
}

async function loadLog(context) {
  const entries = await context.storage.get(LOG_KEY, []);
  return Array.isArray(entries) ? entries : [];
}

async function dispatchAll(clip, context, isTest) {
  const s = readSettings(context);
  if (s.routes.length === 0) {
    throw new Error('Configure at least one valid HTTPS route URL first.');
  }
  if (busy) return { skipped: true };
  busy = true;
  const payload = buildBody(clip, s.format, isTest);
  const results = [];

  try {
    for (let i = 0; i < s.routes.length; i++) {
      const route = s.routes[i];
      let timer = null;
      try {
        const req = context.fetch(route.url, {
          method: 'POST',
          headers: payload.headers,
          body: payload.body
        });
        const deadline = new Promise(function (_, reject) {
          timer = setTimeout(function () { reject(new Error('Request wait exceeded 8 seconds')); }, DEADLINE_MS);
        });
        const resp = await Promise.race([req, deadline]);
        const ok = Boolean(resp && resp.ok);
        results.push({
          route: route.name,
          ok,
          status: resp && typeof resp.status === 'number' ? resp.status : 0,
          detail: ok ? 'Delivered' : 'HTTP ' + (resp ? resp.status : 0),
          timestamp: new Date().toISOString()
        });
      } catch (err) {
        results.push({
          route: route.name,
          ok: false,
          status: 0,
          detail: redactUrls(err && err.message ? err.message : String(err), s.routes),
          timestamp: new Date().toISOString()
        });
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    }
    const log = await loadLog(context);
    for (let j = 0; j < results.length; j++) log.push(results[j]);
    await context.storage.set(LOG_KEY, log.slice(-LIMIT));
    await renderPanel(context);
    return { sent: results.length, results };
  } finally {
    busy = false;
  }
}

async function renderPanel(context) {
  const s = readSettings(context);
  const log = await loadLog(context);
  const routeNames = s.routes.map(function (r) { return r.name; }).join(', ') || 'None configured';
  const rows = log.slice(-10).reverse().map(function (e) {
    return '<tr><td>' + escapeHTML(e.route) + '</td><td>' + escapeHTML(e.ok ? 'OK (' + e.status + ')' : 'ERR') + '</td><td>' + escapeHTML(e.detail) + '</td></tr>';
  }).join('');

  await context.ui.setTabContent(
    TAB_ID,
    '<div class="hcwr-wrap"><style>.hcwr-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:12px}' +
    '.hcwr-tbl{width:100%;border-collapse:collapse;margin-top:8px}' +
    '.hcwr-tbl th,.hcwr-tbl td{text-align:left;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08)}</style>' +
      '<div><strong>Active Routes:</strong> ' + escapeHTML(routeNames) + ' &middot; <strong>Format:</strong> ' + escapeHTML(s.format) + '</div>' +
      '<div style="opacity:.7;margin-top:4px">URLs are never displayed or stored in logs.</div>' +
      '<table class="hcwr-tbl"><thead><tr><th>Route</th><th>Status</th><th>Detail</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="3" style="opacity:.65;text-align:center">No deliveries yet.</td></tr>') +
      '</tbody></table>' +
    '</div>'
  );
  return { routes: s.routes.length, deliveries: log.length };
}

module.exports = {
  async onInit(context) {
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Webhook Router',
      icon: 'cloud',
      actions: [
        { id: 'test-routes', label: 'Test All Routes', location: 'custom_tab', actionId: 'test_routes', variant: 'primary' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' },
        { id: 'clear-log', label: 'Clear Log', location: 'custom_tab', actionId: 'clear_log', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-webhook-router',
      label: 'Webhook Router',
      icon: 'cloud',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await renderPanel(context);
  },
  onClipSaved(clip, context) {
    const s = readSettings(context);
    if (!s.autoSend || s.routes.length === 0) return;
    if (clip && clip.sourceClipId && !s.routeEditedClips) return;
    dispatchAll(clip, context, false).catch(function (err) {
      context.log('Webhook router error: ' + redactUrls(err.message, s.routes), 'error');
    });
  },
  async onAction(actionId, context) {
    if (actionId === 'test_routes') return dispatchAll(null, context, true);
    if (actionId === 'clear_log') {
      await context.storage.remove(LOG_KEY);
      return renderPanel(context);
    }
    if (actionId === 'refresh') return renderPanel(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
