import { GatewayIntentBits, type EmbedBuilder } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { inviteChanged, track } from '../../core/invites.ts';
import { logFailure } from '../../core/log.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { nameOf, namesOf } from '../../core/people.ts';
import { DAY, MINUTE } from '../../core/time.ts';
import { data, leaderboard, run } from './command.ts';
import { findGone, joined, record, syncRewards, type Desk } from './count.ts';
import { invites, tables } from './data.ts';
import { answer } from './page.ts';
import { settings } from './settings.ts';

let lastLook = 0;
/** When each server was last searched for members who left unseen. */
const searched = new Map<string, number>();

const module = defineModule({
  id: 'invites',
  name: 'Invite Tracker',
  description: 'Tracks who invited each member, with a leaderboard and role rewards.',
  look: {
    icon: ['M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8', 'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7', 'M19 16v6', 'M16 19h6'],
    sample: { embed: { title: 'Invites', description: '🥇 <@0>, 24 invites', color: 0xf2b84b } },
  },
  // Moderation: the audit log, which says when invites are made and deleted.
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration],
  permissions: ['ManageGuild', 'ViewAuditLog', 'ManageRoles', 'CreateInstantInvite'],
  tables,
  settings,
  commands: [{ data, run }],
  async component(interaction, { guild, ...desk }, _action, page, days) {
    if (interaction.isButton()) await interaction.update(await leaderboard(desk, guild, Number(page), Number(days)));
  },
  check({ rewards }) {
    rewards.forEach(({ roles }, i) => {
      if (!roles.length) throw new FormError(`Reward ${i + 1}: Select at least one role.`);
    });
  },
  async saved({ store, enabled }, guild) {
    await track(guild, 'invites', enabled, true);
    if (!enabled) return;
    invites(store).recheck(guild.id);
    return lacking(guild, ['ManageGuild', 'ViewAuditLog']);
  },
  joined,
  page: {
    name: 'Invites',
    forAll: 'Invite Leaderboard',
    before: 'Rewards',
    // Everyone can read the leaderboard, like /invites leaderboard. The page itself guards the rest.
    mayOpen: () => true,
    answer,
  },

  events: {
    async guildMemberAdd(desk, member) {
      if (member.user.bot) return;
      await record(desk, member);
      // Someone who comes back gets the rewards for those they invited again.
      invites(desk.store).recheck(member.guild.id, member.id);
    },
    async guildMemberRemove({ store }, { guild, user }) {
      if (!user.bot) invites(store).leave(guild.id, user.id, user.createdTimestamp);
    },
    async guildAuditLogEntryCreate(_desk, audit, guild) {
      await inviteChanged(audit, guild);
    },
  },
  async tick(client, store) {
    const now = Date.now();
    const isTime = now - lastLook >= MINUTE;
    if (isTime) lastLook = now;
    for (const guild of client.guilds.cache.values()) {
      if (!guild.available) continue;
      const { enabled, settings } = store.get(guild.id, module) as { enabled: boolean; settings: Desk['settings'] };
      await track(guild, 'invites', enabled);
      if (!enabled || !isTime) continue;
      const desk = { settings, store };
      const failed = (error: unknown) => logFailure(store, guild, 'invites', error);
      // Not awaited: in a large server they take a while, and the other modules wait for this.
      if (now - (searched.get(guild.id) ?? 0) >= DAY) (searched.set(guild.id, now), void findGone(desk, guild).catch(failed));
      void syncRewards(desk, guild).catch(failed);
    }
  },

  noTest: true,
  async messages(desk, { guild, id }) {
    const { embeds, components } = await leaderboard(desk, guild);
    const [embed] = embeds as EmbedBuilder[];
    const isEmpty = !embed.data.footer && !embed.data.description?.includes('<@');
    const message = isEmpty ? await leaderboard(desk, guild, 0, 0, [{ id, counted: 24, waiting: 0, left: 0, young: 0 }]) : { embeds, components };
    // With names, since the website only knows those of the server's channels and roles.
    const [shown] = message.embeds as EmbedBuilder[];
    const text = shown.data.description!;
    const names = await namesOf({ guild, store: desk.store }, [...text.matchAll(/<@(\d+)>/g)].map(([, who]) => who));
    shown.setDescription(text.replace(/<@(\d+)>/g, (_all, who) => `@${guild.members.cache.get(who)?.displayName ?? nameOf(names, who)}`));
    return [{ label: 'Leaderboard', channel: '', message }];
  },
});

export default module;
