# HydroClips Community Plugins

**16 production-ready, zero-dependency, MIT-licensed plugins** built strictly for **HydroClips Native v2.1.5** (isolated Web Worker Extended API).

Built against the official [HydroClips Plugin API](https://hydroclips.com/docs):
- Zero `fs`, zero `Buffer`, zero `require`, zero `process`, zero npm runtime dependencies
- Persistent data stored in `context.storage` (5 MB quota)
- Full use of v2.1.5 APIs: `overlays`, `windows`, `shortcuts`, `tray`, `clips`, `ui.injectCss` / `ui.setAccent`, `openExternal`, `audioTracks` / `edit` metadata
- XSS-safe `escapeHTML` on all dynamic content and strict URL/secret redaction
- Empty defaults for all `password` fields; automatic outbound requests disabled by default

## Visual Previews

Rendered directly from the real HTML/SVG outputs of all 16 plugins inside the v2.1.5 Web Worker sandbox:

| Overlays & Live Chat | Analytics, Goals & Audio |
| --- | --- |
| ![Overlays & Live Chat](assets/previews/preview_1_overlays.png) | ![Analytics, Goals & Audio](assets/previews/preview_2_stats_audio.png) |

| Productivity & Floating Windows | AI, Themes & Webhooks |
| --- | --- |
| ![Productivity & Floating Windows](assets/previews/preview_3_utilities.png) | ![AI, Themes & Webhooks](assets/previews/preview_4_ai_themes_webhooks.png) |

Want to build your own plugin? Use the companion [`hydroclips-plugin-sdk`](https://github.com/HydroClips/hydroclips-plugin-sdk) (validator, Web Worker sandbox runner, scaffolder & TypeScript definitions). Looking to contribute? Check [`CONTRIBUTING.md`](CONTRIBUTING.md) and open [`good first issue`](https://github.com/HydroClips/hydroclips-community-plugins/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) tickets.

## Included Plugins (16)

### Custom Overlay
| Plugin | Version | Folder | Description |
| --- | --- | --- | --- |
| **Live REC HUD Overlay** | `1.0.0` | [`plugins/live-rec-hud-overlay`](plugins/live-rec-hud-overlay) | Click-through recording indicator, live timer, and replay-saved flash badge. |
| **Crosshair Overlay** | `1.0.0` | [`plugins/crosshair-overlay`](plugins/crosshair-overlay) | Anti-cheat-safe click-through SVG crosshair (`cross`, `dot`, `circle`, `t-shape`). |
| **Twitch & Kick Chat Dock** | `1.0.0` | [`plugins/twitch-chat-dock`](plugins/twitch-chat-dock) | Translucent always-on-top floating window for Twitch, Kick, or custom HTTPS chat. |

### HUD & Stats
| Plugin | Version | Folder | Description |
| --- | --- | --- | --- |
| **Session Analytics** | `2.0.0` | [`plugins/session-analytics`](plugins/session-analytics) | Tracks clips, replays, edits, screenshots, duration, disk usage, and exports RFC-4180 CSV. |
| **Session Clock HUD** | `1.0.0` | [`plugins/session-clock-hud`](plugins/session-clock-hud) | Click-through local clock, session stopwatch, and session clip counter overlay. |
| **Clip Goal & Streak Tracker** | `1.0.0` | [`plugins/clip-goal-streak-tracker`](plugins/clip-goal-streak-tracker) | Daily clip target, day streak tracker, and optional mini progress bar overlay. |
| **Break & Hydration Reminder** | `1.0.0` | [`plugins/break-hydration-reminder`](plugins/break-hydration-reminder) | Gaming break & hydration timer with auto-closing overlay banner and hotkey/tray controls. |

### Sound & Mic
| Plugin | Version | Folder | Description |
| --- | --- | --- | --- |
| **Multi-Track Audio Inspector** | `1.0.0` | [`plugins/multi-track-audio-inspector`](plugins/multi-track-audio-inspector) | Audits `clip.audioTracks` & `clip.edit` gains to catch missing/muted mic or desktop audio. |

### AI Commentary
| Plugin | Version | Folder | Description |
| --- | --- | --- | --- |
| **AI Clip Title Generator** | `1.0.0` | [`plugins/ai-clip-title-generator`](plugins/ai-clip-title-generator) | OpenAI-compatible title/hashtag generator plus instant offline template mode. |

### Utilities
| Plugin | Version | Folder | Description |
| --- | --- | --- | --- |
| **Discord Clip Notifier** | `2.0.0` | [`plugins/discord-clip-notifier`](plugins/discord-clip-notifier) | Metadata-only Discord webhook embeds with strict validation, 8s deadline, and redacted logs. |
| **Auto Clip Organizer** | `2.0.0` | [`plugins/auto-clip-organizer`](plugins/auto-clip-organizer) | Searchable floating catalog window (`Play` / `Folder`) and copyable Markdown export. |
| **OBS & Stream Markers** | `2.0.0` | [`plugins/obs-stream-markers`](plugins/obs-stream-markers) | Hotkey/tray marker drops with toast overlay, YouTube Chapters, and DaVinci/Premiere CSV. |
| **Clip Quick Launcher** | `1.0.0` | [`plugins/clip-quick-launcher`](plugins/clip-quick-launcher) | Floating searchable launcher (`Ctrl+Alt+L`) for instant Play and Show in Folder actions. |
| **Quick Scratchpad Window** | `1.0.0` | [`plugins/quick-scratchpad-window`](plugins/quick-scratchpad-window) | Always-on-top game notes & callouts window (`Ctrl+Alt+N`) with instant auto-save. |

### Other
| Plugin | Version | Folder | Description |
| --- | --- | --- | --- |
| **Custom Theme Studio** | `1.0.0` | [`plugins/custom-theme-studio`](plugins/custom-theme-studio) | Curated HydroClips accent color and compact card CSS preset switcher. |
| **Webhook Multi-Router** | `1.0.0` | [`plugins/webhook-multi-router`](plugins/webhook-multi-router) | Routes clip metadata to up to 3 HTTPS endpoints in `json`, `slack`, or `ntfy` format. |

## Installation

Copy any individual plugin folder (for example `plugins/live-rec-hud-overlay`) directly into:

```text
%APPDATA%\Hydro Clips\plugins\
```

Then open **Plugins** inside HydroClips v2.1.5 and click **Reload Plugins**.

> Do **not** copy the entire `plugins/` wrapper directory into HydroClips.

## Hub Submission Catalog

A ready-to-submit index using the exact HydroClips Plugin Hub categories is included in [`hub-catalog.json`](hub-catalog.json).

## Development & Verification

Requires Node.js >= 18.0.0.

```bash
npm run validate
npm test
```

## License

[MIT](LICENSE)
