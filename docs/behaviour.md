# Behaviour

## Mute and deafen

- Triggers on any `VOICE_STATE_UPDATE` where the member is in a voice channel and self-muted/self-deafened — including joining while already muted. Members who are already muted when the bot starts are picked up at startup.
- Bots are ignored.
- Server-side mutes/deafens applied by moderators are ignored; only the member's own `self_mute` / `self_deaf` counts.
- With `GRACE_MS > 0` the state is re-read when the timer fires, so unmuting in time, or moving to an exempt channel, cancels the action.

## Silence (`idle`)

Discord only tells a bot who is speaking in the voice channel the bot itself is connected to, and a bot can only be in one voice channel per server. So with `idle` enabled the bot joins the busiest voice channel in each server (ignoring the AFK channel and `EXEMPT_CHANNEL_IDS`), sits there muted, and follows the crowd when another channel gets busier. It picks a channel every 30 seconds and checks for silence every 5 seconds.

- Anyone in that channel who hasn't produced audio for `IDLE_MS` is disconnected.
- The silence clock starts when the member joins, or when the bot arrives — nobody is punished for time the bot couldn't hear them.
- Members in other channels are not checked for silence (the mute/deaf rules still apply everywhere).
- The bot is visible in the channel it watches.

## `/timefarm stats`

The bot logs voice time, self-mute/deafen intervals, silent stretches of at least `IDLE_MS` and disconnects to a local SQLite database (`DB_PATH`). `/timefarm stats` shows the result as a public embed with:

- a *Most wanted* leaderboard ranked by disconnects,
- a *Most real time* leaderboard ranked by real time, with each member's share of their voice time that was real,
- how much of the server's voice time was farmed.

| Option | Effect |
| --- | --- |
| `user` | One member's rap sheet: rank, disconnects, last bust, and Wrapped time split into real, farmed and paused time with their shares. |
| `role` | Limit the leaderboard to a role. |
| `period` | Last 24 hours, 7 days, 30 days or this year. Default: all time. |

- Farmed time is time spent self-muted, self-deafened or silent for `IDLE_MS` or longer. A silent stretch counts in full, so a member disconnected for silence is credited with roughly `IDLE_MS` (15 minutes by default). Only time while unmuted counts as silence, and shorter silences don't count. Real time is voice time minus farmed and paused time.
- Exempt users, roles and channels are not tracked, since they are allowed to mute.
- With `DRY_RUN` the would-be disconnects are counted too (once per mute/deafen, not on every voice update), so the leaderboard fills up during the trial.
- With `GUILD_IDS` set, the command is registered per server and appears immediately. Otherwise it is registered globally, which can take a while.
- Outside `DRY_RUN`, a disconnect only counts once Discord confirms the member left voice, so failed disconnects never count.
- Silence is only measured in the channel the bot sits in (see above), so it needs `idle` in `WATCH`.
- Open intervals survive a restart if the member is still in the same state. Otherwise they are closed at the last 30-second heartbeat.

## `/timefarm live`

Posts a board in the current channel showing everyone with a running timer (self-muted, self-deafened, or silent in the channel the bot watches) and a `m:ss` countdown to their disconnect. While anyone has a timer running, the bot edits the board every 5 seconds. When nobody does, it stays quiet.

- Members show as muted or deafened whenever they are, even if their silence clock runs out first.
- One board per server. Running the command again moves it and deletes the old one.
- The board survives restarts. If its message or channel is deleted, or the bot loses access, it stops updating it.
- Mute/deafen timers only exist when `GRACE_MS > 0`.

## `/timefarm pause`

Gives a member a break from the bot. `/timefarm pause` pauses you, `/timefarm pause user:` pauses someone else, and `/timefarm resume` ends a pause early. Anyone can pause anyone, and every pause is announced in the channel and logged to the webhook.

- Each member has `PAUSE_MS` (1 hour by default) of pause per day, resetting at local midnight. A pause runs until the allowance is used up, and ending it early keeps the rest for later that day.
- Only members in voice can be paused. Leaving voice ends the pause.
- While paused, a member is not disconnected and doesn't show on the live board. Their voice time still counts, but as *paused* rather than real or farmed.
- When the pause ends, the mute/deafen grace period and the silence clock start over.
- Pauses survive restarts.
