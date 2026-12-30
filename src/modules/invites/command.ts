import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction, type Guild } from 'discord.js';
import { boardMessage } from '../../core/board.ts';
import { colorOf, notice } from '../../core/embed.ts';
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

/** The pictures can take longer than the 3 seconds that Discord waits, so whoever calls this has to defer first. */
export async function leaderboard(desk: Desk, guild: Guild, wanted = 0, days = 0, scores?: Score[]) {
  const all = (scores ?? (await ranking(desk, guild, days))).filter((s) => s.counted);
  if (!all.length) return notice(desk.store, guild.id, 'No invites have been counted yet.', { title: 'Invite Leaderboard' });
  const pages = Math.ceil(all.length / PAGE);
  const page = Math.min(Math.max(0, wanted || 0), pages - 1);
  const rows = all.slice(page * PAGE, (page + 1) * PAGE).map(({ id, counted }) => ({ id, text: count(counted), share: counted / all[0].counted }));
  return boardMessage({ guild, store: desk.store, title: days ? `Invites, Last ${count(days, 'Day')}` : 'Invite Leaderboard', rows, page, perPage: PAGE, pages, turn: (to) => `invites:top:${to}:${days}`, module: 'invites' });
}

export async function run(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const { guild, options, user } = interaction;
  if (options.getSubcommand() === 'leaderboard') {
    await interaction.deferReply();
    return interaction.editReply(await leaderboard(desk, guild, 0, options.getInteger('days') ?? 0));
  }
  const who = options.getUser('member') ?? user;
  if (who.bot) throw new FormError("Invites aren't counted for bots. Select a member instead.", 'Bot Selected');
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
