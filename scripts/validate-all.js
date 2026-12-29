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
const HUB_CATEGORIES = new Set([
  'AI Commentary', 'Custom Overlay', 'Sound & Mic', 'HUD & Stats', 'Utilities', 'Other'
]);
const MAX_ENTRY_BYTES = 5 * 1024 * 1024;

function stripCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  let lastSig = '';
  const regexPrevChars = new Set(['', '(', ',', '=', ':', '[', '{', '!', '&', '|', '?', ';', '\n', '+', '-', '*', '%', '~', '^', '<', '>']);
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
    if (ch === '/' && regexPrevChars.has(lastSig)) {
      i++;
      let inClass = false;
      while (i < source.length && source[i] !== '\n') {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === '[') { inClass = true; i++; continue; }
        if (source[i] === ']') { inClass = false; i++; continue; }
        if (source[i] === '/' && !inClass) { i++; break; }
        i++;
      }
      while (i < source.length && /[a-z]/i.test(source[i])) i++;
      out += '""';
      lastSig = 'r';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === q) { i++; break; }
        if (source[i] === '\n') out += '\n';
        i++;
      }
      out += '""';
      lastSig = 's';
      continue;
    }
    out += ch;
    if (!/\s/.test(ch)) lastSig = ch;
    i++;
  }
  return out;
}

function validatePlugin(dirPath) {
  const errors = [];
  const warnings = [];
  const manifestPath = path.join(dirPath, 'plugin.json');

  if (!fs.existsSync(manifestPath)) {
    return { errors: ['Missing plugin.json'], warnings, manifest: null };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return { errors: [`Invalid plugin.json: ${err.message}`], warnings, manifest: null };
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
    return { errors, warnings, manifest };
  }

  const stat = fs.statSync(entryPath);
  if (stat.size > MAX_ENTRY_BYTES) {
    errors.push(`Entry file exceeds 5 MB limit (${stat.size} bytes).`);
  }

  const code = fs.readFileSync(entryPath, 'utf8');
  try {
    new vm.Script(code, { filename: entryPath });
  } catch (err) {
    errors.push(`Syntax error: ${err.message}`);
  }

  const stripped = stripCommentsAndStrings(code);
  const forbidden = [
    ['fs.* (removed in 2.1.5)', /\bfs\s*\./],
    ['Buffer.* (removed in 2.1.5)', /\bBuffer\s*\./],
    ['require()', /\brequire\s*\(/],
    ['ES import', /(^|[\s;])import\s+(?:[\w*{}\s,]+\s+from\s+|["'])/m],
    ['process.*', /\bprocess\s*\./],
    ['window.*', /\bwindow\s*\./],
    ['document.*', /\bdocument\s*\./],
    ['localStorage', /\blocalStorage\b/],
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['importScripts', /\bimportScripts\b/],
    ['AbortController', /\bAbortController\b/],
    ['Electron API', /\b(ipcRenderer|desktopCapturer|BrowserWindow)\b/]
  ];
  for (const [label, re] of forbidden) {
    if (re.test(stripped)) errors.push(`Forbidden v2.1.5 sandbox API detected: ${label}`);
  }

  return { errors, warnings, manifest };
}

function main() {
  const root = path.resolve(__dirname, '..');
  const pluginsRoot = path.join(root, 'plugins');
  const entries = fs.readdirSync(pluginsRoot, { withFileTypes: true }).filter((e) => e.isDirectory());
  const seenIds = new Set();
  const pluginBySlug = new Map();
  let failed = 0;

  for (const entry of entries) {
    const pluginDir = path.join(pluginsRoot, entry.name);
    const result = validatePlugin(pluginDir);

    if (result.manifest && result.manifest.id) {
      if (seenIds.has(result.manifest.id)) result.errors.push(`Duplicate plugin id "${result.manifest.id}".`);
      seenIds.add(result.manifest.id);
      pluginBySlug.set(entry.name, result.manifest);
    }

    for (const w of result.warnings) console.warn(`[WARN] ${entry.name}: ${w}`);
    for (const e of result.errors) console.error(`[ERROR] ${entry.name}: ${e}`);
    if (result.errors.length > 0) {
      failed++;
      console.error(`[FAIL] ${entry.name} (${result.errors.length} errors, ${result.warnings.length} warnings)`);
    } else {
      console.log(`[PASS] ${entry.name} (${result.errors.length} errors, ${result.warnings.length} warnings)`);
    }
  }

  // Validate hub-catalog.json consistency
  const catalogPath = path.join(root, 'hub-catalog.json');
  if (!fs.existsSync(catalogPath)) {
    console.error('[ERROR] Missing hub-catalog.json');
    failed++;
  } else {
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    if (!Array.isArray(catalog)) {
      console.error('[ERROR] hub-catalog.json must be an array.');
      failed++;
    } else {
      const catSlugs = new Set();
      for (const item of catalog) {
        if (!pluginBySlug.has(item.slug)) {
          console.error(`[ERROR] hub-catalog.json references unknown slug "${item.slug}".`);
          failed++;
        } else {
          const m = pluginBySlug.get(item.slug);
          if (item.id !== m.id || item.version !== m.version) {
            console.error(`[ERROR] hub-catalog.json mismatch for "${item.slug}" (id/version).`);
            failed++;
          }
        }
        if (!HUB_CATEGORIES.has(item.category)) {
          console.error(`[ERROR] Invalid Hub category "${item.category}" for "${item.slug}".`);
          failed++;
        }
        catSlugs.add(item.slug);
      }
      for (const slug of pluginBySlug.keys()) {
        if (!catSlugs.has(slug)) {
          console.error(`[ERROR] Plugin "${slug}" is missing from hub-catalog.json.`);
          failed++;
        }
      }
      if (failed === 0) {
        console.log(`[PASS] hub-catalog.json (${catalog.length} plugins synced)`);
      }
    }
  }

  if (failed > 0) process.exitCode = 1;
}

main();
