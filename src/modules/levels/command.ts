import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { linkTo } from '../../core/address.ts';
import { FormError } from '../../core/form.ts';
import type { Context } from '../../core/module.ts';
import { levelAt, xpFor } from './curve.ts';
import { levels } from './data.ts';
import { designFor, drawCard } from './personal.ts';
import type { settings } from './settings.ts';

type Desk = Context<typeof settings>;

export const rankData = new SlashCommandBuilder()
  .setName('rank')
  .setDescription("Show your level, or someone else's")
  .addUserOption((o) => o.setName('member').setDescription('Whose level to show'))
  .toJSON();

export const leaderboardData = new SlashCommandBuilder().setName('leaderboard').setDescription('Show who has the most XP').toJSON();

/** design: whose card it looks like, if not the server's. */
export async function rankCard({ settings, store }: Desk, member: GuildMember, xp: number, rank: number, [owner, design]: ReturnType<typeof designFor> = [member.guild.id, settings]) {
  const level = levelAt(settings, xp);
  const from = xpFor(settings, level);
  return drawCard(store, owner, design, member.user, { name: member.displayName, level, rank, done: xp - from, needed: xpFor(settings, level + 1) - from });
}

export async function showRank(interaction: ChatInputCommandInteraction<'cached'>, desk: Desk) {
  const member = interaction.options.getMember('member') ?? (interaction.options.getUser('member') ? null : interaction.member);
  if (!member) throw new FormError('That person is not in this server.');
  if (member.user.bot) throw new FormError("Bots don't earn XP.");
  // Fetching the picture can take longer than the 3 seconds Discord waits.
  await interaction.deferReply();
  const data = levels(desk.store);
  const xp = data.xp(interaction.guildId, member.id);
  const files = [await rankCard(desk, member, xp, data.rank(interaction.guildId, xp), designFor(desk, member))];
  const page = member.id === interaction.user.id && desk.settings.custom !== 'nothing' && linkTo('me');
  const customize = page && new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Customize').setURL(page));
  await interaction.editReply({ files, components: customize ? [customize] : [] });
}

const PAGE = 10;

export async function leaderboard({ settings, store }: Desk, guild: Guild, wanted: number) {
  const data = levels(store);
  const pages = Math.max(1, Math.ceil(data.count(guild.id) / PAGE));
  const page = Math.min(Math.max(0, wanted || 0), pages - 1);
  const rows = data.top(guild.id, PAGE, page * PAGE);
  // Discord wants a reply within 3 seconds. If the lookup is slow, everyone counts as still here.
  const members = rows.length ? await guild.members.fetch({ user: rows.map((r) => r.userId), time: 1500 }).catch(() => null) : null;
  const lines = rows.map(({ userId, xp }, i) => {
    const place = page * PAGE + i + 1;
    // A mention of someone who left can show as a number.
    const name = !members || members.has(userId) ? `<@${userId}>` : '*Left the server*';
    return `${['🥇', '🥈', '🥉'][place - 1] ?? `**${place}.**`} ${name}, level ${levelAt(settings, xp)} (${xp.toLocaleString('en-US')} XP)`;
  });
  const embed = new EmbedBuilder()
    .setTitle('Leaderboard')
    .setColor(Number.parseInt(settings.cardAccent.slice(1), 16))
    .setDescription(lines.join('\n') || 'Nobody has earned XP yet.');
  if (pages === 1) return { embeds: [embed], components: [] };
  embed.setFooter({ text: `Page ${page + 1} of ${pages}` });
  const button = (label: string, to: number) =>
    new ButtonBuilder().setCustomId(`levels:top:${to}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(to < 0 || to >= pages);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button('Previous', page - 1), button('Next', page + 1))] };
}
