import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  OverwriteType,
  PermissionFlagsBits,
  PermissionsBitField,
  SnowflakeUtil,
  StringSelectMenuBuilder,
  type Guild,
  type GuildMember,
  type MessageActionRowComponentBuilder,
  type OverwriteData,
  type TextChannel,
  type VoiceChannel,
} from 'discord.js';
import { success } from '../../core/interactions.ts';
import { editChannel, LATE, reach } from '../../core/channels.ts';
import { colorOf } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import { log, logFailure } from '../../core/log.ts';
import { isStaff, staffOf } from '../../core/staff.ts';
import { inTurn } from '../../core/turns.ts';
import type { Settings, Store } from '../../core/store.ts';
import { voices, type Overwrite, type Voice } from './data.ts';
import { ACCESS, type Creator, type VoiceSettings } from './settings.ts';

export interface Desk {
  settings: VoiceSettings;
  store: Store;
  guild: Guild;
}

const { ViewChannel, Connect, ManageChannels, MoveMembers, SendMessages, SendMessagesInThreads, CreatePublicThreads, CreatePrivateThreads, EmbedLinks, ReadMessageHistory } = PermissionFlagsBits;
const JOIN = ViewChannel | Connect;
/** What the bot needs for itself, also in a channel that is hidden from everyone. */
const RUN = JOIN | ManageChannels | MoveMembers | SendMessages | EmbedLinks | ReadMessageHistory;
/** Every way to write in a text channel. */
const WRITE = SendMessages | SendMessagesInThreads | CreatePublicThreads | CreatePrivateThreads;
/** What letting someone in, closing the channel and blocking someone come down to. */
const RULES = {
  voice: { enter: JOIN, locked: Connect, hidden: JOIN, block: Connect },
  text: { enter: ViewChannel | ReadMessageHistory | SendMessages | SendMessagesInThreads, locked: WRITE, hidden: ViewChannel | WRITE, block: ViewChannel },
};

type Room = VoiceChannel | TextChannel;
const isText = (channel: Room): channel is TextChannel => channel.type === ChannelType.GuildText;
export const limitOf = (channel: Room) => (isText(channel) ? 0 : channel.userLimit);

export const channelOf = (guild: Guild, id: string | undefined) => {
  const channel = guild.channels.cache.get(id ?? '');
  return channel?.type === ChannelType.GuildVoice || channel?.type === ChannelType.GuildText ? channel : undefined;
};

/** Someone the bot doesn't know yet counts as a person: better an empty channel for a moment than one deleted around them. */
export const peopleIn = (guild: Guild, channelId: string) => guild.voiceStates.cache.filter((v) => v.channelId === channelId && !v.member?.user.bot);
export const isIn = (guild: Guild, userId: string, channelId: string) => guild.voiceStates.cache.get(userId)?.channelId === channelId;

/** How many hours without a message a text channel gets. Its creator channel may be gone by now. */
const hoursOf = ({ settings }: Desk, creatorId: string) => settings.creators.find((c) => c.id === creatorId)?.idle ?? 24;
/** When someone last wrote there, also in a thread. */
const lastWord = (channel: TextChannel) => Math.max(...[channel, ...(channel.threads?.cache.values() ?? [])].map((c) => SnowflakeUtil.timestampFrom(c.lastMessageId ?? c.id)));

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
export function overwrites({ guild, store }: Desk, voice: Pick<Voice, 'base' | 'choices' | 'owner_id'>) {
  const { access, invited, removed, text } = voice.choices;
  const rules = RULES[text ? 'text' : 'voice'];
  const shut = access === 'open' ? 0n : rules[access];
  return permissionsFrom(guild, voice.base, shut, (add) => {
    for (const id of staffOf(store, guild.id)) if (guild.roles.cache.has(id)) add(id, OverwriteType.Role, rules.enter);
    for (const id of invited) add(id, OverwriteType.Member, rules.enter);
    for (const id of removed) {
      const member = guild.members.cache.get(id);
      // They may have become staff since.
      if (!member || !isStaff(store, member)) add(id, OverwriteType.Member, 0n, rules.block);
    }
    add(voice.owner_id, OverwriteType.Member, rules.enter);
  });
}

/** The controls, posted in the channel's own chat. */
export function panel(desk: Desk, voice: Pick<Voice, 'channel_id' | 'owner_id' | 'creator_id' | 'choices'>, limit: number, isHere = isIn(desk.guild, voice.owner_id, voice.channel_id)) {
  const { guild, settings, store } = desk;
  const id = (action: string) => `tempvoice:${action}:${voice.channel_id}`;
  const button = (action: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id(action)).setLabel(label).setStyle(style);
  const row = (...parts: MessageActionRowComponentBuilder[]) => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...parts);
  const { access, text } = voice.choices;
  // Nobody is ever in a text channel, or out of it.
  const ownerIsHere = text || isHere;
  const hours = hoursOf(desk, voice.creator_id);
  const end = text ? `after ${hours === 1 ? 'an hour' : `${hours} hours`} without a message` : 'when everyone has left';
  const who = text ? 'Who Can Write' : 'Who Can Join';
  const embed = new EmbedBuilder()
    .setTitle('Channel Controls')
    .setDescription(ownerIsHere ? `This channel belongs to <@${voice.owner_id}>. It is deleted ${end}.` : `<@${voice.owner_id}> has left. Anyone here can claim this channel.`)
    .setColor(colorOf(store, guild.id))
    .addFields(
      { name: who, value: ACCESS.find((a) => a.value === access)!.label, inline: true },
      ...(text ? [] : [{ name: 'Member Limit', value: limit ? String(limit) : 'None', inline: true }]),
    );
  const menu = new StringSelectMenuBuilder()
    .setCustomId(id('access'))
    .setPlaceholder(who)
    .addOptions(ACCESS.map(({ value, label, description }) => ({ value, label, description: text ? description.replace('join', 'write') : description, default: value === access })));
  const canKick = settings.kick && !text;
  return {
    embeds: [embed],
    components: [
      ...(settings.guard ? [row(menu)] : []),
      ...(settings.guard || canKick
        ? [row(...(settings.guard ? [button('invite', 'Invite')] : []), ...(canKick ? [button('kick', 'Kick')] : []), ...(settings.guard ? [button('remove', 'Block')] : []))]
        : []),
      row(
        ...(settings.rename ? [button('rename', 'Rename')] : []),
        ...(settings.resize && !text ? [button('limit', 'Member Limit')] : []),
        ...(ownerIsHere ? [button('transfer', 'Transfer')] : [button('claim', 'Claim Channel', ButtonStyle.Success)]),
        ...(text ? [button('delete', 'Delete', ButtonStyle.Danger)] : []),
      ),
    ],
  };
}

/** Brings the posted controls up to date. */
export async function refresh(desk: Desk, channelId: string) {
  const voice = voices(desk.store).get(channelId);
  const channel = channelOf(desk.guild, channelId);
  // Without its controls, a channel still works, and /voice shows them.
  if (voice?.panel_id && channel) await channel.messages.edit(voice.panel_id, panel(desk, voice, limitOf(channel))).catch(() => {});
}

export const note = ({ settings, store, guild }: Desk, title: string, who: GuildMember | string | null, channelId?: string, action?: string) =>
  log(store, guild, 'tempvoice', { title, who, channelId, action });

const isGone = (error: any) => error?.code === 10003;
/** For the log. */
export const kindOf = ({ choices }: Pick<Voice, 'choices'>) => (choices.text ? 'Text' : 'Voice');

/** A new channel for someone, with its record. */
async function make({ settings, store, guild }: Desk, creator: Creator, home: Room, member: GuildMember) {
  const data = voices(store);
  const taken = new Set(data.inGuild(guild.id).filter((v) => v.creator_id === creator.id).map((v) => v.number));
  let number = 1;
  while (taken.has(number)) number++;
  // Nobody can write in a creator channel for text, so its category is what counts.
  const base = !isText(home) ? permissionsOf(home) : home.parent ? permissionsOf(home.parent) : [];
  const voice = { owner_id: member.id, base, choices: { access: creator.access as Voice['choices']['access'], invited: [], removed: [], ...(isText(home) && { text: true as const }) } };
  const channel = await guild.channels.create({
    name: fill(creator.channelName, { username: member.displayName, number: String(number) }, 100).trim() || `Channel ${number}`,
    parent: home.parentId,
    nsfw: home.nsfw,
    permissionOverwrites: overwrites({ settings, store, guild }, voice),
    ...(isText(home) ? { type: ChannelType.GuildText as const } : {
      type: ChannelType.GuildVoice as const,
      bitrate: Math.min(home.bitrate, guild.maximumBitrate),
      userLimit: creator.limit,
      rtcRegion: home.rtcRegion ?? undefined,
      videoQualityMode: home.videoQualityMode ?? undefined,
    }),
  });
  const made: Voice = { ...voice, channel_id: channel.id, guild_id: guild.id, creator_id: creator.id, panel_id: null, number, created_at: Date.now() };
  data.add(made);
  note({ settings, store, guild }, `${kindOf(made)} Channel Created`, member, channel.id);
  return { made, channel: channel as Room };
}

/** The controls, as its first message. The channel is fine without them. */
async function postPanel(desk: Desk, made: Voice, channel: Room, member: GuildMember) {
  const sent = await channel.send(panel(desk, made, limitOf(channel), true)).catch((error) => {
    if (!isGone(error)) logFailure(desk.store, desk.guild, 'tempvoice', error, { who: member, channelId: channel.id });
  });
  if (sent) voices(desk.store).setPanel(channel.id, sent.id);
}

/** Makes a text channel for whoever pressed the button. One each: whoever still has one is sent there. */
export async function openText(desk: Desk, creator: Creator, home: TextChannel, member: GuildMember) {
  const own = voices(desk.store).inGuild(desk.guild.id).find((v) => v.choices.text && v.creator_id === creator.id && v.owner_id === member.id && channelOf(desk.guild, v.channel_id));
  if (own) return success('Channel Already Open', `Your channel is <#${own.channel_id}>.`);
  const { made, channel } = await make(desk, creator, home, member);
  await postPanel(desk, made, channel, member);
  return success('Channel Created', `Your channel is <#${channel.id}>.`);
}

/** Makes a channel for someone in a creator channel and moves them there. */
export async function open(desk: Desk, creator: Creator, home: VoiceChannel, member: GuildMember) {
  const { guild } = desk;
  // One each: whoever still has one goes back to it. An empty one is about to be deleted.
  const own = voices(desk.store).inGuild(guild.id).find((v) => !v.choices.text && v.owner_id === member.id && channelOf(guild, v.channel_id) && peopleIn(guild, v.channel_id).size);
  if (own) return void (await member.voice.setChannel(own.channel_id));

  const { made, channel } = await make(desk, creator, home, member);
  try {
    // Gone again, or already somewhere else.
    if (!isIn(guild, member.id, home.id)) return await close(desk, channel.id);
    await member.voice.setChannel(channel as VoiceChannel);
  } catch (error) {
    await close(desk, channel.id);
    throw error;
  }
  await postPanel(desk, made, channel, member);
}

/** Deletes a temporary channel, unless it is still in use. by: who wants it gone all the same. */
export const close = (desk: Desk, channelId: string, by?: GuildMember) =>
  inTurn(channelId, async () => {
    const { store, guild } = desk;
    const data = voices(store);
    const voice = data.get(channelId);
    const channel = channelOf(guild, channelId);
    if (!voice) return;
    const isUsed = channel && isText(channel) ? Date.now() - lastWord(channel) < hoursOf(desk, voice.creator_id) * 3_600_000 : peopleIn(guild, channelId).size > 0;
    if (isUsed && !by) return;
    await channel?.delete(by ? `Deleted by ${by.user.username}` : 'No longer used').catch((error) => {
      if (!isGone(error)) throw error;
    });
    data.drop(channelId);
    note(desk, `${kindOf(voice)} Channel Deleted`, by ?? voice.owner_id, undefined, channel?.name);
  });

/** A creator channel was deleted in Discord, so its entry on the website goes too. Otherwise the bot would make it again. */
export function forgetCreator(desk: Desk, { creator_id, channel_id }: { creator_id: string; channel_id: string }) {
  const { settings, store, guild } = desk;
  const data = voices(store);
  data.dropCreator(channel_id);
  const creator = settings.creators.find((c) => c.id === creator_id);
  if (!creator) return;
  store.save(guild.id, { id: 'tempvoice' }, { enabled: true, settings: { ...settings, creators: settings.creators.filter((c) => c !== creator) } as unknown as Settings });
  note(desk, 'Creator Channel Deleted', null, undefined, `${creator.name} was deleted in Discord and removed from the settings`);
}

export const createButton = (id: string) => new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`tempvoice:create:${id}`).setLabel('Create Channel').setStyle(ButtonStyle.Primary));

/** Makes the creator channels in Discord match the settings. Returns what the admin should know. */
export async function publish(desk: Desk, enabled: boolean): Promise<string | undefined> {
  const { settings, store, guild } = desk;
  const data = voices(store);
  for (const { creator_id, channel_id } of data.creators(guild.id)) {
    if (settings.creators.some((c) => c.id === creator_id)) continue;
    await channelOf(guild, channel_id)?.delete('Removed on the website');
    data.dropCreator(channel_id);
  }
  /** The message with the button. */
  const post = async (channel: TextChannel, { id, prompt }: Creator) => {
    const embed = new EmbedBuilder().setDescription(prompt).setColor(colorOf(store, guild.id));
    const message = { embeds: [embed], components: [createButton(id)] };
    const old = data.prompt(channel.id);
    const kept = old && (await channel.messages.edit(old, message).catch((error) => {
      // Somebody deleted it.
      if (error?.code !== 10008) throw error;
    }));
    if (!kept) data.savePrompt(channel.id, (await channel.send(message)).id);
  };
  const made = new Map(data.creators(guild.id).map((c) => [c.creator_id, channelOf(guild, c.channel_id)]));
  // Kept, because their place and permissions in Discord would be lost.
  if (!enabled) return [...made.values()].some(Boolean) ? 'Saved. Creator channels stay in the server, but are inactive until the module is installed again.' : undefined;
  if (!settings.creators.length) return 'Saved. Add a creator channel to get started.';

  let isLate = false;
  let lost = 0n;
  for (const creator of settings.creators) {
    const { id, name, category } = creator;
    const wantsText = creator.kind === 'text';
    let channel = made.get(id);
    // A channel can't become one of the other kind.
    if (channel && isText(channel) !== wantsText) {
      data.dropCreator(channel.id);
      await channel.delete('Changed on the website');
      channel = undefined;
    }
    if (!channel) {
      const parent = guild.channels.cache.get(category ?? '');
      const base = parent?.type === ChannelType.GuildCategory ? permissionsOf(parent) : [];
      const fresh = await guild.channels.create({ name, type: wantsText ? ChannelType.GuildText : ChannelType.GuildVoice, parent: category, permissionOverwrites: permissionsFrom(guild, base, wantsText ? WRITE : 0n) });
      data.saveCreator(guild.id, id, fresh.id);
      if (wantsText) await post(fresh as unknown as TextChannel, creator);
      continue;
    }
    if (isText(channel)) await post(channel, creator);
    else for (const o of permissionsOf(channel)) lost |= (BigInt(o.allow) | BigInt(o.deny)) & ~reach(guild);
    // Discord writes the names of text channels its own way.
    const written = wantsText ? name.toLowerCase().replace(/\s+/g, '-') : name;
    if (channel.name === written && (!category || channel.parentId === category)) continue;
    isLate = (await editChannel(channel, name, category)) || isLate;
  }
  if (lost & PermissionsBitField.All) return `Saved, but new channels can't copy permissions that the bot doesn't have: ${new PermissionsBitField(lost & PermissionsBitField.All).toArray().join(', ').replace(/(?<=[a-z])(?=[A-Z])/g, ' ')}.`;
  if (isLate) return LATE;
}
