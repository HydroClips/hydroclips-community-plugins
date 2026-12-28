# Auto Clip Organizer

Safely catalogs your HydroClips Native 2.0.5+ clips without moving or modifying any MP4 files.

## Features

- Append-only metadata catalog (`catalog.jsonl`)
- Automatic monthly (`YYYY-MM.md`) or daily (`YYYY-MM-DD.md`) Markdown catalogs inside `catalog/`
- One-click searchable static HTML export (`clip-index.html`) with strict HTML escaping
- Configurable default tag and screenshot inclusion

## Installation

Copy this folder into `%APPDATA%\Hydro Clips\plugins\auto-clip-organizer` and reload plugins.

## Runtime Files

- `catalog.jsonl` — append-only clip index
- `catalog/*.md` — generated Markdown tables
- `clip-index.html` — searchable static clip browser (generated on demand)

## License

MIT
