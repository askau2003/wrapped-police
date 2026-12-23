# wrapped-police 🚓

[![ci](https://github.com/askau2003/wrapped-police/actions/workflows/ci.yml/badge.svg)](https://github.com/askau2003/wrapped-police/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/askau2003/wrapped-police)](https://github.com/askau2003/wrapped-police/releases/latest)
[![license](https://img.shields.io/github/license/askau2003/wrapped-police)](LICENSE)

Discord bot that disconnects members who self-mute, self-deafen or stay silent in voice to farm hours for their Discord Wrapped.

**The new addon your server didn't know it needed.**

Do you know a guy who joins voice, hits mute, and just… sits there? Farming hours so his Discord Wrapped can brag about the 900 hours he "hung out" with you? This bot is for him. Want the hours? Actually be there.

## Features

- **Mute and deafen:** self-muted or self-deafened for 15 minutes and you're out of voice.
- **Silence:** the bot sits in the busiest channel and disconnects anyone who hasn't talked for 15 minutes.
- **Public shaming:** every bust is posted to a webhook channel.
- **`/timefarm`:** leaderboards of real vs. farmed voice time, a live countdown board, and a daily pause allowance.
- **Admin dashboard:** an optional local web page with who is in voice, countdowns, statistics and pause buttons.

## Quick start

1. Create a bot at <https://discord.com/developers/applications>, turn on **Server Members Intent**, and copy the token.
2. Invite it with `https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot+applications.commands&permissions=17845248`, and put its role above the members it should act on.
3. Create a webhook in the channel you want the log in.
4. Run it (Node 22.9+):

```bash
git clone https://github.com/askau2003/wrapped-police.git && cd wrapped-police
cp .env.example .env     # fill in DISCORD_TOKEN and WEBHOOK_URL
npm install
npm start
```

With the example config you should see something like:

```text
Logged in as wrapped-police#1234 — watch=mute,deaf,idle grace=900000ms idle=900000ms dryRun=true
[skipped] Would disconnect (self-muted) — someuser (DRY_RUN=true)
```

The example config starts with `DRY_RUN=true`, so nobody is disconnected yet. Add exemptions for AFK channels and staff roles, then set `DRY_RUN=false`.

Full walkthrough with every permission explained: [docs/setup.md](docs/setup.md).

## Commands

| Command | What it does |
| --- | --- |
| `/timefarm stats` | Leaderboards and rap sheets: disconnects and real vs. farmed voice time. |
| `/timefarm live` | Posts a board with a countdown for everyone about to be disconnected. |
| `/timefarm pause` / `resume` | Gives a member a break, from a daily allowance (1 hour by default). |

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DISCORD_TOKEN` | — | **Required.** Bot token. |
| `WEBHOOK_URL` | empty | Webhook for action logs. Empty = console only. |
| `WATCH` | `mute,deaf,idle` | Which states trigger a disconnect. |
| `GRACE_MS` / `IDLE_MS` | `900000` | Time allowed muted / silent before a disconnect. |
| `DRY_RUN` | `false` | Log the decision without acting. |
| `ADMIN_PORT` | `0` | Port for the [admin dashboard](docs/behaviour.md#admin-dashboard). `0` = off. |

All variables, including exemptions: [docs/configuration.md](docs/configuration.md). Exact rules for mute, silence and every command: [docs/behaviour.md](docs/behaviour.md).

## License

[MIT](LICENSE)
