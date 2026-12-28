import {
  AttachmentBuilder,
  EmbedBuilder,
  GatewayIntentBits,
  type Guild,
  type MessageCreateOptions,
  type User,
} from 'discord.js';
import { CARD, drawCard } from '../card.ts';
import { defineModule } from '../module.ts';

/** Fills placeholders in one pass, so a server named "{user}" isn't expanded again. */
export const fill = (template: string, values: Record<string, string>, limit = 2000) =>
  template.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match).slice(0, limit);

const values = (user: User, guild: Guild) => ({
  user: `${user}`,
  username: user.displayName,
  server: guild.name,
  count: guild.memberCount.toLocaleString('en-US'),
});

async function avatar(user: User) {
  try {
    const url = user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  } catch {
    // A card without a picture beats no welcome.
    return null;
  }
}

const welcome = defineModule({
  id: 'welcome',
  name: 'Welcome Messages',
  description: 'Greets people when they join and says goodbye when they leave.',
  intents: [GatewayIntentBits.GuildMembers],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'],
  placeholders: ['user', 'username', 'server', 'count'],
  settings: {
    channel: { type: 'channel', label: 'Channel', section: 'Welcome' },
    message: {
      type: 'text',
      label: 'Message',
      default: 'Welcome to {server}, {user}!',
      maxLength: 1500,
      multiline: true,
    },
    ping: { type: 'toggle', label: 'Notify The New Member', default: true },

    embed: { type: 'toggle', label: 'Show In An Embed', section: 'Embed', default: false },
    embedTitle: { type: 'text', label: 'Title', default: '', maxLength: 200, optional: true, showIf: 'embed' },
    embedColor: { type: 'color', label: 'Color', default: '#f2b84b', showIf: 'embed' },

    card: { type: 'toggle', label: 'Add An Image Card', section: 'Image Card', default: false },
    cardTitle: { type: 'text', label: 'Title', default: 'Welcome, {username}!', maxLength: 100, showIf: 'card' },
    cardSubtitle: {
      type: 'text',
      label: 'Subtitle',
      default: 'Member {count} of {server}',
      maxLength: 100,
      optional: true,
      showIf: 'card',
    },
    cardImage: { type: 'image', label: 'Background Image', ...CARD, showIf: 'card' },
    cardColor: { type: 'color', label: 'Background Color', default: '#1f3a47', showIf: 'card' },
    cardTextColor: { type: 'color', label: 'Text Color', default: '#ffffff', showIf: 'card' },

    dm: { type: 'toggle', label: 'Send A Private Message', section: 'Private Message', default: false },
    dmMessage: {
      type: 'text',
      label: 'Message',
      default: 'Thanks for joining {server}!',
      maxLength: 1500,
      multiline: true,
      showIf: 'dm',
    },

    goodbye: { type: 'toggle', label: 'Post When Someone Leaves', section: 'Goodbye', default: false },
    goodbyeChannel: { type: 'channel', label: 'Channel', showIf: 'goodbye' },
    goodbyeMessage: {
      type: 'text',
      label: 'Message',
      default: '{username} has left the server.',
      maxLength: 1500,
      multiline: true,
      showIf: 'goodbye',
    },
  },

  async messages({ settings, store }, member) {
    const { guild, user } = member;
    const names = values(user, guild);
    // Titles and pictures can't hold a mention, only the name.
    const plain = { ...names, user: names.username };
    const text = fill(settings.message, names);
    const greeting: MessageCreateOptions = { allowedMentions: { users: settings.ping ? [user.id] : [] } };

    if (settings.embed) {
      const embed = new EmbedBuilder()
        .setDescription(text)
        .setColor(Number.parseInt(settings.embedColor.slice(1), 16));
      if (settings.embedTitle) embed.setTitle(fill(settings.embedTitle, plain, 256));
      if (settings.card) embed.setImage('attachment://welcome.png');
      // Mentions inside an embed notify nobody, so the ping goes above it.
      if (settings.ping) greeting.content = `${user}`;
      greeting.embeds = [embed];
    } else {
      greeting.content = text;
    }
    if (settings.card) {
      const png = await drawCard({
        avatar: await avatar(user),
        background: store.image(guild.id, settings.cardImage) ?? null,
        backgroundColor: settings.cardColor,
        textColor: settings.cardTextColor,
        title: fill(settings.cardTitle, plain),
        subtitle: fill(settings.cardSubtitle, plain),
      });
      greeting.files = [new AttachmentBuilder(png, { name: 'welcome.png' })];
    }

    const all: { label: string; channel: string | null; message: MessageCreateOptions }[] = [
      { label: 'Welcome', channel: settings.channel ?? '', message: greeting },
    ];
    if (settings.dm) {
      // Names the server, so a member always knows who a private message is from.
      const content = `${fill(settings.dmMessage, names, 1800)}\n-# Sent from ${guild.name}`;
      all.push({ label: 'Private Message', channel: null, message: { content } });
    }
    if (settings.goodbye) all.push(goodbye(settings, user, guild));
    return all;
  },

  events: {
    async guildMemberAdd(context, member) {
      for (const { label, channel, message } of await welcome.messages!(context, member)) {
        if (label === 'Goodbye') continue;
        try {
          await deliver(member.guild, member.user, channel, message);
        } catch (error) {
          // Many people don't accept private messages. That isn't a fault worth logging.
          if (label !== 'Private Message') throw error;
        }
      }
    },
    async guildMemberRemove({ settings }, member) {
      if (!settings.goodbye) return;
      const { channel, message } = goodbye(settings, member.user, member.guild);
      await deliver(member.guild, member.user, channel, message);
    },
  },
});

export default welcome;

const goodbye = (settings: { goodbyeChannel: string | null; goodbyeMessage: string }, user: User, guild: Guild) => ({
  label: 'Goodbye',
  channel: settings.goodbyeChannel ?? '',
  message: { content: fill(settings.goodbyeMessage, values(user, guild)) } as MessageCreateOptions,
});

/** Posts in a channel, or privately to the user when the channel is null. A channel that is gone is skipped. */
export async function deliver(guild: Guild, user: User, channelId: string | null, message: MessageCreateOptions) {
  if (channelId === null) return user.send(message);
  const channel = guild.channels.cache.get(channelId);
  if (channel?.isSendable()) return channel.send(message);
}
