import {
  AttachmentBuilder,
  EmbedBuilder,
  GatewayIntentBits,
  type Guild,
  type MessageCreateOptions,
  type User,
} from 'discord.js';
import { deliver } from '../../core/deliver.ts';
import { fill } from '../../core/fill.ts';
import { fetchAvatar } from '../../core/image.ts';
import { defineModule } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';
import { CARD, drawCard } from './card.ts';

const values = (user: User, guild: Guild) => ({
  user: `${user}`,
  username: user.displayName,
  server: guild.name,
  count: guild.memberCount.toLocaleString('en-US'),
});

const Server = common('server', 'count');
const placeholders = { User: common('user', 'username'), Server };
// Titles and pictures can't hold a mention, only the name.
const plain = { User: common('username'), Server };

const welcome = defineModule({
  id: 'welcome',
  name: 'Welcome Messages',
  description: 'Greets people when they join and says goodbye when they leave.',
  look: {
    hue: 225,
    icon: ['M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2', 'M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2', 'M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8', 'M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15'],
    sample: { content: 'Welcome to **your server**, <@0>!' },
  },
  intents: [GatewayIntentBits.GuildMembers],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'],
  settings: {
    channel: { type: 'channel', label: 'Channel', section: 'Welcome' },
    message: {
      type: 'text',
      label: 'Message',
      default: 'Welcome to {server}, {user}!',
      maxLength: 1500, placeholders,
      multiline: true,
    },
    ping: { type: 'toggle', label: 'Notify The New Member', default: true },

    embed: { type: 'toggle', header: true, label: 'Show In An Embed', section: 'Embed', default: false },
    embedTitle: { type: 'text', label: 'Title', default: '', maxLength: 200, placeholders: plain, optional: true, showIf: 'embed' },
    embedColor: { type: 'color', label: 'Color', default: '#f2b84b', showIf: 'embed' },

    card: { type: 'toggle', header: true, label: 'Add An Image Card', section: 'Image Card', default: false },
    cardTitle: { type: 'text', label: 'Title', default: 'Welcome, {username}!', maxLength: 100, placeholders: plain, showIf: 'card' },
    cardSubtitle: {
      type: 'text',
      label: 'Subtitle',
      default: 'Member {count} of {server}',
      maxLength: 100, placeholders: plain,
      optional: true,
      showIf: 'card',
    },
    cardImage: { type: 'image', label: 'Background Image', ...CARD, showIf: 'card' },
    cardColor: { type: 'color', label: 'Background Color', default: '#1f3a47', showIf: 'card' },
    cardTextColor: { type: 'color', label: 'Text Color', default: '#ffffff', showIf: 'card' },

    dm: { type: 'toggle', header: true, label: 'Send A Private Message', section: 'Private Message', default: false },
    dmMessage: {
      type: 'text',
      label: 'Message',
      default: 'Thanks for joining {server}!',
      maxLength: 1500, placeholders,
      multiline: true,
      showIf: 'dm',
    },

    goodbye: { type: 'toggle', header: true, label: 'Post When Someone Leaves', section: 'Goodbye', default: false },
    goodbyeChannel: { type: 'channel', label: 'Channel', showIf: 'goodbye' },
    goodbyeMessage: {
      type: 'text',
      label: 'Message',
      default: '{username} has left the server.',
      maxLength: 1500, placeholders,
      multiline: true,
      showIf: 'goodbye',
    },
  },

  async messages({ settings, store }, member) {
    const { guild, user } = member;
    const names = values(user, guild);
    const asNames = { ...names, user: names.username };
    const text = fill(settings.message, names);
    const greeting: MessageCreateOptions = { allowedMentions: { users: settings.ping ? [user.id] : [] } };

    if (settings.embed) {
      const embed = new EmbedBuilder()
        .setDescription(text)
        .setColor(Number.parseInt(settings.embedColor.slice(1), 16));
      if (settings.embedTitle) embed.setTitle(fill(settings.embedTitle, asNames, 256));
      if (settings.card) embed.setImage('attachment://welcome.png');
      // Mentions inside an embed notify nobody, so the ping goes above it.
      if (settings.ping) greeting.content = `${user}`;
      greeting.embeds = [embed];
    } else {
      greeting.content = text;
    }
    if (settings.card) {
      const png = await drawCard({
        avatar: await fetchAvatar(user),
        background: store.image(guild.id, settings.cardImage) ?? null,
        backgroundColor: settings.cardColor,
        textColor: settings.cardTextColor,
        title: fill(settings.cardTitle, asNames),
        subtitle: fill(settings.cardSubtitle, asNames),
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
