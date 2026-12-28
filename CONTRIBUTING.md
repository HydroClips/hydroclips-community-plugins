# Contributing to HydroClips Community Plugins

New plugins are welcome! Before submitting a pull request:

1. Place each plugin under `plugins/<plugin-slug>/` with `plugin.json`, `index.js`, and `README.md`.
2. Follow HydroClips Native 2.0.5+ sandbox rules (no `require`, `import`, `process`, `window`, `document`, `AbortController`, or Electron APIs).
3. Store runtime data in `.jsonl`, `.csv`, `.md`, `.html`, or `.txt` — never write runtime `.json` files inside the plugin directory (hot reload watches `.json`).
4. Escape all dynamic values before inserting into `context.ui.setTabContent(...)`.
5. Keep all `password` config fields empty (`""`) and disable network auto-send by default.
6. Run `npm run validate && npm test` and verify both pass with 0 errors and 0 warnings.
