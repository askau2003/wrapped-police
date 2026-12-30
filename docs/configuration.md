# Configuration

All settings are environment variables. [`.env.example`](../.env.example) lists them with comments.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DISCORD_TOKEN` | — | **Required.** Bot token. |
| `WEBHOOK_URL` | empty | Webhook for action logs. Empty = console only. |
| `WATCH` | `mute,deaf,idle` | Which states trigger the action. `idle` = hasn't talked for `IDLE_MS`. |
| `IDLE_MS` | `900000` | How long a member may stay silent before being disconnected. |
| `MIN_SPEECH_MS` | `2000` | How long a sound must last without a break to count as talking. Raise it if background noise still gets through; `0` = any sound counts. |
| `GUILD_IDS` | empty | Comma-separated server IDs to act in. Empty = all. |
| `EXEMPT_ROLE_IDS` | empty | Roles that are never touched. |
| `EXEMPT_USER_IDS` | empty | Users that are never touched. |
| `EXEMPT_CHANNEL_IDS` | empty | Voice channels where muting is fine (AFK, meeting rooms). |
| `GRACE_MS` | `900000` | `0` is instant. Otherwise the member gets this many ms to unmute. |
| `PAUSE_MS` | `3600000` | Daily `/timefarm pause` allowance per member. Resets at local midnight (the machine's `TZ`). |
| `DRY_RUN` | `false` | Log the decision without acting. `.env.example` sets it to `true`. |
| `REASON` | see `.env.example` | Audit-log reason. |
| `DB_PATH` | `./data/wrapped-police.db` | SQLite file for `/timefarm` statistics. |
| `ADMIN_PORT` | `0` | Port for the [admin dashboard](behaviour.md#admin-dashboard). `0` = off. |
| `ADMIN_HOST` | `127.0.0.1` | Address the dashboard listens on. |
| `ADMIN_PASSWORD` | empty | Dashboard password. Required when `ADMIN_HOST` is not a loopback address. |

Discord's client sets *self-mute* whenever a user self-deafens, so `WATCH=mute` alone already catches deafened users.
