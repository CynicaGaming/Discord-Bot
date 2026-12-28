import { GatewayIntentBits, type GuildMember } from 'discord.js';
import { defineModule } from '../../core/module.ts';
import { roleProblem } from '../../core/roles.ts';
import { pending, tables } from './pending.ts';

async function giveRoles(member: GuildMember, ids: string[]) {
  // Checked again here: a role may have gained powers or been moved since it was picked.
  const roles = ids.filter((id) => {
    const role = member.guild.roles.cache.get(id);
    return role && !roleProblem(role) && !member.roles.cache.has(id);
  });
  if (roles.length) await member.roles.add(roles, 'Auto Roles');
}

export default defineModule({
  id: 'autorole',
  name: 'Auto Roles',
  description: 'Gives roles to everyone who joins.',
  intents: [GatewayIntentBits.GuildMembers],
  permissions: ['ManageRoles'],
  tables,
  settings: {
    roles: { type: 'roles', give: true, label: 'Roles', tab: 'Members', section: 'Members' },
    botRoles: { type: 'roles', give: true, label: 'Roles', tab: 'Bots', section: 'Bots' },
  },
  events: {
    async guildMemberAdd({ settings, store }, member) {
      if (member.user.bot) return giveRoles(member, settings.botRoles);
      // Any role lets a member skip the server's rules screen, so wait until they accept it.
      if (member.pending) return pending(store).add(member.guild.id, member.id);
      await giveRoles(member, settings.roles);
    },
    async guildMemberUpdate({ settings, store }, _before, member) {
      if (member.pending || !pending(store).awaitsRules(member.guild.id, member.id)) return;
      pending(store).remove(member.guild.id, member.id);
      await giveRoles(member, settings.roles);
    },
    async guildMemberRemove({ store }, member) {
      pending(store).remove(member.guild.id, member.id);
    },
  },
});
