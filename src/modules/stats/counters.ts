// Voice channels that nobody can join, with a number in their name.
import { ChannelType, GatewayIntentBits, OverwriteType, PermissionFlagsBits, type Guild, type GuildBasedChannel, type VoiceChannel } from 'discord.js';
import { editChannel, LATE, reach } from '../../core/channels.ts';
import { fill } from '../../core/fill.ts';
import { spaced } from '../../core/form.ts';
import { log, logFailure } from '../../core/log.ts';
import type { Context } from '../../core/module.ts';
import type { Store } from '../../core/store.ts';
import { HOUR, MINUTE } from '../../core/time.ts';
import { inTurn } from '../../core/turns.ts';
import { dayIn, zoneOf } from '../../core/zone.ts';
import { stats } from './data.ts';
import { COUNTS, type Count, type settings } from './settings.ts';

export type Desk = Context<typeof settings>;
type Counter = Desk['settings']['counters'][number];

const { Connect, ManageChannels, ViewChannel } = PermissionFlagsBits;
const NEEDED = ['ViewChannel', 'ManageChannels', 'Connect'] as const;

/** When all members of a server were asked for. After that, Discord says who comes and goes. */
const asked = new Map<string, number>();
/** Everyone in the server, or null if Discord won't say. */
async function everyone(guild: Guild) {
  if (!guild.client.options.intents.has(GatewayIntentBits.GuildMembers)) return null;
  if (guild.members.cache.size < guild.memberCount && Date.now() - (asked.get(guild.id) ?? 0) > HOUR) {
    asked.set(guild.id, Date.now());
    await guild.members.fetch();
  }
  return guild.members.cache;
}

/** How many are online. Kept for a while, since the website's preview asks at every change. */
const online = new Map<string, { at: number; count: number }>();
async function countOnline(guild: Guild) {
  const known = online.get(guild.id);
  if (known && Date.now() - known.at < 5 * MINUTE) return known.count;
  const count = (await guild.fetch()).approximatePresenceCount;
  if (count !== null) online.set(guild.id, { at: Date.now(), count });
  return count;
}

/** What each counter counts, or null when it can't be known. */
const count: Record<Count, (guild: Guild, counter: Counter, store: Store) => number | null | Promise<number | null>> = {
  members: (guild) => guild.memberCount,
  people: async (guild) => (await everyone(guild))?.filter((m) => !m.user.bot).size ?? null,
  bots: async (guild) => (await everyone(guild))?.filter((m) => m.user.bot).size ?? null,
  online: countOnline,
  voice: (guild) => guild.voiceStates.cache.filter((v) => v.channelId && !v.member?.user.bot).size,
  role: async (guild, { roles }) => (await everyone(guild))?.filter((m) => roles.some((id) => m.roles.cache.has(id))).size ?? null,
  boosts: (guild) => guild.premiumSubscriptionCount ?? 0,
  channels: (guild) => guild.channels.cache.filter((c) => !c.isThread() && c.type !== ChannelType.GuildCategory).size,
  // Not the one that everyone has.
  roles: (guild) => guild.roles.cache.size - 1,
  messages: (guild, _, store) => stats(store).on(guild.id, dayIn(zoneOf(store, guild.id), Date.now())).messages,
  joined: (guild, _, store) => stats(store).on(guild.id, dayIn(zoneOf(store, guild.id), Date.now())).joined,
};

/** What a counter's channel is called right now, or null when its number can't be known. */
export async function nameOf(guild: Guild, counter: Counter, store: Store) {
  const number = await count[counter.count as Count](guild, counter, store);
  if (number === null) return null;
  const usual = counter.count === 'role' ? counter.roles.map((id) => guild.roles.cache.get(id)?.name ?? 'Deleted Role').join(', ').slice(0, 80) : COUNTS[counter.count as Count].name;
  return counter.name ? fill(counter.name, { count: number.toLocaleString('en-US') }, 100) : `${usual}: ${number.toLocaleString('en-US')}`;
}

/** What the category allows and denies, as far as the bot may pass it on, except that nobody can join. */
function locked(guild: Guild, parent: GuildBasedChannel | undefined) {
  const mine = reach(guild);
  const base = parent?.type === ChannelType.GuildCategory ? [...parent.permissionOverwrites.cache.values()] : [];
  const others = base.filter((o) => o.id !== guild.id && o.id !== guild.client.user.id).map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield & mine & ~Connect, deny: o.deny.bitfield & mine }));
  const all = base.find((o) => o.id === guild.id);
  return [
    ...others,
    { id: guild.id, type: OverwriteType.Role, allow: (all?.allow.bitfield ?? 0n) & mine & ~Connect, deny: ((all?.deny.bitfield ?? 0n) | Connect) & mine },
    { id: guild.client.user.id, type: OverwriteType.Member, allow: (ViewChannel | Connect | ManageChannels) & mine },
  ];
}

/** Brings the channels in line with the settings. Only a save makes new ones: a channel that was deleted in Discord stays away until then. */
export const syncCounters = ({ settings, store }: Desk, guild: Guild, { enabled = true, isSave = false } = {}) =>
  inTurn(`stats ${guild.id}`, async () => {
    const data = stats(store);
    const made = data.counters(guild.id);
    const wanted = enabled ? settings.counters : [];
    let problem: string | undefined;
    for (const [id, channelId] of made) {
      if (wanted.some((c) => c.id === id)) continue;
      const channel = guild.channels.cache.get(channelId);
      await channel?.delete('Its counter was removed');
      data.dropCounter(guild.id, id);
      if (channel) log(store, guild, 'stats', { title: 'Counter Removed', action: channel.name });
    }
    const missing = wanted.length ? guild.members.me!.permissions.missing([...NEEDED]) : [];
    if (missing.length) return `Saved, but the bot is missing permissions: ${spaced(missing)}.`;
    for (const counter of wanted) {
      try {
        let channel = guild.channels.cache.get(made.get(counter.id) ?? '') as VoiceChannel | undefined;
        if (!channel && !isSave) continue;
        const name = await nameOf(guild, counter, store);
        if (name === null) {
          problem ??= `Saved, but ${COUNTS[counter.count as Count].label} can't be counted. Server Members Intent must be turned on in the Discord Developer Portal.`;
          continue;
        }
        if (channel) {
          const category = isSave && settings.category !== channel.parentId ? settings.category : null;
          if ((channel.name !== name || category) && (await editChannel(channel, name, category)) && isSave) problem ??= LATE;
          continue;
        }
        channel = await guild.channels.create({ name, type: ChannelType.GuildVoice, parent: settings.category, permissionOverwrites: locked(guild, guild.channels.cache.get(settings.category ?? '')) });
        data.setCounter(guild.id, counter.id, channel.id);
        log(store, guild, 'stats', { title: 'Counter Added', action: name });
      } catch (error) {
        logFailure(store, guild, 'stats', error);
        problem ??= "Saved, but a counter couldn't be updated. Check the bot's permissions and save again.";
      }
    }
    return problem;
  });

