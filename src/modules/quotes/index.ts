import { SlashCommandBuilder } from 'discord.js';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { addMessage, addTyped, build, drop, edit, edited, LONGEST, LONGEST_NAME, read } from './actions.ts';
import { quotes, tables } from './data.ts';
import { settings } from './settings.ts';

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
          s.setName('add').setDescription('Add something a person said')
            .addStringOption((o) => o.setName('message').setDescription('What they said').setRequired(true).setMaxLength(LONGEST))
            .addStringOption((o) => o.setName('name').setDescription('Who said it: a member, or any name').setRequired(true).setMaxLength(LONGEST_NAME).setAutocomplete(true)),
        )
        .addSubcommand((s) => s.setName('edit').setDescription('Change a quote (staff only)').addIntegerOption((o) => o.setName('number').setDescription('Which one').setRequired(true).setMinValue(1)))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a quote (staff only)').addIntegerOption((o) => o.setName('number').setDescription('Which one').setRequired(true).setMinValue(1)))
        .toJSON(),
      run: async (interaction, desk) => ({ add: addTyped, edit, delete: drop })[interaction.options.getSubcommand() as 'add' | 'edit' | 'delete'](desk, interaction),
      async autocomplete(interaction) {
        const query = interaction.options.getFocused().trim().replace(/^@/, '').slice(0, LONGEST_NAME);
        const found = query ? [...(await interaction.guild.members.search({ query, limit: 10 })).values()] : [];
        const isThere = found.some((m) => m.displayName.toLowerCase() === query.toLowerCase());
        // What was typed is a choice too, so that it's clear any name will do.
        await interaction.respond([...found.map((m) => ({ name: m.displayName, value: `<@${m.id}>` })), ...(query && !isThere ? [{ name: query, value: query }] : [])]);
      },
    },
  ],
  messageMenu: [{ name: 'Quote', run: async (interaction, desk) => addMessage(desk, interaction) }],
  async component(interaction, desk, action, number) {
    if (action === 'edit' && interaction.isModalSubmit() && interaction.inCachedGuild()) await edited(desk, interaction, Number(number));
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
    const quote = { number: 12, text: 'I only meant to stay for one game.', author_id: id, author_name: name, by_id: id, by_name: name, at: 0 };
    return [{ label: 'Quote', channel: desk.settings.channel ?? '', message: build(desk, member.guild, quote, member) }];
  },
});
