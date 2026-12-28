import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  CheckboxBuilder,
  InteractionContextType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Guild,
  type Interaction,
  type ModalSubmitInteraction,
} from 'discord.js';
import type { AnyModule, Field } from './module.ts';
import { modules } from './modules/index.ts';
import type { ModuleState, Store } from './store.ts';

/** Button and form ids look like "settings:<action>:<module id>", so panels keep working after a restart. */
const PREFIX = 'settings';

export const settingsCommand = new SlashCommandBuilder()
  .setName(PREFIX)
  .setDescription('Choose what this bot does in your server')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .toJSON();

/** Gives a server the commands of the modules it has turned on, and no others. */
export const syncCommands = (guild: Guild, store: Store) =>
  guild.commands.set(
    modules.filter((m) => store.get(guild.id, m).enabled).flatMap((m) => (m.commands ?? []).map((c) => c.data)),
  );

export function homeView(guildId: string, store: Store) {
  const states = modules.map((m) => ({ m, on: store.get(guildId, m).enabled }));
  return {
    content: [
      '## Bot settings',
      ...states.map(({ m, on }) => `**${m.name}** (${on ? 'on' : 'off'}): ${m.description}`),
    ].join('\n'),
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        // shortcut: a select menu holds 25 modules, add categories past that.
        new StringSelectMenuBuilder()
          .setCustomId(`${PREFIX}:open`)
          .setPlaceholder('Pick a feature to set up')
          .addOptions(states.map(({ m, on }) => ({ label: m.name, value: m.id, description: on ? 'On' : 'Off' }))),
      ),
    ],
  };
}

function show(field: Field, value: ModuleState['settings'][string]) {
  if (field.type === 'channel') return value ? `<#${value}>` : 'not set';
  if (field.type === 'toggle') return value ? 'yes' : 'no';
  const text = String(value);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

export function moduleView(module: AnyModule, state: ModuleState) {
  const fields = Object.entries<Field>(module.settings);
  const missing = fields.filter(([key]) => state.settings[key] === null).map(([, f]) => f.label);
  const button = (action: string, label: string, style: ButtonStyle) =>
    new ButtonBuilder().setCustomId(`${PREFIX}:${action}:${module.id}`).setLabel(label).setStyle(style);

  return {
    content: [
      `## ${module.name} (${state.enabled ? 'on' : 'off'})`,
      module.description,
      '',
      ...fields.map(([key, f]) => `**${f.label}:** ${show(f, state.settings[key])}`),
      ...(missing.length && !state.enabled ? ['', `Before you turn this on, set: ${missing.join(', ')}.`] : []),
    ].join('\n'),
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        state.enabled
          ? button('off', 'Turn off', ButtonStyle.Danger)
          : button('on', 'Turn on', ButtonStyle.Success).setDisabled(missing.length > 0),
        ...(fields.length ? [button('edit', 'Edit', ButtonStyle.Primary)] : []),
        button('home', 'Back', ButtonStyle.Secondary),
      ),
    ],
  };
}

export function editForm(module: AnyModule, state: ModuleState, channelExists: (id: string) => boolean) {
  return new ModalBuilder()
    .setCustomId(`${PREFIX}:save:${module.id}`)
    .setTitle(module.name)
    .addLabelComponents(
      Object.entries<Field>(module.settings).map(([key, field]) => {
        const value = state.settings[key];
        const label = new LabelBuilder().setLabel(field.label);
        const hint = field.hint ?? (field.type === 'number' ? `${field.min} to ${field.max}` : undefined);
        if (hint) label.setDescription(hint);
        switch (field.type) {
          case 'text':
            return label.setTextInputComponent(
              new TextInputBuilder()
                .setCustomId(key)
                .setStyle(TextInputStyle.Paragraph)
                .setMaxLength(field.maxLength)
                .setValue(String(value)),
            );
          case 'number':
            return label.setTextInputComponent(
              new TextInputBuilder().setCustomId(key).setStyle(TextInputStyle.Short).setValue(String(value)),
            );
          case 'toggle':
            return label.setCheckboxComponent(new CheckboxBuilder().setCustomId(key).setDefault(Boolean(value)));
          case 'channel': {
            const menu = new ChannelSelectMenuBuilder()
              .setCustomId(key)
              .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
            if (typeof value === 'string' && channelExists(value)) menu.setDefaultChannels(value);
            return label.setChannelSelectMenuComponent(menu);
          }
        }
      }),
    );
}

/** Reads a submitted form. Throws a string meant for the user when a value can't be used. */
export function readForm(module: AnyModule, { fields, guild }: ModalSubmitInteraction<'cached'>) {
  const settings: ModuleState['settings'] = {};
  for (const [key, field] of Object.entries<Field>(module.settings)) {
    switch (field.type) {
      case 'text':
        settings[key] = fields.getTextInputValue(key).trim();
        if (!settings[key]) throw `**${field.label}** can't be empty.`;
        break;
      case 'number': {
        const raw = fields.getTextInputValue(key).trim();
        const number = Number(raw);
        if (!raw || !Number.isInteger(number) || number < field.min || number > field.max) {
          throw `**${field.label}** must be a whole number from ${field.min} to ${field.max}.`;
        }
        settings[key] = number;
        break;
      }
      case 'toggle':
        settings[key] = fields.getCheckbox(key);
        break;
      case 'channel': {
        const id = fields.getSelectedChannels(key, true).firstKey()!;
        const me = guild.members.me;
        const allowed = me && guild.channels.cache.get(id)?.permissionsFor(me);
        if (!allowed?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
          throw `I can't post in <#${id}>. Let me view it and send messages there, then try again.`;
        }
        settings[key] = id;
      }
    }
  }
  return settings;
}

/** Handles /settings and its panel. Returns false when the interaction belongs to something else. */
export async function handleSettings(interaction: Interaction<'cached'>, store: Store): Promise<boolean> {
  const isCommand = interaction.isChatInputCommand() && interaction.commandName === PREFIX;
  const isPanel =
    (interaction.isMessageComponent() || interaction.isModalSubmit()) && interaction.customId.startsWith(`${PREFIX}:`);
  if (!isCommand && !isPanel) return false;

  // Checked on every click: someone may lose the permission while their panel is still open.
  if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({
      content: 'You need the Manage Server permission to change bot settings.',
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const { guild } = interaction;
  if (interaction.isChatInputCommand()) {
    await interaction.reply({ ...homeView(guild.id, store), flags: MessageFlags.Ephemeral });
    return true;
  }

  const [, action, idInButton] = interaction.customId.split(':');
  const id = interaction.isStringSelectMenu() ? interaction.values[0] : idInButton;
  const module = modules.find((m) => m.id === id);

  if (interaction.isModalSubmit()) {
    if (!module || !interaction.isFromMessage()) return true;
    let settings;
    try {
      settings = readForm(module, interaction);
    } catch (problem) {
      if (typeof problem !== 'string') throw problem;
      await interaction.reply({ content: `${problem} Nothing was saved.`, flags: MessageFlags.Ephemeral });
      return true;
    }
    const state = { ...store.get(guild.id, module), settings };
    store.save(guild.id, module, state);
    await interaction.update(moduleView(module, state));
    return true;
  }

  // An unknown module means the panel predates its removal: fall back to the current list.
  if (action === 'home' || !module) {
    await interaction.update(homeView(guild.id, store));
    return true;
  }

  const state = store.get(guild.id, module);
  if (action === 'edit') {
    await interaction.showModal(editForm(module, state, (channel) => guild.channels.cache.has(channel)));
  } else if (action === 'on' || action === 'off') {
    // Discord wants an answer within 3 seconds and updating commands can take longer.
    await interaction.deferUpdate();
    state.enabled = action === 'on';
    store.save(guild.id, module, state);
    if (module.commands) await syncCommands(guild, store);
    await interaction.editReply(moduleView(module, state));
  } else {
    await interaction.update(moduleView(module, state));
  }
  return true;
}
