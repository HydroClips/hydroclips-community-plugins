const TAB_ID = 'clock-hud';
const OVERLAY_ID = 'session-clock-overlay';

let active = false;
let startedAtMs = Date.now();
let sessionClips = 0;
let tickTimer = null;

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const x = Number(raw.x);
  const y = Number(raw.y);
  const opacity = Number(raw.opacity);
  return {
    x: Number.isFinite(x) ? Math.max(0, Math.round(x)) : 24,
    y: Number.isFinite(y) ? Math.max(0, Math.round(y)) : 24,
    opacity: Number.isFinite(opacity) ? Math.max(0.2, Math.min(1, opacity)) : 0.85,
    use24Hour: raw.use24Hour !== false,
    showClipCount: raw.showClipCount !== false,
    enabledOnStart: raw.enabledOnStart === true,
    shortcut: typeof raw.shortcut === 'string' && raw.shortcut.trim() ? raw.shortcut.trim() : 'Ctrl+Alt+T'
  };
}

function formatClock(date, use24Hour) {
  let h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  if (use24Hour) return String(h).padStart(2, '0') + ':' + m + ':' + s;
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return h + ':' + m + ':' + s + ' ' + suffix;
}

function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function stopTimer() {
  if (tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

async function syncOverlay(context) {
  if (!active) {
    stopTimer();
    await context.overlays.close(OVERLAY_ID);
    return;
  }
  const s = readSettings(context);
  const clockStr = formatClock(new Date(), s.use24Hour);
  const elapsedStr = formatElapsed(Date.now() - startedAtMs);
  const clipPart = s.showClipCount ? ' &middot; Clips: ' + escapeHTML(String(sessionClips)) : '';
  await context.overlays.open(OVERLAY_ID, {
    x: s.x,
    y: s.y,
    width: 280,
    height: 46,
    clickThrough: true,
    opacity: s.opacity,
    html:
      '<body style="margin:0;background:transparent;overflow:hidden">' +
        '<div style="padding:10px 14px;border-radius:10px;background:rgba(15,23,42,.88);border:1px solid rgba(255,255,255,.16);color:#f8fafc;font:600 12px monospace;white-space:nowrap">' +
          escapeHTML(clockStr) + ' &middot; ' + escapeHTML(elapsedStr) + clipPart +
        '</div>' +
      '</body>'
  });
}

function startTimerIfActive(context) {
  stopTimer();
  if (!active) return;
  tickTimer = setInterval(function () {
    syncOverlay(context).catch(function () {});
  }, 1000);
}

async function renderPanel(context) {
  const s = readSettings(context);
  const html =
    '<div class="hcsc-wrap"><style>.hcsc-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px;line-height:1.6}</style>' +
      '<div><strong>Overlay:</strong> ' + escapeHTML(active ? 'ON' : 'OFF') + '</div>' +
      '<div><strong>Session Elapsed:</strong> <code>' + escapeHTML(formatElapsed(Date.now() - startedAtMs)) + '</code></div>' +
      '<div><strong>Session Clips:</strong> ' + escapeHTML(String(sessionClips)) + '</div>' +
      '<div><strong>Hotkey:</strong> ' + escapeHTML(s.shortcut) + '</div>' +
    '</div>';
  await context.ui.setTabContent(TAB_ID, html);
  return { active, sessionClips, elapsedMs: Date.now() - startedAtMs };
}

async function toggleClock(context) {
  active = !active;
  await syncOverlay(context);
  startTimerIfActive(context);
  await renderPanel(context);
  return { active };
}

module.exports = {
  async onInit(context) {
    const s = readSettings(context);
    startedAtMs = Date.now();
    active = s.enabledOnStart;
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Clock HUD',
      icon: 'radio',
      actions: [
        { id: 'toggle', label: 'Toggle Clock HUD', location: 'custom_tab', actionId: 'toggle_clock', variant: 'primary' },
        { id: 'reset', label: 'Reset Stopwatch', location: 'custom_tab', actionId: 'reset_stopwatch', variant: 'danger' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-clock-hud',
      label: 'Clock HUD',
      icon: 'radio',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await context.shortcuts.register('toggle-clock', s.shortcut);
    await syncOverlay(context);
    startTimerIfActive(context);
    await renderPanel(context);
  },
  async onClipSaved(_clip, context) {
    sessionClips++;
    await syncOverlay(context);
    await renderPanel(context);
  },
  async onShortcut(id, context) {
    if (id === 'toggle-clock') await toggleClock(context);
  },
  async onAction(actionId, context) {
    if (actionId === 'toggle_clock') return toggleClock(context);
    if (actionId === 'reset_stopwatch') {
      startedAtMs = Date.now();
      sessionClips = 0;
      await syncOverlay(context);
      return renderPanel(context);
    }
    if (actionId === 'refresh') {
      await syncOverlay(context);
      return renderPanel(context);
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
