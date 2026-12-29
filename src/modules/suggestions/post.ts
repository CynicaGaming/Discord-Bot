import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Guild, type GuildMember, type TextChannel } from 'discord.js';
import { buildMessage, colorOf } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import type { Store } from '../../core/store.ts';
import { inTurn } from '../../core/turns.ts';
import { suggestions, type Status } from './data.ts';
import type { SuggestionSettings } from './settings.ts';

export interface Desk {
  settings: SuggestionSettings;
  store: Store;
  guild: Guild;
}

export const STATUS: Record<Status, { label: string; color: number | null }> = {
  // The server's default color.
  open: { label: 'Open', color: null },
  approved: { label: 'Approved', color: 0x8fdcb0 },
  denied: { label: 'Rejected', color: 0xf07a6a },
  completed: { label: 'Completed', color: 0x5599ff },
};

export const textChannel = (guild: Guild, id: string | null | undefined) => {
  const channel = guild.channels.cache.get(id ?? '');
  return channel?.isTextBased() ? (channel as TextChannel) : undefined;
};
/** For something that may already have been deleted. */
export const unlessGone = (error: any) => {
  if (error?.code !== 10008 && error?.code !== 10003) throw error;
};

const row = (...buttons: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);
const button = (id: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`suggestions:${id}`).setStyle(style);

/** The votes, which are buttons as long as it is open. */
export const controls = (number: number, { up, down }: { up: number; down: number }, status: Status) =>
  row(
    button(`up:${number}`).setEmoji('👍').setLabel(String(up)).setDisabled(status !== 'open'),
    button(`down:${number}`).setEmoji('👎').setLabel(String(down)).setDisabled(status !== 'open'),
    button(`manage:${number}`).setLabel('Manage'),
  );

export function buildSuggestion({ settings, store }: Pick<Desk, 'settings' | 'store'>, member: GuildMember, number: number, title: string, details: string, votes = { up: 0, down: 0 }) {
  const embed = new EmbedBuilder().setTitle(title).setColor(colorOf(store, member.guild.id)).setFooter({ text: `Suggestion ${number}` }).setTimestamp();
  if (details) embed.setDescription(details);
  if (!settings.anonymous) embed.setAuthor({ name: member.displayName, iconURL: member.displayAvatarURL({ size: 128 }) });
  return { embeds: [embed], components: [controls(number, votes, 'open')] };
}

/** What the member hears about a decision, or null if nothing. */
export function verdict(settings: SuggestionSettings, guild: Guild, status: Status, { id, displayName }: { id: string; displayName: string }, number: number, title: string, url = '', reason = '') {
  const text = status === 'approved' && settings.tellApproved ? settings.approvedMessage : status === 'denied' && settings.tellDenied ? settings.deniedMessage : null;
  if (!text) return null;
  const names = { user: `<@${id}>`, username: displayName, server: guild.name, title, number: String(number) };
  // Names the server, so they always know who a private message is from.
  return { content: [fill(text, names, 1400), reason && `**Reason:** ${reason.slice(0, 300)}`, url, `-# Sent from ${guild.name}`].filter(Boolean).join('\n') };
}

export const boxMessage = ({ settings, store, guild }: Desk) => ({
  ...buildMessage({ settings, store }, guild.id, 'box', { server: guild.name, count: guild.memberCount.toLocaleString('en-US') }),
  components: [row(button('new', ButtonStyle.Primary).setLabel('Submit a Suggestion'))],
});

const forget = async ({ guild }: Desk, box: { channel_id: string; message_id: string }) => textChannel(guild, box.channel_id)?.messages.delete(box.message_id).catch(unlessGone);

/** Makes the box in Discord match the settings. */
export const publishBox = (desk: Desk, enabled: boolean) =>
  inTurn(`suggestions ${desk.guild.id}`, async () => {
    const { settings, store, guild } = desk;
    const data = suggestions(store);
    const box = data.box(guild.id);
    if (box && (!enabled || box.channel_id !== settings.channel)) {
      await forget(desk, box);
      data.dropBox(guild.id);
    }
    const channel = textChannel(guild, settings.channel);
    if (!enabled || !channel) return;
    // Both, so that a plain message takes the place of an embed.
    const message = { content: '', embeds: [], ...boxMessage(desk) };
    const edited = box?.channel_id === channel.id && (await channel.messages.edit(box.message_id, message).catch(unlessGone));
    if (!edited) data.saveBox(guild.id, { channel_id: channel.id, message_id: (await channel.send(message)).id });
  });

/** Posts the box again under the newest suggestion, where people look for it. */
export const lowerBox = (desk: Desk) =>
  inTurn(`suggestions ${desk.guild.id}`, async () => {
    const { settings, store, guild } = desk;
    const data = suggestions(store);
    const box = data.box(guild.id);
    const channel = textChannel(guild, settings.channel);
    if (!channel) return;
    data.saveBox(guild.id, { channel_id: channel.id, message_id: (await channel.send(boxMessage(desk))).id });
    if (box) await forget(desk, box);
  });
