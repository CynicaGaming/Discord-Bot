import { GatewayIntentBits, type GuildMember } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { placeOf } from '../../core/messages.ts';
import { defineModule, type Context } from '../../core/module.ts';
import { leaderboard, leaderboardData, rankCard, rankData, showRank } from './command.ts';
import { levelAt, xpFor } from './curve.ts';
import { levels, tables } from './data.ts';
import { boosted, earn, factsOf, giveRewards, isDue, levelUpMessage, payVoice } from './earn.ts';
import { answer } from './page.ts';
import { personal } from './personal.ts';
import { settings } from './settings.ts';

type Desk = Context<typeof settings>;

async function restore({ settings, store }: Desk, member: GuildMember) {
  const xp = levels(store).xp(member.guild.id, member.id);
  if (xp) await giveRewards(settings, member, levelAt(settings, xp));
}

const module = defineModule({
  id: 'levels',
  name: 'Levels',
  description: 'Rewards active members with XP, levels and roles.',
  look: {
    hue: 125,
    icon: ['M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2', 'M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2', 'M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3', 'M4 22h16', 'M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z', 'M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3'],
    sample: { content: 'GG <@0>, you reached level **5**!' },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ManageRoles'],
  tables,
  settings,
  // Servers could once limit cards to colors, or to nothing of a member's own. Growth was always 10%, and nobody's level may change by itself.
  upgrade: ({ custom, ...saved }) => ({ growth: 10, ...(custom && custom !== 'everything' && { cardImages: false }), ...saved }),
  check({ curve, curvePoints }) {
    if (curve === 'custom' && curvePoints.length < 2) throw new FormError('XP Curve needs at least two points.');
  },
  personal,
  page: {
    name: 'Leaderboard',
    forAll: 'Leaderboard',
    // Like /leaderboard.
    mayOpen: () => true,
    answer,
  },
  noTest: true,
  facts: factsOf,
  commands: [
    { data: rankData, run: showRank },
    { data: leaderboardData, run: async (interaction, desk) => { await interaction.deferReply(); await interaction.editReply(await leaderboard(desk, interaction.guild, 0)); } },
  ],
  async component(interaction, { guild, ...desk }, _action, page) {
    if (!interaction.isButton()) return;
    await interaction.deferUpdate();
    await interaction.editReply(await leaderboard(desk, guild, Number(page)));
  },

  events: {
    async messageCreate(desk, message) {
      const { member, channel } = message;
      if (!member || message.author.bot || message.webhookId || message.system) return;
      const { ignoredChannels, xp, cooldown } = desk.settings;
      if (ignoredChannels.includes(placeOf(channel))) return;
      if (isDue(`${member.guild.id}:${member.id}`, cooldown)) await earn(desk, member, channel.id, boosted(desk, member, placeOf(channel), xp));
    },
    /** XP outlasts leaving the server, so the roles come back too. */
    async guildMemberAdd(desk, member) {
      if (!member.pending) await restore(desk, member);
    },
    // Any role lets a member skip the server's rules screen, so those who have one get theirs after accepting it.
    async guildMemberUpdate(desk, before, member) {
      if (before.pending && !member.pending) await restore(desk, member);
    },
  },
  async tick(client, store) {
    await payVoice(client, store, (guildId) => store.get(guildId, module));
  },

  /** An example: this admin, halfway through level 5. */
  async messages(desk, member) {
    const { settings } = desk;
    const [level, rank] = [5, 1];
    const from = xpFor(settings, level);
    const xp = Math.round(from + (xpFor(settings, level + 1) - from) / 2);
    const card = { label: 'Rank Card', channel: '', message: { files: [await rankCard(desk, member, xp, rank)] } };
    if (settings.destination === 'off') return [card];
    const facts = { level: String(level), xp: xp.toLocaleString('en-US'), rank: String(rank) };
    return [{ label: 'Level-Up Message', channel: '', message: levelUpMessage(settings, member, facts) }, card];
  },
});

export default module;
