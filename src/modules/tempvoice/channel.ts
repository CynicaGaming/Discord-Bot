import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  OverwriteType,
  PermissionFlagsBits,
  PermissionsBitField,
  StringSelectMenuBuilder,
  type Guild,
  type GuildMember,
  type MessageActionRowComponentBuilder,
  type OverwriteData,
  type VoiceChannel,
} from 'discord.js';
import { fill } from '../../core/fill.ts';
import { log, logFailure } from '../../core/log.ts';
import { hasWords } from '../../core/messages.ts';
import { inTurn } from '../../core/turns.ts';
import type { Settings, Store } from '../../core/store.ts';
import { voices, type Overwrite, type Voice } from './data.ts';
import { ACCESS, type Creator, type VoiceSettings } from './settings.ts';

export interface Desk {
  settings: VoiceSettings;
  store: Store;
  guild: Guild;
}

const { Administrator, ViewChannel, Connect, ManageChannels, ManageRoles, MoveMembers, SendMessages, EmbedLinks, ReadMessageHistory } = PermissionFlagsBits;
const JOIN = ViewChannel | Connect;
/** What the bot needs for itself, also in a channel that is hidden from everyone. */
const RUN = JOIN | ManageChannels | MoveMembers | SendMessages | EmbedLinks | ReadMessageHistory;

export const isStaff = (settings: VoiceSettings, member: GuildMember) => member.permissions.has(Administrator) || settings.staff.some((id) => member.roles.cache.has(id));

export const channelOf = (guild: Guild, id: string | undefined) => {
  const channel = guild.channels.cache.get(id ?? '');
  return channel?.type === ChannelType.GuildVoice ? channel : undefined;
};

/** Someone the bot doesn't know yet counts as a person: better an empty channel for a moment than one deleted around them. */
export const peopleIn = (guild: Guild, channelId: string) => guild.voiceStates.cache.filter((v) => v.channelId === channelId && !v.member?.user.bot);
export const isIn = (guild: Guild, userId: string, channelId: string) => guild.voiceStates.cache.get(userId)?.channelId === channelId;

/** Discord only lets a bot hand out, or take away, permissions that it has itself. */
export function reach(guild: Guild) {
  const { permissions } = guild.members.me!;
  return permissions.has(Administrator) ? PermissionsBitField.All : permissions.bitfield & ~ManageRoles;
}

export const permissionsOf = (channel: { permissionOverwrites: VoiceChannel['permissionOverwrites'] }): Overwrite[] =>
  channel.permissionOverwrites.cache.map(({ id, type, allow, deny }) => ({ id, type, allow: String(allow.bitfield), deny: String(deny.bitfield) }));

/** Permissions copied from another channel, changed by `more`. The bot itself always keeps what it needs. */
export function permissionsFrom(guild: Guild, base: Overwrite[], shut = 0n, more: (add: (id: string, type: OverwriteType, allow: bigint, deny?: bigint) => void) => void = () => {}): OverwriteData[] {
  const list = new Map<string, { id: string; type: OverwriteType; allow: bigint; deny: bigint }>();
  const add = (id: string, type: OverwriteType, allow: bigint, deny = 0n) => {
    const old = list.get(id) ?? { allow: 0n, deny: 0n };
    list.set(id, { id, type, allow: (old.allow & ~deny) | allow, deny: (old.deny & ~allow) | deny });
  };
  // A role that was let in by name would still get into a channel that is closed to everyone.
  for (const o of base) if (o.type === OverwriteType.Member || guild.roles.cache.has(o.id)) add(o.id, o.type, BigInt(o.allow) & ~shut, BigInt(o.deny));
  if (shut) add(guild.id, OverwriteType.Role, 0n, shut);
  more(add);
  add(guild.client.user.id, OverwriteType.Member, RUN);
  const mine = reach(guild);
  return [...list.values()].map((o) => ({ ...o, allow: o.allow & mine, deny: o.deny & mine }));
}

/** Who can do what in a temporary channel, worked out from its record alone, so the two can't drift apart. */
export function overwrites({ guild, settings }: Desk, voice: Pick<Voice, 'base' | 'choices' | 'owner_id'>) {
  const { access, invited, removed } = voice.choices;
  const shut = { open: 0n, locked: Connect, hidden: JOIN }[access];
  return permissionsFrom(guild, voice.base, shut, (add) => {
    for (const id of settings.staff) if (guild.roles.cache.has(id)) add(id, OverwriteType.Role, JOIN);
    for (const id of invited) add(id, OverwriteType.Member, JOIN);
    for (const id of removed) {
      const member = guild.members.cache.get(id);
      // They may have become staff since.
      if (!member || !isStaff(settings, member)) add(id, OverwriteType.Member, 0n, Connect);
    }
    add(voice.owner_id, OverwriteType.Member, JOIN);
  });
}

/** The controls, posted in the channel's own chat. */
export function panel({ guild, settings }: Desk, voice: Pick<Voice, 'channel_id' | 'owner_id' | 'choices'>, limit: number, ownerIsHere = isIn(guild, voice.owner_id, voice.channel_id)) {
  const id = (action: string) => `tempvoice:${action}:${voice.channel_id}`;
  const button = (action: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id(action)).setLabel(label).setStyle(style);
  const row = (...parts: MessageActionRowComponentBuilder[]) => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...parts);
  const { access } = voice.choices;
  const embed = new EmbedBuilder()
    .setTitle('Channel Controls')
    .setDescription(ownerIsHere ? `This channel belongs to <@${voice.owner_id}>. It is deleted when everyone has left.` : `<@${voice.owner_id}> has left. Anyone here can claim this channel.`)
    .setColor(0xf2b84b)
    .addFields(
      { name: 'Who Can Join', value: ACCESS.find((a) => a.value === access)!.label, inline: true },
      { name: 'Member Limit', value: limit ? String(limit) : 'None', inline: true },
    );
  const menu = new StringSelectMenuBuilder()
    .setCustomId(id('access'))
    .setPlaceholder('Who Can Join')
    .addOptions(ACCESS.map(({ value, label, description }) => ({ value, label, description, default: value === access })));
  return {
    embeds: [embed],
    components: [
      ...(settings.guard ? [row(menu)] : []),
      row(
        ...(settings.rename ? [button('rename', 'Rename')] : []),
        ...(settings.resize ? [button('limit', 'Member Limit')] : []),
        ...(settings.guard ? [button('invite', 'Invite'), button('remove', 'Remove')] : []),
        ...(ownerIsHere ? [button('transfer', 'Transfer')] : [button('claim', 'Claim Channel', ButtonStyle.Success)]),
      ),
    ],
  };
}

/** Brings the posted controls up to date. */
export async function refresh(desk: Desk, channelId: string) {
  const voice = voices(desk.store).get(channelId);
  const channel = channelOf(desk.guild, channelId);
  // Without its controls, a channel still works, and /voice shows them.
  if (voice?.panel_id && channel) await channel.messages.edit(voice.panel_id, panel(desk, voice, channel.userLimit)).catch(() => {});
}

export const note = ({ settings, store, guild }: Desk, title: string, who: GuildMember | string | null, channelId?: string, action?: string) =>
  log(store, guild, 'tempvoice', { title, who, channelId, action }, settings.log);

const isGone = (error: any) => error?.code === 10003;

/** Makes a channel for someone in a creator channel and moves them there. */
export async function open(desk: Desk, creator: Creator, home: VoiceChannel, member: GuildMember) {
  const { settings, store, guild } = desk;
  const data = voices(store);
  const live = data.inGuild(guild.id);
  // One each: whoever still has one goes back to it. An empty one is about to be deleted.
  const own = live.find((v) => v.owner_id === member.id && channelOf(guild, v.channel_id) && peopleIn(guild, v.channel_id).size);
  if (own) return void (await member.voice.setChannel(own.channel_id));

  const { name, limit, ...rest } = settings.remember ? data.remembered(guild.id, creator.id, member.id) : {};
  const choices = {
    ...(settings.rename && name && { name }),
    ...(settings.resize && limit !== undefined && { limit }),
    access: creator.access as Voice['choices']['access'],
    invited: [],
    removed: [],
    ...(settings.guard && rest),
  };
  const people = [...choices.invited, ...choices.removed];
  // Those who left the server since are dropped. If Discord doesn't answer, everyone stays on the list.
  const here = people.length ? await guild.members.fetch({ user: people }).catch(() => null) : null;
  if (here) for (const key of ['invited', 'removed'] as const) choices[key] = choices[key].filter((id) => here.has(id));

  const taken = new Set(live.filter((v) => v.creator_id === creator.id).map((v) => v.number));
  let number = 1;
  while (taken.has(number)) number++;
  const wanted = (choices.name ?? fill(creator.channelName, { username: member.displayName, number: String(number) }, 100)).trim();
  const voice = { owner_id: member.id, base: permissionsOf(home), choices };
  const channel = await guild.channels.create({
    name: wanted && !hasWords(wanted, settings.words) ? wanted : `Voice Channel ${number}`,
    type: ChannelType.GuildVoice,
    parent: home.parentId,
    bitrate: Math.min(home.bitrate, guild.maximumBitrate),
    userLimit: choices.limit ?? creator.limit,
    rtcRegion: home.rtcRegion ?? undefined,
    videoQualityMode: home.videoQualityMode ?? undefined,
    nsfw: home.nsfw,
    permissionOverwrites: overwrites(desk, voice),
  });
  const made: Voice = { ...voice, channel_id: channel.id, guild_id: guild.id, creator_id: creator.id, panel_id: null, number, created_at: Date.now() };
  data.add(made);
  note(desk, 'Voice Channel Created', member, channel.id);
  try {
    // Gone again, or already somewhere else.
    if (!isIn(guild, member.id, home.id)) return await close(desk, channel.id);
    await member.voice.setChannel(channel);
  } catch (error) {
    await close(desk, channel.id);
    throw error;
  }
  // The channel is fine without its controls.
  const sent = await channel.send(panel(desk, made, channel.userLimit, true)).catch((error) => {
    if (!isGone(error)) logFailure(store, guild, 'tempvoice', error, { who: member, channelId: channel.id }, settings.log);
  });
  if (sent) data.setPanel(channel.id, sent.id);
}

/** Deletes a temporary channel, unless someone is in it. */
export const close = (desk: Desk, channelId: string) =>
  inTurn(channelId, async () => {
    const { store, guild } = desk;
    const data = voices(store);
    const voice = data.get(channelId);
    if (!voice || peopleIn(guild, channelId).size) return;
    const channel = channelOf(guild, channelId);
    await channel?.delete('Everyone left').catch((error) => {
      if (!isGone(error)) throw error;
    });
    data.drop(channelId);
    note(desk, 'Voice Channel Deleted', voice.owner_id, undefined, channel?.name);
  });

/** A creator channel was deleted in Discord, so its entry on the website goes too. Otherwise the bot would make it again. */
export function forgetCreator(desk: Desk, { creator_id, channel_id }: { creator_id: string; channel_id: string }) {
  const { settings, store, guild } = desk;
  const data = voices(store);
  data.dropCreator(channel_id);
  const creator = settings.creators.find((c) => c.id === creator_id);
  if (!creator) return;
  data.forget(guild.id, creator_id);
  store.save(guild.id, { id: 'tempvoice' }, { enabled: true, settings: { ...settings, creators: settings.creators.filter((c) => c !== creator) } as unknown as Settings });
  note(desk, 'Creator Channel Deleted', null, undefined, `${creator.name} was deleted in Discord, so it is gone from the settings too`);
}

/** Makes the creator channels in Discord match the settings. Returns what the admin should know. */
export async function publish(desk: Desk, enabled: boolean): Promise<string | undefined> {
  const { settings, store, guild } = desk;
  const data = voices(store);
  for (const { creator_id, channel_id } of data.creators(guild.id)) {
    if (settings.creators.some((c) => c.id === creator_id)) continue;
    await channelOf(guild, channel_id)?.delete('Removed on the website');
    data.dropCreator(channel_id);
    data.forget(guild.id, creator_id);
  }
  if (!settings.remember) data.forget(guild.id);
  const made = new Map(data.creators(guild.id).map((c) => [c.creator_id, channelOf(guild, c.channel_id)]));
  // Kept, because their place and permissions in Discord would be lost.
  if (!enabled) return [...made.values()].some(Boolean) ? 'Saved. The creator channels stay in your server, but joining them does nothing while this is off.' : undefined;
  if (!settings.creators.length) return 'Saved, but nothing happens yet. Add a creator channel for members to join.';

  let isLate = false;
  let lost = 0n;
  for (const { id, name, category } of settings.creators) {
    const channel = made.get(id);
    if (!channel) {
      const parent = guild.channels.cache.get(category ?? '');
      const base = parent?.type === ChannelType.GuildCategory ? permissionsOf(parent) : [];
      data.saveCreator(guild.id, id, (await guild.channels.create({ name, type: ChannelType.GuildVoice, parent: category, permissionOverwrites: permissionsFrom(guild, base) })).id);
      continue;
    }
    for (const o of permissionsOf(channel)) lost |= (BigInt(o.allow) | BigInt(o.deny)) & ~reach(guild);
    if (channel.name === name && (!category || channel.parentId === category)) continue;
    const edit = channel.edit({ name, ...(category && { parent: category, lockPermissions: false }) });
    // Discord allows two new names in ten minutes. A third one waits, and the admin shouldn't have to.
    isLate = await Promise.race([edit.then(() => isLate), new Promise<true>((resolve) => setTimeout(resolve, 5000, true).unref())]);
  }
  if (lost & PermissionsBitField.All) return `Saved, but new channels won't have all of their creator channel's permissions. The bot can only copy those its own role has too: ${new PermissionsBitField(lost & PermissionsBitField.All).toArray().join(', ').replace(/(?<=[a-z])(?=[A-Z])/g, ' ')}.`;
  if (isLate) return 'Saved. Discord only allows two new names in ten minutes, so a creator channel gets its new name a bit later.';
}
