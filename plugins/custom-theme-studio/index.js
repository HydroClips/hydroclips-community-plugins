const TAB_ID = 'theme-studio';
const PRESET_KEYS = ['default', 'cyber-cyan', 'sunset-coral', 'emerald-matrix', 'midnight-violet', 'monochrome-pro'];
const PRESETS = {
  'default': { label: 'HydroClips Default', accent: null, css: '' },
  'cyber-cyan': { label: 'Cyber Cyan', accent: '#06b6d4', css: 'body{--accent:#06b6d4}' },
  'sunset-coral': { label: 'Sunset Coral', accent: '#ff5a36', css: 'body{--accent:#ff5a36}' },
  'emerald-matrix': { label: 'Emerald Matrix', accent: '#10b981', css: 'body{--accent:#10b981}' },
  'midnight-violet': { label: 'Midnight Violet', accent: '#8b5cf6', css: 'body{--accent:#8b5cf6}' },
  'monochrome-pro': { label: 'Monochrome Pro', accent: '#cbd5e1', css: 'body{--accent:#cbd5e1}' }
};

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function readSettings(context) {
  const raw = context.getConfig() || {};
  return {
    preset: PRESET_KEYS.indexOf(raw.preset) !== -1 ? raw.preset : 'cyber-cyan',
    compactCards: raw.compactCards === true
  };
}

async function applyTheme(context, presetKey, compactCards) {
  const key = PRESET_KEYS.indexOf(presetKey) !== -1 ? presetKey : 'default';
  const preset = PRESETS[key];
  if (preset.accent) {
    await context.ui.setAccent(preset.accent);
  } else {
    await context.ui.resetAccent();
  }
  const compactCss = compactCards ? ' .clip-card,.card{padding:8px!important;gap:6px!important}' : '';
  const combined = (preset.css + compactCss).trim();
  if (combined) {
    await context.ui.injectCss(combined);
  } else {
    await context.ui.removeCss();
  }
  await context.storage.set('activePreset', key);
  await context.storage.set('compactCards', Boolean(compactCards));
  return { preset: key, accent: preset.accent, compactCards: Boolean(compactCards) };
}

async function renderPanel(context) {
  const s = readSettings(context);
  const activeKey = await context.storage.get('activePreset', s.preset);
  const preset = PRESETS[activeKey] || PRESETS['default'];
  const swatches = PRESET_KEYS.map(function (k) {
    const p = PRESETS[k];
    const dot = p.accent || '#64748b';
    const mark = k === activeKey ? ' style="font-weight:700"' : '';
    return '<div' + mark + '><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:' + dot + ';margin-right:6px"></span>' + escapeHTML(p.label) + (k === activeKey ? ' (active)' : '') + '</div>';
  }).join('');
  await context.ui.setTabContent(
    TAB_ID,
    '<div class="hcts-wrap"><style>.hcts-wrap{font-family:sans-serif;padding:12px;color:#e5e7eb;font-size:13px;line-height:1.8}</style>' +
      '<div><strong>Active Theme:</strong> ' + escapeHTML(preset.label) + '</div>' +
      '<div style="margin-bottom:8px"><strong>Compact Cards:</strong> ' + escapeHTML(s.compactCards ? 'ON' : 'OFF') + '</div>' +
      swatches +
    '</div>'
  );
  return { preset: activeKey, accent: preset.accent };
}

module.exports = {
  async onInit(context) {
    const s = readSettings(context);
    await context.ui.registerTab({
      id: TAB_ID,
      title: 'Theme Studio',
      icon: 'sparkles',
      actions: [
        { id: 'apply-theme', label: 'Apply Selected', location: 'custom_tab', actionId: 'apply_theme', variant: 'primary' },
        { id: 'next-theme', label: 'Next Theme', location: 'custom_tab', actionId: 'next_theme', variant: 'accent' },
        { id: 'reset-theme', label: 'Reset Default', location: 'custom_tab', actionId: 'reset_theme', variant: 'danger' }
      ]
    });
    await context.ui.registerButton({
      id: 'open-theme-studio',
      label: 'Theme Studio',
      icon: 'sparkles',
      location: 'sidebar_actions',
      actionId: 'refresh',
      openTabId: TAB_ID
    });
    const savedPreset = await context.storage.get('activePreset', s.preset);
    const savedCompact = await context.storage.get('compactCards', s.compactCards);
    await applyTheme(context, savedPreset, savedCompact);
    await renderPanel(context);
  },
  async onAction(actionId, context) {
    const s = readSettings(context);
    if (actionId === 'apply_theme') {
      const res = await applyTheme(context, s.preset, s.compactCards);
      await renderPanel(context);
      await context.showNotification('Theme Studio', 'Applied ' + PRESETS[res.preset].label, 'success');
      return res;
    }
    if (actionId === 'next_theme') {
      const current = await context.storage.get('activePreset', s.preset);
      const next = PRESET_KEYS[(PRESET_KEYS.indexOf(current) + 1) % PRESET_KEYS.length];
      await context.saveConfig({ preset: next });
      const res = await applyTheme(context, next, s.compactCards);
      await renderPanel(context);
      return res;
    }
    if (actionId === 'reset_theme') {
      await context.saveConfig({ preset: 'default', compactCards: false });
      const res = await applyTheme(context, 'default', false);
      await renderPanel(context);
      await context.showNotification('Theme Studio', 'Restored default HydroClips theme.', 'info');
      return res;
    }
    if (actionId === 'refresh') return renderPanel(context);
    throw new Error('Unknown action: ' + actionId);
  }
};
