const AUDIT_KEY = 'audioAudit';
const LIMIT = 100;
const TAB_ID = 'audio-inspector';

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  return {
    requireMicrophone: raw.requireMicrophone === true,
    requireSystemAudio: raw.requireSystemAudio === true,
    warnOnZeroGain: raw.warnOnZeroGain !== false,
    showAlertNotifications: raw.showAlertNotifications !== false
  };
}

function inspectClip(clip, settings) {
  const tracks = Array.isArray(clip && clip.audioTracks) ? clip.audioTracks : [];
  const roles = tracks.map(function (t) { return String(t && t.role || ''); });
  const hasMic = roles.indexOf('microphone') !== -1 || roles.indexOf('mix') !== -1;
  const hasSystem = roles.indexOf('system') !== -1 || roles.indexOf('mix') !== -1;
  const issues = [];

  if (tracks.length === 0) {
    issues.push('No audioTracks metadata');
  } else {
    if (settings.requireMicrophone && !hasMic) issues.push('Missing microphone track');
    if (settings.requireSystemAudio && !hasSystem) issues.push('Missing system audio track');
  }

  if (settings.warnOnZeroGain && clip && clip.edit && typeof clip.edit === 'object') {
    if (settings.requireMicrophone && Number(clip.edit.microphoneGain) === 0 && Number(clip.edit.mixedGain) === 0) {
      issues.push('Microphone muted in edit');
    }
    if (settings.requireSystemAudio && Number(clip.edit.systemGain) === 0 && Number(clip.edit.mixedGain) === 0) {
      issues.push('System audio muted in edit');
    }
  }

  return {
    id: String(clip && clip.id || ''),
    name: String(clip && clip.name || 'Unnamed'),
    trackCount: tracks.length,
    roles: roles.filter(Boolean).join(', ') || 'none',
    ok: issues.length === 0,
    issues,
    checkedAt: new Date().toISOString()
  };
}

async function loadAudit(context) {
  const items = await context.storage.get(AUDIT_KEY, []);
  return Array.isArray(items) ? items : [];
}

async function renderPanel(context) {
  const items = await loadAudit(context);
  const passed = items.filter(function (x) { return x.ok; }).length;
  const warned = items.length - passed;
  const rows = items.slice(-15).reverse().map(function (item) {
    const status = item.ok ? 'OK' : 'WARN: ' + item.issues.join('; ');
    return (
      '<tr>' +
        '<td>' + escapeHTML(item.name) + '</td>' +
        '<td>' + escapeHTML(String(item.trackCount) + ' (' + item.roles + ')') + '</td>' +
        '<td>' + escapeHTML(status) + '</td>' +
      '</tr>'
    );
  }).join('');

  await context.ui.setTabContent(
    TAB_ID,
    '<div class="hcai-wrap"><style>.hcai-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:12px}' +
    '.hcai-tbl{width:100%;border-collapse:collapse;margin-top:8px}' +
    '.hcai-tbl th,.hcai-tbl td{text-align:left;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08)}</style>' +
      '<div><strong>Inspected:</strong> ' + escapeHTML(String(items.length)) + ' &middot; <strong>OK:</strong> ' + escapeHTML(String(passed)) + ' &middot; <strong>Warnings:</strong> ' + escapeHTML(String(warned)) + '</div>' +
      '<table class="hcai-tbl"><thead><tr><th>Clip</th><th>Tracks</th><th>Status</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="3" style="opacity:.65;text-align:center">No clips inspected yet.</td></tr>') +
      '</tbody></table>' +
    '</div>'
  );
  return { total: items.length, passed, warned };
}

module.exports = {
  async onInit(context) {
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Audio Inspector',
      icon: 'sliders',
      actions: [
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'primary' },
        { id: 'clear-audit', label: 'Clear Audit', location: 'custom_tab', actionId: 'clear_audit', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-audio-inspector',
      label: 'Audio Inspector',
      icon: 'sliders',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await renderPanel(context);
  },
  async onClipSaved(clip, context) {
    const settings = readSettings(context);
    const result = inspectClip(clip, settings);
    const items = await loadAudit(context);
    items.push(result);
    await context.storage.set(AUDIT_KEY, items.slice(-LIMIT));
    await renderPanel(context);
    if (!result.ok) {
      context.log('Audio warning on ' + result.name + ': ' + result.issues.join('; '), 'warn');
      if (settings.showAlertNotifications) {
        await context.showNotification('Audio Inspector', result.name + ': ' + result.issues.join(', '), 'info');
      }
    }
  },
  async onAction(actionId, context) {
    if (actionId === 'refresh') return renderPanel(context);
    if (actionId === 'clear_audit') {
      await context.storage.remove(AUDIT_KEY);
      return renderPanel(context);
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
