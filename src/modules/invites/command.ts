import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction, type Guild } from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { ranking, type Desk } from './count.ts';
import type { Score } from './data.ts';

export const data = new SlashCommandBuilder()
  .setName('invites')
  .setDescription('View invites')
  .addSubcommand((s) => s.setName('view').setDescription('View how many members someone invited').addUserOption((o) => o.setName('member').setDescription('Defaults to you')))
  .addSubcommand((s) =>
    s.setName('leaderboard').setDescription('View who invited the most members').addIntegerOption((o) => o.setName('days').setDescription('Defaults to all time').setMinValue(1).setMaxValue(365)),
  )
  .toJSON();

const PAGE = 10;
const count = (n: number, what = 'invite') => `${n.toLocaleString('en-US')} ${what}${n === 1 ? '' : 's'}`;

export async function leaderboard(desk: Desk, guild: Guild, wanted = 0, days = 0, scores?: Score[]) {
  const all = (scores ?? (await ranking(desk, guild, days))).filter((s) => s.counted);
  const pages = Math.max(1, Math.ceil(all.length / PAGE));
  const page = Math.min(Math.max(0, wanted || 0), pages - 1);
  const lines = all.slice(page * PAGE, (page + 1) * PAGE).map(({ id, counted }, i) => {
    const place = page * PAGE + i + 1;
    return `${['🥇', '🥈', '🥉'][place - 1] ?? `**${place}.**`} <@${id}>, ${count(counted)}`;
  });
  const embed = new EmbedBuilder().setTitle(days ? `Invites, Last ${count(days, 'Day')}` : 'Invites').setColor(colorOf(desk.store, guild.id)).setDescription(lines.join('\n') || 'No invites have been counted yet.');
  if (pages === 1) return { embeds: [embed], components: [] };
  embed.setFooter({ text: `Page ${page + 1} of ${pages}` });
  const button = (label: string, to: number) => new ButtonBuilder().setCustomId(`invites:top:${to}:${days}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(to < 0 || to >= pages);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button('Previous', page - 1), button('Next', page + 1))] };
}

export async function run(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const { guild, options, user } = interaction;
  if (options.getSubcommand() === 'leaderboard') return interaction.reply(await leaderboard(desk, guild, 0, options.getInteger('days') ?? 0));
  const who = options.getUser('member') ?? user;
  if (who.bot) throw new FormError("Bots don't earn invites.");
  const scores = await ranking(desk, guild);
  const at = scores.findIndex((s) => s.id === who.id);
  const { counted, waiting, left, young } = scores[at] ?? { counted: 0, waiting: 0, left: 0, young: 0 };
  const line = (name: string, value: number) => ({ name, value: value.toLocaleString('en-US'), inline: true });
  const embed = new EmbedBuilder()
    .setColor(colorOf(desk.store, guild.id))
    .setDescription(`<@${who.id}> has **${count(counted)}**${counted ? `, rank ${at + 1}` : ''}.`)
    .addFields(...(waiting ? [line('Waiting', waiting)] : []), ...(left ? [line('Left', left)] : []), ...(young ? [line('Account Too New', young)] : []));
  await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
}
