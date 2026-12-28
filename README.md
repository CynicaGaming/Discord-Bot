# Discord bot

One bot, many servers. Administrators customize it for their server on its website, logging in with Discord.

## Create the bot (once)

At https://discord.com/developers/applications choose **New Application**, then:

1. **Bot** page: turn on **Server Members Intent**. Choose **Reset Token** and copy it: this is `DISCORD_TOKEN`.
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
| `/data` | A folder or volume, writable by user id 1000. It holds every server's settings |
| Port 8080 | The website. Only the tunnel needs to reach it |

Without the last two variables the bot runs, but nobody can change settings.

To try it on a home network without a tunnel, set `PUBLIC_URL` to the host's address and published port, such as
`http://10.0.0.10:8090`, and add the same address with `/callback` as a redirect. It only works at home, and isn't encrypted.

For everyone else, the website must be reached over HTTPS. In Cloudflare, create a Tunnel with a public hostname that points to
`http://bot:8080` when using `compose.yaml`, or to the host's address and published port otherwise.
For Compose, copy `.env.example` to `.env`, fill it in, and run `sudo docker compose up -d`.

## Update it

Push to `main`, then restart the container. Every start installs the latest `main` and runs its tests.
If any of that fails, the last good version runs instead and the log says `UPDATE FAILED`.

Anything on `main` runs on the NAS, so only give push access to people you trust with it.

Each push also publishes a new image. Pull it only when `Dockerfile` or `start.sh` changes, or to get a newer Node.

## Work on it

Needs Node 24. `npm install`, then `npm run dev` to run it and `npm run check` for types and tests.
Use a second bot token for development, so it doesn't answer alongside the live one.

## Add a feature

Copy a file in `src/modules/`, change it, and add it to `src/modules/index.ts`. It appears on the website by itself:
the form is built from the module's `settings`. `src/module.ts` lists the setting types and everything a module can do.
Commands are slash commands only.

## Change the name

Edit `src/brand.ts`, and `--accent` in `web/style.css` for the color. The bot's name and picture inside Discord are set
in the Developer Portal.

`web/font.woff2` is Bricolage Grotesque, under the license in `web/font-LICENSE.txt`.
