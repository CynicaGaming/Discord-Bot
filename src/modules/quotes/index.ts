import { SlashCommandBuilder } from 'discord.js';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { addFilledIn, addMessage, addTyped, build, drop, edit, edited, LONGEST, LONGEST_NAME, read } from './actions.ts';
import { quotes, tables } from './data.ts';
import { settings, upgrade } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks'] as const;

export default defineModule({
  id: 'quotes',
  name: 'Quotes',
  description: 'Keeps what people said. Adds /quote and /quotes, and a list on this website for every member.',
  look: {
    hue: 245,
    icon: [
      'M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z',
      'M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z',
    ],
    sample: { embed: { description: '"I only meant to stay for one game."\n— **Robin**', color: 0xf2b84b, footer: { text: 'Quote 12 | Quoted by: Alex' } } },
  },
  permissions: [...NEEDED],
  tables,
  settings,
  upgrade,
  // Without a channel there is nowhere to send one.
  noTest: true,

  // Two commands, because one with subcommands can't be used by itself.
  commands: [
    {
      data: new SlashCommandBuilder()
        .setName('quote')
        .setDescription('Show a quote')
        .addIntegerOption((o) => o.setName('number').setDescription('Which one. Leave it out for a random quote').setMinValue(1))
        .toJSON(),
      run: (interaction, desk) => read(desk, interaction),
    },
    {
      data: new SlashCommandBuilder()
        .setName('quotes')
        .setDescription('Add, edit and delete quotes')
        .addSubcommand((s) =>
          s.setName('add').setDescription('Add something a person said. Send it empty to get a form')
            .addStringOption((o) => o.setName('message').setDescription('What they said').setMaxLength(LONGEST))
            .addUserOption((o) => o.setName('source').setDescription('Who said it'))
            .addStringOption((o) => o.setName('name').setDescription("Who said it, if they aren't in this server").setMaxLength(LONGEST_NAME))
            .addStringOption((o) => o.setName('date').setDescription('When they said it, such as 2026-12-28. Leave it out for now').setMaxLength(40)),
        )
        .addSubcommand((s) => s.setName('edit').setDescription('Change a quote (staff only)').addIntegerOption((o) => o.setName('number').setDescription('Which one').setRequired(true).setMinValue(1)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a quote (staff only)').addIntegerOption((o) => o.setName('number').setDescription('Which one').setRequired(true).setMinValue(1)))
        .toJSON(),
      run: async (interaction, desk) => ({ add: addTyped, edit, delete: drop })[interaction.options.getSubcommand() as 'add' | 'edit' | 'delete'](desk, interaction),
    },
  ],
  messageMenu: [{ name: 'Quote', run: async (interaction, desk) => addMessage(desk, interaction) }],
  async component(interaction, desk, action, id, ...name) {
    if (!interaction.isModalSubmit() || !interaction.inCachedGuild()) return;
    if (action === 'add') await addFilledIn(desk, interaction, id ? Number(id) : undefined, name.join(':'));
    if (action === 'edit') await edited(desk, interaction, Number(id));
  },

  list: {
    name: 'All Quotes',
    read(store, guild, search, skip) {
      const { total, quotes: found } = quotes(store).find(guild.id, search, skip);
      const nameOf = (id: string | null, name: string) => guild.members.cache?.get(id ?? '')?.displayName ?? name;
      return { total, entries: found.map((q) => ({ title: `Quote ${q.number}`, text: q.text, name: nameOf(q.author_id, q.author_name), note: `Quoted by: ${nameOf(q.by_id, q.by_name)}`, at: q.at })) };
    },
  },

  saved: async ({ settings, enabled }, guild) => (enabled && settings.channel ? lacking(guild, [...NEEDED]) : undefined),
  messages: async (desk, member) => {
    const [id, name] = [member.id, member.displayName];
    const quote = { number: 12, text: 'I only meant to stay for one game.', author_id: id, author_name: name, by_id: id, by_name: name, at: Date.now() };
    return [{ label: 'Quote', channel: desk.settings.channel ?? '', message: build(desk, member.guild, quote, member) }];
  },
});
