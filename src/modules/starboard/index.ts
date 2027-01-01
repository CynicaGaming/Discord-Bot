import { GatewayIntentBits, type MessageReaction, type PartialMessageReaction } from 'discord.js';
import { emojiKey } from '../../core/emoji.ts';
import { FormError } from '../../core/form.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { build, gone, recount, type Desk } from './board.ts';
import { tables } from './data.ts';
import { settings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'] as const;

async function changed(desk: Desk, { emoji, message }: MessageReaction | PartialMessageReaction) {
  if ((emoji.id ?? emojiKey(emoji.name ?? '')) === emojiKey(desk.settings.emoji) && message.inGuild()) await recount(desk, message.channel, message.id);
}

export default defineModule({
  id: 'starboard',
  name: 'Starboard',
  description: 'Posts messages with enough reactions to a dedicated channel.',
  look: {
    hue: 85,
    icon: ['M11.525 2.295a.53.53 0 0 1 .95 0l2.310 4.679a2.123 2.123 0 0 0 1.595 1.160l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.140a.53.53 0 0 1-.771.560l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.010a.53.53 0 0 1-.770-.560l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.160 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.160z'],
    sample: { content: '⭐ **7** in #general', embed: { description: 'We are not lost. We are early somewhere else.', color: 0xf2b84b } },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.MessageContent],
  permissions: [...NEEDED],
  tables,
  settings,

  check({ emoji }) {
    if (!emoji) throw new FormError('Select a reaction.');
  },
  saved: async ({ enabled }, guild) => (enabled ? lacking(guild, [...NEEDED]) : undefined),

  events: {
    messageReactionAdd: changed,
    messageReactionRemove: changed,
    messageReactionRemoveEmoji: changed,
    async messageReactionRemoveAll(desk, message) {
      if (message.inGuild()) await recount(desk, message.channel, message.id);
    },
    async messageDelete(desk, message) {
      if (message.guild) await gone(desk, message.guild, message.id);
    },
    async messageDeleteBulk(desk, messages, { guild }) {
      for (const id of messages.keys()) await gone(desk, guild, id);
    },
  },

  messages: async (desk, member) => {
    const { settings } = desk;
    const channel = settings.channel ?? '';
    const example = { emoji: settings.emoji, count: settings.needed, channelId: channel, name: member.displayName, avatar: member.displayAvatarURL({ size: 128 }), text: 'We are not lost. We are early somewhere else.', at: Date.now(), url: `https://discord.com/channels/${member.guild.id}/${channel}` };
    return [{ label: 'Starboard Post', channel, message: build(desk, member.guild, example) }];
  },
});
