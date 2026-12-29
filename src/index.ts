import { existsSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client, Events, Guild, Partials } from 'discord.js';
import { publicUrl as websiteUrl } from './core/address.ts';
import { backUp } from './core/backup.ts';
import { syncCommands } from './core/commands.ts';
import { usableIntents } from './core/intents.ts';
import { handleInteraction } from './core/interactions.ts';
import { log, logFailure, prune } from './core/log.ts';
import { broken, modules } from './core/modules.ts';
import { openStore } from './core/store.ts';
import { isTooLong, redressBot } from './core/profile.ts';
import { createWeb } from './core/web.ts';

const { DISCORD_TOKEN, DISCORD_CLIENT_SECRET } = process.env;
const publicUrl = websiteUrl();
const path = process.env.DATABASE_PATH ?? 'bot.db';
// Before opening it, because that brings an older database up to date.
if (existsSync(path)) {
  const db = new DatabaseSync(path);
  await backUp(db, path).catch(console.error);
  db.close();
}
const store = openStore(path, modules, process.env.DISCORD_CLIENT_SECRET || process.env.DISCORD_TOKEN);
prune(store);
setInterval(() => {
  prune(store);
  void backUp(store.db, path).catch(console.error);
}, 60 * 60_000).unref();
/** Tells start.sh that this version starts, so that it stays. */
const works = () => process.env.WORKS_FILE && writeFileSync(process.env.WORKS_FILE, '');
async function fail(error: unknown): Promise<never> {
  console.error(error);
  if (/invalid token|unauthorized|no token/i.test(String(error))) {
    console.error('Check DISCORD_TOKEN, then restart me.');
    // Docker restarts the bot on exit, and Discord resets the token of a bot that logs in 1000 times a day.
    await sleep(5 * 60_000);
  }
  process.exit(1);
}

if (!DISCORD_TOKEN) await fail('No token.');
const client = new Client({
  intents: await usableIntents(DISCORD_TOKEN!, modules).catch(fail),
  // Without these, Discord's news about members and messages from before the last restart is dropped.
  partials: [Partials.GuildMember, Partials.Message, Partials.Reaction, Partials.User],
  // Nothing pings anyone unless a module asks for it.
  allowedMentions: { parse: [] },
  rest: { rejectOnRateLimit: isTooLong },
});

client.on(Events.Error, console.error);

client.once(Events.ClientReady, async (ready) => {
  console.log(`Logged in as ${ready.user.tag}, in ${ready.guilds.cache.size} server(s).`);
  // Its own banner and bio, for the website. Discord doesn't send them by itself.
  await Promise.all([ready.user.fetch(), ready.application.fetch()]).catch(console.error);
  if (publicUrl && DISCORD_CLIENT_SECRET) {
    const port = Number(process.env.PORT) || 8080;
    try {
      createWeb(ready, store, { publicUrl, clientSecret: DISCORD_CLIENT_SECRET })
        .on('error', console.error)
        .listen(port, () => console.log(`Website for ${publicUrl} is listening on port ${port}.`));
    } catch (error) {
      // The bot itself is fine without its website.
      console.error('Website is off:', error);
    }
  } else {
    console.log('Website is off: set PUBLIC_URL and DISCORD_CLIENT_SECRET to turn it on.');
  }
  // Commands belong to servers. This clears any that an older version registered for all of them.
  await ready.application.commands.set([]).catch(console.error);
  // shortcut: one request per server at startup, skip unchanged servers once there are hundreds.
  for (const guild of ready.guilds.cache.values()) await syncCommands(guild, store).catch(console.error);
  for (const { id } of broken) {
    for (const guild of ready.guilds.cache.values()) log(store, guild, id, { title: "Module Couldn't Start", level: 'fatal', action: 'It is off until the bot is fixed' });
  }

  works();
  for (;;) {
    for (const module of modules) await module.tick?.(ready, store).catch(console.error);
    await sleep(10_000);
  }
});

// Settings outlive a kick, so a server that invites the bot back gets its commands back too.
client.on(Events.GuildCreate, (guild) => {
  void syncCommands(guild, store).catch(console.error);
  void redressBot(store, guild).catch((error) => console.error(`Bringing back how the bot looks in ${guild.id} failed:`, error));
});

// Discord may leave out that an outage is over, or that there never was one. Delayed work would wait forever.
client.on(Events.GuildAvailable, (guild) => void (guild.available = true));

client.on(Events.InteractionCreate, (interaction) => handleInteraction(interaction, modules, store));

/** The server an event is about. Discord mentions it in different places. */
const guildOf = (args: any[]): Guild | undefined =>
  args.map((arg) => (arg instanceof Guild ? arg : (arg?.guild ?? arg?.message?.guild))).find((guild) => guild instanceof Guild);

for (const module of modules) {
  for (const [event, run] of Object.entries(module.events ?? {})) {
    client.on(event, async (...args: any[]) => {
      const guild = guildOf(args);
      if (!guild) return;
      try {
        const state = store.get(guild.id, module);
        if (state.enabled) await (run as Function)({ settings: state.settings, store }, ...args);
      } catch (error) {
        logFailure(store, guild, module.id, error);
      }
    });
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    // Stopped on purpose, maybe before it was done starting.
    works();
    await client.destroy();
    store.close();
    process.exit(0);
  });
}

// One module's mistake must not take the others down with it.
process.on('unhandledRejection', console.error);

client.on(Events.ShardError, console.error);
await client.login(DISCORD_TOKEN).catch(fail);
