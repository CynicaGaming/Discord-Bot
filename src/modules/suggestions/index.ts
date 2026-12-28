import { SlashCommandBuilder } from 'discord.js';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { act, start } from './actions.ts';
import { tables, type Status } from './data.ts';
import { boxMessage, buildSuggestion, publishBox } from './post.ts';
import { settings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'] as const;
const FOR_THREADS = ['CreatePublicThreads', 'ManageThreads'] as const;

export default defineModule({
  id: 'suggestions',
  name: 'Suggestion Box',
  description: 'Members share ideas and vote on them, and your staff decide.',
  look: {
    hue: 322,
    icon: ['M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5', 'M9 18h6', 'M10 22h4'],
    sample: { embed: { title: 'Movie Night On Fridays', description: 'We could vote on the movie each week.', color: 0xf2b84b }, buttons: [{ label: '👍 12', style: 2 }, { label: '👎 3', style: 2 }, { label: 'Manage', style: 2 }] },
  },
  permissions: [...NEEDED, ...FOR_THREADS],
  tables,
  settings,
  noTest: true,
  commands: [
    {
      data: new SlashCommandBuilder().setName('suggest').setDescription('Share an idea for this server').toJSON(),
      run: async (interaction, context) => start({ ...context, guild: interaction.guild }, interaction),
    },
  ],

  async saved({ settings, store, enabled }, guild) {
    await publishBox({ settings, store, guild }, enabled);
    return enabled ? lacking(guild, [...NEEDED, ...(settings.threads ? FOR_THREADS : [])]) : undefined;
  },

  async messages({ settings }, member) {
    return [
      { label: 'Suggestion Box', channel: '', message: boxMessage(settings, member.guild) },
      { label: 'A Suggestion', channel: '', message: buildSuggestion(settings, member, 1, 'Movie Night On Fridays', 'We could vote on the movie each week.', { up: 12, down: 3 }) },
    ];
  },

  component: (interaction, desk, action, id, status) => act(desk, interaction, action, id, status as Status),
});
