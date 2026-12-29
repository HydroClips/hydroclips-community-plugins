const TAB_ID = 'quick-launcher';
const WINDOW_ID = 'clip-quick-launcher-win';

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const limit = Number(raw.limit);
  return {
    limit: Number.isFinite(limit) && limit >= 5 ? Math.min(200, Math.floor(limit)) : 40,
    alwaysOnTop: raw.alwaysOnTop !== false,
    shortcut: typeof raw.shortcut === 'string' && raw.shortcut.trim() ? raw.shortcut.trim() : 'Ctrl+Alt+L'
  };
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

async function openLauncher(context) {
  const s = readSettings(context);
  const clips = await context.clips.list(s.limit);
  const rows = clips.map(function (c) {
    const id = escapeHTML(c.id || '');
    const name = escapeHTML(c.name || c.id || 'Unnamed');
    const type = escapeHTML(c.type || 'manual');
    const dur = c.type === 'screenshot' ? 'IMG' : formatDuration(c.duration);
    const hay = escapeHTML((String(c.name || '') + ' ' + String(c.type || '')).toLowerCase());
    return (
      '<div class="item" data-search="' + hay + '">' +
        '<div><strong>' + name + '</strong><div class="meta">' + type + ' &middot; ' + escapeHTML(dur) + '</div></div>' +
        '<div class="btns">' +
          '<button data-act="open" data-id="' + id + '">Play</button>' +
          '<button data-act="reveal" data-id="' + id + '">Folder</button>' +
        '</div>' +
      '</div>'
    );
  }).join('');

  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Clip Quick Launcher</title>' +
    '<style>body{margin:0;padding:14px;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif}' +
    'input{width:100%;padding:9px 11px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#f8fafc;margin-bottom:10px;box-sizing:border-box}' +
    '.item{display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:8px;background:#1e293b;margin-bottom:6px;gap:10px}' +
    '.meta{font-size:11px;opacity:.7;margin-top:2px}.btns{display:flex;gap:6px;flex-shrink:0}' +
    'button{padding:5px 10px;border:1px solid #475569;border-radius:6px;background:#0f172a;color:#f8fafc;cursor:pointer;font-size:12px}' +
    'button:hover{background:#334155}</style></head><body>' +
    '<input id="q" type="search" placeholder="Search ' + clips.length + ' recent clips..." autofocus />' +
    '<div id="list">' + (rows || '<div style="opacity:.7">No clips found.</div>') + '</div>' +
    '<script>' +
      'var q=document.getElementById("q"),list=document.getElementById("list");' +
      'q.addEventListener("input",function(){var t=q.value.trim().toLowerCase(),items=list.getElementsByClassName("item");' +
      'for(var i=0;i<items.length;i++){items[i].style.display=(!t||(items[i].getAttribute("data-search")||"").indexOf(t)!==-1)?"":"none";}});' +
      'list.addEventListener("click",function(ev){var el=ev.target;if(!el||!el.getAttribute)return;var a=el.getAttribute("data-act"),id=el.getAttribute("data-id");' +
      'if(a&&id&&window.hydro){window.hydro.postMessage({type:a,id:id});}});' +
    '</script></body></html>';

  await context.windows.open(WINDOW_ID, {
    title: 'Clip Quick Launcher',
    html,
    width: 520,
    height: 540,
    alwaysOnTop: s.alwaysOnTop,
    resizable: true
  });
  return { count: clips.length };
}

async function renderPanel(context) {
  const s = readSettings(context);
  const clips = await context.clips.list(s.limit);
  await context.ui.setTabContent(
    TAB_ID,
    '<div class="hcql-wrap"><style>.hcql-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px;line-height:1.6}</style>' +
      '<div><strong>Clips ready:</strong> ' + escapeHTML(String(clips.length)) + '</div>' +
      '<div><strong>Hotkey:</strong> ' + escapeHTML(s.shortcut) + '</div>' +
      '<div style="opacity:.75;margin-top:6px">Click <strong>Open Launcher</strong> or use the hotkey to search and play clips from anywhere.</div>' +
    '</div>'
  );
  return { count: clips.length };
}

module.exports = {
  async onInit(context) {
    const s = readSettings(context);
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Quick Launcher',
      icon: 'play',
      actions: [
        { id: 'open-launcher', label: 'Open Launcher', location: 'custom_tab', actionId: 'open_launcher', variant: 'primary' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' }
      ]
    });
    await context.ui.registerButton({
      id: 'quick-launch-btn',
      label: 'Quick Launcher',
      icon: 'play',
      location: 'sidebar_actions',
      actionId: 'open_launcher',
      openTabId: TAB_ID
    });
    await context.shortcuts.register('open-launcher', s.shortcut);
    await context.tray.addItem('open-launcher', 'Quick Clip Launcher');
    await renderPanel(context);
  },
  async onShortcut(id, context) {
    if (id === 'open-launcher') await openLauncher(context);
  },
  async onTrayClick(id, context) {
    if (id === 'open-launcher') await openLauncher(context);
  },
  async onWindowMessage(windowId, data, context) {
    if (windowId !== WINDOW_ID || !data || typeof data !== 'object') return;
    const id = String(data.id || '');
    if (!id) return;
    if (data.type === 'open') await context.clips.open(id);
    else if (data.type === 'reveal') await context.clips.showInFolder(id);
  },
  async onAction(actionId, context) {
    if (actionId === 'open_launcher') return openLauncher(context);
    if (actionId === 'refresh') return renderPanel(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
