const ANALYTICS_FILE = path.join(__dirname, 'analytics.jsonl');
const CSV_FILE = path.join(__dirname, 'session-summary.csv');
const TAB_ID = 'analytics';

let activeRecordingStartedAt = null;
let lastWarningThresholdBytes = 0;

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
  const storageWarningMB = Number(raw.storageWarningMB);
  const recentLimit = Number(raw.recentLimit);
  return {
    includeScreenshots: raw.includeScreenshots === true,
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
  if (h > 0) {
    return h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(s).padStart(2, '0') + 's';
  }
  if (m > 0) {
    return m + 'm ' + String(s).padStart(2, '0') + 's';
  }
  return s + 's';
}

function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1024 * 1024 * 1024) {
    return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }
  if (b >= 1024 * 1024) {
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }
  if (b >= 1024) {
    return (b / 1024).toFixed(1) + ' KB';
  }
  return Math.floor(b) + ' B';
}

function loadEntries() {
  let content = '';
  try {
    content = fs.readFileSync(ANALYTICS_FILE, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  const lines = content.split(/\r?\n/);
  const entries = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object') entries.push(parsed);
    } catch (_) {
      // Skip malformed line without breaking stats view.
    }
  }
  return entries;
}

function computeStats(entries) {
  let manualCount = 0;
  let replayCount = 0;
  let screenshotCount = 0;
  let totalDuration = 0;
  let totalSize = 0;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const dur = Number(e.duration);
    const sz = Number(e.size);
    if (Number.isFinite(sz) && sz > 0) totalSize += sz;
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
  const avgDuration = videoCount > 0 ? totalDuration / videoCount : 0;

  return {
    totalItems: entries.length,
    videoCount,
    manualCount,
    replayCount,
    screenshotCount,
    totalDuration,
    avgDuration,
    totalSize
  };
}

function renderPanel(context) {
  const settings = readSettings(context);
  const entries = loadEntries();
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
      rowsHtml +=
        '<tr>' +
          '<td>' + escapeHTML(item.name || item.id || 'Unnamed') + '</td>' +
          '<td>' + escapeHTML(item.type || 'manual') + '</td>' +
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
      statusLine +
      warningBanner +
      '<div class="hcsa-grid">' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Total Videos</div><div class="hcsa-val">' + escapeHTML(String(stats.videoCount)) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Manual / Replay</div><div class="hcsa-val">' + escapeHTML(stats.manualCount + ' / ' + stats.replayCount) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Screenshots</div><div class="hcsa-val">' + escapeHTML(String(stats.screenshotCount)) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Total Duration</div><div class="hcsa-val">' + escapeHTML(formatDuration(stats.totalDuration)) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Avg Clip</div><div class="hcsa-val">' + escapeHTML(formatDuration(stats.avgDuration)) + '</div></div>' +
        '<div class="hcsa-card"><div class="hcsa-lbl">Total Size</div><div class="hcsa-val">' + escapeHTML(formatBytes(stats.totalSize)) + '</div></div>' +
      '</div>' +
      '<h4 style="margin:12px 0 4px;font-size:13px;">Recent Activity</h4>' +
      '<table class="hcsa-tbl"><thead><tr><th>Name</th><th>Type</th><th>Duration</th><th>Size</th></tr></thead><tbody>' +
        rowsHtml +
      '</tbody></table>' +
    '</div>';

  context.ui.setTabContent(TAB_ID, html);
  return stats;
}

async function appendEntry(clip, context, defaultType) {
  const safeClip = clip && typeof clip === 'object' ? clip : {};
  const entry = {
    id: String(safeClip.id || ''),
    name: String(safeClip.name || 'Unnamed'),
    type: String(safeClip.type || defaultType),
    duration: Number.isFinite(Number(safeClip.duration)) ? Number(safeClip.duration) : 0,
    size: Number.isFinite(Number(safeClip.size)) ? Number(safeClip.size) : 0,
    createdAt: String(safeClip.createdAt || new Date().toISOString())
  };
  await fs.promises.appendFile(ANALYTICS_FILE, JSON.stringify(entry) + '\n', 'utf8');

  const stats = renderPanel(context);
  const settings = readSettings(context);
  const thresholdBytes = settings.storageWarningMB * 1024 * 1024;
  if (settings.showStorageWarning && stats.totalSize >= thresholdBytes && lastWarningThresholdBytes !== thresholdBytes) {
    lastWarningThresholdBytes = thresholdBytes;
    context.showNotification(
      'Session Analytics',
      'Saved media reached ' + formatBytes(stats.totalSize) + ' (threshold: ' + settings.storageWarningMB + ' MB).',
      'warning'
    );
  }
  context.log('Recorded analytics for ' + entry.id, 'success');
}

async function exportCsv(context) {
  const entries = loadEntries();
  const header = ['id', 'name', 'type', 'duration_seconds', 'size_bytes', 'created_at'];
  const lines = [header.join(',')];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    lines.push([
      csvCell(e.id),
      csvCell(e.name),
      csvCell(e.type),
      csvCell(e.duration),
      csvCell(e.size),
      csvCell(e.createdAt)
    ].join(','));
  }
  await fs.promises.writeFile(CSV_FILE, lines.join('\n') + '\n', 'utf8');
  context.showNotification('Session Analytics', 'Exported ' + entries.length + ' rows to session-summary.csv', 'success');
  context.log('Exported CSV summary: ' + CSV_FILE, 'success');
  return { filePath: CSV_FILE, rows: entries.length };
}

module.exports = {
  onInit(context) {
    context.ui.registerTab({
      id: TAB_ID,
      title: 'Session Analytics',
      icon: 'sliders',
      actions: [
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' },
        { id: 'export-csv', label: 'Export CSV', location: 'custom_tab', actionId: 'export_csv', variant: 'primary' },
        { id: 'reset-stats', label: 'Reset Stats', location: 'custom_tab', actionId: 'reset_stats', variant: 'danger' }
      ]
    });
    context.ui.registerButton({
      id: 'open-analytics',
      label: 'Analytics',
      icon: 'sliders',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    try {
      renderPanel(context);
    } catch (error) {
      context.log('Failed to render analytics panel: ' + error.message, 'error');
    }
  },
  onRecordingStart(context) {
    activeRecordingStartedAt = new Date().toISOString();
    renderPanel(context);
  },
  onRecordingStop(context) {
    activeRecordingStartedAt = null;
    renderPanel(context);
  },
  onClipSaved(clip, context) {
    return appendEntry(clip, context, 'manual');
  },
  onScreenshot(clip, context) {
    if (!readSettings(context).includeScreenshots) return;
    return appendEntry(clip, context, 'screenshot');
  },
  async onAction(actionId, context) {
    if (actionId === 'refresh') {
      return renderPanel(context);
    }
    if (actionId === 'export_csv') {
      return exportCsv(context);
    }
    if (actionId === 'reset_stats') {
      try {
        await fs.promises.unlink(ANALYTICS_FILE);
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error;
      }
      lastWarningThresholdBytes = 0;
      const stats = renderPanel(context);
      context.showNotification('Session Analytics', 'Analytics history cleared.', 'info');
      context.log('Cleared analytics history', 'info');
      return stats;
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
