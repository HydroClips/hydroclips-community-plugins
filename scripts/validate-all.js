#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SUPPORTED_ICONS = new Set([
  'zap', 'play', 'sparkles', 'radio', 'camera', 'sliders',
  'terminal', 'bot', 'message-square', 'cloud', 'refresh'
]);
const CONFIG_TYPES = new Set(['boolean', 'string', 'number', 'select', 'password', 'textarea']);
const BUTTON_LOCATIONS = new Set(['sidebar_header', 'sidebar_actions', 'custom_tab']);
const BUTTON_VARIANTS = new Set(['default', 'primary', 'danger', 'accent']);

function stripCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      out += ' ';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === q) {
          i++;
          break;
        }
        if (source[i] === '\n') out += '\n';
        i++;
      }
      out += '""';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function validatePlugin(dirPath) {
  const errors = [];
  const warnings = [];
  const manifestPath = path.join(dirPath, 'plugin.json');

  if (!fs.existsSync(manifestPath)) {
    return { errors: ['Missing plugin.json'], warnings };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return { errors: [`Invalid plugin.json: ${err.message}`], warnings };
  }

  for (const field of ['id', 'name', 'version', 'description', 'main']) {
    if (typeof manifest[field] !== 'string' || !manifest[field].trim()) {
      errors.push(`Missing or empty "${field}" field.`);
    }
  }
  if (typeof manifest.enabled !== 'boolean') {
    warnings.push('Manifest "enabled" should be an explicit boolean.');
  }
  if (manifest.icon !== undefined && !SUPPORTED_ICONS.has(manifest.icon)) {
    warnings.push(`Unrecognized icon "${manifest.icon}".`);
  }

  const config = manifest.config && typeof manifest.config === 'object' ? manifest.config : {};
  const schema = manifest.configSchema && typeof manifest.configSchema === 'object' ? manifest.configSchema : {};
  for (const [key, def] of Object.entries(schema)) {
    if (!def || !def.label || !CONFIG_TYPES.has(def.type)) {
      errors.push(`Invalid configSchema entry "${key}".`);
      continue;
    }
    if (def.type === 'select' && (!Array.isArray(def.options) || def.options.length === 0)) {
      errors.push(`Select field "${key}" requires non-empty options.`);
    }
    if (!(key in config)) {
      warnings.push(`config.${key} is missing explicit default value.`);
    }
    if (def.type === 'password' && config[key] !== '' && config[key] !== undefined && config[key] !== null) {
      errors.push(`Password field "config.${key}" must be empty before publishing.`);
    }
  }

  if (manifest.ui) {
    for (const btn of manifest.ui.buttons || []) {
      if (!btn.id || !BUTTON_LOCATIONS.has(btn.location)) {
        errors.push(`Invalid UI button definition "${btn && btn.id}".`);
      }
      if (btn.variant && !BUTTON_VARIANTS.has(btn.variant)) {
        errors.push(`Invalid UI button variant "${btn.variant}".`);
      }
    }
  }

  const entryPath = path.resolve(dirPath, manifest.main || 'index.js');
  if (!entryPath.startsWith(path.resolve(dirPath) + path.sep) || !fs.existsSync(entryPath)) {
    errors.push(`Entry file missing or outside plugin directory: ${manifest.main}`);
    return { errors, warnings };
  }

  const code = fs.readFileSync(entryPath, 'utf8');
  try {
    new vm.Script(code, { filename: entryPath });
  } catch (err) {
    errors.push(`Syntax error: ${err.message}`);
  }

  const stripped = stripCommentsAndStrings(code);
  const forbidden = [
    ['require()', /\brequire\s*\(/],
    ['ES import', /(^|[\s;])import\s+(?:[\w*{}\s,]+\s+from\s+|["'])/m],
    ['process.*', /\bprocess\s*\./],
    ['window.*', /\bwindow\s*\./],
    ['document.*', /\bdocument\s*\./],
    ['AbortController', /\bAbortController\b/],
    ['Electron API', /\b(ipcRenderer|desktopCapturer|BrowserWindow)\b/]
  ];
  for (const [label, re] of forbidden) {
    if (re.test(stripped)) errors.push(`Forbidden sandbox API detected: ${label}`);
  }
  if (/\bsetInterval\s*\(/.test(stripped)) {
    warnings.push('setInterval() detected — avoid permanent timers on hot reload.');
  }

  return { errors, warnings };
}

function main() {
  const pluginsRoot = path.resolve(__dirname, '..', 'plugins');
  const entries = fs.readdirSync(pluginsRoot, { withFileTypes: true }).filter((e) => e.isDirectory());
  const seenIds = new Set();
  let failed = 0;

  for (const entry of entries) {
    const pluginDir = path.join(pluginsRoot, entry.name);
    const result = validatePlugin(pluginDir);

    const manifestPath = path.join(pluginDir, 'plugin.json');
    if (fs.existsSync(manifestPath)) {
      try {
        const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (m.id) {
          if (seenIds.has(m.id)) result.errors.push(`Duplicate plugin id "${m.id}".`);
          seenIds.add(m.id);
        }
      } catch (_) {
        // Already reported.
      }
    }

    for (const w of result.warnings) {
      console.warn(`[WARN] ${entry.name}: ${w}`);
    }
    for (const e of result.errors) {
      console.error(`[ERROR] ${entry.name}: ${e}`);
    }
    if (result.errors.length > 0) {
      failed++;
      console.error(`[FAIL] ${entry.name} (${result.errors.length} errors, ${result.warnings.length} warnings)`);
    } else {
      console.log(`[PASS] ${entry.name} (${result.errors.length} errors, ${result.warnings.length} warnings)`);
    }
  }

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main();
