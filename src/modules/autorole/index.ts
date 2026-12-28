import { GatewayIntentBits, type GuildMember } from 'discord.js';
import { defineModule } from '../../core/module.ts';
import { roleProblem } from '../../core/roles.ts';
import type { Store } from '../../core/store.ts';
import { pending, tables } from './pending.ts';

async function giveRoles(member: GuildMember, ids: string[]) {
  // Checked again here: a role may have gained powers or been moved since it was picked.
  const roles = ids.filter((id) => {
    const role = member.guild.roles.cache.get(id);
    return role && !roleProblem(role) && !member.roles.cache.has(id);
  });
  if (roles.length) await member.roles.add(roles, 'Auto Roles');
}

const schedule = async (store: Store, member: GuildMember, roles: string[], delay: number) =>
  delay ? pending(store).add(member.guild.id, member.id, Date.now() + delay * 60_000) : giveRoles(member, roles);

const autorole = defineModule({
  id: 'autorole',
  name: 'Auto Roles',
  description: 'Gives roles to everyone who joins.',
  intents: [GatewayIntentBits.GuildMembers],
  permissions: ['ManageRoles'],
  tables,
  settings: {
    roles: { type: 'roles', give: true, label: 'Roles For Members', section: 'Members' },
    delay: { type: 'number', label: 'Wait Before Giving Roles', unit: 'minutes', default: 0, min: 0, max: 10080 },
    botRoles: { type: 'roles', give: true, label: 'Roles For Bots', section: 'Bots' },
  },
  events: {
    async guildMemberAdd({ settings, store }, member) {
      if (member.user.bot) return giveRoles(member, settings.botRoles);
      // Any role lets a member skip the server's rules screen, so wait until they accept it.
      if (member.pending) return pending(store).add(member.guild.id, member.id, null);
      await schedule(store, member, settings.roles, settings.delay);
    },
    async guildMemberUpdate({ settings, store }, _before, member) {
      if (member.pending || !pending(store).awaitsRules(member.guild.id, member.id)) return;
      pending(store).remove(member.guild.id, member.id);
      await schedule(store, member, settings.roles, settings.delay);
    },
    async guildMemberRemove({ store }, member) {
      pending(store).remove(member.guild.id, member.id);
    },
  },
  async tick(client, store) {
    for (const { guildId, userId } of pending(store).due()) {
      const guild = client.guilds.cache.get(guildId);
      // An outage hides the server for a while: keep the row and try again later.
      if (!guild?.available) continue;
      const { enabled, settings } = store.get(guildId, autorole);
      try {
        if (enabled) await giveRoles(await guild.members.fetch(userId), settings.roles as string[]);
      } catch (error) {
        console.error(`autorole failed for ${userId} in ${guildId}:`, error);
      }
      pending(store).remove(guildId, userId);
    }
  },
});

export default autorole;
