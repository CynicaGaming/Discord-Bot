![Every feature, every server, no paywall. One bot for moderation, levels, tickets, roles and more, set up on a website without typing commands.](docs/images/banner.webp)

# Discord-Bot

One bot for many servers, including what other bots charge for. You host it yourself, and each server sets it up on a
website, logging in with Discord.

<p>
  <a href="docs/setup.md"><img src="docs/images/button-setup.webp" alt="Set It Up" height="46"></a>&nbsp;
  <a href="docs/modules.md"><img src="docs/images/button-modules.webp" alt="Modules" height="46"></a>&nbsp;
  <a href="docs/website.md"><img src="docs/images/button-website.webp" alt="Website" height="46"></a>&nbsp;
  <a href="docs/development.md"><img src="docs/images/button-development.webp" alt="Development" height="46"></a>
</p>

- **16 modules, each with its own switch.** Turn on what a server needs. The rest stays out of the way.
- **Set up on a website.** Every message is previewed while you type it, on phones and computers.
- **Nothing is tied to one server.** Every choice is saved per server, and one bot serves them all.
- **Updates itself.** Every start installs the newest version, tests it, and keeps the last good one if anything fails.

![The overview of a server, with two weeks of activity, the latest events and a switch for every module](docs/images/overview.webp)

## Modules

### Community

| Module | What It Does |
|---|---|
| <img src="docs/images/modules/levels.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Levels](docs/modules.md#levels)** | Members level up by writing, and by talking in voice if you like. Role rewards, rank cards they design themselves, and an XP curve you can draw.<br>`/rank` `/leaderboard` |
| <img src="docs/images/modules/quotes.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Quotes](docs/modules.md#quotes)** | Keeps what people said, with a list on the website for every member.<br>`/quote` `/quotes`, **Apps > Quote** |
| <img src="docs/images/modules/suggestions.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Suggestion&nbsp;Box](docs/modules.md#suggestion-box)** | Members share ideas and vote on them, and your staff decide.<br>`/suggest` |
| <img src="docs/images/modules/tickets.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Ticketing](docs/modules.md#ticketing)** | Private channels between a member and your staff, with forms, transcripts, reminders and ratings.<br>`/ticket` |
| <img src="docs/images/modules/tempvoice.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Temporary&nbsp;Voice Channels](docs/modules.md#temporary-voice-channels)** | Members get a voice channel of their own. It is deleted when everyone has left.<br>`/voice` |
| <img src="docs/images/modules/alerts.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Social&nbsp;Alerts](docs/modules.md#social-alerts)** | Posts when someone goes live on Twitch, Kick or YouTube, or uploads a video. |
| <img src="docs/images/modules/commands.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Custom&nbsp;Commands](docs/modules.md#custom-commands)** | Slash commands you make yourself, with inputs, buttons, random replies and actions. |
| <img src="docs/images/modules/roll.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Dice&nbsp;Roller](docs/modules.md#dice-roller)** | Rolls a die with up to 1,000 sides.<br>`/roll` |

### Keep It Safe

| Module | What It Does |
|---|---|
| <img src="docs/images/modules/moderation.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Moderation](docs/modules.md#moderation)** | Warn, time out, kick and ban, with a history for every member.<br>`/warn` `/timeout` `/untimeout` `/kick` `/ban` `/unban` `/history` `/case` |
| <img src="docs/images/modules/automod.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Auto&nbsp;Mod](docs/modules.md#auto-mod)** | Rules for messages and new members, and what happens to those who break them. |
| <img src="docs/images/modules/honeypot.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Honeypot](docs/modules.md#honeypot)** | A channel that catches spam bots: whoever posts or reacts there is punished. |
| <img src="docs/images/modules/autopurge.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Auto&nbsp;Purge](docs/modules.md#auto-purge)** | Empties channels on a schedule, when they fill up, or when they go quiet. |
| <img src="docs/images/modules/activity.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Activity&nbsp;Logs](docs/modules.md#activity-logs)** | Writes down what happens in your server, with a switch for each event. |

### Welcome And Roles

| Module | What It Does |
|---|---|
| <img src="docs/images/modules/welcome.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Announcements](docs/modules.md#announcements)** | Posts a message when someone joins, leaves, or is kicked or banned. |
| <img src="docs/images/modules/autorole.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Auto&nbsp;Roles](docs/modules.md#auto-roles)** | Gives roles to everyone who joins, and to those who are already here. |
| <img src="docs/images/modules/reactionroles.svg" alt="" width="32" align="middle">&nbsp;&nbsp;**[Reaction&nbsp;Roles](docs/modules.md#reaction-roles)** | Members pick their own roles with reactions, buttons or a menu. |

## Quick Start

You need a bot from the [Discord Developer Portal](https://discord.com/developers/applications), a machine that runs Docker, and
an address for the website.

1. Create the bot, and copy its token and client secret.
2. Run the image `ghcr.io/cynicagaming/discord-bot:latest` with `DISCORD_TOKEN`, `DISCORD_CLIENT_SECRET` and `PUBLIC_URL`, and
   a folder for `/data`.
3. Open the website, log in with Discord, and choose **Add Bot** next to your server.

**[The setup guide](docs/setup.md)** goes through every step, with Docker Compose, a NAS, HTTPS, backups and updates.

## Guides

| Guide | What's In It |
|---|---|
| [Setup](docs/setup.md) | Create the bot, run it, put the website online, back it up, update it, and keys for Social Alerts |
| [Modules](docs/modules.md) | What each module does, its commands and what you can change |
| [Website](docs/website.md) | A tour of the website, for administrators and members |
| [Development](docs/development.md) | Run it on your computer, ground rules, and how to add a module |

## Good To Know

- **Who gets in:** administrators of a server, and the roles and members they add in **Settings**. Everyone else only sees their
  own profile, and lists that are for every member.
- **Your data stays with you.** Everything is in one database in `/data`. What members wrote is encrypted in the logs, and
  deleted after 30 days unless a server picks something else.
- **No trackers.** The website loads its fonts, icons and scripts from your own bot. Only server and profile pictures come from
  Discord.
