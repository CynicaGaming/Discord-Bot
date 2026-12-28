import { setTimeout as sleep } from 'node:timers/promises';
import { Client, Events, GatewayIntentBits, MessageFlags, OAuth2Scopes, PermissionFlagsBits } from 'discord.js';
import { modules } from './modules/index.ts';
import { handleSettings, settingsCommand, syncCommands } from './settings.ts';
import { openStore } from './store.ts';

const store = openStore(process.env.DATABASE_PATH ?? 'bot.db');
const client = new Client({
  intents: [GatewayIntentBits.Guilds, ...modules.flatMap((m) => m.intents ?? [])],
  // Nothing pings anyone unless a module asks for it.
  allowedMentions: { parse: [] },
});

client.on(Events.Error, console.error);

client.once(Events.ClientReady, async (ready) => {
  console.log(`Logged in as ${ready.user.tag}, in ${ready.guilds.cache.size} server(s).`);
  console.log(
    `Invite link: ${ready.generateInvite({
      scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
      permissions: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
    })}`,
  );
  await ready.application.commands.set([settingsCommand]).catch(console.error);
  // shortcut: one request per server at startup, skip unchanged servers once there are hundreds.
  for (const guild of ready.guilds.cache.values()) await syncCommands(guild, store).catch(console.error);
});

// Settings outlive a kick, so a server that invites the bot back gets its commands back too.
client.on(Events.GuildCreate, (guild) => void syncCommands(guild, store).catch(console.error));

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (!interaction.inCachedGuild() || (await handleSettings(interaction, store))) return;
    if (!interaction.isChatInputCommand()) return;
    for (const module of modules) {
      const command = module.commands?.find((c) => c.data.name === interaction.commandName);
      if (!command) continue;
      const { enabled, settings } = store.get(interaction.guildId, module);
      if (enabled) await command.run(interaction, settings);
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
        if (state?.enabled) await (run as Function)(state.settings, ...args);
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
    console.error('Check DISCORD_TOKEN in .env, and that Server Members Intent is on in the Developer Portal. Then restart me.');
    // Docker restarts the bot on exit, and Discord resets the token of a bot that logs in 1000 times a day.
    await sleep(5 * 60_000);
  }
  process.exit(1);
}

client.on(Events.ShardError, console.error);
await client.login(process.env.DISCORD_TOKEN).catch(fail);
