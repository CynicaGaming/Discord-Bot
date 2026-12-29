// The statistics, for /stats and for the website.
import { AttachmentBuilder, EmbedBuilder, PermissionFlagsBits, type ChatInputCommandInteraction, type Guild, type GuildMember, type MessageCreateOptions } from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import type { Report } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import type { Store } from '../../core/store.ts';
import { dayIn, zoneOf } from '../../core/zone.ts';
import { drawChart } from './chart.ts';
import type { Desk } from './counters.ts';
import { daysUntil, hours, stats, type Day, type Kind, type Measure, type Use } from './data.ts';

/** How many places a list has in Discord, and on the website. */
const [SHOWN, LISTED] = [5, 10];
const number = (n: number) => n.toLocaleString('en-US');
const sum = (days: Day[], what: keyof Omit<Day, 'day'>) => days.reduce((total, day) => total + day[what], 0);
const nameOfDay = (day: string) => new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const amount = (use: Use, by: Measure) => (by === 'voice' ? hours(use.voice) : number(use.messages));

function look(store: Store, guild: Guild, days: number, one?: { kind: Kind; id: string }) {
  const list = daysUntil(dayIn(zoneOf(store, guild.id), Date.now()), days);
  const data = stats(store);
  return { data, from: list[0], perDay: data.perDay(guild.id, list, one) };
}

/** An embed with the chart of messages and voice in it. */
function answer(store: Store, guild: Guild, perDay: Day[], title: string, fields: { name: string; value: string; inline: boolean }[]): MessageCreateOptions {
  const color = colorOf(store, guild.id);
  const row = (label: string, what: Measure) => {
    const values = perDay.map((day) => day[what]);
    const most = Math.max(...values);
    return { label, most: most ? `Up to ${what === 'voice' ? hours(most) : number(most)} a day` : '', values };
  };
  const chart = drawChart([row('Messages', 'messages'), row('Voice', 'voice')], [nameOfDay(perDay[0].day), nameOfDay(perDay.at(-1)!.day)], `#${color.toString(16).padStart(6, '0')}`);
  const embed = new EmbedBuilder().setTitle(title.slice(0, 256)).setColor(color).addFields(fields).setImage('attachment://chart.png')
    .setFooter({ text: perDay.length === 1 ? 'Today' : `Last ${perDay.length} Days` });
  return { embeds: [embed], files: [new AttachmentBuilder(chart, { name: 'chart.png' })] };
}

const field = (name: string, value: string, inline = true) => ({ name, value, inline });

/** viewer: only channels they can see are named. */
export function ofServer(store: Store, guild: Guild, viewer: GuildMember, days: number) {
  const { data, from, perDay } = look(store, guild, days);
  const isSeen = ({ id }: Use) => !!guild.channels.cache.get(id)?.permissionsFor(viewer)?.has(PermissionFlagsBits.ViewChannel);
  const top = (name: string, kind: Kind, by: Measure) => {
    const found = data.top(guild.id, kind, by, from).filter((use) => kind === 'member' || isSeen(use)).slice(0, SHOWN);
    return found.length ? [field(name, found.map((use) => `<${kind === 'member' ? '@' : '#'}${use.id}> ${amount(use, by)}`).join('\n'))] : [];
  };
  const [joined, gone] = [sum(perDay, 'joined'), sum(perDay, 'gone')];
  return answer(store, guild, perDay, guild.name, [
    field('Messages', number(sum(perDay, 'messages'))),
    field('Voice', hours(sum(perDay, 'voice'))),
    field('Members', `${number(guild.memberCount)} (${number(joined)} joined, ${number(gone)} left)`),
    ...top('Top Channels', 'channel', 'messages'),
    ...top('Top Members', 'member', 'messages'),
    ...top('Top in Voice', 'member', 'voice'),
  ]);
}

function ofOne(store: Store, guild: Guild, kind: Kind, id: string, title: string, days: number) {
  const { data, from, perDay } = look(store, guild, days, { kind, id });
  const total = (name: string, by: Measure) => {
    const all = data.top(guild.id, kind, by, from);
    const place = all.findIndex((use) => use.id === id);
    return field(name, place < 0 ? '0' : `${amount(all[place], by)} (#${number(place + 1)})`);
  };
  return answer(store, guild, perDay, title, [total('Messages', 'messages'), total('Voice', 'voice')]);
}

export async function showStats(interaction: ChatInputCommandInteraction<'cached'>, { settings, store }: Desk) {
  const { guild, member, options } = interaction;
  if (!isAllowed(settings, member)) throw new FormError("You don't have permission to view statistics.");
  const days = options.getInteger('days') ?? 30;
  const what = options.getSubcommand();
  const user = options.getUser('member') ?? interaction.user;
  if (what === 'member' && user.bot) throw new FormError("Bots aren't counted.");
  const channel = what === 'channel' ? options.getChannel('channel', true) : null;
  if (channel && !channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel)) throw new FormError("You don't have permission to view this channel.");
  await interaction.deferReply();
  const message = channel ? ofOne(store, guild, 'channel', channel.id, `#${channel.name}`, days)
    : what === 'member' ? ofOne(store, guild, 'member', user.id, options.getMember('member')?.displayName ?? user.displayName, days)
    : ofServer(store, guild, member, days);
  await interaction.editReply({ embeds: message.embeds, files: message.files, allowedMentions: { parse: [] } });
}

/** Days in groups, so that a year still fits. The website asks for periods that split evenly. */
function grouped(perDay: Day[]) {
  const size = perDay.length <= 31 ? 1 : perDay.length <= 182 ? 7 : 28;
  return Array.from({ length: Math.ceil(perDay.length / size) }, (_, i) => perDay.slice(i * size, (i + 1) * size));
}

export async function report(store: Store, guild: Guild, days: number): Promise<Report> {
  const { data, from, perDay } = look(store, guild, days);
  const groups = grouped(perDay);
  const points = (value: (days: Day[]) => number) => groups.map((group) => ({ from: group[0].day, to: group.at(-1)!.day, value: value(group) }));
  const nameOf = async (kind: Kind, id: string) => {
    if (kind === 'channel') return `#${guild.channels.cache.get(id)?.name ?? 'deleted-channel'}`;
    return guild.members.cache.get(id)?.displayName ?? (await guild.client.users.fetch(id).catch(() => null))?.displayName ?? id;
  };
  const top = async (title: string, kind: Kind, by: Measure) => {
    const found = data.top(guild.id, kind, by, from).slice(0, LISTED);
    return { title, rows: await Promise.all(found.map(async (use) => ({ name: await nameOf(kind, use.id), value: amount(use, by), share: use[by] / found[0][by] }))) };
  };
  const tops = async (by: Measure) => Promise.all([top('Top Channels', 'channel', by), top('Top Members', 'member', by)]);
  const gone = sum(perDay, 'gone');
  return {
    since: data.since(guild.id),
    charts: [
      { label: 'Messages', value: number(sum(perDay, 'messages')), unit: ['message', 'messages'], points: points((days) => sum(days, 'messages')), tops: await tops('messages') },
      { label: 'Voice', value: hours(sum(perDay, 'voice')), unit: ['hour', 'hours'], points: points((days) => sum(days, 'voice') / 60), tops: await tops('voice') },
      { label: 'Members', value: number(guild.memberCount), unit: ['member', 'members'], points: points((days) => days.at(-1)!.members), isLevel: true },
      { label: 'New Members', value: number(sum(perDay, 'joined')), note: `${number(gone)} left`, unit: ['new member', 'new members'], points: points((days) => sum(days, 'joined')) },
    ],
  };
}
