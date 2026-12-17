# OnceButler

Multi-module Discord bot and HTTP Control API built with TypeScript, `discord.js` v14, SQLite (`better-sqlite3`), and Fastify. Designed around a lightweight container footprint (`256 MB` RAM target) with both in-Discord configuration (`/setup`) and an external web control panel ([oncebutler.murr.li](https://oncebutler.murr.li)).

![Discord.js](https://img.shields.io/badge/discord.js-v14-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20-green)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue)
![License](https://img.shields.io/badge/license-MIT-brightgreen)

## Capabilities

### Roles, Activity & Progression
- **Dynamic Roles & Stats** — Tracks text, voice, and online activity across a 60-second scheduler tick (`Mood`, `Energy`, `Activity`), assigning tiered roles from localized presets with optional category colors and chaos roles.
- **Custom Role Rules & Triggers** — Conditional custom role assignment rules and timed server-wide stat modifiers (`/trigger`).
- **Auto Leaderboard & Social Actions** — Scheduled activity leaderboards, milestone achievements (`/achievements`), `/hug`, and `/duel`.
- **Leveling System** — Text and voice XP with configurable cooldowns, level-up announcements, role rewards (with optional stacking), and `/level` management.
- **Member Profile Cards** — Customizable server profiles (`/profile view`, `/profile edit`) with in-game name, favorite game, timezone, bio, and integrated activity/birthday info.

### Community & Moderation Workflows
- **Support Tickets** — Panel-driven ticket creation (`/ticket panel`, `/ticket open`) supporting private threads or dedicated category channels, staff claiming, member management, and transcript export.
- **LFG & Squad Signups** — Interactive raid/co-op group builder (`/lfg`) with open slots or role-based signups (`Tank / Healer / DPS / Flex`), standby waitlist promotion, and start-time reminders.
- **Birthdays & Zodiac Calendar** — Zodiac button registration panel and auto-updating calendar embed with three privacy modes (`visible`, `user_choice`, `anonymous_counts`), IANA timezone scheduling, advance reminders, custom greeting/reminder templates and banners, coin/role rewards, manual/non-Discord entries, and bulk import.
- **Temporary Voice Channels** — Auto-created private voice channels with an interactive 15-button control interface and `/voice` commands (rename, limit, lock/unlock, permit/reject, kick, claim, transfer, RTC region).
- **Giveaways & Reaction Roles** — Multi-winner giveaways with minute/day presets or explicit UTC end timestamps (`/giveaway`), plus reaction-role panels (`/reactionroles`).
- **Welcome & Leave** — Customizable join/leave messages with placeholders, optional banner images, independent leave toggle, and automatic join role assignment.

### Economy & Mini-Games
- **Economy & Shop** — Server currency, bank deposits/transfers, `/daily`, `/work`, item/role shop (`/shop`), and user inventory/equipment (`/inventory`).
- **Casino & Mini-Games** — Interactive `/casino` UI and `/games` (slots, roulette, blackjack, coinflip, dice).

### Integrations & AI
- **Steam News** — Multi-game Steam news polling with Once Human and generic summarization prompts, runtime Gemini model selection (`/steamadmin` and Control API), and localized or original Discord-formatted output.
- **Twitch Drops** — Centralized global notifier integration polling active campaigns for multiple Twitch game categories per server, with per-game target channels and Discord preview.
- **Stream & Feed Alerts** — Live notifications for Twitch streamers (global or per-guild Helix credentials, optional custom live image, optional auto-delete when stream goes offline), YouTube channels, and RSS/Atom feeds (`/streams`).
- **Scheduled Event Notifications** — Interval or GMT-scheduled announcements for recurring server resets and Discord events, with configurable message retention.
- **AI Chat, Reply & Image Generation** — `/ai`, reply-to-message `/ai` trigger in chat, `/translate`, and `/imagine` supporting Cloudflare Workers AI, Google Gemini REST API, and Vertex AI (per-guild whitelist).

### Control API, RBAC & Localization
- **HMAC-Signed Control API** — Optional Fastify v5 server (`API_ENABLED=true`) with HMAC-SHA256 request signing, nonce replay protection, Zod validation, SSRF checks on outbound URLs, secret masking, and strict cross-guild isolation.
- **Three-Tier RBAC + Per-Guild Override** — Differentiates `bot_admin`, `guild_admin`, and `guild_manager` (`managerRoles`). Global bot admins can also enable **Permission Override** per server to revoke access from generic Discord `Administrator` roles while preserving server owner, `bot_admin`, and assigned `Bot Manager` roles across both the Control API and Discord commands.
- **Localization** — Built-in `en`, `ru`, and `de` locales, with per-module locale overrides (`auto`, `en`, `ru`, `de`) on supported community modules.

## Quick Start

### Prerequisites

- Node.js 20+
- Discord Bot Token and Client ID ([Discord Developer Portal](https://discord.com/developers/applications))
- Required Bot Gateway Intents: **Server Members Intent** and **Message Content Intent**

### Local Setup

```bash
git clone https://github.com/vtstv/OnceButler.git
cd OnceButler

npm install
cp .env.example .env
# Fill DISCORD_TOKEN, DISCORD_CLIENT_ID, and optional API / admin settings

npm run build
npm run register
npm start
```

### Docker

```bash
docker compose up -d --build
```

For local development with the Control API exposed on `127.0.0.1:8787` or to run the containerized test suite (compiled against `node:20-alpine` so `better-sqlite3` native bindings match production):

```bash
# Run test suite inside Docker
docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm bot-test

# Run bot with local dev overlay
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build bot
```

## Slash Commands & Administration

### Bot Management & Configuration
| Command | Description | Access |
| --- | --- | --- |
| `/setup` | Interactive configuration wizard | Admin / Manager |
| `/settings` | Set guild language and manage `Bot Manager` roles | Admin / Manager (`managers` Admin-only) |
| `/roles` | Create, list, import/export, or purge bot-managed roles | Admin / Manager |
| `/trigger` | Create, list, or stop custom stat triggers | Admin / Manager |
| `/steamadmin` | Open Steam News panel or switch Gemini model | Bot Admin |
| `/version` | Show bot version and runtime info | Everyone |

### Stats, Economy & Games
| Command | Description | Access |
| --- | --- | --- |
| `/stats`, `/leaderboard`, `/achievements` | Dynamic role stats, server rankings, achievements | Everyone |
| `/profile` | View or edit member profile card (`view`, `edit`) | Everyone |
| `/hug`, `/duel` | Social stat interactions | Everyone |
| `/level` | Check XP/rank or set member level (`setlevel` Admin-only) | Everyone / Admin |
| `/economy`, `/balance`, `/daily`, `/work`, `/shop` | Wallet, bank, transfers, shop, admin economy tools | Everyone / Admin |
| `/inventory` | View and manage owned items | Everyone |
| `/casino`, `/games` | Interactive casino menu and individual mini-games | Everyone |

### Community, Streams & AI
| Command | Description | Access |
| --- | --- | --- |
| `/giveaway` | Start (`minutes`/`days`/`end_date`), reroll, end, delete | Admin / Manager |
| `/reactionroles` | Create and manage reaction-role panels | Manage Roles / Manager |
| `/voice` | Manage temporary voice channel (`lock`, `permit`, `claim`, `region`, etc.) | Channel Owner / Everyone |
| `/ticket` | Open, claim, close, add member, or publish ticket panel | Everyone / Staff |
| `/lfg` | Create, list, or close LFG/raid signups | Member (optional) / Manager |
| `/streams` | Add, list, remove, or test Twitch / YouTube / RSS alerts | Admin / Manager |
| `/birthday` | Manage birthdays, visibility, zodiac panel, or manual entries | Everyone / Manager |
| `/ai`, `/translate`, `/imagine` | AI chat, text translation, AI image generation | Server Policy |

### Bot Owner DM Commands
When `ADMIN` is configured, the bot owner can message the bot directly with `!servers`, `!blacklist`, `!vertexwl`, `!leave`, `!register`, `!checkguild`, and `!steamadmin`.

## Environment Variables

| Variable | Description | Default / Required |
| --- | --- | --- |
| `DISCORD_TOKEN` | Discord bot token | Required |
| `DISCORD_CLIENT_ID` | Discord application client ID | Required |
| `ADMIN` | Primary bot owner Discord user ID (DM commands + global admin fallback) | Optional |
| `BOT_ADMIN_IDS` | Comma-separated Discord user IDs with global Control API admin access | Optional |
| `DATA_PATH` | SQLite & role definitions directory | `./data` |
| `GEMINI_IMAGE_MODEL` | Default Gemini image generation model | `gemini-3.1-flash-image` |
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to Google service account JSON (Vertex AI SDK mode) | Optional |
| `VERTEX_LOCATION` | Google Cloud Vertex AI region | Optional |
| `API_ENABLED` | Enable HTTP Control API (`true` / `false`) | `false` |
| `API_PORT` | HTTP Control API listen port | `8787` |
| `API_BIND_HOST` | HTTP Control API bind host | `127.0.0.1` |
| `API_HMAC_SECRET` | Shared HMAC-SHA256 secret (32+ chars) required when `API_ENABLED=true` | Conditional |
| `API_ALLOWED_ORIGINS` | Comma-separated allowed dashboard origins | Optional |

## Project Structure

```text
src/
├── ai/           # Cloudflare AI, Gemini REST, and Vertex AI providers
├── api/          # Fastify Control API, HMAC auth, 3-tier RBAC, Zod schemas, routes
├── birthdays/    # Birthday calendar, zodiac panel, reminders, bulk import parser
├── bot/          # Discord client, interaction/message handlers, slash commands, DM admin
├── config/       # Environment parsing and version constants
├── database/     # SQLite connection, schema migrations, and repositories
├── events/       # Scheduled server event notification dispatcher
├── lfg/          # Squad/raid LFG embeds, buttons, and reminder scheduler
├── locales/      # i18n bundles (en, ru, de)
├── roles/        # Dynamic role presets, engine, and Discord role sync
├── scheduler/    # 60s unified tick scheduler for stats, roles, and background tasks
├── stats/        # Activity tracking and stat decay/gain formulas
├── steamnews/    # Steam Store/News fetchers and Gemini summarization pipeline
├── streams/      # Twitch Helix, YouTube, and RSS/Atom feed pollers
├── tickets/      # Ticket channels/threads lifecycle and transcript generator
├── twitchdrops/  # Multi-game Twitch Drops client and per-guild notification service
├── utils/        # I18n helpers, permission checks, and shared utilities
└── voice/        # Voice activity tracker and TempVoice 15-button control interface
```

## Security

See [SECURITY.md](SECURITY.md) for vulnerability reporting guidelines.

## License

MIT License — see [LICENSE](LICENSE) for details.

## Author

[Murr](https://github.com/vtstv)
