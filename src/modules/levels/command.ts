import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { notice } from '../../core/embed.ts';
import { linkTo } from '../../core/address.ts';
import { boardMessage } from '../../core/board.ts';
import { FormError } from '../../core/form.ts';
import type { Context } from '../../core/module.ts';
import { levelAt, xpFor } from './curve.ts';
import { levels } from './data.ts';
import { memberCard } from './personal.ts';
import type { settings } from './settings.ts';

type Desk = Context<typeof settings>;

export const rankData = new SlashCommandBuilder()
  .setName('rank')
  .setDescription("View a member's level and rank")
  .addUserOption((o) => o.setName('member').setDescription('Defaults to you'))
  .toJSON();

export const leaderboardData = new SlashCommandBuilder().setName('leaderboard').setDescription('View the XP leaderboard').toJSON();

export async function rankCard({ settings, store }: Desk, member: GuildMember, xp: number, rank: number) {
  const level = levelAt(settings, xp);
  const from = xpFor(settings, level);
  return memberCard(store, member, settings.cardImages, { level, rank, done: xp - from, needed: xpFor(settings, level + 1) - from });
}

export async function showRank(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const member = interaction.options.getMember('member') ?? (interaction.options.getUser('member') ? null : interaction.member);
  if (!member) throw new FormError("This person isn't a member of the server.", 'Member Not Found');
  if (member.user.bot) throw new FormError("Bots don't earn XP. Select a member instead.", 'Bot Selected');
  // Fetching the picture can take longer than the 3 seconds Discord waits.
  await interaction.deferReply();
  const data = levels(desk.store);
  const xp = data.xp(interaction.guildId, member.id);
  const files = [await rankCard(desk, member, xp, data.rank(interaction.guildId, xp))];
  const page = member.id === interaction.user.id && linkTo('me');
  const customize = page && new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Customize').setURL(page));
  await interaction.editReply({ files, components: customize ? [customize] : [] });
}

const PAGE = 10;

/** Discord waits 3 seconds for an answer, and the pictures can take longer, so whoever calls this has to defer first. */
export async function leaderboard({ settings, store }: Desk, guild: Guild, wanted: number) {
  const data = levels(store);
  const pages = Math.max(1, Math.ceil(data.count(guild.id) / PAGE));
  const page = Math.min(Math.max(0, wanted || 0), pages - 1);
  const found = data.top(guild.id, PAGE, page * PAGE);
  if (!found.length) return notice(store, guild.id, 'No XP has been earned yet.', { title: 'Leaderboard' });
  const [{ xp: most }] = data.top(guild.id, 1, 0);
  const rows = found.map(({ userId, xp }) => ({ id: userId, text: `Level ${levelAt(settings, xp).toLocaleString('en-US')}`, note: `${xp.toLocaleString('en-US')} XP`, share: xp / most }));
  return boardMessage({ guild, store, title: 'Leaderboard', rows, page, perPage: PAGE, pages, turn: (to) => `levels:top:${to}`, module: 'levels' });
}
