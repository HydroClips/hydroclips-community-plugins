const COUNT_KEY = 'breaksTaken';
const TAB_ID = 'break-reminder';
const OVERLAY_ID = 'break-banner';

let running = false;
let intervalHandle = null;
let bannerTimer = null;

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const intervalMin = Number(raw.intervalMinutes);
  const bannerSec = Number(raw.bannerSeconds);
  return {
    intervalMinutes: Number.isFinite(intervalMin) ? Math.max(1, Math.min(240, Math.round(intervalMin))) : 45,
    bannerSeconds: Number.isFinite(bannerSec) ? Math.max(2, Math.min(30, Math.round(bannerSec))) : 8,
    showOverlayBanner: raw.showOverlayBanner !== false,
    autoStart: raw.autoStart === true,
    customMessage: typeof raw.customMessage === 'string' && raw.customMessage.trim()
      ? raw.customMessage.trim().slice(0, 140)
      : 'Time to stretch and drink water!',
    shortcut: typeof raw.shortcut === 'string' && raw.shortcut.trim() ? raw.shortcut.trim() : 'Ctrl+Alt+B'
  };
}

function stopLoop() {
  if (intervalHandle !== null) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
  running = false;
}

async function triggerReminder(context) {
  const s = readSettings(context);
  const count = Number(await context.storage.get(COUNT_KEY, 0)) + 1;
  await context.storage.set(COUNT_KEY, count);
  await context.showNotification('Break & Hydration', s.customMessage, 'info');

  if (s.showOverlayBanner) {
    if (bannerTimer !== null) clearTimeout(bannerTimer);
    await context.overlays.open(OVERLAY_ID, {
      x: 720,
      y: 36,
      width: 480,
      height: 64,
      clickThrough: true,
      opacity: 0.95,
      html:
        '<body style="margin:0;background:transparent;overflow:hidden">' +
          '<div style="padding:14px 18px;border-radius:12px;background:rgba(14,116,144,.94);border:1px solid rgba(103,232,249,.6);color:#fff;font:700 14px system-ui,sans-serif;text-align:center">' +
            escapeHTML(s.customMessage) +
          '</div>' +
        '</body>'
    });
    bannerTimer = setTimeout(function () {
      bannerTimer = null;
      context.overlays.close(OVERLAY_ID).catch(function () {});
    }, s.bannerSeconds * 1000);
  }
  await renderPanel(context);
  return { count, message: s.customMessage };
}

function startLoop(context) {
  stopLoop();
  const s = readSettings(context);
  running = true;
  intervalHandle = setInterval(function () {
    triggerReminder(context).catch(function () {});
  }, s.intervalMinutes * 60 * 1000);
}

async function renderPanel(context) {
  const s = readSettings(context);
  const count = Number(await context.storage.get(COUNT_KEY, 0));
  await context.ui.setTabContent(
    TAB_ID,
    '<div class="hcbr-wrap"><style>.hcbr-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px;line-height:1.6}</style>' +
      '<div><strong>Timer:</strong> ' + escapeHTML(running ? 'Running' : 'Stopped') + '</div>' +
      '<div><strong>Interval:</strong> ' + escapeHTML(String(s.intervalMinutes)) + ' min &middot; <strong>Hotkey:</strong> ' + escapeHTML(s.shortcut) + '</div>' +
      '<div><strong>Reminders sent:</strong> ' + escapeHTML(String(count)) + '</div>' +
      '<div><strong>Message:</strong> ' + escapeHTML(s.customMessage) + '</div>' +
    '</div>'
  );
  return { running, count, intervalMinutes: s.intervalMinutes };
}

async function toggleTimer(context) {
  if (running) stopLoop();
  else startLoop(context);
  await renderPanel(context);
  await context.showNotification('Break & Hydration', running ? 'Reminder timer started.' : 'Reminder timer stopped.', 'info');
  return { running };
}

module.exports = {
  async onInit(context) {
    const s = readSettings(context);
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Break Timer',
      icon: 'refresh',
      actions: [
        { id: 'toggle-timer', label: 'Start / Stop', location: 'custom_tab', actionId: 'toggle_timer', variant: 'primary' },
        { id: 'trigger-now', label: 'Test Reminder', location: 'custom_tab', actionId: 'trigger_now', variant: 'accent' },
        { id: 'reset-count', label: 'Reset Count', location: 'custom_tab', actionId: 'reset_count', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-break-timer',
      label: 'Break Timer',
      icon: 'refresh',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await context.shortcuts.register('toggle-break-timer', s.shortcut);
    await context.tray.addItem('toggle-break-timer', 'Toggle Break Reminder');
    if (s.autoStart) startLoop(context);
    await renderPanel(context);
  },
  async onShortcut(id, context) {
    if (id === 'toggle-break-timer') await toggleTimer(context);
  },
  async onTrayClick(id, context) {
    if (id === 'toggle-break-timer') await toggleTimer(context);
  },
  async onAction(actionId, context) {
    if (actionId === 'toggle_timer') return toggleTimer(context);
    if (actionId === 'trigger_now') return triggerReminder(context);
    if (actionId === 'reset_count') {
      await context.storage.set(COUNT_KEY, 0);
      return renderPanel(context);
    }
    if (actionId === 'refresh') return renderPanel(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
