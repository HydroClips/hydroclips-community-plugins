const TAB_ID = 'crosshair';
const OVERLAY_ID = 'crosshair-svg';
const STYLES = ['cross', 'dot', 'circle', 't-shape'];

let active = false;

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function sanitizeHex(color) {
  const s = String(color || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : '#00ffcc';
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const size = Number(raw.size);
  const thickness = Number(raw.thickness);
  const gap = Number(raw.gap);
  const opacity = Number(raw.opacity);
  const cx = Number(raw.centerX);
  const cy = Number(raw.centerY);
  return {
    style: STYLES.indexOf(raw.style) !== -1 ? raw.style : 'cross',
    color: sanitizeHex(raw.color),
    size: Number.isFinite(size) ? Math.max(8, Math.min(120, Math.round(size))) : 24,
    thickness: Number.isFinite(thickness) ? Math.max(1, Math.min(12, Math.round(thickness))) : 2,
    gap: Number.isFinite(gap) ? Math.max(0, Math.min(40, Math.round(gap))) : 4,
    opacity: Number.isFinite(opacity) ? Math.max(0.1, Math.min(1, opacity)) : 0.9,
    centerX: Number.isFinite(cx) ? Math.max(0, Math.round(cx)) : 960,
    centerY: Number.isFinite(cy) ? Math.max(0, Math.round(cy)) : 540,
    enabledOnStart: raw.enabledOnStart === true,
    shortcut: typeof raw.shortcut === 'string' && raw.shortcut.trim() ? raw.shortcut.trim() : 'Ctrl+Alt+X'
  };
}

function buildSvg(s) {
  const box = s.size * 2 + s.gap * 2 + 12;
  const c = box / 2;
  const half = s.size / 2;
  let shapes = '';
  if (s.style === 'dot') {
    shapes = '<circle cx="' + c + '" cy="' + c + '" r="' + Math.max(2, s.thickness * 1.4) + '" fill="' + s.color + '"/>';
  } else if (s.style === 'circle') {
    shapes =
      '<circle cx="' + c + '" cy="' + c + '" r="' + half + '" fill="none" stroke="' + s.color + '" stroke-width="' + s.thickness + '"/>' +
      '<circle cx="' + c + '" cy="' + c + '" r="1.5" fill="' + s.color + '"/>';
  } else {
    const lineAttrs = 'stroke="' + s.color + '" stroke-width="' + s.thickness + '" stroke-linecap="square"';
    if (s.style === 'cross') {
      shapes += '<line x1="' + c + '" y1="' + (c - s.gap - half) + '" x2="' + c + '" y2="' + (c - s.gap) + '" ' + lineAttrs + '/>';
    }
    shapes +=
      '<line x1="' + c + '" y1="' + (c + s.gap) + '" x2="' + c + '" y2="' + (c + s.gap + half) + '" ' + lineAttrs + '/>' +
      '<line x1="' + (c - s.gap - half) + '" y1="' + c + '" x2="' + (c - s.gap) + '" y2="' + c + '" ' + lineAttrs + '/>' +
      '<line x1="' + (c + s.gap) + '" y1="' + c + '" x2="' + (c + s.gap + half) + '" y2="' + c + '" ' + lineAttrs + '/>';
  }
  return {
    box,
    html:
      '<body style="margin:0;padding:0;background:transparent;overflow:hidden;display:grid;place-items:center">' +
        '<svg width="' + box + '" height="' + box + '" viewBox="0 0 ' + box + ' ' + box + '" xmlns="http://www.w3.org/2000/svg">' +
          shapes +
        '</svg>' +
      '</body>'
  };
}

async function applyOverlay(context) {
  if (!active) {
    await context.overlays.close(OVERLAY_ID);
    return;
  }
  const s = readSettings(context);
  const svg = buildSvg(s);
  await context.overlays.open(OVERLAY_ID, {
    x: Math.max(0, Math.round(s.centerX - svg.box / 2)),
    y: Math.max(0, Math.round(s.centerY - svg.box / 2)),
    width: svg.box,
    height: svg.box,
    clickThrough: true,
    opacity: s.opacity,
    html: svg.html
  });
}

async function renderPanel(context) {
  const s = readSettings(context);
  const preview = buildSvg(s).html.replace(/<body[^>]*>|<\/body>/g, '');
  const html =
    '<div class="hcx-wrap"><style>.hcx-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px}' +
    '.hcx-box{display:inline-grid;place-items:center;background:#0f172a;border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:14px;margin-top:8px}</style>' +
      '<div><strong>Active:</strong> ' + escapeHTML(active ? 'ON' : 'OFF') + ' &middot; <strong>Style:</strong> ' + escapeHTML(s.style) + ' &middot; <strong>Color:</strong> ' + escapeHTML(s.color) + '</div>' +
      '<div style="margin-top:4px;opacity:.8">Center: (' + escapeHTML(String(s.centerX)) + ', ' + escapeHTML(String(s.centerY)) + ') &middot; Hotkey: ' + escapeHTML(s.shortcut) + '</div>' +
      '<div class="hcx-box">' + preview + '</div>' +
    '</div>';
  await context.ui.setTabContent(TAB_ID, html);
  return { active, style: s.style, color: s.color };
}

async function toggle(context) {
  active = !active;
  await applyOverlay(context);
  await renderPanel(context);
  return { active };
}

async function cycleStyle(context) {
  const s = readSettings(context);
  const next = STYLES[(STYLES.indexOf(s.style) + 1) % STYLES.length];
  await context.saveConfig({ style: next });
  await applyOverlay(context);
  await renderPanel(context);
  return { style: next };
}

module.exports = {
  async onInit(context) {
    const s = readSettings(context);
    active = s.enabledOnStart;
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Crosshair',
      icon: 'zap',
      actions: [
        { id: 'toggle', label: 'Toggle Crosshair', location: 'custom_tab', actionId: 'toggle_crosshair', variant: 'primary' },
        { id: 'cycle', label: 'Cycle Style', location: 'custom_tab', actionId: 'cycle_style', variant: 'accent' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-crosshair',
      label: 'Crosshair',
      icon: 'zap',
      location: 'sidebar_actions',
      actionId: 'toggle_crosshair',
      openTabId: TAB_ID
    });
    await context.shortcuts.register('toggle-crosshair', s.shortcut);
    await context.tray.addItem('toggle-crosshair', 'Toggle Crosshair Overlay');
    await applyOverlay(context);
    await renderPanel(context);
  },
  async onShortcut(id, context) {
    if (id === 'toggle-crosshair') await toggle(context);
  },
  async onTrayClick(id, context) {
    if (id === 'toggle-crosshair') await toggle(context);
  },
  async onAction(actionId, context) {
    if (actionId === 'toggle_crosshair') return toggle(context);
    if (actionId === 'cycle_style') return cycleStyle(context);
    if (actionId === 'refresh') {
      await applyOverlay(context);
      return renderPanel(context);
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
