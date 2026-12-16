# wrapped-police 🚓

[![ci](https://github.com/askau2003/wrapped-police/actions/workflows/ci.yml/badge.svg)](https://github.com/askau2003/wrapped-police/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/askau2003/wrapped-police)](https://github.com/askau2003/wrapped-police/releases/latest)
[![license](https://img.shields.io/github/license/askau2003/wrapped-police)](LICENSE)

**The new addon your server didn't know it needed.**

Do you know a guy who joins voice, hits mute, and just… sits there? Not talking. Not listening. Just *farming hours* so his Discord Wrapped can brag about the 900 hours he "hung out" with you?

This bot is for him.

Stay self-muted, self-deafened or silent for 15 minutes and wrapped-police pulls you out of the voice channel. No silent AFK, no deafened grinding, no inflated Wrapped. Want the hours? Actually be there.

Every bust gets posted to a webhook channel, so the whole server can see who got caught farming.

## Setup

1. Create an application at <https://discord.com/developers/applications>.
2. In the **Bot** tab:
   - Click **Reset Token** and copy the token into `DISCORD_TOKEN`.
   - Under *Privileged Gateway Intents*, turn on **Server Members Intent**. It is also used to resolve role members for `/timefarm stats role`. Leave **Presence Intent** and **Message Content Intent** off. The bot doesn't use them.
   - Leave **Requires OAuth2 Code Grant** off, or the invite link fails.
3. In the **OAuth2 → URL Generator** tab:
   - Under *Scopes*, tick **bot** and **applications.commands** (for `/timefarm`).
   - Under *Bot Permissions*, tick:

     | Permission | Section | Needed for |
     | --- | --- | --- |
     | **Move Members** | Voice | Disconnecting members. Always required. |
     | **View Channels** | General | `idle` and silence stats: seeing the voice channels so the bot can join one. |
     | **Connect** | Voice | `idle` and silence stats: joining the channel to hear who is speaking. |
     | **Send Messages** | Text | `/timefarm live`: posting the live board. Only needed in the channel you post it in. |
     | **Embed Links** | Text | `/timefarm live`: the board is an embed. |

   - Open the generated URL and pick your server. You can also build the URL yourself: `https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot+applications.commands&permissions=17845248`

   The bot doesn't need **Speak**, because it joins muted. It doesn't need **Administrator** either, and `/timefarm stats` needs no extra permissions because it answers through the interaction rather than posting in the channel. Members need **Use Application Commands** (on by default) to run it. Channel-level overrides that deny any of these permissions stop the bot in that channel.
4. Make sure the bot's highest role sits **above** everyone it should be able to act on — Discord's role hierarchy is enforced server-side regardless of permissions.
5. Create a webhook in the channel you want the log in (*Channel → Integrations → Webhooks*).

```bash
git clone <your-remote> && cd wrapped-police
cp .env.example .env     # fill in DISCORD_TOKEN and WEBHOOK_URL
npm install
npm start
```

Requires Node 20+. On NixOS: `nix-shell` gives you Node 22 before running `npm install`.

The code reads plain environment variables, so load `.env` however you prefer — `node --env-file=.env src/index.js` on Node 20.6+, `set -a && . ./.env && set +a`, or systemd's `EnvironmentFile=`.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DISCORD_TOKEN` | — | **Required.** Bot token. |
| `WEBHOOK_URL` | empty | Webhook for action logs. Empty = console only. |
| `WATCH` | `mute,deaf,idle` | Which states trigger the action. `idle` = hasn't talked for `IDLE_MS`. |
| `IDLE_MS` | `900000` | How long a member may stay silent before being disconnected. |
| `GUILD_IDS` | empty | Comma-separated server IDs to act in. Empty = all. |
| `EXEMPT_ROLE_IDS` | empty | Roles that are never touched. |
| `EXEMPT_USER_IDS` | empty | Users that are never touched. |
| `EXEMPT_CHANNEL_IDS` | empty | Voice channels where muting is fine (AFK, meeting rooms). |
| `GRACE_MS` | `900000` | `0` is instant. Otherwise the member gets this many ms to unmute. |
| `PAUSE_MS` | `3600000` | Daily `/timefarm pause` allowance per member. Resets at local midnight (the machine's `TZ`). |
| `DRY_RUN` | `false` | Log the decision without acting. |
| `REASON` | see `.env.example` | Audit-log reason. |
| `DB_PATH` | `./data/wrapped-police.db` | SQLite file for `/timefarm` statistics. |

Note that Discord's client sets *self-mute* whenever a user self-deafens, so `WATCH=mute` alone already catches deafened users.

## Behaviour

- Triggers on any `VOICE_STATE_UPDATE` where the member is in a voice channel and self-muted/self-deafened — including joining while already muted. Members who are already muted when the bot starts are picked up at startup.
- Bots are ignored.
- Server-side mutes/deafens applied by moderators are ignored; only the member's own `self_mute` / `self_deaf` counts.
- With `GRACE_MS > 0` the state is re-read when the timer fires, so unmuting in time, or moving to an exempt channel, cancels the action.

### Silence (`idle`)

Discord only tells a bot who is speaking in the voice channel the bot itself is connected to, and a bot can only be in one voice channel per server. So with `idle` enabled the bot joins the busiest voice channel in each server (ignoring the AFK channel and `EXEMPT_CHANNEL_IDS`), sits there muted, and follows the crowd when another channel gets busier. It picks a channel every 30 seconds and checks for silence every 5 seconds.

- Anyone in that channel who hasn't produced audio for `IDLE_MS` is disconnected.
- The silence clock starts when the member joins, or when the bot arrives — nobody is punished for time the bot couldn't hear them.
- Members in other channels are not checked for silence (the mute/deaf rules still apply everywhere).
- The bot is visible in the channel it watches.

## `/timefarm`

The bot logs voice time, self-mute/deafen intervals, silent stretches of at least `IDLE_MS` and disconnects to a local SQLite database (`DB_PATH`). `/timefarm stats` shows the result as a public embed: a *Most wanted* leaderboard ranked by disconnects, a *Most real time* leaderboard ranked by real time with each member's share of their voice time that was real, and how much of the server's voice time was farmed. Pass `user` for one member's rap sheet (rank, disconnects, last bust, and Wrapped time split into real, farmed and paused time with their shares), `role` to limit the leaderboard to a role, and `period` for the last 24 hours, 7 days, 30 days or this year.

- Farmed time is time spent self-muted, self-deafened or silent for `IDLE_MS` or longer. A silent stretch counts in full, so a member disconnected for silence is credited with roughly `IDLE_MS` (15 minutes by default). Only time while unmuted counts as silence, and shorter silences don't count. Real time is voice time minus farmed and paused time.
- Exempt users, roles and channels are not tracked, since they are allowed to mute.
- With `DRY_RUN` the would-be disconnects are counted too (once per mute/deafen, not on every voice update), so the leaderboard fills up during the trial.
- With `GUILD_IDS` set, the command is registered per server and appears immediately. Otherwise it is registered globally, which can take a while.
- Outside `DRY_RUN`, a disconnect only counts once Discord confirms the member left voice, so failed disconnects never count.
- Silence is only measured in the channel the bot sits in (see above), so it needs `idle` in `WATCH`.
- Open intervals survive a restart if the member is still in the same state. Otherwise they are closed at the last 30-second heartbeat.

### `/timefarm live`

Posts a board in the current channel showing everyone with a running timer (self-muted, self-deafened, or silent in the channel the bot watches) and a `m:ss` countdown to their disconnect. While anyone has a timer running, the bot edits the board every 5 seconds. When nobody does, it stays quiet.

- Members show as muted or deafened whenever they are, even if their silence clock runs out first.
- One board per server. Running the command again moves it and deletes the old one.
- The board survives restarts. If its message or channel is deleted, or the bot loses access, it stops updating it.
- Mute/deafen timers only exist when `GRACE_MS > 0`.

### `/timefarm pause`

Gives a member a break from the bot. `/timefarm pause` pauses you, `/timefarm pause user:` pauses someone else, and `/timefarm resume` ends a pause early. Anyone can pause anyone, and every pause is announced in the channel and logged to the webhook.

- Each member has `PAUSE_MS` (1 hour by default) of pause per day, resetting at local midnight. A pause runs until the allowance is used up, and ending it early keeps the rest for later that day.
- Only members in voice can be paused. Leaving voice ends the pause.
- While paused, a member is not disconnected and doesn't show on the live board. Their voice time still counts, but as *paused* rather than real or farmed.
- When the pause ends, the mute/deafen grace period and the silence clock start over.
- Pauses survive restarts.

## Start with `DRY_RUN=true`

See who would get caught before you unleash it: run with `DRY_RUN=true`, read the webhook log, add exemptions for AFK channels and staff roles, then switch it off.

## Releases

Releases are cut by [release-please](https://github.com/googleapis/release-please) from the [Conventional Commits](https://www.conventionalcommits.org/) on `main`. It keeps a release PR open that bumps the version in `package.json` and updates `CHANGELOG.md`. Merging that PR tags `vX.Y.Z` and publishes a GitHub release.
