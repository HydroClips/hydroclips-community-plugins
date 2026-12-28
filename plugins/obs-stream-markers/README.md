# OBS & Stream Markers

Drop live highlight markers during recordings or streams and export them directly for YouTube, DaVinci Resolve, or Adobe Premiere Pro.

## Features

- Automatically starts a session clock on `onRecordingStart` (or first manual marker)
- One-click **Drop Marker** sidebar button for instant timestamping
- Optional automatic markers on `onClipSaved` and `onScreenshot`
- Exports **YouTube Chapters** (`markers/youtube-chapters.txt`, `MM:SS` / `HH:MM:SS`)
- Exports **DaVinci Resolve / Premiere Pro CSV** (`markers/editing-markers.csv`, `HH:MM:SS:FF`)
- Stores session data safely in `markers.jsonl`

## Installation

Copy this folder into `%APPDATA%\Hydro Clips\plugins\obs-stream-markers` and reload plugins.

## License

MIT
