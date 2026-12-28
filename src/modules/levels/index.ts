import { GatewayIntentBits, type GuildMember } from 'discord.js';
import { defineModule, type Context } from '../../core/module.ts';
import { leaderboard, leaderboardData, rankCard, rankData, showRank } from './command.ts';
import { levelAt, xpFor } from './curve.ts';
import { levels, tables } from './data.ts';
import { earn, factsOf, giveRewards, isDue, levelUpMessage, payVoice } from './earn.ts';
import { settings } from './settings.ts';

type Desk = Context<typeof settings>;

async function restore({ settings, store }: Desk, member: GuildMember) {
  const xp = levels(store).xp(member.guild.id, member.id);
  if (xp) await giveRewards(settings, member, levelAt(settings, xp));
}

const module = defineModule({
  id: 'levels',
  name: 'Levels',
  description: 'Members level up by being active. Adds /rank and /leaderboard.',
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ManageRoles'],
  tables,
  settings,
  noTest: true,
  facts: factsOf,
  commands: [
    { data: rankData, run: showRank },
    { data: leaderboardData, run: async (interaction, desk) => interaction.reply(await leaderboard(desk, interaction.guild, 0)) },
  ],
  async component(interaction, { guild, ...desk }, _action, page) {
    if (interaction.isButton()) await interaction.update(await leaderboard(desk, guild, Number(page)));
  },

  events: {
    async messageCreate(desk, message) {
      const { member, channel } = message;
      if (!member || message.author.bot || message.webhookId || message.system) return;
      const { ignoredChannels, xp, cooldown } = desk.settings;
      if (ignoredChannels.includes(channel.id) || (channel.isThread() && ignoredChannels.includes(channel.parentId ?? ''))) return;
      if (isDue(`${member.guild.id}:${member.id}`, cooldown)) await earn(desk, member, channel.id, xp);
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
    const xp = Math.round((xpFor(settings, 5) + xpFor(settings, 6)) / 2);
    const card = { label: 'Rank Card', channel: '', message: { files: [await rankCard(desk, member, xp, 1)] } };
    if (settings.destination === 'off') return [card];
    const facts = { level: '5', xp: xp.toLocaleString('en-US'), rank: '1' };
    return [{ label: 'Level-Up Message', channel: '', message: levelUpMessage(settings, member, facts) }, card];
  },
});

export default module;
