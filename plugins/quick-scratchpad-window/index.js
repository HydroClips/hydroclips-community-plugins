const NOTES_KEY = 'notes';
const TAB_ID = 'scratchpad';
const WINDOW_ID = 'scratchpad-win';

let isOpen = false;

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const opacity = Number(raw.opacity);
  return {
    alwaysOnTop: raw.alwaysOnTop !== false,
    opacity: Number.isFinite(opacity) ? Math.max(0.4, Math.min(1, opacity)) : 0.94,
    shortcut: typeof raw.shortcut === 'string' && raw.shortcut.trim() ? raw.shortcut.trim() : 'Ctrl+Alt+N'
  };
}

async function openPad(context) {
  const s = readSettings(context);
  const notes = String(await context.storage.get(NOTES_KEY, ''));
  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Quick Scratchpad</title>' +
    '<style>body{margin:0;padding:12px;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;display:flex;flex-direction:column;height:100vh;box-sizing:border-box}' +
    'textarea{flex:1;width:100%;resize:none;background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:10px;font:13px/1.5 ui-monospace,monospace;box-sizing:border-box}' +
    '.bar{display:flex;justify-content:space-between;align-items:center;margin-top:8px;font-size:11px;opacity:.85}' +
    'button{padding:5px 10px;border:1px solid #475569;border-radius:6px;background:#1e293b;color:#f8fafc;cursor:pointer}</style></head><body>' +
    '<textarea id="pad" placeholder="Jot down clip timestamps, callouts, video ideas...">' + escapeHTML(notes) + '</textarea>' +
    '<div class="bar"><span id="st">Auto-saved locally</span>' +
    '<div><button id="ts">+ Timestamp</button> <button id="cl">Close</button></div></div>' +
    '<script>' +
      'var pad=document.getElementById("pad"),st=document.getElementById("st"),t=null;' +
      'function save(){if(window.hydro){window.hydro.postMessage({type:"save",text:pad.value});st.textContent="Saved";}}' +
      'pad.addEventListener("input",function(){st.textContent="Saving...";clearTimeout(t);t=setTimeout(save,300);});' +
      'document.getElementById("ts").addEventListener("click",function(){pad.value+=(pad.value?"\\n":"")+"["+new Date().toLocaleTimeString()+"] ";save();});' +
      'document.getElementById("cl").addEventListener("click",function(){save();if(window.hydro)window.hydro.close();});' +
    '</script></body></html>';

  await context.windows.open(WINDOW_ID, {
    title: 'Quick Scratchpad',
    html,
    width: 380,
    height: 460,
    alwaysOnTop: s.alwaysOnTop,
    opacity: s.opacity,
    resizable: true
  });
  isOpen = true;
}

async function renderPanel(context) {
  const s = readSettings(context);
  const notes = String(await context.storage.get(NOTES_KEY, ''));
  const preview = notes ? notes.slice(0, 400) : 'No notes yet.';
  await context.ui.setTabContent(
    TAB_ID,
    '<div class="hcsp-wrap"><style>.hcsp-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px}' +
    '.hcsp-pre{white-space:pre-wrap;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:8px;padding:10px;margin-top:8px;font-family:monospace;font-size:12px}</style>' +
      '<div><strong>Window:</strong> ' + escapeHTML(isOpen ? 'Open' : 'Closed') + ' &middot; <strong>Hotkey:</strong> ' + escapeHTML(s.shortcut) + ' &middot; <strong>Length:</strong> ' + escapeHTML(String(notes.length)) + ' chars</div>' +
      '<div class="hcsp-pre">' + escapeHTML(preview) + '</div>' +
    '</div>'
  );
  return { isOpen, length: notes.length };
}

async function togglePad(context) {
  if (isOpen) {
    await context.windows.close(WINDOW_ID);
    isOpen = false;
  } else {
    await openPad(context);
  }
  return renderPanel(context);
}

module.exports = {
  async onInit(context) {
    const s = readSettings(context);
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Scratchpad',
      icon: 'terminal',
      actions: [
        { id: 'toggle-pad', label: 'Toggle Scratchpad', location: 'custom_tab', actionId: 'toggle_pad', variant: 'primary' },
        { id: 'clear-notes', label: 'Clear Notes', location: 'custom_tab', actionId: 'clear_notes', variant: 'danger' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-scratchpad',
      label: 'Scratchpad',
      icon: 'terminal',
      location: 'sidebar_actions',
      actionId: 'toggle_pad',
      openTabId: TAB_ID
    });
    await context.shortcuts.register('toggle-pad', s.shortcut);
    await context.tray.addItem('toggle-pad', 'Open Scratchpad');
    await renderPanel(context);
  },
  async onShortcut(id, context) {
    if (id === 'toggle-pad') await togglePad(context);
  },
  async onTrayClick(id, context) {
    if (id === 'toggle-pad') await togglePad(context);
  },
  async onWindowMessage(windowId, data, context) {
    if (windowId !== WINDOW_ID || !data || data.type !== 'save') return;
    await context.storage.set(NOTES_KEY, String(data.text || '').slice(0, 100000));
    await renderPanel(context);
  },
  async onWindowClosed(windowId, context) {
    if (windowId === WINDOW_ID) {
      isOpen = false;
      await renderPanel(context);
    }
  },
  async onAction(actionId, context) {
    if (actionId === 'toggle_pad') return togglePad(context);
    if (actionId === 'clear_notes') {
      await context.storage.set(NOTES_KEY, '');
      return renderPanel(context);
    }
    if (actionId === 'refresh') return renderPanel(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
