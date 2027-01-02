# Modules

What each module does, its commands and what you can change. All of it is set up on the website, and a server only has the
modules it installs.

**Server Management:** [Announcements](#announcements), [Auto Roles](#auto-roles), [Reaction Roles](#reaction-roles), [Ticketing](#ticketing), [Temporary Channels](#temporary-channels), [Embed Messages](#embed-messages), [Server Stats](#server-stats)

**Moderation and Safety:** [Moderation](#moderation), [Auto Mod](#auto-mod), [Server Protection](#server-protection), [Honeypot](#honeypot), [Auto Purge](#auto-purge), [Activity Logs](#activity-logs)

**Engagement:** [Levels](#levels), [Invite Tracker](#invite-tracker), [Giveaways](#giveaways), [Polls](#polls), [Events](#events), [Quotes](#quotes), [Suggestion Box](#suggestion-box), [Looking for Group](#looking-for-group), [Birthdays](#birthdays), [Starboard](#starboard)

**Utilities:** [Custom Commands](#custom-commands), [Auto Responder](#auto-responder), [Social Alerts](#social-alerts), [AFK Status](#afk-status), [Dice Roller](#dice-roller), [Single Sign-On](#single-sign-on)

## The Same Everywhere

- **Allowed Roles** and **Ignored Roles** are in the **General** tab, which comes first. With no allowed role, everyone is allowed.
  An ignored role wins over an allowed one.
- **Administrator Roles** are picked once, in the server's **Settings**. They answer tickets, decide on suggestions, edit and delete quotes,
  and manage every temporary channel.
- **The Default Embed Color** is picked there too. A module's **Color** set to **Default** follows it.
- **The Log Channel** is picked there too. Every module writes to it, and to the **Logs** page.
- **Uninstalling a module** keeps its settings for when it comes back.

![The module library](images/library.webp)

---

# Server Management

## Announcements

<img src="images/modules/welcome.svg" alt="" width="44">

Posts a message when someone joins, leaves, or is kicked or banned.

A message of its own for joins, leaves, kicks and bans, all in one channel.

- **Plain messages or embeds**, with pictures and variables such as the member's name.
- **Image Card** for new members, with your own background and colors.
- **Private Message** for new members.

## Auto Roles

<img src="images/modules/autorole.svg" alt="" width="44">

Gives roles to everyone who joins, and to those who are already here.

Separate roles for people and for bots, given as they join. A button gives the same roles to everyone who joined earlier.

**Invites** gives extra roles to those who join with a certain invite, such as a link for a partner or an event. The server's custom link works too.

Discord doesn't tell bots which invite someone used, so the bot compares how often each was used before and after. It needs the
**Manage Server** and **View Audit Log** permissions for that. When it can't be certain, because two people joined with different invites
at the same moment or someone came through Server Discovery, it gives only the usual roles and writes **Invite Unknown** in the logs. To
keep the roles of an invite, use one that doesn't expire: a new link is a new invite.

## Reaction Roles

<img src="images/modules/reactionroles.svg" alt="" width="44">

Members pick their own roles with reactions, buttons or a menu.

Up to 50 messages, posted by the bot or already there, each with up to 25 choices.

- **Members Pick With:** reactions, buttons or a private menu.
- **Allow Multiple Roles**, or let a new choice take away the last one.
- **Members Can Remove Them:** turn it off for something like accepting your rules.
- **Reset Reactions:** only the bot's reaction stays, so nobody sees who picked what.

## Ticketing

<img src="images/modules/tickets.svg" alt="" width="44">

Private channels between a member and your administrators, with forms, transcripts, reminders and ratings.

Members open a ticket from a panel you design, with buttons or a menu for each type. It becomes a private channel for them and your administrators.

| Command | What It Does |
|---|---|
| `/ticket open <type> [member]` | Open a ticket. Doing so for another member is 🛡️ |
| `/ticket close [reason]` | Close this ticket |
| `/ticket assign` 🛡️ `[member]` | Assign this ticket. Defaults to you |
| `/ticket move` 🛡️ `<type>` | Change this ticket's type |
| `/ticket add` 🛡️ `<member>` | Add a member to this ticket |
| `/ticket remove` 🛡️ `<member>` | Remove a member from this ticket |
| `/ticket priority` 🛡️ `<level>` | Set this ticket's priority |
| `/ticket rename` 🛡️ `<name>` | Rename this ticket |
| `/ticket note` 🛡️ `<text>` | Add a note, hidden from the member |
| `/ticket reply` 🛡️ `<name>` | Send a saved reply |
| `/ticket transcript` 🛡️ | Download this ticket's transcript |
| `/ticket list` 🛡️ | View open tickets |
| `/ticket stats` 🛡️ `[days]` | View ticket statistics. Defaults to 30 days |

- **Buttons** in the ticket claim, close, reopen and delete it.
- **Questions** before a ticket opens: text, a list or files, and some only after a certain answer.
- **Approve or Reject** for applications, with roles on approval.
- **Custom Roles** and **Custom Message** for a type that other roles handle, or that needs its own message, category and channel
  name.
- **Administrator Reminders** for new tickets and for those nobody answered.
- **Closing:** when the member leaves, or when they stop answering. They get a warning first, and any message keeps the ticket open.
- **Support Hours:** outside them, new tickets say when administrators are back, or can't be opened. Reminders wait until then.
- **Spam Protection:** a wait between tickets, and a minimum account age or time in the server.
- **Transcripts** in a channel and for the member, and a rating of up to five stars.
- **Tickets page:** every ticket on the website with its form answers, conversation and files, replies from there, and exports as CSV, SQL or a live Google
- **Deleting tickets:** administrators can select closed tickets there and delete them with everything in them. New tickets continue after the highest number that is left, so after deleting all of them, the next one is #1.
  Sheets link. See [Website](website.md#tickets).

## Temporary Channels

<img src="images/modules/tempvoice.svg" alt="" width="44">

Members get a voice or text channel of their own. It is deleted when nobody uses it anymore.

Members start from a creator channel. Their new channel has controls in it, which `/channel` also shows.

| Creator Channel | How It Starts | When It Is Deleted |
|---|---|---|
| **Voice** | Join it, and you are moved to a voice channel of your own | When everyone has left |
| **Text** | Press its button, and you get a text channel of your own | After some hours without a message, 24 unless you change it |

- **Owner Permissions:** renaming, the member limit, kicking people, and deciding who can join or write. Each has its own switch. The
  limit and kicking are for voice channels.
- **Creator Channels:** up to 20, each with its own names and privacy.

> [!CAUTION]
> Everything written in a temporary channel is deleted with it.

## Embed Messages

<img src="images/modules/embeds.svg" alt="" width="44">

Messages you design on the website, such as rules and announcements, and can change after they are posted.

Up to 50 messages, each with a live preview. Saving posts a new one and edits those that are in Discord already.

- **One page for each message:** it starts with a title, a text and a color. Buttons below add the rest, such as an image, an author, a footer, up to 25 fields, a text above, or more embeds, up to ten.
- **Buttons:** up to 25 under a message, each with a link and an emoji if you like. Discord draws link buttons gray.
- **Impersonate User:** the message has the server name and picture of the administrator who posts it, instead of the bot's. Discord puts an APP tag next to the name, which stays when someone else edits the message. This needs the **Manage Webhooks** permission.
- **Notify:** nobody, roles, online members or everyone, when a message is first posted.
- **Switched off or removed:** the message is deleted in Discord. Switched off, it stays here as a draft.
- **Another channel:** the message moves there.
- A message that was deleted in Discord is posted again with the next save, so switch it off or remove it here.

## Server Stats

<img src="images/modules/stats.svg" alt="" width="44">

Tracks messages, voice activity and member growth, and shows live numbers in channel names.

| Command | What It Does |
|---|---|
| `/stats server [days]` | View this server's activity |
| `/stats member [member] [days]` | View a member's activity, and their place in the server |
| `/stats channel <channel> [days]` | View a channel's activity, and its place in the server |

Without **days**, the commands show the last 30. Only channels that the person asking can see are named.

- **Statistics** is a tab with the same numbers for up to a year, for everyone with dashboard access.
- **Counters** are voice channels that nobody can join, with a number in their name: members, bots, online members, members in voice,
  members with a role, boosts, channels, roles, and today's messages or new members. Up to 25, each with a name of its own, updated every
  six minutes because Discord allows no more. Removing a counter or uninstalling the module deletes its channel. After deleting one in
  Discord, remove it here too, or the next save brings it back.
- **Activity Roles** go to members who reach a number of messages or hours in voice in a time you pick, or to those who don't. Updated every hour.
  Members who no longer qualify lose the role again. Roles for inactive members start once that much time was counted.
- **Ignored Channels** aren't counted. Neither are bots and the server's AFK channel.
- **Keep Statistics For** a year, unless you pick something else.

Counting starts when the module is installed: Discord doesn't tell a bot about the time before. Only numbers are kept for each day,
never what someone wrote or in which channel a member wrote it. Days follow the server's **Time Zone**.

![The Statistics tab](images/stats.webp)

---

# Moderation and Safety

## Moderation

<img src="images/modules/moderation.svg" alt="" width="44">

Warn, time out, kick and ban, delete messages and lock channels, with a history for every member.

| Command | What It Does |
|---|---|
| `/warn` 🛡️ `<member> [reason]` | Warn a member |
| `/timeout` 🛡️ `<member> <length> [reason]` | Time out a member, for up to 28 days |
| `/untimeout` 🛡️ `<member> [reason]` | Remove a timeout |
| `/kick` 🛡️ `<member> [reason]` | Kick a member |
| `/ban` 🛡️ `<member> [reason] [length] [delete]` | Ban a user, also by user ID. Permanent without a length |
| `/unban` 🛡️ `<member> [reason]` | Unban a user |
| `/purge messages` 🛡️ `[amount] [since] [until] [channel]` | Delete a channel's latest messages, up to 1,000. Pinned ones stay |
| `/purge member` 🛡️ `<member> [since] [until] [channel]` | Delete what a member wrote, in every channel and of all time unless you narrow it down |
| `/lock` 🛡️ `[channel] [length] [reason]` | Stop members from writing in a channel |
| `/unlock` 🛡️ `[channel]` | Let them write again |
| `/slowmode` 🛡️ `<length> [channel]` | Set how long members wait between messages, up to 6 hours. `off` turns it off |
| `/history` 🛡️ `<member>` | View a member's moderation history. Pick an entry to edit its reason or remove it |

- **Allowed Roles** can use every command. So can anyone with Discord's own permission for it, such as Ban Members for `/ban`.
- **Purging a member** asks first and shows how many messages it found. It also works by user ID for someone who left. **since** and **until** take a time such as
  `12h` or `7d`, or a date such as `2026-12-25`. Only channels that the moderator can see are touched.
- **Old messages are slow:** Discord only lets bots delete messages older than two weeks one at a time. A purge shows how far it is and can be stopped. If the bot restarts, use the command again.
- **Locking** keeps administrators and moderators able to write, and `/unlock` puts every permission back as it was. With a **length**, the channel opens by itself.
- **Warning Punishments:** a timeout, a kick or a ban when a member reaches a number of warnings. Warnings can expire.
- **Ban Appeals:** a banned user logs in on the website and asks to be unbanned. The private message about the ban has the link, and the
  **Appeals** tab has it to copy, for your rules or for bans by other modules. Whoever may use `/unban` approves or rejects, there or with buttons in the **Appeal Channel**.
- **Protected Roles** can't be punished. Nobody can act on a member with the same or a higher role.
- **Require Reason**, **Ephemeral Replies**, and a **Private Message** to the member.

## Auto Mod

<img src="images/modules/automod.svg" alt="" width="44">

Rules for messages and new members, and what happens to those who break them.

Each rule has its own channels, punishment and message.

- **Message Rules:** words, links, invites, attachments, capital letters, emoji, mentions, lines, length, speed, repetition, and
  messages by bots. Most can be reversed, such as for a channel that is only for pictures.
- **New Member Rules:** new Discord accounts, no profile picture, or words in a name.
- **Punishments:** a warning, a timeout, a kick or a ban, at once or after several times.

## Server Protection

<img src="images/modules/protection.svg" alt="" width="44">

Stops raids and mass deletions, and verifies new members.

It starts in **Log Only**: raids and administrator actions are reported, and nothing is done about them. Watch it for a week or two, then turn that off.
Alerts go to the **Log Channel**, with buttons that only members with Discord's Administrator permission can use.

- **Raid Protection:** when too many members join at once, invites are paused and everyone in that wave is timed out, kicked or banned.
  The lockdown ends once nobody has joined for a while, or with **End Lockdown**. **Undo** lifts the timeouts and bans.
- **Administrator Protection:** whoever deletes, creates, kicks or bans too much in a short time loses their roles, and **Undo** gives them back. Bots are
  kicked. Kicks and bans through this bot's commands count for whoever used them.
- **Moderator Powers Granted:** each time someone gives a member a role with moderator permissions, or adds such permissions to a role, it is
  logged. Too many in a short time count like deletions do.
- **Remove Unapproved Bots:** kicks bots that weren't added by the server owner or someone trusted.
- **Trusted Members** and **Trusted Roles** are exempt from Administrator Protection. Add other bots that manage channels or bans.
- **Verification:** new members press a button to get a role, and may have to type a code from a picture first.

**Set up Verification** in this order, or members who are already here lose sight of the channels:

1. Make a role for verified members, and give it to everyone with [Auto Roles](#auto-roles), **Give to Existing Members**. Take it off that list again afterwards,
   or new members get it without verifying.
2. In Discord, let that role see your channels, and hide them from @everyone. Leave the verification channel visible.
3. Turn on **Verification** and pick the channel and the role.

What it can't do:

- Act on the server owner, or on anyone whose highest role is above the bot's. Move the bot's role near the top.
- Stop the first few actions. Discord only reports them once they have happened.
- Bring back what was deleted.

## Honeypot

<img src="images/modules/honeypot.svg" alt="" width="44">

A channel that catches spam bots: whoever posts or reacts there is punished.

The bot makes a channel that no person has a reason to write in. Spam bots post everywhere at once, and give themselves away.

- **When Someone Posts** and **When Someone Reacts:** nothing, a warning, a kick or a ban.
- **Delete Their Recent Messages** in every channel, up to the last 7 days.
- **Ignored Roles** are left alone. Add your administrators there.

## Auto Purge

<img src="images/modules/autopurge.svg" alt="" width="44">

Empties channels on a schedule, when they fill up, or when they go quiet.

Up to 50 rules, each with its own channels.

- **When:** on an interval, after a number of new messages, or after inactivity.
- **Keep** the newest messages and pinned ones.
- **Filters:** only delete what fits, such as links or messages by bots.

> [!CAUTION]
> Purged messages can't be brought back.

## Activity Logs

<img src="images/modules/activity.svg" alt="" width="44">

Writes down what happens in your server, with a switch for each event.

Each event has a switch, named like its entry in the logs:

- **Messages:** deleted, edited, pinned, and ghost pings.
- **Members:** joins, leaves, boosts and nicknames, with the invite they used, and a flag for new accounts.
- **Moderation:** roles, bans, kicks, timeouts, and what Discord's own AutoMod flagged.
- **Server:** settings, channels, roles, bots, webhooks, emoji, invites, threads and events.
- **Voice:** joins and leaves, and who was moved, muted, deafened or disconnected by a moderator.

**Ignored Channels**, **Ignored Roles** and **Ignore Bots** keep it quiet where it doesn't matter.

---

# Engagement

## Levels

<img src="images/modules/levels.svg" alt="" width="44">

Members level up by writing, and by talking in voice if you like. Role rewards, rank cards they design themselves, and an XP curve you can draw.

Members earn XP for messages, 20 at a time and once a minute unless you change it, and a role when they reach a level you pick.

| Command | What It Does |
|---|---|
| `/rank [member]` | Show your level, or someone else's |
| `/leaderboard` | Show who has the most XP, as a picture |

- **Leaderboard**, a tab on the website, has every member with their level and XP, and how much they need for the next level. Every member can read it.
- **XP Curve:** Linear, Exponential with a growth of 1% to 20% per level, or Custom, which you draw by dragging points. There is no highest level.
- **Voice XP:** counts with someone else in the channel. Deafened members and the server's AFK channel don't count.
- **XP Boosts:** extra XP for roles, in channels or on days of the week, such as double XP on weekends. If several apply, the highest counts.
- **Level-Up Message:** where they leveled up, in one channel, in private, or not at all.
- **Role Rewards:** up to 50, all kept or only the highest.
- **Rank Card:** members design their own in the website's **Account Settings**, in five styles. It is the same in every server.

## Invite Tracker

<img src="images/modules/invites.svg" alt="" width="44">

Tracks who invited each member, with a leaderboard and role rewards.

An invited member counts once they stayed long enough, and only the first time they join. When they leave, they no longer count, and coming back doesn't change that.

| Command | What It Does |
|---|---|
| `/invites view [member]` | View how many members you or someone else invited, and how many are waiting or left |
| `/invites leaderboard [days]` | View who invited the most members, of all time or the last days, as a picture |

- **Minimum Stay:** 24 hours unless you change it. Until then a member is shown as waiting.
- **Minimum Account Age:** 7 days unless you change it. Newer accounts never count.
- **Ignored Roles:** left off the leaderboard, without rewards.
- **Rewards:** roles for a number of invites, all kept or only the highest. A reward that is no longer earned is removed, unless you turn that off.
- **Invites**, a tab on the website, has every active invite with its creator, uses and how many who used it are still in the server, and the leaderboard with whom each member invited. Administrators can create and delete invites there, also several at once. One they create counts for them. Other members can only read the leaderboard.
- **Announcements** can name the inviter of a new member, and how many they invited.

The bot needs the **Manage Server** and **View Audit Log** permissions, and **Create Invite** to create invites from the website. Members who joined before the module was installed aren't on the leaderboard. When it can't
be certain which invite was used, the invite is listed as unknown. The server's custom link and invites made by other bots count for nobody.

## Giveaways

<img src="images/modules/giveaways.svg" alt="" width="44">

Members join with a button, and winners are picked at random.

Administrators start a giveaway with `/giveaway start` or on the website, which shows a preview. Everyone has one entry, unless their roles give them more. When the winner is picked, those who left the server or are no longer allowed to join are skipped.

| Command | What It Does |
|---|---|
| `/giveaway start` 🛡️ `<prize> [length] [winners] [description] [image]` | Start a giveaway |
| `/giveaway pick` 🛡️ `<giveaway>` | Pick the winners at random. The **Pick Winner** button does the same |
| `/giveaway end` 🛡️ `<giveaway>` | Close entries |
| `/giveaway cancel` 🛡️ `<giveaway>` | Cancel a giveaway without a winner |
| `/giveaway delete` 🛡️ `<giveaway>` | Delete a giveaway and its entries |

- **End time:** closes entries. An administrator then picks the winners, unless **Pick Winners Automatically** is on.
- **Pick Again:** replaces a winner with someone else. Nobody is picked twice in the same giveaway.
- **Permissions:** Allowed Roles, Ignored Roles, a minimum account age of 7 days unless you change it, and a minimum time in the server.
- **Requirements:** a minimum level, and messages or hours in voice in the last 30 days. They are checked when someone joins, and need [Levels](#levels) or
  [Server Stats](#server-stats).
- **Bonus Entries:** more entries for members with certain roles.
- **Messages:** the announcement, the winners and a private message to each winner can all be changed.
- **Giveaways**, a tab on the website, has every giveaway with its entries and winners, and the same actions as in Discord. Select several to delete them together.

## Polls

<img src="images/modules/polls.svg" alt="" width="44">

Asks members to vote, with one or several choices, anonymous votes and a time limit.

Administrators start a poll with `/poll start` or on the website, which shows a preview. Members vote with a menu under it, and can change or remove their vote until the poll ends.

| Command | What It Does |
|---|---|
| `/poll start` 🛡️ `<question> <choices> [length] [multiple] [anonymous] [hidden] [allowed] [ignored] [description]` | Start a poll |
| `/poll end` 🛡️ `<poll>` | End a poll now |
| `/poll delete` 🛡️ `<poll>` | Delete a poll and its votes |

- **Choices:** 2 to 20, each with an emoji in front if you like.
- **Multiple Choices:** members can select more than one. The percentages are of everyone who voted, so together they can be more than 100%.
- **Anonymous Votes:** neither members nor administrators can see who voted for what. The bot still stores it, so that everyone votes once.
- **Hide Results Until It Ends:** members see the results when the poll ends, and administrators can see them on the website before that.
- **Allowed Roles** and **Ignored Roles** say who can vote.
- **Defaults for New Polls:** what each poll starts with. A poll keeps the options it was started with when the defaults change.
- **Messages:** the announcement and the results can be changed.
- **Polls**, a tab on the website, has every poll with its results. Select several to delete them together.

## Events

<img src="images/modules/events.svg" alt="" width="44">

Plan events that members sign up for, with reminders, waitlists and repeating dates.

Administrators create an event with `/event create` or on the website, which shows a preview. Members answer with the buttons under it: **Going**, **Maybe** or **Can't Go**.

| Command | What It Does |
|---|---|
| `/event create` 🛡️ `<name> <starts> [length] [repeats] [limit] [positions] [location] [description]` | Create an event |
| `/event skip` 🛡️ `<event>` | Cancel the next date of an event that repeats |
| `/event cancel` 🛡️ `<event>` | Cancel an event for good |
| `/event delete` 🛡️ `<event>` | Delete an event and its sign-ups |
| `/event list` | View upcoming events |

- **Time:** typed as `friday 8pm`, `tomorrow 20:00`, `2026-12-31 20:00` or `2h`, in the server's **Time Zone**. Everyone sees it in their own.
- **Repeats:** every day, week, two weeks or month, at the same time of day even when the clocks change. When one is over, the next one is posted with an empty list.
- **Limit:** once it is full, members go on a waitlist and move up when someone leaves.
- **Positions:** what members sign up as, such as `Tank: 2` and `Healer: 2`. The number is the limit for that position.
- **Reminder:** mentions everyone who is going, 15 minutes before the start unless you change it.
- **Changes:** everyone who is going is mentioned when an event moves to another time or is cancelled.
- **List in Discord's Events:** also shows them at the top of the server. This needs **Create Events** and **Manage Events**.
- **Allowed Roles** and **Ignored Roles** say who can sign up.
- **Events**, a tab on the website, has every event with its sign-ups, and is where you edit one. Select several to delete them together.

## Quotes

<img src="images/modules/quotes.svg" alt="" width="44">

Keeps what people said, with a list on the website for every member.

Every quote gets the lowest free number, so new quotes take the place of deleted ones.

| Command | What It Does |
|---|---|
| `/quote view [number]` | Go through the quotes with **Previous** and **Next**, from the first or from a number |
| `/quote random` | Show a random quote |
| `/quote add [message] [source] [date]` | Add one. Sent empty, it opens a form for the quote, its source and the date |
| `/quote edit` 🛡️ `[number]` | Edit a quote. Opens a list if left empty |
| `/quote delete` 🛡️ `[number]` | Delete a quote. Opens a list if left empty |
| **Apps > Quote** on a message | Opens the same form, filled in from that message |

- **Source:** a member, or any other name.
- **Quote Channel:** where new quotes are posted. Without one, they appear where they are added.
- **Quotes**, a tab on the website, has every quote in a table with a search. Every member of the server can read it, and add quotes if they may in Discord. Administrators can edit and delete them there, also several at once.

> [!NOTE]
> That list has every quote, also those that came from a private channel.

## Suggestion Box

<img src="images/modules/suggestions.svg" alt="" width="44">

Members share ideas and vote on them, and your administrators decide.

Members use `/suggest` or the button in the channel. Everyone who sees a suggestion can vote, unless they have an ignored role, and administrators approve or reject it.

- **Discussion Threads** under each suggestion.
- **Anonymous Suggestions:** the member's name isn't posted. Administrators can still see who it was.
- **Suggestion Cooldown** and **Suggestions per Person** against floods.
- **Private messages** on approval and rejection, with the reason and a link.

## Looking for Group

<img src="images/modules/lfg.svg" alt="" width="44">

Members start a party, others join with a button, and everyone is told when it is full.

`/lfg` takes the name of the party and how many it needs, from 2 to 25, counting whoever starts it. The bot posts a picture of
who is in and how many places are left.

- **Join Party** and **Leave Party:** the buttons under the picture. If the leader leaves, whoever joined next leads. When the last one leaves, the party is deleted.
- **Party Ready:** when the last place is taken, everyone in the party is mentioned. You can change the message.
- **Party Channel:** where parties are posted. Without one, they appear where `/lfg` is used.
- **Close After:** a party that hasn't filled up by then is deleted, after 24 hours unless you change it.
- **Allowed Roles** and **Ignored Roles:** who can start and join parties.

## Birthdays

<img src="images/modules/birthdays.svg" alt="" width="44">

Celebrates members' birthdays with a message and a role for the day.

| Command | What It Does |
|---|---|
| `/birthday set <month> <day>` | Set your birthday. Only the month and day, never the year |
| `/birthday remove` | Remove it |
| `/birthday view [member]` | Show your birthday, or another member's |
| `/birthday list` | List the next birthdays |

- **Post Time:** in the server's **Time Zone**, which is picked in its **Settings**. If the bot is off at that hour, it posts later that day.
- **Birthday Roles:** given with the message and taken again after 24 hours. Roles a member already has are left alone.
- **Message:** plain or an embed, with pictures and variables.
- **Once a year:** changing the date doesn't bring a second celebration.
- **February 29** is celebrated on February 28 in other years.
- **Allowed Roles** and **Ignored Roles:** who can add a birthday.

## Starboard

<img src="images/modules/starboard.svg" alt="" width="44">

Posts messages with enough reactions to a dedicated channel.

Each post shows the message, its first picture, the number of reactions, and a button that leads to the original.

- **Reaction** and **Reactions Required:** ⭐ and 3, unless you change them. The bot updates the number as reactions come and go.
- **Count Own Reactions:** off, so members can't push their own messages.
- **Taking a post down:** a post goes when its message is deleted or loses too many reactions. If an administrator deletes a post, it stays gone.
- **Private channels** are left out unless you turn on **Include Private Channels**. A channel counts as private if a role that sees the starboard can't see it.
- **Age-restricted channels** are left out unless the starboard is age-restricted too.
- **Ignored Channels** and **Ignored Roles:** whose messages are never posted. Those of bots never are.

---

# Utilities

## Custom Commands

<img src="images/modules/commands.svg" alt="" width="44">

Slash commands you make yourself, with inputs, buttons, random replies and actions.

Up to 90 slash commands of your own.

- **Reply** in public or only to whoever used it, with an embed, link buttons, or one of several random replies.
- **Inputs:** text, a number, a member, a role, a channel, or a choice from a list.
- **Actions:** give or remove roles, post in a channel, or send a private message.
- **Permissions and Cooldown** for each command.

## Auto Responder

<img src="images/modules/responder.svg" alt="" width="44">

Responds when a message contains certain words, with a message, a reaction or both.

Up to 100 responses, each with its own words.

- **Words:** whole words and phrases, ignoring case. `*` at the end or the start also finds parts of words.
- **Where:** anywhere in the message, at the start, or only when it is the entire message.
- **Response:** plain or as an embed, as a reply or on its own, and a reaction.
- **Limits:** in which channels, and a cooldown for each channel.
- The first response that matches is used. Bots and messages that Auto Mod blocks get none, and nobody but whoever wrote the message can be notified.

## Social Alerts

<img src="images/modules/alerts.svg" alt="" width="44">

Posts when someone goes live on Twitch, Kick or YouTube, uploads a video, or posts on Bluesky or in an RSS feed.

Watches channels and posts in the Discord channel you pick for each. The bot's host adds [the keys](setup.md#keys-for-social-alerts).

- **Twitch and Kick:** when someone goes live.
- **YouTube:** videos, Shorts and live streams, each with a switch.
- **Bluesky:** new posts. Replies and what they share of others are left out.
- **RSS:** blogs, news, patch notes, and anything else with an RSS or Atom feed.
- **Notify:** nobody, roles, online members or everyone.
- **Message:** one for each website, or a **Custom Message** for a single alert.
- **Delete Alert When Stream Ends**, ten minutes later, in case the stream comes back.

## AFK Status

<img src="images/modules/afk.svg" alt="" width="44">

Tells people that someone they mention is away, why, and for how long.

| Command | What It Does |
|---|---|
| `/afk` | Whoever mentions you is told: **Robin is AFK (5 Minutes Ago)** |
| `/afk <reason>` | The same, with your reason: **Robin is AFK: Walking the dog (5 Minutes Ago)** |

- **Coming back:** use `/afk` again, or write a message in that server. `/afk` with a new reason changes the reason.
- **Messages:** both can be changed.
- **Allowed Roles** and **Ignored Roles:** who can use the command.

## Dice Roller

<img src="images/modules/roll.svg" alt="" width="44">

Rolls dice of any kind, and draws them.

| `/roll` with | Rolls |
|---|---|
| Nothing | One die with the **Default Sides** |
| `2d6+3` | Two six-sided dice, plus 3. Dice and numbers can be added or subtracted in any number |
| `1d20+5 adv` | Advantage: two dice, and the higher one counts. `dis` is the opposite |
| `4d6kh3` | Four dice, and the highest three count. `kl` keeps the lowest, `dh` and `dl` drop them |
| `3d6!` | Every die that shows its highest number adds another |
| `8d10>=7` | Counts how many dice reach 7. Also with `>`, `<`, `<=` and `=` |
| `4dF`, `d%` | Fate dice, and a die with 100 sides |
| `6x 4d6kh3` | The same roll six times, up to ten |

Up to 100 dice at once, with 2 to 1,000 sides. **Roll Again** repeats a roll for whoever presses it.

- **Label:** what the roll is for, such as Stealth. It is shown on the picture.
- **Hidden:** only you see the result, until you press **Reveal**.
- **Dice Color**, or else the server's **Default Embed Color**.
- **Allowed Roles** and **Ignored Roles:** who can use the command.

## Single Sign-On

<img src="images/modules/sso.svg" alt="" width="44">

Members log in to your own apps and websites with Discord, and roles decide who gets in. It works with any app that has a login called **OpenID Connect**, **OIDC** or **Generic OAuth**, either built in or as a plugin. Examples are Immich, Nextcloud, Grafana, Proxmox and Jellyfin.

**Connect an app:**

1. Press **Add App**. Enter its name and its **Redirect URLs**, which the app shows on its own login settings page.
2. Select the **Allowed Roles**. Without any, every member of the server can log in.
3. If the app already has accounts, add each of them under **Existing Accounts**, with the member it belongs to.
4. Enter its **Logout URL** if it has one, so that the bot can log members out of it when they lose access.
5. Save. Under **Connection**, press **Create Client Secret**.
6. Enter the **Issuer URL**, **Client ID** and **Client Secret** in the app. Some apps ask for the **Discovery URL** or the other addresses instead, found under **More Addresses**.

| The app receives | If it asks for | |
|---|---|---|
| `sub` | `openid` | The member's Discord ID. It never changes, so let the app recognize people by it where you can choose |
| `preferred_username` | `profile` | The Discord username from their first login. It stays the same after a rename |
| `name`, `picture` | `profile` | Their name and picture in the server |
| `groups` | `groups` | The **Groups** they are in, for apps that give rights by group |
| `email` | `email` | The one under **Existing Accounts**, or else a placeholder. Discord addresses are never requested |

- **An app doesn't get groups?** Add `groups` to its scopes. The bot only sends what an app asks for, and members see what that is.
- **Names are protected.** A username that belongs to another member, to an account under **Existing Accounts**, or that is common for administrators (such as `admin`) gets digits added.
- **Losing access** stops new logins at once. An app with a **Logout URL** (also called back-channel logout) is told within a minute, and logs them out. It has to be reachable at an `https://` address on the internet or on the bot's own domain. In any other app they stay logged in until it asks again, so remove them there too when it matters.
- **Keep a password login for yourself** in every app. Nobody can log in with Discord while the bot is off.
- Only administrators can change this module, not everyone with access to the dashboard.
- The website has to be [online](setup.md#put-the-website-online), and the app has to reach it.
