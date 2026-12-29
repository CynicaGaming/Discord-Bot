import { SlashCommandBuilder, type SlashCommandIntegerOption } from 'discord.js';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { addFilledIn, addMessage, addTyped, build, LONGEST, LONGEST_NAME, readRandom, suggestSources, turnTo, view } from './actions.ts';
import { quotes, tables } from './data.ts';
import { edited, manage, press } from './manage.ts';
import { settings, upgrade } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks'] as const;

const which = (o: SlashCommandIntegerOption) => o.setName('number').setDescription('Quote number (opens a list if empty)').setMinValue(1);

export default defineModule({
  id: 'quotes',
  name: 'Quotes',
  description: 'Saves quotes from members. Adds /quote and a searchable list on this website.',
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

  commands: [
    {
      data: new SlashCommandBuilder()
        .setName('quote')
        .setDescription('View and manage quotes')
        .addSubcommand((s) =>
          s.setName('view').setDescription('Browse quotes')
            .addIntegerOption((o) => o.setName('number').setDescription('Quote number (the first if empty)').setMinValue(1)),
        )
        .addSubcommand((s) => s.setName('random').setDescription('View a random quote'))
        .addSubcommand((s) =>
          s.setName('add').setDescription('Add a quote, or open a form if left empty')
            .addStringOption((o) => o.setName('message').setDescription('Quoted text').setMaxLength(LONGEST))
            .addStringOption((o) => o.setName('source').setDescription('Member or name of the person quoted').setMaxLength(LONGEST_NAME).setAutocomplete(true))
            .addStringOption((o) => o.setName('date').setDescription('Date of the quote, such as 2026-12-28 (today if empty)').setMaxLength(40)),
        )
        .addSubcommand((s) => s.setName('edit').setDescription('Edit a quote').addIntegerOption(which))
        .addSubcommand((s) => s.setName('delete').setDescription('Delete a quote').addIntegerOption(which))
        .toJSON(),
      run: async (interaction, desk) => {
        const task = interaction.options.getSubcommand() as 'view' | 'random' | 'add' | 'edit' | 'delete';
        if (task === 'edit' || task === 'delete') await manage(desk, interaction, task);
        else await { view, random: readRandom, add: addTyped }[task](desk, interaction);
      },
      autocomplete: suggestSources,
    },
  ],
  messageMenu: [{ name: 'Quote', run: async (interaction, desk) => addMessage(desk, interaction) }],
  async component(interaction, desk, action, id, ...name) {
    if (!interaction.inCachedGuild()) return;
    if (action === 'previous' || action === 'next') {
      if (interaction.isMessageComponent()) await turnTo(desk, interaction, Number(id), action === 'previous');
    } else if (!interaction.isModalSubmit()) await press(desk, interaction, action, id, name[0]);
    else if (action === 'add') await addFilledIn(desk, interaction, id ? Number(id) : undefined, name.join(':'));
    else if (action === 'edit') await edited(desk, interaction, Number(id));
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
