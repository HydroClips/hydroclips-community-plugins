# Session Analytics

Tracks your HydroClips Native v2.1.5 recording activity in isolated `context.storage` (zero `fs` usage).

## Features

- Tracks manual recordings, instant replays, edited exports (`sourceClipId`), and screenshots
- Seeds initial stats from `context.clips.list(50)` on first run
- Shows storage threshold warnings and average/total duration cards
- Opens a floating **Export CSV** window with copyable RFC-4180 CSV data
- Escapes all dynamic clip names before rendering panel HTML

## Installation

Copy this folder into `%APPDATA%\Hydro Clips\plugins\session-analytics` and reload plugins in HydroClips v2.1.5.

## License

MIT
