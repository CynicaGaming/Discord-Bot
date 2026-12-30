import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  OverwriteType,
  PermissionOverwrites,
  PermissionFlagsBits,
  type Guild,
  type GuildMember,
  type OverwriteResolvable,
  type TextChannel,
} from 'discord.js';
import { log } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { fail } from '../../core/output.ts';
import { withDefaults, type Store } from '../../core/store.ts';
import { tickets, type Ticket } from './data.ts';
import { resolve, typeById, typeFields, type TicketSettings, type TicketType } from './settings.ts';
import type { File } from './transcript.ts';

export interface Desk {
  settings: TicketSettings;
  store: Store;
  guild: Guild;
}

export const PRIORITIES = { low: '🟢 Low', normal: '🔵 Normal', high: '🟠 High', urgent: '🔴 Urgent' } as const;

export const typeOf = (settings: TicketSettings, ticket: Ticket): TicketType =>
  typeById(settings, ticket.type_id) ??
  // ownStaff with nobody in it: the deleted type may have been hidden from the server's usual staff.
  resolve(settings, { ...withDefaults(typeFields), id: ticket.type_id, name: ticket.type_name, ownStaff: true } as unknown as TicketType);

export const isStaff = (member: GuildMember, type: TicketType) =>
  member.permissions.has(PermissionFlagsBits.Administrator) || type.staff.some((id) => member.roles.cache.has(id));

export const channelOf = (guild: Guild, ticket: Ticket) => {
  const channel = guild.channels.cache.get(ticket.channel_id ?? '');
  return channel?.isTextBased() && !channel.isThread() ? (channel as TextChannel) : undefined;
};

const { ViewChannel, SendMessages, ReadMessageHistory, AttachFiles, EmbedLinks, AddReactions, ManageChannels, SendMessagesInThreads, CreatePrivateThreads, CreatePublicThreads } =
  PermissionFlagsBits;
const TALK = [ViewChannel, SendMessages, ReadMessageHistory, AttachFiles, EmbedLinks];

/**
 * Who can do what in a ticket's channel, worked out from the ticket alone. Every change goes through here,
 * so the channel can't drift from the record. Administrators see every channel, which Discord doesn't let anyone change.
 */
export function overwrites(guild: Guild, type: TicketType, ticket: Ticket): OverwriteResolvable[] {
  const role = (id: string, allow: bigint[], deny: bigint[] = []) => ({ id, type: OverwriteType.Role, allow, deny }) as const;
  const person = (id: string) => ({ id, type: OverwriteType.Member, allow: [...TALK, AddReactions, SendMessagesInThreads] }) as const;

  const list: OverwriteResolvable[] = [
    // No threads, so nobody can start a side conversation the transcript would miss.
    role(guild.id, [], [ViewChannel, CreatePublicThreads, CreatePrivateThreads]),
    { id: guild.client.user.id, type: OverwriteType.Member, allow: [...TALK, ManageChannels, CreatePrivateThreads, SendMessagesInThreads] },
  ];
  const staff = type.staff.filter((id) => guild.roles.cache.has(id));
  list.push(...staff.map((id) => role(id, [...TALK, AddReactions, SendMessagesInThreads])));

  const people = new Set<string>();
  if (ticket.claimed_by) people.add(ticket.claimed_by);
  // Closed tickets are for staff only.
  if (ticket.status === 'open') for (const id of [ticket.opener_id, ...(JSON.parse(ticket.added) as string[])]) people.add(id);
  return [...list, ...[...people].map(person)];
}

/** Brings every ticket's access in line after the settings changed, so a removed staff role loses it at once. */
export async function syncAccess(desk: Desk) {
  const { guild, settings, store } = desk;
  for (const ticket of tickets(store).live().filter((t) => t.guild_id === guild.id)) {
    const channel = channelOf(guild, ticket);
    if (!channel) continue;
    const wanted = overwrites(guild, typeOf(settings, ticket), ticket);
    const bits = wanted.map((o) => PermissionOverwrites.resolve(o, guild));
    const { cache } = channel.permissionOverwrites;
    const same = cache.size === bits.length && bits.every((o) => cache.get(o.id)?.allow.equals(BigInt(o.allow)) && cache.get(o.id)?.deny.equals(BigInt(o.deny)));
    if (!same) await channel.permissionOverwrites.set(wanted).catch((error) => fail('tickets', `Couldn't update who sees ticket #${ticket.number} in ${guild.name}`, error));
  }
}

export function header(type: TicketType, ticket: Ticket) {
  const embed = new EmbedBuilder()
    .setTitle(`${type.name} #${ticket.number}`)
    .setColor(ticket.status === 'open' ? 0x8fdcb0 : 0x99aab5)
    .addFields(
      { name: 'Opened By', value: `<@${ticket.opener_id}>`, inline: true },
      { name: 'Priority', value: PRIORITIES[ticket.priority as keyof typeof PRIORITIES], inline: true },
      { name: 'Claimed By', value: ticket.claimed_by ? `<@${ticket.claimed_by}>` : 'Unclaimed', inline: true },
    );
  const button = (action: string, label: string, style: ButtonStyle) =>
    new ButtonBuilder().setCustomId(`tickets:${action}:${ticket.number}`).setLabel(label).setStyle(style);
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (ticket.status === 'open') {
    if (type.application) row.addComponents(button('approve', 'Approve', ButtonStyle.Success), button('deny', 'Reject', ButtonStyle.Danger));
    row.addComponents(
      ticket.claimed_by ? button('unclaim', 'Unclaim', ButtonStyle.Secondary) : button('claim', 'Claim', ButtonStyle.Primary),
      button('close', 'Close', type.application ? ButtonStyle.Secondary : ButtonStyle.Danger),
    );
  } else {
    row.addComponents(button('reopen', 'Reopen', ButtonStyle.Secondary), button('delete', 'Delete Now', ButtonStyle.Danger));
  }
  return { embeds: [embed], components: [row] };
}

/** Saves a change, then brings the channel's access and details in line. Throws if someone else got there first. */
export async function change(desk: Desk, ticket: Ticket, changes: Partial<Ticket>, expect: Partial<Ticket>, taken: string) {
  const data = tickets(desk.store);
  if (!data.update(ticket, changes, expect)) throw new FormError(taken, 'Ticket Already Changed');
  const updated = data.get(ticket.guild_id, ticket.number)!;
  const channel = channelOf(desk.guild, updated);
  if (channel) {
    const type = typeOf(desk.settings, updated);
    await channel.permissionOverwrites.set(overwrites(desk.guild, type, updated));
    if (updated.header_id) await channel.messages.edit(updated.header_id, header(type, updated)).catch(() => {});
  }
  return updated;
}

export const names = (guild: Guild, ticket: Pick<Ticket, 'opener_id' | 'opener_name' | 'number' | 'type_name'>) => ({
  user: `<@${ticket.opener_id}>`,
  username: ticket.opener_name,
  server: guild.name,
  number: String(ticket.number).padStart(4, '0'),
  type: ticket.type_name,
});

/** For the Logs page. What belongs in Discord goes to the transcript channel. */
export const note = ({ store, guild }: Desk, ticket: Ticket, what: string, who: string | null, more = '') =>
  log(store, guild, 'tickets', { title: `Ticket ${what}`, action: [`${ticket.type_name} #${ticket.number}`, more].filter(Boolean).join('. '), who });

/** Posts in the transcript channel, if transcripts are on and there is one. Returns false if that failed. */
export async function archive({ settings, guild }: Desk, ticket: Ticket, type: TicketType, text: string, files: File[] = []) {
  const id = (type.ownStaff && type.ownTranscripts) || settings.transcriptChannel;
  if (!settings.transcripts || !id) return true;
  const channel = guild.channels.cache.get(id);
  if (!channel?.isSendable()) return false;
  const embed = new EmbedBuilder().setDescription(`**${ticket.type_name} #${ticket.number}** ${text}`).setColor(0x5b7b88).setTimestamp();
  try {
    await channel.send({ embeds: [embed], files });
    return true;
  } catch (error) {
    fail('tickets', `Couldn't post a transcript in ${guild.name}`, error);
    return false;
  }
}
