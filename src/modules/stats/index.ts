import { ChannelType, GatewayIntentBits, SlashCommandBuilder, type Client, type EmbedBuilder, type SlashCommandIntegerOption } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { logFailure, named } from '../../core/log.ts';
import { placeOf } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import type { Store } from '../../core/store.ts';
import { DAY, HOUR, MINUTE } from '../../core/time.ts';
import { dayIn, zoneOf } from '../../core/zone.ts';
import { nameOf, syncCounters, type Desk } from './counters.ts';
import { daysUntil, stats, tables } from './data.ts';
import { syncActivityRoles } from './roles.ts';
import { settings } from './settings.ts';
import { ofServer, report, showStats } from './show.ts';

/** Discord allows two new names every ten minutes. */
const RENAMES = 6 * MINUTE;
const period = (o: SlashCommandIntegerOption) => o.setName('days').setDescription('Defaults to 30').setMinValue(1).setMaxValue(365);

const today = (store: Store, guildId: string, at = Date.now()) => dayIn(zoneOf(store, guildId), at);

const last = { minute: Date.now(), names: 0, prune: 0 };
const isTime = (what: keyof typeof last, every: number, now: number) => now - last[what] >= every && !!(last[what] = now);

/** Once a minute: a minute for everyone in voice, and how many members there are. Then the counters, when it is their time. */
export async function look(client: Client<true>, store: Store, now = Date.now()) {
  if (!isTime('minute', MINUTE, now)) return;
  const isNaming = isTime('names', RENAMES, now);
  const isPruning = isTime('prune', HOUR, now);
  const data = stats(store);
  for (const guild of client.guilds.cache.values()) {
    const { enabled, settings } = store.get(guild.id, module) as { enabled: boolean; settings: Desk['settings'] };
    if (!enabled || !guild.available) continue;
    const day = today(store, guild.id, now);
    data.members(guild.id, day, guild.memberCount);
    for (const { id, channelId, member } of guild.voiceStates.cache.values()) {
      if (channelId && channelId !== guild.afkChannelId && !member?.user.bot && !settings.ignoredChannels.includes(channelId)) data.add(guild.id, day, 'voice', channelId, id);
    }
    if (isPruning) {
      data.prune(guild.id, today(store, guild.id, now - settings.keepDays * DAY));
      void syncActivityRoles({ settings, store }, guild, now).catch((error) => logFailure(store, guild, 'stats', error));
    }
    // Not awaited: Discord may take its time, and the other modules wait for this.
    if (isNaming && settings.counters.length) void syncCounters({ settings, store }, guild).catch((error) => logFailure(store, guild, 'stats', error));
  }
}

const module = defineModule({
  id: 'stats',
  name: 'Server Stats',
  description: 'Tracks messages, voice activity and member growth, and shows live numbers in channel names.',
  look: {
    hue: 140,
    icon: ['M3 3v16a2 2 0 0 0 2 2h16', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
    sample: { embed: { title: 'Last 30 Days', description: '12,480 messages, 312 h in voice and 86 new members', color: 0xf2b84b } },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ManageChannels', 'Connect', 'ManageRoles'],
  tables,
  settings,

  commands: [
    {
      data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('View statistics')
        .addSubcommand((s) => s.setName('server').setDescription("View this server's activity").addIntegerOption(period))
        .addSubcommand((s) =>
          s.setName('member').setDescription("View a member's activity")
            .addUserOption((o) => o.setName('member').setDescription('Defaults to you'))
            .addIntegerOption(period),
        )
        .addSubcommand((s) =>
          s.setName('channel').setDescription("View a channel's activity")
            .addChannelOption((o) =>
              o.setName('channel').setDescription('Channel').setRequired(true)
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia, ChannelType.GuildVoice, ChannelType.GuildStageVoice),
            )
            .addIntegerOption(period),
        )
        .toJSON(),
      run: showStats,
    },
  ],

  check({ counters, activity, keepDays }) {
    activity.forEach(({ messages, voice, days, roles }, i) => {
      const invalid = (text: string) => new FormError(`Activity Role ${i + 1}: ${text}`);
      if (!roles.length) throw invalid('Select at least one role.');
      if (!messages && !voice) throw invalid('Enter a number of messages or hours in voice.');
      if (days > keepDays) throw invalid(`Statistics are only kept for ${keepDays} days.`);
    });
    counters.forEach(({ count, roles, name }, i) => {
      if (count === 'role' && !roles.length) throw new FormError(`Counter ${i + 1}: Select at least one role.`);
      if (name && !name.includes('{count}')) throw new FormError(`Counter ${i + 1}: Channel Name must include {count}.`);
    });
  },
  saved: async ({ settings, store, enabled }, guild) => {
    if (enabled) {
      stats(store).members(guild.id, today(store, guild.id), guild.memberCount);
      void syncActivityRoles({ settings, store }, guild).catch((error) => logFailure(store, guild, 'stats', error));
    }
    return syncCounters({ settings, store }, guild, { enabled, isSave: true });
  },

  events: {
    async messageCreate({ settings, store }, { guild, channel, author, webhookId, system }) {
      if (!guild || author.bot || webhookId || system) return;
      const place = placeOf(channel);
      if (!settings.ignoredChannels.includes(place)) stats(store).add(guild.id, today(store, guild.id), 'messages', place, author.id);
    },
    async guildMemberAdd({ store }, { guild }) {
      stats(store).move(guild.id, today(store, guild.id), 'joined');
    },
    async guildMemberRemove({ store }, { guild }) {
      stats(store).move(guild.id, today(store, guild.id), 'gone');
    },
  },
  tick: look,

  facts({ store }, { guild, id }) {
    const { messages, voice } = stats(store).of(guild.id, id, daysUntil(today(store, guild.id), 30)[0]);
    return { messages: messages.toLocaleString('en-US'), voicehours: Math.floor(voice / 60).toLocaleString('en-US') };
  },
  report: { name: 'Statistics', read: report },

  noTest: true,
  async messages({ settings, store }, member, focus, tab) {
    const { guild } = member;
    if (['General', 'Statistics', 'Commands'].includes(tab ?? '')) {
      const message = ofServer(store, guild, member, 30);
      // With names, since the website only knows those of the server's channels and roles.
      for (const field of (message.embeds![0] as EmbedBuilder).data.fields!) field.value = named(guild, field.value);
      return [{ label: 'Server Statistics', channel: '', message }];
    }
    if (tab === 'Activity Roles') return [];
    const names = await Promise.all(settings.counters.map((counter) => nameOf(guild, counter, store)));
    // The tab is only unknown while a single counter is open.
    const channels = names.flatMap((name, i) => (name === null ? [] : [{ name, isOpen: !tab && i === focus }]));
    const category = guild.channels.cache.get(settings.category ?? '')?.name ?? null;
    return channels.length ? [{ label: 'Channel List', channel: '', message: {}, channels: { category, channels } }] : [];
  },
});

export default module;
