import { EmbedBuilder, MessageFlags, type ActionRowBuilder, type Interaction, type RepliableInteraction } from 'discord.js';
import { FormError } from './form.ts';
import type { AnyModule } from './module.ts';
import { fail } from './output.ts';
import type { Store } from './store.ts';

export const ERROR = 0xe5484d;
export const SUCCESS = 0x46a758;
const answer = (color: number) => (title: string, text?: string, components: ActionRowBuilder<any>[] = []) => ({ content: '', embeds: [new EmbedBuilder().setColor(color).setTitle(title).setDescription(text || null)], components });
/** A private confirmation. It also takes the place of a question and its buttons. */
export const success = answer(SUCCESS);
/** An error that doesn't end what is going on. To end it, throw a FormError. */
export const failure = answer(ERROR);
const quietly = async (interaction: RepliableInteraction, { title, message: text }: Pick<FormError, 'title' | 'message'>) => {
  const { embeds } = failure(title, text);
  const message = { embeds, flags: MessageFlags.Ephemeral } as const;
  // ephemeral is only set for a private "thinking" reply. Otherwise editing would overwrite the message with the button.
  if (interaction.deferred && !interaction.replied && interaction.ephemeral) await interaction.editReply({ embeds });
  else if (interaction.deferred || interaction.replied) await interaction.followUp(message);
  else await interaction.reply(message);
};

const off = ({ name }: AnyModule) => new FormError(`${name} isn't installed in this server.`, 'Not Installed');
const GONE = 'No Longer Available';

/** Sends a command, button, menu or form to the feature it belongs to. */
export async function handleInteraction(interaction: Interaction, modules: AnyModule[], store: Store) {
  try {
    if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
      const [, id, guildId, rest] = /^([a-z]+)(?:@(\d+))?:(.+)$/.exec(interaction.customId) ?? [];
      const module = modules.find((m) => m.id === id);
      const guild = interaction.guild ?? interaction.client.guilds.cache.get(guildId);
      if (!module?.component || !guild) return void (await quietly(interaction, new FormError('This message is out of date, and its buttons no longer work.', GONE)));
      const { enabled, settings } = store.get(guild.id, module);
      if (!enabled) return void (await quietly(interaction, off(module)));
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
        return void (await (enabled ? entry.run(interaction, { settings, store }) : quietly(interaction, off(module))));
      }
      return;
    }
    let isOff: AnyModule | undefined;
    for (const module of modules) {
      const command = module.commands?.find((c) => c.data.name === interaction.commandName);
      if (!command) continue;
      const { enabled, settings } = store.get(interaction.guildId, module);
      // While it's off, the server may have a command of its own with this name.
      if (!enabled) isOff = module;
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
    await quietly(interaction, isOff ? off(isOff) : new FormError('This command was removed. Restart Discord to update the list.', GONE));
  } catch (error) {
    // A FormError is an answer for the person, such as "You can't do that". Anything else is a fault.
    const expected = error instanceof FormError;
    if (!expected) fail('Commands', `Something went wrong in ${interaction.guild?.name}`, error);
    if (!interaction.isRepliable()) return;
    await quietly(interaction, expected ? error : new FormError('The bot ran into a problem. Try again in a moment, and contact an administrator if it keeps happening.', 'Something Went Wrong')).catch((error) => fail('Commands', "Couldn't answer a member", error));
  }
}
