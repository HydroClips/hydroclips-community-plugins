const TAB_ID = 'rec-hud';
const OVERLAY_ID = 'rec-hud-overlay';

let hudEnabled = true;
let isRecording = false;
let recStartedAt = null;
let recTimer = null;
let flashTimer = null;
let flashText = '';

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const corners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  const opacity = Number(raw.opacity);
  return {
    corner: corners.indexOf(raw.corner) !== -1 ? raw.corner : 'top-right',
    opacity: Number.isFinite(opacity) ? Math.max(0.2, Math.min(1, opacity)) : 0.9,
    showWhenIdle: raw.showWhenIdle === true,
    shortcut: typeof raw.shortcut === 'string' && raw.shortcut.trim() ? raw.shortcut.trim() : 'Ctrl+Alt+H'
  };
}

function cornerCoords(corner) {
  if (corner === 'top-left') return { x: 24, y: 24 };
  if (corner === 'bottom-left') return { x: 24, y: 980 };
  if (corner === 'bottom-right') return { x: 1640, y: 980 };
  return { x: 1640, y: 24 };
}

function formatTimer(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function buildOverlayHtml(text, dotColor) {
  return (
    '<body style="margin:0;overflow:hidden;background:transparent">' +
      '<div style="display:flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;' +
      'background:rgba(15,23,42,.88);border:1px solid rgba(255,255,255,.16);color:#f8fafc;' +
      'font:700 13px system-ui,sans-serif;letter-spacing:.03em">' +
        '<span style="width:10px;height:10px;border-radius:50%;background:' + dotColor + ';display:inline-block"></span>' +
        '<span>' + escapeHTML(text) + '</span>' +
      '</div>' +
    '</body>'
  );
}

async function syncOverlay(context) {
  const settings = readSettings(context);
  const shouldShow = hudEnabled && (isRecording || Boolean(flashText) || settings.showWhenIdle);
  if (!shouldShow) {
    await context.overlays.close(OVERLAY_ID);
    return;
  }
  const pos = cornerCoords(settings.corner);
  let text = 'HYDRO READY';
  let dot = '#64748b';
  if (flashText) {
    text = flashText;
    dot = '#22c55e';
  } else if (isRecording) {
    text = 'REC ' + formatTimer(Date.now() - (recStartedAt || Date.now()));
    dot = '#ef4444';
  }
  await context.overlays.open(OVERLAY_ID, {
    x: pos.x,
    y: pos.y,
    width: 220,
    height: 44,
    clickThrough: true,
    opacity: settings.opacity,
    html: buildOverlayHtml(text, dot)
  });
}

function stopRecTimer() {
  if (recTimer !== null) {
    clearInterval(recTimer);
    recTimer = null;
  }
}

async function renderPanel(context) {
  const settings = readSettings(context);
  const status = isRecording ? 'Recording active' : (flashText || 'Idle');
  const html =
    '<div class="hclh-wrap"><style>.hclh-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px;line-height:1.6}</style>' +
      '<div><strong>HUD enabled:</strong> ' + escapeHTML(hudEnabled ? 'Yes' : 'No') + '</div>' +
      '<div><strong>Status:</strong> ' + escapeHTML(status) + '</div>' +
      '<div><strong>Corner:</strong> ' + escapeHTML(settings.corner) + ' &middot; <strong>Hotkey:</strong> ' + escapeHTML(settings.shortcut) + '</div>' +
      '<div style="opacity:.75;margin-top:6px">Click-through overlay — mouse clicks pass straight to your game.</div>' +
    '</div>';
  await context.ui.setTabContent(TAB_ID, html);
  return { hudEnabled, isRecording, status };
}

async function triggerFlash(context, text) {
  flashText = text;
  if (flashTimer !== null) clearTimeout(flashTimer);
  await syncOverlay(context);
  await renderPanel(context);
  flashTimer = setTimeout(function () {
    flashTimer = null;
    flashText = '';
    syncOverlay(context).catch(function () {});
    renderPanel(context).catch(function () {});
  }, 2500);
}

async function toggleHud(context) {
  hudEnabled = !hudEnabled;
  await context.storage.set('hudEnabled', hudEnabled);
  await syncOverlay(context);
  await renderPanel(context);
  await context.showNotification('Live REC HUD', hudEnabled ? 'HUD enabled' : 'HUD hidden', 'info');
  return { hudEnabled };
}

module.exports = {
  async onInit(context) {
    const settings = readSettings(context);
    hudEnabled = (await context.storage.get('hudEnabled', true)) !== false;
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'REC HUD',
      icon: 'camera',
      actions: [
        { id: 'toggle-hud', label: 'Toggle HUD', location: 'custom_tab', actionId: 'toggle_hud', variant: 'primary' },
        { id: 'test-flash', label: 'Test Saved Flash', location: 'custom_tab', actionId: 'test_flash', variant: 'accent' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-rec-hud',
      label: 'REC HUD',
      icon: 'camera',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await context.shortcuts.register('toggle-hud', settings.shortcut);
    await context.tray.addItem('toggle-hud', 'Toggle REC HUD');
    await syncOverlay(context);
    await renderPanel(context);
  },
  async onRecordingStart(context) {
    isRecording = true;
    recStartedAt = Date.now();
    stopRecTimer();
    recTimer = setInterval(function () {
      syncOverlay(context).catch(function () {});
    }, 1000);
    await syncOverlay(context);
    await renderPanel(context);
  },
  async onRecordingStop(context) {
    isRecording = false;
    recStartedAt = null;
    stopRecTimer();
    await syncOverlay(context);
    await renderPanel(context);
  },
  async onClipSaved(clip, context) {
    const label = clip && clip.type === 'instant_replay' ? 'REPLAY SAVED' : 'CLIP SAVED';
    await triggerFlash(context, label);
  },
  async onShortcut(id, context) {
    if (id === 'toggle-hud') await toggleHud(context);
  },
  async onTrayClick(id, context) {
    if (id === 'toggle-hud') await toggleHud(context);
  },
  async onAction(actionId, context) {
    if (actionId === 'toggle_hud') return toggleHud(context);
    if (actionId === 'test_flash') {
      await triggerFlash(context, 'REPLAY SAVED');
      return { flashed: true };
    }
    if (actionId === 'refresh') {
      await syncOverlay(context);
      return renderPanel(context);
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
