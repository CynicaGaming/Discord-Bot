import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
} from 'discord.js';
import { modules } from './modules/index.ts';
import type { Store } from './store.ts';

export const settingsCommand = new SlashCommandBuilder()
  .setName('settings')
  .setDescription('Customize this bot for your server')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .toJSON();

/** Gives a server the commands of the modules it has turned on, and no others. */
export const syncCommands = (guild: Guild, store: Store) =>
  guild.commands.set(
    modules.filter((m) => store.get(guild.id, m).enabled).flatMap((m) => (m.commands ?? []).map((c) => c.data)),
  );

export function openSettings(interaction: ChatInputCommandInteraction<'cached'>, publicUrl: string | undefined) {
  if (!publicUrl) {
    return interaction.reply({
      content: "The settings website isn't set up yet. Whoever hosts this bot needs to set PUBLIC_URL and DISCORD_CLIENT_SECRET.",
      flags: MessageFlags.Ephemeral,
    });
  }
  const button = new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setLabel('Open Settings')
    .setURL(`${publicUrl}/#${interaction.guildId}`);
  return interaction.reply({
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
    flags: MessageFlags.Ephemeral,
  });
}
