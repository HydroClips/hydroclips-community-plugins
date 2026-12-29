const CATALOG_KEY = 'catalog';
const LIMIT = 500;
const TAB_ID = 'organizer';
const CATALOG_WINDOW_ID = 'organizer-catalog';
const MD_WINDOW_ID = 'organizer-markdown';

function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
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

async function loadEntries(context) {
  const entries = await context.storage.get(CATALOG_KEY, []);
  return Array.isArray(entries) ? entries : [];
}

async function seedFromLibrary(context) {
  const existing = await loadEntries(context);
  if (existing.length > 0) return;
  const settings = readSettings(context);
  try {
    const clips = await context.clips.list(100);
    if (!Array.isArray(clips) || clips.length === 0) return;
    const seeded = clips.map(function (c) {
      return {
        id: String(c.id || ''),
        name: String(c.name || 'Unnamed'),
        type: String(c.type || 'manual'),
        tag: settings.defaultTag,
        duration: Number.isFinite(Number(c.duration)) ? Number(c.duration) : 0,
        size: Number.isFinite(Number(c.size)) ? Number(c.size) : 0,
        createdAt: String(c.createdAt || new Date().toISOString())
      };
    });
    await context.storage.set(CATALOG_KEY, seeded.slice(-LIMIT));
  } catch (_) {}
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

async function renderPanel(context) {
  const settings = readSettings(context);
  const entries = await loadEntries(context);
  const grouped = groupEntries(entries, settings.groupBy);
  const keys = Array.from(grouped.keys()).sort().reverse();

  let groupRows = '';
  if (keys.length === 0) {
    groupRows = '<tr><td colspan="2" class="hco-empty">No clips indexed yet.</td></tr>';
  } else {
    for (let i = 0; i < Math.min(keys.length, 12); i++) {
      const k = keys[i];
      groupRows += '<tr><td>' + escapeHTML(k) + '</td><td>' + escapeHTML(String(grouped.get(k).length)) + '</td></tr>';
    }
  }

  const html =
    '<div class="hco-wrap">' +
      '<style>' +
        '.hco-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb}' +
        '.hco-meta{font-size:12px;opacity:.85;margin-bottom:10px;line-height:1.5}' +
        '.hco-tbl{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}' +
        '.hco-tbl th,.hco-tbl td{text-align:left;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08)}' +
        '.hco-empty{opacity:.65;font-size:12px}' +
      '</style>' +
      '<div class="hco-meta">' +
        '<div><strong>Total indexed:</strong> ' + escapeHTML(String(entries.length)) + '</div>' +
        '<div><strong>Grouping:</strong> ' + escapeHTML(settings.groupBy) + ' &middot; <strong>Default tag:</strong> ' + escapeHTML(settings.defaultTag) + '</div>' +
        '<div>Original MP4 files are never moved or modified.</div>' +
      '</div>' +
      '<h4 style="margin:8px 0 4px;font-size:13px;">Catalog Groups</h4>' +
      '<table class="hco-tbl"><thead><tr><th>Period</th><th>Entries</th></tr></thead><tbody>' + groupRows + '</tbody></table>' +
    '</div>';

  await context.ui.setTabContent(TAB_ID, html);
  return { total: entries.length, groups: keys.length };
}

async function openCatalogWindow(context) {
  const entries = await loadEntries(context);
  let rows = '';
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    const searchBlob = escapeHTML((String(e.name || '') + ' ' + String(e.type || '') + ' ' + String(e.tag || '') + ' ' + String(e.createdAt || '')).toLowerCase());
    const safeId = escapeHTML(e.id || '');
    rows +=
      '<tr data-search="' + searchBlob + '">' +
        '<td>' + escapeHTML(String(e.createdAt || '').slice(0, 10)) + '</td>' +
        '<td>' + escapeHTML(e.name) + '</td>' +
        '<td>' + escapeHTML(e.type) + '</td>' +
        '<td>' + escapeHTML(e.tag || 'untagged') + '</td>' +
        '<td>' + escapeHTML(e.type === 'screenshot' ? '-' : formatDuration(e.duration)) + '</td>' +
        '<td>' +
          '<button data-act="open" data-id="' + safeId + '">Play</button> ' +
          '<button data-act="reveal" data-id="' + safeId + '">Folder</button>' +
        '</td>' +
      '</tr>';
  }

  const doc =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Clip Organizer Catalog</title>' +
    '<style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;padding:16px}' +
    'input{width:100%;max-width:420px;padding:8px 10px;border-radius:6px;border:1px solid #334155;background:#1e293b;color:#f8fafc;margin-bottom:12px;box-sizing:border-box}' +
    'table{width:100%;border-collapse:collapse;background:#1e293b;border-radius:8px;overflow:hidden;font-size:13px}' +
    'th,td{padding:8px 10px;text-align:left;border-bottom:1px solid #334155}' +
    'button{padding:4px 8px;border:1px solid #475569;border-radius:5px;background:#0f172a;color:#e2e8f0;cursor:pointer;font-size:12px}' +
    'button:hover{background:#334155}</style></head><body>' +
    '<h3 style="margin:0 0 10px">HydroClips Catalog (' + entries.length + ')</h3>' +
    '<input id="q" type="search" placeholder="Search name, type, tag, or date..." />' +
    '<table><thead><tr><th>Date</th><th>Name</th><th>Type</th><th>Tag</th><th>Duration</th><th>Actions</th></tr></thead><tbody id="rows">' + rows + '</tbody></table>' +
    '<script>' +
      'var q=document.getElementById("q"),body=document.getElementById("rows");' +
      'q.addEventListener("input",function(){var term=q.value.trim().toLowerCase(),trs=body.getElementsByTagName("tr");' +
      'for(var i=0;i<trs.length;i++){var hay=trs[i].getAttribute("data-search")||"";trs[i].style.display=(!term||hay.indexOf(term)!==-1)?"":"none";}});' +
      'body.addEventListener("click",function(ev){var btn=ev.target;if(!btn||!btn.getAttribute)return;var act=btn.getAttribute("data-act"),id=btn.getAttribute("data-id");' +
      'if(act&&id&&window.hydro){window.hydro.postMessage({type:act,id:id});}});' +
    '</script></body></html>';

  await context.windows.open(CATALOG_WINDOW_ID, {
    title: 'Auto Clip Organizer — Catalog',
    html: doc,
    width: 820,
    height: 520,
    resizable: true
  });
  return { count: entries.length };
}

async function exportMarkdownWindow(context) {
  const settings = readSettings(context);
  const entries = await loadEntries(context);
  const grouped = groupEntries(entries, settings.groupBy);
  const keys = Array.from(grouped.keys()).sort().reverse();

  const sections = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const items = grouped.get(key);
    const lines = [
      '## ' + key + ' (' + items.length + ')',
      '',
      '| Date | Name | Type | Tag | Duration | Size |',
      '| --- | --- | --- | --- | --- | --- |'
    ];
    for (let j = 0; j < items.length; j++) {
      const e = items[j];
      lines.push(
        '| ' + escapeMarkdownCell(e.createdAt) +
        ' | ' + escapeMarkdownCell(e.name) +
        ' | ' + escapeMarkdownCell(e.type) +
        ' | ' + escapeMarkdownCell(e.tag || 'untagged') +
        ' | ' + escapeMarkdownCell(e.type === 'screenshot' ? '-' : formatDuration(e.duration)) +
        ' | ' + escapeMarkdownCell(formatBytes(e.size)) + ' |'
      );
    }
    sections.push(lines.join('\n'));
  }

  const md = '# HydroClips Clip Catalog\n\n' + (sections.length ? sections.join('\n\n') : '_No clips indexed yet._') + '\n';
  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Markdown Catalog</title>' +
    '<style>body{margin:0;padding:16px;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif}' +
    'textarea{width:100%;height:320px;background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:10px;font-family:monospace;font-size:12px;box-sizing:border-box}' +
    'button{margin-top:10px;padding:8px 14px;border:0;border-radius:6px;background:#38bdf8;color:#0f172a;font-weight:700;cursor:pointer;margin-right:8px}</style>' +
    '</head><body><h3 style="margin:0 0 10px">Markdown Catalog</h3>' +
    '<textarea id="md" readonly>' + escapeHTML(md) + '</textarea>' +
    '<div><button onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById(\'md\').value)">Copy Markdown</button>' +
    '<button onclick="window.hydro&&window.hydro.close()">Close</button></div></body></html>';

  await context.windows.open(MD_WINDOW_ID, {
    title: 'Auto Clip Organizer — Markdown Export',
    html,
    width: 720,
    height: 460,
    resizable: true
  });
  return { groups: keys.length, markdown: md };
}

async function indexClip(clip, context, defaultType) {
  const settings = readSettings(context);
  const safeClip = clip && typeof clip === 'object' ? clip : {};
  const entry = {
    id: String(safeClip.id || ''),
    name: String(safeClip.name || 'Unnamed'),
    type: String(safeClip.type || defaultType),
    tag: settings.defaultTag,
    duration: Number.isFinite(Number(safeClip.duration)) ? Number(safeClip.duration) : 0,
    size: Number.isFinite(Number(safeClip.size)) ? Number(safeClip.size) : 0,
    createdAt: String(safeClip.createdAt || new Date().toISOString())
  };
  const entries = await loadEntries(context);
  entries.push(entry);
  await context.storage.set(CATALOG_KEY, entries.slice(-LIMIT));
  await renderPanel(context);
  context.log('Indexed clip ' + entry.id, 'success');
}

module.exports = {
  async onInit(context) {
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Clip Organizer',
      icon: 'terminal',
      actions: [
        { id: 'open-catalog', label: 'Open Catalog Window', location: 'custom_tab', actionId: 'open_catalog_window', variant: 'primary' },
        { id: 'export-md', label: 'Export Markdown', location: 'custom_tab', actionId: 'export_markdown', variant: 'accent' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-organizer',
      label: 'Clip Organizer',
      icon: 'terminal',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await seedFromLibrary(context);
    await renderPanel(context);
  },
  async onClipSaved(clip, context) {
    await indexClip(clip, context, 'manual');
  },
  async onScreenshot(clip, context) {
    if (!readSettings(context).includeScreenshots) return;
    await indexClip(clip, context, 'screenshot');
  },
  async onWindowMessage(windowId, data, context) {
    if (windowId !== CATALOG_WINDOW_ID || !data || typeof data !== 'object') return;
    const id = String(data.id || '');
    if (!id) return;
    if (data.type === 'open') {
      await context.clips.open(id);
    } else if (data.type === 'reveal') {
      await context.clips.showInFolder(id);
    }
  },
  async onAction(actionId, context) {
    if (actionId === 'refresh') return renderPanel(context);
    if (actionId === 'open_catalog_window') return openCatalogWindow(context);
    if (actionId === 'export_markdown') return exportMarkdownWindow(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
