import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder, type Guild, type TextChannel } from 'discord.js';
import { buildMessage } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import type { Store } from '../../core/store.ts';
import type { Giveaway } from './data.ts';
import type { GiveawaySettings } from './settings.ts';

export interface Desk {
  settings: GiveawaySettings;
  store: Store;
  guild: Guild;
}
type Shown = Omit<Giveaway, 'guild_id' | 'channel_id' | 'message_id' | 'created_at'>;

export const mentions = (ids: string[]) => ids.map((id) => `<@${id}>`).join(' ');
export const button = (id: string, label: string, style: ButtonStyle) => new ButtonBuilder().setCustomId(`giveaways:${id}`).setLabel(label).setStyle(style);
export const row = (...buttons: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);

/** What members need to join, apart from what Discord itself knows. key: what the module calls it in its facts. */
export const requirements = ({ level, messages, voice }: GiveawaySettings) =>
  [
    { key: 'level', least: level, module: 'Levels', what: `level ${level}` },
    { key: 'messages', least: messages, module: 'Server Stats', what: `${messages.toLocaleString('en-US')} ${messages === 1 ? 'message' : 'messages'} in the last 30 days` },
    { key: 'voicehours', least: voice, module: 'Server Stats', what: `${voice} ${voice === 1 ? 'hour' : 'hours'} in voice in the last 30 days` },
  ].filter(({ least }) => least > 0);

/** A giveaway as it is posted, and as it looks later on. */
export function announcement({ settings, store, guild }: Desk, g: Shown, entries: number, winners: string[] = []) {
  const { content, embeds = [] } = buildMessage({ settings, store }, guild.id, 'post', {
    prize: g.prize, description: g.description, image: g.image, winnercount: String(g.winners), entries: entries.toLocaleString('en-US'), server: guild.name, host: `<@${g.host_id}>`,
    ends: g.ends_at ? `<t:${Math.floor(g.ends_at / 1000)}:R>` : 'When a winner is picked',
  });
  const news = g.status === 'open' ? null : g.status === 'done' ? { name: winners.length === 1 ? 'Winner' : 'Winners', value: mentions(winners) } : { name: 'Status', value: g.status === 'closed' ? 'Entries closed' : 'Cancelled' };
  const embed = embeds[0] as EmbedBuilder | undefined;
  // Without a description there would be a gap at the top.
  embed?.setDescription(embed.data.description?.trim() || '\u200b');
  const needs = requirements(settings).map(({ what }) => what[0].toUpperCase() + what.slice(1));
  const bonus = settings.bonus.filter((b) => b.roles.length).map((b) => `${b.roles.map((id) => `<@&${id}>`).join(' ')} +${b.extra}`);
  const more = [
    ...(news ? [news] : []),
    ...(g.status === 'open' && needs.length ? [{ name: 'Requirements', value: needs.join('\n') }] : []),
    ...(g.status === 'open' && bonus.length ? [{ name: 'Bonus Entries', value: bonus.join('\n').slice(0, 1024) }] : []),
  ];
  if (more.length) embed?.addFields(more);
  const text = [content?.trim(), ...(embed ? [] : more.map(({ name, value }) => `**${name}:** ${value.replaceAll('\n', ', ')}`))].filter(Boolean).join('\n\n');
  const whole = [settings.notify.map((id) => `<@&${id}>`).join(' '), text].filter(Boolean).join('\n').slice(0, 2000);
  const buttons = [
    ...(g.status === 'open' ? [button(`join:${g.number}`, 'Join', ButtonStyle.Success)] : []),
    ...(g.status === 'open' || g.status === 'closed' ? [button(`pick:${g.number}`, 'Pick Winner', ButtonStyle.Secondary)] : []),
    ...(g.status === 'done' ? [button(`again:${g.number}`, 'Pick Again', ButtonStyle.Secondary)] : []),
  ];
  return { content: whole, embeds, components: buttons.length ? [row(...buttons)] : [], allowedMentions: { roles: [...settings.notify] } };
}

export function congratulations({ settings, store, guild }: Desk, prize: string, entries: number, winners: string[]) {
  const message = buildMessage({ settings, store }, guild.id, 'won', { prize, entries: entries.toLocaleString('en-US'), server: guild.name, winners: mentions(winners) });
  // A mention inside an embed notifies nobody, so it also goes above it.
  if (message.embeds && settings.wonText.includes('{winners}')) message.content = mentions(winners);
  return { ...message, allowedMentions: { users: winners } };
}

/** Names the server, so a member always knows who a private message is from. */
export const privately = ({ settings, guild }: Desk, prize: string, { id, displayName }: { id: string; displayName: string }, url: string) => ({
  content: `${fill(settings.tellMessage, { prize, user: `<@${id}>`, username: displayName, server: guild.name }, 1700)}\n${url}\n-# Sent from ${guild.name}`,
});

export const textChannel = (guild: Guild, id: string) => {
  const channel = guild.channels.cache.get(id);
  return channel?.isTextBased() ? (channel as TextChannel) : undefined;
};
/** For something that may already have been deleted. */
export const unlessGone = (error: any) => {
  if (error?.code !== 10008 && error?.code !== 10003) throw error;
};
