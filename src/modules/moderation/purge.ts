// /purge: deletes the latest messages of a channel, or everything that one member wrote.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, PermissionFlagsBits,
  type ChatInputCommandInteraction, type Guild, type GuildBasedChannel, type GuildMember, type GuildTextBasedChannel, type Message, type MessageComponentInteraction, type User,
} from 'discord.js';
import { notice } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { failure, success } from '../../core/interactions.ts';
import { log } from '../../core/log.ts';
import { erase } from '../../core/messages.ts';
import { fail } from '../../core/output.ts';
import { DAY, parseLength } from '../../core/time.ts';
import { asIfIn, zoneOf } from '../../core/zone.ts';
import { requireMay, type Desk } from './act.ts';
import { MOST } from './commands.ts';

/** How often the answer says how far it is. Shorter in tests. */
export const pace = { ms: 5000 };

/** From this time to that one. null: without an end. */
interface Range {
  from: number | null;
  to: number | null;
}

/** "7d" is that long ago. A date is the whole day on the server's clocks, so `until` one includes it. */
export function timeOf(typed: string | null, zone: string, isEnd: boolean, now = Date.now()) {
  if (!typed) return null;
  const length = parseLength(typed);
  if (length) return now - length;
  const [year, month, day] = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(typed.trim())?.slice(1).map(Number) ?? [];
  const utc = Date.UTC(year, month - 1, day);
  if (!year || new Date(utc).getUTCDate() !== day || new Date(utc).getUTCMonth() !== month - 1) throw new FormError(`"${typed.slice(0, 50)}" isn't a valid time. Use a format such as 12h, 7d or 2026-12-25.`, 'Invalid Time');
  return asIfIn(zone, utc + (isEnd ? DAY : 0));
}

function rangeOf({ options, guildId }: ChatInputCommandInteraction<'cached'>, { store }: Desk): Range {
  const zone = zoneOf(store, guildId);
  const [from, to] = [timeOf(options.getString('since'), zone, false), timeOf(options.getString('until'), zone, true)];
  if (from && to && from >= to) throw new FormError('**since** has to be earlier than **until**.', 'Invalid Time');
  return { from, to };
}
const stamp = (at: number) => `<t:${Math.floor(at / 1000)}:f>`;
const spoken = ({ from, to }: Range) => (from && to ? `from ${stamp(from)} to ${stamp(to)}` : from ? `since ${stamp(from)}` : to ? `until ${stamp(to)}` : 'of all time');
/** The id a message would have if it was sent then. */
const idAt = (at: number) => String(BigInt(Math.max(0, Math.floor(at) - 1_420_070_400_000)) << 22n);

const counted = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'message' : 'messages'}`;

/** Whether a moderator could delete messages there by hand. Allowed Roles stand in for the permission, but never open a channel to anyone. */
function mayIn({ settings }: Desk, member: GuildMember, channel: GuildBasedChannel | undefined) {
  const has = channel?.permissionsFor(member);
  if (channel?.type === ChannelType.PrivateThread && !has?.has(PermissionFlagsBits.ManageThreads)) return false;
  return !!has?.has(PermissionFlagsBits.ViewChannel) && (has.has(PermissionFlagsBits.ManageMessages) || settings.allowedRoles.some((id) => member.roles.cache.has(id)));
}
function requireIn(desk: Desk, member: GuildMember, channel: GuildBasedChannel | null | undefined) {
  if (!channel?.isTextBased() || !mayIn(desk, member, channel)) throw new FormError("You can't delete messages in this channel.", 'Permission Required');
  const missing = channel.permissionsFor(member.guild.members.me!).missing(['ViewChannel', 'ReadMessageHistory', 'ManageMessages']);
  if (missing.length) throw new FormError("The bot can't delete messages in this channel. It needs View Channel, Read Message History and Manage Messages there.", 'Bot Needs Permission');
  return channel as GuildTextBasedChannel;
}

/** The newest messages of a channel, without the pinned ones. */
async function* latest(channel: GuildTextBasedChannel, { from, to }: Range, most: number, before: string) {
  let at = to ? [idAt(to), before].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))[0] : before;
  for (let left = most; left > 0; ) {
    const page = await channel.messages.fetch({ limit: 100, before: at, cache: false });
    const inside = [...page.values()].filter((m) => !from || m.createdTimestamp >= from);
    const found = inside.filter((m) => !m.pinned).slice(0, left);
    left -= found.length;
    yield found;
    if (page.size < 100 || inside.length < page.size) return;
    at = page.lastKey()!;
  }
}

const query = (userId: string, channelId: string | null, { from, to }: Range) => ({
  authorIds: [userId], ...(channelId && { channelIds: [channelId] }), ...(from && { minId: idAt(from) }), ...(to && { maxId: idAt(to) }),
  includeNsfw: true, sortBy: 'timestamp' as never, sortOrder: 'desc' as const, limit: 25,
});
/** Everything one member wrote, the newest first, from Discord's own search. */
async function* writtenBy(guild: Guild, userId: string, channelId: string | null, range: Range) {
  let maxId = range.to ? idAt(range.to) : undefined;
  for (;;) {
    const { messages } = await guild.searchMessages({ ...query(userId, channelId, range), ...(maxId && { maxId }) });
    if (!messages.size) return;
    // Discord looks for the author already. Deleting someone else's would be unforgivable.
    yield [...messages.values()].filter((m) => m.author.id === userId);
    const oldest = [...messages.keys()].reduce((a, b) => (BigInt(a) < BigInt(b) ? a : b));
    if (maxId && BigInt(oldest) >= BigInt(maxId)) return;
    maxId = oldest;
  }
}

/** Purges that are running, by server. A long one can be stopped. */
const running = new Map<string, { isStopped: boolean }>();
const stopButton = () => new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('moderation:stop:purge').setLabel('Stop').setStyle(ButtonStyle.Secondary));

type Answerable = ChatInputCommandInteraction<'cached'> | MessageComponentInteraction<'cached'>;
/** Deletes what it is given until there is no more. where: what to call it in the log. */
async function work(desk: Desk, interaction: Answerable, pages: AsyncIterable<Message<true>[]>, { where, who, channelId }: { where: string; who?: User; channelId?: string }) {
  const { guild, member: by } = interaction;
  if (running.has(guild.id)) throw new FormError('Another purge is running in this server. Wait until it is done, or stop it.', 'Already Purging');
  const job = { isStopped: false };
  running.set(guild.id, job);
  // Discord only lets the answer change for 15 minutes. After that, the log says how it went.
  const say = (message: object) => interaction.editReply(message).catch(() => {});
  let [deleted, failed, told] = [0, 0, Date.now()];
  let problem: unknown = null;
  const done = async (channel: string, ids: string[]) => {
    await erase(guild, channel, ids).then(() => (deleted += ids.length), (error) => ((failed += ids.length), (problem = error)));
    if (Date.now() - told < pace.ms) return;
    told = Date.now();
    await say({ ...notice(desk.store, guild.id, `${counted(deleted)} deleted so far. Messages older than two weeks can only be deleted one at a time, so this can take a while.`, { title: 'Purging' }), components: [stopButton()] });
  };
  try {
    // Discord deletes up to 100 at once, but the search finds 25 at a time.
    let waiting: Message<true>[] = [];
    const flush = async () => {
      const ready = waiting;
      waiting = [];
      for (const [channel, messages] of Map.groupBy(ready, (m) => m.channelId)) {
        const thread = messages[0].channel;
        // Nothing can be deleted in an archived thread.
        const isArchived = thread?.isThread() && thread.archived;
        if (isArchived) await thread.setArchived(false).catch(() => {});
        const isOld = (m: Message) => Date.now() - m.createdTimestamp > 13 * DAY;
        const recent = messages.filter((m) => !isOld(m)).map((m) => m.id);
        if (recent.length && !job.isStopped) await done(channel, recent);
        for (const m of messages.filter(isOld)) if (!job.isStopped) await done(channel, [m.id]);
        if (isArchived) await thread.setArchived(true).catch(() => {});
      }
    };
    for await (const page of pages) {
      const allowed = page.filter((m) => mayIn(desk, by, m.channel));
      failed += page.length - allowed.length;
      waiting.push(...allowed);
      if (waiting.length >= 100) await flush();
      if (job.isStopped) break;
    }
    await flush();
  } catch (error) {
    problem = error;
  } finally {
    running.delete(guild.id);
  }
  if (problem) fail('moderation', `A purge didn't get everything in ${guild.name}`, problem);
  const rest = [failed && `${counted(failed)} couldn't be deleted.`, job.isStopped && 'It was stopped.', problem && !failed && "Discord stopped answering, so some may be left. Use the command again to continue."].filter(Boolean).join(' ');
  if (deleted) log(desk.store, guild, 'moderation', { title: 'Messages Purged', action: [[counted(deleted), where].filter(Boolean).join(' '), `By <@${by.id}>`, rest].filter(Boolean).join('\n'), who, channelId });
  const text = [deleted ? `${counted(deleted)} deleted.` : 'No messages were deleted.', rest].filter(Boolean).join(' ');
  await say(rest ? failure(deleted ? 'Not Everything Was Deleted' : 'Nothing Deleted', text) : deleted ? success('Messages Purged', text) : failure('Nothing Deleted', 'There are no messages to delete.'));
}

/** Nobody clears away what someone above them wrote. */
async function requireBelow(by: GuildMember, user: User) {
  const { guild } = by;
  if (user.id === by.id || user.bot || by.id === guild.ownerId) return;
  const target = await guild.members.fetch({ user: user.id }).catch(() => null);
  if (user.id === guild.ownerId || (target && by.roles.highest.comparePositionTo(target.roles.highest) <= 0)) throw new FormError(`${target?.displayName ?? user.displayName}'s highest role is the same as yours, or above it.`, 'Higher Role');
}

export async function purge(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const { guild, member, options } = interaction;
  requireMay(desk, 'purge', member);
  const range = rangeOf(interaction, desk);
  const picked = options.getChannel('channel');
  if (options.getSubcommand() === 'messages') {
    const amount = options.getInteger('amount');
    if (!amount && !range.from) throw new FormError('Enter an **amount**, or a time for **since**.', 'How Many?');
    const channel = requireIn(desk, member, picked ?? interaction.channel);
    await interaction.deferReply({ flags: desk.settings.hidden ? MessageFlags.Ephemeral : undefined });
    return work(desk, interaction, latest(channel, range, amount ?? MOST, interaction.id), { where: range.from || range.to ? spoken(range) : '', channelId: channel.id });
  }
  const user = options.getUser('member', true);
  if (picked) requireIn(desk, member, picked);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await requireBelow(member, user);
  const { totalResults } = await guild.searchMessages({ ...query(user.id, picked?.id ?? null, range), limit: 1, retryIfIndexNotYetAvailable: false }).catch((error) => {
    if (error?.code === 'SearchIndexNotYetAvailable') throw new FormError('Discord is still preparing its search for this server. Try again in a few minutes.', 'Try Again Later');
    fail('moderation', `Couldn't search in ${guild.name}`, error);
    throw new FormError("Discord rejected the search. The bot needs Read Message History, and its owner has to turn on the Message Content Intent.", 'Search Not Available');
  });
  if (!totalResults) throw new FormError(`Discord's search found no messages by ${user} ${spoken(range)}${picked ? ` in ${picked}` : ''}.`, 'No Messages Found');
  // Nothing can bring these back, so it asks first.
  const id = ['moderation:purge', user.id, picked?.id ?? '', ...[range.from, range.to].map((at) => (at ? Math.floor(at / 1000) : ''))].join(':');
  const yes = new ButtonBuilder().setCustomId(id).setLabel('Delete Messages').setStyle(ButtonStyle.Danger);
  return interaction.editReply({
    ...notice(desk.store, guild.id, `Delete about ${counted(totalResults)} by ${user} in ${picked ?? 'every channel'}, ${spoken(range)}? This can't be undone.`, { title: 'Purge Messages' }),
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(yes)],
  });
}

/** The button that confirms it. */
export async function confirmPurge(interaction: MessageComponentInteraction<'cached'>, desk: Desk, userId: string, channelId: string, from: string, to: string) {
  const { guild, member } = interaction;
  requireMay(desk, 'purge', member);
  if (channelId) requireIn(desk, member, guild.channels.cache.get(channelId));
  const user = await guild.client.users.fetch(userId);
  await requireBelow(member, user);
  const range = { from: Number(from) * 1000 || null, to: Number(to) * 1000 || null };
  if (running.has(guild.id)) throw new FormError('Another purge is running in this server. Wait until it is done, or stop it.', 'Already Purging');
  await interaction.update({ ...notice(desk.store, guild.id, 'Deleting messages.', { title: 'Purging' }), components: [stopButton()] });
  await work(desk, interaction, writtenBy(guild, userId, channelId || null, range), { where: `by this member ${spoken(range)}${channelId ? '' : ', in every channel'}`, who: user, channelId: channelId || undefined });
}

export async function stopPurge(interaction: MessageComponentInteraction<'cached'>, desk: Desk) {
  requireMay(desk, 'purge', interaction.member);
  const job = running.get(interaction.guildId);
  if (job) job.isStopped = true;
  await interaction.update({ ...notice(desk.store, interaction.guildId, job ? 'Stopping.' : 'This purge is over.', { title: 'Purging' }), components: [] });
}
