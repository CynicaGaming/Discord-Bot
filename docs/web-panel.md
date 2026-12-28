# The new web panel

What changed on the bot's website, and the few things in the bot that changed with it. The servers in the screenshots are made up.

![The front page, with the bot and an icon for every module](images/start.webp)

- [At a glance](#at-a-glance)
- [The pages](#the-pages)
- [Phones and tablets](#phones-and-tablets)
- [What works the same everywhere](#what-works-the-same-everywhere)
- [What changed in the bot](#what-changed-in-the-bot)
- [Updating a bot that is already running](#updating-a-bot-that-is-already-running)
- [Where things are in the code](#where-things-are-in-the-code)

## At a glance

- Every page has a new design, in dark and light, with filled icons made for each module.
- Phones, tablets and computers each get a layout of their own.
- The menu only shows modules that are on. The others wait in a library.
- Messages, embeds and image cards are previewed while you type.
- Rank cards come in five styles, and the XP curve can be drawn by hand.
- Every setting has a short description.
- There is still no build step and nothing is loaded from other websites.

## The pages

### Your servers

The server you used last comes first, with its members, the modules that are on, anything that needs attention, and the last change.
Search, filter and sort the rest. Your rank card is one click away, as it belongs to you and not to a server.

![The list of servers](images/servers.webp)

### Overview

Two weeks of activity, what happened last, and a switch for every module.

![The overview of a server](images/overview.webp)

### Module library

The + next to **Modules** opens it. Adding a module puts it in the menu, and removing it keeps its settings. If a module needs
something first, such as a channel, it opens there instead of failing.

![The module library](images/library.webp)

### Settings with a live preview

The editor has formatting, Discord's emoji, and a list of every variable with what it stands for. Variables and commands are
highlighted. The preview can show someone with a long name or someone new, on a computer or a phone, in Discord's dark or light look.
Drag the bar next to it to make it wider.

![Editing the message for new members](images/editor.webp)

### Rank card

Members design their own card, with a choice of style, colors and a background image. It is the same in every server. The button
under `/rank` leads here, and a server can still turn background images off under **Levels**.

![Picking a style for a rank card](images/rank-card.webp)

### XP curve

Pick **Linear** or **Exponential**, or **Custom** to draw your own by dragging points. It says what a level takes in XP, messages and time. There is no highest level.

![The editor for the XP curve](images/xp-curve.webp)

### Logs

Filter by several levels, modules and members at once, pick a time, and sort by any column. Drag columns to resize them, or hide them.
Your sizes are remembered. Only the rows on screen are drawn, so long logs scroll smoothly.

![The logs](images/logs.webp)

## Phones and tablets

Phones have their menu at the bottom, and dialogs that slide up and can be swiped away.

![The overview, the modules and Levels on a phone](images/phone.webp)

## What works the same everywhere

- **Light and dark** follow the device, or the choice in the menu.
- **Size**, under **Settings**, **Only For You**: 80% to 125%. **Automatic** is a bit smaller in small windows.
- **Animations** can be turned off in the same place. They are also off when the device asks for less motion.
- **Search** with <kbd>Ctrl</kbd> <kbd>K</kbd> finds every page and setting.
- **Menus and dialogs** stay on the screen, scroll when they are long, and close when you go to another page.
- **Lists** can be sorted by dragging. A right-click opens their menu.
- **Undo** is offered after turning a module on or off.

![Activity Logs in light mode](images/light.webp)

## What changed in the bot

- **Levels:** five card styles (Tide, Aurora, Orbit, Bold and Classic), and the `curve` setting for the XP curve.
- **Logs:** filters for several levels, modules and members, a total, counts for each day, and an index that keeps them quick.
- **Servers:** the list knows members, who is online, your role and the last change.
- **Previews:** a module can be asked for an example with a long name or a new member.
- **Settings:** a `help` text on every setting.

What was added to `main` in the meantime is included and has its place in the new design: the rank card for each member, the switch
for background images, a switch for each event in Activity Logs, and the new name Ticketing.

## Updating a bot that is already running

Nothing has to be done. Settings that were saved before are kept.

- Rank cards that someone already designed keep the **Classic** look. Everyone else gets **Tide**.
- An index is added to the logs at the first start. The daily backup is made before that.
- `Dockerfile` and `start.sh` are unchanged, so no new image is needed.

## Where things are in the code

| File in `web/` | What's in it |
|---|---|
| `app.js` | Which page is shown, the menu, saving |
| `pages.js`, `start.js`, `logs.js` | The pages: a server's, those before one is open, and the logs |
| `form.js`, `editor.js`, `curve.js`, `card.js`, `color.js` | The controls for settings |
| `ui.js`, `tip.js`, `sort.js`, `virtual.js` | Menus, dialogs, hints, sorting by dragging, long lists |
| `motion.js`, `backdrop.js`, `hero.js` | Animations, the background, the scene on the front page |
| `icons.js`, `theme.js`, `style.css` | Icons, colors and the design |
