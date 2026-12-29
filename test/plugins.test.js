'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PLUGINS_ROOT = path.resolve(__dirname, '..', 'plugins');
const XSS_PAYLOAD = '<script>alert(1)</script><img src=x onerror=1>';

const SAMPLE_CLIPS = [
  {
    id: 'clip-1',
    name: 'Ace Clutch',
    duration: 24,
    size: 8000000,
    createdAt: '2026-12-28T12:00:00.000Z',
    type: 'instant_replay',
    audioTracks: [
      { index: 0, role: 'system', label: 'Desktop' },
      { index: 1, role: 'microphone', label: 'Mic' }
    ]
  },
  {
    id: 'clip-2',
    name: 'Edited Highlight',
    sourceClipId: 'clip-1',
    duration: 12,
    size: 4000000,
    createdAt: '2026-12-28T13:00:00.000Z',
    type: 'instant_replay',
    audioTracks: [{ index: 0, role: 'system', label: 'Desktop' }],
    edit: { start: 2, end: 14, systemGain: 1, microphoneGain: 0, mixedGain: 0 }
  }
];

function deepClone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

function createV215Sandbox(slug, options = {}) {
  const pluginDir = path.join(PLUGINS_ROOT, slug);
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  if (options.configOverride) {
    manifest.config = Object.assign({}, manifest.config, deepClone(options.configOverride));
  }
  if (typeof options.enabled === 'boolean') manifest.enabled = options.enabled;

  const storage = new Map();
  const logs = [];
  const notifications = [];
  const buttons = new Map();
  const tabs = new Map();
  const windows = new Map();
  const overlays = new Map();
  const shortcuts = new Map();
  const trayItems = new Map();
  const externalUrls = [];
  const openedClips = [];
  const revealedClips = [];
  const timers = new Set();
  const intervals = new Set();
  let injectedCss = '';
  let accent = null;

  const context = {
    get manifest() { return deepClone(manifest); },
    getConfig() { return deepClone(manifest.config || {}); },
    async saveConfig(values) {
      manifest.config = Object.assign({}, manifest.config || {}, deepClone(values));
    },
    log(msg, level = 'info') { logs.push({ msg: String(msg), level }); },
    async showNotification(title, msg, type = 'success') {
      notifications.push({ title: String(title), msg: String(msg), type });
    },
    async fetch(url, init) {
      if (typeof options.fetchImpl === 'function') return options.fetchImpl(url, init);
      throw new Error('No mock fetchImpl configured');
    },
    async openExternal(url) { externalUrls.push(String(url)); },
    storage: {
      async get(k, fb) { return storage.has(String(k)) ? deepClone(storage.get(String(k))) : deepClone(fb); },
      async set(k, v) { storage.set(String(k), deepClone(v)); },
      async remove(k) { storage.delete(String(k)); },
      async all() {
        const o = {};
        for (const [k, v] of storage.entries()) o[k] = deepClone(v);
        return o;
      },
      async clear() { storage.clear(); }
    },
    ui: {
      async registerButton(b) { buttons.set(b.id, deepClone(b)); },
      async removeButton(id) { buttons.delete(id); },
      async registerTab(t) { tabs.set(t.id, Object.assign({ content: '', actions: [] }, deepClone(t))); },
      async updateTab(id, u) { if (tabs.has(id)) Object.assign(tabs.get(id), deepClone(u)); },
      async setTabContent(id, html) { if (tabs.has(id)) tabs.get(id).content = String(html); },
      async removeTab(id) { tabs.delete(id); },
      async injectCss(css) { injectedCss = String(css); },
      async removeCss() { injectedCss = ''; },
      async setAccent(hex) { accent = String(hex); },
      async resetAccent() { accent = null; }
    },
    window: {
      async getMode() { return 'window'; },
      async setMode() {},
      async hide() {}
    },
    windows: {
      async open(id, opts) { windows.set(id, deepClone(opts)); },
      async update(id, u) { if (windows.has(id)) Object.assign(windows.get(id), deepClone(u)); },
      async close(id) { windows.delete(id); },
      async post() {},
      async list() { return Array.from(windows.values()).map(deepClone); },
      async closeAll() { windows.clear(); }
    },
    overlays: {
      async open(id, opts) { overlays.set(id, deepClone(opts)); },
      async update(id, u) { if (overlays.has(id)) Object.assign(overlays.get(id), deepClone(u)); },
      async close(id) { overlays.delete(id); },
      async post() {},
      async list() { return Array.from(overlays.values()).map(deepClone); },
      async closeAll() { overlays.clear(); }
    },
    shortcuts: {
      async register(id, acc) { shortcuts.set(id, acc); },
      async unregister(id) { shortcuts.delete(id); }
    },
    tray: {
      async addItem(id, label) { trayItems.set(id, label); },
      async removeItem(id) { trayItems.delete(id); }
    },
    clips: {
      async list(limit) {
        const list = options.initialClips || SAMPLE_CLIPS;
        return deepClone(list.slice(0, limit || list.length));
      },
      async open(id) { openedClips.push(String(id)); },
      async showInFolder(id) { revealedClips.push(String(id)); }
    }
  };

  const entryPath = path.join(pluginDir, manifest.main || 'index.js');
  const code = fs.readFileSync(entryPath, 'utf8');
  const moduleObj = { exports: {} };
  const vmCtx = vm.createContext({
    module: moduleObj,
    exports: moduleObj.exports,
    console: {
      log: (...a) => logs.push({ msg: a.join(' '), level: 'info' }),
      info: (...a) => logs.push({ msg: a.join(' '), level: 'info' }),
      warn: (...a) => logs.push({ msg: a.join(' '), level: 'warn' }),
      error: (...a) => logs.push({ msg: a.join(' '), level: 'error' })
    },
    setTimeout: (fn, ms, ...a) => {
      const h = setTimeout(() => { timers.delete(h); fn(...a); }, ms);
      timers.add(h);
      return h;
    },
    clearTimeout: (h) => { timers.delete(h); clearTimeout(h); },
    setInterval: (fn, ms, ...a) => {
      const h = setInterval(fn, ms, ...a);
      intervals.add(h);
      return h;
    },
    clearInterval: (h) => { intervals.delete(h); clearInterval(h); },
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    path: { join: path.join, basename: path.basename, dirname: path.dirname, extname: path.extname, sep: path.sep },
    __dirname: pluginDir
  });

  new vm.Script(code, { filename: entryPath }).runInContext(vmCtx);

  return {
    mod: moduleObj.exports,
    context,
    storage,
    logs,
    notifications,
    buttons,
    tabs,
    windows,
    overlays,
    shortcuts,
    trayItems,
    externalUrls,
    openedClips,
    revealedClips,
    getInjectedCss: () => injectedCss,
    getAccent: () => accent,
    cleanup() {
      for (const h of timers) clearTimeout(h);
      for (const h of intervals) clearInterval(h);
      timers.clear();
      intervals.clear();
    }
  };
}

test('all 16 plugins load cleanly inside strict v2.1.5 Web Worker sandbox (no fs, no Buffer)', () => {
  const dirs = fs.readdirSync(PLUGINS_ROOT).filter((n) => fs.statSync(path.join(PLUGINS_ROOT, n)).isDirectory());
  assert.equal(dirs.length, 16);
  for (const slug of dirs) {
    const sb = createV215Sandbox(slug, { enabled: false });
    assert.equal(typeof sb.mod.onInit, 'function', `${slug} missing onInit`);
    assert.equal(typeof sb.mod.onAction, 'function', `${slug} missing onAction`);
    sb.cleanup();
  }
});

test('session-analytics v2 tracks edited clips, escapes XSS, opens CSV window, and resets', async () => {
  const sb = createV215Sandbox('session-analytics', { configOverride: { storageWarningMB: '1' } });
  await sb.mod.onInit(sb.context);
  await sb.mod.onClipSaved({ id: 'x', name: XSS_PAYLOAD, duration: 15, size: 1200000, type: 'manual' }, sb.context);
  await sb.mod.onScreenshot({ id: 's', name: 'Shot', duration: 0, size: 200000, type: 'screenshot' }, sb.context);
  const html = sb.tabs.get('analytics').content;
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  const csvRes = await sb.mod.onAction('export_csv', sb.context);
  assert.ok(sb.windows.has('analytics-csv'));
  assert.ok(csvRes.csv.includes('is_edited'));
  await sb.mod.onAction('reset_stats', sb.context);
  assert.equal((await sb.mod.onAction('refresh', sb.context)).totalItems, 0);
  sb.cleanup();
});

test('discord-clip-notifier v2 redacts webhook URL and enforces busy guard', async () => {
  const SECRET = 'https://discord.com/api/webhooks/111222333444/SECRET_TOK_999';
  let calls = 0;
  let release;
  const sb = createV215Sandbox('discord-clip-notifier', {
    configOverride: { webhookUrl: SECRET, autoSend: true },
    fetchImpl: () => {
      calls++;
      if (calls === 1) return Promise.resolve({ ok: true, status: 204 });
      if (calls === 2) return Promise.reject(new Error('Fail at ' + SECRET));
      return new Promise((res) => { release = () => res({ ok: true, status: 204 }); });
    }
  });
  await sb.mod.onInit(sb.context);
  assert.equal((await sb.mod.onAction('test_webhook', sb.context)).ok, true);
  await assert.rejects(() => sb.mod.onAction('test_webhook', sb.context), (e) => !e.message.includes('SECRET_TOK_999'));
  const inflight = sb.mod.onAction('test_webhook', sb.context);
  assert.equal((await sb.mod.onAction('test_webhook', sb.context)).skipped, true);
  release();
  await inflight;
  assert.ok(!sb.tabs.get('discord-status').content.includes('SECRET_TOK_999'));
  sb.cleanup();
});

test('auto-clip-organizer v2 opens searchable window and routes Play/Folder messages', async () => {
  const sb = createV215Sandbox('auto-clip-organizer');
  await sb.mod.onInit(sb.context);
  await sb.mod.onAction('open_catalog_window', sb.context);
  assert.ok(sb.windows.has('organizer-catalog'));
  await sb.mod.onWindowMessage('organizer-catalog', { type: 'open', id: 'clip-1' }, sb.context);
  await sb.mod.onWindowMessage('organizer-catalog', { type: 'reveal', id: 'clip-2' }, sb.context);
  assert.deepEqual(sb.openedClips, ['clip-1']);
  assert.deepEqual(sb.revealedClips, ['clip-2']);
  await sb.mod.onAction('export_markdown', sb.context);
  assert.ok(sb.windows.has('organizer-markdown'));
  sb.cleanup();
});

test('obs-stream-markers v2 registers hotkey/tray, shows toast overlay, exports chapters & CSV', async () => {
  const sb = createV215Sandbox('obs-stream-markers');
  await sb.mod.onInit(sb.context);
  assert.ok(sb.shortcuts.has('drop-marker'));
  assert.ok(sb.trayItems.has('drop-marker'));
  await sb.mod.onShortcut('drop-marker', sb.context);
  await sb.mod.onTrayClick('drop-marker', sb.context);
  assert.ok(sb.overlays.has('marker-toast'));
  const ch = await sb.mod.onAction('export_chapters', sb.context);
  assert.ok(ch.text.includes('00:00'));
  const csv = await sb.mod.onAction('export_csv', sb.context);
  assert.ok(csv.csv.includes('Marker Name,Description,In,Out,Marker Type,Color'));
  sb.cleanup();
});

test('overlay/HUD plugins (rec-hud, crosshair, clock-hud, goal-streak, break-reminder) work properly', async () => {
  const rec = createV215Sandbox('live-rec-hud-overlay');
  await rec.mod.onInit(rec.context);
  await rec.mod.onRecordingStart(rec.context);
  assert.ok(rec.overlays.has('rec-hud-overlay'));
  await rec.mod.onRecordingStop(rec.context);
  await rec.mod.onClipSaved(SAMPLE_CLIPS[0], rec.context);
  assert.ok(rec.overlays.has('rec-hud-overlay'));
  rec.cleanup();

  const xh = createV215Sandbox('crosshair-overlay', { configOverride: { color: 'red;background:url(evil)' } });
  await xh.mod.onInit(xh.context);
  await xh.mod.onAction('toggle_crosshair', xh.context);
  assert.ok(xh.overlays.has('crosshair-svg'));
  assert.ok(!xh.overlays.get('crosshair-svg').html.includes('evil'));
  assert.equal((await xh.mod.onAction('cycle_style', xh.context)).style, 'dot');
  xh.cleanup();

  const clk = createV215Sandbox('session-clock-hud');
  await clk.mod.onInit(clk.context);
  await clk.mod.onAction('toggle_clock', clk.context);
  assert.ok(clk.overlays.has('session-clock-overlay'));
  clk.cleanup();

  const goal = createV215Sandbox('clip-goal-streak-tracker', { configOverride: { dailyTarget: 1, excludeEditedClips: true } });
  await goal.mod.onInit(goal.context);
  await goal.mod.onClipSaved(SAMPLE_CLIPS[1], goal.context); // edited -> excluded
  assert.equal((await goal.mod.onAction('refresh', goal.context)).count, 0);
  await goal.mod.onClipSaved(SAMPLE_CLIPS[0], goal.context); // counts -> hits goal
  assert.equal((await goal.mod.onAction('refresh', goal.context)).streak, 1);
  goal.cleanup();

  const brk = createV215Sandbox('break-hydration-reminder');
  await brk.mod.onInit(brk.context);
  const fired = await brk.mod.onAction('trigger_now', brk.context);
  assert.equal(fired.count, 1);
  assert.ok(brk.overlays.has('break-banner'));
  brk.cleanup();
});

test('window/theme/audio/AI/router plugins work properly', async () => {
  const chat = createV215Sandbox('twitch-chat-dock', { configOverride: { platform: 'twitch', channelName: 'shroud' } });
  await chat.mod.onInit(chat.context);
  const opened = await chat.mod.onAction('toggle_chat', chat.context);
  assert.ok(opened.url.includes('twitch.tv/popout/shroud/chat'));
  await chat.mod.onAction('open_in_browser', chat.context);
  assert.equal(chat.externalUrls.length, 1);
  chat.cleanup();

  const theme = createV215Sandbox('custom-theme-studio');
  await theme.mod.onInit(theme.context);
  assert.equal(theme.getAccent(), '#06b6d4');
  await theme.mod.onAction('reset_theme', theme.context);
  assert.equal(theme.getAccent(), null);
  theme.cleanup();

  const ql = createV215Sandbox('clip-quick-launcher');
  await ql.mod.onInit(ql.context);
  await ql.mod.onAction('open_launcher', ql.context);
  await ql.mod.onWindowMessage('clip-quick-launcher-win', { type: 'open', id: 'clip-1' }, ql.context);
  assert.deepEqual(ql.openedClips, ['clip-1']);
  ql.cleanup();

  const aiAudio = createV215Sandbox('multi-track-audio-inspector');
  await aiAudio.mod.onInit(aiAudio.context);
  await aiAudio.mod.onClipSaved(SAMPLE_CLIPS[0], aiAudio.context);
  await aiAudio.mod.onClipSaved(SAMPLE_CLIPS[1], aiAudio.context);
  const auditStats = await aiAudio.mod.onAction('refresh', aiAudio.context);
  assert.equal(auditStats.passed, 1);
  assert.equal(auditStats.warned, 1);
  aiAudio.cleanup();

  const pad = createV215Sandbox('quick-scratchpad-window');
  await pad.mod.onInit(pad.context);
  await pad.mod.onAction('toggle_pad', pad.context);
  await pad.mod.onWindowMessage('scratchpad-win', { type: 'save', text: 'Callout at 02:15' }, pad.context);
  assert.ok(pad.tabs.get('scratchpad').content.includes('Callout at 02:15'));
  pad.cleanup();

  const ai = createV215Sandbox('ai-clip-title-generator', {
    configOverride: { apiUrl: 'https://api.example.com/v1/chat/completions', apiKey: 'sk-test-secret' },
    fetchImpl: () => Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'Wild Clutch!\n#gaming #shorts' } }] })
    })
  });
  await ai.mod.onInit(ai.context);
  const local = await ai.mod.onAction('generate_local_ideas', ai.context);
  assert.equal(local.source, 'local');
  const remote = await ai.mod.onAction('generate_latest', ai.context);
  assert.equal(remote.source, 'api');
  assert.ok(!ai.tabs.get('ai-titles').content.includes('sk-test-secret'));
  ai.cleanup();

  const router = createV215Sandbox('webhook-multi-router', {
    configOverride: {
      format: 'slack',
      endpoint1Name: 'Team',
      endpoint1Url: 'https://hooks.example.com/a',
      endpoint2Name: 'Ops',
      endpoint2Url: 'https://hooks.example.com/b'
    },
    fetchImpl: () => Promise.resolve({ ok: true, status: 200 })
  });
  await router.mod.onInit(router.context);
  const res = await router.mod.onAction('test_routes', router.context);
  assert.equal(res.sent, 2);
  assert.ok(!router.tabs.get('webhook-router').content.includes('hooks.example.com'));
  router.cleanup();
});
