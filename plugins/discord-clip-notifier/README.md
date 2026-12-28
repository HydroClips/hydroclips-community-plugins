# Discord Clip Notifier

Sends metadata-only Discord webhook embeds whenever HydroClips saves a clip (or optional screenshot).

## Features

- Strict Discord HTTPS webhook URL validation (`discord.com`, `discordapp.com`, `ptb.discord.com`, `canary.discord.com`)
- Disabled by default (`webhookUrl: ""`, `autoSend: false`)
- Non-blocking dispatch from `onClipSaved` / `onScreenshot` so recording export never waits on HTTP
- 8-second `Promise.race` wait deadline with `clearTimeout` and single-request `busy` guard
- Redacts webhook URLs from logs, errors, and tab HTML
- Logs metadata delivery outcomes in `delivery-log.jsonl`

> **Security Note:** HydroClips's `password` field masks the input in the UI but stores the value as plain text inside `plugin.json`. Never commit or share a configured `plugin.json`.

## Installation

Copy this folder into `%APPDATA%\Hydro Clips\plugins\discord-clip-notifier`, reload plugins, then configure your webhook URL in Settings.

## License

MIT
