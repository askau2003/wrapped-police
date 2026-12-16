# Setup

## Discord application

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

## Running the bot

Requires Node 20.6+. On NixOS, `nix-shell` gives you Node 22.

```bash
git clone https://github.com/askau2003/wrapped-police.git && cd wrapped-police
cp .env.example .env     # fill in DISCORD_TOKEN and WEBHOOK_URL
npm install
node --env-file=.env src/index.js
```

The bot does not load `.env` by itself; it reads plain environment variables. `npm start` therefore only works when they are already set, e.g. via systemd's `EnvironmentFile=` or `set -a && . ./.env && set +a`.

## Start with `DRY_RUN=true`

The example config starts in dry run. See who would get caught before you unleash it: read the webhook log, add exemptions for AFK channels and staff roles (see [configuration](configuration.md)), then set `DRY_RUN=false`.
