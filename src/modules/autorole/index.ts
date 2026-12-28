import { GatewayIntentBits, type GuildMember } from 'discord.js';
import { log, logField } from '../../core/log.ts';
import { defineModule, type Context, type Fields } from '../../core/module.ts';
import { roleProblem } from '../../core/roles.ts';
import { pending, tables } from './pending.ts';

const settings = {
  log: { ...logField, tab: 'General' },
  roles: { type: 'roles', give: true, label: 'Roles', tab: 'Members', section: 'Members' },
  botRoles: { type: 'roles', give: true, label: 'Roles', tab: 'Bots', section: 'Bots' },
} as const satisfies Fields;

type Desk = Context<typeof settings>;

async function giveRoles({ settings, store }: Desk, member: GuildMember) {
  const ids = member.user.bot ? settings.botRoles : settings.roles;
  // Checked again here: a role may have gained powers or been moved since it was picked.
  const roles = ids.filter((id) => {
    const role = member.guild.roles.cache.get(id);
    return role && !roleProblem(role) && !member.roles.cache.has(id);
  });
  if (!roles.length) return;
  await member.roles.add(roles, 'Auto Roles');
  log(store, member.guild, 'autorole', { title: 'Roles Given', action: roles.map((id) => `<@&${id}>`).join(' '), who: member }, settings.log);
}

export default defineModule({
  id: 'autorole',
  name: 'Auto Roles',
  description: 'Gives roles to everyone who joins.',
  intents: [GatewayIntentBits.GuildMembers],
  permissions: ['ManageRoles'],
  tables,
  settings,
  events: {
    async guildMemberAdd(desk, member) {
      // Any role lets a member skip the server's rules screen, so wait until they accept it.
      if (member.pending && !member.user.bot) return pending(desk.store).add(member.guild.id, member.id);
      await giveRoles(desk, member);
    },
    async guildMemberUpdate(desk, _before, member) {
      if (member.pending || !pending(desk.store).awaitsRules(member.guild.id, member.id)) return;
      pending(desk.store).remove(member.guild.id, member.id);
      await giveRoles(desk, member);
    },
    async guildMemberRemove({ store }, member) {
      pending(store).remove(member.guild.id, member.id);
    },
  },
});
