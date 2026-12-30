# Setup

Notes for whoever runs the bot, from creating it to keeping it up to date. Running a copy of your own needs permission, as the
[license](../LICENSE) explains.

- [Create the Bot](#create-the-bot)
- [Run It](#run-it)
- [Put the Website Online](#put-the-website-online)
- [First Steps](#first-steps)
- [Keys for Social Alerts](#keys-for-social-alerts)
- [Backups](#backups)
- [Updates](#updates)
- [When Something Is Wrong](#when-something-is-wrong)

## Create the Bot

At https://discord.com/developers/applications choose **New Application**, then:

1. **Bot** page: turn on **Server Members Intent** (joins and leaves) and **Message Content Intent** (transcripts, Auto Mod,
   Activity Logs and message filters). The bot runs without them, and its log says what won't work.
2. **Bot** page: choose **Reset Token** and copy it. This is `DISCORD_TOKEN`.
3. **OAuth2** page: choose **Reset Secret** and copy it. This is `DISCORD_CLIENT_SECRET`.
4. **OAuth2** page: under **Redirects**, add the website's address followed by `/callback`, such as
   `https://bot.example.com/callback`.

> [!WARNING]
> Treat the token and the secret like passwords. Whoever has them controls the bot. Never put them in the image, in this
> repository or in a screenshot.

## Run It

The image is `ghcr.io/cynicagaming/discord-bot:latest`, for both Intel and ARM.

| Variable | Value |
|---|---|
| `DISCORD_TOKEN` | The bot's token |
| `DISCORD_CLIENT_SECRET` | The client secret, for logging in to the website |
| `PUBLIC_URL` | The website's address, such as `https://bot.example.com` |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `KICK_CLIENT_ID`, `KICK_CLIENT_SECRET`, `YOUTUBE_API_KEY` | Optional, for [Social Alerts](#keys-for-social-alerts) |

| Also | What For |
|---|---|
| `/data` | A folder or volume, writable by user id 1000. It holds every server's settings |
| Port 8080 | The website. Only the tunnel or web server in front needs to reach it, so don't open it to the internet |

Without `DISCORD_CLIENT_SECRET` and `PUBLIC_URL` the bot runs, but nobody can change settings.

### On a NAS

In your NAS's Docker app, add the image by the name above and create a container from it. The variables are already listed, but
empty, so only fill them in. Map a folder to `/data` and a free port, such as 8090, to port 8080, and let the container restart
by itself.

### With Docker Compose

Copy [`compose.yaml`](../compose.yaml) and [`.env.example`](../.env.example) to a folder, rename the second to `.env`, fill it in,
and run:

```sh
sudo docker compose up -d
```

It also starts a Cloudflare Tunnel, which needs its own `TUNNEL_TOKEN`. Remove the `tunnel` part if you don't use one, and give
the bot a `ports` entry instead, such as `8090:8080`.

## Put the Website Online

The website has to be reached over HTTPS. There are two ways.

**A web server you already have**, such as Caddy, which takes care of HTTPS by itself. Point the address at your home, and add
this to the `Caddyfile`:

```
bot.example.com {
    reverse_proxy 10.0.0.10:8090
}
```

**A Cloudflare Tunnel**, which opens no port and doesn't give away your home's address. Give it a public hostname that points to
`http://bot:8080` when using `compose.yaml`, or to the host's address and published port otherwise. In Cloudflare, turn on
**Always Use HTTPS**, and set **Browser Cache TTL** to **Respect Existing Headers** so that updates show at once.

> [!TIP]
> To try it at home first, set `PUBLIC_URL` to the host's address and published port, such as `http://10.0.0.10:8090`, and add
> the same address with `/callback` as a redirect. It only works on your own network, and isn't encrypted.

## First Steps

1. Open the website, log in, and choose **Add Bot** next to your server.
2. In Discord, drag the bot's role above every role it should give out. A bot can't touch roles above its own.
3. In the website's **Settings**, pick a **Log Channel** that only administrators can see, your **Administrator Roles**, and your **Time Zone**.
4. Press the + next to **Modules** and add what you need.

## Keys for Social Alerts

The bot asks Twitch, Kick and YouTube who is live and what is new. Each wants to know who is asking, so each needs a free key of
your own. One set serves every server the bot is in, and a website without a key is left alone. Add them to the container's
variables and restart it.

- **Twitch:** at https://dev.twitch.tv/console/apps choose **Register Your Application**. Your account needs two-factor
  authentication. The redirect URL isn't used, so `http://localhost` will do. Then **Manage** shows the client ID, and
  **New Secret** the secret.
- **Kick:** at https://kick.com/settings/developer create an app, also with two-factor authentication and an unused redirect URL.
  It then shows the client ID and secret.
- **YouTube:** at https://console.cloud.google.com create a project, enable **YouTube Data API v3** in its API library, then create
  an **API key** under **Credentials**. Restrict the key to that API.

Twitch and Kick are asked every minute. YouTube allows 10,000 questions a day, so it is asked every 2 minutes for up to 11
channels, and less often with more: every 18 minutes for 100. Bluesky and RSS need no key, and are asked every 2 and 5 minutes. There are no alerts for Reddit, which ended its feeds in November
2026 and closes its public API in March 2027.

## Backups

Once a day, and at the first start of a day before an update can change anything, the database is copied to `/data/backups`. The
last seven copies are kept. They are on the same disk as the bot, so include `/data` in the machine's own backups too.
Files from tickets are in `/data/files` and only there, since seven copies of them would take a lot of room.

To go back to one:

1. Stop the container.
2. Delete `bot.db`, `bot.db-wal` and `bot.db-shm` in `/data`.
3. Copy the backup there as `bot.db`.
4. Start the container.

## Updates

**Restart the container.** Every start installs the newest version from `main` and runs its tests. If any of that fails, the last
good version runs instead and the log says why. The whole installation is written down in `/data/update.log`.

If the new version passes its tests but crashes before it gets to Discord, the next start goes back to the version before it, and the
log says `Taken back`. That update is tried again after a day, or replaced by the next one. The container has to restart by
itself for this.

A new image is published only when `Dockerfile` or `start.sh` changes, and once a month for security fixes. Update it when your NAS
offers it.

> [!IMPORTANT]
> Anything on `main` runs on your machine with the bot's token, so only give push access to people you trust with both, and protect
> the GitHub account with a passkey or two-factor authentication.

### Only Install Signed Updates

With this on, nobody can update the bot without a key that isn't on GitHub, not even with the GitHub account.

1. On your computer, run `node test/sign.ts new bot-update.key` in the project's folder. Keep the file private and back it up.
2. Set the variable `UPDATE_KEY` of the container to the value it shows. This needs an image from January 2027 or later.
3. For every update, run `node test/sign.ts bot-update.key` and commit `release.sig` along with it.

A version without the right signature isn't installed, and the last good one keeps running.

## When Something Is Wrong

The container's log has one line per event: 🟢 worked, 🔵 for your information, 🟡 needs attention, 🔴 failed, with the reason below it.

| What You See | What to Do |
|---|---|
| `Can't log in. Check DISCORD_TOKEN` | The token is wrong or was reset. Copy a new one from the **Bot** page |
| `Can't write to /data` | Give user id 1000 write access to that folder |
| `Taken back` | Nothing: the version before it runs. The error of the new one is above, in the log of the start before |
| `Website is off` | `PUBLIC_URL` or `DISCORD_CLIENT_SECRET` is missing |
| Discord says **Invalid OAuth2 redirect_uri** | The redirect on the **OAuth2** page has to be `PUBLIC_URL` followed by `/callback`, letter for letter |
| `Server Members Intent is off` or `Message Content Intent is off` | Turn it on on the **Bot** page, then restart |
| New commands don't show, or old ones still do | Reload Discord |
| You have to log in again after a restart | That is normal. Logins aren't kept |
| Old log entries or tickets lost their text | It is encrypted with the client secret, so a new secret can't open it. Everything else is kept |
