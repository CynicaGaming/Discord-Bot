// /lock, /unlock and /slowmode.
import { MessageFlags, OverwriteType, PermissionFlagsBits, type ChatInputCommandInteraction, type Client, type Guild, type GuildBasedChannel, type GuildChannel, type GuildMember, type PermissionsString } from 'discord.js';
import { notice } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { log, logFailure } from '../../core/log.ts';
import { hasPowers } from '../../core/roles.ts';
import { staffOf } from '../../core/staff.ts';
import type { Store } from '../../core/store.ts';
import { DAY, HOUR, inWords } from '../../core/time.ts';
import { inTurn } from '../../core/turns.ts';
import { lengthOf, requireMay, type Desk } from './act.ts';

/** before: what the channel's permissions were, to put them back. */
export const lockTable = `
  CREATE TABLE IF NOT EXISTS channel_lock (
    channel_id TEXT PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    before     TEXT NOT NULL,
    until      INTEGER
  )`;

const locks = ({ db }: Store) => ({
  get: (channelId: string) => db.prepare('SELECT guild_id, before FROM channel_lock WHERE channel_id = ?').get(channelId) as { guild_id: string; before: string } | undefined,
  add: (guildId: string, channelId: string, before: Before[], until: number | null) => void db.prepare('INSERT INTO channel_lock VALUES (?, ?, ?, ?)').run(channelId, guildId, JSON.stringify(before), until),
  drop: (channelId: string) => void db.prepare('DELETE FROM channel_lock WHERE channel_id = ?').run(channelId),
  due: (now: number) => db.prepare('SELECT guild_id AS guildId, channel_id AS channelId FROM channel_lock WHERE until <= ?').all(now) as { guildId: string; channelId: string }[],
});

const WRITING = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads'] as const satisfies PermissionsString[];
type Writing = Record<(typeof WRITING)[number], boolean | null>;
/** isNew: there were no permissions for it, so unlocking removes them again. */
type Before = { id: string; type: OverwriteType; isNew: boolean; allows: Writing };
const all = (value: boolean | null) => Object.fromEntries(WRITING.map((p) => [p, value])) as Writing;

const isGone = (error: any) => [10003, 10007, 10009, 10011, 10013].includes(error?.code);
/** Goes on after one that fails, so that as much as possible is put back. */
async function restore(channel: GuildChannel, before: Before[], reason: string) {
  let problem: unknown = null;
  for (const { id, type, isNew, allows } of before) {
    await (isNew ? channel.permissionOverwrites.delete(id, reason) : channel.permissionOverwrites.edit(id, allows, { type, reason })).catch((error) => {
      if (!isGone(error)) problem = error;
    });
  }
  if (problem) throw problem;
}

/** The channel a command is about, if the moderator and the bot can manage it. */
function channelOf({ settings }: Desk, { options, channel, member }: ChatInputCommandInteraction<'cached'>, needed: PermissionsString) {
  const found = (options.getChannel('channel') ?? channel) as GuildBasedChannel | null;
  if (!found || found.isThread()) throw new FormError('This works in channels, not in threads.', 'Not a Channel');
  const has = found.permissionsFor(member);
  if (!has.has(PermissionFlagsBits.ViewChannel) || !(has.has(PermissionFlagsBits.ManageChannels) || settings.allowedRoles.some((id) => member.roles.cache.has(id)))) throw new FormError("You can't change this channel.", 'Permission Required');
  if (!found.permissionsFor(found.guild.members.me!).has(['ViewChannel', needed])) throw new FormError(`The bot needs ${needed === 'ManageRoles' ? 'Manage Permissions' : 'Manage Channels'} in this channel.`, 'Bot Needs Permission');
  return found as GuildChannel;
}

const rejected = (desk: Desk, guild: Guild, channelId: string) => (error: unknown) => {
  logFailure(desk.store, guild, 'moderation', error, { channelId });
  throw new FormError("Discord rejected this action. Check the bot's permissions.", 'Nothing Was Done');
};
/** What everyone in the channel reads. It may not let the bot post, which changes nothing. */
const tellAll = async (desk: Desk, channel: GuildChannel, title: string, text: string) => {
  if (channel.isSendable()) await channel.send(notice(desk.store, channel.guildId, text, { title })).catch(() => {});
};

export async function lock(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const { guild, member: by, options } = interaction;
  const { settings, store } = desk;
  requireMay(desk, 'lock', by);
  const channel = channelOf(desk, interaction, 'ManageRoles');
  const length = lengthOf(options.getString('length'), 365 * DAY);
  const reason = options.getString('reason')?.trim() ?? '';
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await inTurn(`lock ${channel.id}`, async () => {
    if (locks(store).get(channel.id)) throw new FormError(`${channel} is already locked. Use \`/unlock\` to open it.`, 'Already Locked');
    const overwrites = channel.permissionOverwrites.cache;
    const chosen = [...settings.allowedRoles, ...staffOf(store, guild.id)];
    /** Roles of those who keep order. They go on writing. */
    const roleIds = [...guild.roles.cache.values()].filter((role) => role.id !== guild.id && !role.managed && (chosen.includes(role.id) || role.permissions.has('ManageMessages'))).map((role) => role.id);
    const helps = (id: string) => roleIds.includes(id) || hasPowers(guild.roles.cache.get(id)?.permissions.bitfield ?? 0n);
    // Whoever is let in by a role or by name would still be able to write.
    const open = [...overwrites.values()].filter((o) => o.id !== guild.id && o.id !== guild.client.user.id && WRITING.some((p) => o.allow.has(p)) && !(o.type === OverwriteType.Role && helps(o.id)));
    const changes = [
      // First, or the bot and the moderators would be locked out too.
      { id: guild.client.user.id, type: OverwriteType.Member, to: true },
      ...roleIds.map((id) => ({ id, type: OverwriteType.Role, to: true })),
      ...open.map(({ id, type }) => ({ id, type, to: null })),
      { id: guild.id, type: OverwriteType.Role, to: false },
    ];
    const before: Before[] = changes.map(({ id, type }) => {
      const now = overwrites.get(id);
      return { id, type, isNew: !now, allows: Object.fromEntries(WRITING.map((p) => [p, now?.allow.has(p) ? true : now?.deny.has(p) ? false : null])) as Writing };
    });
    const why = `${by.user.username}: ${reason || 'Locked'}`.slice(0, 500);
    // Saved first: should the bot stop halfway, /unlock can still put everything back.
    locks(store).add(guild.id, channel.id, before, length && Date.now() + length);
    try {
      for (const { id, type, to } of changes) await channel.permissionOverwrites.edit(id, all(to), { type, reason: why });
    } catch (error) {
      await restore(channel, before, 'Lock failed').then(() => locks(store).drop(channel.id), () => {});
      rejected(desk, guild, channel.id)(error);
    }
  });
  log(store, guild, 'moderation', { title: 'Channel Locked', level: 'warning', action: [length && `For ${inWords(length)}`, `By <@${by.id}>`, reason && `Reason: ${reason}`].filter(Boolean).join('\n'), channelId: channel.id });
  await tellAll(desk, channel, 'Channel Locked', ["Members can't write here for now.", reason && `**Reason:** ${reason}`, length && `**Opens:** <t:${Math.floor((Date.now() + length) / 1000)}:R>`].filter(Boolean).join('\n'));
  return interaction.editReply(success('Channel Locked', `${channel} is locked${length ? ` for ${inWords(length)}` : ''}.`));
}

/** by: null when the time is up. */
const open = (desk: Desk, channel: GuildChannel, by: GuildMember | null) =>
  inTurn(`lock ${channel.id}`, async () => {
    const found = locks(desk.store).get(channel.id);
    if (!found) throw new FormError(`${channel} wasn't locked with \`/lock\`.`, 'Not Locked');
    await restore(channel, JSON.parse(found.before), by ? `${by.user.username}: Unlocked` : 'The lock was temporary');
    locks(desk.store).drop(channel.id);
    log(desk.store, channel.guild, 'moderation', { title: 'Channel Unlocked', action: by ? `By <@${by.id}>` : 'The lock was temporary', channelId: channel.id });
    await tellAll(desk, channel, 'Channel Unlocked', 'Everyone can write here again.');
  });

export async function unlock(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  requireMay(desk, 'unlock', interaction.member);
  const channel = channelOf(desk, interaction, 'ManageRoles');
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await open(desk, channel, interaction.member).catch((error) => {
    if (error instanceof FormError) throw error;
    rejected(desk, interaction.guild, channel.id)(error);
  });
  return interaction.editReply(success('Channel Unlocked', `Everyone can write in ${channel} again.`));
}

/** Opens channels whose time is up, also while the module is off: everyone there was told when. */
export async function openDue(client: Client<true>, store: Store, settingsOf: (guildId: string) => Desk['settings'], now = Date.now()) {
  for (const { guildId, channelId } of locks(store).due(now)) {
    const guild = client.guilds.cache.get(guildId);
    // During an outage the server is hidden for a while. Try again later.
    if (guild && !guild.available) continue;
    const channel = guild?.channels.cache.get(channelId) as GuildChannel | undefined;
    if (!channel) {
      locks(store).drop(channelId);
      continue;
    }
    await open({ settings: settingsOf(guildId), store }, channel, null).catch((error) => {
      // Without permission it stays locked until someone uses /unlock. Anything else may pass, so it is tried again.
      if (error?.code === 50001 || error?.code === 50013) store.db.prepare('UPDATE channel_lock SET until = NULL WHERE channel_id = ?').run(channelId);
      logFailure(store, guild!, 'moderation', error, { channelId });
    });
  }
}

export async function slowmode(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const { guild, member: by, options } = interaction;
  requireMay(desk, 'slowmode', by);
  const channel = channelOf(desk, interaction, 'ManageChannels');
  const typed = options.getString('length', true).trim();
  const length = /^(0[smh]?|off)$/i.test(typed) ? 0 : (lengthOf(typed, 6 * HOUR) ?? 0);
  await interaction.deferReply({ flags: desk.settings.hidden ? MessageFlags.Ephemeral : undefined });
  await channel.edit({ rateLimitPerUser: Math.round(length / 1000), reason: by.user.username }).catch(rejected(desk, guild, channel.id));
  const said = length ? `Members can send one message every ${inWords(length)}` : 'Slowmode is off';
  log(desk.store, guild, 'moderation', { title: 'Slowmode Changed', action: `${said}\nBy <@${by.id}>`, channelId: channel.id });
  return interaction.editReply(success(length ? 'Slowmode On' : 'Slowmode Off', `${said} in ${channel}.`));
}
