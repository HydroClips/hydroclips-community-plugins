const CATALOG_JSONL = path.join(__dirname, 'catalog.jsonl');
const CATALOG_DIR = path.join(__dirname, 'catalog');
const INDEX_HTML = path.join(__dirname, 'clip-index.html');
const TAB_ID = 'organizer';

let lastGeneratedFiles = [];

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

function escapeMarkdownCell(value) {
  return String(value == null ? '' : value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const defaultTag = typeof raw.defaultTag === 'string' && raw.defaultTag.trim()
    ? raw.defaultTag.trim().slice(0, 40)
    : 'untagged';
  return {
    includeScreenshots: raw.includeScreenshots === true,
    autoWriteMarkdown: raw.autoWriteMarkdown === true,
    defaultTag,
    groupBy: raw.groupBy === 'day' ? 'day' : 'month'
  };
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + ' MB';
  if (b >= 1024) return (b / 1024).toFixed(1) + ' KB';
  return Math.floor(b) + ' B';
}

function getGroupKey(isoDate, groupBy) {
  const str = String(isoDate || '');
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const now = new Date();
  const y = match ? match[1] : String(now.getUTCFullYear());
  const m = match ? match[2] : String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = match ? match[3] : String(now.getUTCDate()).padStart(2, '0');
  return groupBy === 'day' ? y + '-' + m + '-' + d : y + '-' + m;
}

function loadEntries() {
  let content = '';
  try {
    content = fs.readFileSync(CATALOG_JSONL, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  const entries = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object') entries.push(parsed);
    } catch (_) {
      // Skip malformed entry.
    }
  }
  return entries;
}

function groupEntries(entries, groupBy) {
  const map = new Map();
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const key = getGroupKey(e.createdAt, groupBy);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(e);
  }
  return map;
}

async function writeMarkdownGroup(key, items) {
  await fs.promises.mkdir(CATALOG_DIR, { recursive: true });
  const filePath = path.join(CATALOG_DIR, key + '.md');
  const lines = [
    '# HydroClips Catalog — ' + key,
    '',
    'Total entries: ' + items.length,
    '',
    '| Date | Name | Type | Tag | Duration | Size |',
    '| --- | --- | --- | --- | --- | --- |'
  ];
  for (let i = 0; i < items.length; i++) {
    const e = items[i];
    lines.push(
      '| ' + escapeMarkdownCell(e.createdAt) +
      ' | ' + escapeMarkdownCell(e.name) +
      ' | ' + escapeMarkdownCell(e.type) +
      ' | ' + escapeMarkdownCell(e.tag || 'untagged') +
      ' | ' + escapeMarkdownCell(e.type === 'screenshot' ? '-' : formatDuration(e.duration)) +
      ' | ' + escapeMarkdownCell(formatBytes(e.size)) + ' |'
    );
  }
  await fs.promises.writeFile(filePath, lines.join('\n') + '\n', 'utf8');
  return filePath;
}

async function rebuildAllMarkdown(context) {
  const settings = readSettings(context);
  const entries = loadEntries();
  const grouped = groupEntries(entries, settings.groupBy);
  const written = [];
  for (const [key, items] of grouped.entries()) {
    const out = await writeMarkdownGroup(key, items);
    written.push(out);
  }
  lastGeneratedFiles = written.slice(-5);
  context.showNotification('Auto Clip Organizer', 'Rebuilt ' + written.length + ' Markdown catalog file(s).', 'success');
  context.log('Rebuilt ' + written.length + ' Markdown catalog files.', 'success');
  return { files: written };
}

async function exportSearchableHtml(context) {
  const entries = loadEntries();
  let rows = '';
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    const searchBlob = escapeHTML((String(e.name || '') + ' ' + String(e.type || '') + ' ' + String(e.tag || '') + ' ' + String(e.createdAt || '')).toLowerCase());
    rows +=
      '<tr data-search="' + searchBlob + '">' +
        '<td>' + escapeHTML(e.createdAt) + '</td>' +
        '<td>' + escapeHTML(e.name) + '</td>' +
        '<td>' + escapeHTML(e.type) + '</td>' +
        '<td>' + escapeHTML(e.tag || 'untagged') + '</td>' +
        '<td>' + escapeHTML(e.type === 'screenshot' ? '-' : formatDuration(e.duration)) + '</td>' +
        '<td>' + escapeHTML(formatBytes(e.size)) + '</td>' +
      '</tr>';
  }

  const doc =
    '<!DOCTYPE html>\n' +
    '<html lang="en">\n<head>\n<meta charset="utf-8" />\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1" />\n' +
    '<title>HydroClips Clip Index</title>\n' +
    '<style>' +
      'body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;padding:24px}' +
      'h1{margin:0 0 12px;font-size:22px}' +
      'input{width:100%;max-width:420px;padding:10px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#f8fafc;margin-bottom:16px}' +
      'table{width:100%;border-collapse:collapse;background:#1e293b;border-radius:8px;overflow:hidden}' +
      'th,td{padding:10px 12px;text-align:left;border-bottom:1px solid #334155;font-size:14px}' +
      'th{background:#0b1220;font-weight:600}' +
    '</style>\n</head>\n<body>\n' +
    '<h1>HydroClips Clip Index (' + entries.length + ')</h1>\n' +
    '<input id="q" type="search" placeholder="Filter by name, type, tag, or date..." />\n' +
    '<table><thead><tr><th>Date</th><th>Name</th><th>Type</th><th>Tag</th><th>Duration</th><th>Size</th></tr></thead><tbody id="rows">' +
      rows +
    '</tbody></table>\n' +
    '<script>' +
      'var input=document.getElementById("q");' +
      'var body=document.getElementById("rows");' +
      'input.addEventListener("input",function(){' +
        'var q=input.value.trim().toLowerCase();' +
        'var trs=body.getElementsByTagName("tr");' +
        'for(var i=0;i<trs.length;i++){' +
          'var hay=trs[i].getAttribute("data-search")||"";' +
          'trs[i].style.display=(!q||hay.indexOf(q)!==-1)?"":"none";' +
        '}' +
      '});' +
    '</script>\n</body>\n</html>\n';

  await fs.promises.writeFile(INDEX_HTML, doc, 'utf8');
  context.showNotification('Auto Clip Organizer', 'Exported searchable clip-index.html (' + entries.length + ' entries).', 'success');
  context.log('Exported HTML index: ' + INDEX_HTML, 'success');
  return { filePath: INDEX_HTML, count: entries.length };
}

function renderPanel(context) {
  const settings = readSettings(context);
  const entries = loadEntries();
  const grouped = groupEntries(entries, settings.groupBy);
  const keys = Array.from(grouped.keys()).sort().reverse();

  let groupRows = '';
  if (keys.length === 0) {
    groupRows = '<tr><td colspan="2" class="hco-empty">No clips indexed yet.</td></tr>';
  } else {
    for (let i = 0; i < Math.min(keys.length, 12); i++) {
      const k = keys[i];
      groupRows +=
        '<tr><td>' + escapeHTML(k) + '</td><td>' + escapeHTML(String(grouped.get(k).length)) + '</td></tr>';
    }
  }

  let fileList = '';
  if (lastGeneratedFiles.length > 0) {
    fileList = '<ul class="hco-list">';
    for (let i = 0; i < lastGeneratedFiles.length; i++) {
      fileList += '<li>' + escapeHTML(path.basename(lastGeneratedFiles[i])) + '</li>';
    }
    fileList += '</ul>';
  } else {
    fileList = '<div class="hco-muted">No Markdown files written in this session yet.</div>';
  }

  const html =
    '<div class="hco-wrap">' +
      '<style>' +
        '.hco-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb}' +
        '.hco-meta{font-size:12px;opacity:.85;margin-bottom:10px;line-height:1.5}' +
        '.hco-tbl{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}' +
        '.hco-tbl th,.hco-tbl td{text-align:left;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08)}' +
        '.hco-list{margin:6px 0 0;padding-left:18px;font-size:12px}' +
        '.hco-muted,.hco-empty{opacity:.65;font-size:12px}' +
      '</style>' +
      '<div class="hco-meta">' +
        '<div><strong>Total indexed:</strong> ' + escapeHTML(String(entries.length)) + '</div>' +
        '<div><strong>Grouping:</strong> ' + escapeHTML(settings.groupBy) + ' &middot; <strong>Default tag:</strong> ' + escapeHTML(settings.defaultTag) + '</div>' +
        '<div>Original MP4 files are never moved or modified.</div>' +
      '</div>' +
      '<h4 style="margin:8px 0 4px;font-size:13px;">Catalog Groups</h4>' +
      '<table class="hco-tbl"><thead><tr><th>Period</th><th>Entries</th></tr></thead><tbody>' + groupRows + '</tbody></table>' +
      '<h4 style="margin:12px 0 4px;font-size:13px;">Recent Markdown Outputs</h4>' +
      fileList +
    '</div>';

  context.ui.setTabContent(TAB_ID, html);
  return { total: entries.length, groups: keys.length };
}

async function indexClip(clip, context, defaultType) {
  const settings = readSettings(context);
  const safeClip = clip && typeof clip === 'object' ? clip : {};
  const entry = {
    id: String(safeClip.id || ''),
    name: String(safeClip.name || 'Unnamed'),
    filePath: String(safeClip.filePath || ''),
    type: String(safeClip.type || defaultType),
    tag: settings.defaultTag,
    duration: Number.isFinite(Number(safeClip.duration)) ? Number(safeClip.duration) : 0,
    size: Number.isFinite(Number(safeClip.size)) ? Number(safeClip.size) : 0,
    createdAt: String(safeClip.createdAt || new Date().toISOString())
  };
  await fs.promises.appendFile(CATALOG_JSONL, JSON.stringify(entry) + '\n', 'utf8');

  if (settings.autoWriteMarkdown) {
    const key = getGroupKey(entry.createdAt, settings.groupBy);
    const all = loadEntries();
    const bucket = all.filter(function (item) {
      return getGroupKey(item.createdAt, settings.groupBy) === key;
    });
    const outPath = await writeMarkdownGroup(key, bucket);
    if (lastGeneratedFiles.indexOf(outPath) === -1) {
      lastGeneratedFiles.push(outPath);
      if (lastGeneratedFiles.length > 5) lastGeneratedFiles.shift();
    }
  }

  renderPanel(context);
  context.log('Indexed clip ' + entry.id + ' into catalog.jsonl', 'success');
}

module.exports = {
  onInit(context) {
    context.ui.registerTab({
      id: TAB_ID,
      title: 'Clip Organizer',
      icon: 'terminal',
      actions: [
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' },
        { id: 'rebuild-md', label: 'Rebuild Markdown', location: 'custom_tab', actionId: 'rebuild_markdown', variant: 'primary' },
        { id: 'export-html', label: 'Export HTML Index', location: 'custom_tab', actionId: 'export_html', variant: 'accent' }
      ]
    });
    context.ui.registerButton({
      id: 'open-organizer',
      label: 'Clip Organizer',
      icon: 'terminal',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    try {
      renderPanel(context);
    } catch (error) {
      context.log('Failed to render organizer panel: ' + error.message, 'error');
    }
  },
  onClipSaved(clip, context) {
    return indexClip(clip, context, 'manual');
  },
  onScreenshot(clip, context) {
    if (!readSettings(context).includeScreenshots) return;
    return indexClip(clip, context, 'screenshot');
  },
  async onAction(actionId, context) {
    if (actionId === 'refresh') {
      return renderPanel(context);
    }
    if (actionId === 'rebuild_markdown') {
      const res = await rebuildAllMarkdown(context);
      renderPanel(context);
      return res;
    }
    if (actionId === 'export_html') {
      const res = await exportSearchableHtml(context);
      renderPanel(context);
      return res;
    }
    throw new Error('Unknown action: ' + actionId);
  }
};
