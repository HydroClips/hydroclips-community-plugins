# HydroClips Community Plugins

Production-ready, zero-dependency, MIT-licensed plugins for **HydroClips Native 2.0.5+**.

Built strictly against the public [HydroClips Plugin API](https://hydroclips.com/docs):
- Zero runtime dependencies (runs inside the HydroClips Node VM sandbox)
- XSS-safe HTML escaping for all dynamic panel content
- Hot-reload safe storage (`.jsonl`, `.csv`, `.md`, `.html`, `.txt` — never runtime `.json`)
- No permanent `setInterval` timers or top-level side effects
- Empty defaults for `password` configuration fields

## Included Plugins

| Plugin | Folder | Description |
| --- | --- | --- |
| **Session Analytics** | [`plugins/session-analytics`](plugins/session-analytics) | Tracks clip/screenshot counts, duration, disk usage, and exports RFC-4180 CSV summaries. |
| **Discord Clip Notifier** | [`plugins/discord-clip-notifier`](plugins/discord-clip-notifier) | Non-blocking Discord webhook embeds with strict URL validation, 8s deadline, and delivery log. |
| **Auto Clip Organizer** | [`plugins/auto-clip-organizer`](plugins/auto-clip-organizer) | Indexes clips safely into `catalog.jsonl`, monthly/daily Markdown catalogs, and searchable HTML. |
| **OBS & Stream Markers** | [`plugins/obs-stream-markers`](plugins/obs-stream-markers) | Live recording/stream timestamp markers with YouTube Chapters and DaVinci/Premiere CSV export. |

## Installation

Copy any individual plugin folder (for example `plugins/session-analytics`) directly into:

```text
%APPDATA%\Hydro Clips\plugins\
```

Then open **Plugins** inside HydroClips and click **Reload Plugins**.

> Do **not** copy the entire `plugins/` wrapper directory into HydroClips; each plugin folder must be a direct child of `%APPDATA%\Hydro Clips\plugins\`.

## Development & Verification

Requires Node.js >= 18.0.0.

```bash
npm run validate
npm test
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
