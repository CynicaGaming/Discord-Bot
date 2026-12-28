# Discord bot

One bot, many servers. Administrators, and anyone they let in, customize it for their server on its website, logging in with Discord.

[What the website looks like, and what is new](docs/web-panel.md)

## Create the bot (once)

At https://discord.com/developers/applications choose **New Application**, then:

1. **Bot** page: turn on **Server Members Intent** (joins and leaves) and **Message Content Intent** (transcripts, Auto Mod, Activity Logs and message filters).
   The bot runs without them, and its log says what won't work. Choose **Reset Token** and copy it: this is `DISCORD_TOKEN`.
2. **OAuth2** page: choose **Reset Secret** and copy it: this is `DISCORD_CLIENT_SECRET`.
3. **OAuth2** page: under **Redirects**, add the website's address followed by `/callback`,
   such as `https://bot.example.com/callback`.

Treat the token and the secret like passwords.

## Run it

The image is `ghcr.io/cynicagaming/discord-bot:latest`. It needs:

| What | Value |
|---|---|
| `DISCORD_TOKEN` | The bot's token |
| `DISCORD_CLIENT_SECRET` | The client secret, for logging in to the website |
| `PUBLIC_URL` | The website's address, such as `https://bot.example.com` |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `KICK_CLIENT_ID`, `KICK_CLIENT_SECRET`, `YOUTUBE_API_KEY` | Optional, for [Social Alerts](#keys-for-social-alerts) |
| `/data` | A folder or volume, writable by user id 1000. It holds every server's settings |
| Port 8080 | The website. Only the tunnel or web server in front needs to reach it, so don't open it to the internet |

Without `DISCORD_CLIENT_SECRET` and `PUBLIC_URL` the bot runs, but nobody can change settings.

To try it on a home network without a tunnel, set `PUBLIC_URL` to the host's address and published port, such as
`http://10.0.0.10:8090`, and add the same address with `/callback` as a redirect. It only works at home, and isn't encrypted.

For everyone else, the website must be reached over HTTPS. There are two ways:

- **A web server you already have**, such as Caddy, which takes care of HTTPS by itself. Point the address at your home, and add this to the `Caddyfile`:

  ```
  bot.example.com {
      reverse_proxy 10.0.0.10:8090
  }
  ```

- **A Cloudflare Tunnel**, which opens no port and doesn't give away your home's address. Give it a public hostname that points to
  `http://bot:8080` when using `compose.yaml`, or to the host's address and published port otherwise. In Cloudflare, turn on
  **Always Use HTTPS**, and set **Browser Cache TTL** to **Respect Existing Headers** so that updates show at once.
  For Compose, copy `.env.example` to `.env`, fill it in, and run `sudo docker compose up -d`.

## Backups

Once a day, and at the first start of a day before an update can change anything, the database is copied to `/data/backups`.
The last seven copies are kept. To go back to one, stop the container, delete `bot.db`, `bot.db-wal` and `bot.db-shm` in `/data`,
copy the backup there as `bot.db`, and start the container. They are on the same disk as the bot, so include `/data` in the NAS's own backups too.

## Update it

Push to `main`, then restart the container. Every start installs the latest `main` and runs its tests.
If any of that fails, the last good version runs instead and the log says `UPDATE FAILED`.

Anything on `main` runs on the NAS, so only give push access to people you trust with it.

Each push also publishes a new image. Pull it only when `Dockerfile` or `start.sh` changes, or to get a newer Node.

## Keys for Social Alerts

The bot asks Twitch, Kick and YouTube who is live and what is new. Each wants to know who is asking, so each needs a free key of
your own. One set serves every server the bot is in, and a website without a key is left alone. Add them to the container's
variables and restart it.

- **Twitch:** at https://dev.twitch.tv/console/apps choose **Register Your Application**. Your account needs two-factor
  authentication. The redirect URL isn't used, so `http://localhost` will do. Then **Manage** shows the client ID, and **New Secret** the secret.
- **Kick:** at https://kick.com/settings/developer create an app, also with two-factor authentication and an unused redirect URL.
  It then shows the client ID and secret.
- **YouTube:** at https://console.cloud.google.com create a project, enable **YouTube Data API v3** in its API library, then create an
  **API key** under **Credentials**. Restrict the key to that API.

Twitch and Kick are asked every minute. YouTube allows 10,000 questions a day, so it is asked every 2 minutes for up to 11 channels,
and less often with more: every 18 minutes for 100. There are no alerts for Reddit, which ended its feeds in November 2026 and closes
its public API in March 2027.

## Work on it

Needs Node 24. `npm install`, then `npm run dev` to run it and `npm run check` for types and tests.
Use a second bot token for development, so it doesn't answer alongside the live one.

## Ground rules

- Slash commands, and entries in the menu of a message where a command can't know which one is meant.
- Match or beat what other bots charge for.
- Permissions and exclusions (ignored roles and channels) go in a tab called General, which comes first.
- Staff roles are set once, in the dashboard's settings. Modules ask `src/core/staff.ts` and have no staff setting of their own.
- What a module does goes through `src/core/log.ts`: it lands on the Logs page, and in the server's one log channel, which is picked in the dashboard's settings. Modules have no log channel of their own. What people wrote is stored encrypted. Each server decides how long its logs are kept.
- Dates go to Discord as timestamps, so everyone sees their own time. Where that can't be, `src/core/zone.ts` has the server's time zone.
- Nothing is tied to one server. Every choice is a setting, saved per server.
- Every module stands alone in its own folder. It may use `src/core`, never another module. A test checks this.

## Add, change or remove a module

Each folder in `src/modules/` is one module, holding its code, its tests and any tables of its own:

| Folder | What's in it |
|---|---|
| `src/modules/<id>/` | One module. `index.ts` describes it: settings, events, commands, permissions |
| `src/core/` | What every module shares: storage, the website's server, checks on settings and roles |
| `web/` | The website. It draws each module's form from its `settings` |

To add one, copy a folder, rename it, and set `id` to the folder's name. To remove one, delete its folder. There is no
list to update: the website, commands, invite link and permissions follow by themselves. `src/core/module.ts` lists
everything a module can do. If a module can't load, the bot runs without it and says so in the log.

On the website, modules that are on are in the menu, and the + next to them opens the library with all the others. A module's
`look` gives it a color, a symbol, and something for the front page to show. Its filled icon is in `MODULE_ICONS` in
`web/icons.js`, and `GROUPS` in `web/data.js` says which group of the library it is in. Without those it shows the symbol from
its `look`, under "More".

A module can also have a `personal` page, for something people set for themselves, such as their rank card. It is part of their
profile, which anyone who logs in opens by choosing their own name. It has nothing to do with any server.

A module can also have a `list`, for something every member of a server may read there, such as its quotes. Members find it under
**Your Servers**. Being in the server is enough, and it is checked every time.

## Change the name

Edit `src/brand.ts`. The standard colors are `--accent` and `--ground` in `web/style.css`, and again as the defaults in
`src/core/dashboard.ts`. The bot's name and picture inside Discord are set
in the Developer Portal.

The website uses Mona Sans, three.js for the scene on the front page, symbols from Lucide and Discord's emoji. Its filled icons are its own. The image cards use Bricolage Grotesque. Each license is in the
file next to it that ends in `-LICENSE.txt`.
