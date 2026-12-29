const LOG_KEY = 'deliveryLog';
const LOG_LIMIT = 100;
const TAB_ID = 'discord-status';
const DISCORD_WEBHOOK_RE = /^https:\/\/(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/;
const REQUEST_DEADLINE_MS = 8000;

let busy = false;
let lastStatus = 'No deliveries yet.';

function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const minDur = Number(raw.minDurationSeconds);
  const webhookUrl = typeof raw.webhookUrl === 'string' ? raw.webhookUrl.trim() : '';
  const botUsername = typeof raw.botUsername === 'string' && raw.botUsername.trim()
    ? raw.botUsername.trim().slice(0, 80)
    : 'HydroClips';
  return {
    webhookUrl,
    webhookValid: DISCORD_WEBHOOK_RE.test(webhookUrl),
    autoSend: raw.autoSend === true,
    includeScreenshots: raw.includeScreenshots === true,
    includeEdited: raw.includeEdited !== false,
    minDurationSeconds: Number.isFinite(minDur) && minDur >= 0 ? minDur : 0,
    botUsername
  };
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + ' MB';
  if (b >= 1024) return (b / 1024).toFixed(1) + ' KB';
  return Math.floor(b) + ' B';
}

function sanitizeErrorText(text, webhookUrl) {
  let msg = String(text || 'Unknown error');
  if (webhookUrl) msg = msg.split(webhookUrl).join('[REDACTED_WEBHOOK_URL]');
  return msg.replace(/https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+/gi, '[REDACTED_WEBHOOK_URL]');
}

async function loadDeliveryLog(context) {
  const entries = await context.storage.get(LOG_KEY, []);
  return Array.isArray(entries) ? entries : [];
}

async function appendDelivery(context, entry) {
  const entries = await loadDeliveryLog(context);
  entries.push(entry);
  await context.storage.set(LOG_KEY, entries.slice(-LOG_LIMIT));
}

async function renderPanel(context) {
  const settings = readSettings(context);
  const logEntries = await loadDeliveryLog(context);
  const recent = logEntries.slice(-10).reverse();

  let stateBadge = '<span class="hcdn-pill hcdn-off">Not configured</span>';
  if (settings.webhookUrl && !settings.webhookValid) {
    stateBadge = '<span class="hcdn-pill hcdn-err">Invalid webhook format</span>';
  } else if (settings.webhookValid && settings.autoSend) {
    stateBadge = '<span class="hcdn-pill hcdn-ok">Configured (Auto-send ON)</span>';
  } else if (settings.webhookValid) {
    stateBadge = '<span class="hcdn-pill hcdn-idle">Configured (Auto-send OFF)</span>';
  }

  let rowsHtml = '';
  if (recent.length === 0) {
    rowsHtml = '<tr><td colspan="4" class="hcdn-empty">No deliveries recorded.</td></tr>';
  } else {
    for (let i = 0; i < recent.length; i++) {
      const e = recent[i];
      rowsHtml +=
        '<tr>' +
          '<td>' + escapeHTML(e.timestamp) + '</td>' +
          '<td>' + escapeHTML(e.clipName) + '</td>' +
          '<td>' + escapeHTML(e.ok ? 'OK (' + e.status + ')' : 'ERR') + '</td>' +
          '<td>' + escapeHTML(e.detail || '') + '</td>' +
        '</tr>';
    }
  }

  const html =
    '<div class="hcdn-wrap">' +
      '<style>' +
        '.hcdn-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb}' +
        '.hcdn-pill{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600}' +
        '.hcdn-ok{background:rgba(16,185,129,.2);color:#6ee7b7}' +
        '.hcdn-idle{background:rgba(59,130,246,.2);color:#93c5fd}' +
        '.hcdn-off{background:rgba(156,163,175,.2);color:#d1d5db}' +
        '.hcdn-err{background:rgba(239,68,68,.2);color:#fca5a5}' +
        '.hcdn-meta{margin:10px 0;font-size:12px;opacity:.85;line-height:1.5}' +
        '.hcdn-tbl{width:100%;border-collapse:collapse;font-size:12px;margin-top:8px}' +
        '.hcdn-tbl th,.hcdn-tbl td{text-align:left;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08)}' +
        '.hcdn-empty{opacity:.65;text-align:center}' +
      '</style>' +
      '<div>' + stateBadge + '</div>' +
      '<div class="hcdn-meta">' +
        '<div><strong>Last status:</strong> ' + escapeHTML(lastStatus) + '</div>' +
        '<div><strong>Total logged deliveries:</strong> ' + escapeHTML(String(logEntries.length)) + '</div>' +
        '<div><strong>Min duration:</strong> ' + escapeHTML(String(settings.minDurationSeconds)) + 's &middot; <strong>Screenshots:</strong> ' + escapeHTML(settings.includeScreenshots ? 'ON' : 'OFF') + '</div>' +
        '<div style="opacity:.7;margin-top:4px">Webhook URL is never displayed or written to logs.</div>' +
      '</div>' +
      '<table class="hcdn-tbl"><thead><tr><th>Time</th><th>Clip</th><th>Status</th><th>Detail</th></tr></thead><tbody>' +
        rowsHtml +
      '</tbody></table>' +
    '</div>';

  await context.ui.setTabContent(TAB_ID, html);
  return {
    configured: settings.webhookValid,
    autoSend: settings.autoSend,
    totalDeliveries: logEntries.length,
    busy
  };
}

function buildEmbedPayload(clip, settings, isTest) {
  if (isTest) {
    return {
      username: settings.botUsername,
      embeds: [{
        title: 'HydroClips Webhook Test',
        description: 'Discord Clip Notifier v2.0.0 is configured and reachable.',
        color: 3447003,
        timestamp: new Date().toISOString()
      }]
    };
  }
  const fields = [
    { name: 'Type', value: String(clip.sourceClipId ? clip.type + ' (edited)' : (clip.type || 'manual')), inline: true },
    { name: 'Duration', value: clip.type === 'screenshot' ? 'Screenshot' : formatDuration(clip.duration), inline: true },
    { name: 'Size', value: formatBytes(clip.size), inline: true }
  ];
  if (clip.driveLink && /^https:\/\//i.test(String(clip.driveLink))) {
    fields.push({ name: 'Cloud Link', value: String(clip.driveLink), inline: false });
  }
  return {
    username: settings.botUsername,
    embeds: [{
      title: String(clip.name || clip.id || 'New HydroClips Capture').slice(0, 250),
      color: clip.type === 'instant_replay' ? 10181046 : (clip.type === 'screenshot' ? 3066993 : 15105570),
      fields,
      timestamp: String(clip.createdAt || new Date().toISOString())
    }]
  };
}

async function sendWebhook(clip, context, isTest) {
  const settings = readSettings(context);
  if (!settings.webhookValid) {
    throw new Error('Configure a valid HTTPS Discord webhook URL first.');
  }
  if (busy) {
    context.log('Previous webhook request is still pending; skipped.', 'warn');
    return { skipped: true };
  }

  busy = true;
  let timer = null;
  const clipLabel = isTest ? 'Test Webhook' : String((clip && (clip.name || clip.id)) || 'Unnamed');

  try {
    const payload = buildEmbedPayload(clip || {}, settings, isTest);
    const requestPromise = context.fetch(settings.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(
      function (response) { busy = false; return response; },
      function (error) { busy = false; throw error; }
    );

    const deadlinePromise = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        reject(new Error('Request wait exceeded 8 seconds; the request may still be pending.'));
      }, REQUEST_DEADLINE_MS);
    });

    const response = await Promise.race([requestPromise, deadlinePromise]);
    const status = response && typeof response.status === 'number' ? response.status : 0;

    if (!response || !response.ok) {
      const errMsg = 'HTTP ' + status;
      lastStatus = 'Failed (' + errMsg + ')';
      await appendDelivery(context, { timestamp: new Date().toISOString(), clipName: clipLabel, ok: false, status, detail: errMsg });
      await renderPanel(context);
      throw new Error(errMsg);
    }

    lastStatus = 'Delivered (' + status + ')';
    await appendDelivery(context, { timestamp: new Date().toISOString(), clipName: clipLabel, ok: true, status, detail: 'Metadata delivered' });
    await renderPanel(context);
    context.log('Discord notification delivered for ' + clipLabel, 'success');
    return { ok: true, status };
  } catch (error) {
    const safeMessage = sanitizeErrorText(error && error.message ? error.message : String(error), settings.webhookUrl);
    if (!lastStatus.startsWith('Failed')) {
      lastStatus = 'Failed (' + safeMessage + ')';
      try {
        await appendDelivery(context, { timestamp: new Date().toISOString(), clipName: clipLabel, ok: false, status: 0, detail: safeMessage });
        await renderPanel(context);
      } catch (_) {}
    }
    throw new Error(safeMessage);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function handleCapture(clip, context, isScreenshot) {
  const settings = readSettings(context);
  if (!settings.autoSend || !settings.webhookValid) return;
  if (isScreenshot && !settings.includeScreenshots) return;
  if (clip && clip.sourceClipId && !settings.includeEdited) return;
  const dur = Number(clip && clip.duration);
  if (!isScreenshot && settings.minDurationSeconds > 0 && (!Number.isFinite(dur) || dur < settings.minDurationSeconds)) {
    context.log('Skipped webhook: duration below minimum threshold.', 'info');
    return;
  }
  sendWebhook(clip, context, false).catch(function (error) {
    context.log('Discord webhook error: ' + sanitizeErrorText(error.message, settings.webhookUrl), 'error');
  });
}

module.exports = {
  async onInit(context) {
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Discord Notifier',
      icon: 'cloud',
      actions: [
        { id: 'test-webhook', label: 'Test Webhook', location: 'custom_tab', actionId: 'test_webhook', variant: 'primary' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' },
        { id: 'clear-log', label: 'Clear Log', location: 'custom_tab', actionId: 'clear_log', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-discord-notifier',
      label: 'Discord Notifier',
      icon: 'cloud',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await renderPanel(context);
  },
  onClipSaved(clip, context) {
    handleCapture(clip, context, false);
  },
  onScreenshot(clip, context) {
    handleCapture(clip, context, true);
  },
  async onAction(actionId, context) {
    if (actionId === 'refresh') return renderPanel(context);
    if (actionId === 'test_webhook') return sendWebhook(null, context, true);
    if (actionId === 'clear_log') {
      await context.storage.remove(LOG_KEY);
      lastStatus = 'Log cleared.';
      const result = await renderPanel(context);
      await context.showNotification('Discord Notifier', 'Delivery log cleared.', 'info');
      return result;
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
