const DATA_KEY = 'goalState';
const TAB_ID = 'clip-goal';
const OVERLAY_ID = 'goal-hud';

let overlayVisible = false;

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function yesterdayKey() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const target = Number(raw.dailyTarget);
  return {
    dailyTarget: Number.isFinite(target) && target >= 1 ? Math.min(500, Math.floor(target)) : 5,
    excludeEditedClips: raw.excludeEditedClips !== false,
    showOverlay: raw.showOverlay === true
  };
}

async function loadState(context) {
  const raw = await context.storage.get(DATA_KEY, null);
  if (!raw || typeof raw !== 'object') {
    return { date: todayKey(), count: 0, streak: 0, lastCompletedDate: '' };
  }
  if (raw.date !== todayKey()) {
    return { date: todayKey(), count: 0, streak: Number(raw.streak) || 0, lastCompletedDate: String(raw.lastCompletedDate || '') };
  }
  return {
    date: String(raw.date),
    count: Math.max(0, Number(raw.count) || 0),
    streak: Math.max(0, Number(raw.streak) || 0),
    lastCompletedDate: String(raw.lastCompletedDate || '')
  };
}

async function syncOverlay(context, state, target) {
  if (!overlayVisible) {
    await context.overlays.close(OVERLAY_ID);
    return;
  }
  const pct = Math.min(100, Math.round((state.count / target) * 100));
  await context.overlays.open(OVERLAY_ID, {
    x: 24,
    y: 80,
    width: 240,
    height: 54,
    clickThrough: true,
    opacity: 0.9,
    html:
      '<body style="margin:0;background:transparent;overflow:hidden">' +
        '<div style="padding:8px 12px;border-radius:10px;background:rgba(15,23,42,.88);border:1px solid rgba(255,255,255,.15);color:#f8fafc;font:600 12px system-ui,sans-serif">' +
          '<div>Goal: ' + state.count + ' / ' + target + ' &middot; Streak: ' + state.streak + 'd</div>' +
          '<div style="height:6px;background:rgba(255,255,255,.15);border-radius:999px;margin-top:6px;overflow:hidden">' +
            '<div style="width:' + pct + '%;height:100%;background:#10b981"></div>' +
          '</div>' +
        '</div>' +
      '</body>'
  });
}

async function renderPanel(context) {
  const s = readSettings(context);
  const state = await loadState(context);
  const pct = Math.min(100, Math.round((state.count / s.dailyTarget) * 100));
  await context.ui.setTabContent(
    TAB_ID,
    '<div class="hcg-wrap"><style>.hcg-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px;line-height:1.6}' +
    '.hcg-bar{height:10px;background:rgba(255,255,255,.12);border-radius:999px;overflow:hidden;margin:8px 0}' +
    '.hcg-fill{height:100%;background:#10b981;width:' + pct + '%}</style>' +
      '<div><strong>Today (' + escapeHTML(state.date) + '):</strong> ' + escapeHTML(state.count + ' / ' + s.dailyTarget) + ' (' + escapeHTML(String(pct)) + '%)</div>' +
      '<div class="hcg-bar"><div class="hcg-fill"></div></div>' +
      '<div><strong>Current Streak:</strong> ' + escapeHTML(String(state.streak)) + ' day(s)</div>' +
      '<div><strong>Overlay HUD:</strong> ' + escapeHTML(overlayVisible ? 'ON' : 'OFF') + '</div>' +
    '</div>'
  );
  return { count: state.count, target: s.dailyTarget, streak: state.streak, pct };
}

module.exports = {
  async onInit(context) {
    const s = readSettings(context);
    overlayVisible = s.showOverlay;
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Daily Goal',
      icon: 'sparkles',
      actions: [
        { id: 'toggle-overlay', label: 'Toggle HUD', location: 'custom_tab', actionId: 'toggle_overlay', variant: 'primary' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' },
        { id: 'reset-today', label: 'Reset Today', location: 'custom_tab', actionId: 'reset_today', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-goal',
      label: 'Daily Goal',
      icon: 'sparkles',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    const state = await loadState(context);
    await syncOverlay(context, state, s.dailyTarget);
    await renderPanel(context);
  },
  async onClipSaved(clip, context) {
    const s = readSettings(context);
    if (s.excludeEditedClips && clip && clip.sourceClipId) return;
    const state = await loadState(context);
    state.count += 1;
    let reachedNow = false;
    if (state.count === s.dailyTarget && state.lastCompletedDate !== state.date) {
      state.streak = state.lastCompletedDate === yesterdayKey() ? state.streak + 1 : 1;
      state.lastCompletedDate = state.date;
      reachedNow = true;
    }
    await context.storage.set(DATA_KEY, state);
    await syncOverlay(context, state, s.dailyTarget);
    await renderPanel(context);
    if (reachedNow) {
      await context.showNotification('Daily Clip Goal', 'Goal reached (' + s.dailyTarget + ' clips)! Streak: ' + state.streak + ' day(s).', 'success');
    }
  },
  async onAction(actionId, context) {
    const s = readSettings(context);
    if (actionId === 'toggle_overlay') {
      overlayVisible = !overlayVisible;
      const state = await loadState(context);
      await syncOverlay(context, state, s.dailyTarget);
      await renderPanel(context);
      return { overlayVisible };
    }
    if (actionId === 'reset_today') {
      const state = await loadState(context);
      state.count = 0;
      await context.storage.set(DATA_KEY, state);
      await syncOverlay(context, state, s.dailyTarget);
      return renderPanel(context);
    }
    if (actionId === 'refresh') return renderPanel(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
