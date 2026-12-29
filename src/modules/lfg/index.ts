import { SlashCommandBuilder } from 'discord.js';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { tables } from './data.ts';
import { build, closeOld, press, readyMessage, start } from './party.ts';
import { settings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'AttachFiles'] as const;

const module = defineModule({
  id: 'lfg',
  name: 'Looking for Group',
  description: 'Members start a party, others join with a button, and everyone is told when it is full. Adds /lfg.',
  look: {
    icon: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0', 'M19 8v6', 'M22 11h-6'],
    sample: { content: '<@0> is looking for a group: **Raid Night**, 2 places left', buttons: [{ label: 'Join Party', style: 3 }, { label: 'Leave Party', style: 2 }] },
  },
  permissions: [...NEEDED],
  tables,
  settings,
  noTest: true,

  commands: [
    {
      data: new SlashCommandBuilder()
        .setName('lfg')
        .setDescription('Look for people to play with')
        .addStringOption((o) => o.setName('name').setDescription('What the party is for').setMaxLength(60).setRequired(true))
        .addIntegerOption((o) => o.setName('size').setDescription('How many people it needs, with you').setMinValue(2).setMaxValue(25).setRequired(true))
        .toJSON(),
      run: (interaction, desk) => start(desk, interaction),
    },
  ],
  async component(interaction, desk, action, id) {
    if (interaction.isButton() && interaction.inCachedGuild()) await press(desk, interaction, action, Number(id));
  },
  async tick(client, store) {
    await closeOld(client, store, (guildId) => store.get(guildId, module).settings.hours as number);
  },

  saved: async ({ enabled }, guild) => (enabled ? lacking(guild, [...NEEDED]) : undefined),
  messages: async (desk, { guild, id }) => {
    const party = { id: 0, name: 'Raid Night', size: 3, members: [id] };
    return [
      { label: 'Party', channel: '', message: await build(desk, guild, party) },
      { label: 'Party Ready', channel: '', message: readyMessage(desk, guild, party) },
    ];
  },
});

export default module;
