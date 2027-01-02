![Every feature, every server, no paywall. One bot for moderation, levels, tickets, roles and more, set up on a website without typing commands.](docs/images/banner.webp)

# Discord-Bot

One bot for many servers, including what other bots charge for. Each server sets it up on a website, logging in with Discord.

<p>
  <a href="docs/modules.md"><img src="docs/images/button-modules.webp" alt="Modules" height="46"></a>&nbsp;
  <a href="docs/website.md"><img src="docs/images/button-website.webp" alt="Website" height="46"></a>&nbsp;
  <a href="docs/development.md"><img src="docs/images/button-development.webp" alt="Development" height="46"></a>
</p>

- **25 modules, each with its own switch.** Install what a server needs. The rest stays out of the way.
- **Set up on a website.** Every message is previewed while you type it, on phones and computers.
- **Nothing is tied to one server.** Every choice is saved per server, down to the bot's own name, avatar, banner and bio.
- **Updates itself.** Every start installs the newest version, tests it, and keeps the last good one if anything fails.

![The overview of a server, with two weeks of activity, the latest events and a switch for every module](docs/images/overview.webp)

## Modules

### Server Management

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Module | What It Does |
|---|---|---|
| <img src="docs/images/modules/welcome.svg" alt="" width="32"> | **[Announcements](docs/modules.md#announcements)** | Posts a message when someone joins, leaves, or is kicked or banned. |
| <img src="docs/images/modules/autorole.svg" alt="" width="32"> | **[Auto&nbsp;Roles](docs/modules.md#auto-roles)** | Gives roles to everyone who joins, or by the invite they used, and to those who are already here. |
| <img src="docs/images/modules/reactionroles.svg" alt="" width="32"> | **[Reaction&nbsp;Roles](docs/modules.md#reaction-roles)** | Members pick their own roles with reactions, buttons or a menu. |
| <img src="docs/images/modules/tickets.svg" alt="" width="32"> | **[Ticketing](docs/modules.md#ticketing)** | Private channels between a member and your administrators, with forms, transcripts, reminders and ratings.<br>`/ticket` |
| <img src="docs/images/modules/tempvoice.svg" alt="" width="32"> | **[Temporary&nbsp;Channels](docs/modules.md#temporary-channels)** | Members get a voice or text channel of their own. It is deleted when nobody uses it anymore.<br>`/channel` |
| <img src="docs/images/modules/embeds.svg" alt="" width="32"> | **[Embed&nbsp;Messages](docs/modules.md#embed-messages)** | Messages you design on the website, such as rules and announcements, and can change after they are posted. |
| <img src="docs/images/modules/stats.svg" alt="" width="32"> | **[Server&nbsp;Stats](docs/modules.md#server-stats)** | Messages, voice activity and member growth in charts, and channels with live numbers in their names.<br>`/stats` |

### Moderation and Safety

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Module | What It Does |
|---|---|---|
| <img src="docs/images/modules/moderation.svg" alt="" width="32"> | **[Moderation](docs/modules.md#moderation)** | Warn, time out, kick and ban, delete messages and lock channels, with a history for every member.<br>`/warn` `/timeout` `/untimeout` `/kick` `/ban` `/unban` `/purge` `/lock` `/unlock` `/slowmode` `/history` |
| <img src="docs/images/modules/automod.svg" alt="" width="32"> | **[Auto&nbsp;Mod](docs/modules.md#auto-mod)** | Rules for messages and new members, and what happens to those who break them. |
| <img src="docs/images/modules/protection.svg" alt="" width="32"> | **[Server&nbsp;Protection](docs/modules.md#server-protection)** | Stops raids and mass deletions, and verifies new members. |
| <img src="docs/images/modules/honeypot.svg" alt="" width="32"> | **[Honeypot](docs/modules.md#honeypot)** | A channel that catches spam bots: whoever posts or reacts there is punished. |
| <img src="docs/images/modules/autopurge.svg" alt="" width="32"> | **[Auto&nbsp;Purge](docs/modules.md#auto-purge)** | Empties channels on a schedule, when they fill up, or when they go quiet. |
| <img src="docs/images/modules/activity.svg" alt="" width="32"> | **[Activity&nbsp;Logs](docs/modules.md#activity-logs)** | Writes down what happens in your server, with a switch for each event. |

### Engagement

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Module | What It Does |
|---|---|---|
| <img src="docs/images/modules/levels.svg" alt="" width="32"> | **[Levels](docs/modules.md#levels)** | Members level up by writing, and by talking in voice if you like. Role rewards, rank cards they design themselves, and an XP curve you can draw.<br>`/rank` `/leaderboard` |
| <img src="docs/images/modules/invites.svg" alt="" width="32"> | **[Invite&nbsp;Tracker](docs/modules.md#invite-tracker)** | Tracks who invited each member, with a leaderboard and role rewards.<br>`/invites` |
| <img src="docs/images/modules/giveaways.svg" alt="" width="32"> | **[Giveaways](docs/modules.md#giveaways)** | Members join with a button, and winners are picked at random.<br>`/giveaway` |
| <img src="docs/images/modules/polls.svg" alt="" width="32"> | **[Polls](docs/modules.md#polls)** | Asks members to vote, with one or several choices, anonymous votes and a time limit.<br>`/poll` |
| <img src="docs/images/modules/events.svg" alt="" width="32"> | **[Events](docs/modules.md#events)** | Plan events that members sign up for, with reminders, waitlists and repeating dates.<br>`/event` |
| <img src="docs/images/modules/quotes.svg" alt="" width="32"> | **[Quotes](docs/modules.md#quotes)** | Keeps what people said, with a list on the website for every member.<br>`/quote`, **Apps > Quote** |
| <img src="docs/images/modules/suggestions.svg" alt="" width="32"> | **[Suggestion&nbsp;Box](docs/modules.md#suggestion-box)** | Members share ideas and vote on them, and your administrators decide.<br>`/suggest` |
| <img src="docs/images/modules/lfg.svg" alt="" width="32"> | **[Looking&nbsp;for&nbsp;Group](docs/modules.md#looking-for-group)** | Members start a party, others join with a button, and everyone is told when it is full.<br>`/lfg` |
| <img src="docs/images/modules/birthdays.svg" alt="" width="32"> | **[Birthdays](docs/modules.md#birthdays)** | Celebrates members' birthdays with a message and a role for the day.<br>`/birthday` |
| <img src="docs/images/modules/starboard.svg" alt="" width="32"> | **[Starboard](docs/modules.md#starboard)** | Posts messages with enough reactions to a dedicated channel. |

### Utilities

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Module | What It Does |
|---|---|---|
| <img src="docs/images/modules/commands.svg" alt="" width="32"> | **[Custom&nbsp;Commands](docs/modules.md#custom-commands)** | Slash commands you make yourself, with inputs, buttons, random replies and actions. |
| <img src="docs/images/modules/responder.svg" alt="" width="32"> | **[Auto&nbsp;Responder](docs/modules.md#auto-responder)** | Responds when a message contains certain words, with a message, a reaction or both. |
| <img src="docs/images/modules/alerts.svg" alt="" width="32"> | **[Social&nbsp;Alerts](docs/modules.md#social-alerts)** | Posts when someone goes live on Twitch, Kick or YouTube, uploads a video, or posts on Bluesky or in an RSS feed. |
| <img src="docs/images/modules/afk.svg" alt="" width="32"> | **[AFK&nbsp;Status](docs/modules.md#afk-status)** | Tells people that someone they mention is away, why, and for how long.<br>`/afk` |
| <img src="docs/images/modules/roll.svg" alt="" width="32"> | **[Dice&nbsp;Roller](docs/modules.md#dice-roller)** | Rolls dice of any kind, and draws them.<br>`/roll` |
| <img src="docs/images/modules/sso.svg" alt="" width="32"> | **[Single&nbsp;Sign-On](docs/modules.md#single-sign-on)** | Members log in to your own apps and websites with Discord, and roles decide who gets in. |

## Add It to Your Server

1. Open the bot's website and log in with Discord.
2. Choose **Add Bot** next to your server.
3. Press the + next to **Modules** and add what you need.

## Guides

| Guide | What's in It |
|---|---|
| [Modules](docs/modules.md) | What each module does, its commands and what you can change |
| [Website](docs/website.md) | A tour of the website, for administrators and members |
| [Development](docs/development.md) | Run it on your computer, ground rules, and how to add a module |
| [Setup](docs/setup.md) | For whoever runs the bot: the website, backups, updates, and keys for Social Alerts |

## Good to Know

- **Who gets in:** administrators of a server, and the roles and members they add in **Settings**. Everyone else only sees their
  own profile, and lists that are for every member.
- **Data stays on the bot's own machine**, in one database. What members wrote is encrypted in the logs, and
  deleted after 30 days unless a server picks something else.
- **No trackers.** The website loads its fonts, icons and scripts from the bot itself. Only server and profile pictures come from
  Discord.

## License

Copyright © 2026 CynicaGaming and contributors. All rights reserved. The code is here to be read. Running, copying or changing it
needs written permission, as [LICENSE](LICENSE) explains. Adding the bot to your server doesn't.
