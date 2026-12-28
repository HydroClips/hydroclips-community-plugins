const MARKERS_FILE = path.join(__dirname, 'markers.jsonl');
const MARKERS_DIR = path.join(__dirname, 'markers');
const CHAPTERS_FILE = path.join(MARKERS_DIR, 'youtube-chapters.txt');
const CSV_FILE = path.join(MARKERS_DIR, 'editing-markers.csv');
const TAB_ID = 'markers';

let sessionStartedAtMs = null;

function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch];
  });
}

function csvCell(value) {
  const str = String(value == null ? '' : value);
  if (/[",\r\n]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const fps = Number(raw.fps);
  const label = typeof raw.defaultMarkerLabel === 'string' && raw.defaultMarkerLabel.trim()
    ? raw.defaultMarkerLabel.trim().slice(0, 80)
    : 'Highlight';
  return {
    autoMarkClips: raw.autoMarkClips === true,
    autoMarkScreenshots: raw.autoMarkScreenshots === true,
    defaultMarkerLabel: label,
    fps: Number.isFinite(fps) && fps >= 1 && fps <= 240 ? Math.round(fps) : 60
  };
}

function formatYouTubeTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function formatTimecode(seconds, fps) {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const totalFrames = Math.floor(safeSeconds * fps);
  const frames = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  return (
    String(h).padStart(2, '0') + ':' +
    String(m).padStart(2, '0') + ':' +
    String(s).padStart(2, '0') + ':' +
    String(frames).padStart(2, '0')
  );
}

function loadMarkers() {
  let content = '';
  try {
    content = fs.readFileSync(MARKERS_FILE, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  const markers = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object') markers.push(parsed);
    } catch (_) {
      // Skip malformed entry.
    }
  }
  return markers;
}

function currentOffsetSeconds() {
  if (sessionStartedAtMs === null) {
    return 0;
  }
  return Math.max(0, (Date.now() - sessionStartedAtMs) / 1000);
}

async function addMarker(label, source, context) {
  if (sessionStartedAtMs === null) {
    sessionStartedAtMs = Date.now();
  }
  const offsetSeconds = currentOffsetSeconds();
  const marker = {
    label: String(label || 'Highlight').replace(/[\r\n]+/g, ' ').trim() || 'Highlight',
    source: String(source || 'manual'),
    offsetSeconds: Number(offsetSeconds.toFixed(2)),
    createdAt: new Date().toISOString()
  };
  await fs.promises.appendFile(MARKERS_FILE, JSON.stringify(marker) + '\n', 'utf8');
  renderPanel(context);
  context.log('Marker dropped at ' + formatYouTubeTimestamp(marker.offsetSeconds) + ': ' + marker.label, 'success');
  return marker;
}

async function exportChapters(context) {
  const markers = loadMarkers();
  await fs.promises.mkdir(MARKERS_DIR, { recursive: true });
  const lines = [];
  if (markers.length === 0 || markers[0].offsetSeconds > 0) {
    lines.push('00:00 Start');
  }
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    lines.push(formatYouTubeTimestamp(m.offsetSeconds) + ' ' + String(m.label || 'Marker'));
  }
  await fs.promises.writeFile(CHAPTERS_FILE, lines.join('\n') + '\n', 'utf8');
  context.showNotification('OBS & Stream Markers', 'Exported YouTube chapters (' + lines.length + ' lines).', 'success');
  context.log('Exported YouTube chapters: ' + CHAPTERS_FILE, 'success');
  return { filePath: CHAPTERS_FILE, lines: lines.length };
}

async function exportEditingCsv(context) {
  const settings = readSettings(context);
  const markers = loadMarkers();
  await fs.promises.mkdir(MARKERS_DIR, { recursive: true });
  const header = ['Marker Name', 'Description', 'In', 'Out', 'Marker Type', 'Color'];
  const lines = [header.join(',')];
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    const tc = formatTimecode(m.offsetSeconds, settings.fps);
    const color = m.source === 'clip' ? 'Green' : (m.source === 'screenshot' ? 'Cyan' : 'Blue');
    lines.push([
      csvCell(m.label),
      csvCell('Source: ' + m.source + ' (' + m.createdAt + ')'),
      csvCell(tc),
      csvCell(tc),
      csvCell('Comment'),
      csvCell(color)
    ].join(','));
  }
  await fs.promises.writeFile(CSV_FILE, lines.join('\n') + '\n', 'utf8');
  context.showNotification('OBS & Stream Markers', 'Exported editing CSV (' + markers.length + ' markers).', 'success');
  context.log('Exported editing CSV: ' + CSV_FILE, 'success');
  return { filePath: CSV_FILE, rows: markers.length };
}

function renderPanel(context) {
  const settings = readSettings(context);
  const markers = loadMarkers();

  const statusText = sessionStartedAtMs === null
    ? 'No active session (starts automatically on recording or first marker).'
    : 'Session started at ' + new Date(sessionStartedAtMs).toISOString();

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
        '<div><strong>Markers:</strong> ' + escapeHTML(String(markers.length)) + ' &middot; <strong>CSV FPS:</strong> ' + escapeHTML(String(settings.fps)) + '</div>' +
      '</div>' +
      '<table class="hcm-tbl"><thead><tr><th>Time</th><th>Label</th><th>Source</th></tr></thead><tbody>' +
        rowsHtml +
      '</tbody></table>' +
    '</div>';

  context.ui.setTabContent(TAB_ID, html);
  return { count: markers.length, sessionActive: sessionStartedAtMs !== null };
}

module.exports = {
  onInit(context) {
    context.ui.registerTab({
      id: TAB_ID,
      title: 'Stream Markers',
      icon: 'radio',
      actions: [
        { id: 'drop-marker', label: 'Drop Marker', location: 'custom_tab', actionId: 'drop_marker', variant: 'primary' },
        { id: 'export-chapters', label: 'Export Chapters', location: 'custom_tab', actionId: 'export_chapters', variant: 'accent' },
        { id: 'export-csv', label: 'Export CSV', location: 'custom_tab', actionId: 'export_csv', variant: 'default' },
        { id: 'new-session', label: 'New Session', location: 'custom_tab', actionId: 'new_session', variant: 'danger' }
      ]
    });
    context.ui.registerButton({
      id: 'quick-drop-marker',
      label: 'Drop Marker',
      icon: 'radio',
      location: 'sidebar_actions',
      actionId: 'drop_marker',
      openTabId: TAB_ID
    });
    try {
      renderPanel(context);
    } catch (error) {
      context.log('Failed to render markers panel: ' + error.message, 'error');
    }
  },
  onRecordingStart(context) {
    sessionStartedAtMs = Date.now();
    renderPanel(context);
    context.log('Marker session clock started.', 'info');
  },
  onRecordingStop(context) {
    renderPanel(context);
    context.log('Recording stopped; markers preserved for export.', 'info');
  },
  onClipSaved(clip, context) {
    const settings = readSettings(context);
    if (!settings.autoMarkClips) return;
    const label = clip && clip.name ? clip.name : 'Saved Clip';
    return addMarker(label, 'clip', context);
  },
  onScreenshot(clip, context) {
    const settings = readSettings(context);
    if (!settings.autoMarkScreenshots) return;
    const label = clip && clip.name ? clip.name : 'Screenshot';
    return addMarker(label, 'screenshot', context);
  },
  async onAction(actionId, context, data) {
    if (actionId === 'drop_marker') {
      const settings = readSettings(context);
      const customLabel = data && typeof data === 'object' && typeof data.label === 'string' && data.label.trim()
        ? data.label.trim()
        : settings.defaultMarkerLabel;
      const marker = await addMarker(customLabel, 'manual', context);
      context.showNotification('OBS & Stream Markers', 'Marker at ' + formatYouTubeTimestamp(marker.offsetSeconds) + ': ' + marker.label, 'success');
      return marker;
    }
    if (actionId === 'export_chapters') {
      return exportChapters(context);
    }
    if (actionId === 'export_csv') {
      return exportEditingCsv(context);
    }
    if (actionId === 'new_session') {
      try {
        await fs.promises.unlink(MARKERS_FILE);
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error;
      }
      sessionStartedAtMs = null;
      const state = renderPanel(context);
      context.showNotification('OBS & Stream Markers', 'Started a fresh marker session.', 'info');
      return state;
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
