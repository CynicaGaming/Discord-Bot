# Website

A tour of the bot's website. The servers and people in the pictures are made up.

![The front page, with the bot and an icon for every module](images/start.webp)

- [For Administrators](#for-administrators)
- [For Every Member](#for-every-member)
- [Phones and Tablets](#phones-and-tablets)
- [The Same on Every Page](#the-same-on-every-page)

## For Administrators

### Your Servers

The server you opened last comes first, with its members, its modules, and anything that needs attention. After it
come your other servers with the bot, then those without it.

![The list of servers](images/servers.webp)

### Overview

Two weeks of activity, what happened last, and a switch for every module.

![The overview of a server](images/overview.webp)

### Module Library

The + next to **Modules** opens it. Installing a module puts it in the menu, and uninstalling it keeps its settings. If a module needs
something first, such as a channel, it opens there instead of failing.

![The module library](images/library.webp)

### Commands

A module that adds commands has a **Commands** tab, which comes last. It lists each one with what it does, straight from what the
bot tells Discord, and in the notation of command-line manuals: `<required>`, `[optional]`, and a shield for administrators only. In
Moderation, the shield stands for moderators: its **Allowed Roles**, and members with the matching Discord permission.

### Messages With a Live Preview

The editor has formatting and a list of every variable with what it stands for. The preview can show a
computer or a phone, in Discord's dark or light look. Drag the bar next to it to make it wider.

![Editing the message for new members](images/editor.webp)

### XP Curve

Pick **Linear** or **Exponential**, or **Custom** to draw your own by dragging points. It says what a level takes in XP, messages
and time.

![The editor for the XP curve](images/xp-curve.webp)

### Logs

Everything the bot did, and every change on the website. Filter by level, module, member and time, and sort by any column. Drag
columns to resize them, or hide them.

![The logs](images/logs.webp)

### Settings

| Setting | What It Does |
|---|---|
| **Time Zone** | For dates that people type, birthdays, events, statistics, and ticket transcripts. Discord shows all others in each reader's own time zone |
| **Roles** and **Members** | Who can use this website besides those with Discord's Administrator permission. They can change every module, but not this page |
| **Administrator Roles** | Who answers tickets, decides on suggestions and looks after quotes in Discord. This doesn't let them use the website |
| **Keep Logs For** | 30 days, unless you pick something else |
| **Log Channel** | Where the bot also posts its logs. That includes deleted messages, so pick one that only administrators can see |
| **Default Embed Color** | For every embed without a color of its own. Messages that stay in a channel, such as ticket panels, change with it |
| **Custom Colors** | How the website looks for everyone who manages the server |

### Emoji

Click into a text field, and a button with a face appears in the corner. It opens a window with Discord's emoji, which stays open and types
wherever the cursor is. <kbd>Ctrl</kbd> <kbd>.</kbd> opens it too, and so does the face above a message. The server's own emoji are only
offered where Discord can show them: in messages and titles, but not in names, buttons and footers.

### Customize Bot

The bot's banner, avatar, name and bio in this server, on a page that looks like its profile. Click a picture to change it, or drop or paste
one on it. What you leave empty stays as it is by default. Only administrators can change them. The bot's status is the same everywhere,
because Discord has only one for each bot.

![Customizing the bot](images/customize-bot.webp)

## Tickets

The **Tickets** tab of **Ticketing** lists every ticket of the server, with a search and filters. A ticket shows its
details, form answers, rating and conversation.

![Every ticket of a server](images/tickets.webp)

- **Access:** administrators see every ticket. Members with a role that handles a ticket type see the tickets of that type, and find
  the page under **Your Servers**. Dashboard access alone isn't enough.
- **Open tickets** show their conversation as it happens. **Reply** answers from the website: Discord shows your name and picture, next
  to an APP tag. This needs the **Manage Webhooks** permission. Files can be attached, dropped on it or pasted: up to 10, of 20 MB each, or more in
  a server boosted to level 2. Replies count like those in Discord, and can't be edited from your account.
- **Keys:** <kbd>Enter</kbd> sends, <kbd>Shift</kbd> <kbd>Enter</kbd> starts a new line. On phones and tablets, use the **Send** button.
- **Notes:** switch from **Reply** to **Note** to write something only for those who handle the ticket. Notes are in the same private thread
  in Discord as those of `/ticket note`, under your name and picture, and are saved with the conversation. They are never in transcripts or exports.
- **Details:** click the channel's name, the type or the priority to change it, and add or remove members.
- **Buttons:** claim a ticket or reassign it, close and reopen it, delete its channel, or approve and reject an application, as in Discord. This works as long as the
  ticket's channel exists.
- **What is saved:** form answers when a ticket opens, and the conversation and its files when it closes. Pictures are shown, and
  everything else can be downloaded.
- **Files** of any size are saved, as long as 1 GB of the disk stays free. They are encrypted, in `/data/files`, and not part of the
  bot's [backups](setup.md#backups). **Save Files** turns this off.
- **How long:** a year after closing, or as set under **Ticketing > General > Ticket History**, where saving can also be turned off.
  Details such as type, times and rating stay.
- **Names:** people are listed by username, which rarely changes, and can be found by it after they left. The number of a ticket is the one
  in its channel's name.
- **Encryption:** answers and conversations are encrypted with the client secret. A new secret can't open the old ones, so export them
  before you reset it. The search covers details only, not conversations.

**Download Transcript** in a closed ticket saves its form answers and conversation as a text file, for everyone who can open the ticket.

**Export** is for administrators, and is written to the log. CSV and SQL contain the tickets that match the filters.

| Format | For |
|---|---|
| CSV | Power BI, Excel and other tools. Tickets, form answers and messages are separate files, joined by ticket number |
| Google Sheets | A formula that keeps a sheet up to date, about once an hour. It always covers every ticket |
| SQL | A script that creates and fills three tables in PostgreSQL, SQLite, MySQL, MariaDB or SQL Server, with the ticket number as the key |

> [!WARNING]
> Anyone who has the Google Sheets link can read its data without logging in. It leaves out names, reasons, answers and messages
> unless you include them. **New Link** and **Turn Off** end the old link at once.

## For Every Member

Anyone can log in. Nobody needs to manage a server for these.

### Account Settings

- **General:** **Size**, from 80% to 125%, and **Animations**. They are kept in your browser, so each device has its own.
- **Rank Card:** members design their own card, with a choice of style, colors and a background image. It is the same in every
  server. The button under `/rank` leads here, and a server can still turn background images off under **Levels**.

![Picking a style for a rank card](images/rank-card.webp)

### Leaderboards

The levels of a server, and who invited the most members. They are there for each server you are in that has **Levels** or **Invite Tracker** installed.

### Quotes

Every quote of a server, with a search. Whoever may add quotes in Discord can do it here too, and administrators can edit and delete them. It is also a tab of **Quotes**. It is there for each server you are in that has **Quotes** installed.

![The quotes of a server](images/quotes.webp)

## Phones and Tablets

Phones have their menu at the bottom, and dialogs that slide up and can be swiped away.

![The overview, the modules and Levels on a phone](images/phone.webp)

## The Same on Every Page

- **Light and dark** follow the device, or the choice in the menu.
- **Search** with <kbd>Ctrl</kbd> <kbd>K</kbd> finds every page and setting.
- **Undo** is offered after installing or uninstalling a module.
- **Lists** can be sorted by dragging. A right-click opens their menu.
- **Animations** are also off when the device asks for less motion.

![Activity Logs in light mode](images/light.webp)
