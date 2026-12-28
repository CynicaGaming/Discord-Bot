# Discord bot

One bot, many servers. Each server picks its own features and settings with `/settings`, inside Discord.

## Create the bot (once)

1. Go to https://discord.com/developers/applications and choose **New Application**.
2. On the **Bot** page, turn on **Server Members Intent** (needed for welcome messages).
3. On the same page, choose **Reset Token** and copy the token. Treat it like a password.

## Run it on the NAS

1. Put `compose.yaml` and a copy of `.env.example` named `.env` in a folder on the NAS. No other files are needed.
2. Paste the token after `DISCORD_TOKEN=` in `.env`.
3. Over SSH, in that folder: `sudo docker compose up -d`
4. Run `sudo docker compose logs bot` and open the invite link it prints.

The bot only makes outgoing connections. Don't open a port or add it to a reverse proxy.

## Update it

Push to `main`, then restart the container. Every start installs the latest `main` and runs its tests.
If any of that fails, the last good version runs instead and the log says `UPDATE FAILED`.

Anything on `main` runs on the NAS, so only give push access to people you trust with it.
Changes to `compose.yaml` itself still have to be copied over by hand.

Settings live in the `data` Docker volume and survive updates; `docker compose down -v` deletes them.

## Work on it

Needs Node 24. `npm install`, then `npm run dev` to run it and `npm run check` for types and tests.
Use a second bot token for development, so it doesn't answer alongside the live one.

## Add a feature

Copy `src/modules/roll.ts` (a command) or `src/modules/welcome.ts` (reacts to an event), change it,
and add it to `src/modules/index.ts`. It then appears in `/settings` with its own on/off switch and form.

Setting types: `text`, `number`, `toggle`, `channel`.
