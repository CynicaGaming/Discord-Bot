import { MessageFlags, type Interaction, type RepliableInteraction } from 'discord.js';
import { FormError } from './form.ts';
import type { AnyModule } from './module.ts';
import { fail } from './output.ts';
import type { Store } from './store.ts';

const quietly = async (interaction: RepliableInteraction, content: string) => {
  const message = { content, flags: MessageFlags.Ephemeral } as const;
  // ephemeral is only set for a private "thinking" reply. Otherwise editing would overwrite the message with the button.
  if (interaction.deferred && !interaction.replied && interaction.ephemeral) await interaction.editReply({ content });
  else if (interaction.deferred || interaction.replied) await interaction.followUp(message);
  else await interaction.reply(message);
};

const OFF = 'This feature is turned off in this server.';

/** Sends a command, button, menu or form to the feature it belongs to. */
export async function handleInteraction(interaction: Interaction, modules: AnyModule[], store: Store) {
  try {
    if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
      const [, id, guildId, rest] = /^([a-z]+)(?:@(\d+))?:(.+)$/.exec(interaction.customId) ?? [];
      const module = modules.find((m) => m.id === id);
      const guild = interaction.guild ?? interaction.client.guilds.cache.get(guildId);
      if (!module?.component || !guild) return void (await quietly(interaction, 'This is no longer available.'));
      const { enabled, settings } = store.get(guild.id, module);
      if (!enabled) return void (await quietly(interaction, OFF));
      await module.component(interaction, { settings, store, guild }, ...rest.split(':'));
      return;
    }
    if (!interaction.inCachedGuild()) return;
    if (!(interaction.isChatInputCommand() || interaction.isAutocomplete())) {
      if (!interaction.isMessageContextMenuCommand()) return;
      for (const module of modules) {
        const entry = module.messageMenu?.find(({ name }) => name === interaction.commandName);
        if (!entry) continue;
        const { enabled, settings } = store.get(interaction.guildId, module);
        return void (await (enabled ? entry.run(interaction, { settings, store }) : quietly(interaction, OFF)));
      }
      return;
    }
    let isOff = false;
    for (const module of modules) {
      const command = module.commands?.find((c) => c.data.name === interaction.commandName);
      if (!command) continue;
      const { enabled, settings } = store.get(interaction.guildId, module);
      // While it's off, the server may have a command of its own with this name.
      isOff = !enabled;
      if (isOff) break;
      if (interaction.isAutocomplete()) await command.autocomplete?.(interaction, { settings, store });
      else await command.run(interaction, { settings, store });
      return;
    }
    if (!interaction.isChatInputCommand()) return;
    for (const module of modules) {
      const { enabled, settings } = store.get(interaction.guildId, module);
      if (!enabled || !module.custom?.commands(settings).some((c) => c.name === interaction.commandName)) continue;
      await module.custom.run(interaction, { settings, store });
      return;
    }
    await quietly(interaction, isOff ? OFF : 'This command is no longer available.');
  } catch (error) {
    // A FormError is an answer for the person, such as "You can't do that". Anything else is a fault.
    const expected = error instanceof FormError;
    if (!expected) fail('Commands', `Something went wrong in ${interaction.guild?.name}`, error);
    if (!interaction.isRepliable()) return;
    await quietly(interaction, expected ? error.message : 'Something went wrong. Try again.').catch((error) => fail('Commands', "Couldn't answer a member", error));
  }
}
