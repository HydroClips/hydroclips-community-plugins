const MARKERS_KEY = 'markers';
const SESSION_KEY = 'sessionStartedAtMs';
const LIMIT = 500;
const TAB_ID = 'markers';
const TOAST_OVERLAY_ID = 'marker-toast';
const EXPORT_WINDOW_ID = 'markers-export';

let toastTimer = null;

function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

function csvCell(value) {
  const str = String(value == null ? '' : value);
  if (/[",\r\n]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
  return str;
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const fps = Number(raw.fps);
  const label = typeof raw.defaultMarkerLabel === 'string' && raw.defaultMarkerLabel.trim()
    ? raw.defaultMarkerLabel.trim().slice(0, 80)
    : 'Highlight';
  const shortcut = typeof raw.shortcut === 'string' && raw.shortcut.trim() ? raw.shortcut.trim() : 'Ctrl+Alt+M';
  return {
    autoMarkClips: raw.autoMarkClips === true,
    autoMarkScreenshots: raw.autoMarkScreenshots === true,
    defaultMarkerLabel: label,
    fps: Number.isFinite(fps) && fps >= 1 && fps <= 240 ? Math.round(fps) : 60,
    shortcut
  };
}

function formatYouTubeTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function formatTimecode(seconds, fps) {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const totalFrames = Math.floor(safeSeconds * fps);
  const frames = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  return (
    String(Math.floor(totalSec / 3600)).padStart(2, '0') + ':' +
    String(Math.floor(totalSec / 60) % 60).padStart(2, '0') + ':' +
    String(totalSec % 60).padStart(2, '0') + ':' +
    String(frames).padStart(2, '0')
  );
}

async function loadMarkers(context) {
  const markers = await context.storage.get(MARKERS_KEY, []);
  return Array.isArray(markers) ? markers : [];
}

async function showMarkerToast(context, text) {
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  await context.overlays.open(TOAST_OVERLAY_ID, {
    x: 28,
    y: 28,
    width: 300,
    height: 54,
    clickThrough: true,
    opacity: 0.94,
    html: '<body style="margin:0;background:rgba(15,23,42,.92);color:#f8fafc;border:1px solid rgba(56,189,248,.6);border-radius:10px;font:600 13px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;padding:0 12px">' + escapeHTML(text) + '</body>'
  });
  toastTimer = setTimeout(function () {
    toastTimer = null;
    context.overlays.close(TOAST_OVERLAY_ID).catch(function () {});
  }, 2000);
}

async function renderPanel(context) {
  const settings = readSettings(context);
  const markers = await loadMarkers(context);
  const sessionStartedAtMs = await context.storage.get(SESSION_KEY, null);

  const statusText = sessionStartedAtMs === null
    ? 'No active session (starts automatically on recording or first marker).'
    : 'Session started at ' + new Date(Number(sessionStartedAtMs)).toISOString();

  let rowsHtml = '';
  if (markers.length === 0) {
    rowsHtml = '<tr><td colspan="3" class="hcm-empty">No markers dropped yet.</td></tr>';
  } else {
    for (let i = markers.length - 1; i >= 0; i--) {
      const m = markers[i];
      rowsHtml +=
        '<tr>' +
          '<td><code>' + escapeHTML(formatYouTubeTimestamp(m.offsetSeconds)) + '</code></td>' +
          '<td>' + escapeHTML(m.label) + '</td>' +
          '<td>' + escapeHTML(m.source) + '</td>' +
        '</tr>';
    }
  }

  const html =
    '<div class="hcm-wrap">' +
      '<style>' +
        '.hcm-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb}' +
        '.hcm-meta{font-size:12px;opacity:.85;margin-bottom:10px;line-height:1.5}' +
        '.hcm-tbl{width:100%;border-collapse:collapse;font-size:12px;margin-top:8px}' +
        '.hcm-tbl th,.hcm-tbl td{text-align:left;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08)}' +
        '.hcm-empty{opacity:.65;text-align:center}' +
      '</style>' +
      '<div class="hcm-meta">' +
        '<div><strong>Session:</strong> ' + escapeHTML(statusText) + '</div>' +
        '<div><strong>Markers:</strong> ' + escapeHTML(String(markers.length)) + ' &middot; <strong>Hotkey:</strong> ' + escapeHTML(settings.shortcut) + ' &middot; <strong>FPS:</strong> ' + escapeHTML(String(settings.fps)) + '</div>' +
      '</div>' +
      '<table class="hcm-tbl"><thead><tr><th>Time</th><th>Label</th><th>Source</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
    '</div>';

  await context.ui.setTabContent(TAB_ID, html);
  return { count: markers.length, sessionActive: sessionStartedAtMs !== null };
}

async function addMarker(label, source, context, showToast) {
  let startedAt = await context.storage.get(SESSION_KEY, null);
  if (startedAt === null) {
    startedAt = Date.now();
    await context.storage.set(SESSION_KEY, startedAt);
  }
  const offsetSeconds = Math.max(0, (Date.now() - Number(startedAt)) / 1000);
  const marker = {
    label: String(label || 'Highlight').replace(/[\r\n]+/g, ' ').trim() || 'Highlight',
    source: String(source || 'manual'),
    offsetSeconds: Number(offsetSeconds.toFixed(2)),
    createdAt: new Date().toISOString()
  };
  const markers = await loadMarkers(context);
  markers.push(marker);
  await context.storage.set(MARKERS_KEY, markers.slice(-LIMIT));
  await renderPanel(context);
  const stamp = formatYouTubeTimestamp(marker.offsetSeconds);
  if (showToast) {
    await showMarkerToast(context, 'Marker ' + stamp + ' — ' + marker.label);
  }
  context.log('Marker dropped at ' + stamp + ': ' + marker.label, 'success');
  return marker;
}

async function openExportWindow(context, title, content) {
  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escapeHTML(title) + '</title>' +
    '<style>body{margin:0;padding:16px;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif}' +
    'textarea{width:100%;height:300px;background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:10px;font-family:monospace;font-size:12px;box-sizing:border-box}' +
    'button{margin-top:10px;padding:8px 14px;border:0;border-radius:6px;background:#38bdf8;color:#0f172a;font-weight:700;cursor:pointer;margin-right:8px}</style>' +
    '</head><body><h3 style="margin:0 0 10px">' + escapeHTML(title) + '</h3>' +
    '<textarea id="out" readonly>' + escapeHTML(content) + '</textarea>' +
    '<div><button onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById(\'out\').value)">Copy</button>' +
    '<button onclick="window.hydro&&window.hydro.close()">Close</button></div></body></html>';
  await context.windows.open(EXPORT_WINDOW_ID, { title, html, width: 640, height: 430, resizable: true });
}

async function exportChapters(context) {
  const markers = await loadMarkers(context);
  const lines = [];
  if (markers.length === 0 || markers[0].offsetSeconds > 0) lines.push('00:00 Start');
  for (let i = 0; i < markers.length; i++) {
    lines.push(formatYouTubeTimestamp(markers[i].offsetSeconds) + ' ' + String(markers[i].label || 'Marker'));
  }
  const text = lines.join('\n') + '\n';
  await openExportWindow(context, 'YouTube Chapters', text);
  return { lines: lines.length, text };
}

async function exportEditingCsv(context) {
  const settings = readSettings(context);
  const markers = await loadMarkers(context);
  const lines = ['Marker Name,Description,In,Out,Marker Type,Color'];
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    const tc = formatTimecode(m.offsetSeconds, settings.fps);
    const color = m.source === 'clip' ? 'Green' : (m.source === 'screenshot' ? 'Cyan' : 'Blue');
    lines.push([csvCell(m.label), csvCell('Source: ' + m.source + ' (' + m.createdAt + ')'), csvCell(tc), csvCell(tc), csvCell('Comment'), csvCell(color)].join(','));
  }
  const csv = lines.join('\n') + '\n';
  await openExportWindow(context, 'DaVinci / Premiere Markers CSV', csv);
  return { rows: markers.length, csv };
}

module.exports = {
  async onInit(context) {
    const settings = readSettings(context);
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Stream Markers',
      icon: 'radio',
      actions: [
        { id: 'drop-marker', label: 'Drop Marker', location: 'custom_tab', actionId: 'drop_marker', variant: 'primary' },
        { id: 'export-chapters', label: 'YouTube Chapters', location: 'custom_tab', actionId: 'export_chapters', variant: 'accent' },
        { id: 'export-csv', label: 'Editing CSV', location: 'custom_tab', actionId: 'export_csv', variant: 'default' },
        { id: 'new-session', label: 'New Session', location: 'custom_tab', actionId: 'new_session', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'quick-drop-marker',
      label: 'Drop Marker',
      icon: 'radio',
      location: 'sidebar_actions',
      actionId: 'drop_marker',
      openTabId: TAB_ID
    });
    await context.shortcuts.register('drop-marker', settings.shortcut);
    await context.tray.addItem('drop-marker', 'Drop Stream Marker');
    await renderPanel(context);
  },
  async onRecordingStart(context) {
    await context.storage.set(SESSION_KEY, Date.now());
    await renderPanel(context);
  },
  async onRecordingStop(context) {
    await renderPanel(context);
  },
  async onClipSaved(clip, context) {
    if (!readSettings(context).autoMarkClips) return;
    await addMarker(clip && clip.name ? clip.name : 'Saved Clip', 'clip', context, false);
  },
  async onScreenshot(clip, context) {
    if (!readSettings(context).autoMarkScreenshots) return;
    await addMarker(clip && clip.name ? clip.name : 'Screenshot', 'screenshot', context, false);
  },
  async onShortcut(id, context) {
    if (id === 'drop-marker') {
      await addMarker(readSettings(context).defaultMarkerLabel, 'hotkey', context, true);
    }
  },
  async onTrayClick(id, context) {
    if (id === 'drop-marker') {
      await addMarker(readSettings(context).defaultMarkerLabel, 'tray', context, true);
    }
  },
  async onAction(actionId, context, data) {
    if (actionId === 'drop_marker') {
      const settings = readSettings(context);
      const customLabel = data && typeof data === 'object' && typeof data.label === 'string' && data.label.trim()
        ? data.label.trim()
        : settings.defaultMarkerLabel;
      const marker = await addMarker(customLabel, 'manual', context, true);
      await context.showNotification('OBS & Stream Markers', 'Marker at ' + formatYouTubeTimestamp(marker.offsetSeconds) + ': ' + marker.label, 'success');
      return marker;
    }
    if (actionId === 'export_chapters') return exportChapters(context);
    if (actionId === 'export_csv') return exportEditingCsv(context);
    if (actionId === 'new_session') {
      await context.storage.remove(MARKERS_KEY);
      await context.storage.remove(SESSION_KEY);
      const state = await renderPanel(context);
      await context.showNotification('OBS & Stream Markers', 'Started a fresh marker session.', 'info');
      return state;
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
