const TAB_ID = 'chat-dock';
const CHAT_WINDOW_ID = 'stream-chat-dock';
const CHANNEL_RE = /^[a-zA-Z0-9_-]{1,50}$/;

let isOpen = false;

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  const platforms = ['twitch', 'kick', 'custom'];
  const width = Number(raw.width);
  const height = Number(raw.height);
  const opacity = Number(raw.opacity);
  return {
    platform: platforms.indexOf(raw.platform) !== -1 ? raw.platform : 'twitch',
    channelName: typeof raw.channelName === 'string' ? raw.channelName.trim() : '',
    customChatUrl: typeof raw.customChatUrl === 'string' ? raw.customChatUrl.trim() : '',
    width: Number.isFinite(width) ? Math.max(260, Math.min(1200, Math.round(width))) : 380,
    height: Number.isFinite(height) ? Math.max(300, Math.min(1200, Math.round(height))) : 620,
    opacity: Number.isFinite(opacity) ? Math.max(0.3, Math.min(1, opacity)) : 0.92,
    alwaysOnTop: raw.alwaysOnTop !== false,
    shortcut: typeof raw.shortcut === 'string' && raw.shortcut.trim() ? raw.shortcut.trim() : 'Ctrl+Alt+C'
  };
}

function resolveChatUrl(settings) {
  if (settings.platform === 'custom') {
    if (!/^https:\/\/[^\s]+$/i.test(settings.customChatUrl)) {
      throw new Error('Configure a valid HTTPS customChatUrl first.');
    }
    return settings.customChatUrl;
  }
  if (!CHANNEL_RE.test(settings.channelName)) {
    throw new Error('Configure a valid channelName (letters, numbers, _ or -) first.');
  }
  if (settings.platform === 'kick') {
    return 'https://kick.com/' + encodeURIComponent(settings.channelName) + '/chatroom';
  }
  return 'https://www.twitch.tv/popout/' + encodeURIComponent(settings.channelName) + '/chat?darkpopout';
}

async function renderPanel(context) {
  const s = readSettings(context);
  let resolvedLabel = 'Not configured';
  try {
    resolvedLabel = resolveChatUrl(s);
  } catch (err) {
    resolvedLabel = err.message;
  }
  const html =
    '<div class="hctd-wrap"><style>.hctd-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px;line-height:1.6}</style>' +
      '<div><strong>Platform:</strong> ' + escapeHTML(s.platform) + '</div>' +
      '<div><strong>Chat window:</strong> ' + escapeHTML(isOpen ? 'Open' : 'Closed') + '</div>' +
      '<div><strong>Target:</strong> <code>' + escapeHTML(resolvedLabel) + '</code></div>' +
      '<div><strong>Hotkey:</strong> ' + escapeHTML(s.shortcut) + '</div>' +
    '</div>';
  await context.ui.setTabContent(TAB_ID, html);
  return { isOpen, platform: s.platform };
}

async function toggleChat(context) {
  if (isOpen) {
    await context.windows.close(CHAT_WINDOW_ID);
    isOpen = false;
    await renderPanel(context);
    return { isOpen };
  }
  const s = readSettings(context);
  const url = resolveChatUrl(s);
  await context.windows.open(CHAT_WINDOW_ID, {
    title: 'Live Chat — ' + (s.channelName || 'Custom'),
    url,
    width: s.width,
    height: s.height,
    alwaysOnTop: s.alwaysOnTop,
    opacity: s.opacity,
    resizable: true
  });
  isOpen = true;
  await renderPanel(context);
  return { isOpen, url };
}

module.exports = {
  async onInit(context) {
    const s = readSettings(context);
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Chat Dock',
      icon: 'message-square',
      actions: [
        { id: 'toggle-chat', label: 'Toggle Chat Window', location: 'custom_tab', actionId: 'toggle_chat', variant: 'primary' },
        { id: 'open-browser', label: 'Open in Browser', location: 'custom_tab', actionId: 'open_in_browser', variant: 'accent' },
        { id: 'refresh', label: 'Refresh', location: 'custom_tab', actionId: 'refresh', variant: 'default' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-chat-dock',
      label: 'Chat Dock',
      icon: 'message-square',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    await context.shortcuts.register('toggle-chat', s.shortcut);
    await renderPanel(context);
  },
  async onWindowClosed(windowId, context) {
    if (windowId === CHAT_WINDOW_ID) {
      isOpen = false;
      await renderPanel(context);
    }
  },
  async onShortcut(id, context) {
    if (id === 'toggle-chat') {
      try {
        await toggleChat(context);
      } catch (err) {
        await context.showNotification('Chat Dock', err.message, 'error');
      }
    }
  },
  async onAction(actionId, context) {
    if (actionId === 'toggle_chat') return toggleChat(context);
    if (actionId === 'open_in_browser') {
      const url = resolveChatUrl(readSettings(context));
      await context.openExternal(url);
      return { opened: url };
    }
    if (actionId === 'refresh') return renderPanel(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
