import { GatewayIntentBits, SlashCommandBuilder } from 'discord.js';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { act, start } from './actions.ts';
import { suggestions, tables, type Status } from './data.ts';
import { boxMessage, buildSuggestion, publishBox, verdict } from './post.ts';
import { settings, upgrade } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'] as const;
const FOR_THREADS = ['CreatePublicThreads', 'ManageThreads'] as const;

export default defineModule({
  id: 'suggestions',
  name: 'Suggestion Box',
  description: 'Lets members submit and vote on suggestions for administrators to review. Adds /suggest.',
  look: {
    hue: 325,
    icon: ['M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5', 'M9 18h6', 'M10 22h4'],
    sample: { embed: { title: 'Movie Night on Fridays', description: 'We could vote on the movie each week.', color: 0xf2b84b }, buttons: [{ label: '👍 12', style: 2 }, { label: '👎 3', style: 2 }, { label: 'Manage', style: 2 }] },
  },
  intents: [GatewayIntentBits.GuildMessages],
  permissions: [...NEEDED, ...FOR_THREADS],
  tables,
  settings,
  stays: true,
  upgrade,
  noTest: true,
  commands: [
    {
      data: new SlashCommandBuilder().setName('suggest').setDescription('Submit a suggestion').toJSON(),
      run: async (interaction, context) => start({ ...context, guild: interaction.guild }, interaction),
    },
  ],

  async saved({ settings, store, enabled }, guild) {
    await publishBox({ settings, store, guild }, enabled);
    return enabled ? lacking(guild, [...NEEDED, ...(settings.threads ? FOR_THREADS : [])]) : undefined;
  },

  async messages({ settings, store }, member, _focus, tab) {
    const title = 'Movie Night on Fridays';
    if (tab === 'Private Messages') {
      return ([['approved', 'On Approval'], ['denied', 'On Rejection']] as const).flatMap(([status, label]) => {
        const message = verdict(settings, member.guild, status, member.user, 1, title);
        return message ? [{ label, channel: null, message }] : [];
      });
    }
    return [
      { label: 'Suggestion Box', channel: '', message: boxMessage({ settings, store, guild: member.guild }) },
      { label: 'A Suggestion', channel: '', message: buildSuggestion({ settings, store }, member, 1, title, 'We could vote on the movie each week.', { up: 12, down: 3 }) },
    ];
  },

  // Otherwise they would count as open for good.
  events: {
    messageDelete: async ({ store }, message) => suggestions(store).gone('message_id', message.id),
    messageDeleteBulk: async ({ store }, messages) => messages.forEach((_, id) => suggestions(store).gone('message_id', id)),
    channelDelete: async ({ store }, channel) => suggestions(store).gone('channel_id', channel.id),
  },

  component: (interaction, desk, action, id, status) => act(desk, interaction, action, id, status as Status),
});
