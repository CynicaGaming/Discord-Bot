import { GatewayIntentBits } from 'discord.js';
import { defineModule } from '../module.ts';

/** Fills placeholders in one pass, so a server named "{user}" isn't expanded again. */
export const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match).slice(0, 2000);

export default defineModule({
  id: 'welcome',
  name: 'Welcome messages',
  description: 'Greets people when they join.',
  intents: [GatewayIntentBits.GuildMembers],
  settings: {
    channel: { type: 'channel', label: 'Channel' },
    message: {
      type: 'text',
      label: 'Message',
      hint: 'You can use {user}, {server} and {count} (number of members).',
      default: 'Welcome to {server}, {user}!',
      maxLength: 1500,
    },
    ping: { type: 'toggle', label: 'Notify the new member', default: true },
  },
  events: {
    async guildMemberAdd(settings, member) {
      const channel = member.guild.channels.cache.get(settings.channel ?? '');
      if (!channel?.isSendable()) return;
      await channel.send({
        content: fill(settings.message, {
          user: `${member}`,
          server: member.guild.name,
          count: `${member.guild.memberCount}`,
        }),
        allowedMentions: { users: settings.ping ? [member.id] : [] },
      });
    },
  },
});
