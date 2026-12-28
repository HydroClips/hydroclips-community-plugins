# Session Analytics

Tracks your HydroClips Native 2.0.5+ recording activity with zero dependencies and hot-reload-safe `.jsonl` storage.

## Features

- Tracks manual recordings, instant replays, and optional screenshots
- Displays total videos, manual vs. replay split, screenshots, total duration, average clip duration, and total disk size
- Shows a configurable storage warning banner and toast notification
- Exports RFC-4180 CSV summaries (`session-summary.csv`) inside the plugin folder
- Escapes all dynamic clip names before rendering panel HTML

## Installation

Copy this folder into `%APPDATA%\Hydro Clips\plugins\session-analytics` and reload plugins.

## Configuration

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `includeScreenshots` | `boolean` | `true` | Include screenshots in analytics entries |
| `storageWarningMB` | `number` | `500` | Warn when tracked size exceeds this value (MB) |
| `showStorageWarning` | `boolean` | `true` | Show toast notification when threshold is exceeded |
| `recentLimit` | `number` | `10` | Number of recent items displayed in the table |

## Runtime Files

- `analytics.jsonl` — append-only metadata log (never copies video files)
- `session-summary.csv` — generated when clicking **Export CSV**

## License

MIT
