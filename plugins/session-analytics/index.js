const STORAGE_KEY = 'entries';
const LIMIT = 500;
const TAB_ID = 'analytics';
const CSV_WINDOW_ID = 'analytics-csv';

let activeRecordingStartedAt = null;
let lastWarningThresholdBytes = 0;

function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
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
  const storageWarningMB = Number(raw.storageWarningMB);
  const recentLimit = Number(raw.recentLimit);
  return {
    includeScreenshots: raw.includeScreenshots === true,
    includeEdited: raw.includeEdited !== false,
    storageWarningMB: Number.isFinite(storageWarningMB) && storageWarningMB >= 1 ? Math.floor(storageWarningMB) : 500,
    showStorageWarning: raw.showStorageWarning === true,
    recentLimit: Number.isFinite(recentLimit) && recentLimit >= 1 ? Math.min(100, Math.floor(recentLimit)) : 10
  };
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(s).padStart(2, '0') + 's';
  if (m > 0) return m + 'm ' + String(s).padStart(2, '0') + 's';
  return s + 's';
}

function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1024 * 1024 * 1024) return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + ' MB';
  if (b >= 1024) return (b / 1024).toFixed(1) + ' KB';
  return Math.floor(b) + ' B';
}

function computeStats(entries) {
  let manualCount = 0;
  let replayCount = 0;
  let editedCount = 0;
  let screenshotCount = 0;
  let totalDuration = 0;
  let totalSize = 0;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const dur = Number(e.duration);
    const sz = Number(e.size);
    if (Number.isFinite(sz) && sz > 0) totalSize += sz;
    if (e.isEdited) editedCount++;
    if (e.type === 'screenshot') {
      screenshotCount++;
    } else if (e.type === 'instant_replay') {
      replayCount++;
      if (Number.isFinite(dur) && dur > 0) totalDuration += dur;
    } else {
      manualCount++;
      if (Number.isFinite(dur) && dur > 0) totalDuration += dur;
    }
  }

  const videoCount = manualCount + replayCount;
  return {
    totalItems: entries.length,
    videoCount,
    manualCount,
    replayCount,
    editedCount,
    screenshotCount,
    totalDuration,
    avgDuration: videoCount > 0 ? totalDuration / videoCount : 0,
    totalSize
  };
}

async function loadEntries(context) {
  const entries = await context.storage.get(STORAGE_KEY, []);
  return Array.isArray(entries) ? entries : [];
}

async function syncInitialClips(context) {
  const existing = await loadEntries(context);
  if (existing.length > 0) return;
  try {
    const clips = await context.clips.list(50);
    if (!Array.isArray(clips) || clips.length === 0) return;
    const seeded = clips.map(function (c) {
      return {
        id: String(c.id || ''),
        name: String(c.name || 'Unnamed'),
        type: String(c.type || 'manual'),
        isEdited: Boolean(c.sourceClipId),
        duration: Number.isFinite(Number(c.duration)) ? Number(c.duration) : 0,
        size: Number.isFinite(Number(c.size)) ? Number(c.size) : 0,
        createdAt: String(c.createdAt || new Date().toISOString())
      };
    });
    await context.storage.set(STORAGE_KEY, seeded.slice(-LIMIT));
  } catch (_) {
    // Non-fatal if clip library cannot be read during init.
  }
}

async function renderPanel(context) {
  const settings = readSettings(context);
  const entries = await loadEntries(context);
  const stats = computeStats(entries);
  const thresholdBytes = settings.storageWarningMB * 1024 * 1024;
  const overThreshold = stats.totalSize >= thresholdBytes;
  const recent = entries.slice(-settings.recentLimit).reverse();

  let rowsHtml = '';
  if (recent.length === 0) {
    rowsHtml = '<tr><td colspan="4" class="hcsa-empty">No clips recorded yet.</td></tr>';
  } else {
    for (let i = 0; i < recent.length; i++) {
      const item = recent[i];
      const typeLabel = item.isEdited ? item.type + ' (edited)' : (item.type || 'manual');
      rowsHtml +=
        '<tr>' +
          '<td>' + escapeHTML(item.name || item.id || 'Unnamed') + '</td>' +
          '<td>' + escapeHTML(typeLabel) + '</td>' +
          '<td>' + escapeHTML(item.type === 'screenshot' ? '-' : formatDuration(item.duration)) + '</td>' +
          '<td>' + escapeHTML(formatBytes(item.size)) + '</td>' +
        '</tr>';
    }
  }

  const statusLine = activeRecordingStartedAt
    ? '<div class="hcsa-badge hcsa-rec">Recording active since ' + escapeHTML(activeRecordingStartedAt) + '</div>'
    : '<div class="hcsa-badge">Idle</div>';

  const warningBanner = overThreshold
    ? '<div class="hcsa-warn">Storage usage (' + escapeHTML(formatBytes(stats.totalSize)) + ') exceeds threshold (' + escapeHTML(String(settings.storageWarningMB)) + ' MB).</div>'
    : '';

  const html =
    '<div class="hcsa-wrap">' +
      '<style>' +
        '.hcsa-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb}' +
        '.hcsa-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0}' +
        '.hcsa-card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:8px;padding:10px}' +
        '.hcsa-lbl{font-size:11px;opacity:.75;margin-bottom:4px}' +
        '.hcsa-val{font-size:18px;font-weight:700}' +
        '.hcsa-badge{display:inline-block;font-size:12px;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,.08);margin-bottom:8px}' +
        '.hcsa-rec{background:rgba(239,68,68,.2);color:#fca5a5}' +
        '.hcsa-warn{background:rgba(245,158,11,.18);border:1px solid rgba(245,158,11,.4);padding:8px 10px;border-radius:6px;margin:8px 0;font-size:12px}' +
        '.hcsa-tbl{width:100%;border-collapse:collapse;font-size:12px;margin-top:8px}' +
        '.hcsa-tbl th,.hcsa-tbl td{text-align:left;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08)}' +
        '.hcsa-empty{opacity:.65;text-align:center}' +
      '</style>' +
      statusLine + warningBanner +
      '<div class="hcsa-grid">' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Total Videos</div><div class="hcsa-val">' + escapeHTML(String(stats.videoCount)) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Manual / Replay</div><div class="hcsa-val">' + escapeHTML(stats.manualCount + ' / ' + stats.replayCount) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Edited / Shots</div><div class="hcsa-val">' + escapeHTML(stats.editedCount + ' / ' + stats.screenshotCount) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Total Duration</div><div class="hcsa-val">' + escapeHTML(formatDuration(stats.totalDuration)) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Avg Clip</div><div class="hcsa-val">' + escapeHTML(formatDuration(stats.avgDuration)) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Total Size</div><div class="hcsa-val">' + escapeHTML(formatBytes(stats.totalSize)) + '</div></div>' +
      '</div>' +
      '<h4 style="margin:12px 0 4px;font-size:13px;">Recent Activity</h4>' +
      '<table class="hcsa-tbl"><thead><tr><th>Name</th><th>Type</th><th>Duration</th><th>Size</th></tr></thead><tbody>' +
        rowsHtml +
      '</tbody></table>' +
    '</div>';

  await context.ui.setTabContent(TAB_ID, html);
  return stats;
}

async function appendEntry(clip, context, defaultType) {
  const settings = readSettings(context);
  const safeClip = clip && typeof clip === 'object' ? clip : {};
  const isEdited = Boolean(safeClip.sourceClipId);
  if (isEdited && !settings.includeEdited) return;

  const entry = {
    id: String(safeClip.id || ''),
    name: String(safeClip.name || 'Unnamed'),
    type: String(safeClip.type || defaultType),
    isEdited,
    duration: Number.isFinite(Number(safeClip.duration)) ? Number(safeClip.duration) : 0,
    size: Number.isFinite(Number(safeClip.size)) ? Number(safeClip.size) : 0,
    createdAt: String(safeClip.createdAt || new Date().toISOString())
  };

  const entries = await loadEntries(context);
  entries.push(entry);
  await context.storage.set(STORAGE_KEY, entries.slice(-LIMIT));

  const stats = await renderPanel(context);
  const thresholdBytes = settings.storageWarningMB * 1024 * 1024;
  if (settings.showStorageWarning && stats.totalSize >= thresholdBytes && lastWarningThresholdBytes !== thresholdBytes) {
    lastWarningThresholdBytes = thresholdBytes;
    await context.showNotification(
      'Session Analytics',
      'Saved media reached ' + formatBytes(stats.totalSize) + ' (threshold: ' + settings.storageWarningMB + ' MB).',
      'info'
    );
  }
  context.log('Recorded analytics for ' + entry.id, 'success');
}

async function exportCsv(context) {
  const entries = await loadEntries(context);
  const header = ['id', 'name', 'type', 'is_edited', 'duration_seconds', 'size_bytes', 'created_at'];
  const lines = [header.join(',')];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    lines.push([
      csvCell(e.id),
      csvCell(e.name),
      csvCell(e.type),
      csvCell(Boolean(e.isEdited)),
      csvCell(e.duration),
      csvCell(e.size),
      csvCell(e.createdAt)
    ].join(','));
  }
  const csv = lines.join('\n') + '\n';
  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Session Analytics CSV</title>' +
    '<style>body{margin:0;padding:16px;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif}' +
    'textarea{width:100%;height:300px;background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:10px;font-family:monospace;font-size:12px;box-sizing:border-box}' +
    'button{margin-top:10px;padding:8px 14px;border:0;border-radius:6px;background:#38bdf8;color:#0f172a;font-weight:700;cursor:pointer;margin-right:8px}</style>' +
    '</head><body><h3 style="margin:0 0 10px">Session Analytics CSV (' + entries.length + ' rows)</h3>' +
    '<textarea id="csv" readonly>' + escapeHTML(csv) + '</textarea>' +
    '<div><button onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById(\'csv\').value)">Copy CSV</button>' +
    '<button onclick="window.hydro&&window.hydro.close()">Close</button></div></body></html>';
  await context.windows.open(CSV_WINDOW_ID, {
    title: 'Session Analytics — CSV Export',
    html,
    width: 660,
    height: 440,
    alwaysOnTop: false,
    resizable: true
  });
  await context.showNotification('Session Analytics', 'Opened CSV export window (' + entries.length + ' rows).', 'success');
  return { rows: entries.length, csv };
}

module.exports = {
  async onInit(context) {
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Session Analytics',
      icon: 'sliders',
      actions: [
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' },
        { id: 'export-csv', label: 'Export CSV', location: 'custom_tab', actionId: 'export_csv', variant: 'primary' },
        { id: 'reset-stats', label: 'Reset Stats', location: 'custom_tab', actionId: 'reset_stats', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-analytics',
      label: 'Analytics',
      icon: 'sliders',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await syncInitialClips(context);
    await renderPanel(context);
  },
  async onRecordingStart(context) {
    activeRecordingStartedAt = new Date().toISOString();
    await renderPanel(context);
  },
  async onRecordingStop(context) {
    activeRecordingStartedAt = null;
    await renderPanel(context);
  },
  async onClipSaved(clip, context) {
    await appendEntry(clip, context, 'manual');
  },
  async onScreenshot(clip, context) {
    if (!readSettings(context).includeScreenshots) return;
    await appendEntry(clip, context, 'screenshot');
  },
  async onAction(actionId, context) {
    if (actionId === 'refresh') return renderPanel(context);
    if (actionId === 'export_csv') return exportCsv(context);
    if (actionId === 'reset_stats') {
      await context.storage.remove(STORAGE_KEY);
      lastWarningThresholdBytes = 0;
      const stats = await renderPanel(context);
      await context.showNotification('Session Analytics', 'Analytics history cleared.', 'info');
      context.log('Cleared analytics history', 'info');
      return stats;
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
