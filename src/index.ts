import { setTimeout as sleep } from 'node:timers/promises';
import { Client, Events, GatewayIntentBits, MessageFlags, Partials } from 'discord.js';
import { openSettings, settingsCommand, syncCommands } from './core/commands.ts';
import { modules } from './core/modules.ts';
import { openStore } from './core/store.ts';
import { createWeb } from './core/web.ts';

const { DISCORD_TOKEN, DISCORD_CLIENT_SECRET } = process.env;
const publicUrl = process.env.PUBLIC_URL?.replace(/\/+$/, '');
const store = openStore(process.env.DATABASE_PATH ?? 'bot.db', modules);
const client = new Client({
  intents: [GatewayIntentBits.Guilds, ...modules.flatMap((m) => m.intents ?? [])],
  // Without this, Discord's news about members who joined before the last restart is dropped.
  partials: [Partials.GuildMember],
  // Nothing pings anyone unless a module asks for it.
  allowedMentions: { parse: [] },
});

client.on(Events.Error, console.error);

client.once(Events.ClientReady, async (ready) => {
  console.log(`Logged in as ${ready.user.tag}, in ${ready.guilds.cache.size} server(s).`);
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
  await ready.application.commands.set([settingsCommand]).catch(console.error);
  // shortcut: one request per server at startup, skip unchanged servers once there are hundreds.
  for (const guild of ready.guilds.cache.values()) await syncCommands(guild, store).catch(console.error);

  for (;;) {
    for (const module of modules) await module.tick?.(ready, store).catch(console.error);
    await sleep(10_000);
  }
});

// Settings outlive a kick, so a server that invites the bot back gets its commands back too.
client.on(Events.GuildCreate, (guild) => void syncCommands(guild, store).catch(console.error));

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (!interaction.isChatInputCommand() || !interaction.inCachedGuild()) return;
    if (interaction.commandName === settingsCommand.name) return void (await openSettings(interaction, publicUrl));
    for (const module of modules) {
      const command = module.commands?.find((c) => c.data.name === interaction.commandName);
      if (!command) continue;
      const { enabled, settings } = store.get(interaction.guildId, module);
      if (enabled) await command.run(interaction, { settings, store });
      else await interaction.reply({ content: 'That is turned off in this server.', flags: MessageFlags.Ephemeral });
      return;
    }
  } catch (error) {
    console.error(error);
    if (!interaction.isRepliable()) return;
    const message = { content: 'Something went wrong. Please try again.', flags: MessageFlags.Ephemeral } as const;
    await (interaction.replied || interaction.deferred ? interaction.followUp(message) : interaction.reply(message)).catch(
      console.error,
    );
  }
});

for (const module of modules) {
  for (const [event, run] of Object.entries(module.events ?? {})) {
    client.on(event, async (...args: any[]) => {
      try {
        const guildId = args[0].guild?.id;
        const state = guildId && store.get(guildId, module);
        if (state?.enabled) await (run as Function)({ settings: state.settings, store }, ...args);
      } catch (error) {
        console.error(`${module.id} failed on ${event}:`, error);
      }
    });
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    await client.destroy();
    store.close();
    process.exit(0);
  });
}

async function fail(error: unknown): Promise<never> {
  console.error(error);
  if (/invalid token|disallowed intents/i.test(String(error))) {
    console.error('Check DISCORD_TOKEN, and that Server Members Intent is on in the Developer Portal. Then restart me.');
    // Docker restarts the bot on exit, and Discord resets the token of a bot that logs in 1000 times a day.
    await sleep(5 * 60_000);
  }
  process.exit(1);
}

client.on(Events.ShardError, console.error);
await client.login(DISCORD_TOKEN).catch(fail);
