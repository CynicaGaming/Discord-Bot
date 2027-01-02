# Development

How the bot is built, and how to add to it.

- [Run It on Your Computer](#run-it-on-your-computer)
- [Ground Rules](#ground-rules)
- [Where Things Are](#where-things-are)
- [Add, Change or Remove a Module](#add-change-or-remove-a-module)
- [How It Reaches the Bot](#how-it-reaches-the-bot)
- [Change the Name](#change-the-name)
- [Licenses](#licenses)

## Run It on Your Computer

You need Node 24.

```sh
npm install
cp .env.example .env   # then fill it in
npm run dev            # runs the bot, and restarts it when a file changes
npm run check          # types and tests
```

Use a second bot for development, so it doesn't answer alongside the live one. There is no build step: Node runs the TypeScript as
it is, and the website is plain JavaScript.

## Ground Rules

- Slash commands, and entries in the menu of a message where a command can't know which one is meant.
- Match or beat what other bots charge for.
- Permissions and exclusions (ignored roles and channels) go in a tab called General, the first one with settings. Another tab is only for a list, for the design of a message, or for a feature with many settings of its own. Anything small goes in General.
- Allowed Roles and Ignored Roles are checked with `isAllowed` in `src/core/roles.ts`, and every role is passed through `givable` right before the bot gives it out.
- Administrator Roles are set once, in the dashboard's settings. Modules ask `src/core/staff.ts` and have no such setting of their own.
- What the container's log shows goes through `src/core/output.ts`, never `console`: one line per event, with names instead of ids.
- What a module does goes through `src/core/log.ts`: it lands on the Logs page, and in the server's one log channel, which is picked in the dashboard's settings. Modules have no log channel of their own. What people wrote is stored encrypted. Each server decides how long its logs are kept.
- Dates go to Discord as timestamps, so everyone sees their own time. Where that can't be, `src/core/zone.ts` has the server's time zone.
- Nothing is tied to one server. Every choice is a setting, saved per server.
- Every module stands alone in its own folder. It may use `src/core`, never another module. A test checks this.
- The same thing has the same name everywhere. Names are in Title Case, with small words such as
  "a", "or" and "to" in lowercase unless they come first or last: **Approve or Reject**, but **Turn On**. Also, help texts are only for names that can't speak for themselves.
- Every text is professional, descriptive and concise, and never explains the obvious. A command starts with a verb: **View ticket statistics**. An option is a short phrase, with what happens when it is empty: **Quote number (random if empty)**.
- A module's commands are listed on its page by themselves, in a tab called Commands that comes last. Its own page and its statistics come first, before the settings. Its description doesn't name them. `SHIELD` starts the description of a command or option that isn't for every member. An option whose name says it all is described by just that word, and words like optional, only or staff stay out.
- A single line that ends up in Discord says which emojis it takes: `emoji: 'any'`, or `'standard'` where Discord shows a server's own as code.
- A command that does the same as a button isn't needed.
- Errors are a `FormError(message, title)`, shown as a private embed. The title says what happened, the message what to do about it, and it makes sense without the title, since the website shows it alone. `denied('roll dice')` is for missing roles.
- Private confirmations are `success(title, text)`, a green embed. It also clears the question and buttons it replaces.
- Whatever else the bot says by itself is a `notice(store, guildId, text, { title, from })`, in the server's **Default Embed Color**. Mentions in an embed notify nobody, so whoever has to be notified also goes into `content`.
- The bot's replies share their wording: "Your roles don't let you …", "… was deleted", "Contact an administrator", "Select …". The bot calls itself "the bot", not "I".
- A switch that replaces the usual with something else is called **Custom**, such as **Custom Message** or **Custom Colors**.

## Where Things Are

| Folder | What's in It |
|---|---|
| `src/modules/<id>/` | One module, with its code, its tests and any tables of its own. `index.ts` describes it: settings, events, commands, permissions |
| `src/core/` | What every module shares: storage, the website's server, logs, staff, checks on settings and roles |
| `web/` | The website. It draws each module's form from its `settings` |
| `test/` | Tests of what is shared, and a stand-in for Discord in `fake.ts` |

| File in `web/` | What's in It |
|---|---|
| `app.js` | Which page is shown, the menu, saving |
| `pages.js`, `start.js`, `logs.js` | The pages: a server's, those before one is open, and the logs |
| `tickets.js`, `invites.js`, `giveaways.js`, `polls.js`, `events.js`, `levels.js`, `quotes.js`, `appeals.js` | The Tickets, Invites, Giveaways, Polls, Events, Leaderboard, Quotes and Appeals pages |
| `sso.js` | The page where a member logs in to another app, and what administrators enter there |
| `sheetform.js` | A form in a side sheet: what is wrong next to its field, and a question before unsaved work is thrown away |
| `picking.js` | The checkboxes in front of a list, and deleting what is selected |
| `chart.js` | The chart on the overview, and a module's `report` |
| `form.js`, `editor.js`, `curve.js`, `card.js`, `color.js` | The controls for settings |
| `emoji.js` | The emoji button and its window |
| `ui.js`, `tip.js`, `sort.js`, `virtual.js` | Menus, dialogs, hints, sorting by dragging, long lists |
| `motion.js`, `hero.js` | Animations, the scene on the front page |
| `icons.js`, `theme.js`, `style.css` | Icons, colors and the design |

## Add, Change or Remove a Module

To add one, copy a folder, rename it, and set `id` to the folder's name. To remove one, delete its folder. There is no list to
update: the website, commands, invite link and permissions follow by themselves. If a module can't load, the bot runs without it
and says so in the log.

[`src/core/module.ts`](../src/core/module.ts) lists everything a module can do. The parts that are easy to miss:

| Part | What It's For |
|---|---|
| `look` | A color, a symbol, and something for the front page to show |
| `stays` | What it posts stays in a channel, so it is saved again when the server's default embed color changes |
| `messageMenu` | Entries under **Apps** in the menu of a message |
| `personal` | Something people set for themselves, such as their rank card. It has nothing to do with any server |
| `page` | A page of its own, such as Tickets. It decides who may open it and what they see. `OWN` in `web/pages.js` lists what draws it |
| `visitor` | A page for anyone who is logged in, even without being a member, such as a ban appeal |
| `open` | Addresses under `/<path>/<server>/` for other programs, without a login. What it answers has to check who is asking |
| `adminOnly` | Hidden from people who can open the dashboard without being administrators |
| `report` | Numbers and charts in a tab of the module's page. The website draws them without knowing what they are about |
| `upgrade` | Changes settings that an older version saved |

On the website, its filled icon is in `MODULE_ICONS` in `web/icons.js`, and `GROUPS` in `web/data.js` says which group of the
library it is in. Without those it shows the symbol from its `look`, under **More**.

Then add it to the [README](../README.md) and to [Modules](modules.md).

## How It Reaches the Bot

A push to `main` runs the checks. A new image is only published when `Dockerfile` or `start.sh` changes, and once a month: the bot installs `main` at
its next start, and only keeps it if the tests pass there too. Those tests also run on other people's machines, so they must not
depend on a time zone.

## Change the Name

Edit `src/brand.ts`, and the name in `web/index.html`. The standard colors are `--accent` and `--ground` in `web/style.css`, and
again as the defaults in `src/core/dashboard.ts`. The bot's name and picture inside Discord are set in the Developer Portal. The
banner and pictures in `docs/images` show the name too.

## Licenses

The bot itself is under [All Rights Reserved](../LICENSE). Parts made by others keep their own licenses.

The website uses Mona Sans, three.js for the scene on the front page, symbols from Lucide, and Discord's emoji. Its filled icons
are its own. The image cards use Bricolage Grotesque. Each license is in the file next to it that ends in `-LICENSE.txt`.

## Design

What the website looks like is decided once, at the top of `style.css`, and used everywhere:

- **Text:** the sizes `--t-tiny` to `--t-huge` and the weights `--w-medium` to `--w-title`. A test refuses any other.
- **Corners:** `--r-card` for what lies on the page, `--r-control` for what can be pressed or filled in, `--r-small` inside of that.
- **Distances:** 4, 8, 12, 16, 24 or 32 pixels. Cards and tables have 24 at the sides.
- **Color:** `--accent` is the color of the open module. Green means open or approved, red means rejected or deleting, gray means over.

The same thing looks the same on every page:

| What | How |
|---|---|
| Top of a page | Icon, title and one line of description |
| A list | How many there are on the left, its buttons on the right, then the list |
| Nothing in a list | The icon of the module and "No events yet", without a period |
| Creating something | The one button in the module's color. Everything else is gray, and deleting is red |
| A number with a unit | One control, with the unit inside. A choice of units is `partOf` the number |
| A form in a sheet | `formSheet`. An error starts with the name of its field, which puts it there |

The previews of Discord are the exception. They copy Discord.
