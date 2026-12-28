'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const PLUGINS_ROOT = path.resolve(__dirname, '..', 'plugins');
const XSS_PAYLOAD = '<script>alert(1)</script><img src=x onerror=1>';

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function createStrictSandbox(pluginDir, options = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  if (options.configOverride) {
    manifest.config = Object.assign({}, manifest.config, options.configOverride);
  }
  if (typeof options.enabled === 'boolean') {
    manifest.enabled = options.enabled;
  }

  const logs = [];
  const notifications = [];
  const buttons = new Map();
  const tabs = new Map();
  const timers = new Set();

  const context = {
    get manifest() {
      return JSON.parse(JSON.stringify(manifest));
    },
    getConfig() {
      return JSON.parse(JSON.stringify(manifest.config || {}));
    },
    saveConfig(values) {
      manifest.config = Object.assign({}, manifest.config || {}, JSON.parse(JSON.stringify(values)));
    },
    log(message, level = 'info') {
      logs.push({ message: String(message), level });
    },
    showNotification(title, message, type = 'success') {
      notifications.push({ title: String(title), message: String(message), type });
    },
    fetch(url, init) {
      if (typeof options.fetchImpl === 'function') {
        return options.fetchImpl(url, init);
      }
      return Promise.reject(new Error('No mock fetchImpl configured'));
    },
    ui: {
      registerButton(btn) { buttons.set(btn.id, JSON.parse(JSON.stringify(btn))); },
      removeButton(id) { buttons.delete(id); },
      registerTab(tab) { tabs.set(tab.id, Object.assign({ content: '', actions: [] }, JSON.parse(JSON.stringify(tab)))); },
      removeTab(id) { tabs.delete(id); },
      updateTab(id, updates) {
        const t = tabs.get(id);
        if (t) Object.assign(t, JSON.parse(JSON.stringify(updates)));
      },
      setTabContent(id, html) {
        const t = tabs.get(id);
        if (t) t.content = String(html);
      }
    }
  };

  const entryPath = path.join(pluginDir, manifest.main || 'index.js');
  const code = fs.readFileSync(entryPath, 'utf8');
  const moduleObj = { exports: {} };
  const vmCtx = vm.createContext({
    module: moduleObj,
    exports: moduleObj.exports,
    console: {
      log: (...a) => logs.push({ message: a.join(' '), level: 'info' }),
      info: (...a) => logs.push({ message: a.join(' '), level: 'info' }),
      warn: (...a) => logs.push({ message: a.join(' '), level: 'warn' }),
      error: (...a) => logs.push({ message: a.join(' '), level: 'error' })
    },
    setTimeout: (fn, ms, ...a) => {
      const h = setTimeout(() => { timers.delete(h); fn(...a); }, ms);
      timers.add(h);
      return h;
    },
    clearTimeout: (h) => { timers.delete(h); clearTimeout(h); },
    setInterval: (fn, ms, ...a) => {
      const h = setInterval(fn, ms, ...a);
      timers.add(h);
      return h;
    },
    clearInterval: (h) => { timers.delete(h); clearInterval(h); },
    Buffer,
    path,
    fs,
    __dirname: pluginDir
  });

  new vm.Script(code, { filename: entryPath }).runInContext(vmCtx);
  const mod = moduleObj.exports;

  return {
    mod,
    context,
    logs,
    notifications,
    buttons,
    tabs,
    cleanup() {
      for (const h of timers) {
        clearTimeout(h);
        clearInterval(h);
      }
      timers.clear();
    }
  };
}

function assertNoRuntimeJson(dir, allowed = new Set(['plugin.json'])) {
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.json') && !allowed.has(entry.name)) {
        assert.fail(`Unexpected runtime .json file created: ${full}`);
      }
    }
  };
  walk(dir);
}

test('all plugins load cleanly when disabled with no top-level side effects', () => {
  for (const name of fs.readdirSync(PLUGINS_ROOT)) {
    const src = path.join(PLUGINS_ROOT, name);
    if (!fs.statSync(src).isDirectory()) continue;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `hc-disabled-${name}-`));
    try {
      copyDir(src, tmp);
      const before = fs.readdirSync(tmp).sort();
      const sb = createStrictSandbox(tmp, { enabled: false });
      assert.equal(typeof sb.mod.onInit, 'function');
      assert.equal(typeof sb.mod.onAction, 'function');
      const after = fs.readdirSync(tmp).sort();
      assert.deepEqual(after, before);
      sb.cleanup();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
});

test('session-analytics tracks clips, normalizes string numbers, escapes XSS, exports CSV, and resets', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-analytics-'));
  try {
    copyDir(path.join(PLUGINS_ROOT, 'session-analytics'), tmp);
    const sb = createStrictSandbox(tmp, {
      configOverride: {
        includeScreenshots: true,
        storageWarningMB: '1',
        showStorageWarning: true,
        recentLimit: 'invalid'
      }
    });

    sb.mod.onInit(sb.context);
    await sb.mod.onRecordingStart(sb.context);
    await sb.mod.onClipSaved({
      id: 'c1',
      name: XSS_PAYLOAD,
      duration: 20,
      size: 600000,
      createdAt: '2026-10-09T12:00:00.000Z',
      type: 'manual'
    }, sb.context);
    await sb.mod.onClipSaved({
      id: 'c2',
      name: 'Replay, "Best"',
      duration: 30,
      size: 700000,
      createdAt: '2026-10-09T12:05:00.000Z',
      type: 'instant_replay'
    }, sb.context);
    await sb.mod.onScreenshot({
      id: 's1',
      name: 'Shot 1',
      duration: 0,
      size: 100000,
      createdAt: '2026-10-09T12:06:00.000Z',
      type: 'screenshot'
    }, sb.context);
    await sb.mod.onRecordingStop(sb.context);

    const html = sb.tabs.get('analytics').content;
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(sb.notifications.some((n) => /threshold/i.test(n.message)));

    const stats = await sb.mod.onAction('refresh', sb.context);
    assert.equal(stats.videoCount, 2);
    assert.equal(stats.manualCount, 1);
    assert.equal(stats.replayCount, 1);
    assert.equal(stats.screenshotCount, 1);
    assert.equal(stats.totalDuration, 50);

    const csvRes = await sb.mod.onAction('export_csv', sb.context);
    assert.equal(csvRes.rows, 3);
    const csvText = fs.readFileSync(path.join(tmp, 'session-summary.csv'), 'utf8');
    assert.ok(csvText.includes('"Replay, ""Best"""'));

    await assert.rejects(() => sb.mod.onAction('does_not_exist', sb.context));

    const resetRes = await sb.mod.onAction('reset_stats', sb.context);
    assert.equal(resetRes.totalItems, 0);
    assertNoRuntimeJson(tmp);
    sb.cleanup();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('discord-clip-notifier validates URL, handles fetch success/error/busy, and never leaks token', async () => {
  const SECRET_URL = 'https://discord.com/api/webhooks/123456789012345678/SUPER_SECRET_TOKEN_XYZ';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-discord-'));
  try {
    copyDir(path.join(PLUGINS_ROOT, 'discord-clip-notifier'), tmp);

    // 1. Unconfigured should reject cleanly
    const sbUnconf = createStrictSandbox(tmp);
    sbUnconf.mod.onInit(sbUnconf.context);
    await assert.rejects(() => sbUnconf.mod.onAction('test_webhook', sbUnconf.context), /Discord webhook/i);
    sbUnconf.cleanup();

    // 2. Configured with mock fetch (success + error + busy skip)
    let callCount = 0;
    let releaseDeferred = null;
    const sb = createStrictSandbox(tmp, {
      configOverride: {
        webhookUrl: SECRET_URL,
        autoSend: true,
        includeScreenshots: false,
        minDurationSeconds: '10',
        botUsername: 'HydroBot'
      },
      fetchImpl: (url) => {
        callCount++;
        assert.equal(url, SECRET_URL);
        if (callCount === 1) {
          return Promise.resolve({ ok: true, status: 204 });
        }
        if (callCount === 2) {
          return Promise.reject(new Error('Network fail reaching ' + SECRET_URL));
        }
        return new Promise((resolve) => {
          releaseDeferred = () => resolve({ ok: true, status: 204 });
        });
      }
    });

    sb.mod.onInit(sb.context);
    const okRes = await sb.mod.onAction('test_webhook', sb.context);
    assert.deepEqual(JSON.parse(JSON.stringify(okRes)), { ok: true, status: 204 });

    // Error must redact secret URL
    await assert.rejects(
      () => sb.mod.onAction('test_webhook', sb.context),
      (err) => {
        assert.ok(!err.message.includes('SUPER_SECRET_TOKEN_XYZ'));
        assert.ok(err.message.includes('[REDACTED_WEBHOOK_URL]'));
        return true;
      }
    );

    // Busy concurrency guard
    const inFlight = sb.mod.onAction('test_webhook', sb.context);
    const skipped = await sb.mod.onAction('test_webhook', sb.context);
    assert.deepEqual(JSON.parse(JSON.stringify(skipped)), { skipped: true });
    releaseDeferred();
    await inFlight;

    // Below minDuration should not trigger fetch
    const callsBeforeShort = callCount;
    sb.mod.onClipSaved({ id: 'short', name: 'Too Short', duration: 3, size: 1000, type: 'manual' }, sb.context);
    assert.equal(callCount, callsBeforeShort);

    // Secret must never appear in HTML, logs, or delivery log file
    const html = sb.tabs.get('discord-status').content;
    assert.ok(!html.includes('SUPER_SECRET_TOKEN_XYZ'));
    for (const log of sb.logs) {
      assert.ok(!log.message.includes('SUPER_SECRET_TOKEN_XYZ'));
    }
    const logFile = fs.readFileSync(path.join(tmp, 'delivery-log.jsonl'), 'utf8');
    assert.ok(!logFile.includes('SUPER_SECRET_TOKEN_XYZ'));

    await assert.rejects(() => sb.mod.onAction('nope', sb.context));
    await sb.mod.onAction('clear_log', sb.context);
    assertNoRuntimeJson(tmp);
    sb.cleanup();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('auto-clip-organizer creates catalog.jsonl, Markdown catalog, and XSS-safe searchable HTML', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-organizer-'));
  try {
    copyDir(path.join(PLUGINS_ROOT, 'auto-clip-organizer'), tmp);
    const sb = createStrictSandbox(tmp, {
      configOverride: { groupBy: 'month', autoWriteMarkdown: true, defaultTag: 'fps' }
    });
    sb.mod.onInit(sb.context);
    await sb.mod.onClipSaved({
      id: 'c1',
      name: XSS_PAYLOAD + ' | pipe',
      filePath: 'C:\\Videos\\c1.mp4',
      duration: 18,
      size: 2048000,
      createdAt: '2026-10-09T14:00:00.000Z',
      type: 'manual'
    }, sb.context);
    await sb.mod.onScreenshot({
      id: 's1',
      name: 'Scoreboard',
      filePath: 'C:\\Videos\\s1.png',
      duration: 0,
      size: 300000,
      createdAt: '2026-10-10T09:00:00.000Z',
      type: 'screenshot'
    }, sb.context);

    const mdPath = path.join(tmp, 'catalog', '2026-10.md');
    assert.ok(fs.existsSync(mdPath));
    const mdText = fs.readFileSync(mdPath, 'utf8');
    assert.ok(mdText.includes('\\| pipe'));
    assert.ok(mdText.includes('fps'));

    const rebuilt = await sb.mod.onAction('rebuild_markdown', sb.context);
    assert.equal(rebuilt.files.length, 1);

    const htmlRes = await sb.mod.onAction('export_html', sb.context);
    assert.equal(htmlRes.count, 2);
    const exportedHtml = fs.readFileSync(path.join(tmp, 'clip-index.html'), 'utf8');
    assert.ok(!exportedHtml.includes('<script>alert(1)</script>'));
    assert.ok(exportedHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

    const panelHtml = sb.tabs.get('organizer').content;
    assert.ok(panelHtml.includes('2026-10'));
    await assert.rejects(() => sb.mod.onAction('bad', sb.context));
    assertNoRuntimeJson(tmp);
    sb.cleanup();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('obs-stream-markers drops live markers and exports YouTube chapters and editing CSV', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-markers-'));
  try {
    copyDir(path.join(PLUGINS_ROOT, 'obs-stream-markers'), tmp);
    const sb = createStrictSandbox(tmp, {
      configOverride: { autoMarkClips: true, autoMarkScreenshots: true, defaultMarkerLabel: 'Clutch', fps: '60' }
    });
    sb.mod.onInit(sb.context);
    await sb.mod.onRecordingStart(sb.context);
    await sb.mod.onAction('drop_marker', sb.context, { label: XSS_PAYLOAD });
    await sb.mod.onClipSaved({ id: 'c1', name: 'Final Round', duration: 15, size: 1200000, type: 'instant_replay' }, sb.context);
    await sb.mod.onScreenshot({ id: 's1', name: 'Victory Screen', duration: 0, size: 250000, type: 'screenshot' }, sb.context);
    await sb.mod.onRecordingStop(sb.context);

    const panelHtml = sb.tabs.get('markers').content;
    assert.ok(!panelHtml.includes('<script>alert(1)</script>'));
    assert.ok(panelHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

    const chaptersRes = await sb.mod.onAction('export_chapters', sb.context);
    assert.ok(chaptersRes.lines >= 3);
    const chaptersText = fs.readFileSync(path.join(tmp, 'markers', 'youtube-chapters.txt'), 'utf8');
    assert.ok(chaptersText.includes('00:00'));
    assert.ok(chaptersText.includes('Final Round'));

    const csvRes = await sb.mod.onAction('export_csv', sb.context);
    assert.equal(csvRes.rows, 3);
    const csvText = fs.readFileSync(path.join(tmp, 'markers', 'editing-markers.csv'), 'utf8');
    assert.ok(csvText.includes('Marker Name,Description,In,Out,Marker Type,Color'));
    assert.ok(csvText.includes('Green'));
    assert.ok(csvText.includes('Cyan'));

    await assert.rejects(() => sb.mod.onAction('bad', sb.context));
    const reset = await sb.mod.onAction('new_session', sb.context);
    assert.equal(reset.count, 0);
    assertNoRuntimeJson(tmp);
    sb.cleanup();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
